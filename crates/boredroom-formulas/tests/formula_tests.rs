use boredroom_formulas::{
    col_to_letters, get_function_doc, letters_to_col, search_functions, shift_formula_refs,
    CellCoord, CellRef, CellValue, FormulaEngine, FormulaErrorKind, FormulaSideEffect,
    FUNCTION_CATALOG,
};
use chrono::NaiveDate;

fn assert_num(val: CellValue, expected: f64) {
    match val {
        CellValue::Number(n) => {
            assert!(
                (n - expected).abs() < 1e-6,
                "expected {expected}, got {n}"
            );
        }
        other => panic!("expected Number({expected}), got {other:?}"),
    }
}

fn assert_text(val: CellValue, expected: &str) {
    match val {
        CellValue::Text(s) => assert_eq!(s, expected),
        other => panic!("expected Text({expected:?}), got {other:?}"),
    }
}

fn assert_bool(val: CellValue, expected: bool) {
    match val {
        CellValue::Bool(b) => assert_eq!(b, expected),
        other => panic!("expected Bool({expected}), got {other:?}"),
    }
}

fn assert_err(val: CellValue, kind: FormulaErrorKind) {
    match val {
        CellValue::Error(e) => {
            assert_eq!(e.kind, kind, "expected {kind:?}, got {:?}", e.kind);
            assert!(!e.clear.is_empty(), "error clear message should not be empty");
            assert!(!e.quip.is_empty(), "error quip should not be empty");
            assert!(e.full_message().contains(kind.code()));
        }
        other => panic!("expected Error({kind:?}), got {other:?}"),
    }
}

#[test]
fn coords_and_cell_refs() {
    assert_eq!(col_to_letters(0), "A");
    assert_eq!(col_to_letters(25), "Z");
    assert_eq!(col_to_letters(26), "AA");
    assert_eq!(col_to_letters(51), "AZ");
    assert_eq!(col_to_letters(52), "BA");
    assert_eq!(letters_to_col("AA"), Some(26));
    assert_eq!(letters_to_col("az"), Some(51));

    let c = CellCoord::from_a1("AA12").unwrap();
    assert_eq!(c, CellCoord::new(11, 26));
    assert_eq!(c.to_a1(), "AA12");
    assert!(CellCoord::from_a1("A0").is_none());

    let r = CellRef::parse("'Q1 Budget'!$B$3").unwrap();
    assert_eq!(r.sheet.as_deref(), Some("Q1 Budget"));
    assert_eq!(r.row, 2);
    assert_eq!(r.col, 1);
    assert!(r.abs_row && r.abs_col);
    assert_eq!(r.to_a1(), "'Q1 Budget'!$B$3");
}

#[test]
fn precedence_operators_and_nesting() {
    let mut eng = FormulaEngine::new();
    assert_num(eng.evaluate_adhoc("=2 + 3 * 4"), 14.0);
    assert_num(eng.evaluate_adhoc("=(2 + 3) * 4"), 20.0);
    assert_num(eng.evaluate_adhoc("=2 ^ 3 ^ 2"), 512.0);
    assert_num(eng.evaluate_adhoc("=2 ^ -3"), 0.125);
    assert_num(eng.evaluate_adhoc("=-5 + 3"), -2.0);
    assert_num(eng.evaluate_adhoc("=50% * 200"), 100.0);
    assert_num(eng.evaluate_adhoc("=(10 + 20)% * 10"), 3.0);
    assert_text(eng.evaluate_adhoc("=\"Q\" & (2 + 2) & \" Report\""), "Q4 Report");
    assert_bool(eng.evaluate_adhoc("=10 > 5"), true);
    assert_bool(eng.evaluate_adhoc("=10 <> 10"), false);
    assert_bool(eng.evaluate_adhoc("=\"apple\" = \"APPLE\""), true);
    assert_text(eng.evaluate_adhoc("=\"Say \"\"Hi\"\"\""), "Say \"Hi\"");
}

#[test]
fn dependency_graph_recalc_and_cross_sheet() {
    let mut eng = FormulaEngine::new();
    eng.set_cell_a1("A1", "10");
    eng.set_cell_a1("A2", "20");
    eng.set_cell_a1("A3", "=SUM(A1:A2)");
    eng.set_cell_a1("B3", "=A3 * 2");
    eng.set_cell_a1("C3", "=B3 + A1");

    assert_num(eng.get_value_a1("A3").unwrap(), 30.0);
    assert_num(eng.get_value_a1("B3").unwrap(), 60.0);
    assert_num(eng.get_value_a1("C3").unwrap(), 70.0);

    // Check dependency inspection
    assert_eq!(eng.dependencies_of(CellCoord::from_a1("C3").unwrap()).len(), 2);
    assert!(!eng.dependents_of(CellCoord::from_a1("A1").unwrap()).is_empty());

    // Update A1 -> cascades through A3, B3, C3 in topological order
    eng.set_cell_a1("A1", "50");
    assert_num(eng.get_value_a1("A3").unwrap(), 70.0);
    assert_num(eng.get_value_a1("B3").unwrap(), 140.0);
    assert_num(eng.get_value_a1("C3").unwrap(), 190.0);

    // Cross-sheet reference
    eng.add_sheet("Q2 Data");
    eng.set_sheet_cell("Q2 Data", CellCoord::from_a1("B2").unwrap(), "250");
    eng.set_sheet_cell("Q2 Data", CellCoord::from_a1("B3").unwrap(), "750");
    eng.set_cell_a1("D1", "=SUM('Q2 Data'!B2:B3) + A1");
    assert_num(eng.get_value_a1("D1").unwrap(), 1050.0);

    // Updating second sheet automatically updates Sheet1!D1
    eng.set_sheet_cell("Q2 Data", CellCoord::from_a1("B2").unwrap(), "500");
    assert_num(eng.get_value_a1("D1").unwrap(), 1300.0);
}

#[test]
fn circular_reference_detection_and_recovery() {
    let mut eng = FormulaEngine::new();
    eng.set_cell_a1("A1", "=B1 + 1");
    eng.set_cell_a1("B1", "=C1 + 1");
    let report = eng.set_cell_a1("C1", "=A1 + 1").unwrap();

    assert_eq!(report.cyclic_cells.len(), 3);
    assert_err(eng.get_value_a1("A1").unwrap(), FormulaErrorKind::Cycle);
    assert_err(eng.get_value_a1("B1").unwrap(), FormulaErrorKind::Cycle);
    assert_err(eng.get_value_a1("C1").unwrap(), FormulaErrorKind::Cycle);

    // Verify clear message mentions the cycle and quip is funny
    if let CellValue::Error(e) = eng.get_value_a1("A1").unwrap() {
        assert!(e.clear.contains("->"), "expected chain in clear msg: {}", e.clear);
        assert!(!e.quip.is_empty());
    }

    // Break the cycle -> all cells recover cleanly
    eng.set_cell_a1("C1", "10");
    assert_num(eng.get_value_a1("C1").unwrap(), 10.0);
    assert_num(eng.get_value_a1("B1").unwrap(), 11.0);
    assert_num(eng.get_value_a1("A1").unwrap(), 12.0);

    // Direct self-reference
    eng.set_cell_a1("D1", "=D1+1");
    assert_err(eng.get_value_a1("D1").unwrap(), FormulaErrorKind::Cycle);
}

#[test]
fn structured_errors_all_variants() {
    let mut eng = FormulaEngine::new();
    assert_err(eng.evaluate_adhoc("=10/0"), FormulaErrorKind::DivZero);
    assert_err(eng.evaluate_adhoc("=NO_SUCH_FN(1)"), FormulaErrorKind::Name);
    assert_err(eng.evaluate_adhoc("=\"abc\" + 5"), FormulaErrorKind::Value);
    assert_err(eng.evaluate_adhoc("=SQRT(-9)"), FormulaErrorKind::Num);
    assert_err(eng.evaluate_adhoc("=MissingSheet!A1"), FormulaErrorKind::Ref);
    assert_err(
        eng.evaluate_adhoc("=VLOOKUP(\"nope\", A1:B2, 2, FALSE)"),
        FormulaErrorKind::NA,
    );
}

#[test]
fn shift_formula_references_handles_relative_mixed_absolute_and_literals() {
    assert_eq!(
        shift_formula_refs("=SUM(A1:C3) + $A$1 + $B2 + C$4", 2, 1),
        "=SUM(B3:D5) + $A$1 + $B4 + D$4"
    );
    // String literal "A1" and function name LOG10 must not be corrupted
    assert_eq!(
        shift_formula_refs("=IF(A1>0, \"A1\", LOG10(B2))", 1, 1),
        "=IF(B2>0, \"A1\", LOG10(C3))"
    );
    // Shifting off the top/left turns reference into #REF!
    assert_eq!(shift_formula_refs("=A1 + $A$1", -1, 0), "=#REF! + $A$1");
    assert_eq!(shift_formula_refs("=Sheet2!A1 + 5", -1, 0), "=#REF! + 5");
    // Non-formula text stays unchanged
    assert_eq!(shift_formula_refs("Move A1 to B2", 5, 5), "Move A1 to B2");
}

#[test]
fn math_and_stats_functions() {
    let mut eng = FormulaEngine::new();
    eng.set_rng_seed(12345);
    let data = [
        ("A1", "Sales"), ("B1", "100"), ("C1", "Q1"),
        ("A2", "Eng"),   ("B2", "200"), ("C2", "Q1"),
        ("A3", "Sales"), ("B3", "300"), ("C3", "Q2"),
        ("A4", "Eng"),   ("B4", ""),    ("C4", "Q2"),
        ("A5", "Sales"), ("B5", "400"), ("C5", "Q2"),
    ];
    for (cell, val) in data {
        eng.set_cell_a1(cell, val);
    }

    assert_num(eng.evaluate_adhoc("=SUM(B1:B5)"), 1000.0);
    assert_num(eng.evaluate_adhoc("=AVERAGE(B1:B5)"), 250.0);
    assert_num(eng.evaluate_adhoc("=AVG(B1:B5)"), 250.0);
    assert_num(eng.evaluate_adhoc("=MIN(B1:B5)"), 100.0);
    assert_num(eng.evaluate_adhoc("=MAX(B1:B5)"), 400.0);
    assert_num(eng.evaluate_adhoc("=COUNT(B1:B5)"), 4.0);
    assert_num(eng.evaluate_adhoc("=COUNTA(A1:B5)"), 9.0);
    assert_num(eng.evaluate_adhoc("=COUNTBLANK(B1:B5)"), 1.0);
    assert_num(eng.evaluate_adhoc("=MEDIAN(B1:B5)"), 250.0);
    assert_num(eng.evaluate_adhoc("=PRODUCT(2, 3, 4)"), 24.0);

    assert_num(eng.evaluate_adhoc("=ROUND(3.14159, 2)"), 3.14);
    assert_num(eng.evaluate_adhoc("=ROUND(1234, -2)"), 1200.0);
    assert_num(eng.evaluate_adhoc("=ROUNDUP(3.141, 2)"), 3.15);
    assert_num(eng.evaluate_adhoc("=ROUNDDOWN(3.149, 2)"), 3.14);
    assert_num(eng.evaluate_adhoc("=ABS(-42.5)"), 42.5);
    assert_num(eng.evaluate_adhoc("=SQRT(144)"), 12.0);
    assert_num(eng.evaluate_adhoc("=POWER(2, 10)"), 1024.0);
    assert_num(eng.evaluate_adhoc("=MOD(17, 5)"), 2.0);
    assert_num(eng.evaluate_adhoc("=FLOOR(27, 5)"), 25.0);
    assert_num(eng.evaluate_adhoc("=CEILING(23, 5)"), 25.0);
    assert_num(eng.evaluate_adhoc("=INT(8.9)"), 8.0);
    assert_num(eng.evaluate_adhoc("=INT(-2.1)"), -3.0);
    assert_num(eng.evaluate_adhoc("=PI()"), std::f64::consts::PI);

    // RAND in [0, 1)
    if let CellValue::Number(r) = eng.evaluate_adhoc("=RAND()") {
        assert!((0.0..1.0).contains(&r));
    } else {
        panic!("RAND did not return Number");
    }

    // Conditional aggregations
    assert_num(eng.evaluate_adhoc("=SUMIF(A1:A5, \"Sales\", B1:B5)"), 800.0);
    assert_num(eng.evaluate_adhoc("=SUMIF(B1:B5, \">=200\")"), 900.0);
    assert_num(eng.evaluate_adhoc("=COUNTIF(A1:A5, \"S*\")"), 3.0);
    assert_num(eng.evaluate_adhoc("=AVERAGEIF(A1:A5, \"Sales\", B1:B5)"), 800.0 / 3.0);
    assert_num(
        eng.evaluate_adhoc("=SUMIFS(B1:B5, A1:A5, \"Sales\", C1:C5, \"Q2\")"),
        700.0,
    );
    assert_num(
        eng.evaluate_adhoc("=COUNTIFS(A1:A5, \"Sales\", B1:B5, \">150\")"),
        2.0,
    );

    // SUMPRODUCT
    eng.set_cell_a1("D1", "2");
    eng.set_cell_a1("D2", "3");
    eng.set_cell_a1("E1", "10");
    eng.set_cell_a1("E2", "20");
    assert_num(eng.evaluate_adhoc("=SUMPRODUCT(D1:D2, E1:E2)"), 80.0);
}

#[test]
fn logic_functions_and_lazy_eval() {
    let mut eng = FormulaEngine::new();
    eng.set_cell_a1("A1", "0");
    eng.set_cell_a1("B1", "hello");

    // IF must be lazy so untaken 1/A1 branch does not fail with #DIV/0!
    assert_num(eng.evaluate_adhoc("=IF(A1=0, 99, 10/A1)"), 99.0);
    assert_text(
        eng.evaluate_adhoc("=IFS(1>5, \"low\", 10>5, \"ok\", TRUE, \"fallback\")"),
        "ok",
    );
    assert_bool(eng.evaluate_adhoc("=AND(TRUE, 1=1, 5>2)"), true);
    assert_bool(eng.evaluate_adhoc("=AND(TRUE, FALSE)"), false);
    assert_bool(eng.evaluate_adhoc("=OR(FALSE, 2=2)"), true);
    assert_bool(eng.evaluate_adhoc("=NOT(FALSE)"), true);
    assert_bool(eng.evaluate_adhoc("=XOR(TRUE, FALSE, FALSE)"), true);
    assert_bool(eng.evaluate_adhoc("=XOR(TRUE, TRUE)"), false);
    assert_num(eng.evaluate_adhoc("=IFERROR(10/0, -1)"), -1.0);
    assert_num(eng.evaluate_adhoc("=IFERROR(10/2, -1)"), 5.0);
    assert_bool(eng.evaluate_adhoc("=ISBLANK(Z99)"), true);
    assert_bool(eng.evaluate_adhoc("=ISBLANK(A1)"), false);
    assert_bool(eng.evaluate_adhoc("=ISNUMBER(A1)"), true);
    assert_bool(eng.evaluate_adhoc("=ISTEXT(B1)"), true);
    assert_bool(eng.evaluate_adhoc("=ISERROR(1/0)"), true);
    assert_text(
        eng.evaluate_adhoc("=SWITCH(\"Q2\", \"Q1\", \"Start\", \"Q2\", \"Mid\", \"Other\")"),
        "Mid",
    );
    assert_text(
        eng.evaluate_adhoc("=SWITCH(\"Q9\", \"Q1\", \"Start\", \"Default\")"),
        "Default",
    );
}

#[test]
fn lookup_functions() {
    let mut eng = FormulaEngine::new();
    // Table A1:C4
    let table = [
        ("A1", "SKU"),    ("B1", "Item"),      ("C1", "Price"),
        ("A2", "COF-01"), ("B2", "Espresso"),  ("C2", "4.5"),
        ("A3", "TEA-02"), ("B3", "Matcha"),    ("C3", "5.25"),
        ("A4", "SNK-03"), ("B4", "Croissant"), ("C4", "3.75"),
    ];
    for (c, v) in table {
        eng.set_cell_a1(c, v);
    }

    assert_num(eng.evaluate_adhoc("=VLOOKUP(\"TEA-02\", A2:C4, 3, FALSE)"), 5.25);
    assert_text(eng.evaluate_adhoc("=VLOOKUP(\"COF*\", A2:C4, 2, FALSE)"), "Espresso");
    assert_text(eng.evaluate_adhoc("=HLOOKUP(\"Item\", A1:C4, 4, FALSE)"), "Croissant");
    assert_num(
        eng.evaluate_adhoc("=XLOOKUP(\"Matcha\", B2:B4, C2:C4, 0)"),
        5.25,
    );
    assert_text(
        eng.evaluate_adhoc("=XLOOKUP(\"Missing\", B2:B4, C2:C4, \"Nope\")"),
        "Nope",
    );
    assert_text(eng.evaluate_adhoc("=INDEX(A2:C4, 3, 2)"), "Croissant");
    assert_num(eng.evaluate_adhoc("=MATCH(\"Matcha\", B2:B4, 0)"), 2.0);
    assert_num(
        eng.evaluate_adhoc("=INDEX(C2:C4, MATCH(\"Croissant\", B2:B4, 0))"),
        3.75,
    );
    assert_text(eng.evaluate_adhoc("=CHOOSE(2, \"Low\", \"Med\", \"High\")"), "Med");

    // Approximate VLOOKUP on tax/tier brackets
    eng.set_cell_a1("E1", "0");    eng.set_cell_a1("F1", "Bronze");
    eng.set_cell_a1("E2", "100");  eng.set_cell_a1("F2", "Silver");
    eng.set_cell_a1("E3", "500");  eng.set_cell_a1("F3", "Gold");
    assert_text(eng.evaluate_adhoc("=VLOOKUP(250, E1:F3, 2, TRUE)"), "Silver");
}

#[test]
fn text_functions() {
    let mut eng = FormulaEngine::new();
    eng.set_cell_a1("A1", "Bored");
    eng.set_cell_a1("B1", "");
    eng.set_cell_a1("C1", "room");

    assert_text(eng.evaluate_adhoc("=CONCAT(A1:C1)"), "Boredroom");
    assert_text(eng.evaluate_adhoc("=CONCATENATE(\"Hi\", \" \", \"there\")"), "Hi there");
    assert_text(eng.evaluate_adhoc("=TEXTJOIN(\"-\", TRUE, A1:C1)"), "Bored-room");
    assert_text(eng.evaluate_adhoc("=TEXTJOIN(\"-\", FALSE, A1:C1)"), "Bored--room");
    assert_num(eng.evaluate_adhoc("=LEN(\"🎉 OK\")"), 4.0);
    assert_text(eng.evaluate_adhoc("=LEFT(\"Cellmate\", 4)"), "Cell");
    assert_text(eng.evaluate_adhoc("=RIGHT(\"Cellmate\", 4)"), "mate");
    assert_text(eng.evaluate_adhoc("=MID(\"Boredroom\", 6, 4)"), "room");
    assert_text(eng.evaluate_adhoc("=UPPER(\"hello\")"), "HELLO");
    assert_text(eng.evaluate_adhoc("=LOWER(\"HELLO\")"), "hello");
    assert_text(eng.evaluate_adhoc("=PROPER(\"chief synergy officer\")"), "Chief Synergy Officer");
    assert_text(eng.evaluate_adhoc("=TRIM(\"  too   many   spaces  \")"), "too many spaces");
    assert_text(eng.evaluate_adhoc("=SUBSTITUTE(\"a-b-a\", \"a\", \"x\")"), "x-b-x");
    assert_text(eng.evaluate_adhoc("=SUBSTITUTE(\"a-b-a\", \"a\", \"x\", 2)"), "a-b-x");
    assert_num(eng.evaluate_adhoc("=FIND(\"room\", \"Boredroom\")"), 6.0);
    assert_err(eng.evaluate_adhoc("=FIND(\"ROOM\", \"Boredroom\")"), FormulaErrorKind::Value);
    assert_num(eng.evaluate_adhoc("=SEARCH(\"ROOM\", \"Boredroom\")"), 6.0);
    assert_num(eng.evaluate_adhoc("=SEARCH(\"r??m\", \"Boredroom\")"), 6.0);
    assert_text(eng.evaluate_adhoc("=TEXT(12345.678, \"$#,##0.00\")"), "$12,345.68");
    assert_text(eng.evaluate_adhoc("=TEXT(0.256, \"0.0%\")"), "25.6%");
    assert_num(eng.evaluate_adhoc("=VALUE(\"$1,250.50\")"), 1250.5);
    assert_num(eng.evaluate_adhoc("=VALUE(\"25%\")"), 0.25);
}

#[test]
fn date_and_financial_functions() {
    let mut eng = FormulaEngine::new();
    let fixed = NaiveDate::from_ymd_opt(2026, 12, 3)
        .unwrap()
        .and_hms_opt(14, 30, 0)
        .unwrap();
    eng.set_fixed_now(Some(fixed));

    assert_num(eng.evaluate_adhoc("=YEAR(TODAY())"), 2026.0);
    assert_num(eng.evaluate_adhoc("=MONTH(TODAY())"), 12.0);
    assert_num(eng.evaluate_adhoc("=DAY(TODAY())"), 3.0);
    assert_text(eng.evaluate_adhoc("=TEXT(TODAY(), \"YYYY-MM-DD\")"), "2026-12-03");
    assert_num(eng.evaluate_adhoc("=DATE(2026, 3, 20) - DATE(2026, 3, 15)"), 5.0);
    // Month overflow: month 13 -> Jan next year
    assert_num(eng.evaluate_adhoc("=YEAR(DATE(2025, 13, 1))"), 2026.0);
    assert_num(eng.evaluate_adhoc("=MONTH(DATE(2025, 13, 1))"), 1.0);
    // NOW has fractional time component
    assert_bool(eng.evaluate_adhoc("=NOW() > TODAY()"), true);

    // Financial functions
    // Loan $10,000 at 5% annual (0.05/12) over 60 months -> payment ~ -188.7123
    let pmt = eng.evaluate_adhoc("=PMT(0.05/12, 60, 10000)");
    assert_num(pmt, -188.7123364);

    // PV of those exact payments should recover 10000 to full precision
    let pv = eng.evaluate_adhoc("=PV(0.05/12, 60, PMT(0.05/12, 60, 10000))");
    assert_num(pv, 10000.0);

    // Zero interest rate edge cases
    assert_num(eng.evaluate_adhoc("=PMT(0, 10, 1000)"), -100.0);
    assert_num(eng.evaluate_adhoc("=FV(0, 10, -100, -500)"), 1500.0);
    assert_num(eng.evaluate_adhoc("=PV(0, 10, -100)"), 1000.0);

    // FV of $200/mo at 6%/yr for 120 months: 200 * ((1.005^120 - 1) / 0.005)
    let fv = eng.evaluate_adhoc("=FV(0.06/12, 120, -200)");
    assert_num(fv, 32775.869361);

    // NPV of 3 cashflows at 10%
    let npv = eng.evaluate_adhoc("=NPV(0.10, 110, 121, 133.1)");
    assert_num(npv, 300.0);

    // RATE_SIMPLE: 1000 -> 1200 over 2 periods = 10% per period
    assert_num(eng.evaluate_adhoc("=RATE_SIMPLE(1000, 1200, 2)"), 0.10);
}

#[test]
fn easter_egg_functions_and_confetti_side_effect() {
    let mut eng = FormulaEngine::new();
    assert_num(eng.evaluate_adhoc("=MEANING()"), 42.0);
    assert_num(eng.evaluate_adhoc("=COFFEENEEDED(0)"), 0.0);
    assert_num(eng.evaluate_adhoc("=COFFEENEEDED(6)"), 4.0);

    let s1 = eng.evaluate_adhoc("=SYNERGY()");
    let s2 = eng.evaluate_adhoc("=SYNERGY()");
    assert!(s1.is_text() && s2.is_text());
    assert_ne!(s1, s2, "SYNERGY() should rotate corporate buzzwords");

    let report = eng.set_cell_a1("A1", "=CONFETTI()").unwrap();
    assert_text(eng.get_value_a1("A1").unwrap(), "★ Celebrated!");
    assert!(report.has_confetti());
    assert_eq!(
        eng.take_side_effects(),
        vec![FormulaSideEffect::TriggerConfetti {
            sheet: "Sheet1".to_string(),
            cell: CellCoord::new(0, 0),
        }]
    );
    assert!(eng.take_side_effects().is_empty());
}

#[test]
fn autocomplete_catalog_is_complete_and_searchable() {
    assert!(
        FUNCTION_CATALOG.len() >= 60,
        "expected >= 60 documented functions, got {}",
        FUNCTION_CATALOG.len()
    );
    assert!(get_function_doc("XLOOKUP").is_some());
    assert!(get_function_doc("confetti").is_some());
    let sum_hits = search_functions("SUM");
    assert!(sum_hits.iter().any(|d| d.name == "SUM"));
    assert!(sum_hits.iter().any(|d| d.name == "SUMIF"));
    assert!(sum_hits.iter().any(|d| d.name == "SUMIFS"));
    assert!(sum_hits.iter().any(|d| d.name == "SUMPRODUCT"));
}

#[test]
fn extra_edge_cases_xlookup_modes_stats_and_from_cells() {
    let mut eng = FormulaEngine::from_cells([
        (CellCoord::from_a1("A1").unwrap(), "10"),
        (CellCoord::from_a1("A2").unwrap(), "20"),
        (CellCoord::from_a1("A3").unwrap(), "30"),
        (CellCoord::from_a1("A4").unwrap(), "20"),
        (CellCoord::from_a1("B1").unwrap(), "first"),
        (CellCoord::from_a1("B2").unwrap(), "second"),
        (CellCoord::from_a1("B3").unwrap(), "third"),
        (CellCoord::from_a1("B4").unwrap(), "fourth"),
        (CellCoord::from_a1("C1").unwrap(), "=SUM(A1:A4)"),
    ]);

    assert_num(eng.get_value_a1("C1").unwrap(), 80.0);
    // XLOOKUP reverse search finds last occurrence of 20 -> "fourth"
    assert_text(
        eng.evaluate_adhoc("=XLOOKUP(20, A1:A4, B1:B4, \"?\", 0, -1)"),
        "fourth",
    );
    // XLOOKUP next smaller (-1) for 25 -> matches 20 ("second")
    assert_text(
        eng.evaluate_adhoc("=XLOOKUP(25, A1:A3, B1:B3, \"?\", -1)"),
        "second",
    );
    // XLOOKUP next larger (1) for 25 -> matches 30 ("third")
    assert_text(
        eng.evaluate_adhoc("=XLOOKUP(25, A1:A3, B1:B3, \"?\", 1)"),
        "third",
    );
    // MATCH descending (-1)
    eng.set_cell_a1("D1", "100");
    eng.set_cell_a1("D2", "50");
    eng.set_cell_a1("D3", "10");
    assert_num(eng.evaluate_adhoc("=MATCH(60, D1:D3, -1)"), 1.0);
    assert_num(eng.evaluate_adhoc("=MATCH(25, A1:A3, 1)"), 2.0);

    // Extra math/stats/logic
    assert_num(eng.evaluate_adhoc("=LOG(8, 2)"), 3.0);
    assert_num(eng.evaluate_adhoc("=LOG10(1000)"), 3.0);
    assert_num(eng.evaluate_adhoc("=LN(EXP(3))"), 3.0);
    assert_num(eng.evaluate_adhoc("=SIGN(-99)"), -1.0);
    assert_num(eng.evaluate_adhoc("=VAR(2, 4, 4, 4, 5, 5, 7, 9)"), 4.57142857);
    assert_num(eng.evaluate_adhoc("=STDEV(2, 4, 4, 4, 5, 5, 7, 9)"), 2.13808993);
    assert_text(eng.evaluate_adhoc("=IFNA(#N/A, \"Safe\")"), "Safe");
    assert_err(eng.evaluate_adhoc("=IFNA(1/0, \"Safe\")"), FormulaErrorKind::DivZero);
    assert_bool(eng.evaluate_adhoc("=ISLOGICAL(TRUE)"), true);

    // Clear cell recalculates dependents
    eng.clear_cell(CellCoord::from_a1("A4").unwrap());
    assert_num(eng.get_value_a1("C1").unwrap(), 60.0);

    // Leading apostrophe forces text
    eng.set_cell_a1("E1", "'007");
    assert_text(eng.get_value_a1("E1").unwrap(), "007");
}
