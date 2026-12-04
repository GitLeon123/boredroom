use boredroom_core::{
    new_id, CellAlign, CellData, CellStyle, CellmateWorkbook, NumberFormat, SpreadsheetSheet,
};
use boredroom_formulas::lexer::{tokenize, TokenKind};
use boredroom_formulas::{
    col_to_letters, format_number, shift_formula_refs, CellCoord, CellRange, CellRef, CellValue,
    FormulaEngine, RecalcReport,
};
use boredroom_macros::{MacroAction, TextAlign as MacroTextAlign, ToastLevel as MacroToastLevel};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const MIN_ROWS: usize = 50;
pub const MIN_COLS: usize = 26;
pub const DEFAULT_COL_WIDTH: u32 = 108;
pub const DEFAULT_ROW_HEIGHT: u32 = 28;
pub const MAX_UNDO_HISTORY: usize = 60;

/// Rectangular cell selection defined by an anchor and moving focus corner.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Selection {
    pub anchor: CellCoord,
    pub focus: CellCoord,
}

impl Selection {
    pub const fn single(coord: CellCoord) -> Self {
        Self {
            anchor: coord,
            focus: coord,
        }
    }

    pub fn bounds(self) -> (usize, usize, usize, usize) {
        let r0 = self.anchor.row.min(self.focus.row);
        let r1 = self.anchor.row.max(self.focus.row);
        let c0 = self.anchor.col.min(self.focus.col);
        let c1 = self.anchor.col.max(self.focus.col);
        (r0, c0, r1, c1)
    }

    pub fn is_single(self) -> bool {
        self.anchor == self.focus
    }

    pub fn contains(self, coord: CellCoord) -> bool {
        let (r0, c0, r1, c1) = self.bounds();
        coord.row >= r0 && coord.row <= r1 && coord.col >= c0 && coord.col <= c1
    }

    pub fn coords(self) -> Vec<CellCoord> {
        let (r0, c0, r1, c1) = self.bounds();
        let mut out = Vec::with_capacity((r1 - r0 + 1) * (c1 - c0 + 1));
        for r in r0..=r1 {
            for c in c0..=c1 {
                out.push(CellCoord::new(r, c));
            }
        }
        out
    }

    pub fn to_a1_range(self) -> String {
        let (r0, c0, r1, c1) = self.bounds();
        let start = CellCoord::new(r0, c0).to_a1();
        if r0 == r1 && c0 == c1 {
            start
        } else {
            format!("{start}:{}", CellCoord::new(r1, c1).to_a1())
        }
    }
}

/// Snapshot entry stored in the Undo / Redo history stacks.
#[derive(Debug, Clone, PartialEq)]
pub struct UndoEntry {
    pub workbook: CellmateWorkbook,
    pub selection: Selection,
}

/// Live summary statistics for the selected cell range.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SelectionStats {
    pub count: usize,
    pub numeric_count: usize,
    pub sum: f64,
    pub avg: Option<f64>,
    pub min: Option<f64>,
    pub max: Option<f64>,
}

pub fn compute_selection_stats(engine: &FormulaEngine, sel: Selection) -> SelectionStats {
    let mut stats = SelectionStats::default();
    let mut min_v: Option<f64> = None;
    let mut max_v: Option<f64> = None;

    for coord in sel.coords() {
        let val = engine.get_value(coord);
        if !val.is_empty() {
            stats.count += 1;
        }
        if let CellValue::Number(n) = val {
            if n.is_finite() {
                stats.numeric_count += 1;
                stats.sum += n;
                min_v = Some(min_v.map_or(n, |m| m.min(n)));
                max_v = Some(max_v.map_or(n, |m| m.max(n)));
            }
        }
    }
    if stats.numeric_count > 0 {
        stats.avg = Some(stats.sum / stats.numeric_count as f64);
        stats.min = min_v;
        stats.max = max_v;
    }
    stats
}

/// Conditional formatting comparison operator.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CondOp {
    GreaterThan,
    LessThan,
    GreaterOrEqual,
    LessOrEqual,
    Equal,
}

impl CondOp {
    pub const fn symbol(self) -> &'static str {
        match self {
            Self::GreaterThan => ">",
            Self::LessThan => "<",
            Self::GreaterOrEqual => ">=",
            Self::LessOrEqual => "<=",
            Self::Equal => "=",
        }
    }
}

/// Active conditional formatting rule for the current sheet.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ConditionalRule {
    pub id: String,
    pub range: String,
    pub op: CondOp,
    pub threshold: f64,
    pub bg_color: String,
}

impl ConditionalRule {
    pub fn matches(&self, coord: CellCoord, value: &CellValue) -> bool {
        let CellValue::Number(n) = value else {
            return false;
        };
        let in_range = if self.range.trim().is_empty() || self.range.trim() == "*" {
            true
        } else if let Some(rng) = CellRange::parse(&self.range) {
            let (r0, c0, r1, c1) = rng.bounds();
            coord.row >= r0 && coord.row <= r1 && coord.col >= c0 && coord.col <= c1
        } else if let Some(single) = CellCoord::from_a1(&self.range) {
            single == coord
        } else {
            false
        };
        if !in_range {
            return false;
        }
        match self.op {
            CondOp::GreaterThan => *n > self.threshold,
            CondOp::LessThan => *n < self.threshold,
            CondOp::GreaterOrEqual => *n >= self.threshold - 1e-12,
            CondOp::LessOrEqual => *n <= self.threshold + 1e-12,
            CondOp::Equal => (*n - self.threshold).abs() < 1e-12,
        }
    }
}

/// Internal clipboard snapshot for formula-aware copy, cut & paste.
#[derive(Debug, Clone, PartialEq)]
pub struct ClipboardBlock {
    pub origin: CellCoord,
    pub rows: usize,
    pub cols: usize,
    pub entries: Vec<(usize, usize, String, CellStyle)>,
}

/// Highlighted formula reference range rendered as a subtle dashed colored box on the grid.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FormulaRefHighlight {
    pub r0: usize,
    pub c0: usize,
    pub r1: usize,
    pub c1: usize,
    pub color_idx: usize,
}

impl FormulaRefHighlight {
    pub fn contains(self, coord: CellCoord) -> bool {
        coord.row >= self.r0
            && coord.row <= self.r1
            && coord.col >= self.c0
            && coord.col <= self.c1
    }
}

/// Active formula point-and-click cell/range picking session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FormulaPickState {
    pub insert_start: usize,
    pub insert_len: usize,
    pub anchor: CellCoord,
    pub focus: CellCoord,
    pub dragging: bool,
}

/// Drag-fill direction from the blue fill handle.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FillDirection {
    Down,
    Right,
    Up,
    Left,
}

/// Active blue Fill Handle drag state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FillDragState {
    pub source: Selection,
    pub target: CellCoord,
    pub increment_single: bool,
}

/// Ensure a sheet has at least `MIN_ROWS x MIN_COLS` (50 x 26, A–Z) grid capacity.
pub fn ensure_min_grid_size(sheet: &mut SpreadsheetSheet) {
    if sheet.rows < MIN_ROWS {
        sheet.rows = MIN_ROWS;
    }
    if sheet.cols < MIN_COLS {
        sheet.cols = MIN_COLS;
    }
}

/// Create a clean 100% blank workbook with 50 rows x 26 columns (`A`–`Z`).
pub fn blank_workbook(title: impl Into<String>) -> CellmateWorkbook {
    CellmateWorkbook {
        title: title.into(),
        active_sheet: 0,
        sheets: vec![SpreadsheetSheet {
            name: "Sheet 1".into(),
            rows: MIN_ROWS,
            cols: MIN_COLS,
            cells: BTreeMap::new(),
            col_widths: BTreeMap::new(),
            charts: Vec::new(),
        }],
    }
}

/// Build and evaluate a multi-sheet `FormulaEngine` from a `CellmateWorkbook`.
pub fn build_formula_engine(wb: &CellmateWorkbook) -> (FormulaEngine, RecalcReport) {
    let mut engine = FormulaEngine::new();
    let active_idx = wb.active_sheet.min(wb.sheets.len().saturating_sub(1));

    for (idx, sheet) in wb.sheets.iter().enumerate() {
        let name = if sheet.name.trim().is_empty() {
            format!("Sheet {}", idx + 1)
        } else {
            sheet.name.clone()
        };
        engine.add_sheet(&name);
        for (addr, data) in &sheet.cells {
            if let Some(coord) = CellCoord::from_a1(addr) {
                if !data.raw.is_empty() {
                    engine.set_sheet_cell(&name, coord, data.raw.clone());
                }
            }
        }
    }

    if let Some(active) = wb.sheets.get(active_idx) {
        let name = if active.name.trim().is_empty() {
            format!("Sheet {}", active_idx + 1)
        } else {
            active.name.clone()
        };
        engine.set_active_sheet(&name);
    }

    let report = engine.recalculate_all();
    (engine, report)
}

/// Format an evaluated `CellValue` according to a cell's `NumberFormat`.
pub fn format_cell_display(val: &CellValue, fmt: NumberFormat) -> String {
    match val {
        CellValue::Number(n) => {
            if !n.is_finite() {
                return "#NUM!".to_string();
            }
            let clean = if *n == 0.0 { 0.0 } else { *n };
            match fmt {
                NumberFormat::General => format_number(clean),
                NumberFormat::Currency => format_currency(clean),
                NumberFormat::Percent => format!("{:.1}%", clean * 100.0),
                NumberFormat::Decimal2 => format_grouped_decimals(clean, 2),
                NumberFormat::Integer => format_grouped_decimals(clean.round(), 0),
            }
        }
        other => other.to_display_string(),
    }
}

fn format_currency(n: f64) -> String {
    let neg = n < 0.0;
    let formatted = format_grouped_decimals(n.abs(), 2);
    if neg {
        format!("-${formatted}")
    } else {
        format!("${formatted}")
    }
}

fn format_grouped_decimals(n: f64, decimals: usize) -> String {
    let neg = n < 0.0;
    let abs_str = format!("{:.*}", decimals, n.abs());
    let (int_part, frac_part) = abs_str
        .split_once('.')
        .map(|(a, b)| (a, Some(b)))
        .unwrap_or((abs_str.as_str(), None));
    let mut grouped = String::with_capacity(int_part.len() + int_part.len() / 3);
    let len = int_part.len();
    for (i, ch) in int_part.chars().enumerate() {
        if i > 0 && (len - i) % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(ch);
    }
    let mut out = String::new();
    if neg {
        out.push('-');
    }
    out.push_str(&grouped);
    if let Some(fp) = frac_part {
        if decimals > 0 {
            out.push('.');
            out.push_str(fp);
        }
    }
    out
}

/// Set or clear a cell's raw text while preserving its existing `CellStyle`.
pub fn set_cell_raw(sheet: &mut SpreadsheetSheet, coord: CellCoord, raw: String) {
    let addr = coord.to_a1();
    if raw.is_empty() {
        if let Some(entry) = sheet.cells.get_mut(&addr) {
            entry.raw.clear();
            if entry.style == CellStyle::default() {
                sheet.cells.remove(&addr);
            }
        }
        return;
    }
    let entry = sheet.cells.entry(addr).or_default();
    entry.raw = raw;
    if coord.row + 1 > sheet.rows {
        sheet.rows = coord.row + 1;
    }
    if coord.col + 1 > sheet.cols {
        sheet.cols = coord.col + 1;
    }
}

pub fn clear_selection_values(sheet: &mut SpreadsheetSheet, sel: Selection) {
    for coord in sel.coords() {
        set_cell_raw(sheet, coord, String::new());
    }
}

/// Reset all formatting (`CellStyle`) across the selected range while preserving cell values.
pub fn clear_selection_formatting(sheet: &mut SpreadsheetSheet, sel: Selection) {
    for coord in sel.coords() {
        let addr = coord.to_a1();
        if let Some(entry) = sheet.cells.get_mut(&addr) {
            entry.style = CellStyle::default();
            if entry.raw.is_empty() {
                sheet.cells.remove(&addr);
            }
        }
    }
}

pub fn apply_style_to_selection<F: Fn(&mut CellStyle)>(
    sheet: &mut SpreadsheetSheet,
    sel: Selection,
    f: F,
) {
    for coord in sel.coords() {
        let addr = coord.to_a1();
        let entry = sheet.cells.entry(addr.clone()).or_default();
        f(&mut entry.style);
        if entry.raw.is_empty() && entry.style == CellStyle::default() {
            sheet.cells.remove(&addr);
        }
    }
}

// ============================================================================
// Cell Merging & Unmerging
// ============================================================================

/// Compute the set of `(row, col)` coordinates hidden underneath active merged cells.
pub fn compute_merged_covered_cells(sheet: &SpreadsheetSheet) -> HashSet<(usize, usize)> {
    let mut covered = HashSet::new();
    for (addr, data) in &sheet.cells {
        if let Some((rs, cs)) = data.style.merge_span {
            let rs = (rs as usize).max(1);
            let cs = (cs as usize).max(1);
            if rs <= 1 && cs <= 1 {
                continue;
            }
            if let Some(origin) = CellCoord::from_a1(addr) {
                for r in origin.row..(origin.row + rs).min(sheet.rows) {
                    for c in origin.col..(origin.col + cs).min(sheet.cols) {
                        if r != origin.row || c != origin.col {
                            covered.insert((r, c));
                        }
                    }
                }
            }
        }
    }
    covered
}

/// If `coord` falls inside a merged cell span, return the top-left master coordinate.
pub fn resolve_merge_anchor(sheet: &SpreadsheetSheet, coord: CellCoord) -> CellCoord {
    for (addr, data) in &sheet.cells {
        if let Some((rs, cs)) = data.style.merge_span {
            let rs = (rs as usize).max(1);
            let cs = (cs as usize).max(1);
            if rs <= 1 && cs <= 1 {
                continue;
            }
            if let Some(origin) = CellCoord::from_a1(addr) {
                if coord.row >= origin.row
                    && coord.row < origin.row + rs
                    && coord.col >= origin.col
                    && coord.col < origin.col + cs
                {
                    return origin;
                }
            }
        }
    }
    coord
}

/// Toggle merge on `sel`. Returns `true` if a new merge was created, `false` if unmerged or no-op.
pub fn toggle_merge_selection(sheet: &mut SpreadsheetSheet, sel: Selection) -> bool {
    let (r0, c0, r1, c1) = sel.bounds();

    // Check if any existing merge overlaps the selection
    let mut overlapping_origins = Vec::new();
    for (addr, data) in &sheet.cells {
        if let Some((rs, cs)) = data.style.merge_span {
            let rs = (rs as usize).max(1);
            let cs = (cs as usize).max(1);
            if rs <= 1 && cs <= 1 {
                continue;
            }
            if let Some(origin) = CellCoord::from_a1(addr) {
                let mr1 = origin.row + rs - 1;
                let mc1 = origin.col + cs - 1;
                if origin.row <= r1 && mr1 >= r0 && origin.col <= c1 && mc1 >= c0 {
                    overlapping_origins.push(addr.clone());
                }
            }
        }
    }

    if !overlapping_origins.is_empty() {
        for addr in overlapping_origins {
            if let Some(cell) = sheet.cells.get_mut(&addr) {
                cell.style.merge_span = None;
                if cell.raw.is_empty() && cell.style == CellStyle::default() {
                    sheet.cells.remove(&addr);
                }
            }
        }
        return false;
    }

    if r0 == r1 && c0 == c1 {
        return false;
    }

    // Keep top-left value, or first non-empty value if top-left is blank
    let anchor_addr = CellCoord::new(r0, c0).to_a1();
    let mut kept_raw = sheet
        .cells
        .get(&anchor_addr)
        .map(|c| c.raw.clone())
        .unwrap_or_default();
    if kept_raw.is_empty() {
        'scan: for r in r0..=r1 {
            for c in c0..=c1 {
                let a = CellCoord::new(r, c).to_a1();
                if let Some(cd) = sheet.cells.get(&a) {
                    if !cd.raw.is_empty() {
                        kept_raw = cd.raw.clone();
                        break 'scan;
                    }
                }
            }
        }
    }

    // Clear covered cells so hidden values do not linger in formulas
    for r in r0..=r1 {
        for c in c0..=c1 {
            if r == r0 && c == c0 {
                continue;
            }
            sheet.cells.remove(&CellCoord::new(r, c).to_a1());
        }
    }

    let entry = sheet.cells.entry(anchor_addr).or_default();
    entry.raw = kept_raw;
    entry.style.merge_span = Some(((r1 - r0 + 1) as u32, (c1 - c0 + 1) as u32));
    true
}

// ============================================================================
// Clipboard: Internal Formula-Aware Block + Real System TSV Interop
// ============================================================================

pub fn copy_selection(sheet: &SpreadsheetSheet, sel: Selection) -> ClipboardBlock {
    let (r0, c0, r1, c1) = sel.bounds();
    let mut entries = Vec::new();
    for r in r0..=r1 {
        for c in c0..=c1 {
            let addr = CellCoord::new(r, c).to_a1();
            if let Some(cell) = sheet.cells.get(&addr) {
                entries.push((r - r0, c - c0, cell.raw.clone(), cell.style.clone()));
            } else {
                entries.push((r - r0, c - c0, String::new(), CellStyle::default()));
            }
        }
    }
    ClipboardBlock {
        origin: CellCoord::new(r0, c0),
        rows: r1 - r0 + 1,
        cols: c1 - c0 + 1,
        entries,
    }
}

/// Convert a selection into real Excel / Google Sheets tab-separated (`\t` / `\n`) text.
pub fn clipboard_to_tsv(
    sheet: &SpreadsheetSheet,
    engine: &FormulaEngine,
    sel: Selection,
) -> String {
    let (r0, c0, r1, c1) = sel.bounds();
    let mut lines = Vec::with_capacity(r1 - r0 + 1);
    for r in r0..=r1 {
        let mut cols = Vec::with_capacity(c1 - c0 + 1);
        for c in c0..=c1 {
            let coord = CellCoord::new(r, c);
            let fmt = sheet
                .cells
                .get(&coord.to_a1())
                .map(|cd| cd.style.number_format)
                .unwrap_or_default();
            let text = format_cell_display(&engine.get_value(coord), fmt);
            cols.push(tsv_escape(&text));
        }
        lines.push(cols.join("\t"));
    }
    lines.join("\n")
}

fn tsv_escape(s: &str) -> String {
    if s.contains('\t') || s.contains('\n') || s.contains('\r') || s.contains('"') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

/// Parse clipboard text copied from Excel, Google Sheets, Numbers, or webpages into a 2D grid.
pub fn parse_tsv_grid(input: &str) -> Vec<Vec<String>> {
    // Strip a single trailing newline added by spreadsheets on copy
    let trimmed = input
        .strip_suffix("\r\n")
        .or_else(|| input.strip_suffix('\n'))
        .unwrap_or(input);
    if trimmed.is_empty() {
        return Vec::new();
    }

    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut cur_row: Vec<String> = Vec::new();
    let mut cur_field = String::new();
    let mut in_quotes = false;
    let mut at_field_start = true;
    let mut chars = trimmed.chars().peekable();

    while let Some(ch) = chars.next() {
        match ch {
            '"' if at_field_start && !in_quotes => {
                in_quotes = true;
                at_field_start = false;
            }
            '"' if in_quotes => {
                if chars.peek() == Some(&'"') {
                    cur_field.push('"');
                    chars.next();
                } else {
                    in_quotes = false;
                }
            }
            '\t' if !in_quotes => {
                cur_row.push(std::mem::take(&mut cur_field));
                at_field_start = true;
            }
            '\r' if !in_quotes => {
                if chars.peek() == Some(&'\n') {
                    chars.next();
                }
                cur_row.push(std::mem::take(&mut cur_field));
                rows.push(std::mem::take(&mut cur_row));
                at_field_start = true;
            }
            '\n' if !in_quotes => {
                cur_row.push(std::mem::take(&mut cur_field));
                rows.push(std::mem::take(&mut cur_row));
                at_field_start = true;
            }
            other => {
                cur_field.push(other);
                at_field_start = false;
            }
        }
    }

    cur_row.push(cur_field);
    rows.push(cur_row);
    rows
}

/// Paste parsed TSV table data onto `sheet` starting at `sel.anchor` (or filling `sel` if 1x1).
pub fn paste_tsv_at(sheet: &mut SpreadsheetSheet, sel: Selection, tsv: &str) -> Option<Selection> {
    let grid = parse_tsv_grid(tsv);
    if grid.is_empty() {
        return None;
    }
    let target = sel.anchor;

    // Single value pasted over a multi-cell range fills every cell in that range
    if grid.len() == 1 && grid[0].len() == 1 && !sel.is_single() {
        let val = &grid[0][0];
        for coord in sel.coords() {
            set_cell_raw(sheet, coord, val.clone());
        }
        return Some(sel);
    }

    let mut max_cols = 1usize;
    for (dr, row) in grid.iter().enumerate() {
        max_cols = max_cols.max(row.len());
        for (dc, val) in row.iter().enumerate() {
            let dest = CellCoord::new(target.row + dr, target.col + dc);
            set_cell_raw(sheet, dest, val.clone());
        }
    }
    ensure_min_grid_size(sheet);

    Some(Selection {
        anchor: target,
        focus: CellCoord::new(
            target.row + grid.len().saturating_sub(1),
            target.col + max_cols.saturating_sub(1),
        ),
    })
}

pub fn paste_clipboard(
    sheet: &mut SpreadsheetSheet,
    clip: &ClipboardBlock,
    target: CellCoord,
) -> Selection {
    let d_row = target.row as isize - clip.origin.row as isize;
    let d_col = target.col as isize - clip.origin.col as isize;

    for (dr, dc, raw, style) in &clip.entries {
        let dest = CellCoord::new(target.row + dr, target.col + dc);
        let shifted = shift_formula_refs(raw, d_row, d_col);
        let mut next_style = style.clone();
        next_style.merge_span = None;
        let addr = dest.to_a1();
        if shifted.is_empty() && next_style == CellStyle::default() {
            sheet.cells.remove(&addr);
        } else {
            sheet.cells.insert(
                addr,
                CellData {
                    raw: shifted,
                    style: next_style,
                },
            );
        }
        if dest.row + 1 > sheet.rows {
            sheet.rows = dest.row + 1;
        }
        if dest.col + 1 > sheet.cols {
            sheet.cols = dest.col + 1;
        }
    }

    Selection {
        anchor: target,
        focus: CellCoord::new(
            target.row + clip.rows.saturating_sub(1),
            target.col + clip.cols.saturating_sub(1),
        ),
    }
}

/// Paste an internal `ClipboardBlock` onto `sel`, supporting 1-cell fill across a multi-cell selection.
pub fn paste_clipboard_into_selection(
    sheet: &mut SpreadsheetSheet,
    clip: &ClipboardBlock,
    sel: Selection,
) -> Selection {
    if clip.rows == 1 && clip.cols == 1 && !sel.is_single() {
        let (_, _, raw, style) = &clip.entries[0];
        let mut next_style = style.clone();
        next_style.merge_span = None;
        for coord in sel.coords() {
            let d_row = coord.row as isize - clip.origin.row as isize;
            let d_col = coord.col as isize - clip.origin.col as isize;
            let shifted = shift_formula_refs(raw, d_row, d_col);
            let addr = coord.to_a1();
            if shifted.is_empty() && next_style == CellStyle::default() {
                sheet.cells.remove(&addr);
            } else {
                sheet.cells.insert(
                    addr,
                    CellData {
                        raw: shifted,
                        style: next_style.clone(),
                    },
                );
            }
        }
        return sel;
    }
    paste_clipboard(sheet, clip, sel.anchor)
}

// ============================================================================
// Smart Drag-Fill Handle Engine (Formulas, Numbers, Months, Weekdays, Series)
// ============================================================================

const MONTHS_FULL: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

const MONTHS_SHORT: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const DAYS_FULL: [&str; 7] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];

const DAYS_SHORT: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const QUARTERS: [&str; 4] = ["Q1", "Q2", "Q3", "Q4"];

/// Compute the fill direction and preview rectangle `(r0, c0, r1, c1)` for a Fill Handle drag.
pub fn fill_preview_bounds(
    source: Selection,
    target: CellCoord,
) -> Option<(FillDirection, usize, usize, usize, usize)> {
    let (sr0, sc0, sr1, sc1) = source.bounds();
    if target.row >= sr0 && target.row <= sr1 && target.col >= sc0 && target.col <= sc1 {
        return None;
    }

    let (v_dir, v_dist) = if target.row > sr1 {
        (Some(FillDirection::Down), target.row - sr1)
    } else if target.row < sr0 {
        (Some(FillDirection::Up), sr0 - target.row)
    } else {
        (None, 0)
    };

    let (h_dir, h_dist) = if target.col > sc1 {
        (Some(FillDirection::Right), target.col - sc1)
    } else if target.col < sc0 {
        (Some(FillDirection::Left), sc0 - target.col)
    } else {
        (None, 0)
    };

    if v_dist == 0 && h_dist == 0 {
        return None;
    }

    if v_dist >= h_dist {
        match v_dir? {
            FillDirection::Down => Some((FillDirection::Down, sr1 + 1, sc0, target.row, sc1)),
            FillDirection::Up => Some((FillDirection::Up, target.row, sc0, sr0 - 1, sc1)),
            _ => None,
        }
    } else {
        match h_dir? {
            FillDirection::Right => Some((FillDirection::Right, sr0, sc1 + 1, sr1, target.col)),
            FillDirection::Left => Some((FillDirection::Left, sr0, target.col, sr1, sc0 - 1)),
            _ => None,
        }
    }
}

/// Execute intelligent Excel/Sheets fill from `source` out to `target`, shifting formulas and
/// extrapolating numeric, month, weekday, quarter, and numbered-label series.
pub fn smart_fill_range(
    sheet: &mut SpreadsheetSheet,
    source: Selection,
    target: CellCoord,
    increment_single_number: bool,
) -> Option<Selection> {
    let (dir, pr0, pc0, pr1, pc1) = fill_preview_bounds(source, target)?;
    let (sr0, sc0, sr1, sc1) = source.bounds();

    match dir {
        FillDirection::Down | FillDirection::Up => {
            for c in sc0..=sc1 {
                let src_cells: Vec<CellData> = (sr0..=sr1)
                    .map(|r| {
                        sheet
                            .cells
                            .get(&CellCoord::new(r, c).to_a1())
                            .cloned()
                            .unwrap_or_default()
                    })
                    .collect();
                for r in pr0..=pr1 {
                    let pos = r as isize - sr0 as isize;
                    let filled =
                        generate_series_cell(&src_cells, pos, true, increment_single_number);
                    write_filled_cell(sheet, CellCoord::new(r, c), filled);
                }
            }
        }
        FillDirection::Right | FillDirection::Left => {
            for r in sr0..=sr1 {
                let src_cells: Vec<CellData> = (sc0..=sc1)
                    .map(|c| {
                        sheet
                            .cells
                            .get(&CellCoord::new(r, c).to_a1())
                            .cloned()
                            .unwrap_or_default()
                    })
                    .collect();
                for c in pc0..=pc1 {
                    let pos = c as isize - sc0 as isize;
                    let filled =
                        generate_series_cell(&src_cells, pos, false, increment_single_number);
                    write_filled_cell(sheet, CellCoord::new(r, c), filled);
                }
            }
        }
    }

    ensure_min_grid_size(sheet);

    let new_r0 = sr0.min(pr0);
    let new_c0 = sc0.min(pc0);
    let new_r1 = sr1.max(pr1);
    let new_c1 = sc1.max(pc1);
    Some(Selection {
        anchor: CellCoord::new(new_r0, new_c0),
        focus: CellCoord::new(new_r1, new_c1),
    })
}

fn write_filled_cell(sheet: &mut SpreadsheetSheet, dest: CellCoord, mut data: CellData) {
    data.style.merge_span = None;
    let addr = dest.to_a1();
    if data.raw.is_empty() && data.style == CellStyle::default() {
        sheet.cells.remove(&addr);
    } else {
        sheet.cells.insert(addr, data);
    }
    if dest.row + 1 > sheet.rows {
        sheet.rows = dest.row + 1;
    }
    if dest.col + 1 > sheet.cols {
        sheet.cols = dest.col + 1;
    }
}

fn generate_series_cell(
    src: &[CellData],
    pos: isize,
    vertical: bool,
    increment_single_number: bool,
) -> CellData {
    let k = src.len().max(1);
    let src_idx = pos.rem_euclid(k as isize) as usize;
    let template = &src[src_idx];
    let mut style = template.style.clone();
    style.merge_span = None;

    // 1. Formula shifting (always uses boredroom_formulas::shift_formula_refs!)
    if template.raw.trim_start().starts_with('=') {
        let delta = pos - src_idx as isize;
        let (d_row, d_col) = if vertical { (delta, 0) } else { (0, delta) };
        return CellData {
            raw: shift_formula_refs(&template.raw, d_row, d_col),
            style,
        };
    }

    let raws: Vec<&str> = src.iter().map(|c| c.raw.trim()).collect();
    if raws.iter().all(|s| !s.is_empty()) && !raws.iter().any(|s| s.starts_with('=')) {
        // 2. Cyclic calendar/quarter sequences (Jan -> Feb, Mar; Monday -> Tuesday, Wednesday; Q1 -> Q2)
        for list in [
            MONTHS_FULL.as_slice(),
            MONTHS_SHORT.as_slice(),
            DAYS_FULL.as_slice(),
            DAYS_SHORT.as_slice(),
            QUARTERS.as_slice(),
        ] {
            if let Some(next_text) = match_cyclic_sequence(&raws, pos, list) {
                return CellData {
                    raw: next_text,
                    style,
                };
            }
        }

        // 3. Pure numeric linear series (1, 2 -> 3, 4, 5; 10, 20 -> 30, 40)
        let nums: Option<Vec<f64>> = raws
            .iter()
            .map(|s| s.parse::<f64>().ok().filter(|n| n.is_finite()))
            .collect();
        if let Some(vals) = nums {
            if vals.len() >= 2 {
                let step = (vals[vals.len() - 1] - vals[0]) / (vals.len() - 1) as f64;
                let next_val = vals[0] + pos as f64 * step;
                let snapped = if (next_val - next_val.round()).abs() < 1e-9 {
                    next_val.round()
                } else {
                    (next_val * 1e9).round() / 1e9
                };
                return CellData {
                    raw: format_number(snapped),
                    style,
                };
            } else if increment_single_number {
                let next_val = vals[0] + pos as f64;
                let snapped = if (next_val - next_val.round()).abs() < 1e-9 {
                    next_val.round()
                } else {
                    (next_val * 1e9).round() / 1e9
                };
                return CellData {
                    raw: format_number(snapped),
                    style,
                };
            }
        }

        // 4. Numbered text labels (e.g. "Item 1" -> "Item 2, Item 3", "Week 1" -> "Week 2", "ID-001" -> "ID-002")
        if let Some(next_label) = match_numbered_label(&raws, pos) {
            return CellData {
                raw: next_label,
                style,
            };
        }
    }

    // 5. Fallback: cycle copy source value and style
    CellData {
        raw: template.raw.clone(),
        style,
    }
}

fn match_cyclic_sequence(raws: &[&str], pos: isize, list: &[&str]) -> Option<String> {
    let indices: Option<Vec<usize>> = raws
        .iter()
        .map(|s| list.iter().position(|item| item.eq_ignore_ascii_case(s)))
        .collect();
    let indices = indices?;
    let len = list.len() as isize;
    let step = if indices.len() == 1 {
        1isize
    } else {
        let diff = (indices[1] as isize - indices[0] as isize).rem_euclid(len);
        // Verify uniform step across all source cells
        for i in 1..indices.len() {
            let d = (indices[i] as isize - indices[i - 1] as isize).rem_euclid(len);
            if d != diff {
                return None;
            }
        }
        diff
    };

    let target_idx = (indices[0] as isize + pos * step).rem_euclid(len) as usize;
    let canonical = list[target_idx];
    Some(apply_case_style(raws[0], canonical))
}

fn apply_case_style(sample: &str, canonical: &str) -> String {
    let letters: Vec<char> = sample.chars().filter(|c| c.is_alphabetic()).collect();
    if !letters.is_empty() && letters.iter().all(|c| c.is_uppercase()) {
        canonical.to_uppercase()
    } else if !letters.is_empty() && letters.iter().all(|c| c.is_lowercase()) {
        canonical.to_lowercase()
    } else {
        canonical.to_string()
    }
}

fn split_trailing_int(s: &str) -> Option<(&str, i64, usize)> {
    let bytes = s.as_bytes();
    let mut split = bytes.len();
    while split > 0 && bytes[split - 1].is_ascii_digit() {
        split -= 1;
    }
    if split == 0 || split == bytes.len() {
        return None;
    }
    let prefix = &s[..split];
    let digits = &s[split..];
    let num = digits.parse::<i64>().ok()?;
    let pad_width = if digits.starts_with('0') && digits.len() > 1 {
        digits.len()
    } else {
        0
    };
    Some((prefix, num, pad_width))
}

fn match_numbered_label(raws: &[&str], pos: isize) -> Option<String> {
    let parsed: Option<Vec<(&str, i64, usize)>> =
        raws.iter().map(|s| split_trailing_int(s)).collect();
    let parsed = parsed?;
    let prefix = parsed[0].0;
    if !parsed.iter().all(|(p, _, _)| *p == prefix) {
        return None;
    }
    let step = if parsed.len() == 1 {
        1i64
    } else {
        let d = parsed[1].1 - parsed[0].1;
        if !parsed.windows(2).all(|w| w[1].1 - w[0].1 == d) {
            return None;
        }
        d
    };
    let next_num = parsed[0].1 + pos as i64 * step;
    let pad = parsed[0].2;
    if pad > 0 && next_num >= 0 {
        Some(format!("{prefix}{next_num:0pad$}"))
    } else {
        Some(format!("{prefix}{next_num}"))
    }
}

/// Fill down from the top row of `sel` across all lower rows, shifting relative formula refs.
pub fn fill_down_selection(sheet: &mut SpreadsheetSheet, sel: Selection) -> usize {
    let (r0, c0, r1, c1) = sel.bounds();
    if r1 <= r0 {
        return 0;
    }
    let mut filled = 0usize;
    for c in c0..=c1 {
        let src_addr = CellCoord::new(r0, c).to_a1();
        let src = sheet.cells.get(&src_addr).cloned().unwrap_or_default();
        for r in (r0 + 1)..=r1 {
            let d_row = (r - r0) as isize;
            let shifted = shift_formula_refs(&src.raw, d_row, 0);
            let mut st = src.style.clone();
            st.merge_span = None;
            let dest_addr = CellCoord::new(r, c).to_a1();
            if shifted.is_empty() && st == CellStyle::default() {
                sheet.cells.remove(&dest_addr);
            } else {
                sheet.cells.insert(
                    dest_addr,
                    CellData {
                        raw: shifted,
                        style: st,
                    },
                );
            }
            filled += 1;
        }
    }
    filled
}

/// Fill right from the leftmost column of `sel` across all columns to the right.
pub fn fill_right_selection(sheet: &mut SpreadsheetSheet, sel: Selection) -> usize {
    let (r0, c0, r1, c1) = sel.bounds();
    if c1 <= c0 {
        return 0;
    }
    let mut filled = 0usize;
    for r in r0..=r1 {
        let src_addr = CellCoord::new(r, c0).to_a1();
        let src = sheet.cells.get(&src_addr).cloned().unwrap_or_default();
        for c in (c0 + 1)..=c1 {
            let d_col = (c - c0) as isize;
            let shifted = shift_formula_refs(&src.raw, 0, d_col);
            let mut st = src.style.clone();
            st.merge_span = None;
            let dest_addr = CellCoord::new(r, c).to_a1();
            if shifted.is_empty() && st == CellStyle::default() {
                sheet.cells.remove(&dest_addr);
            } else {
                sheet.cells.insert(
                    dest_addr,
                    CellData {
                        raw: shifted,
                        style: st,
                    },
                );
            }
            filled += 1;
        }
    }
    filled
}

// ============================================================================
// Formula Point-and-Click Reference Selection & Grid Range Highlights
// ============================================================================

/// Auto-close unclosed parentheses on formulas when committing with Enter (Excel & Google Sheets behavior),
/// ignoring parentheses inside double-quoted string literals.
pub fn auto_close_formula_parens(raw: &str) -> String {
    if !raw.trim_start().starts_with('=') {
        return raw.to_string();
    }
    let mut depth = 0usize;
    let mut in_quotes = false;
    let mut chars = raw.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '"' => {
                if in_quotes && chars.peek() == Some(&'"') {
                    chars.next();
                } else {
                    in_quotes = !in_quotes;
                }
            }
            '(' if !in_quotes => depth += 1,
            ')' if !in_quotes => depth = depth.saturating_sub(1),
            _ => {}
        }
    }
    if depth == 0 {
        raw.to_string()
    } else {
        let mut out = String::with_capacity(raw.len() + depth);
        out.push_str(raw);
        for _ in 0..depth {
            out.push(')');
        }
        out
    }
}

/// Returns true when editing a formula (`=...`) and the cursor sits right after an operator
/// or delimiter where clicking/dragging another cell should insert its A1 / range reference.
pub fn can_point_select_formula_ref(draft: &str, cursor_byte: usize) -> bool {
    if !draft.trim_start().starts_with('=') {
        return false;
    }
    let idx = clamp_char_boundary(draft, cursor_byte);
    let prefix = draft[..idx].trim_end();
    let Some(last) = prefix.chars().last() else {
        return false;
    };
    matches!(
        last,
        '(' | ',' | '+' | '-' | '*' | '/' | '^' | '&' | '=' | '<' | '>' | ':'
    )
}

/// Insert or replace a reference substring at `insert_start..insert_start + replace_len`,
/// returning `(updated_formula, new_cursor_byte)`.
pub fn insert_or_replace_formula_ref(
    draft: &str,
    insert_start: usize,
    replace_len: usize,
    ref_str: &str,
) -> (String, usize) {
    let start = clamp_char_boundary(draft, insert_start);
    let end = clamp_char_boundary(draft, start.saturating_add(replace_len));
    let mut out = String::with_capacity(draft.len() + ref_str.len());
    out.push_str(&draft[..start]);
    out.push_str(ref_str);
    out.push_str(&draft[end..]);
    (out, start + ref_str.len())
}

fn clamp_char_boundary(s: &str, idx: usize) -> usize {
    let mut i = idx.min(s.len());
    while i > 0 && !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

/// Extract all cell & range references inside a formula draft for colored dashed grid outlines.
pub fn extract_formula_ref_ranges(draft: &str) -> Vec<FormulaRefHighlight> {
    if !draft.trim_start().starts_with('=') {
        return Vec::new();
    }
    let Ok(tokens) = tokenize(draft) else {
        return Vec::new();
    };
    let mut out: Vec<FormulaRefHighlight> = Vec::new();
    let mut i = 0usize;
    while i < tokens.len() {
        if let TokenKind::CellRef(ref start_ref) = tokens[i].kind {
            if start_ref.sheet.is_some() {
                i += 1;
                continue;
            }
            let (r0, c0, r1, c1) = if i + 2 < tokens.len()
                && matches!(tokens[i + 1].kind, TokenKind::Colon)
            {
                if let TokenKind::CellRef(ref end_ref) = tokens[i + 2].kind {
                    let s = start_ref.coord();
                    let e = end_ref.coord();
                    i += 3;
                    (
                        s.row.min(e.row),
                        s.col.min(e.col),
                        s.row.max(e.row),
                        s.col.max(e.col),
                    )
                } else {
                    let s = start_ref.coord();
                    i += 1;
                    (s.row, s.col, s.row, s.col)
                }
            } else {
                let s = start_ref.coord();
                i += 1;
                (s.row, s.col, s.row, s.col)
            };

            if !out
                .iter()
                .any(|h| h.r0 == r0 && h.c0 == c0 && h.r1 == r1 && h.c1 == c1)
            {
                let color_idx = out.len() % 6;
                out.push(FormulaRefHighlight {
                    r0,
                    c0,
                    r1,
                    c1,
                    color_idx,
                });
            }
        } else {
            i += 1;
        }
    }
    out
}

// ============================================================================
// Auto-Fit Column Width & Smart AutoSum
// ============================================================================

/// Compute an ideal pixel width for `col` based on its longest formatted cell display value.
pub fn auto_fit_column_width(
    sheet: &SpreadsheetSheet,
    engine: &FormulaEngine,
    col: usize,
) -> u32 {
    let mut max_px = 0.0_f64;
    for r in 0..sheet.rows {
        let coord = CellCoord::new(r, col);
        let addr = coord.to_a1();
        let cd = sheet.cells.get(&addr);
        // Skip wide horizontal merged banner cells so they don't bloat column A
        if let Some(cell) = cd {
            if let Some((_, cs)) = cell.style.merge_span {
                if cs > 1 {
                    continue;
                }
            }
        }
        let val = engine.get_value(coord);
        if val.is_empty() {
            continue;
        }
        let style = cd.map(|c| &c.style);
        let fmt = style.map(|s| s.number_format).unwrap_or_default();
        let text = format_cell_display(&val, fmt);
        if text.is_empty() {
            continue;
        }
        let font_px = style.and_then(|s| s.font_size).unwrap_or(13) as f64;
        let bold_factor = if style.is_some_and(|s| s.bold) {
            1.08
        } else {
            1.0
        };
        let longest_line = text
            .lines()
            .map(|l| l.chars().count())
            .max()
            .unwrap_or(0) as f64;
        let px = longest_line * (font_px * 0.58) * bold_factor + 24.0;
        if px > max_px {
            max_px = px;
        }
    }

    if max_px <= 1.0 {
        DEFAULT_COL_WIDTH
    } else {
        (max_px.ceil() as u32).clamp(72, 380)
    }
}

/// Infer an AutoSum (`=SUM(...)`) target cell and formula from the active selection.
pub fn infer_autosum_formula(
    sheet: &SpreadsheetSheet,
    engine: &FormulaEngine,
    sel: Selection,
) -> Option<(CellCoord, String)> {
    let (r0, c0, r1, c1) = sel.bounds();
    if !sel.is_single() {
        let range = sel.to_a1_range();
        let target = if r1 > r0 {
            CellCoord::new((r1 + 1).min(sheet.rows.saturating_sub(1)), c0)
        } else {
            CellCoord::new(r0, (c1 + 1).min(sheet.cols.saturating_sub(1)))
        };
        return Some((target, format!("=SUM({range})")));
    }

    // Single cell: scan contiguous numeric cells directly above
    if r0 > 0 {
        let mut top = r0;
        let mut r = r0;
        while r > 0 {
            let above = CellCoord::new(r - 1, c0);
            if matches!(engine.get_value(above), CellValue::Number(_)) {
                top = r - 1;
                r -= 1;
            } else {
                break;
            }
        }
        if top < r0 {
            let range = format!(
                "{}:{}",
                CellCoord::new(top, c0).to_a1(),
                CellCoord::new(r0 - 1, c0).to_a1()
            );
            return Some((sel.anchor, format!("=SUM({range})")));
        }
    }

    // Otherwise scan contiguous numeric cells directly to the left
    if c0 > 0 {
        let mut left = c0;
        let mut c = c0;
        while c > 0 {
            let prev = CellCoord::new(r0, c - 1);
            if matches!(engine.get_value(prev), CellValue::Number(_)) {
                left = c - 1;
                c -= 1;
            } else {
                break;
            }
        }
        if left < c0 {
            let range = format!(
                "{}:{}",
                CellCoord::new(r0, left).to_a1(),
                CellCoord::new(r0, c0 - 1).to_a1()
            );
            return Some((sel.anchor, format!("=SUM({range})")));
        }
    }

    Some((sel.anchor, "=SUM()".to_string()))
}

// ============================================================================
// Row & Column Mutations + Sorting
// ============================================================================

/// Insert a blank row at 0-based `row_idx`, pushing rows `>= row_idx` down by 1.
pub fn insert_row_at(sheet: &mut SpreadsheetSheet, row_idx: usize) {
    let mut next_cells = BTreeMap::new();
    for (addr, mut data) in std::mem::take(&mut sheet.cells) {
        if let Some(coord) = CellCoord::from_a1(&addr) {
            if coord.row >= row_idx {
                let new_coord = CellCoord::new(coord.row + 1, coord.col);
                data.raw = shift_formula_refs(&data.raw, 1, 0);
                next_cells.insert(new_coord.to_a1(), data);
            } else {
                next_cells.insert(addr, data);
            }
        }
    }
    sheet.cells = next_cells;
    sheet.rows += 1;
}

/// Delete row at 0-based `row_idx`, pulling lower rows up by 1.
pub fn delete_row_at(sheet: &mut SpreadsheetSheet, row_idx: usize) {
    if sheet.rows <= 1 {
        return;
    }
    let mut next_cells = BTreeMap::new();
    for (addr, mut data) in std::mem::take(&mut sheet.cells) {
        if let Some(coord) = CellCoord::from_a1(&addr) {
            if coord.row == row_idx {
                continue;
            } else if coord.row > row_idx {
                let new_coord = CellCoord::new(coord.row - 1, coord.col);
                data.raw = shift_formula_refs(&data.raw, -1, 0);
                next_cells.insert(new_coord.to_a1(), data);
            } else {
                next_cells.insert(addr, data);
            }
        }
    }
    sheet.cells = next_cells;
    sheet.rows = sheet.rows.saturating_sub(1).max(MIN_ROWS);
}

/// Insert a blank column at 0-based `col_idx`, shifting columns `>= col_idx` right by 1.
pub fn insert_col_at(sheet: &mut SpreadsheetSheet, col_idx: usize) {
    let mut next_cells = BTreeMap::new();
    for (addr, mut data) in std::mem::take(&mut sheet.cells) {
        if let Some(coord) = CellCoord::from_a1(&addr) {
            if coord.col >= col_idx {
                let new_coord = CellCoord::new(coord.row, coord.col + 1);
                data.raw = shift_formula_refs(&data.raw, 0, 1);
                next_cells.insert(new_coord.to_a1(), data);
            } else {
                next_cells.insert(addr, data);
            }
        }
    }
    sheet.cells = next_cells;
    let mut next_widths = BTreeMap::new();
    for (c, w) in std::mem::take(&mut sheet.col_widths) {
        if c >= col_idx {
            next_widths.insert(c + 1, w);
        } else {
            next_widths.insert(c, w);
        }
    }
    sheet.col_widths = next_widths;
    sheet.cols += 1;
}

/// Delete column at 0-based `col_idx`, shifting columns `> col_idx` left by 1.
pub fn delete_col_at(sheet: &mut SpreadsheetSheet, col_idx: usize) {
    if sheet.cols <= 1 {
        return;
    }
    let mut next_cells = BTreeMap::new();
    for (addr, mut data) in std::mem::take(&mut sheet.cells) {
        if let Some(coord) = CellCoord::from_a1(&addr) {
            if coord.col == col_idx {
                continue;
            } else if coord.col > col_idx {
                let new_coord = CellCoord::new(coord.row, coord.col - 1);
                data.raw = shift_formula_refs(&data.raw, 0, -1);
                next_cells.insert(new_coord.to_a1(), data);
            } else {
                next_cells.insert(addr, data);
            }
        }
    }
    sheet.cells = next_cells;
    let mut next_widths = BTreeMap::new();
    for (c, w) in std::mem::take(&mut sheet.col_widths) {
        if c == col_idx {
            continue;
        } else if c > col_idx {
            next_widths.insert(c - 1, w);
        } else {
            next_widths.insert(c, w);
        }
    }
    sheet.col_widths = next_widths;
    sheet.cols = sheet.cols.saturating_sub(1).max(MIN_COLS);
}

/// Sort populated rows in a given range (or whole table below row 0) by `col`.
#[allow(clippy::too_many_arguments)]
pub fn sort_range_by_col(
    sheet: &mut SpreadsheetSheet,
    engine: &FormulaEngine,
    r0: usize,
    c0: usize,
    r1: usize,
    c1: usize,
    sort_col: usize,
    ascending: bool,
) {
    if r1 <= r0 {
        return;
    }
    let mut rows: Vec<(usize, CellValue, Vec<(usize, Option<CellData>)>)> = Vec::new();
    for r in r0..=r1 {
        let mut row_cells = Vec::new();
        let mut has_any = false;
        for c in c0..=c1 {
            let addr = CellCoord::new(r, c).to_a1();
            let cd = sheet.cells.get(&addr).cloned();
            if cd.as_ref().is_some_and(|d| !d.raw.is_empty()) {
                has_any = true;
            }
            row_cells.push((c, cd));
        }
        if has_any {
            let key = engine.get_value(CellCoord::new(r, sort_col));
            rows.push((r, key, row_cells));
        }
    }

    rows.sort_by(|a, b| {
        let ord = compare_sort_values(&a.1, &b.1);
        if ascending {
            ord
        } else {
            ord.reverse()
        }
    });

    for r in r0..=r1 {
        for c in c0..=c1 {
            sheet.cells.remove(&CellCoord::new(r, c).to_a1());
        }
    }

    for (offset, (orig_row, _, row_cells)) in rows.into_iter().enumerate() {
        let dest_row = r0 + offset;
        let d_row = dest_row as isize - orig_row as isize;
        for (c, cd_opt) in row_cells {
            if let Some(mut cd) = cd_opt {
                cd.raw = shift_formula_refs(&cd.raw, d_row, 0);
                sheet.cells.insert(CellCoord::new(dest_row, c).to_a1(), cd);
            }
        }
    }
}

fn compare_sort_values(a: &CellValue, b: &CellValue) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    match (a, b) {
        (CellValue::Empty, CellValue::Empty) => Ordering::Equal,
        (CellValue::Empty, _) => Ordering::Greater,
        (_, CellValue::Empty) => Ordering::Less,
        (CellValue::Number(x), CellValue::Number(y)) => x.total_cmp(y),
        (CellValue::Number(_), _) => Ordering::Less,
        (_, CellValue::Number(_)) => Ordering::Greater,
        _ => a
            .to_display_string()
            .to_ascii_lowercase()
            .cmp(&b.to_display_string().to_ascii_lowercase()),
    }
}

/// Find the contiguous data extent `(max_row, max_col)` that contains non-empty cells.
pub fn populated_bounds(sheet: &SpreadsheetSheet) -> (usize, usize) {
    let mut max_r = 0usize;
    let mut max_c = 0usize;
    for (addr, data) in &sheet.cells {
        if !data.raw.is_empty() {
            if let Some(coord) = CellCoord::from_a1(addr) {
                max_r = max_r.max(coord.row);
                max_c = max_c.max(coord.col);
            }
        }
    }
    (max_r, max_c)
}

// ============================================================================
// CSV & PDF Import / Export + Filter + Formula Autocomplete
// ============================================================================

/// Parse RFC 4180 CSV text into a fresh `SpreadsheetSheet`.
pub fn parse_csv_to_sheet(name: impl Into<String>, csv_text: &str) -> SpreadsheetSheet {
    let mut cells = BTreeMap::new();
    let mut row_idx = 0usize;
    let mut max_cols = MIN_COLS;

    for row in parse_csv_rows(csv_text) {
        if row.iter().all(|v| v.trim().is_empty()) {
            continue;
        }
        max_cols = max_cols.max(row.len() + 2);
        for (c_idx, val) in row.into_iter().enumerate() {
            if val.is_empty() {
                continue;
            }
            let addr = CellCoord::new(row_idx, c_idx).to_a1();
            cells.insert(
                addr,
                CellData {
                    raw: val,
                    style: CellStyle {
                        bold: row_idx == 0,
                        bg_color: if row_idx == 0 {
                            Some("#f1f5f9".into())
                        } else {
                            None
                        },
                        ..Default::default()
                    },
                },
            );
        }
        row_idx += 1;
    }

    SpreadsheetSheet {
        name: name.into(),
        rows: (row_idx + 12).max(MIN_ROWS),
        cols: max_cols,
        cells,
        col_widths: BTreeMap::new(),
        charts: Vec::new(),
    }
}

fn parse_csv_rows(input: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut cur_row = Vec::new();
    let mut cur_field = String::new();
    let mut in_quotes = false;
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        match ch {
            '"' => {
                if in_quotes && chars.peek() == Some(&'"') {
                    cur_field.push('"');
                    chars.next();
                } else {
                    in_quotes = !in_quotes;
                }
            }
            ',' if !in_quotes => {
                cur_row.push(cur_field.trim().to_string());
                cur_field.clear();
            }
            '\r' if !in_quotes => {
                if chars.peek() == Some(&'\n') {
                    chars.next();
                }
                cur_row.push(cur_field.trim().to_string());
                cur_field.clear();
                rows.push(std::mem::take(&mut cur_row));
            }
            '\n' if !in_quotes => {
                cur_row.push(cur_field.trim().to_string());
                cur_field.clear();
                rows.push(std::mem::take(&mut cur_row));
            }
            other => cur_field.push(other),
        }
    }

    if !cur_field.is_empty() || !cur_row.is_empty() {
        cur_row.push(cur_field.trim().to_string());
        rows.push(cur_row);
    }
    rows
}

/// Export a sheet's evaluated display values to RFC 4180 CSV.
pub fn sheet_to_csv(sheet: &SpreadsheetSheet, engine: &FormulaEngine) -> String {
    let (max_r, max_c) = populated_bounds(sheet);
    let mut lines = Vec::with_capacity(max_r + 1);
    for r in 0..=max_r {
        let mut cols = Vec::with_capacity(max_c + 1);
        for c in 0..=max_c {
            let coord = CellCoord::new(r, c);
            let fmt = sheet
                .cells
                .get(&coord.to_a1())
                .map(|cd| cd.style.number_format)
                .unwrap_or_default();
            let text = format_cell_display(&engine.get_value(coord), fmt);
            cols.push(csv_escape(&text));
        }
        lines.push(cols.join(","));
    }
    lines.join("\n")
}

fn csv_escape(s: &str) -> String {
    if s.contains(',') || s.contains('"') || s.contains('\n') || s.contains('\r') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

/// Extract headers and formatted display rows for `boredroom_pdf::generate_spreadsheet_pdf`.
pub fn sheet_to_pdf_table(
    sheet: &SpreadsheetSheet,
    engine: &FormulaEngine,
) -> (Vec<String>, Vec<Vec<String>>) {
    let (max_r, max_c) = populated_bounds(sheet);
    let mut headers = Vec::with_capacity(max_c + 1);
    for c in 0..=max_c {
        let coord = CellCoord::new(0, c);
        let fmt = sheet
            .cells
            .get(&coord.to_a1())
            .map(|cd| cd.style.number_format)
            .unwrap_or_default();
        let val = format_cell_display(&engine.get_value(coord), fmt);
        if val.is_empty() {
            headers.push(col_to_letters(c));
        } else {
            headers.push(val);
        }
    }

    let mut rows = Vec::new();
    for r in 1..=max_r {
        let mut row = Vec::with_capacity(max_c + 1);
        let mut any = false;
        for c in 0..=max_c {
            let coord = CellCoord::new(r, c);
            let fmt = sheet
                .cells
                .get(&coord.to_a1())
                .map(|cd| cd.style.number_format)
                .unwrap_or_default();
            let val = format_cell_display(&engine.get_value(coord), fmt);
            if !val.is_empty() {
                any = true;
            }
            row.push(val);
        }
        if any {
            rows.push(row);
        }
    }

    (headers, rows)
}

/// Check if a row matches the active quick-filter text (row 0 is always kept visible as header).
pub fn row_matches_filter(
    sheet: &SpreadsheetSheet,
    engine: &FormulaEngine,
    row: usize,
    filter_lower: &str,
) -> bool {
    if filter_lower.is_empty() || row == 0 {
        return true;
    }
    for c in 0..sheet.cols {
        let coord = CellCoord::new(row, c);
        let val = engine.get_value(coord).to_display_string();
        if !val.is_empty() && val.to_ascii_lowercase().contains(filter_lower) {
            return true;
        }
        if let Some(cd) = sheet.cells.get(&coord.to_a1()) {
            if cd.raw.to_ascii_lowercase().contains(filter_lower) {
                return true;
            }
        }
    }
    false
}

/// Extract the partial function identifier at the end of a formula input for autocomplete.
pub fn extract_formula_autocomplete_query(raw: &str) -> Option<(usize, String)> {
    if !raw.trim_start().starts_with('=') {
        return None;
    }
    let bytes = raw.as_bytes();
    let end = bytes.len();
    if end == 0 {
        return None;
    }
    let mut start = end;
    while start > 0 {
        let b = bytes[start - 1];
        if b.is_ascii_alphanumeric() || b == b'_' || b == b'.' {
            start -= 1;
        } else {
            break;
        }
    }
    if start == end {
        return None;
    }
    if start > 0 {
        let prev = bytes[start - 1];
        if prev == b'"' || prev == b'\'' || prev == b'!' || prev == b'$' {
            return None;
        }
    }
    let token = &raw[start..end];
    if !token.as_bytes()[0].is_ascii_alphabetic() {
        return None;
    }
    if CellRef::parse(token).is_some()
        && token.bytes().take_while(|b| b.is_ascii_alphabetic()).count() <= 2
    {
        return None;
    }
    Some((start, token.to_string()))
}

// ============================================================================
// Macro Action Executor (bridges boredroom-macros -> live Cellmate sheet!)
// ============================================================================

#[derive(Debug, Clone, Default)]
pub struct MacroApplyReport {
    pub applied_count: usize,
    pub trigger_confetti: bool,
    pub toasts: Vec<(boredroom_core::ToastLevel, String, String, Option<String>)>,
    pub create_docs: Vec<(String, String)>,
    pub create_sheets: Vec<(String, String)>,
}

pub fn apply_macro_actions(
    sheet: &mut SpreadsheetSheet,
    cond_rules: &mut Vec<ConditionalRule>,
    actions: &[MacroAction],
) -> MacroApplyReport {
    let mut report = MacroApplyReport::default();

    for action in actions {
        match action {
            MacroAction::SetCell { cell, value } => {
                if let Some(coord) = CellCoord::from_a1(cell) {
                    set_cell_raw(sheet, coord, value.clone());
                    report.applied_count += 1;
                }
            }
            MacroAction::SetFormula { cell, formula } => {
                if let Some(coord) = CellCoord::from_a1(cell) {
                    let f = if formula.trim_start().starts_with('=') {
                        formula.clone()
                    } else {
                        format!("={formula}")
                    };
                    set_cell_raw(sheet, coord, f);
                    report.applied_count += 1;
                }
            }
            MacroAction::FormatRange {
                range,
                bold,
                align,
                bg,
                num_fmt,
            } => {
                if let Some(sel) = parse_selection_str(range) {
                    apply_style_to_selection(sheet, sel, |st| {
                        if let Some(b) = bold {
                            st.bold = *b;
                        }
                        if let Some(a) = align {
                            st.align = match a {
                                MacroTextAlign::Left => CellAlign::Left,
                                MacroTextAlign::Center => CellAlign::Center,
                                MacroTextAlign::Right => CellAlign::Right,
                            };
                        }
                        if let Some(color) = bg {
                            st.bg_color = Some(color.clone());
                        }
                        if let Some(nf) = num_fmt {
                            st.number_format = parse_num_fmt_hint(nf);
                        }
                    });
                    report.applied_count += 1;
                }
            }
            MacroAction::SortRange {
                range,
                column,
                ascending,
            } => {
                if let Some(sel) = parse_selection_str(range) {
                    let (r0, c0, r1, c1) = sel.bounds();
                    let wb_tmp = CellmateWorkbook {
                        title: String::new(),
                        active_sheet: 0,
                        sheets: vec![sheet.clone()],
                    };
                    let (eng, _) = build_formula_engine(&wb_tmp);
                    let sort_col = c0 + (*column).min(c1 - c0);
                    sort_range_by_col(sheet, &eng, r0, c0, r1, c1, sort_col, *ascending);
                    report.applied_count += 1;
                }
            }
            MacroAction::FillDown { range } => {
                if let Some(sel) = parse_selection_str(range) {
                    fill_down_selection(sheet, sel);
                    report.applied_count += 1;
                }
            }
            MacroAction::AutoSumRow { range, target_cell } => {
                if let Some(rng) = CellRange::parse(range) {
                    let (r0, _, _, c1) = rng.bounds();
                    let target = if target_cell.trim().is_empty() {
                        Some(CellCoord::new(r0, c1 + 1))
                    } else {
                        CellCoord::from_a1(target_cell)
                    };
                    if let Some(coord) = target {
                        set_cell_raw(sheet, coord, format!("=SUM({})", rng.to_a1()));
                        report.applied_count += 1;
                    }
                }
            }
            MacroAction::AutoSumCol { range, target_cell } => {
                if let Some(rng) = CellRange::parse(range) {
                    let (_, c0, r1, _) = rng.bounds();
                    let target = if target_cell.trim().is_empty() {
                        Some(CellCoord::new(r1 + 1, c0))
                    } else {
                        CellCoord::from_a1(target_cell)
                    };
                    if let Some(coord) = target {
                        set_cell_raw(sheet, coord, format!("=SUM({})", rng.to_a1()));
                        report.applied_count += 1;
                    }
                }
            }
            MacroAction::HighlightAboveThreshold {
                range,
                threshold,
                bg,
            } => {
                cond_rules.push(ConditionalRule {
                    id: new_id("cf"),
                    range: range.clone(),
                    op: CondOp::GreaterThan,
                    threshold: *threshold,
                    bg_color: bg.clone(),
                });
                report.applied_count += 1;
            }
            MacroAction::InsertRow { index } => {
                insert_row_at(sheet, *index);
                report.applied_count += 1;
            }
            MacroAction::InsertCol { index } => {
                insert_col_at(sheet, *index);
                report.applied_count += 1;
            }
            MacroAction::TriggerConfetti => {
                report.trigger_confetti = true;
                report.applied_count += 1;
            }
            MacroAction::ShowToast {
                level,
                title,
                detail,
                quip,
            } => {
                let core_lvl = match level {
                    MacroToastLevel::Info => boredroom_core::ToastLevel::Info,
                    MacroToastLevel::Success => boredroom_core::ToastLevel::Success,
                    MacroToastLevel::Warning => boredroom_core::ToastLevel::Warning,
                    MacroToastLevel::Error => boredroom_core::ToastLevel::Error,
                };
                report
                    .toasts
                    .push((core_lvl, title.clone(), detail.clone(), quip.clone()));
                report.applied_count += 1;
            }
            MacroAction::CreateDocFromText { title, text } => {
                report.create_docs.push((title.clone(), text.clone()));
                report.applied_count += 1;
            }
            MacroAction::CreateSheetFromCsv { title, csv } => {
                report.create_sheets.push((title.clone(), csv.clone()));
                report.applied_count += 1;
            }
            _ => {}
        }
    }

    report
}

pub fn parse_selection_str(s: &str) -> Option<Selection> {
    if let Some(rng) = CellRange::parse(s) {
        Some(Selection {
            anchor: rng.start.coord(),
            focus: rng.end.coord(),
        })
    } else {
        CellCoord::from_a1(s).map(Selection::single)
    }
}

fn parse_num_fmt_hint(hint: &str) -> NumberFormat {
    let lower = hint.to_ascii_lowercase();
    if lower.contains('$') || lower.contains("currency") {
        NumberFormat::Currency
    } else if lower.contains('%') || lower.contains("percent") {
        NumberFormat::Percent
    } else if lower.contains("0.00") || lower.contains("decimal") {
        NumberFormat::Decimal2
    } else if lower == "0" || lower.contains("int") || lower == "#,##0" {
        NumberFormat::Integer
    } else {
        NumberFormat::General
    }
}

// ============================================================================
// Theme-Aware Color Adaptation (Light & Dark Modes)
// ============================================================================

/// Parse a 6-digit `#RRGGBB` hex string into `(r, g, b)`.
fn parse_hex_rgb(hex: &str) -> Option<(u8, u8, u8)> {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&clean[0..2], 16).ok()?;
    let g = u8::from_str_radix(&clean[2..4], 16).ok()?;
    let b = u8::from_str_radix(&clean[4..6], 16).ok()?;
    Some((r, g, b))
}

/// Determine whether a hex color is light so text contrast remains legible in both Light & Dark themes.
pub fn is_light_hex_color(hex: &str) -> bool {
    let Some((r, g, b)) = parse_hex_rgb(hex) else {
        return true;
    };
    let lum = 0.299 * r as f64 + 0.587 * g as f64 + 0.114 * b as f64;
    lum > 155.0
}

/// Adapt a cell's background color for Light vs Dark mode so pastel fills (like `#f1f5f9`,
/// `#eef2ff`, `#e8f0fe`, `#fde8e8`) become calm dark-tinted surfaces in Dark mode instead of
/// glaring white stripes, paired with high-contrast text color.
pub fn adapt_cell_bg_for_theme(hex: &str, dark_mode: bool) -> (String, Option<&'static str>) {
    let Some((r, g, b)) = parse_hex_rgb(hex) else {
        return (hex.to_string(), None);
    };
    let light = is_light_hex_color(hex);
    if !dark_mode {
        let fg = if light {
            Some("#111827")
        } else {
            Some("#f8fafc")
        };
        return (hex.to_string(), fg);
    }

    if !light {
        return (hex.to_string(), Some("#f1f5f9"));
    }

    // Transform light pastel RGB into a subtle, cohesive dark-mode surface tint over charcoal.
    let min_c = r.min(g).min(b);
    let max_c = r.max(g).max(b);
    let chroma = max_c - min_c;

    let adapted = if chroma < 14 {
        "#252b3b".to_string()
    } else {
        let map_ch = |c: u8| -> u8 {
            let norm = (c - min_c) as f64 / chroma as f64;
            (28.0 + norm * 44.0).round().clamp(24.0, 80.0) as u8
        };
        format!("#{:02x}{:02x}{:02x}", map_ch(r), map_ch(g), map_ch(b))
    };

    (adapted, Some("#f1f5f9"))
}

/// Keep very dark explicit text inks legible in Dark Mode when no light background is applied.
pub fn adapt_cell_text_for_theme(hex: &str, dark_mode: bool) -> String {
    if !dark_mode {
        return hex.to_string();
    }
    let Some((r, g, b)) = parse_hex_rgb(hex) else {
        return hex.to_string();
    };
    let lum = 0.299 * r as f64 + 0.587 * g as f64 + 0.114 * b as f64;
    if lum < 75.0 {
        let max_c = r.max(g).max(b);
        let min_c = r.min(g).min(b);
        if max_c - min_c < 18 {
            // Very dark neutral ink -> bright neutral ink in dark mode
            return "#ededec".to_string();
        }
        // Brighten dark chromatic ink so it pops gently on dark charcoal
        let lift = |c: u8| -> u8 { (c as f64 * 0.5 + 128.0).round().clamp(110.0, 245.0) as u8 };
        return format!("#{:02x}{:02x}{:02x}", lift(r), lift(g), lift(b));
    }
    hex.to_string()
}
