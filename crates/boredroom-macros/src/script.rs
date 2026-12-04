use crate::actions::{MacroAction, TextAlign, ToastLevel};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt;

/// Runtime value in Boredroom's embedded scripting DSL.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum ScriptValue {
    Int(i64),
    Float(f64),
    String(String),
    Bool(bool),
    List(Vec<ScriptValue>),
    Null,
}

impl ScriptValue {
    pub fn to_string_value(&self) -> String {
        match self {
            Self::Int(i) => i.to_string(),
            Self::Float(f) => {
                if f.fract().abs() < 1e-12 && f.abs() < 1e15 {
                    format!("{}", f.round() as i64)
                } else {
                    format!("{f}")
                }
            }
            Self::String(s) => s.clone(),
            Self::Bool(b) => b.to_string(),
            Self::List(items) => {
                let inner: Vec<String> = items.iter().map(Self::to_string_value).collect();
                format!("[{}]", inner.join(", "))
            }
            Self::Null => String::new(),
        }
    }

    pub fn as_bool(&self) -> bool {
        match self {
            Self::Bool(b) => *b,
            Self::Int(i) => *i != 0,
            Self::Float(f) => *f != 0.0,
            Self::String(s) => !s.is_empty(),
            Self::List(v) => !v.is_empty(),
            Self::Null => false,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Self::Int(i) => Some(*i as f64),
            Self::Float(f) => Some(*f),
            Self::String(s) => s.trim().parse::<f64>().ok(),
            _ => None,
        }
    }

    pub fn as_i64(&self) -> Option<i64> {
        match self {
            Self::Int(i) => Some(*i),
            Self::Float(f) => Some(f.trunc() as i64),
            Self::String(s) => s.trim().parse::<i64>().ok(),
            _ => None,
        }
    }

    pub fn as_string_list(&self) -> Option<Vec<String>> {
        match self {
            Self::List(items) => Some(items.iter().map(Self::to_string_value).collect()),
            Self::String(s) => Some(vec![s.clone()]),
            _ => None,
        }
    }
}

/// Clear-first, funny-second error returned by script parsing or execution.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScriptError {
    pub line: usize,
    pub col: usize,
    pub clear: String,
    pub quip: String,
}

impl ScriptError {
    pub fn new(line: usize, col: usize, clear: impl Into<String>, quip: impl Into<String>) -> Self {
        Self {
            line,
            col,
            clear: clear.into(),
            quip: quip.into(),
        }
    }

    pub fn syntax(line: usize, col: usize, clear: impl Into<String>) -> Self {
        Self::new(
            line,
            col,
            clear,
            "The macro parser squinted hard and still couldn't read that line.",
        )
    }

    pub fn runtime(line: usize, clear: impl Into<String>) -> Self {
        Self::new(
            line,
            1,
            clear,
            "Your script tried something bold and got gently escorted out by HR.",
        )
    }

    pub fn full_message(&self) -> String {
        format!(
            "Line {}:{}: {} ({})",
            self.line, self.col, self.clear, self.quip
        )
    }
}

impl fmt::Display for ScriptError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.full_message())
    }
}

impl std::error::Error for ScriptError {}

/// One step in a script's execution trace.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TraceEntry {
    pub step: usize,
    pub line: usize,
    pub message: String,
    pub emitted_action: Option<MacroAction>,
}

/// Result of running a Boredroom script.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScriptRunResult {
    pub actions: Vec<MacroAction>,
    pub trace: Vec<TraceEntry>,
    pub final_vars: HashMap<String, ScriptValue>,
    pub steps_executed: usize,
}

// ============================================================
// AST
// ============================================================

#[derive(Debug, Clone, PartialEq)]
pub struct ScriptAst {
    pub statements: Vec<Stmt>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Stmt {
    pub line: usize,
    pub kind: StmtKind,
}

#[derive(Debug, Clone, PartialEq)]
pub enum StmtKind {
    Let {
        name: String,
        value: Expr,
    },
    Assign {
        name: String,
        value: Expr,
    },
    If {
        cond: Expr,
        then_body: Vec<Stmt>,
        else_body: Vec<Stmt>,
    },
    ForRange {
        var: String,
        start: Expr,
        end: Expr,
        inclusive: bool,
        body: Vec<Stmt>,
    },
    ForEach {
        var: String,
        iterable: Expr,
        body: Vec<Stmt>,
    },
    Break,
    Continue,
    ExprStmt(Expr),
}

#[derive(Debug, Clone, PartialEq)]
pub struct CallArg {
    pub name: Option<String>,
    pub value: Expr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnOp {
    Neg,
    Not,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BinOp {
    Add,
    Sub,
    Mul,
    Div,
    Mod,
    Eq,
    Neq,
    Lt,
    Lte,
    Gt,
    Gte,
    And,
    Or,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Expr {
    pub line: usize,
    pub kind: ExprKind,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ExprKind {
    Int(i64),
    Float(f64),
    String(String),
    Bool(bool),
    Null,
    Ident(String),
    List(Vec<Expr>),
    Index {
        target: Box<Expr>,
        index: Box<Expr>,
    },
    Unary {
        op: UnOp,
        expr: Box<Expr>,
    },
    Binary {
        op: BinOp,
        left: Box<Expr>,
        right: Box<Expr>,
    },
    Call {
        name: String,
        args: Vec<CallArg>,
    },
}

// ============================================================
// Lexer
// ============================================================

#[derive(Debug, Clone, PartialEq)]
enum TokKind {
    Let,
    For,
    In,
    If,
    Else,
    Break,
    Continue,
    True,
    False,
    Null,
    AndKw,
    OrKw,
    NotKw,

    Ident(String),
    Int(i64),
    Float(f64),
    Str(String),

    LParen,
    RParen,
    LBrace,
    RBrace,
    LBracket,
    RBracket,
    Comma,
    Semi,
    DotDot,
    DotDotEq,

    Eq,
    EqEq,
    Neq,
    Lt,
    Lte,
    Gt,
    Gte,
    Plus,
    Minus,
    Star,
    Slash,
    Percent,
    Bang,
    AmpAmp,
    PipePipe,
}

#[derive(Debug, Clone)]
struct Tok {
    kind: TokKind,
    line: usize,
    col: usize,
}

fn lex_script(src: &str) -> Result<Vec<Tok>, ScriptError> {
    let mut tokens = Vec::new();
    let chars: Vec<char> = src.chars().collect();
    let mut i = 0;
    let mut line = 1usize;
    let mut col = 1usize;

    while i < chars.len() {
        let ch = chars[i];
        if ch == '\n' {
            i += 1;
            line += 1;
            col = 1;
            continue;
        }
        if ch.is_whitespace() {
            i += 1;
            col += 1;
            continue;
        }
        // Line comment //
        if ch == '/' && i + 1 < chars.len() && chars[i + 1] == '/' {
            while i < chars.len() && chars[i] != '\n' {
                i += 1;
            }
            continue;
        }

        let start_col = col;

        // String literal
        if ch == '"' {
            i += 1;
            col += 1;
            let mut s = String::new();
            let mut closed = false;
            while i < chars.len() {
                let c = chars[i];
                if c == '\\' && i + 1 < chars.len() {
                    i += 1;
                    col += 1;
                    let esc = match chars[i] {
                        'n' => '\n',
                        'r' => '\r',
                        't' => '\t',
                        '"' => '"',
                        '\\' => '\\',
                        other => other,
                    };
                    s.push(esc);
                    i += 1;
                    col += 1;
                } else if c == '"' {
                    i += 1;
                    col += 1;
                    closed = true;
                    break;
                } else {
                    if c == '\n' {
                        line += 1;
                        col = 1;
                    } else {
                        col += 1;
                    }
                    s.push(c);
                    i += 1;
                }
            }
            if !closed {
                return Err(ScriptError::syntax(
                    line,
                    start_col,
                    "Unterminated string literal.",
                ));
            }
            tokens.push(Tok {
                kind: TokKind::Str(s),
                line,
                col: start_col,
            });
            continue;
        }

        // Number literal
        if ch.is_ascii_digit() {
            let start = i;
            let mut is_float = false;
            while i < chars.len() && chars[i].is_ascii_digit() {
                i += 1;
                col += 1;
            }
            // Beware of range operator `2..10`! Only consume `.` as decimal if followed by a digit.
            if i + 1 < chars.len() && chars[i] == '.' && chars[i + 1].is_ascii_digit() {
                is_float = true;
                i += 1;
                col += 1;
                while i < chars.len() && chars[i].is_ascii_digit() {
                    i += 1;
                    col += 1;
                }
            }
            let raw: String = chars[start..i].iter().collect();
            let kind = if is_float {
                let f = raw.parse::<f64>().map_err(|_| {
                    ScriptError::syntax(line, start_col, format!("Invalid float '{raw}'."))
                })?;
                TokKind::Float(f)
            } else {
                let n = raw.parse::<i64>().map_err(|_| {
                    ScriptError::syntax(line, start_col, format!("Invalid integer '{raw}'."))
                })?;
                TokKind::Int(n)
            };
            tokens.push(Tok {
                kind,
                line,
                col: start_col,
            });
            continue;
        }

        // Identifier or keyword
        if ch.is_ascii_alphabetic() || ch == '_' {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
                i += 1;
                col += 1;
            }
            let word: String = chars[start..i].iter().collect();
            let kind = match word.as_str() {
                "let" => TokKind::Let,
                "for" => TokKind::For,
                "in" => TokKind::In,
                "if" => TokKind::If,
                "else" => TokKind::Else,
                "break" => TokKind::Break,
                "continue" => TokKind::Continue,
                "true" => TokKind::True,
                "false" => TokKind::False,
                "null" => TokKind::Null,
                "and" => TokKind::AndKw,
                "or" => TokKind::OrKw,
                "not" => TokKind::NotKw,
                _ => TokKind::Ident(word),
            };
            tokens.push(Tok {
                kind,
                line,
                col: start_col,
            });
            continue;
        }

        // Multi-char operators
        let next = chars.get(i + 1).copied();
        let next2 = chars.get(i + 2).copied();
        if ch == '.' && next == Some('.') && next2 == Some('=') {
            tokens.push(Tok {
                kind: TokKind::DotDotEq,
                line,
                col: start_col,
            });
            i += 3;
            col += 3;
            continue;
        }
        let two = match (ch, next) {
            ('.', Some('.')) => Some(TokKind::DotDot),
            ('=', Some('=')) => Some(TokKind::EqEq),
            ('!', Some('=')) => Some(TokKind::Neq),
            ('<', Some('=')) => Some(TokKind::Lte),
            ('>', Some('=')) => Some(TokKind::Gte),
            ('&', Some('&')) => Some(TokKind::AmpAmp),
            ('|', Some('|')) => Some(TokKind::PipePipe),
            _ => None,
        };
        if let Some(kind) = two {
            tokens.push(Tok {
                kind,
                line,
                col: start_col,
            });
            i += 2;
            col += 2;
            continue;
        }

        // Single-char tokens
        let single = match ch {
            '(' => Some(TokKind::LParen),
            ')' => Some(TokKind::RParen),
            '{' => Some(TokKind::LBrace),
            '}' => Some(TokKind::RBrace),
            '[' => Some(TokKind::LBracket),
            ']' => Some(TokKind::RBracket),
            ',' => Some(TokKind::Comma),
            ';' => Some(TokKind::Semi),
            '=' => Some(TokKind::Eq),
            '<' => Some(TokKind::Lt),
            '>' => Some(TokKind::Gt),
            '+' => Some(TokKind::Plus),
            '-' => Some(TokKind::Minus),
            '*' => Some(TokKind::Star),
            '/' => Some(TokKind::Slash),
            '%' => Some(TokKind::Percent),
            '!' => Some(TokKind::Bang),
            _ => None,
        };
        if let Some(kind) = single {
            tokens.push(Tok {
                kind,
                line,
                col: start_col,
            });
            i += 1;
            col += 1;
            continue;
        }

        return Err(ScriptError::syntax(
            line,
            start_col,
            format!("Unexpected character '{ch}'."),
        ));
    }

    Ok(tokens)
}

// ============================================================
// Parser
// ============================================================

/// Parse Boredroom Script source into a safe AST.
pub fn parse_script(source: &str) -> Result<ScriptAst, ScriptError> {
    let tokens = lex_script(source)?;
    let mut parser = ScriptParser { tokens, pos: 0 };
    let mut statements = Vec::new();
    while !parser.is_eof() {
        parser.skip_semis();
        if parser.is_eof() {
            break;
        }
        statements.push(parser.parse_stmt()?);
    }
    Ok(ScriptAst { statements })
}

struct ScriptParser {
    tokens: Vec<Tok>,
    pos: usize,
}

impl ScriptParser {
    fn is_eof(&self) -> bool {
        self.pos >= self.tokens.len()
    }

    fn peek(&self) -> Option<&Tok> {
        self.tokens.get(self.pos)
    }

    fn peek_kind(&self) -> Option<&TokKind> {
        self.peek().map(|t| &t.kind)
    }

    fn peek_next_kind(&self) -> Option<&TokKind> {
        self.tokens.get(self.pos + 1).map(|t| &t.kind)
    }

    fn current_loc(&self) -> (usize, usize) {
        self.peek()
            .map(|t| (t.line, t.col))
            .or_else(|| self.tokens.last().map(|t| (t.line, t.col)))
            .unwrap_or((1, 1))
    }

    fn advance(&mut self) -> Option<Tok> {
        if self.pos < self.tokens.len() {
            let t = self.tokens[self.pos].clone();
            self.pos += 1;
            Some(t)
        } else {
            None
        }
    }

    fn skip_semis(&mut self) {
        while matches!(self.peek_kind(), Some(TokKind::Semi)) {
            self.advance();
        }
    }

    fn expect_kind(&mut self, expected: &TokKind, desc: &str) -> Result<Tok, ScriptError> {
        let (line, col) = self.current_loc();
        match self.peek() {
            Some(tok) if &tok.kind == expected => Ok(self.advance().unwrap()),
            Some(tok) => Err(ScriptError::syntax(
                tok.line,
                tok.col,
                format!("Expected {desc}, found {:?}.", tok.kind),
            )),
            None => Err(ScriptError::syntax(
                line,
                col,
                format!("Expected {desc}, reached end of script."),
            )),
        }
    }

    fn parse_block(&mut self) -> Result<Vec<Stmt>, ScriptError> {
        self.expect_kind(&TokKind::LBrace, "'{'")?;
        let mut stmts = Vec::new();
        while !self.is_eof() {
            self.skip_semis();
            if matches!(self.peek_kind(), Some(TokKind::RBrace)) {
                self.advance();
                return Ok(stmts);
            }
            stmts.push(self.parse_stmt()?);
        }
        let (line, col) = self.current_loc();
        Err(ScriptError::syntax(line, col, "Missing closing '}'."))
    }

    fn parse_stmt(&mut self) -> Result<Stmt, ScriptError> {
        let (line, col) = self.current_loc();
        match self.peek_kind() {
            Some(TokKind::Let) => {
                self.advance();
                let name = match self.advance().map(|t| t.kind) {
                    Some(TokKind::Ident(n)) => n,
                    other => {
                        return Err(ScriptError::syntax(
                            line,
                            col,
                            format!("Expected variable name after 'let', found {:?}.", other),
                        ))
                    }
                };
                self.expect_kind(&TokKind::Eq, "'='")?;
                let value = self.parse_expr()?;
                self.skip_semis();
                Ok(Stmt {
                    line,
                    kind: StmtKind::Let { name, value },
                })
            }
            Some(TokKind::If) => {
                self.advance();
                let cond = self.parse_expr()?;
                let then_body = self.parse_block()?;
                let else_body = if matches!(self.peek_kind(), Some(TokKind::Else)) {
                    self.advance();
                    if matches!(self.peek_kind(), Some(TokKind::If)) {
                        vec![self.parse_stmt()?]
                    } else {
                        self.parse_block()?
                    }
                } else {
                    Vec::new()
                };
                Ok(Stmt {
                    line,
                    kind: StmtKind::If {
                        cond,
                        then_body,
                        else_body,
                    },
                })
            }
            Some(TokKind::For) => {
                self.advance();
                let var = match self.advance().map(|t| t.kind) {
                    Some(TokKind::Ident(n)) => n,
                    other => {
                        return Err(ScriptError::syntax(
                            line,
                            col,
                            format!("Expected loop variable after 'for', found {:?}.", other),
                        ))
                    }
                };
                self.expect_kind(&TokKind::In, "'in'")?;
                let first = self.parse_expr()?;
                if matches!(self.peek_kind(), Some(TokKind::DotDot | TokKind::DotDotEq)) {
                    let inclusive = matches!(self.advance().unwrap().kind, TokKind::DotDotEq);
                    let end = self.parse_expr()?;
                    let body = self.parse_block()?;
                    Ok(Stmt {
                        line,
                        kind: StmtKind::ForRange {
                            var,
                            start: first,
                            end,
                            inclusive,
                            body,
                        },
                    })
                } else {
                    let body = self.parse_block()?;
                    Ok(Stmt {
                        line,
                        kind: StmtKind::ForEach {
                            var,
                            iterable: first,
                            body,
                        },
                    })
                }
            }
            Some(TokKind::Break) => {
                self.advance();
                self.skip_semis();
                Ok(Stmt {
                    line,
                    kind: StmtKind::Break,
                })
            }
            Some(TokKind::Continue) => {
                self.advance();
                self.skip_semis();
                Ok(Stmt {
                    line,
                    kind: StmtKind::Continue,
                })
            }
            Some(TokKind::Ident(_)) if matches!(self.peek_next_kind(), Some(TokKind::Eq)) => {
                let name = match self.advance().unwrap().kind {
                    TokKind::Ident(n) => n,
                    _ => unreachable!(),
                };
                self.advance(); // '='
                let value = self.parse_expr()?;
                self.skip_semis();
                Ok(Stmt {
                    line,
                    kind: StmtKind::Assign { name, value },
                })
            }
            _ => {
                let expr = self.parse_expr()?;
                self.skip_semis();
                Ok(Stmt {
                    line,
                    kind: StmtKind::ExprStmt(expr),
                })
            }
        }
    }

    fn parse_expr(&mut self) -> Result<Expr, ScriptError> {
        self.parse_or()
    }

    fn parse_or(&mut self) -> Result<Expr, ScriptError> {
        let mut left = self.parse_and()?;
        while matches!(self.peek_kind(), Some(TokKind::PipePipe | TokKind::OrKw)) {
            let line = self.advance().unwrap().line;
            let right = self.parse_and()?;
            left = Expr {
                line,
                kind: ExprKind::Binary {
                    op: BinOp::Or,
                    left: Box::new(left),
                    right: Box::new(right),
                },
            };
        }
        Ok(left)
    }

    fn parse_and(&mut self) -> Result<Expr, ScriptError> {
        let mut left = self.parse_equality()?;
        while matches!(self.peek_kind(), Some(TokKind::AmpAmp | TokKind::AndKw)) {
            let line = self.advance().unwrap().line;
            let right = self.parse_equality()?;
            left = Expr {
                line,
                kind: ExprKind::Binary {
                    op: BinOp::And,
                    left: Box::new(left),
                    right: Box::new(right),
                },
            };
        }
        Ok(left)
    }

    fn parse_equality(&mut self) -> Result<Expr, ScriptError> {
        let mut left = self.parse_comparison()?;
        while let Some(op) = self.peek_kind().and_then(|k| match k {
            TokKind::EqEq => Some(BinOp::Eq),
            TokKind::Neq => Some(BinOp::Neq),
            _ => None,
        }) {
            let line = self.advance().unwrap().line;
            let right = self.parse_comparison()?;
            left = Expr {
                line,
                kind: ExprKind::Binary {
                    op,
                    left: Box::new(left),
                    right: Box::new(right),
                },
            };
        }
        Ok(left)
    }

    fn parse_comparison(&mut self) -> Result<Expr, ScriptError> {
        let mut left = self.parse_additive()?;
        while let Some(op) = self.peek_kind().and_then(|k| match k {
            TokKind::Lt => Some(BinOp::Lt),
            TokKind::Lte => Some(BinOp::Lte),
            TokKind::Gt => Some(BinOp::Gt),
            TokKind::Gte => Some(BinOp::Gte),
            _ => None,
        }) {
            let line = self.advance().unwrap().line;
            let right = self.parse_additive()?;
            left = Expr {
                line,
                kind: ExprKind::Binary {
                    op,
                    left: Box::new(left),
                    right: Box::new(right),
                },
            };
        }
        Ok(left)
    }

    fn parse_additive(&mut self) -> Result<Expr, ScriptError> {
        let mut left = self.parse_multiplicative()?;
        while let Some(op) = self.peek_kind().and_then(|k| match k {
            TokKind::Plus => Some(BinOp::Add),
            TokKind::Minus => Some(BinOp::Sub),
            _ => None,
        }) {
            let line = self.advance().unwrap().line;
            let right = self.parse_multiplicative()?;
            left = Expr {
                line,
                kind: ExprKind::Binary {
                    op,
                    left: Box::new(left),
                    right: Box::new(right),
                },
            };
        }
        Ok(left)
    }

    fn parse_multiplicative(&mut self) -> Result<Expr, ScriptError> {
        let mut left = self.parse_unary()?;
        while let Some(op) = self.peek_kind().and_then(|k| match k {
            TokKind::Star => Some(BinOp::Mul),
            TokKind::Slash => Some(BinOp::Div),
            TokKind::Percent => Some(BinOp::Mod),
            _ => None,
        }) {
            let line = self.advance().unwrap().line;
            let right = self.parse_unary()?;
            left = Expr {
                line,
                kind: ExprKind::Binary {
                    op,
                    left: Box::new(left),
                    right: Box::new(right),
                },
            };
        }
        Ok(left)
    }

    fn parse_unary(&mut self) -> Result<Expr, ScriptError> {
        match self.peek_kind() {
            Some(TokKind::Minus) => {
                let line = self.advance().unwrap().line;
                let expr = self.parse_unary()?;
                Ok(Expr {
                    line,
                    kind: ExprKind::Unary {
                        op: UnOp::Neg,
                        expr: Box::new(expr),
                    },
                })
            }
            Some(TokKind::Bang | TokKind::NotKw) => {
                let line = self.advance().unwrap().line;
                let expr = self.parse_unary()?;
                Ok(Expr {
                    line,
                    kind: ExprKind::Unary {
                        op: UnOp::Not,
                        expr: Box::new(expr),
                    },
                })
            }
            _ => self.parse_postfix(),
        }
    }

    fn parse_postfix(&mut self) -> Result<Expr, ScriptError> {
        let mut expr = self.parse_primary()?;
        while matches!(self.peek_kind(), Some(TokKind::LBracket)) {
            let line = self.advance().unwrap().line;
            let index = self.parse_expr()?;
            self.expect_kind(&TokKind::RBracket, "']'")?;
            expr = Expr {
                line,
                kind: ExprKind::Index {
                    target: Box::new(expr),
                    index: Box::new(index),
                },
            };
        }
        Ok(expr)
    }

    fn parse_primary(&mut self) -> Result<Expr, ScriptError> {
        let (line, col) = self.current_loc();
        let Some(tok) = self.advance() else {
            return Err(ScriptError::syntax(
                line,
                col,
                "Unexpected end of script; expected expression.",
            ));
        };
        match tok.kind {
            TokKind::Int(n) => Ok(Expr {
                line: tok.line,
                kind: ExprKind::Int(n),
            }),
            TokKind::Float(f) => Ok(Expr {
                line: tok.line,
                kind: ExprKind::Float(f),
            }),
            TokKind::Str(s) => Ok(Expr {
                line: tok.line,
                kind: ExprKind::String(s),
            }),
            TokKind::True => Ok(Expr {
                line: tok.line,
                kind: ExprKind::Bool(true),
            }),
            TokKind::False => Ok(Expr {
                line: tok.line,
                kind: ExprKind::Bool(false),
            }),
            TokKind::Null => Ok(Expr {
                line: tok.line,
                kind: ExprKind::Null,
            }),
            TokKind::LParen => {
                let inner = self.parse_expr()?;
                self.expect_kind(&TokKind::RParen, "')'")?;
                Ok(inner)
            }
            TokKind::LBracket => {
                let mut items = Vec::new();
                while !matches!(self.peek_kind(), Some(TokKind::RBracket)) {
                    items.push(self.parse_expr()?);
                    if matches!(self.peek_kind(), Some(TokKind::Comma)) {
                        self.advance();
                    } else {
                        break;
                    }
                }
                self.expect_kind(&TokKind::RBracket, "']'")?;
                Ok(Expr {
                    line: tok.line,
                    kind: ExprKind::List(items),
                })
            }
            TokKind::Ident(name) => {
                if matches!(self.peek_kind(), Some(TokKind::LParen)) {
                    self.advance(); // '('
                    let mut args = Vec::new();
                    while !matches!(self.peek_kind(), Some(TokKind::RParen)) {
                        // Support named/keyword arguments `key=value`
                        if let Some(TokKind::Ident(_)) = self.peek_kind() {
                            if matches!(self.peek_next_kind(), Some(TokKind::Eq)) {
                                let arg_name = match self.advance().unwrap().kind {
                                    TokKind::Ident(k) => k,
                                    _ => unreachable!(),
                                };
                                self.advance(); // '='
                                let val = self.parse_expr()?;
                                args.push(CallArg {
                                    name: Some(arg_name),
                                    value: val,
                                });
                            } else {
                                args.push(CallArg {
                                    name: None,
                                    value: self.parse_expr()?,
                                });
                            }
                        } else {
                            args.push(CallArg {
                                name: None,
                                value: self.parse_expr()?,
                            });
                        }

                        if matches!(self.peek_kind(), Some(TokKind::Comma)) {
                            self.advance();
                        } else {
                            break;
                        }
                    }
                    self.expect_kind(&TokKind::RParen, "')'")?;
                    Ok(Expr {
                        line: tok.line,
                        kind: ExprKind::Call { name, args },
                    })
                } else {
                    Ok(Expr {
                        line: tok.line,
                        kind: ExprKind::Ident(name),
                    })
                }
            }
            other => Err(ScriptError::syntax(
                tok.line,
                tok.col,
                format!("Unexpected token {:?} in expression.", other),
            )),
        }
    }
}

// ============================================================
// Evaluator / ScriptEngine
// ============================================================

enum Flow {
    Normal,
    Break,
    Continue,
}

/// Safe, deterministic, pure-Rust embedded automation script engine.
#[derive(Debug, Clone)]
pub struct ScriptEngine {
    pub max_steps: usize,
    pub max_loop_iterations: usize,
    initial_vars: HashMap<String, ScriptValue>,
}

impl Default for ScriptEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl ScriptEngine {
    pub fn new() -> Self {
        Self {
            max_steps: 10_000,
            max_loop_iterations: 5_000,
            initial_vars: HashMap::new(),
        }
    }

    pub fn with_max_steps(mut self, max_steps: usize) -> Self {
        self.max_steps = max_steps;
        self
    }

    pub fn set_var(&mut self, name: impl Into<String>, value: ScriptValue) {
        self.initial_vars.insert(name.into(), value);
    }

    pub fn run(&self, source: &str) -> Result<ScriptRunResult, ScriptError> {
        let ast = parse_script(source)?;
        self.run_ast(&ast)
    }

    pub fn run_ast(&self, ast: &ScriptAst) -> Result<ScriptRunResult, ScriptError> {
        let mut runner = Runner {
            vars: self.initial_vars.clone(),
            actions: Vec::new(),
            trace: Vec::new(),
            steps: 0,
            max_steps: self.max_steps,
            max_loop_iterations: self.max_loop_iterations,
            depth: 0,
        };
        runner.exec_block(&ast.statements)?;
        Ok(ScriptRunResult {
            actions: runner.actions,
            trace: runner.trace,
            final_vars: runner.vars,
            steps_executed: runner.steps,
        })
    }
}

/// Parse and run a Boredroom Script with default safety limits.
pub fn run_script(source: &str) -> Result<ScriptRunResult, ScriptError> {
    ScriptEngine::new().run(source)
}

struct Runner {
    vars: HashMap<String, ScriptValue>,
    actions: Vec<MacroAction>,
    trace: Vec<TraceEntry>,
    steps: usize,
    max_steps: usize,
    max_loop_iterations: usize,
    depth: usize,
}

impl Runner {
    fn tick(&mut self, line: usize) -> Result<(), ScriptError> {
        self.steps += 1;
        if self.steps > self.max_steps {
            return Err(ScriptError::new(
                line,
                1,
                format!("Script exceeded maximum step budget ({}).", self.max_steps),
                "We stopped this loop before your browser fan achieved lift-off.",
            ));
        }
        Ok(())
    }

    fn emit(&mut self, line: usize, action: MacroAction) {
        let desc = action.describe();
        self.actions.push(action.clone());
        self.trace.push(TraceEntry {
            step: self.steps,
            line,
            message: desc,
            emitted_action: Some(action),
        });
    }

    fn exec_block(&mut self, stmts: &[Stmt]) -> Result<Flow, ScriptError> {
        self.depth += 1;
        if self.depth > 64 {
            return Err(ScriptError::runtime(
                stmts.first().map_or(1, |s| s.line),
                "Maximum block nesting depth (64) exceeded.",
            ));
        }
        let mut flow = Flow::Normal;
        for stmt in stmts {
            match self.exec_stmt(stmt)? {
                Flow::Normal => {}
                Flow::Break => {
                    flow = Flow::Break;
                    break;
                }
                Flow::Continue => {
                    flow = Flow::Continue;
                    break;
                }
            }
        }
        self.depth -= 1;
        Ok(flow)
    }

    fn exec_stmt(&mut self, stmt: &Stmt) -> Result<Flow, ScriptError> {
        self.tick(stmt.line)?;
        match &stmt.kind {
            StmtKind::Let { name, value } => {
                let v = self.eval_expr(value)?;
                self.vars.insert(name.clone(), v);
                Ok(Flow::Normal)
            }
            StmtKind::Assign { name, value } => {
                let v = self.eval_expr(value)?;
                if !self.vars.contains_key(name) {
                    return Err(ScriptError::runtime(
                        stmt.line,
                        format!("Cannot assign to undeclared variable '{name}'. Use 'let {name} = ...' first."),
                    ));
                }
                self.vars.insert(name.clone(), v);
                Ok(Flow::Normal)
            }
            StmtKind::If {
                cond,
                then_body,
                else_body,
            } => {
                let c = self.eval_expr(cond)?.as_bool();
                if c {
                    self.exec_block(then_body)
                } else if !else_body.is_empty() {
                    self.exec_block(else_body)
                } else {
                    Ok(Flow::Normal)
                }
            }
            StmtKind::ForRange {
                var,
                start,
                end,
                inclusive,
                body,
            } => {
                let s = self.eval_expr(start)?.as_i64().ok_or_else(|| {
                    ScriptError::runtime(stmt.line, "Loop range start must be an integer.")
                })?;
                let e = self.eval_expr(end)?.as_i64().ok_or_else(|| {
                    ScriptError::runtime(stmt.line, "Loop range end must be an integer.")
                })?;
                let end_excl = if *inclusive { e.saturating_add(1) } else { e };
                let count = (end_excl - s).max(0) as usize;
                if count > self.max_loop_iterations {
                    return Err(ScriptError::runtime(
                        stmt.line,
                        format!(
                            "Loop range of {count} iterations exceeds safety limit ({}).",
                            self.max_loop_iterations
                        ),
                    ));
                }
                for val in s..end_excl {
                    self.vars.insert(var.clone(), ScriptValue::Int(val));
                    match self.exec_block(body)? {
                        Flow::Normal | Flow::Continue => {}
                        Flow::Break => break,
                    }
                }
                Ok(Flow::Normal)
            }
            StmtKind::ForEach {
                var,
                iterable,
                body,
            } => {
                let list = match self.eval_expr(iterable)? {
                    ScriptValue::List(items) => items,
                    other => {
                        return Err(ScriptError::runtime(
                            stmt.line,
                            format!("Cannot iterate over non-list value '{}'.", other.to_string_value()),
                        ))
                    }
                };
                if list.len() > self.max_loop_iterations {
                    return Err(ScriptError::runtime(
                        stmt.line,
                        format!(
                            "Loop over {} items exceeds safety limit ({}).",
                            list.len(),
                            self.max_loop_iterations
                        ),
                    ));
                }
                for item in list {
                    self.vars.insert(var.clone(), item);
                    match self.exec_block(body)? {
                        Flow::Normal | Flow::Continue => {}
                        Flow::Break => break,
                    }
                }
                Ok(Flow::Normal)
            }
            StmtKind::Break => Ok(Flow::Break),
            StmtKind::Continue => Ok(Flow::Continue),
            StmtKind::ExprStmt(expr) => {
                self.eval_expr(expr)?;
                Ok(Flow::Normal)
            }
        }
    }

    fn eval_expr(&mut self, expr: &Expr) -> Result<ScriptValue, ScriptError> {
        match &expr.kind {
            ExprKind::Int(i) => Ok(ScriptValue::Int(*i)),
            ExprKind::Float(f) => Ok(ScriptValue::Float(*f)),
            ExprKind::String(s) => Ok(ScriptValue::String(s.clone())),
            ExprKind::Bool(b) => Ok(ScriptValue::Bool(*b)),
            ExprKind::Null => Ok(ScriptValue::Null),
            ExprKind::Ident(name) => self.vars.get(name).cloned().ok_or_else(|| {
                ScriptError::runtime(expr.line, format!("Undefined variable '{name}'."))
            }),
            ExprKind::List(items) => {
                let mut out = Vec::with_capacity(items.len());
                for item in items {
                    out.push(self.eval_expr(item)?);
                }
                Ok(ScriptValue::List(out))
            }
            ExprKind::Index { target, index } => {
                let t = self.eval_expr(target)?;
                let idx = self.eval_expr(index)?.as_i64().ok_or_else(|| {
                    ScriptError::runtime(expr.line, "Index must be an integer.")
                })?;
                match t {
                    ScriptValue::List(items) => {
                        if idx < 0 || (idx as usize) >= items.len() {
                            return Err(ScriptError::runtime(
                                expr.line,
                                format!("List index {idx} out of bounds (len {}).", items.len()),
                            ));
                        }
                        Ok(items[idx as usize].clone())
                    }
                    _ => Err(ScriptError::runtime(
                        expr.line,
                        "Indexing is only supported on lists.",
                    )),
                }
            }
            ExprKind::Unary { op, expr: inner } => {
                let v = self.eval_expr(inner)?;
                match op {
                    UnOp::Not => Ok(ScriptValue::Bool(!v.as_bool())),
                    UnOp::Neg => match v {
                        ScriptValue::Int(i) => Ok(ScriptValue::Int(-i)),
                        ScriptValue::Float(f) => Ok(ScriptValue::Float(-f)),
                        _ => Err(ScriptError::runtime(
                            expr.line,
                            "Unary '-' requires a numeric value.",
                        )),
                    },
                }
            }
            ExprKind::Binary { op, left, right } => {
                // Short-circuit && / ||
                if *op == BinOp::And {
                    let l = self.eval_expr(left)?.as_bool();
                    return Ok(ScriptValue::Bool(l && self.eval_expr(right)?.as_bool()));
                }
                if *op == BinOp::Or {
                    let l = self.eval_expr(left)?.as_bool();
                    return Ok(ScriptValue::Bool(l || self.eval_expr(right)?.as_bool()));
                }
                let lv = self.eval_expr(left)?;
                let rv = self.eval_expr(right)?;
                eval_binop(*op, lv, rv, expr.line)
            }
            ExprKind::Call { name, args } => self.eval_call(name, args, expr.line),
        }
    }

    fn eval_call(
        &mut self,
        name: &str,
        raw_args: &[CallArg],
        line: usize,
    ) -> Result<ScriptValue, ScriptError> {
        let mut pos_args = Vec::new();
        let mut kw_args: HashMap<String, ScriptValue> = HashMap::new();
        for arg in raw_args {
            let val = self.eval_expr(&arg.value)?;
            if let Some(k) = &arg.name {
                kw_args.insert(k.to_ascii_lowercase(), val);
            } else {
                pos_args.push(val);
            }
        }

        let cmd = name.to_ascii_lowercase();
        let get_arg = |idx: usize, key: &str| -> Option<ScriptValue> {
            kw_args
                .get(key)
                .cloned()
                .or_else(|| pos_args.get(idx).cloned())
        };
        let req_str = |idx: usize, key: &str| -> Result<String, ScriptError> {
            get_arg(idx, key)
                .map(|v| v.to_string_value())
                .ok_or_else(|| {
                    ScriptError::runtime(
                        line,
                        format!("Command '{name}' missing required argument '{key}'."),
                    )
                })
        };

        match cmd.as_str() {
            // --- Helper expression functions ---
            "len" => {
                let v = pos_args.first().ok_or_else(|| {
                    ScriptError::runtime(line, "len() requires 1 argument.")
                })?;
                let n = match v {
                    ScriptValue::String(s) => s.chars().count(),
                    ScriptValue::List(l) => l.len(),
                    _ => 0,
                };
                Ok(ScriptValue::Int(n as i64))
            }
            "str" => Ok(ScriptValue::String(
                pos_args
                    .first()
                    .map(ScriptValue::to_string_value)
                    .unwrap_or_default(),
            )),
            "int" => {
                let n = pos_args
                    .first()
                    .and_then(ScriptValue::as_i64)
                    .ok_or_else(|| ScriptError::runtime(line, "int() could not convert value."))?;
                Ok(ScriptValue::Int(n))
            }
            "float" => {
                let f = pos_args
                    .first()
                    .and_then(ScriptValue::as_f64)
                    .ok_or_else(|| {
                        ScriptError::runtime(line, "float() could not convert value.")
                    })?;
                Ok(ScriptValue::Float(f))
            }
            "upper" => Ok(ScriptValue::String(
                req_str(0, "text")?.to_uppercase(),
            )),
            "lower" => Ok(ScriptValue::String(
                req_str(0, "text")?.to_lowercase(),
            )),
            "trim" => Ok(ScriptValue::String(
                req_str(0, "text")?.trim().to_string(),
            )),
            "contains" => {
                let hay = req_str(0, "text")?;
                let needle = req_str(1, "needle")?;
                Ok(ScriptValue::Bool(
                    hay.to_ascii_lowercase()
                        .contains(&needle.to_ascii_lowercase()),
                ))
            }
            "col_letter" => {
                let n = get_arg(0, "col")
                    .and_then(|v| v.as_i64())
                    .ok_or_else(|| {
                        ScriptError::runtime(line, "col_letter(n) requires a 1-based column number.")
                    })?;
                if n < 1 {
                    return Err(ScriptError::runtime(
                        line,
                        "col_letter(n) requires n >= 1 (1 = 'A').",
                    ));
                }
                Ok(ScriptValue::String(col_index_1based_to_letters(n as usize)))
            }
            "cell" => {
                let col_val = get_arg(0, "col").ok_or_else(|| {
                    ScriptError::runtime(line, "cell(col, row) requires 2 arguments.")
                })?;
                let col_str = match col_val {
                    ScriptValue::Int(n) if n >= 1 => col_index_1based_to_letters(n as usize),
                    other => other.to_string_value().to_ascii_uppercase(),
                };
                let row = get_arg(1, "row")
                    .and_then(|v| v.as_i64())
                    .ok_or_else(|| {
                        ScriptError::runtime(line, "cell(col, row) requires an integer row.")
                    })?;
                Ok(ScriptValue::String(format!("{col_str}{row}")))
            }
            "range" => {
                let a = req_str(0, "start")?;
                let b = req_str(1, "end")?;
                Ok(ScriptValue::String(format!("{a}:{b}")))
            }
            "log" => {
                let msg = pos_args
                    .iter()
                    .map(ScriptValue::to_string_value)
                    .collect::<Vec<_>>()
                    .join(" ");
                self.trace.push(TraceEntry {
                    step: self.steps,
                    line,
                    message: format!("[log] {msg}"),
                    emitted_action: None,
                });
                Ok(ScriptValue::Null)
            }

            // --- Cellmate commands ---
            "set_cell" => {
                let cell = req_str(0, "cell")?;
                let value = req_str(1, "value")?;
                self.emit(line, MacroAction::SetCell { cell, value });
                Ok(ScriptValue::Null)
            }
            "set_formula" => {
                let cell = req_str(0, "cell")?;
                let formula = req_str(1, "formula")?;
                self.emit(line, MacroAction::SetFormula { cell, formula });
                Ok(ScriptValue::Null)
            }
            "format_range" => {
                let range = req_str(0, "range")?;
                let bold = get_arg(1, "bold").map(|v| v.as_bool());
                let align = match get_arg(2, "align") {
                    Some(v) => {
                        let s = v.to_string_value();
                        Some(TextAlign::parse(&s).ok_or_else(|| {
                            ScriptError::runtime(
                                line,
                                format!("Invalid alignment '{s}'; expected left, center, or right."),
                            )
                        })?)
                    }
                    None => None,
                };
                let bg = get_arg(3, "bg").map(|v| v.to_string_value());
                let num_fmt = get_arg(4, "num_fmt").map(|v| v.to_string_value());
                self.emit(
                    line,
                    MacroAction::FormatRange {
                        range,
                        bold,
                        align,
                        bg,
                        num_fmt,
                    },
                );
                Ok(ScriptValue::Null)
            }
            "sort_range" => {
                let range = req_str(0, "range")?;
                let column = get_arg(1, "column")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(0)
                    .max(0) as usize;
                let ascending = get_arg(2, "ascending").map_or(true, |v| v.as_bool());
                self.emit(
                    line,
                    MacroAction::SortRange {
                        range,
                        column,
                        ascending,
                    },
                );
                Ok(ScriptValue::Null)
            }
            "fill_down" => {
                let range = req_str(0, "range")?;
                self.emit(line, MacroAction::FillDown { range });
                Ok(ScriptValue::Null)
            }
            "autosum_row" => {
                let range = req_str(0, "range")?;
                let target_cell = get_arg(1, "target_cell")
                    .or_else(|| kw_args.get("target").cloned())
                    .map(|v| v.to_string_value())
                    .unwrap_or_default();
                self.emit(line, MacroAction::AutoSumRow { range, target_cell });
                Ok(ScriptValue::Null)
            }
            "autosum_col" => {
                let range = req_str(0, "range")?;
                let target_cell = get_arg(1, "target_cell")
                    .or_else(|| kw_args.get("target").cloned())
                    .map(|v| v.to_string_value())
                    .unwrap_or_default();
                self.emit(line, MacroAction::AutoSumCol { range, target_cell });
                Ok(ScriptValue::Null)
            }
            "highlight_above" | "highlight_above_threshold" => {
                let range = req_str(0, "range")?;
                let threshold = get_arg(1, "threshold")
                    .and_then(|v| v.as_f64())
                    .ok_or_else(|| {
                        ScriptError::runtime(
                            line,
                            "highlight_above() requires a numeric threshold.",
                        )
                    })?;
                let bg = get_arg(2, "bg")
                    .map(|v| v.to_string_value())
                    .unwrap_or_else(|| "#fde8e8".to_string());
                self.emit(
                    line,
                    MacroAction::HighlightAboveThreshold {
                        range,
                        threshold,
                        bg,
                    },
                );
                Ok(ScriptValue::Null)
            }
            "insert_row" => {
                let index = get_arg(0, "index")
                    .and_then(|v| v.as_i64())
                    .ok_or_else(|| {
                        ScriptError::runtime(line, "insert_row() requires an integer index.")
                    })?
                    .max(0) as usize;
                self.emit(line, MacroAction::InsertRow { index });
                Ok(ScriptValue::Null)
            }
            "insert_col" => {
                let index = get_arg(0, "index")
                    .and_then(|v| v.as_i64())
                    .ok_or_else(|| {
                        ScriptError::runtime(line, "insert_col() requires an integer index.")
                    })?
                    .max(0) as usize;
                self.emit(line, MacroAction::InsertCol { index });
                Ok(ScriptValue::Null)
            }

            // --- Typo commands ---
            "insert_heading" => {
                let level = get_arg(0, "level")
                    .and_then(|v| v.as_i64())
                    .ok_or_else(|| {
                        ScriptError::runtime(line, "insert_heading(level, text) requires a level (1-3).")
                    })?
                    .clamp(1, 6) as u8;
                let text = req_str(1, "text")?;
                self.emit(line, MacroAction::InsertHeading { level, text });
                Ok(ScriptValue::Null)
            }
            "insert_paragraph" => {
                let text = req_str(0, "text")?;
                self.emit(line, MacroAction::InsertParagraph { text });
                Ok(ScriptValue::Null)
            }
            "insert_checklist" => {
                let items = if let Some(v) = kw_args.get("items") {
                    v.as_string_list().unwrap_or_default()
                } else if pos_args.len() == 1 && matches!(pos_args[0], ScriptValue::List(_)) {
                    pos_args[0].as_string_list().unwrap_or_default()
                } else {
                    pos_args.iter().map(ScriptValue::to_string_value).collect()
                };
                self.emit(line, MacroAction::InsertChecklist { items });
                Ok(ScriptValue::Null)
            }
            "insert_meeting_template" => {
                let title = req_str(0, "title")?;
                let attendees = get_arg(1, "attendees")
                    .and_then(|v| v.as_string_list())
                    .unwrap_or_default();
                self.emit(
                    line,
                    MacroAction::InsertMeetingTemplate { title, attendees },
                );
                Ok(ScriptValue::Null)
            }
            "replace_text" => {
                let find = req_str(0, "find")?;
                let replace = req_str(1, "replace")?;
                let case_sensitive = get_arg(2, "case_sensitive").map_or(false, |v| v.as_bool());
                self.emit(
                    line,
                    MacroAction::ReplaceText {
                        find,
                        replace,
                        case_sensitive,
                    },
                );
                Ok(ScriptValue::Null)
            }
            "clean_whitespace" => {
                self.emit(line, MacroAction::CleanWhitespace);
                Ok(ScriptValue::Null)
            }
            "append_word_count_summary" => {
                self.emit(line, MacroAction::AppendWordCountSummary);
                Ok(ScriptValue::Null)
            }

            // --- ReplyAll commands ---
            "add_label" => {
                let thread_id = req_str(0, "thread_id")?;
                let label = req_str(1, "label")?;
                self.emit(line, MacroAction::AddLabel { thread_id, label });
                Ok(ScriptValue::Null)
            }
            "star_thread" => {
                let thread_id = req_str(0, "thread_id")?;
                let starred = get_arg(1, "starred").map_or(true, |v| v.as_bool());
                self.emit(line, MacroAction::StarThread { thread_id, starred });
                Ok(ScriptValue::Null)
            }
            "archive_thread" => {
                let thread_id = req_str(0, "thread_id")?;
                self.emit(line, MacroAction::ArchiveThread { thread_id });
                Ok(ScriptValue::Null)
            }
            "mark_read" => {
                let thread_id = req_str(0, "thread_id")?;
                let read = get_arg(1, "read").map_or(true, |v| v.as_bool());
                self.emit(line, MacroAction::MarkRead { thread_id, read });
                Ok(ScriptValue::Null)
            }
            "snooze_thread" => {
                let thread_id = req_str(0, "thread_id")?;
                let until = req_str(1, "until")?;
                self.emit(line, MacroAction::SnoozeThread { thread_id, until });
                Ok(ScriptValue::Null)
            }

            // --- Cross-App commands ---
            "create_doc" | "create_doc_from_text" => {
                let title = req_str(0, "title")?;
                let text = req_str(1, "text")?;
                self.emit(line, MacroAction::CreateDocFromText { title, text });
                Ok(ScriptValue::Null)
            }
            "create_sheet_csv" | "create_sheet_from_csv" => {
                let title = req_str(0, "title")?;
                let csv = req_str(1, "csv")?;
                self.emit(line, MacroAction::CreateSheetFromCsv { title, csv });
                Ok(ScriptValue::Null)
            }
            "trigger_confetti" | "confetti" => {
                self.emit(line, MacroAction::TriggerConfetti);
                Ok(ScriptValue::Null)
            }
            "show_toast" => {
                let title = req_str(0, "title")?;
                let detail = get_arg(1, "detail")
                    .map(|v| v.to_string_value())
                    .unwrap_or_default();
                let level = match get_arg(2, "level") {
                    Some(v) => ToastLevel::parse(&v.to_string_value()).unwrap_or(ToastLevel::Info),
                    None => ToastLevel::Info,
                };
                let quip = get_arg(3, "quip")
                    .map(|v| v.to_string_value())
                    .filter(|s| !s.is_empty());
                self.emit(
                    line,
                    MacroAction::ShowToast {
                        level,
                        title,
                        detail,
                        quip,
                    },
                );
                Ok(ScriptValue::Null)
            }

            _ => Err(ScriptError::new(
                line,
                1,
                format!("Unknown Boredroom command or function '{name}'."),
                "That command isn't in the employee handbook.",
            )),
        }
    }
}

fn col_index_1based_to_letters(n: usize) -> String {
    let mut col = n.saturating_sub(1);
    let mut chars = Vec::new();
    loop {
        let rem = col % 26;
        chars.push((b'A' + rem as u8) as char);
        if col < 26 {
            break;
        }
        col = (col / 26) - 1;
    }
    chars.into_iter().rev().collect()
}

fn eval_binop(
    op: BinOp,
    left: ScriptValue,
    right: ScriptValue,
    line: usize,
) -> Result<ScriptValue, ScriptError> {
    match op {
        BinOp::Add => match (left, right) {
            (ScriptValue::String(a), b) => {
                Ok(ScriptValue::String(format!("{a}{}", b.to_string_value())))
            }
            (a, ScriptValue::String(b)) => {
                Ok(ScriptValue::String(format!("{}{b}", a.to_string_value())))
            }
            (ScriptValue::Int(a), ScriptValue::Int(b)) => Ok(ScriptValue::Int(a.saturating_add(b))),
            (a, b) => match (a.as_f64(), b.as_f64()) {
                (Some(x), Some(y)) => Ok(ScriptValue::Float(x + y)),
                _ => Err(ScriptError::runtime(
                    line,
                    "Cannot apply '+' to these types.",
                )),
            },
        },
        BinOp::Sub => numeric_op(left, right, line, |a, b| a - b, |a, b| a - b),
        BinOp::Mul => numeric_op(left, right, line, |a, b| a * b, |a, b| a * b),
        BinOp::Div => {
            let b_val = right.as_f64().ok_or_else(|| {
                ScriptError::runtime(line, "Division requires numeric operands.")
            })?;
            if b_val == 0.0 {
                return Err(ScriptError::new(
                    line,
                    1,
                    "Division by zero in script.",
                    "Dividing by zero is strictly prohibited outside quarterly projections.",
                ));
            }
            let a_val = left.as_f64().ok_or_else(|| {
                ScriptError::runtime(line, "Division requires numeric operands.")
            })?;
            Ok(ScriptValue::Float(a_val / b_val))
        }
        BinOp::Mod => match (left, right) {
            (ScriptValue::Int(a), ScriptValue::Int(b)) => {
                if b == 0 {
                    return Err(ScriptError::runtime(line, "Modulo by zero in script."));
                }
                Ok(ScriptValue::Int(a % b))
            }
            (a, b) => match (a.as_f64(), b.as_f64()) {
                (Some(x), Some(y)) if y != 0.0 => Ok(ScriptValue::Float(x % y)),
                _ => Err(ScriptError::runtime(
                    line,
                    "Invalid operands for '%' operator.",
                )),
            },
        },
        BinOp::Eq => Ok(ScriptValue::Bool(values_equal(&left, &right))),
        BinOp::Neq => Ok(ScriptValue::Bool(!values_equal(&left, &right))),
        BinOp::Lt | BinOp::Lte | BinOp::Gt | BinOp::Gte => {
            let ord = compare_script_values(&left, &right, line)?;
            let res = match op {
                BinOp::Lt => ord == std::cmp::Ordering::Less,
                BinOp::Lte => ord != std::cmp::Ordering::Greater,
                BinOp::Gt => ord == std::cmp::Ordering::Greater,
                BinOp::Gte => ord != std::cmp::Ordering::Less,
                _ => unreachable!(),
            };
            Ok(ScriptValue::Bool(res))
        }
        BinOp::And | BinOp::Or => unreachable!(),
    }
}

fn numeric_op(
    left: ScriptValue,
    right: ScriptValue,
    line: usize,
    int_op: fn(i64, i64) -> i64,
    float_op: fn(f64, f64) -> f64,
) -> Result<ScriptValue, ScriptError> {
    match (left, right) {
        (ScriptValue::Int(a), ScriptValue::Int(b)) => Ok(ScriptValue::Int(int_op(a, b))),
        (a, b) => match (a.as_f64(), b.as_f64()) {
            (Some(x), Some(y)) => Ok(ScriptValue::Float(float_op(x, y))),
            _ => Err(ScriptError::runtime(
                line,
                "Arithmetic operation requires numeric values.",
            )),
        },
    }
}

fn values_equal(a: &ScriptValue, b: &ScriptValue) -> bool {
    match (a, b) {
        (ScriptValue::Int(x), ScriptValue::Float(y))
        | (ScriptValue::Float(y), ScriptValue::Int(x)) => ((*x as f64) - *y).abs() < 1e-12,
        (ScriptValue::Float(x), ScriptValue::Float(y)) => (x - y).abs() < 1e-12,
        _ => a == b,
    }
}

fn compare_script_values(
    a: &ScriptValue,
    b: &ScriptValue,
    line: usize,
) -> Result<std::cmp::Ordering, ScriptError> {
    if let (Some(x), Some(y)) = (a.as_f64(), b.as_f64()) {
        return Ok(x.total_cmp(&y));
    }
    match (a, b) {
        (ScriptValue::String(x), ScriptValue::String(y)) => Ok(x.cmp(y)),
        (ScriptValue::Bool(x), ScriptValue::Bool(y)) => Ok(x.cmp(y)),
        _ => Err(ScriptError::runtime(
            line,
            "Cannot order values of incompatible types.",
        )),
    }
}
