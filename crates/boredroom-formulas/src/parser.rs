use crate::ast::{BinaryOp, Expr, UnaryOp};
use crate::lexer::{tokenize, Token, TokenKind};
use crate::types::{CellRange, CellRef, FormulaError};

/// Parse a spreadsheet formula (with or without leading `=`) into an AST `Expr`.
pub fn parse_formula(input: &str) -> Result<Expr, FormulaError> {
    let tokens = tokenize(input)?;
    if tokens.is_empty() {
        return Err(FormulaError::value_err("Formula is empty."));
    }
    let mut parser = Parser { tokens, pos: 0 };
    let expr = parser.parse_comparison()?;
    if !parser.is_eof() {
        return Err(FormulaError::value_err(format!(
            "Unexpected trailing token in formula: {:?}.",
            parser.peek().map(|t| &t.kind)
        )));
    }
    Ok(expr)
}

struct Parser {
    tokens: Vec<Token>,
    pos: usize,
}

impl Parser {
    fn is_eof(&self) -> bool {
        self.pos >= self.tokens.len()
    }

    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos)
    }

    fn peek_kind(&self) -> Option<&TokenKind> {
        self.peek().map(|t| &t.kind)
    }

    fn peek_next_kind(&self) -> Option<&TokenKind> {
        self.tokens.get(self.pos + 1).map(|t| &t.kind)
    }

    fn advance(&mut self) -> Option<Token> {
        if self.pos < self.tokens.len() {
            let tok = self.tokens[self.pos].clone();
            self.pos += 1;
            Some(tok)
        } else {
            None
        }
    }

    // Precedence 1: Comparison (=, <>, <, <=, >, >=)
    fn parse_comparison(&mut self) -> Result<Expr, FormulaError> {
        let mut left = self.parse_concat()?;
        while let Some(op) = self.peek_kind().and_then(|k| match k {
            TokenKind::Eq => Some(BinaryOp::Eq),
            TokenKind::Neq => Some(BinaryOp::Neq),
            TokenKind::Lt => Some(BinaryOp::Lt),
            TokenKind::Lte => Some(BinaryOp::Lte),
            TokenKind::Gt => Some(BinaryOp::Gt),
            TokenKind::Gte => Some(BinaryOp::Gte),
            _ => None,
        }) {
            self.advance();
            let right = self.parse_concat()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    // Precedence 2: Concatenation (&)
    fn parse_concat(&mut self) -> Result<Expr, FormulaError> {
        let mut left = self.parse_additive()?;
        while matches!(self.peek_kind(), Some(TokenKind::Amp)) {
            self.advance();
            let right = self.parse_additive()?;
            left = Expr::Binary {
                op: BinaryOp::Concat,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    // Precedence 3: Addition / Subtraction (+, -)
    fn parse_additive(&mut self) -> Result<Expr, FormulaError> {
        let mut left = self.parse_multiplicative()?;
        while let Some(op) = self.peek_kind().and_then(|k| match k {
            TokenKind::Plus => Some(BinaryOp::Add),
            TokenKind::Minus => Some(BinaryOp::Sub),
            _ => None,
        }) {
            self.advance();
            let right = self.parse_multiplicative()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    // Precedence 4: Multiplication / Division (*, /)
    fn parse_multiplicative(&mut self) -> Result<Expr, FormulaError> {
        let mut left = self.parse_unary()?;
        while let Some(op) = self.peek_kind().and_then(|k| match k {
            TokenKind::Star => Some(BinaryOp::Mul),
            TokenKind::Slash => Some(BinaryOp::Div),
            _ => None,
        }) {
            self.advance();
            let right = self.parse_unary()?;
            left = Expr::Binary {
                op,
                left: Box::new(left),
                right: Box::new(right),
            };
        }
        Ok(left)
    }

    // Precedence 5: Unary (+, -)
    fn parse_unary(&mut self) -> Result<Expr, FormulaError> {
        match self.peek_kind() {
            Some(TokenKind::Plus) => {
                self.advance();
                let expr = self.parse_unary()?;
                Ok(Expr::Unary {
                    op: UnaryOp::Plus,
                    expr: Box::new(expr),
                })
            }
            Some(TokenKind::Minus) => {
                self.advance();
                let expr = self.parse_unary()?;
                Ok(Expr::Unary {
                    op: UnaryOp::Negate,
                    expr: Box::new(expr),
                })
            }
            _ => self.parse_power(),
        }
    }

    // Precedence 6: Exponentiation (^, right-associative, allows unary exponent like 2^-3)
    fn parse_power(&mut self) -> Result<Expr, FormulaError> {
        let base = self.parse_postfix()?;
        if matches!(self.peek_kind(), Some(TokenKind::Caret)) {
            self.advance();
            let exp = self.parse_unary()?;
            Ok(Expr::Binary {
                op: BinaryOp::Pow,
                left: Box::new(base),
                right: Box::new(exp),
            })
        } else {
            Ok(base)
        }
    }

    // Precedence 7: Postfix percent (%)
    fn parse_postfix(&mut self) -> Result<Expr, FormulaError> {
        let mut expr = self.parse_primary()?;
        while matches!(self.peek_kind(), Some(TokenKind::Percent)) {
            self.advance();
            expr = Expr::Unary {
                op: UnaryOp::Percent,
                expr: Box::new(expr),
            };
        }
        Ok(expr)
    }

    // Primary expressions: literals, cell/range refs, function calls, parenthesized expressions
    fn parse_primary(&mut self) -> Result<Expr, FormulaError> {
        let Some(tok) = self.peek().cloned() else {
            return Err(FormulaError::value_err(
                "Unexpected end of formula; expected a value or expression.",
            ));
        };

        match tok.kind {
            TokenKind::Number(n) => {
                self.advance();
                Ok(Expr::Number(n))
            }
            TokenKind::StringLit(s) => {
                self.advance();
                Ok(Expr::Text(s))
            }
            TokenKind::ErrorLit(kind) => {
                self.advance();
                Ok(Expr::Error(FormulaError::default_for(kind)))
            }
            TokenKind::LParen => {
                self.advance();
                let inner = self.parse_comparison()?;
                if !matches!(self.peek_kind(), Some(TokenKind::RParen)) {
                    return Err(FormulaError::value_err(
                        "Missing closing parenthesis ')' in formula.",
                    ));
                }
                self.advance();
                Ok(inner)
            }
            TokenKind::CellRef(cell_ref) => {
                self.advance();
                self.maybe_parse_range(cell_ref)
            }
            TokenKind::QuotedIdent(sheet_name) => {
                self.advance();
                if !matches!(self.peek_kind(), Some(TokenKind::Bang)) {
                    return Err(FormulaError::invalid_ref(format!(
                        "Expected '!' after sheet name '{sheet_name}'."
                    )));
                }
                self.advance();
                let start = self.expect_cell_ref_with_sheet(Some(sheet_name))?;
                self.maybe_parse_range(start)
            }
            TokenKind::Ident(ident) => {
                // Sheet-qualified reference: Sheet2!A1 or Sheet2!A1:B10
                if matches!(self.peek_next_kind(), Some(TokenKind::Bang)) {
                    self.advance(); // ident
                    self.advance(); // '!'
                    let start = self.expect_cell_ref_with_sheet(Some(ident))?;
                    return self.maybe_parse_range(start);
                }
                // Function call: NAME(args...)
                if matches!(self.peek_next_kind(), Some(TokenKind::LParen)) {
                    self.advance(); // name
                    self.advance(); // '('
                    let args = self.parse_arg_list()?;
                    return Ok(Expr::FuncCall {
                        name: ident.to_ascii_uppercase(),
                        args,
                    });
                }
                // Boolean literals TRUE / FALSE
                if ident.eq_ignore_ascii_case("TRUE") {
                    self.advance();
                    return Ok(Expr::Bool(true));
                }
                if ident.eq_ignore_ascii_case("FALSE") {
                    self.advance();
                    return Ok(Expr::Bool(false));
                }
                self.advance();
                Err(FormulaError::unknown_name(&ident))
            }
            _ => Err(FormulaError::value_err(format!(
                "Unexpected token {:?} in expression.",
                tok.kind
            ))),
        }
    }

    fn expect_cell_ref_with_sheet(
        &mut self,
        sheet: Option<String>,
    ) -> Result<CellRef, FormulaError> {
        match self.advance().map(|t| t.kind) {
            Some(TokenKind::CellRef(mut r)) => {
                r.sheet = sheet;
                Ok(r)
            }
            Some(TokenKind::Ident(ident)) => CellRef::parse(&ident)
                .map(|r| r.with_sheet(sheet))
                .ok_or_else(|| {
                    FormulaError::invalid_ref(format!("Invalid cell reference '{ident}'."))
                }),
            other => Err(FormulaError::invalid_ref(format!(
                "Expected cell reference after '!', found {:?}.",
                other
            ))),
        }
    }

    fn maybe_parse_range(&mut self, start: CellRef) -> Result<Expr, FormulaError> {
        if matches!(self.peek_kind(), Some(TokenKind::Colon)) {
            self.advance();
            let mut end = match self.advance().map(|t| t.kind) {
                Some(TokenKind::CellRef(r)) => r,
                Some(TokenKind::Ident(ident)) => CellRef::parse(&ident).ok_or_else(|| {
                    FormulaError::invalid_ref(format!("Invalid range end reference '{ident}'."))
                })?,
                other => {
                    return Err(FormulaError::invalid_ref(format!(
                        "Expected cell reference after ':', found {:?}.",
                        other
                    )))
                }
            };
            if end.sheet.is_none() {
                end.sheet = start.sheet.clone();
            }
            Ok(Expr::Range(CellRange::new(start, end)))
        } else {
            Ok(Expr::Cell(start))
        }
    }

    fn parse_arg_list(&mut self) -> Result<Vec<Expr>, FormulaError> {
        let mut args = Vec::new();
        if matches!(self.peek_kind(), Some(TokenKind::RParen)) {
            self.advance();
            return Ok(args);
        }
        loop {
            if matches!(self.peek_kind(), Some(TokenKind::Comma)) {
                args.push(Expr::Missing);
            } else if matches!(self.peek_kind(), Some(TokenKind::RParen)) {
                args.push(Expr::Missing);
                self.advance();
                break;
            } else {
                args.push(self.parse_comparison()?);
            }

            match self.peek_kind() {
                Some(TokenKind::Comma) => {
                    self.advance();
                }
                Some(TokenKind::RParen) => {
                    self.advance();
                    break;
                }
                other => {
                    return Err(FormulaError::value_err(format!(
                        "Expected ',' or ')' in function arguments, found {:?}.",
                        other
                    )));
                }
            }
        }
        Ok(args)
    }
}
