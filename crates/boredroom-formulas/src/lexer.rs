use crate::types::{CellRef, FormulaError, FormulaErrorKind};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    pub start: usize,
    pub end: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub enum TokenKind {
    Number(f64),
    StringLit(String),
    Ident(String),
    QuotedIdent(String),
    CellRef(CellRef),
    ErrorLit(FormulaErrorKind),

    Plus,
    Minus,
    Star,
    Slash,
    Caret,
    Amp,
    Percent,

    Eq,
    Neq,
    Lt,
    Lte,
    Gt,
    Gte,

    LParen,
    RParen,
    Comma,
    Colon,
    Bang,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Token {
    pub kind: TokenKind,
    pub span: Span,
}

/// Lex a formula string (with or without leading `=`) into a stream of spanned tokens.
pub fn tokenize(input: &str) -> Result<Vec<Token>, FormulaError> {
    let bytes = input.as_bytes();
    let mut pos = 0;

    // Skip leading whitespace and optional '='
    while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
        pos += 1;
    }
    if pos < bytes.len() && bytes[pos] == b'=' {
        pos += 1;
    }

    let mut tokens = Vec::new();

    while pos < bytes.len() {
        let b = bytes[pos];
        if b.is_ascii_whitespace() {
            pos += 1;
            continue;
        }

        let start = pos;

        // String literal "..." with "" escape
        if b == b'"' {
            pos += 1;
            let mut s = String::new();
            let mut closed = false;
            while pos < bytes.len() {
                if bytes[pos] == b'"' {
                    if pos + 1 < bytes.len() && bytes[pos + 1] == b'"' {
                        s.push('"');
                        pos += 2;
                    } else {
                        pos += 1;
                        closed = true;
                        break;
                    }
                } else {
                    let ch = input[pos..].chars().next().unwrap();
                    s.push(ch);
                    pos += ch.len_utf8();
                }
            }
            if !closed {
                return Err(FormulaError::value_err(
                    "Unterminated string literal in formula.",
                ));
            }
            tokens.push(Token {
                kind: TokenKind::StringLit(s),
                span: Span { start, end: pos },
            });
            continue;
        }

        // Single-quoted sheet name: 'My Sheet'
        if b == b'\'' {
            pos += 1;
            let mut s = String::new();
            let mut closed = false;
            while pos < bytes.len() {
                if bytes[pos] == b'\'' {
                    if pos + 1 < bytes.len() && bytes[pos + 1] == b'\'' {
                        s.push('\'');
                        pos += 2;
                    } else {
                        pos += 1;
                        closed = true;
                        break;
                    }
                } else {
                    let ch = input[pos..].chars().next().unwrap();
                    s.push(ch);
                    pos += ch.len_utf8();
                }
            }
            if !closed {
                return Err(FormulaError::value_err(
                    "Unterminated single-quoted sheet name in formula.",
                ));
            }
            tokens.push(Token {
                kind: TokenKind::QuotedIdent(s),
                span: Span { start, end: pos },
            });
            continue;
        }

        // Error literal: #DIV/0!, #REF!, #NAME?, #VALUE!, #N/A, #CYCLE!, #NUM!
        if b == b'#' {
            pos += 1;
            while pos < bytes.len()
                && (bytes[pos].is_ascii_alphanumeric()
                    || matches!(bytes[pos], b'/' | b'!' | b'?' | b'_'))
            {
                let ch = bytes[pos];
                pos += 1;
                if ch == b'!' || ch == b'?' {
                    break;
                }
            }
            let text = &input[start..pos];
            let err_kind = FormulaErrorKind::from_code(text).ok_or_else(|| {
                FormulaError::value_err(format!("Unrecognized error literal '{text}'."))
            })?;
            tokens.push(Token {
                kind: TokenKind::ErrorLit(err_kind),
                span: Span { start, end: pos },
            });
            continue;
        }

        // Number literal (e.g., 42, 3.14, .5, 1.2e-4)
        if b.is_ascii_digit() || (b == b'.' && pos + 1 < bytes.len() && bytes[pos + 1].is_ascii_digit()) {
            while pos < bytes.len() && bytes[pos].is_ascii_digit() {
                pos += 1;
            }
            if pos < bytes.len() && bytes[pos] == b'.' {
                pos += 1;
                while pos < bytes.len() && bytes[pos].is_ascii_digit() {
                    pos += 1;
                }
            }
            if pos < bytes.len() && (bytes[pos] == b'e' || bytes[pos] == b'E') {
                let save = pos;
                pos += 1;
                if pos < bytes.len() && (bytes[pos] == b'+' || bytes[pos] == b'-') {
                    pos += 1;
                }
                let exp_start = pos;
                while pos < bytes.len() && bytes[pos].is_ascii_digit() {
                    pos += 1;
                }
                if pos == exp_start {
                    pos = save;
                }
            }
            let num_str = &input[start..pos];
            let val: f64 = num_str.parse().map_err(|_| {
                FormulaError::num(format!("Invalid numeric literal '{num_str}'."))
            })?;
            tokens.push(Token {
                kind: TokenKind::Number(val),
                span: Span { start, end: pos },
            });
            continue;
        }

        // Absolute or mixed cell reference starting with '$' (e.g. $A$1, $AA12)
        if b == b'$' {
            let mut p = pos + 1;
            let col_start = p;
            while p < bytes.len() && bytes[p].is_ascii_alphabetic() {
                p += 1;
            }
            if p > col_start {
                if p < bytes.len() && bytes[p] == b'$' {
                    p += 1;
                }
                let row_start = p;
                while p < bytes.len() && bytes[p].is_ascii_digit() {
                    p += 1;
                }
                if p > row_start {
                    let slice = &input[start..p];
                    if let Some(cell_ref) = CellRef::parse(slice) {
                        pos = p;
                        tokens.push(Token {
                            kind: TokenKind::CellRef(cell_ref),
                            span: Span { start, end: pos },
                        });
                        continue;
                    }
                }
            }
            return Err(FormulaError::invalid_ref(format!(
                "Invalid absolute cell reference near '{}'.",
                &input[start..input.len().min(start + 8)]
            )));
        }

        // Identifiers, function names, sheet names, or cell references (A1, A$1, AA12)
        if b.is_ascii_alphabetic() || b == b'_' {
            // Check first if this is a mixed cell ref with '$' like A$1
            let mut p = pos;
            while p < bytes.len() && bytes[p].is_ascii_alphabetic() {
                p += 1;
            }
            if p < bytes.len() && bytes[p] == b'$' {
                let mut q = p + 1;
                while q < bytes.len() && bytes[q].is_ascii_digit() {
                    q += 1;
                }
                if q > p + 1 && (q == bytes.len() || !(bytes[q].is_ascii_alphanumeric() || bytes[q] == b'_')) {
                    let slice = &input[start..q];
                    if let Some(cell_ref) = CellRef::parse(slice) {
                        pos = q;
                        tokens.push(Token {
                            kind: TokenKind::CellRef(cell_ref),
                            span: Span { start, end: pos },
                        });
                        continue;
                    }
                }
            }

            // Standard identifier (letters, digits, underscore, dot for functions like STDEV.S)
            while pos < bytes.len()
                && (bytes[pos].is_ascii_alphanumeric() || bytes[pos] == b'_' || bytes[pos] == b'.')
            {
                pos += 1;
            }
            let ident = &input[start..pos];

            // Look ahead: if followed by '(' or '!', keep as Ident (function call or sheet name).
            // Otherwise if it parses as a valid CellRef (and isn't a pure word), emit CellRef.
            let mut look = pos;
            while look < bytes.len() && bytes[look].is_ascii_whitespace() {
                look += 1;
            }
            let next_ch = bytes.get(look).copied();
            if next_ch != Some(b'(') && next_ch != Some(b'!') {
                if let Some(cell_ref) = CellRef::parse(ident) {
                    tokens.push(Token {
                        kind: TokenKind::CellRef(cell_ref),
                        span: Span { start, end: pos },
                    });
                    continue;
                }
            }

            tokens.push(Token {
                kind: TokenKind::Ident(ident.to_string()),
                span: Span { start, end: pos },
            });
            continue;
        }

        // Two-character operators
        if pos + 1 < bytes.len() {
            let pair = &bytes[pos..pos + 2];
            let two_tok = match pair {
                b"<>" | b"!=" => Some(TokenKind::Neq),
                b"<=" => Some(TokenKind::Lte),
                b">=" => Some(TokenKind::Gte),
                _ => None,
            };
            if let Some(kind) = two_tok {
                pos += 2;
                tokens.push(Token {
                    kind,
                    span: Span { start, end: pos },
                });
                continue;
            }
        }

        // Single-character operators and delimiters
        let single_tok = match b {
            b'+' => Some(TokenKind::Plus),
            b'-' => Some(TokenKind::Minus),
            b'*' => Some(TokenKind::Star),
            b'/' => Some(TokenKind::Slash),
            b'^' => Some(TokenKind::Caret),
            b'&' => Some(TokenKind::Amp),
            b'%' => Some(TokenKind::Percent),
            b'=' => Some(TokenKind::Eq),
            b'<' => Some(TokenKind::Lt),
            b'>' => Some(TokenKind::Gt),
            b'(' => Some(TokenKind::LParen),
            b')' => Some(TokenKind::RParen),
            b',' => Some(TokenKind::Comma),
            b':' => Some(TokenKind::Colon),
            b'!' => Some(TokenKind::Bang),
            _ => None,
        };

        if let Some(kind) = single_tok {
            pos += 1;
            tokens.push(Token {
                kind,
                span: Span { start, end: pos },
            });
            continue;
        }

        let ch = input[pos..].chars().next().unwrap();
        return Err(FormulaError::value_err(format!(
            "Unexpected character '{ch}' at position {pos}."
        )));
    }

    Ok(tokens)
}
