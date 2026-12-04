use crate::ast::{BinaryOp, Expr, UnaryOp};
use crate::engine::SheetGrid;
use crate::types::{
    CellCoord, CellRange, CellRef, CellValue, FormulaError, FormulaErrorKind, FormulaSideEffect,
};
use chrono::{Datelike, Duration, Local, NaiveDate, NaiveDateTime, Timelike};
use std::collections::HashMap;

const SYNERGY_PHRASES: &[&str] = &[
    "Circle back to leverage cross-functional paradigm bandwidth",
    "Double-click on low-hanging north-star deliverables",
    "Align stakeholder runways for scalable thought-leadership",
    "Operationalize holistic synergy across vertical silos",
    "Boil the ocean gently until Q4 optics stabilize",
    "Socialize the deck offline before we cascade actionables",
    "Empower agile blue-sky ideation at enterprise velocity",
    "Right-size our mission-critical bandwidth touchpoints",
];

pub struct EvalCtx<'a> {
    pub current_sheet: &'a str,
    pub current_cell: CellCoord,
    pub sheets: &'a HashMap<String, SheetGrid>,
    pub rng_state: &'a mut u64,
    pub synergy_counter: &'a mut usize,
    pub side_effects: &'a mut Vec<FormulaSideEffect>,
    pub fixed_now: Option<NaiveDateTime>,
}

impl<'a> EvalCtx<'a> {
    pub fn get_cell(&self, cell_ref: &CellRef) -> CellValue {
        let sheet_name = cell_ref.sheet.as_deref().unwrap_or(self.current_sheet);
        match self.sheets.get(sheet_name) {
            Some(sheet) => sheet.get_value(cell_ref.coord()),
            None => CellValue::Error(FormulaError::invalid_ref(format!(
                "Sheet '{sheet_name}' does not exist."
            ))),
        }
    }

    pub fn get_range_grid(&self, range: &CellRange) -> Result<Vec<Vec<CellValue>>, FormulaError> {
        let sheet_name = range.sheet.as_deref().unwrap_or(self.current_sheet);
        let sheet = self.sheets.get(sheet_name).ok_or_else(|| {
            FormulaError::invalid_ref(format!("Sheet '{sheet_name}' does not exist."))
        })?;
        let (r0, c0, r1, c1) = range.bounds();
        let rows = r1 - r0 + 1;
        let cols = c1 - c0 + 1;
        if rows.saturating_mul(cols) > 100_000 {
            return Err(FormulaError::num(
                "Range exceeds the 100,000-cell single evaluation limit.",
            ));
        }
        let mut grid = Vec::with_capacity(rows);
        for r in r0..=r1 {
            let mut row_vals = Vec::with_capacity(cols);
            for c in c0..=c1 {
                row_vals.push(sheet.get_value(CellCoord::new(r, c)));
            }
            grid.push(row_vals);
        }
        Ok(grid)
    }

    pub fn next_rand(&mut self) -> f64 {
        // Pure-Rust xorshift64* PRNG (works identically on native and wasm32)
        let mut x = *self.rng_state;
        if x == 0 {
            x = 0x9E37_79B9_7F4A_7C15;
        }
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        *self.rng_state = x;
        let v = x.wrapping_mul(0x2545_F491_4F6C_DD1D);
        // Convert top 53 bits to [0, 1)
        ((v >> 11) as f64) / ((1u64 << 53) as f64)
    }

    pub fn current_datetime(&self) -> NaiveDateTime {
        self.fixed_now
            .unwrap_or_else(|| Local::now().naive_local())
    }
}

/// Evaluate a parsed expression AST inside an evaluation context.
pub fn eval_expr(expr: &Expr, ctx: &mut EvalCtx<'_>) -> CellValue {
    match expr {
        Expr::Number(n) => {
            if n.is_finite() {
                CellValue::Number(*n)
            } else {
                CellValue::Error(FormulaError::num("Numeric overflow or NaN."))
            }
        }
        Expr::Text(s) => CellValue::Text(s.clone()),
        Expr::Bool(b) => CellValue::Bool(*b),
        Expr::Error(e) => CellValue::Error(e.clone()),
        Expr::Missing => CellValue::Empty,
        Expr::Cell(cell_ref) => ctx.get_cell(cell_ref),
        Expr::Range(range) => {
            // Standalone range outside a function: single-cell range collapses to its value,
            // multi-cell range yields #VALUE!
            if range.cell_count() == 1 {
                ctx.get_cell(&range.start)
            } else {
                CellValue::Error(FormulaError::value_err(
                    "A multi-cell range cannot be used directly as a scalar value.",
                ))
            }
        }
        Expr::Unary { op, expr } => {
            let val = eval_expr(expr, ctx);
            match val.to_number() {
                Ok(n) => match op {
                    UnaryOp::Plus => CellValue::Number(n),
                    UnaryOp::Negate => CellValue::Number(-n),
                    UnaryOp::Percent => CellValue::Number(n / 100.0),
                },
                Err(e) => CellValue::Error(e),
            }
        }
        Expr::Binary { op, left, right } => {
            let lv = eval_expr(left, ctx);
            if let CellValue::Error(e) = lv {
                return CellValue::Error(e);
            }
            let rv = eval_expr(right, ctx);
            if let CellValue::Error(e) = rv {
                return CellValue::Error(e);
            }
            eval_binary(*op, lv, rv)
        }
        Expr::FuncCall { name, args } => eval_function(name, args, ctx),
    }
}

fn eval_binary(op: BinaryOp, left: CellValue, right: CellValue) -> CellValue {
    match op {
        BinaryOp::Concat => match (left.to_text(), right.to_text()) {
            (Ok(a), Ok(b)) => CellValue::Text(format!("{a}{b}")),
            (Err(e), _) | (_, Err(e)) => CellValue::Error(e),
        },
        BinaryOp::Add | BinaryOp::Sub | BinaryOp::Mul | BinaryOp::Div | BinaryOp::Pow => {
            let a = match left.to_number() {
                Ok(n) => n,
                Err(e) => return CellValue::Error(e),
            };
            let b = match right.to_number() {
                Ok(n) => n,
                Err(e) => return CellValue::Error(e),
            };
            let res = match op {
                BinaryOp::Add => a + b,
                BinaryOp::Sub => a - b,
                BinaryOp::Mul => a * b,
                BinaryOp::Div => {
                    if b == 0.0 {
                        return CellValue::Error(FormulaError::div_zero(
                            "Attempted to divide by zero.",
                        ));
                    }
                    a / b
                }
                BinaryOp::Pow => a.powf(b),
                _ => unreachable!(),
            };
            if res.is_finite() {
                CellValue::Number(res)
            } else {
                CellValue::Error(FormulaError::num(
                    "Arithmetic result is not a finite number.",
                ))
            }
        }
        BinaryOp::Eq | BinaryOp::Neq | BinaryOp::Lt | BinaryOp::Lte | BinaryOp::Gt | BinaryOp::Gte => {
            let ord = compare_cell_values(&left, &right);
            let res = match op {
                BinaryOp::Eq => ord == std::cmp::Ordering::Equal,
                BinaryOp::Neq => ord != std::cmp::Ordering::Equal,
                BinaryOp::Lt => ord == std::cmp::Ordering::Less,
                BinaryOp::Lte => ord != std::cmp::Ordering::Greater,
                BinaryOp::Gt => ord == std::cmp::Ordering::Greater,
                BinaryOp::Gte => ord != std::cmp::Ordering::Less,
                _ => unreachable!(),
            };
            CellValue::Bool(res)
        }
    }
}

/// Standard spreadsheet comparison ordering:
/// Numbers < Text < Booleans; Empty coerces to 0 / "" / false when compared against a typed value.
pub fn compare_cell_values(a: &CellValue, b: &CellValue) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    match (a, b) {
        (CellValue::Empty, CellValue::Empty) => Ordering::Equal,
        (CellValue::Empty, CellValue::Number(y)) => compare_f64(0.0, *y),
        (CellValue::Number(x), CellValue::Empty) => compare_f64(*x, 0.0),
        (CellValue::Empty, CellValue::Text(y)) => "".cmp(y.as_str()),
        (CellValue::Text(x), CellValue::Empty) => x.as_str().cmp(""),
        (CellValue::Empty, CellValue::Bool(y)) => false.cmp(y),
        (CellValue::Bool(x), CellValue::Empty) => x.cmp(&false),

        (CellValue::Number(x), CellValue::Number(y)) => compare_f64(*x, *y),
        (CellValue::Text(x), CellValue::Text(y)) => {
            x.to_ascii_lowercase().cmp(&y.to_ascii_lowercase())
        }
        (CellValue::Bool(x), CellValue::Bool(y)) => x.cmp(y),

        // Cross-type ordering (Excel convention: Number < Text < Bool)
        (CellValue::Number(_), CellValue::Text(_)) => Ordering::Less,
        (CellValue::Number(_), CellValue::Bool(_)) => Ordering::Less,
        (CellValue::Text(_), CellValue::Number(_)) => Ordering::Greater,
        (CellValue::Text(_), CellValue::Bool(_)) => Ordering::Less,
        (CellValue::Bool(_), CellValue::Number(_)) => Ordering::Greater,
        (CellValue::Bool(_), CellValue::Text(_)) => Ordering::Greater,

        // Errors compare equal to identical errors, otherwise greater
        (CellValue::Error(e1), CellValue::Error(e2)) => e1.code().cmp(e2.code()),
        (CellValue::Error(_), _) => Ordering::Greater,
        (_, CellValue::Error(_)) => Ordering::Less,
    }
}

fn compare_f64(a: f64, b: f64) -> std::cmp::Ordering {
    if (a - b).abs() < 1e-12 {
        std::cmp::Ordering::Equal
    } else if a < b {
        std::cmp::Ordering::Less
    } else {
        std::cmp::Ordering::Greater
    }
}

fn eval_function(name: &str, args: &[Expr], ctx: &mut EvalCtx<'_>) -> CellValue {
    match eval_function_inner(name, args, ctx) {
        Ok(v) => v,
        Err(e) => CellValue::Error(e),
    }
}

fn eval_function_inner(
    name: &str,
    args: &[Expr],
    ctx: &mut EvalCtx<'_>,
) -> Result<CellValue, FormulaError> {
    match name {
        // Lazy logical / error-catching functions
        "IF" => fn_if(args, ctx),
        "IFS" => fn_ifs(args, ctx),
        "IFERROR" => fn_iferror(args, ctx),
        "IFNA" => fn_ifna(args, ctx),
        "SWITCH" => fn_switch(args, ctx),
        "CHOOSE" => fn_choose(args, ctx),

        // Type-checking functions (do not propagate errors on ISERROR/ISBLANK/etc.)
        "ISBLANK" => fn_isblank(args, ctx),
        "ISNUMBER" => fn_isnumber(args, ctx),
        "ISTEXT" => fn_istext(args, ctx),
        "ISERROR" => fn_iserror(args, ctx),
        "ISLOGICAL" => fn_islogical(args, ctx),

        // Logical
        "AND" => fn_and(args, ctx),
        "OR" => fn_or(args, ctx),
        "NOT" => fn_not(args, ctx),
        "XOR" => fn_xor(args, ctx),
        "TRUE" => {
            expect_argc(name, args, 0, Some(0))?;
            Ok(CellValue::Bool(true))
        }
        "FALSE" => {
            expect_argc(name, args, 0, Some(0))?;
            Ok(CellValue::Bool(false))
        }

        // Math & Stats
        "SUM" => fn_sum(args, ctx),
        "AVERAGE" | "AVG" => fn_average(args, ctx),
        "MIN" => fn_min(args, ctx),
        "MAX" => fn_max(args, ctx),
        "COUNT" => fn_count(args, ctx),
        "COUNTA" => fn_counta(args, ctx),
        "COUNTBLANK" => fn_countblank(args, ctx),
        "MEDIAN" => fn_median(args, ctx),
        "PRODUCT" => fn_product(args, ctx),
        "ROUND" => fn_round(args, ctx, RoundMode::HalfAway),
        "ROUNDUP" => fn_round(args, ctx, RoundMode::Up),
        "ROUNDDOWN" => fn_round(args, ctx, RoundMode::Down),
        "ABS" => fn_unary_math(name, args, ctx, |x| Ok(x.abs())),
        "SQRT" => fn_unary_math(name, args, ctx, |x| {
            if x < 0.0 {
                Err(FormulaError::num("SQRT requires a non-negative number."))
            } else {
                Ok(x.sqrt())
            }
        }),
        "POWER" => fn_power(args, ctx),
        "MOD" => fn_mod(args, ctx),
        "FLOOR" => fn_floor(args, ctx),
        "CEILING" => fn_ceiling(args, ctx),
        "INT" => fn_unary_math(name, args, ctx, |x| Ok(x.floor())),
        "RAND" => {
            expect_argc(name, args, 0, Some(0))?;
            Ok(CellValue::Number(ctx.next_rand()))
        }
        "RANDBETWEEN" => fn_randbetween(args, ctx),
        "PI" => {
            expect_argc(name, args, 0, Some(0))?;
            Ok(CellValue::Number(std::f64::consts::PI))
        }
        "SUMIF" => fn_sumif(args, ctx),
        "COUNTIF" => fn_countif(args, ctx),
        "AVERAGEIF" => fn_averageif(args, ctx),
        "SUMIFS" => fn_sumifs(args, ctx),
        "COUNTIFS" => fn_countifs(args, ctx),
        "SUMPRODUCT" => fn_sumproduct(args, ctx),
        "STDEV" | "STDEV.S" => fn_stdev(args, ctx),
        "VAR" | "VAR.S" => fn_var(args, ctx),
        "LOG" => fn_log(args, ctx),
        "LOG10" => fn_unary_math(name, args, ctx, |x| {
            if x <= 0.0 {
                Err(FormulaError::num("LOG10 requires a positive number."))
            } else {
                Ok(x.log10())
            }
        }),
        "LN" => fn_unary_math(name, args, ctx, |x| {
            if x <= 0.0 {
                Err(FormulaError::num("LN requires a positive number."))
            } else {
                Ok(x.ln())
            }
        }),
        "EXP" => fn_unary_math(name, args, ctx, |x| {
            let v = x.exp();
            if v.is_finite() {
                Ok(v)
            } else {
                Err(FormulaError::num("EXP overflowed finite range."))
            }
        }),
        "SIGN" => fn_unary_math(name, args, ctx, |x| {
            Ok(if x > 0.0 {
                1.0
            } else if x < 0.0 {
                -1.0
            } else {
                0.0
            })
        }),

        // Lookup
        "VLOOKUP" => fn_vlookup(args, ctx),
        "HLOOKUP" => fn_hlookup(args, ctx),
        "XLOOKUP" => fn_xlookup(args, ctx),
        "INDEX" => fn_index(args, ctx),
        "MATCH" => fn_match(args, ctx),

        // Text
        "CONCAT" => fn_concat(args, ctx, true),
        "CONCATENATE" => fn_concat(args, ctx, false),
        "TEXTJOIN" => fn_textjoin(args, ctx),
        "LEN" => fn_len(args, ctx),
        "LEFT" => fn_left(args, ctx),
        "RIGHT" => fn_right(args, ctx),
        "MID" => fn_mid(args, ctx),
        "UPPER" => fn_text_map(name, args, ctx, |s| s.to_uppercase()),
        "LOWER" => fn_text_map(name, args, ctx, |s| s.to_lowercase()),
        "PROPER" => fn_text_map(name, args, ctx, to_proper_case),
        "TRIM" => fn_text_map(name, args, ctx, excel_trim),
        "SUBSTITUTE" => fn_substitute(args, ctx),
        "FIND" => fn_find(args, ctx),
        "SEARCH" => fn_search(args, ctx),
        "TEXT" => fn_text(args, ctx),
        "VALUE" => fn_value(args, ctx),

        // Date & Financial
        "TODAY" => fn_today(args, ctx),
        "NOW" => fn_now(args, ctx),
        "DATE" => fn_date(args, ctx),
        "YEAR" => fn_date_part(name, args, ctx, |d| d.year() as f64),
        "MONTH" => fn_date_part(name, args, ctx, |d| d.month() as f64),
        "DAY" => fn_date_part(name, args, ctx, |d| d.day() as f64),
        "PMT" => fn_pmt(args, ctx),
        "FV" => fn_fv(args, ctx),
        "PV" => fn_pv(args, ctx),
        "NPV" => fn_npv(args, ctx),
        "RATE_SIMPLE" => fn_rate_simple(args, ctx),

        // Boredroom Easter Eggs
        "MEANING" => {
            expect_argc(name, args, 0, Some(0))?;
            Ok(CellValue::Number(42.0))
        }
        "SYNERGY" => {
            expect_argc(name, args, 0, Some(0))?;
            let idx = *ctx.synergy_counter % SYNERGY_PHRASES.len();
            *ctx.synergy_counter = ctx.synergy_counter.wrapping_add(1);
            Ok(CellValue::Text(SYNERGY_PHRASES[idx].to_string()))
        }
        "COFFEENEEDED" => fn_coffee_needed(args, ctx),
        "CONFETTI" => {
            expect_argc(name, args, 0, Some(0))?;
            ctx.side_effects.push(FormulaSideEffect::TriggerConfetti {
                sheet: ctx.current_sheet.to_string(),
                cell: ctx.current_cell,
            });
            Ok(CellValue::Text("★ Celebrated!".to_string()))
        }

        _ => Err(FormulaError::unknown_name(name)),
    }
}

fn expect_argc(
    name: &str,
    args: &[Expr],
    min: usize,
    max: Option<usize>,
) -> Result<(), FormulaError> {
    if args.len() < min {
        return Err(FormulaError::value_err(format!(
            "{name} requires at least {min} argument(s), got {}.",
            args.len()
        )));
    }
    if let Some(m) = max {
        if args.len() > m {
            return Err(FormulaError::value_err(format!(
                "{name} accepts at most {m} argument(s), got {}.",
                args.len()
            )));
        }
    }
    Ok(())
}

/// Collect numeric values across scalars & ranges.
/// In ranges, text/empty/bool cells are skipped (spreadsheet standard), while direct scalar args are coerced.
/// Errors are propagated immediately.
fn collect_numbers(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<Vec<f64>, FormulaError> {
    let mut nums = Vec::new();
    for arg in args {
        match arg {
            Expr::Range(range) => {
                for row in ctx.get_range_grid(range)? {
                    for v in row {
                        match v {
                            CellValue::Number(n) => nums.push(n),
                            CellValue::Error(e) => return Err(e),
                            CellValue::Empty | CellValue::Text(_) | CellValue::Bool(_) => {}
                        }
                    }
                }
            }
            Expr::Cell(cell_ref) => match ctx.get_cell(cell_ref) {
                CellValue::Number(n) => nums.push(n),
                CellValue::Error(e) => return Err(e),
                CellValue::Empty | CellValue::Text(_) | CellValue::Bool(_) => {}
            },
            Expr::Missing => {}
            other => {
                let v = eval_expr(other, ctx);
                nums.push(v.to_number()?);
            }
        }
    }
    Ok(nums)
}

/// Flatten an expression (range or scalar) into a 1D vector of cell values (row-major).
fn eval_to_flat_list(expr: &Expr, ctx: &mut EvalCtx<'_>) -> Result<Vec<CellValue>, FormulaError> {
    match expr {
        Expr::Range(range) => {
            let grid = ctx.get_range_grid(range)?;
            Ok(grid.into_iter().flatten().collect())
        }
        other => Ok(vec![eval_expr(other, ctx)]),
    }
}

fn eval_to_grid(expr: &Expr, ctx: &mut EvalCtx<'_>) -> Result<Vec<Vec<CellValue>>, FormulaError> {
    match expr {
        Expr::Range(range) => ctx.get_range_grid(range),
        other => Ok(vec![vec![eval_expr(other, ctx)]]),
    }
}

// ---------- Math & Stats ----------

fn fn_sum(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("SUM", args, 1, None)?;
    let nums = collect_numbers(args, ctx)?;
    Ok(CellValue::Number(nums.into_iter().sum()))
}

fn fn_average(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("AVERAGE", args, 1, None)?;
    let nums = collect_numbers(args, ctx)?;
    if nums.is_empty() {
        return Err(FormulaError::div_zero(
            "AVERAGE found no numeric values to average.",
        ));
    }
    let sum: f64 = nums.iter().sum();
    Ok(CellValue::Number(sum / nums.len() as f64))
}

fn fn_min(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("MIN", args, 1, None)?;
    let nums = collect_numbers(args, ctx)?;
    let res = nums.into_iter().reduce(f64::min).unwrap_or(0.0);
    Ok(CellValue::Number(res))
}

fn fn_max(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("MAX", args, 1, None)?;
    let nums = collect_numbers(args, ctx)?;
    let res = nums.into_iter().reduce(f64::max).unwrap_or(0.0);
    Ok(CellValue::Number(res))
}

fn fn_count(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("COUNT", args, 1, None)?;
    let mut count = 0usize;
    for arg in args {
        match arg {
            Expr::Range(range) => {
                for row in ctx.get_range_grid(range)? {
                    for v in row {
                        if matches!(v, CellValue::Number(_)) {
                            count += 1;
                        }
                    }
                }
            }
            Expr::Cell(r) => {
                if matches!(ctx.get_cell(r), CellValue::Number(_)) {
                    count += 1;
                }
            }
            Expr::Missing => {}
            other => {
                if eval_expr(other, ctx).to_number().is_ok() {
                    count += 1;
                }
            }
        }
    }
    Ok(CellValue::Number(count as f64))
}

fn fn_counta(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("COUNTA", args, 1, None)?;
    let mut count = 0usize;
    for arg in args {
        for v in eval_to_flat_list(arg, ctx)? {
            if !v.is_empty() {
                count += 1;
            }
        }
    }
    Ok(CellValue::Number(count as f64))
}

fn fn_countblank(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("COUNTBLANK", args, 1, Some(1))?;
    let mut count = 0usize;
    for v in eval_to_flat_list(&args[0], ctx)? {
        match v {
            CellValue::Empty => count += 1,
            CellValue::Text(ref s) if s.is_empty() => count += 1,
            _ => {}
        }
    }
    Ok(CellValue::Number(count as f64))
}

fn fn_median(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("MEDIAN", args, 1, None)?;
    let mut nums = collect_numbers(args, ctx)?;
    if nums.is_empty() {
        return Err(FormulaError::num("MEDIAN requires at least one numeric value."));
    }
    nums.sort_by(|a, b| a.total_cmp(b));
    let mid = nums.len() / 2;
    let med = if nums.len() % 2 == 1 {
        nums[mid]
    } else {
        (nums[mid - 1] + nums[mid]) / 2.0
    };
    Ok(CellValue::Number(med))
}

fn fn_product(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("PRODUCT", args, 1, None)?;
    let nums = collect_numbers(args, ctx)?;
    if nums.is_empty() {
        return Ok(CellValue::Number(0.0));
    }
    let prod = nums.into_iter().fold(1.0, |acc, x| acc * x);
    Ok(CellValue::Number(prod))
}

enum RoundMode {
    HalfAway,
    Up,
    Down,
}

fn fn_round(
    args: &[Expr],
    ctx: &mut EvalCtx<'_>,
    mode: RoundMode,
) -> Result<CellValue, FormulaError> {
    expect_argc("ROUND", args, 2, Some(2))?;
    let n = eval_expr(&args[0], ctx).to_number()?;
    let digits = eval_expr(&args[1], ctx).to_number()?.trunc() as i32;
    let factor = 10f64.powi(digits);
    let scaled = n * factor;
    let rounded = match mode {
        RoundMode::HalfAway => scaled.round(),
        RoundMode::Up => {
            if scaled >= 0.0 {
                (scaled - 1e-12).ceil()
            } else {
                (scaled + 1e-12).floor()
            }
        }
        RoundMode::Down => scaled.trunc(),
    };
    let result = rounded / factor;
    Ok(CellValue::Number(if result == 0.0 { 0.0 } else { result }))
}

fn fn_unary_math(
    name: &str,
    args: &[Expr],
    ctx: &mut EvalCtx<'_>,
    op: fn(f64) -> Result<f64, FormulaError>,
) -> Result<CellValue, FormulaError> {
    expect_argc(name, args, 1, Some(1))?;
    let n = eval_expr(&args[0], ctx).to_number()?;
    Ok(CellValue::Number(op(n)?))
}

fn fn_power(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("POWER", args, 2, Some(2))?;
    let base = eval_expr(&args[0], ctx).to_number()?;
    let exp = eval_expr(&args[1], ctx).to_number()?;
    let v = base.powf(exp);
    if v.is_finite() {
        Ok(CellValue::Number(v))
    } else {
        Err(FormulaError::num("POWER produced an invalid or infinite number."))
    }
}

fn fn_mod(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("MOD", args, 2, Some(2))?;
    let n = eval_expr(&args[0], ctx).to_number()?;
    let d = eval_expr(&args[1], ctx).to_number()?;
    if d == 0.0 {
        return Err(FormulaError::div_zero("MOD divisor cannot be zero."));
    }
    let res = n - d * (n / d).floor();
    Ok(CellValue::Number(res))
}

fn fn_floor(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("FLOOR", args, 1, Some(2))?;
    let n = eval_expr(&args[0], ctx).to_number()?;
    let sig = if args.len() == 2 {
        eval_expr(&args[1], ctx).to_number()?
    } else {
        1.0
    };
    if sig == 0.0 {
        return Ok(CellValue::Number(0.0));
    }
    if n > 0.0 && sig < 0.0 {
        return Err(FormulaError::num(
            "FLOOR cannot use negative significance with a positive number.",
        ));
    }
    Ok(CellValue::Number((n / sig).floor() * sig))
}

fn fn_ceiling(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("CEILING", args, 1, Some(2))?;
    let n = eval_expr(&args[0], ctx).to_number()?;
    let sig = if args.len() == 2 {
        eval_expr(&args[1], ctx).to_number()?
    } else {
        1.0
    };
    if sig == 0.0 {
        return Ok(CellValue::Number(0.0));
    }
    if n > 0.0 && sig < 0.0 {
        return Err(FormulaError::num(
            "CEILING cannot use negative significance with a positive number.",
        ));
    }
    Ok(CellValue::Number((n / sig).ceil() * sig))
}

fn fn_randbetween(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("RANDBETWEEN", args, 2, Some(2))?;
    let low = eval_expr(&args[0], ctx).to_number()?.ceil() as i64;
    let high = eval_expr(&args[1], ctx).to_number()?.floor() as i64;
    if low > high {
        return Err(FormulaError::num(
            "RANDBETWEEN bottom value must be less than or equal to top.",
        ));
    }
    let span = (high - low + 1) as f64;
    let val = low + (ctx.next_rand() * span).floor() as i64;
    Ok(CellValue::Number(val as f64))
}

fn fn_var(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("VAR", args, 1, None)?;
    let nums = collect_numbers(args, ctx)?;
    if nums.len() < 2 {
        return Err(FormulaError::div_zero("VAR requires at least two numbers."));
    }
    let mean = nums.iter().sum::<f64>() / nums.len() as f64;
    let sum_sq: f64 = nums.iter().map(|x| (x - mean).powi(2)).sum();
    Ok(CellValue::Number(sum_sq / (nums.len() - 1) as f64))
}

fn fn_stdev(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    match fn_var(args, ctx)? {
        CellValue::Number(v) => Ok(CellValue::Number(v.sqrt())),
        other => Ok(other),
    }
}

fn fn_log(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("LOG", args, 1, Some(2))?;
    let n = eval_expr(&args[0], ctx).to_number()?;
    let base = if args.len() == 2 {
        eval_expr(&args[1], ctx).to_number()?
    } else {
        10.0
    };
    if n <= 0.0 || base <= 0.0 || (base - 1.0).abs() < 1e-12 {
        return Err(FormulaError::num("LOG requires positive number and base != 1."));
    }
    Ok(CellValue::Number(n.log(base)))
}

// ---------- Criteria Matching (SUMIF / COUNTIF / AVERAGEIF / SUMIFS / COUNTIFS) ----------

#[derive(Debug)]
enum CriteriaOp {
    Eq,
    Neq,
    Lt,
    Lte,
    Gt,
    Gte,
}

fn matches_criteria(cell: &CellValue, criteria: &CellValue) -> bool {
    match criteria {
        CellValue::Empty => cell.is_empty(),
        CellValue::Number(target) => match cell {
            CellValue::Number(v) => (*v - *target).abs() < 1e-12,
            _ => false,
        },
        CellValue::Bool(target) => matches!(cell, CellValue::Bool(v) if v == target),
        CellValue::Error(target) => matches!(cell, CellValue::Error(v) if v.kind == target.kind),
        CellValue::Text(raw) => {
            let (op, rhs) = parse_criteria_operator(raw);
            if matches!(op, CriteriaOp::Eq) && rhs.is_empty() && !raw.starts_with('=') {
                return cell.is_empty() || matches!(cell, CellValue::Text(s) if s.is_empty());
            }
            if matches!(op, CriteriaOp::Eq) && (rhs.contains('*') || rhs.contains('?')) {
                let text = cell.to_display_string();
                return wildcard_match(rhs, &text);
            }
            if matches!(op, CriteriaOp::Neq) && (rhs.contains('*') || rhs.contains('?')) {
                let text = cell.to_display_string();
                return !wildcard_match(rhs, &text);
            }
            if let Ok(num) = rhs.trim().parse::<f64>() {
                let cell_num = match cell {
                    CellValue::Number(n) => Some(*n),
                    _ => None,
                };
                if let Some(n) = cell_num {
                    return match op {
                        CriteriaOp::Eq => (n - num).abs() < 1e-12,
                        CriteriaOp::Neq => (n - num).abs() >= 1e-12,
                        CriteriaOp::Lt => n < num,
                        CriteriaOp::Lte => n <= num + 1e-12,
                        CriteriaOp::Gt => n > num,
                        CriteriaOp::Gte => n >= num - 1e-12,
                    };
                }
                return matches!(op, CriteriaOp::Neq);
            }
            let rhs_val = if rhs.eq_ignore_ascii_case("TRUE") {
                CellValue::Bool(true)
            } else if rhs.eq_ignore_ascii_case("FALSE") {
                CellValue::Bool(false)
            } else {
                CellValue::Text(rhs.to_string())
            };
            let ord = compare_cell_values(cell, &rhs_val);
            match op {
                CriteriaOp::Eq => ord == std::cmp::Ordering::Equal,
                CriteriaOp::Neq => ord != std::cmp::Ordering::Equal,
                CriteriaOp::Lt => ord == std::cmp::Ordering::Less,
                CriteriaOp::Lte => ord != std::cmp::Ordering::Greater,
                CriteriaOp::Gt => ord == std::cmp::Ordering::Greater,
                CriteriaOp::Gte => ord != std::cmp::Ordering::Less,
            }
        }
    }
}

fn parse_criteria_operator(s: &str) -> (CriteriaOp, &str) {
    if let Some(r) = s.strip_prefix(">=") {
        (CriteriaOp::Gte, r)
    } else if let Some(r) = s.strip_prefix("<=") {
        (CriteriaOp::Lte, r)
    } else if let Some(r) = s.strip_prefix("<>") {
        (CriteriaOp::Neq, r)
    } else if let Some(r) = s.strip_prefix("!=") {
        (CriteriaOp::Neq, r)
    } else if let Some(r) = s.strip_prefix('>') {
        (CriteriaOp::Gt, r)
    } else if let Some(r) = s.strip_prefix('<') {
        (CriteriaOp::Lt, r)
    } else if let Some(r) = s.strip_prefix('=') {
        (CriteriaOp::Eq, r)
    } else {
        (CriteriaOp::Eq, s)
    }
}

/// Case-insensitive wildcard matcher supporting `*` (any chars), `?` (one char), and `~` escape.
pub fn wildcard_match(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.to_lowercase().chars().collect();
    let t: Vec<char> = text.to_lowercase().chars().collect();
    wildcard_match_chars(&p, &t)
}

fn wildcard_match_chars(p: &[char], t: &[char]) -> bool {
    let (mut pi, mut ti) = (0usize, 0usize);
    let mut star_pi: Option<usize> = None;
    let mut star_ti: usize = 0;

    while ti < t.len() {
        if pi < p.len() && p[pi] == '~' && pi + 1 < p.len() {
            if p[pi + 1] == t[ti] {
                pi += 2;
                ti += 1;
                continue;
            }
        } else if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
            pi += 1;
            ti += 1;
            continue;
        } else if pi < p.len() && p[pi] == '*' {
            star_pi = Some(pi);
            star_ti = ti;
            pi += 1;
            continue;
        }

        if let Some(sp) = star_pi {
            pi = sp + 1;
            star_ti += 1;
            ti = star_ti;
        } else {
            return false;
        }
    }

    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

fn fn_sumif(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("SUMIF", args, 2, Some(3))?;
    let range_vals = eval_to_flat_list(&args[0], ctx)?;
    let criteria = eval_expr(&args[1], ctx);
    let sum_vals = if args.len() == 3 {
        eval_to_flat_list(&args[2], ctx)?
    } else {
        range_vals.clone()
    };

    let mut total = 0.0;
    for (crit_cell, sum_cell) in range_vals.iter().zip(sum_vals.iter()) {
        if matches_criteria(crit_cell, &criteria) {
            if let CellValue::Number(n) = sum_cell {
                total += n;
            }
        }
    }
    Ok(CellValue::Number(total))
}

fn fn_countif(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("COUNTIF", args, 2, Some(2))?;
    let range_vals = eval_to_flat_list(&args[0], ctx)?;
    let criteria = eval_expr(&args[1], ctx);
    let count = range_vals
        .iter()
        .filter(|cell| matches_criteria(cell, &criteria))
        .count();
    Ok(CellValue::Number(count as f64))
}

fn fn_averageif(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("AVERAGEIF", args, 2, Some(3))?;
    let range_vals = eval_to_flat_list(&args[0], ctx)?;
    let criteria = eval_expr(&args[1], ctx);
    let avg_vals = if args.len() == 3 {
        eval_to_flat_list(&args[2], ctx)?
    } else {
        range_vals.clone()
    };

    let mut total = 0.0;
    let mut count = 0usize;
    for (crit_cell, avg_cell) in range_vals.iter().zip(avg_vals.iter()) {
        if matches_criteria(crit_cell, &criteria) {
            if let CellValue::Number(n) = avg_cell {
                total += n;
                count += 1;
            }
        }
    }
    if count == 0 {
        return Err(FormulaError::div_zero(
            "AVERAGEIF found no matching numeric cells.",
        ));
    }
    Ok(CellValue::Number(total / count as f64))
}

fn fn_sumifs(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("SUMIFS", args, 3, None)?;
    if (args.len() - 1) % 2 != 0 {
        return Err(FormulaError::value_err(
            "SUMIFS requires pairs of (criteria_range, criteria) after sum_range.",
        ));
    }
    let sum_vals = eval_to_flat_list(&args[0], ctx)?;
    let mut pairs = Vec::new();
    for pair in args[1..].chunks(2) {
        let range = eval_to_flat_list(&pair[0], ctx)?;
        if range.len() != sum_vals.len() {
            return Err(FormulaError::value_err(
                "All ranges in SUMIFS must have the same size.",
            ));
        }
        let crit = eval_expr(&pair[1], ctx);
        pairs.push((range, crit));
    }

    let mut total = 0.0;
    for (idx, val) in sum_vals.iter().enumerate() {
        if pairs
            .iter()
            .all(|(range, crit)| matches_criteria(&range[idx], crit))
        {
            if let CellValue::Number(n) = val {
                total += n;
            }
        }
    }
    Ok(CellValue::Number(total))
}

fn fn_countifs(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("COUNTIFS", args, 2, None)?;
    if args.len() % 2 != 0 {
        return Err(FormulaError::value_err(
            "COUNTIFS requires pairs of (criteria_range, criteria).",
        ));
    }
    let mut pairs = Vec::new();
    let mut expected_len: Option<usize> = None;
    for pair in args.chunks(2) {
        let range = eval_to_flat_list(&pair[0], ctx)?;
        if let Some(len) = expected_len {
            if range.len() != len {
                return Err(FormulaError::value_err(
                    "All ranges in COUNTIFS must have the same size.",
                ));
            }
        } else {
            expected_len = Some(range.len());
        }
        let crit = eval_expr(&pair[1], ctx);
        pairs.push((range, crit));
    }

    let len = expected_len.unwrap_or(0);
    let mut count = 0usize;
    for idx in 0..len {
        if pairs
            .iter()
            .all(|(range, crit)| matches_criteria(&range[idx], crit))
        {
            count += 1;
        }
    }
    Ok(CellValue::Number(count as f64))
}

fn fn_sumproduct(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("SUMPRODUCT", args, 1, None)?;
    let mut arrays = Vec::with_capacity(args.len());
    let mut expected_dims: Option<(usize, usize)> = None;

    for arg in args {
        let grid = eval_to_grid(arg, ctx)?;
        let dims = (grid.len(), grid.first().map_or(0, Vec::len));
        if let Some(prev) = expected_dims {
            if prev != dims {
                return Err(FormulaError::value_err(
                    "SUMPRODUCT requires all arrays to have identical dimensions.",
                ));
            }
        } else {
            expected_dims = Some(dims);
        }
        let flat: Vec<CellValue> = grid.into_iter().flatten().collect();
        arrays.push(flat);
    }

    let len = arrays.first().map_or(0, Vec::len);
    let mut sum = 0.0;
    for i in 0..len {
        let mut prod = 1.0;
        for arr in &arrays {
            match &arr[i] {
                CellValue::Number(n) => prod *= n,
                CellValue::Error(e) => return Err(e.clone()),
                // Spreadsheet SUMPRODUCT treats non-numeric cells in ranges as 0
                CellValue::Empty | CellValue::Text(_) | CellValue::Bool(_) => prod *= 0.0,
            }
        }
        sum += prod;
    }
    Ok(CellValue::Number(sum))
}

// ---------- Logic ----------

fn fn_if(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("IF", args, 2, Some(3))?;
    let cond = eval_expr(&args[0], ctx).to_bool()?;
    if cond {
        Ok(eval_expr(&args[1], ctx))
    } else if args.len() == 3 {
        Ok(eval_expr(&args[2], ctx))
    } else {
        Ok(CellValue::Bool(false))
    }
}

fn fn_ifs(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("IFS", args, 2, None)?;
    if args.len() % 2 != 0 {
        return Err(FormulaError::value_err(
            "IFS requires condition/value pairs.",
        ));
    }
    for pair in args.chunks(2) {
        if eval_expr(&pair[0], ctx).to_bool()? {
            return Ok(eval_expr(&pair[1], ctx));
        }
    }
    Err(FormulaError::na("No condition in IFS evaluated to TRUE."))
}

fn collect_bools(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<Vec<bool>, FormulaError> {
    let mut bools = Vec::new();
    for arg in args {
        match arg {
            Expr::Range(range) => {
                for row in ctx.get_range_grid(range)? {
                    for v in row {
                        match v {
                            CellValue::Bool(b) => bools.push(b),
                            CellValue::Number(n) => bools.push(n != 0.0),
                            CellValue::Error(e) => return Err(e),
                            CellValue::Empty | CellValue::Text(_) => {}
                        }
                    }
                }
            }
            Expr::Missing => {}
            other => {
                let v = eval_expr(other, ctx);
                bools.push(v.to_bool()?);
            }
        }
    }
    if bools.is_empty() {
        return Err(FormulaError::value_err(
            "Logical function found no logical values.",
        ));
    }
    Ok(bools)
}

fn fn_and(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("AND", args, 1, None)?;
    let bools = collect_bools(args, ctx)?;
    Ok(CellValue::Bool(bools.into_iter().all(|b| b)))
}

fn fn_or(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("OR", args, 1, None)?;
    let bools = collect_bools(args, ctx)?;
    Ok(CellValue::Bool(bools.into_iter().any(|b| b)))
}

fn fn_not(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("NOT", args, 1, Some(1))?;
    let b = eval_expr(&args[0], ctx).to_bool()?;
    Ok(CellValue::Bool(!b))
}

fn fn_xor(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("XOR", args, 1, None)?;
    let bools = collect_bools(args, ctx)?;
    let odd_trues = bools.into_iter().filter(|b| *b).count() % 2 == 1;
    Ok(CellValue::Bool(odd_trues))
}

fn fn_iferror(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("IFERROR", args, 2, Some(2))?;
    let val = eval_expr(&args[0], ctx);
    if val.is_error() {
        Ok(eval_expr(&args[1], ctx))
    } else {
        Ok(val)
    }
}

fn fn_ifna(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("IFNA", args, 2, Some(2))?;
    let val = eval_expr(&args[0], ctx);
    if matches!(val, CellValue::Error(ref e) if e.kind == FormulaErrorKind::NA) {
        Ok(eval_expr(&args[1], ctx))
    } else {
        Ok(val)
    }
}

fn fn_isblank(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("ISBLANK", args, 1, Some(1))?;
    Ok(CellValue::Bool(eval_expr(&args[0], ctx).is_empty()))
}

fn fn_isnumber(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("ISNUMBER", args, 1, Some(1))?;
    Ok(CellValue::Bool(eval_expr(&args[0], ctx).is_number()))
}

fn fn_istext(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("ISTEXT", args, 1, Some(1))?;
    Ok(CellValue::Bool(eval_expr(&args[0], ctx).is_text()))
}

fn fn_iserror(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("ISERROR", args, 1, Some(1))?;
    Ok(CellValue::Bool(eval_expr(&args[0], ctx).is_error()))
}

fn fn_islogical(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("ISLOGICAL", args, 1, Some(1))?;
    Ok(CellValue::Bool(eval_expr(&args[0], ctx).is_bool()))
}

fn fn_switch(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("SWITCH", args, 3, None)?;
    let target = eval_expr(&args[0], ctx);
    if let CellValue::Error(e) = target {
        return Err(e);
    }
    let rest = &args[1..];
    let has_default = rest.len() % 2 == 1;
    let pair_count = rest.len() / 2;
    for i in 0..pair_count {
        let candidate = eval_expr(&rest[i * 2], ctx);
        if compare_cell_values(&target, &candidate) == std::cmp::Ordering::Equal {
            return Ok(eval_expr(&rest[i * 2 + 1], ctx));
        }
    }
    if has_default {
        Ok(eval_expr(rest.last().unwrap(), ctx))
    } else {
        Err(FormulaError::na("SWITCH found no matching case."))
    }
}

// ---------- Lookup ----------

fn exact_or_wildcard_eq(needle: &CellValue, candidate: &CellValue) -> bool {
    if let (CellValue::Text(pat), CellValue::Text(txt)) = (needle, candidate) {
        if pat.contains('*') || pat.contains('?') {
            return wildcard_match(pat, txt);
        }
    }
    compare_cell_values(needle, candidate) == std::cmp::Ordering::Equal
}

fn fn_vlookup(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("VLOOKUP", args, 3, Some(4))?;
    let lookup = eval_expr(&args[0], ctx);
    if let CellValue::Error(e) = lookup {
        return Err(e);
    }
    let table = eval_to_grid(&args[1], ctx)?;
    let col_idx = eval_expr(&args[2], ctx).to_number()?.trunc() as isize;
    let approx = if args.len() == 4 {
        eval_expr(&args[3], ctx).to_bool()?
    } else {
        true
    };

    if col_idx < 1 {
        return Err(FormulaError::value_err("VLOOKUP col_index must be >= 1."));
    }
    let num_cols = table.first().map_or(0, Vec::len);
    if (col_idx as usize) > num_cols {
        return Err(FormulaError::invalid_ref(format!(
            "VLOOKUP col_index {col_idx} exceeds table width ({num_cols})."
        )));
    }

    let c = (col_idx as usize) - 1;
    if !approx {
        for row in &table {
            if exact_or_wildcard_eq(&lookup, &row[0]) {
                return Ok(row[c].clone());
            }
        }
        return Err(FormulaError::na(format!(
            "VLOOKUP could not find '{}'.",
            lookup.to_display_string()
        )));
    }

    // Approximate match: largest value <= lookup in ascending first column
    let mut best: Option<usize> = None;
    for (r, row) in table.iter().enumerate() {
        let ord = compare_cell_values(&row[0], &lookup);
        if ord != std::cmp::Ordering::Greater {
            best = Some(r);
        }
    }
    match best {
        Some(r) => Ok(table[r][c].clone()),
        None => Err(FormulaError::na("VLOOKUP found no approximate match.")),
    }
}

fn fn_hlookup(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("HLOOKUP", args, 3, Some(4))?;
    let lookup = eval_expr(&args[0], ctx);
    if let CellValue::Error(e) = lookup {
        return Err(e);
    }
    let table = eval_to_grid(&args[1], ctx)?;
    let row_idx = eval_expr(&args[2], ctx).to_number()?.trunc() as isize;
    let approx = if args.len() == 4 {
        eval_expr(&args[3], ctx).to_bool()?
    } else {
        true
    };

    if row_idx < 1 {
        return Err(FormulaError::value_err("HLOOKUP row_index must be >= 1."));
    }
    if (row_idx as usize) > table.len() {
        return Err(FormulaError::invalid_ref(format!(
            "HLOOKUP row_index {row_idx} exceeds table height ({}).",
            table.len()
        )));
    }

    let r = (row_idx as usize) - 1;
    let top_row = &table[0];
    if !approx {
        for (c, cell) in top_row.iter().enumerate() {
            if exact_or_wildcard_eq(&lookup, cell) {
                return Ok(table[r][c].clone());
            }
        }
        return Err(FormulaError::na(format!(
            "HLOOKUP could not find '{}'.",
            lookup.to_display_string()
        )));
    }

    let mut best: Option<usize> = None;
    for (c, cell) in top_row.iter().enumerate() {
        if compare_cell_values(cell, &lookup) != std::cmp::Ordering::Greater {
            best = Some(c);
        }
    }
    match best {
        Some(c) => Ok(table[r][c].clone()),
        None => Err(FormulaError::na("HLOOKUP found no approximate match.")),
    }
}

fn fn_xlookup(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("XLOOKUP", args, 3, Some(6))?;
    let lookup = eval_expr(&args[0], ctx);
    if let CellValue::Error(e) = lookup {
        return Err(e);
    }
    let lookup_arr = eval_to_flat_list(&args[1], ctx)?;
    let return_arr = eval_to_flat_list(&args[2], ctx)?;
    if lookup_arr.len() != return_arr.len() {
        return Err(FormulaError::value_err(
            "XLOOKUP lookup_array and return_array must have the same length.",
        ));
    }

    let match_mode = if args.len() >= 5 && !matches!(args[4], Expr::Missing) {
        eval_expr(&args[4], ctx).to_number()?.trunc() as i32
    } else {
        0
    };
    let search_mode = if args.len() >= 6 && !matches!(args[5], Expr::Missing) {
        eval_expr(&args[5], ctx).to_number()?.trunc() as i32
    } else {
        1
    };

    let indices: Vec<usize> = if search_mode == -1 {
        (0..lookup_arr.len()).rev().collect()
    } else {
        (0..lookup_arr.len()).collect()
    };

    let found_idx: Option<usize> = match match_mode {
        0 => indices
            .into_iter()
            .find(|&i| compare_cell_values(&lookup, &lookup_arr[i]) == std::cmp::Ordering::Equal),
        2 => indices
            .into_iter()
            .find(|&i| exact_or_wildcard_eq(&lookup, &lookup_arr[i])),
        -1 => {
            // Exact match, or next smaller item
            let mut best: Option<usize> = None;
            for i in indices {
                let ord = compare_cell_values(&lookup_arr[i], &lookup);
                if ord == std::cmp::Ordering::Equal {
                    best = Some(i);
                    break;
                }
                if ord == std::cmp::Ordering::Less {
                    match best {
                        None => best = Some(i),
                        Some(b) => {
                            if compare_cell_values(&lookup_arr[i], &lookup_arr[b])
                                == std::cmp::Ordering::Greater
                            {
                                best = Some(i);
                            }
                        }
                    }
                }
            }
            best
        }
        1 => {
            // Exact match, or next larger item
            let mut best: Option<usize> = None;
            for i in indices {
                let ord = compare_cell_values(&lookup_arr[i], &lookup);
                if ord == std::cmp::Ordering::Equal {
                    best = Some(i);
                    break;
                }
                if ord == std::cmp::Ordering::Greater {
                    match best {
                        None => best = Some(i),
                        Some(b) => {
                            if compare_cell_values(&lookup_arr[i], &lookup_arr[b])
                                == std::cmp::Ordering::Less
                            {
                                best = Some(i);
                            }
                        }
                    }
                }
            }
            best
        }
        _ => {
            return Err(FormulaError::value_err(
                "XLOOKUP match_mode must be 0, -1, 1, or 2.",
            ))
        }
    };

    match found_idx {
        Some(idx) => Ok(return_arr[idx].clone()),
        None => {
            if args.len() >= 4 && !matches!(args[3], Expr::Missing) {
                Ok(eval_expr(&args[3], ctx))
            } else {
                Err(FormulaError::na(format!(
                    "XLOOKUP could not find '{}'.",
                    lookup.to_display_string()
                )))
            }
        }
    }
}

fn fn_index(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("INDEX", args, 2, Some(3))?;
    let grid = eval_to_grid(&args[0], ctx)?;
    let rows = grid.len();
    let cols = grid.first().map_or(0, Vec::len);

    let row_num = if matches!(args[1], Expr::Missing) {
        1
    } else {
        eval_expr(&args[1], ctx).to_number()?.trunc() as isize
    };
    let col_num = if args.len() == 3 && !matches!(args[2], Expr::Missing) {
        eval_expr(&args[2], ctx).to_number()?.trunc() as isize
    } else if rows == 1 && args.len() == 2 {
        // 1D horizontal range: INDEX(A1:E1, 3) selects col 3
        let idx = row_num;
        if idx < 1 || (idx as usize) > cols {
            return Err(FormulaError::invalid_ref("INDEX position out of range."));
        }
        return Ok(grid[0][(idx as usize) - 1].clone());
    } else {
        1
    };

    if row_num < 1 || col_num < 1 || (row_num as usize) > rows || (col_num as usize) > cols {
        return Err(FormulaError::invalid_ref(format!(
            "INDEX({row_num}, {col_num}) is outside range dimensions ({rows}x{cols})."
        )));
    }
    Ok(grid[(row_num as usize) - 1][(col_num as usize) - 1].clone())
}

fn fn_match(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("MATCH", args, 2, Some(3))?;
    let lookup = eval_expr(&args[0], ctx);
    if let CellValue::Error(e) = lookup {
        return Err(e);
    }
    let arr = eval_to_flat_list(&args[1], ctx)?;
    let match_type = if args.len() == 3 && !matches!(args[2], Expr::Missing) {
        eval_expr(&args[2], ctx).to_number()?.trunc() as i32
    } else {
        1
    };

    match match_type {
        0 => {
            for (i, item) in arr.iter().enumerate() {
                if exact_or_wildcard_eq(&lookup, item) {
                    return Ok(CellValue::Number((i + 1) as f64));
                }
            }
            Err(FormulaError::na("MATCH found no exact match."))
        }
        1 => {
            let mut best: Option<usize> = None;
            for (i, item) in arr.iter().enumerate() {
                if compare_cell_values(item, &lookup) != std::cmp::Ordering::Greater {
                    best = Some(i);
                }
            }
            best.map(|i| CellValue::Number((i + 1) as f64))
                .ok_or_else(|| FormulaError::na("MATCH found no value <= lookup_value."))
        }
        -1 => {
            let mut best: Option<usize> = None;
            for (i, item) in arr.iter().enumerate() {
                if compare_cell_values(item, &lookup) != std::cmp::Ordering::Less {
                    best = Some(i);
                }
            }
            best.map(|i| CellValue::Number((i + 1) as f64))
                .ok_or_else(|| FormulaError::na("MATCH found no value >= lookup_value."))
        }
        _ => Err(FormulaError::value_err(
            "MATCH match_type must be -1, 0, or 1.",
        )),
    }
}

fn fn_choose(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("CHOOSE", args, 2, None)?;
    let idx = eval_expr(&args[0], ctx).to_number()?.trunc() as isize;
    if idx < 1 || (idx as usize) >= args.len() {
        return Err(FormulaError::value_err(format!(
            "CHOOSE index {idx} is out of bounds (1..={}).",
            args.len() - 1
        )));
    }
    Ok(eval_expr(&args[idx as usize], ctx))
}

// ---------- Text ----------

fn fn_concat(
    args: &[Expr],
    ctx: &mut EvalCtx<'_>,
    expand_ranges: bool,
) -> Result<CellValue, FormulaError> {
    expect_argc("CONCAT", args, 1, None)?;
    let mut out = String::new();
    for arg in args {
        if expand_ranges {
            for v in eval_to_flat_list(arg, ctx)? {
                out.push_str(&v.to_text()?);
            }
        } else {
            let v = eval_expr(arg, ctx);
            out.push_str(&v.to_text()?);
        }
    }
    Ok(CellValue::Text(out))
}

fn fn_textjoin(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("TEXTJOIN", args, 3, None)?;
    let delimiter = eval_expr(&args[0], ctx).to_text()?;
    let ignore_empty = eval_expr(&args[1], ctx).to_bool()?;
    let mut parts = Vec::new();
    for arg in &args[2..] {
        for v in eval_to_flat_list(arg, ctx)? {
            let s = v.to_text()?;
            if !(ignore_empty && (v.is_empty() || s.is_empty())) {
                parts.push(s);
            }
        }
    }
    Ok(CellValue::Text(parts.join(&delimiter)))
}

fn fn_len(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("LEN", args, 1, Some(1))?;
    let s = eval_expr(&args[0], ctx).to_text()?;
    Ok(CellValue::Number(s.chars().count() as f64))
}

fn fn_left(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("LEFT", args, 1, Some(2))?;
    let s = eval_expr(&args[0], ctx).to_text()?;
    let n = if args.len() == 2 {
        let v = eval_expr(&args[1], ctx).to_number()?.trunc() as isize;
        if v < 0 {
            return Err(FormulaError::value_err("LEFT num_chars cannot be negative."));
        }
        v as usize
    } else {
        1
    };
    Ok(CellValue::Text(s.chars().take(n).collect()))
}

fn fn_right(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("RIGHT", args, 1, Some(2))?;
    let s = eval_expr(&args[0], ctx).to_text()?;
    let n = if args.len() == 2 {
        let v = eval_expr(&args[1], ctx).to_number()?.trunc() as isize;
        if v < 0 {
            return Err(FormulaError::value_err(
                "RIGHT num_chars cannot be negative.",
            ));
        }
        v as usize
    } else {
        1
    };
    let chars: Vec<char> = s.chars().collect();
    let start = chars.len().saturating_sub(n);
    Ok(CellValue::Text(chars[start..].iter().collect()))
}

fn fn_mid(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("MID", args, 3, Some(3))?;
    let s = eval_expr(&args[0], ctx).to_text()?;
    let start = eval_expr(&args[1], ctx).to_number()?.trunc() as isize;
    let count = eval_expr(&args[2], ctx).to_number()?.trunc() as isize;
    if start < 1 || count < 0 {
        return Err(FormulaError::value_err(
            "MID requires start_num >= 1 and num_chars >= 0.",
        ));
    }
    let res: String = s
        .chars()
        .skip((start - 1) as usize)
        .take(count as usize)
        .collect();
    Ok(CellValue::Text(res))
}

fn fn_text_map(
    name: &str,
    args: &[Expr],
    ctx: &mut EvalCtx<'_>,
    f: fn(&str) -> String,
) -> Result<CellValue, FormulaError> {
    expect_argc(name, args, 1, Some(1))?;
    let s = eval_expr(&args[0], ctx).to_text()?;
    Ok(CellValue::Text(f(&s)))
}

fn to_proper_case(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut new_word = true;
    for ch in s.chars() {
        if ch.is_alphabetic() {
            if new_word {
                for u in ch.to_uppercase() {
                    out.push(u);
                }
                new_word = false;
            } else {
                for l in ch.to_lowercase() {
                    out.push(l);
                }
            }
        } else {
            out.push(ch);
            new_word = true;
        }
    }
    out
}

fn excel_trim(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn fn_substitute(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("SUBSTITUTE", args, 3, Some(4))?;
    let text = eval_expr(&args[0], ctx).to_text()?;
    let old = eval_expr(&args[1], ctx).to_text()?;
    let new = eval_expr(&args[2], ctx).to_text()?;
    if old.is_empty() {
        return Ok(CellValue::Text(text));
    }
    if args.len() == 4 {
        let inst = eval_expr(&args[3], ctx).to_number()?.trunc() as isize;
        if inst < 1 {
            return Err(FormulaError::value_err(
                "SUBSTITUTE instance_num must be >= 1.",
            ));
        }
        let target = inst as usize;
        let mut count = 0usize;
        let mut out = String::new();
        let mut rest = text.as_str();
        while let Some(pos) = rest.find(&old) {
            count += 1;
            out.push_str(&rest[..pos]);
            if count == target {
                out.push_str(&new);
                out.push_str(&rest[pos + old.len()..]);
                return Ok(CellValue::Text(out));
            } else {
                out.push_str(&old);
                rest = &rest[pos + old.len()..];
            }
        }
        out.push_str(rest);
        Ok(CellValue::Text(out))
    } else {
        Ok(CellValue::Text(text.replace(&old, &new)))
    }
}

fn fn_find(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("FIND", args, 2, Some(3))?;
    let needle = eval_expr(&args[0], ctx).to_text()?;
    let haystack = eval_expr(&args[1], ctx).to_text()?;
    let start_1 = if args.len() == 3 {
        eval_expr(&args[2], ctx).to_number()?.trunc() as isize
    } else {
        1
    };
    let chars: Vec<char> = haystack.chars().collect();
    if start_1 < 1 || (start_1 as usize) > chars.len() + 1 {
        return Err(FormulaError::value_err("FIND start_num is out of bounds."));
    }
    let start_idx = (start_1 - 1) as usize;
    let needle_chars: Vec<char> = needle.chars().collect();
    if needle_chars.is_empty() {
        return Ok(CellValue::Number(start_1 as f64));
    }
    for i in start_idx..=chars.len().saturating_sub(needle_chars.len()) {
        if chars[i..i + needle_chars.len()] == needle_chars[..] {
            return Ok(CellValue::Number((i + 1) as f64));
        }
    }
    Err(FormulaError::value_err(format!(
        "FIND could not locate '{needle}'."
    )))
}

fn fn_search(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("SEARCH", args, 2, Some(3))?;
    let needle = eval_expr(&args[0], ctx).to_text()?;
    let haystack = eval_expr(&args[1], ctx).to_text()?;
    let start_1 = if args.len() == 3 {
        eval_expr(&args[2], ctx).to_number()?.trunc() as isize
    } else {
        1
    };
    let h_chars: Vec<char> = haystack.to_lowercase().chars().collect();
    if start_1 < 1 || (start_1 as usize) > h_chars.len() + 1 {
        return Err(FormulaError::value_err("SEARCH start_num is out of bounds."));
    }
    let start_idx = (start_1 - 1) as usize;
    let p_chars: Vec<char> = needle.to_lowercase().chars().collect();
    if p_chars.is_empty() {
        return Ok(CellValue::Number(start_1 as f64));
    }

    // Match pattern against any substring starting at i >= start_idx
    let has_wildcards = p_chars.iter().any(|&c| c == '*' || c == '?' || c == '~');
    if !has_wildcards {
        for i in start_idx..=h_chars.len().saturating_sub(p_chars.len()) {
            if h_chars[i..i + p_chars.len()] == p_chars[..] {
                return Ok(CellValue::Number((i + 1) as f64));
            }
        }
    } else {
        // Prefix wildcard search: append '*' so pattern matches starting at i
        let mut pat = p_chars;
        pat.push('*');
        for i in start_idx..=h_chars.len() {
            if wildcard_match_chars(&pat, &h_chars[i..]) {
                return Ok(CellValue::Number((i + 1) as f64));
            }
        }
    }

    Err(FormulaError::value_err(format!(
        "SEARCH could not locate '{needle}'."
    )))
}

fn fn_value(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("VALUE", args, 1, Some(1))?;
    let val = eval_expr(&args[0], ctx);
    Ok(CellValue::Number(val.to_number()?))
}

fn fn_text(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("TEXT", args, 2, Some(2))?;
    let val = eval_expr(&args[0], ctx);
    let fmt = eval_expr(&args[1], ctx).to_text()?;
    if let CellValue::Error(e) = val {
        return Err(e);
    }
    let num = match val {
        CellValue::Number(n) => n,
        CellValue::Text(ref s) => match s.parse::<f64>() {
            Ok(n) => n,
            Err(_) => return Ok(CellValue::Text(s.clone())),
        },
        other => other.to_number()?,
    };
    Ok(CellValue::Text(format_with_pattern(num, &fmt)))
}

fn format_with_pattern(num: f64, fmt: &str) -> String {
    let upper = fmt.to_ascii_uppercase();
    let looks_like_date = !fmt.contains('#')
        && !fmt.contains('0')
        && !fmt.contains('%')
        && (upper.contains("YYYY")
            || upper.contains("YY")
            || upper.contains("MM")
            || upper.contains("DD")
            || upper.contains("HH"));

    if looks_like_date {
        if let Some(dt) = serial_to_datetime(num) {
            return format_date_pattern(dt, fmt);
        }
    }

    // Numeric formatting
    let is_percent = fmt.contains('%');
    let has_currency = fmt.contains('$');
    let has_commas = fmt.contains(',');
    let scaled = if is_percent { num * 100.0 } else { num };
    let negative = scaled < 0.0;
    let abs_val = scaled.abs();

    let clean_pattern = fmt.replace(['$', '%'], "");
    let (int_pat, frac_pat) = clean_pattern
        .split_once('.')
        .map(|(a, b)| (a, Some(b)))
        .unwrap_or((clean_pattern.as_str(), None));

    let decimals = frac_pat
        .map(|p| p.chars().filter(|&c| c == '0' || c == '#').count())
        .unwrap_or(0);
    let min_int_digits = int_pat.chars().filter(|&c| c == '0').count().max(1);

    let formatted = format!("{:.*}", decimals, abs_val);
    let (int_part, frac_part) = formatted
        .split_once('.')
        .map(|(a, b)| (a, Some(b)))
        .unwrap_or((formatted.as_str(), None));

    let padded_int = if int_part.len() < min_int_digits {
        format!("{}{}", "0".repeat(min_int_digits - int_part.len()), int_part)
    } else {
        int_part.to_string()
    };

    let grouped_int = if has_commas {
        insert_thousands_commas(&padded_int)
    } else {
        padded_int
    };

    let mut out = String::new();
    if negative {
        out.push('-');
    }
    if has_currency {
        out.push('$');
    }
    out.push_str(&grouped_int);
    if let Some(fp) = frac_part {
        if !fp.is_empty() {
            out.push('.');
            out.push_str(fp);
        }
    }
    if is_percent {
        out.push('%');
    }
    out
}

fn insert_thousands_commas(digits: &str) -> String {
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    let len = digits.len();
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (len - i) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

fn format_date_pattern(dt: NaiveDateTime, pattern: &str) -> String {
    const MONTHS_FULL: [&str; 12] = [
        "January", "February", "March", "April", "May", "June", "July", "August", "September",
        "October", "November", "December",
    ];
    const MONTHS_SHORT: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];

    let month_idx = (dt.month() as usize).saturating_sub(1).min(11);
    let mut out = String::new();
    let chars: Vec<char> = pattern.chars().collect();
    let mut i = 0;
    let mut saw_hour = false;

    while i < chars.len() {
        let up = chars[i].to_ascii_uppercase();
        if matches!(up, 'Y' | 'M' | 'D' | 'H' | 'S') {
            let start = i;
            while i < chars.len() && chars[i].to_ascii_uppercase() == up {
                i += 1;
            }
            let len = i - start;
            match up {
                'Y' => {
                    if len >= 4 {
                        out.push_str(&format!("{:04}", dt.year()));
                    } else {
                        out.push_str(&format!("{:02}", dt.year() % 100));
                    }
                }
                'M' => {
                    if saw_hour {
                        if len >= 2 {
                            out.push_str(&format!("{:02}", dt.minute()));
                        } else {
                            out.push_str(&format!("{}", dt.minute()));
                        }
                    } else if len >= 4 {
                        out.push_str(MONTHS_FULL[month_idx]);
                    } else if len == 3 {
                        out.push_str(MONTHS_SHORT[month_idx]);
                    } else if len == 2 {
                        out.push_str(&format!("{:02}", dt.month()));
                    } else {
                        out.push_str(&format!("{}", dt.month()));
                    }
                }
                'D' => {
                    if len >= 2 {
                        out.push_str(&format!("{:02}", dt.day()));
                    } else {
                        out.push_str(&format!("{}", dt.day()));
                    }
                }
                'H' => {
                    saw_hour = true;
                    if len >= 2 {
                        out.push_str(&format!("{:02}", dt.hour()));
                    } else {
                        out.push_str(&format!("{}", dt.hour()));
                    }
                }
                'S' => {
                    if len >= 2 {
                        out.push_str(&format!("{:02}", dt.second()));
                    } else {
                        out.push_str(&format!("{}", dt.second()));
                    }
                }
                _ => {}
            }
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }
    out
}

// ---------- Date & Financial ----------

fn excel_epoch() -> NaiveDate {
    NaiveDate::from_ymd_opt(1899, 12, 30).expect("valid epoch")
}

/// Convert a `NaiveDate` to a spreadsheet serial number (days since 1899-12-30).
pub fn date_to_serial(date: NaiveDate) -> f64 {
    date.signed_duration_since(excel_epoch()).num_days() as f64
}

/// Convert a spreadsheet serial number back to a `NaiveDate`.
pub fn serial_to_date(serial: f64) -> Option<NaiveDate> {
    if !serial.is_finite() {
        return None;
    }
    let days = serial.floor() as i64;
    excel_epoch().checked_add_signed(Duration::days(days))
}

fn serial_to_datetime(serial: f64) -> Option<NaiveDateTime> {
    let date = serial_to_date(serial)?;
    let frac = serial - serial.floor();
    let total_secs = (frac * 86_400.0).round() as u32;
    let clamped = total_secs.min(86_399);
    let h = clamped / 3600;
    let m = (clamped % 3600) / 60;
    let s = clamped % 60;
    date.and_hms_opt(h, m, s)
}

fn fn_today(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("TODAY", args, 0, Some(0))?;
    Ok(CellValue::Number(date_to_serial(ctx.current_datetime().date())))
}

fn fn_now(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("NOW", args, 0, Some(0))?;
    let dt = ctx.current_datetime();
    let days = date_to_serial(dt.date());
    let secs = dt.num_seconds_from_midnight() as f64;
    Ok(CellValue::Number(days + secs / 86_400.0))
}

fn fn_date(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("DATE", args, 3, Some(3))?;
    let mut year = eval_expr(&args[0], ctx).to_number()?.trunc() as i32;
    let month = eval_expr(&args[1], ctx).to_number()?.trunc() as i32;
    let day = eval_expr(&args[2], ctx).to_number()?.trunc() as i64;

    if (0..1900).contains(&year) {
        year += 1900;
    }

    // Handle month overflow/underflow relative to month 1 (Excel semantics)
    let total_months = (year as i64) * 12 + (month as i64 - 1);
    let adj_year = total_months.div_euclid(12) as i32;
    let adj_month = (total_months.rem_euclid(12) + 1) as u32;

    let first_of_month = NaiveDate::from_ymd_opt(adj_year, adj_month, 1)
        .ok_or_else(|| FormulaError::num("DATE arguments are out of valid calendar range."))?;
    let target = first_of_month
        .checked_add_signed(Duration::days(day - 1))
        .ok_or_else(|| FormulaError::num("DATE day offset overflowed calendar range."))?;

    Ok(CellValue::Number(date_to_serial(target)))
}

fn extract_date(val: &CellValue) -> Result<NaiveDate, FormulaError> {
    match val {
        CellValue::Number(n) => serial_to_date(*n)
            .ok_or_else(|| FormulaError::num("Serial date is out of valid range.")),
        CellValue::Text(s) => {
            if let Ok(d) = NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d") {
                return Ok(d);
            }
            if let Ok(d) = NaiveDate::parse_from_str(s.trim(), "%m/%d/%Y") {
                return Ok(d);
            }
            if let Ok(n) = s.trim().parse::<f64>() {
                return serial_to_date(n)
                    .ok_or_else(|| FormulaError::num("Serial date is out of valid range."));
            }
            Err(FormulaError::value_err(format!(
                "Cannot parse '{s}' as a date."
            )))
        }
        CellValue::Error(e) => Err(e.clone()),
        _ => Err(FormulaError::value_err(
            "Expected a date serial number or YYYY-MM-DD text.",
        )),
    }
}

fn fn_date_part(
    name: &str,
    args: &[Expr],
    ctx: &mut EvalCtx<'_>,
    f: fn(NaiveDate) -> f64,
) -> Result<CellValue, FormulaError> {
    expect_argc(name, args, 1, Some(1))?;
    let val = eval_expr(&args[0], ctx);
    let date = extract_date(&val)?;
    Ok(CellValue::Number(f(date)))
}

fn fn_pmt(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("PMT", args, 3, Some(5))?;
    let rate = eval_expr(&args[0], ctx).to_number()?;
    let nper = eval_expr(&args[1], ctx).to_number()?;
    let pv = eval_expr(&args[2], ctx).to_number()?;
    let fv = if args.len() >= 4 && !matches!(args[3], Expr::Missing) {
        eval_expr(&args[3], ctx).to_number()?
    } else {
        0.0
    };
    let ptype = if args.len() == 5 && !matches!(args[4], Expr::Missing) {
        eval_expr(&args[4], ctx).to_number()?.trunc() as i32
    } else {
        0
    };

    if nper == 0.0 {
        return Err(FormulaError::div_zero("PMT nper cannot be zero."));
    }
    let res = if rate.abs() < 1e-12 {
        -(pv + fv) / nper
    } else {
        let pvif = (1.0 + rate).powf(nper);
        let mut pmt = rate / (pvif - 1.0) * -(pv * pvif + fv);
        if ptype == 1 {
            pmt /= 1.0 + rate;
        }
        pmt
    };
    if res.is_finite() {
        Ok(CellValue::Number(res))
    } else {
        Err(FormulaError::num("PMT resulted in a non-finite number."))
    }
}

fn fn_fv(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("FV", args, 3, Some(5))?;
    let rate = eval_expr(&args[0], ctx).to_number()?;
    let nper = eval_expr(&args[1], ctx).to_number()?;
    let pmt = eval_expr(&args[2], ctx).to_number()?;
    let pv = if args.len() >= 4 && !matches!(args[3], Expr::Missing) {
        eval_expr(&args[3], ctx).to_number()?
    } else {
        0.0
    };
    let ptype = if args.len() == 5 && !matches!(args[4], Expr::Missing) {
        eval_expr(&args[4], ctx).to_number()?.trunc() as i32
    } else {
        0
    };

    let res = if rate.abs() < 1e-12 {
        -(pv + pmt * nper)
    } else {
        let factor = (1.0 + rate).powf(nper);
        let t = if ptype == 1 { 1.0 + rate } else { 1.0 };
        -(pv * factor + pmt * t * (factor - 1.0) / rate)
    };
    if res.is_finite() {
        Ok(CellValue::Number(res))
    } else {
        Err(FormulaError::num("FV resulted in a non-finite number."))
    }
}

fn fn_pv(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("PV", args, 3, Some(5))?;
    let rate = eval_expr(&args[0], ctx).to_number()?;
    let nper = eval_expr(&args[1], ctx).to_number()?;
    let pmt = eval_expr(&args[2], ctx).to_number()?;
    let fv = if args.len() >= 4 && !matches!(args[3], Expr::Missing) {
        eval_expr(&args[3], ctx).to_number()?
    } else {
        0.0
    };
    let ptype = if args.len() == 5 && !matches!(args[4], Expr::Missing) {
        eval_expr(&args[4], ctx).to_number()?.trunc() as i32
    } else {
        0
    };

    let res = if rate.abs() < 1e-12 {
        -(fv + pmt * nper)
    } else {
        let factor = (1.0 + rate).powf(nper);
        let t = if ptype == 1 { 1.0 + rate } else { 1.0 };
        -(fv + pmt * t * (factor - 1.0) / rate) / factor
    };
    if res.is_finite() {
        Ok(CellValue::Number(res))
    } else {
        Err(FormulaError::num("PV resulted in a non-finite number."))
    }
}

fn fn_npv(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("NPV", args, 2, None)?;
    let rate = eval_expr(&args[0], ctx).to_number()?;
    if (1.0 + rate).abs() < 1e-12 {
        return Err(FormulaError::div_zero("NPV rate cannot be -100%."));
    }
    let flows = collect_numbers(&args[1..], ctx)?;
    let mut npv = 0.0;
    for (i, flow) in flows.iter().enumerate() {
        npv += flow / (1.0 + rate).powi((i + 1) as i32);
    }
    Ok(CellValue::Number(npv))
}

fn fn_rate_simple(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("RATE_SIMPLE", args, 3, Some(3))?;
    let principal = eval_expr(&args[0], ctx).to_number()?;
    let final_amount = eval_expr(&args[1], ctx).to_number()?;
    let periods = eval_expr(&args[2], ctx).to_number()?;
    if principal == 0.0 || periods == 0.0 {
        return Err(FormulaError::div_zero(
            "RATE_SIMPLE requires non-zero principal and periods.",
        ));
    }
    let rate = ((final_amount - principal) / principal) / periods;
    Ok(CellValue::Number(rate))
}

// ---------- Easter Egg ----------

fn fn_coffee_needed(args: &[Expr], ctx: &mut EvalCtx<'_>) -> Result<CellValue, FormulaError> {
    expect_argc("COFFEENEEDED", args, 1, Some(1))?;
    let hours = eval_expr(&args[0], ctx).to_number()?;
    if hours <= 0.0 {
        return Ok(CellValue::Number(0.0));
    }
    // Base formula: 1 cup per 1.5 hours of corporate effort, minimum 1 cup
    let cups = (hours / 1.5).ceil().max(1.0);
    Ok(CellValue::Number(cups))
}
