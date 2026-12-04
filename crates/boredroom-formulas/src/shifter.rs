use crate::lexer::{tokenize, TokenKind};
use crate::types::{CellRef, FormulaErrorKind};

/// Shift relative cell references inside a formula by `(d_row, d_col)` while preserving
/// absolute `$` anchors (for copy-paste and drag-fill in Cellmate).
///
/// - Non-formula inputs (not starting with `=`) are returned unchanged.
/// - String literals (e.g. `"A1"`) and function names (e.g. `LOG10(...)`) are untouched.
/// - References shifted above row 1 or left of column A become `#REF!`.
pub fn shift_formula_refs(formula: &str, d_row: isize, d_col: isize) -> String {
    if !formula.trim_start().starts_with('=') {
        return formula.to_string();
    }
    if d_row == 0 && d_col == 0 {
        return formula.to_string();
    }

    let Ok(tokens) = tokenize(formula) else {
        return formula.to_string();
    };

    let mut replacements: Vec<(usize, usize, String)> = Vec::new();
    for (idx, tok) in tokens.iter().enumerate() {
        if let TokenKind::CellRef(cell_ref) = &tok.kind {
            let shifted = shift_cell_ref(cell_ref, d_row, d_col);
            // If shifted off-sheet to #REF! and immediately preceded by `Sheet!`, replace the prefix too.
            let mut span_start = tok.span.start;
            if shifted == FormulaErrorKind::Ref.code() && idx >= 2 {
                if matches!(tokens[idx - 1].kind, TokenKind::Bang)
                    && matches!(
                        tokens[idx - 2].kind,
                        TokenKind::Ident(_) | TokenKind::QuotedIdent(_)
                    )
                {
                    span_start = tokens[idx - 2].span.start;
                }
            }
            replacements.push((span_start, tok.span.end, shifted));
        }
    }

    if replacements.is_empty() {
        return formula.to_string();
    }

    let mut out = String::with_capacity(formula.len() + 16);
    let mut cursor = 0;
    for (start, end, replacement) in replacements {
        if start >= cursor && end <= formula.len() {
            out.push_str(&formula[cursor..start]);
            out.push_str(&replacement);
            cursor = end;
        }
    }
    out.push_str(&formula[cursor..]);
    out
}

fn shift_cell_ref(cell_ref: &CellRef, d_row: isize, d_col: isize) -> String {
    let new_row = if cell_ref.abs_row {
        cell_ref.row as isize
    } else {
        cell_ref.row as isize + d_row
    };
    let new_col = if cell_ref.abs_col {
        cell_ref.col as isize
    } else {
        cell_ref.col as isize + d_col
    };

    if new_row < 0 || new_col < 0 {
        return FormulaErrorKind::Ref.code().to_string();
    }

    let updated = CellRef {
        sheet: cell_ref.sheet.clone(),
        row: new_row as usize,
        col: new_col as usize,
        abs_row: cell_ref.abs_row,
        abs_col: cell_ref.abs_col,
    };
    updated.to_a1()
}
