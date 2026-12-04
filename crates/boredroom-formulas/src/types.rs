use serde::{Deserialize, Serialize};
use std::fmt;

/// Zero-indexed cell coordinate (row 0 = row 1 in A1 notation, col 0 = column A).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct CellCoord {
    pub row: usize,
    pub col: usize,
}

impl CellCoord {
    pub const fn new(row: usize, col: usize) -> Self {
        Self { row, col }
    }

    /// Parse an A1-style coordinate such as `"A1"` or `"AA12"`. Case-insensitive.
    pub fn from_a1(s: &str) -> Option<Self> {
        let s = s.trim();
        let bytes = s.as_bytes();
        let mut idx = 0;
        while idx < bytes.len() && bytes[idx].is_ascii_alphabetic() {
            idx += 1;
        }
        if idx == 0 || idx == bytes.len() {
            return None;
        }
        let col_str = &s[..idx];
        let row_str = &s[idx..];
        if !row_str.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let col = letters_to_col(col_str)?;
        let row_1based: usize = row_str.parse().ok()?;
        if row_1based == 0 {
            return None;
        }
        Some(Self {
            row: row_1based - 1,
            col,
        })
    }

    /// Format as A1-style notation (e.g., `(0, 0)` -> `"A1"`, `(11, 26)` -> `"AA12"`).
    pub fn to_a1(self) -> String {
        format!("{}{}", col_to_letters(self.col), self.row + 1)
    }
}

impl fmt::Display for CellCoord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_a1())
    }
}

/// Convert a 0-based column index to Excel-style letters (`0 -> "A"`, `25 -> "Z"`, `26 -> "AA"`).
pub fn col_to_letters(mut col: usize) -> String {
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

/// Convert Excel-style column letters (`"A" -> 0`, `"AA" -> 26`) to a 0-based column index.
pub fn letters_to_col(letters: &str) -> Option<usize> {
    if letters.is_empty() || letters.len() > 6 {
        return None;
    }
    let mut result: usize = 0;
    for b in letters.bytes() {
        let upper = b.to_ascii_uppercase();
        if !upper.is_ascii_uppercase() {
            return None;
        }
        let digit = (upper - b'A') as usize + 1;
        result = result.checked_mul(26)?.checked_add(digit)?;
    }
    result.checked_sub(1)
}

/// A cell reference inside a formula, tracking optional sheet name and absolute `$` markers.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct CellRef {
    pub sheet: Option<String>,
    pub row: usize,
    pub col: usize,
    pub abs_row: bool,
    pub abs_col: bool,
}

impl CellRef {
    pub fn new(row: usize, col: usize, abs_row: bool, abs_col: bool) -> Self {
        Self {
            sheet: None,
            row,
            col,
            abs_row,
            abs_col,
        }
    }

    pub fn with_sheet(mut self, sheet: Option<String>) -> Self {
        self.sheet = sheet;
        self
    }

    pub fn coord(&self) -> CellCoord {
        CellCoord {
            row: self.row,
            col: self.col,
        }
    }

    /// Format a sheet prefix for A1 notation, quoting names containing spaces or punctuation.
    pub fn format_sheet_prefix(sheet: &str) -> String {
        let needs_quotes = sheet.is_empty()
            || sheet
                .chars()
                .any(|c| !(c.is_ascii_alphanumeric() || c == '_'));
        if needs_quotes {
            let escaped = sheet.replace('\'', "''");
            format!("'{}'!", escaped)
        } else {
            format!("{}!", sheet)
        }
    }

    /// Format as A1 notation preserving `$` markers and optional sheet prefix.
    pub fn to_a1(&self) -> String {
        let mut out = String::new();
        if let Some(sheet) = &self.sheet {
            out.push_str(&Self::format_sheet_prefix(sheet));
        }
        if self.abs_col {
            out.push('$');
        }
        out.push_str(&col_to_letters(self.col));
        if self.abs_row {
            out.push('$');
        }
        out.push_str(&(self.row + 1).to_string());
        out
    }

    /// Parse a single cell reference such as `"$A$1"`, `"A1"`, `"Sheet2!$B3"`, or `"'Q1 Budget'!C$4"`.
    pub fn parse(input: &str) -> Option<Self> {
        let s = input.trim();
        let (sheet, rest) = if let Some(bang_idx) = find_sheet_bang(s) {
            let raw_sheet = &s[..bang_idx];
            let sheet_name = if raw_sheet.starts_with('\'') && raw_sheet.ends_with('\'') && raw_sheet.len() >= 2 {
                raw_sheet[1..raw_sheet.len() - 1].replace("''", "'")
            } else {
                raw_sheet.to_string()
            };
            (Some(sheet_name), &s[bang_idx + 1..])
        } else {
            (None, s)
        };

        let mut chars = rest.as_bytes();
        let abs_col = if chars.first() == Some(&b'$') {
            chars = &chars[1..];
            true
        } else {
            false
        };

        let mut col_len = 0;
        while col_len < chars.len() && chars[col_len].is_ascii_alphabetic() {
            col_len += 1;
        }
        if col_len == 0 {
            return None;
        }
        let col_str = std::str::from_utf8(&chars[..col_len]).ok()?;
        let col = letters_to_col(col_str)?;
        chars = &chars[col_len..];

        let abs_row = if chars.first() == Some(&b'$') {
            chars = &chars[1..];
            true
        } else {
            false
        };

        if chars.is_empty() || !chars.iter().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let row_str = std::str::from_utf8(chars).ok()?;
        let row_1based: usize = row_str.parse().ok()?;
        if row_1based == 0 {
            return None;
        }

        Some(Self {
            sheet,
            row: row_1based - 1,
            col,
            abs_row,
            abs_col,
        })
    }
}

fn find_sheet_bang(s: &str) -> Option<usize> {
    if s.starts_with('\'') {
        let bytes = s.as_bytes();
        let mut i = 1;
        while i < bytes.len() {
            if bytes[i] == b'\'' {
                if i + 1 < bytes.len() && bytes[i + 1] == b'\'' {
                    i += 2;
                    continue;
                }
                if i + 1 < bytes.len() && bytes[i + 1] == b'!' {
                    return Some(i + 1);
                }
                return None;
            }
            i += 1;
        }
        None
    } else {
        s.find('!')
    }
}

impl fmt::Display for CellRef {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_a1())
    }
}

/// Rectangular cell range (`A1:C10`, `Sheet2!$A$1:$B$5`).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct CellRange {
    pub sheet: Option<String>,
    pub start: CellRef,
    pub end: CellRef,
}

impl CellRange {
    pub fn new(start: CellRef, end: CellRef) -> Self {
        let sheet = start.sheet.clone().or_else(|| end.sheet.clone());
        Self { sheet, start, end }
    }

    /// Returns `(min_row, min_col, max_row, max_col)` inclusive.
    pub fn bounds(&self) -> (usize, usize, usize, usize) {
        let min_r = self.start.row.min(self.end.row);
        let max_r = self.start.row.max(self.end.row);
        let min_c = self.start.col.min(self.end.col);
        let max_c = self.start.col.max(self.end.col);
        (min_r, min_c, max_r, max_c)
    }

    /// Returns `(num_rows, num_cols)`.
    pub fn dimensions(&self) -> (usize, usize) {
        let (r0, c0, r1, c1) = self.bounds();
        (r1 - r0 + 1, c1 - c0 + 1)
    }

    /// Total cell count in this range.
    pub fn cell_count(&self) -> usize {
        let (rows, cols) = self.dimensions();
        rows.saturating_mul(cols)
    }

    /// Row-major iterator over all coordinates in the range.
    pub fn iter_coords(&self) -> Vec<CellCoord> {
        let (r0, c0, r1, c1) = self.bounds();
        let mut out = Vec::with_capacity(self.cell_count().min(65_536));
        for r in r0..=r1 {
            for c in c0..=c1 {
                out.push(CellCoord::new(r, c));
            }
        }
        out
    }

    /// Parse a range string such as `"A1:C10"` or `"Sheet2!$A$1:B5"`.
    pub fn parse(input: &str) -> Option<Self> {
        let (left, right) = input.trim().split_once(':')?;
        let start = CellRef::parse(left)?;
        let mut end = CellRef::parse(right)?;
        if end.sheet.is_none() {
            end.sheet = start.sheet.clone();
        }
        Some(Self::new(start, end))
    }

    pub fn to_a1(&self) -> String {
        let mut start = self.start.clone();
        start.sheet = self.sheet.clone();
        let mut end = self.end.clone();
        end.sheet = None;
        format!("{}:{}", start.to_a1(), end.to_a1())
    }
}

impl fmt::Display for CellRange {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_a1())
    }
}

/// Qualified sheet + cell coordinate used in multi-sheet dependency graphs.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct SheetCoord {
    pub sheet: String,
    pub coord: CellCoord,
}

impl SheetCoord {
    pub fn new(sheet: impl Into<String>, coord: CellCoord) -> Self {
        Self {
            sheet: sheet.into(),
            coord,
        }
    }
}

impl fmt::Display for SheetCoord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}{}", CellRef::format_sheet_prefix(&self.sheet), self.coord)
    }
}

/// Standard spreadsheet error codes, each paired with a clear explanation and dry quip.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum FormulaErrorKind {
    DivZero,
    Ref,
    Name,
    Value,
    NA,
    Cycle,
    Num,
}

impl FormulaErrorKind {
    pub const fn code(self) -> &'static str {
        match self {
            Self::DivZero => "#DIV/0!",
            Self::Ref => "#REF!",
            Self::Name => "#NAME?",
            Self::Value => "#VALUE!",
            Self::NA => "#N/A",
            Self::Cycle => "#CYCLE!",
            Self::Num => "#NUM!",
        }
    }

    pub const fn default_clear(self) -> &'static str {
        match self {
            Self::DivZero => "Division by zero is undefined.",
            Self::Ref => "Formula refers to an invalid or deleted cell reference.",
            Self::Name => "Unrecognized function name or identifier.",
            Self::Value => "Formula received an unexpected value type or invalid syntax.",
            Self::NA => "Requested lookup value could not be found.",
            Self::Cycle => "Circular reference detected in formula dependencies.",
            Self::Num => "Numeric calculation produced an out-of-range or invalid number.",
        }
    }

    pub const fn default_quip(self) -> &'static str {
        match self {
            Self::DivZero => "Dividing by zero violates both arithmetic and company policy.",
            Self::Ref => "That cell packed its desk and left the building.",
            Self::Name => "We checked the org chart and nobody works here by that name.",
            Self::Value => "You asked math to chew on a word salad.",
            Self::NA => "Searched the entire spreadsheet and found only existential emptiness.",
            Self::Cycle => "These cells have been in a recursive alignment meeting since Q2.",
            Self::Num => "That number wandered past infinity and refused to return.",
        }
    }

    pub fn from_code(code: &str) -> Option<Self> {
        match code.to_ascii_uppercase().as_str() {
            "#DIV/0!" => Some(Self::DivZero),
            "#REF!" => Some(Self::Ref),
            "#NAME?" => Some(Self::Name),
            "#VALUE!" => Some(Self::Value),
            "#N/A" => Some(Self::NA),
            "#CYCLE!" => Some(Self::Cycle),
            "#NUM!" => Some(Self::Num),
            _ => None,
        }
    }
}

/// Clear-first, funny-second structured spreadsheet error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FormulaError {
    pub kind: FormulaErrorKind,
    pub clear: String,
    pub quip: String,
}

impl FormulaError {
    pub fn new(kind: FormulaErrorKind, clear: impl Into<String>) -> Self {
        Self {
            kind,
            clear: clear.into(),
            quip: kind.default_quip().to_string(),
        }
    }

    pub fn with_quip(
        kind: FormulaErrorKind,
        clear: impl Into<String>,
        quip: impl Into<String>,
    ) -> Self {
        Self {
            kind,
            clear: clear.into(),
            quip: quip.into(),
        }
    }

    pub fn default_for(kind: FormulaErrorKind) -> Self {
        Self {
            kind,
            clear: kind.default_clear().to_string(),
            quip: kind.default_quip().to_string(),
        }
    }

    pub fn div_zero(clear: impl Into<String>) -> Self {
        Self::new(FormulaErrorKind::DivZero, clear)
    }

    pub fn invalid_ref(clear: impl Into<String>) -> Self {
        Self::new(FormulaErrorKind::Ref, clear)
    }

    pub fn unknown_name(name: &str) -> Self {
        Self::new(
            FormulaErrorKind::Name,
            format!("Unknown function or identifier '{name}'."),
        )
    }

    pub fn value_err(clear: impl Into<String>) -> Self {
        Self::new(FormulaErrorKind::Value, clear)
    }

    pub fn na(clear: impl Into<String>) -> Self {
        Self::new(FormulaErrorKind::NA, clear)
    }

    pub fn num(clear: impl Into<String>) -> Self {
        Self::new(FormulaErrorKind::Num, clear)
    }

    pub fn cycle(chain: &[String]) -> Self {
        let clear = if chain.is_empty() {
            FormulaErrorKind::Cycle.default_clear().to_string()
        } else {
            format!("Circular reference detected: {}.", chain.join(" -> "))
        };
        Self::new(FormulaErrorKind::Cycle, clear)
    }

    pub const fn code(&self) -> &'static str {
        self.kind.code()
    }

    /// Clear technical explanation first, dry quip second.
    pub fn full_message(&self) -> String {
        format!("{} {} ({})", self.code(), self.clear, self.quip)
    }
}

impl fmt::Display for FormulaError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.code())
    }
}

impl std::error::Error for FormulaError {}

/// Evaluated value of a spreadsheet cell or expression.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub enum CellValue {
    #[default]
    Empty,
    Number(f64),
    Text(String),
    Bool(bool),
    Error(FormulaError),
}

impl CellValue {
    pub fn is_empty(&self) -> bool {
        matches!(self, Self::Empty)
    }

    pub fn is_number(&self) -> bool {
        matches!(self, Self::Number(_))
    }

    pub fn is_text(&self) -> bool {
        matches!(self, Self::Text(_))
    }

    pub fn is_bool(&self) -> bool {
        matches!(self, Self::Bool(_))
    }

    pub fn is_error(&self) -> bool {
        matches!(self, Self::Error(_))
    }

    pub fn as_error(&self) -> Option<&FormulaError> {
        match self {
            Self::Error(e) => Some(e),
            _ => None,
        }
    }

    /// Coerce a scalar cell value into a finite f64 for arithmetic operations.
    pub fn to_number(&self) -> Result<f64, FormulaError> {
        match self {
            Self::Empty => Ok(0.0),
            Self::Number(n) => {
                if n.is_finite() {
                    Ok(*n)
                } else {
                    Err(FormulaError::num("Numeric value is infinite or NaN."))
                }
            }
            Self::Bool(b) => Ok(if *b { 1.0 } else { 0.0 }),
            Self::Text(s) => parse_numeric_text(s).ok_or_else(|| {
                FormulaError::value_err(format!("Cannot convert text '{s}' to a number."))
            }),
            Self::Error(e) => Err(e.clone()),
        }
    }

    /// Coerce a scalar cell value into a boolean for logical operations.
    pub fn to_bool(&self) -> Result<bool, FormulaError> {
        match self {
            Self::Empty => Ok(false),
            Self::Bool(b) => Ok(*b),
            Self::Number(n) => Ok(*n != 0.0),
            Self::Text(s) => match s.trim().to_ascii_uppercase().as_str() {
                "TRUE" => Ok(true),
                "FALSE" => Ok(false),
                _ => Err(FormulaError::value_err(format!(
                    "Cannot convert text '{s}' to a boolean."
                ))),
            },
            Self::Error(e) => Err(e.clone()),
        }
    }

    /// Coerce a cell value into a text string for string operations.
    pub fn to_text(&self) -> Result<String, FormulaError> {
        match self {
            Self::Error(e) => Err(e.clone()),
            _ => Ok(self.to_display_string()),
        }
    }

    /// Human-readable cell display string.
    pub fn to_display_string(&self) -> String {
        match self {
            Self::Empty => String::new(),
            Self::Number(n) => format_number(*n),
            Self::Text(s) => s.clone(),
            Self::Bool(b) => if *b { "TRUE" } else { "FALSE" }.to_string(),
            Self::Error(e) => e.code().to_string(),
        }
    }

    /// Parse raw non-formula user input (e.g., `"42"`, `"25%"`, `"TRUE"`, `"'007"`, `"Hello"`).
    pub fn parse_raw_input(raw: &str) -> Self {
        if raw.is_empty() {
            return Self::Empty;
        }
        // Leading apostrophe forces literal text (spreadsheet convention)
        if let Some(stripped) = raw.strip_prefix('\'') {
            return Self::Text(stripped.to_string());
        }
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Self::Text(raw.to_string());
        }
        if trimmed.eq_ignore_ascii_case("TRUE") {
            return Self::Bool(true);
        }
        if trimmed.eq_ignore_ascii_case("FALSE") {
            return Self::Bool(false);
        }
        if let Some(err_kind) = FormulaErrorKind::from_code(trimmed) {
            return Self::Error(FormulaError::default_for(err_kind));
        }
        if let Some(n) = parse_numeric_text(trimmed) {
            return Self::Number(n);
        }
        Self::Text(raw.to_string())
    }
}

/// Format a floating-point number cleanly (normalizing -0.0 and removing trailing `.0`).
pub fn format_number(n: f64) -> String {
    if !n.is_finite() {
        return FormulaErrorKind::Num.code().to_string();
    }
    let clean = if n == 0.0 { 0.0 } else { n };
    if clean.fract().abs() < 1e-12 && clean.abs() < 1e15 {
        format!("{}", clean.round() as i64)
    } else {
        // Trim floating-point noise like 0.30000000000000004
        let s = format!("{:.10}", clean);
        let s = s.trim_end_matches('0').trim_end_matches('.');
        if s == "-0" {
            "0".to_string()
        } else {
            s.to_string()
        }
    }
}

/// Parse plain numbers, currency strings (`$1,234.50`), and percentages (`15%`).
pub fn parse_numeric_text(s: &str) -> Option<f64> {
    let mut t = s.trim();
    if t.is_empty() {
        return None;
    }
    let mut is_percent = false;
    if let Some(stripped) = t.strip_suffix('%') {
        is_percent = true;
        t = stripped.trim();
    }
    let mut negative = false;
    if let Some(stripped) = t.strip_prefix('-') {
        negative = true;
        t = stripped.trim();
    } else if let Some(stripped) = t.strip_prefix('+') {
        t = stripped.trim();
    }
    if let Some(stripped) = t.strip_prefix('$') {
        t = stripped.trim();
        if !negative {
            if let Some(neg) = t.strip_prefix('-') {
                negative = true;
                t = neg.trim();
            }
        }
    }
    if t.is_empty() {
        return None;
    }
    // Strip thousands-separator commas only if digits surround them properly
    let cleaned = if t.contains(',') {
        let mut valid_commas = true;
        let parts: Vec<&str> = t.split('.').collect();
        if parts.len() > 2 {
            return None;
        }
        let int_groups: Vec<&str> = parts[0].split(',').collect();
        if int_groups.len() < 2 || int_groups[0].is_empty() || int_groups[0].len() > 3 {
            valid_commas = false;
        }
        for grp in &int_groups[1..] {
            if grp.len() != 3 || !grp.bytes().all(|b| b.is_ascii_digit()) {
                valid_commas = false;
            }
        }
        if !valid_commas {
            return None;
        }
        t.replace(',', "")
    } else {
        t.to_string()
    };

    let mut val: f64 = cleaned.parse().ok()?;
    if !val.is_finite() {
        return None;
    }
    if negative {
        val = -val;
    }
    if is_percent {
        val /= 100.0;
    }
    Some(val)
}

/// Side effect emitted during formula evaluation (e.g., `=CONFETTI()`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum FormulaSideEffect {
    TriggerConfetti {
        sheet: String,
        cell: CellCoord,
    },
}

/// Summary returned after recalculating the spreadsheet.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecalcReport {
    pub evaluated_cells: Vec<SheetCoord>,
    pub cyclic_cells: Vec<SheetCoord>,
    pub side_effects: Vec<FormulaSideEffect>,
}

impl RecalcReport {
    pub fn has_confetti(&self) -> bool {
        self.side_effects
            .iter()
            .any(|e| matches!(e, FormulaSideEffect::TriggerConfetti { .. }))
    }
}
