//! Pure-Rust spreadsheet formula parser, AST, dependency graph, and evaluator for Cellmate.
//!
//! Compiles cleanly to both native `x86_64` and `wasm32-unknown-unknown` with zero JS dependencies.

pub mod ast;
pub mod catalog;
pub mod engine;
pub mod functions;
pub mod lexer;
pub mod parser;
pub mod shifter;
pub mod types;

pub use ast::{BinaryOp, Expr, RefTarget, UnaryOp};
pub use catalog::{get_function_doc, search_functions, FunctionDoc, FUNCTION_CATALOG};
pub use engine::{CellEntry, FormulaEngine, SheetGrid, DEFAULT_SHEET_NAME};
pub use functions::{date_to_serial, serial_to_date, wildcard_match};
pub use parser::parse_formula;
pub use shifter::shift_formula_refs;
pub use types::{
    col_to_letters, format_number, letters_to_col, parse_numeric_text, CellCoord, CellRange,
    CellRef, CellValue, FormulaError, FormulaErrorKind, FormulaSideEffect, RecalcReport,
    SheetCoord,
};
