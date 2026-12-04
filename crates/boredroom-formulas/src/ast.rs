use crate::types::{CellRange, CellRef, FormulaError};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum UnaryOp {
    Plus,
    Negate,
    Percent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum BinaryOp {
    Add,
    Sub,
    Mul,
    Div,
    Pow,
    Concat,
    Eq,
    Neq,
    Lt,
    Lte,
    Gt,
    Gte,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Expr {
    Number(f64),
    Text(String),
    Bool(bool),
    Error(FormulaError),
    Missing,
    Cell(CellRef),
    Range(CellRange),
    Unary {
        op: UnaryOp,
        expr: Box<Expr>,
    },
    Binary {
        op: BinaryOp,
        left: Box<Expr>,
        right: Box<Expr>,
    },
    FuncCall {
        name: String,
        args: Vec<Expr>,
    },
}

/// Reference target discovered while walking an AST.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RefTarget {
    Cell(CellRef),
    Range(CellRange),
}

impl Expr {
    /// Collect every cell and range reference inside this expression.
    pub fn collect_references(&self, out: &mut Vec<RefTarget>) {
        match self {
            Expr::Cell(r) => out.push(RefTarget::Cell(r.clone())),
            Expr::Range(rng) => out.push(RefTarget::Range(rng.clone())),
            Expr::Unary { expr, .. } => expr.collect_references(out),
            Expr::Binary { left, right, .. } => {
                left.collect_references(out);
                right.collect_references(out);
            }
            Expr::FuncCall { args, .. } => {
                for arg in args {
                    arg.collect_references(out);
                }
            }
            Expr::Number(_) | Expr::Text(_) | Expr::Bool(_) | Expr::Error(_) | Expr::Missing => {}
        }
    }

    /// Returns true if the expression calls a volatile function (`RAND`, `TODAY`, `NOW`, `SYNERGY`, `CONFETTI`, `RANDBETWEEN`).
    pub fn is_volatile(&self) -> bool {
        match self {
            Expr::FuncCall { name, args } => {
                let upper = name.to_ascii_uppercase();
                if matches!(
                    upper.as_str(),
                    "RAND" | "RANDBETWEEN" | "TODAY" | "NOW" | "SYNERGY" | "CONFETTI"
                ) {
                    return true;
                }
                args.iter().any(Expr::is_volatile)
            }
            Expr::Unary { expr, .. } => expr.is_volatile(),
            Expr::Binary { left, right, .. } => left.is_volatile() || right.is_volatile(),
            _ => false,
        }
    }
}
