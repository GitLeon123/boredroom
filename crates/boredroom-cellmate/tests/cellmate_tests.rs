use boredroom_cellmate::charts::{
    extract_chart_points, infer_chart_ranges_from_selection, render_chart_svg,
};
use boredroom_cellmate::model::{
    adapt_cell_bg_for_theme, adapt_cell_text_for_theme, apply_macro_actions,
    apply_style_to_selection, auto_close_formula_parens, auto_fit_column_width, blank_workbook,
    build_formula_engine, can_point_select_formula_ref, clear_selection_formatting, compute_merged_covered_cells,
    compute_selection_stats, copy_selection, delete_row_at, extract_formula_autocomplete_query,
    extract_formula_ref_ranges, fill_down_selection, fill_preview_bounds, fill_right_selection,
    format_cell_display, infer_autosum_formula, insert_or_replace_formula_ref, insert_row_at,
    is_light_hex_color, parse_csv_to_sheet, parse_tsv_grid, paste_clipboard, paste_tsv_at,
    resolve_merge_anchor, set_cell_raw, sheet_to_csv, sheet_to_pdf_table, smart_fill_range,
    sort_range_by_col, toggle_merge_selection, CondOp, ConditionalRule, FillDirection, Selection,
    MIN_COLS, MIN_ROWS,
};
use boredroom_core::{CellmateWorkbook, ChartKind, NumberFormat, SheetChart, SpreadsheetSheet};
use boredroom_formulas::{CellCoord, CellValue};
use boredroom_macros::{builtin_starter_macros, run_script};
use boredroom_pdf::generate_spreadsheet_pdf;

#[test]
fn selection_stats_copy_paste_and_fill_shift_formulas() {
    let mut sheet = SpreadsheetSheet::default();
    set_cell_raw(&mut sheet, CellCoord::from_a1("A1").unwrap(), "Item".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("B1").unwrap(), "Qty".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("C1").unwrap(), "Price".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("D1").unwrap(), "Total".into());

    set_cell_raw(&mut sheet, CellCoord::from_a1("A2").unwrap(), "Coffee".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("B2").unwrap(), "3".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("C2").unwrap(), "4.5".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("D2").unwrap(), "=B2*C2".into());

    set_cell_raw(&mut sheet, CellCoord::from_a1("A3").unwrap(), "Bagel".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("B3").unwrap(), "5".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("C3").unwrap(), "2".into());

    // Fill down D2:D3 -> D3 becomes =B3*C3
    let filled = fill_down_selection(
        &mut sheet,
        Selection {
            anchor: CellCoord::from_a1("D2").unwrap(),
            focus: CellCoord::from_a1("D3").unwrap(),
        },
    );
    assert_eq!(filled, 1);
    assert_eq!(sheet.cells["D3"].raw, "=B3*C3");

    // Fill right D2:E2 -> E2 becomes =C2*D2
    fill_right_selection(
        &mut sheet,
        Selection {
            anchor: CellCoord::from_a1("D2").unwrap(),
            focus: CellCoord::from_a1("E2").unwrap(),
        },
    );
    assert_eq!(sheet.cells["E2"].raw, "=C2*D2");

    // Copy D2 and paste to D4 -> becomes =B4*C4
    let clip = copy_selection(&sheet, Selection::single(CellCoord::from_a1("D2").unwrap()));
    paste_clipboard(&mut sheet, &clip, CellCoord::from_a1("D4").unwrap());
    assert_eq!(sheet.cells["D4"].raw, "=B4*C4");

    // Evaluate & check live selection stats over D2:D3 (13.5 + 10 = 23.5)
    let wb = CellmateWorkbook {
        title: "Test".into(),
        active_sheet: 0,
        sheets: vec![sheet],
    };
    let (eng, _) = build_formula_engine(&wb);
    let stats = compute_selection_stats(
        &eng,
        Selection {
            anchor: CellCoord::from_a1("D2").unwrap(),
            focus: CellCoord::from_a1("D3").unwrap(),
        },
    );
    assert_eq!(stats.numeric_count, 2);
    assert!((stats.sum - 23.5).abs() < 1e-6);
    assert!((stats.avg.unwrap() - 11.75).abs() < 1e-6);
    assert!((stats.min.unwrap() - 10.0).abs() < 1e-6);
    assert!((stats.max.unwrap() - 13.5).abs() < 1e-6);

    assert_eq!(
        format_cell_display(&CellValue::Number(1234.5), NumberFormat::Currency),
        "$1,234.50"
    );
    assert_eq!(
        format_cell_display(&CellValue::Number(0.256), NumberFormat::Percent),
        "25.6%"
    );
}

#[test]
fn csv_roundtrip_sorting_row_ops_and_pdf_export() {
    let csv = "Item,Cost,Note\nEspresso,450,\"Rich, bold\"\nBagel,220,Fresh\nMatcha,510,Green\n";
    let mut sheet = parse_csv_to_sheet("Snacks", csv);
    assert_eq!(sheet.cells["C2"].raw, "Rich, bold");

    let wb = CellmateWorkbook {
        title: "Snacks".into(),
        active_sheet: 0,
        sheets: vec![sheet.clone()],
    };
    let (eng, _) = build_formula_engine(&wb);

    // Sort rows 1..=3 ascending by Cost (col 1): Bagel(220), Espresso(450), Matcha(510)
    sort_range_by_col(&mut sheet, &eng, 1, 0, 3, 2, 1, true);
    assert_eq!(sheet.cells["A2"].raw, "Bagel");
    assert_eq!(sheet.cells["A3"].raw, "Espresso");
    assert_eq!(sheet.cells["A4"].raw, "Matcha");

    // Insert & delete row
    insert_row_at(&mut sheet, 2);
    assert!(!sheet.cells.contains_key("A3"));
    assert_eq!(sheet.cells["A4"].raw, "Espresso");
    delete_row_at(&mut sheet, 2);
    assert_eq!(sheet.cells["A3"].raw, "Espresso");

    // Export back to CSV & PDF
    let wb2 = CellmateWorkbook {
        title: "Snacks".into(),
        active_sheet: 0,
        sheets: vec![sheet.clone()],
    };
    let (eng2, _) = build_formula_engine(&wb2);
    let out_csv = sheet_to_csv(&sheet, &eng2);
    assert!(out_csv.contains("\"Rich, bold\""));

    let (headers, rows) = sheet_to_pdf_table(&sheet, &eng2);
    assert_eq!(headers, vec!["Item", "Cost", "Note"]);
    assert_eq!(rows.len(), 3);
    let pdf = generate_spreadsheet_pdf("Snacks Report", &headers, &rows);
    assert!(pdf.starts_with(b"%PDF-1.4"));
}

#[test]
fn live_svg_charts_and_starter_macro_execution() {
    let mut sheet = SpreadsheetSheet::default();
    for (addr, val) in [
        ("A1", "Dept"),
        ("B1", "Q1"),
        ("C1", "Q2"),
        ("D1", "Q3"),
        ("E1", "Q4"),
        ("F1", "Total"),
        ("A2", "Coffee"),
        ("B2", "1200"),
        ("C2", "1300"),
        ("D2", "1400"),
        ("E2", "1600"),
        ("A3", "Cloud"),
        ("B3", "3000"),
        ("C3", "3200"),
        ("D3", "3100"),
        ("E3", "3500"),
    ] {
        set_cell_raw(&mut sheet, CellCoord::from_a1(addr).unwrap(), val.into());
    }

    let mut rules = Vec::new();
    for starter in builtin_starter_macros()
        .into_iter()
        .filter(|m| m.id == "exec-summary-formatter" || m.id == "highlight-over-budget")
    {
        let res = run_script(&starter.script).expect("starter macro must run");
        let rep = apply_macro_actions(&mut sheet, &mut rules, &res.actions);
        assert!(rep.applied_count > 0);
    }

    assert_eq!(sheet.cells["F2"].raw, "=SUM(B2:E2)");
    assert_eq!(sheet.cells["B7"].raw, "=SUM(B2:B6)");
    assert!(!rules.is_empty());

    let wb = CellmateWorkbook {
        title: "Budget".into(),
        active_sheet: 0,
        sheets: vec![sheet.clone()],
    };
    let (eng, _) = build_formula_engine(&wb);
    assert_eq!(eng.get_value_a1("F2").unwrap(), CellValue::Number(5500.0));
    assert_eq!(eng.get_value_a1("F3").unwrap(), CellValue::Number(12800.0));

    let rule = ConditionalRule {
        id: "r1".into(),
        range: "B2:F10".into(),
        op: CondOp::GreaterThan,
        threshold: 5000.0,
        bg_color: "#fde8e8".into(),
    };
    assert!(rule.matches(
        CellCoord::from_a1("F2").unwrap(),
        &eng.get_value_a1("F2").unwrap()
    ));
    assert!(!rule.matches(
        CellCoord::from_a1("B2").unwrap(),
        &eng.get_value_a1("B2").unwrap()
    ));

    let (lr, vr) = infer_chart_ranges_from_selection(
        &sheet,
        Selection {
            anchor: CellCoord::from_a1("A2").unwrap(),
            focus: CellCoord::from_a1("F3").unwrap(),
        },
    );
    assert_eq!(lr, "A2:A3");
    assert_eq!(vr, "F2:F3");

    for kind in [ChartKind::Bar, ChartKind::Line, ChartKind::Pie] {
        let ch = SheetChart {
            id: "c1".into(),
            title: "Totals".into(),
            kind,
            label_range: lr.clone(),
            value_range: vr.clone(),
        };
        let pts = extract_chart_points(&eng, &ch);
        assert_eq!(pts.len(), 2);
        let svg = render_chart_svg(&ch, &pts);
        assert!(svg.starts_with("<svg ") && svg.ends_with("</svg>"));
        assert!(svg.contains("Coffee") && svg.contains("Cloud"));
    }

    assert_eq!(
        extract_formula_autocomplete_query("=SUM(A1) + AV"),
        Some((11, "AV".to_string()))
    );
    assert_eq!(extract_formula_autocomplete_query("plain text"), None);
}

#[test]
fn dark_mode_adapts_light_pastel_fills_to_calm_dark_tints() {
    let (light_bg, light_fg) = adapt_cell_bg_for_theme("#f1f5f9", false);
    assert_eq!(light_bg, "#f1f5f9");
    assert_eq!(light_fg, Some("#111827"));

    for pastel in [
        "#f1f5f9", "#eef2ff", "#e8f0fe", "#fde8e8", "#dcfce7", "#fef3c7",
    ] {
        let (dark_bg, dark_fg) = adapt_cell_bg_for_theme(pastel, true);
        assert!(
            !is_light_hex_color(&dark_bg),
            "expected dark adapted surface for {pastel}, got {dark_bg}"
        );
        assert_eq!(dark_fg, Some("#f1f5f9"));
    }

    assert_eq!(adapt_cell_text_for_theme("#1D1D1F", true), "#ededec");
    assert_eq!(adapt_cell_text_for_theme("#1D1D1F", false), "#1D1D1F");
}

#[test]
fn blank_workbook_defaults_to_50_by_26_empty_grid() {
    let wb = blank_workbook("Untitled spreadsheet");
    assert_eq!(wb.title, "Untitled spreadsheet");
    assert_eq!(wb.sheets.len(), 1);
    assert_eq!(wb.sheets[0].name, "Sheet 1");
    assert_eq!(wb.sheets[0].rows, MIN_ROWS);
    assert_eq!(wb.sheets[0].cols, MIN_COLS);
    assert_eq!(MIN_ROWS, 50);
    assert_eq!(MIN_COLS, 26);
    assert!(wb.sheets[0].cells.is_empty());
}

#[test]
fn smart_fill_handle_shifts_formulas_and_auto_increments_series() {
    let mut sheet = blank_workbook("Series").sheets.pop().unwrap();

    // 1. Multi-cell numeric series: A1=1, A2=2 -> fill down to A5 => 3, 4, 5
    set_cell_raw(&mut sheet, CellCoord::from_a1("A1").unwrap(), "1".into());
    set_cell_raw(&mut sheet, CellCoord::from_a1("A2").unwrap(), "2".into());
    let sel_num = Selection {
        anchor: CellCoord::from_a1("A1").unwrap(),
        focus: CellCoord::from_a1("A2").unwrap(),
    };
    let prev = fill_preview_bounds(sel_num, CellCoord::from_a1("A5").unwrap()).unwrap();
    assert_eq!(prev, (FillDirection::Down, 2, 0, 4, 0));

    let expanded = smart_fill_range(
        &mut sheet,
        sel_num,
        CellCoord::from_a1("A5").unwrap(),
        false,
    )
    .unwrap();
    assert_eq!(expanded.to_a1_range(), "A1:A5");
    assert_eq!(sheet.cells["A3"].raw, "3");
    assert_eq!(sheet.cells["A4"].raw, "4");
    assert_eq!(sheet.cells["A5"].raw, "5");

    // 2. Month sequence right: B1=Jan -> C1=Feb, D1=Mar, E1=Apr
    set_cell_raw(&mut sheet, CellCoord::from_a1("B1").unwrap(), "Jan".into());
    smart_fill_range(
        &mut sheet,
        Selection::single(CellCoord::from_a1("B1").unwrap()),
        CellCoord::from_a1("E1").unwrap(),
        false,
    );
    assert_eq!(sheet.cells["C1"].raw, "Feb");
    assert_eq!(sheet.cells["D1"].raw, "Mar");
    assert_eq!(sheet.cells["E1"].raw, "Apr");

    // 3. Weekday sequence down: F1=Monday -> F2=Tuesday, F3=Wednesday
    set_cell_raw(
        &mut sheet,
        CellCoord::from_a1("F1").unwrap(),
        "Monday".into(),
    );
    smart_fill_range(
        &mut sheet,
        Selection::single(CellCoord::from_a1("F1").unwrap()),
        CellCoord::from_a1("F3").unwrap(),
        false,
    );
    assert_eq!(sheet.cells["F2"].raw, "Tuesday");
    assert_eq!(sheet.cells["F3"].raw, "Wednesday");

    // 4. Numbered text series: G1=Task 1 -> G2=Task 2, G3=Task 3
    set_cell_raw(
        &mut sheet,
        CellCoord::from_a1("G1").unwrap(),
        "Task 1".into(),
    );
    smart_fill_range(
        &mut sheet,
        Selection::single(CellCoord::from_a1("G1").unwrap()),
        CellCoord::from_a1("G3").unwrap(),
        false,
    );
    assert_eq!(sheet.cells["G2"].raw, "Task 2");
    assert_eq!(sheet.cells["G3"].raw, "Task 3");

    // 5. Formula shifting with absolute & relative refs: H1==$A$1+A1 -> H2==$A$1+A2, H3==$A$1+A3
    set_cell_raw(
        &mut sheet,
        CellCoord::from_a1("H1").unwrap(),
        "=$A$1+A1".into(),
    );
    smart_fill_range(
        &mut sheet,
        Selection::single(CellCoord::from_a1("H1").unwrap()),
        CellCoord::from_a1("H3").unwrap(),
        false,
    );
    assert_eq!(sheet.cells["H2"].raw, "=$A$1+A2");
    assert_eq!(sheet.cells["H3"].raw, "=$A$1+A3");

    // 6. Single number copy vs Alt-increment
    set_cell_raw(&mut sheet, CellCoord::from_a1("I1").unwrap(), "10".into());
    smart_fill_range(
        &mut sheet,
        Selection::single(CellCoord::from_a1("I1").unwrap()),
        CellCoord::from_a1("I3").unwrap(),
        false,
    );
    assert_eq!(sheet.cells["I2"].raw, "10");
    assert_eq!(sheet.cells["I3"].raw, "10");

    set_cell_raw(&mut sheet, CellCoord::from_a1("J1").unwrap(), "10".into());
    smart_fill_range(
        &mut sheet,
        Selection::single(CellCoord::from_a1("J1").unwrap()),
        CellCoord::from_a1("J3").unwrap(),
        true,
    );
    assert_eq!(sheet.cells["J2"].raw, "11");
    assert_eq!(sheet.cells["J3"].raw, "12");
}

#[test]
fn formula_point_select_and_reference_highlights() {
    assert!(can_point_select_formula_ref("=SUM(", 5));
    assert!(can_point_select_formula_ref("=A1+", 4));
    assert!(can_point_select_formula_ref("=SUM(A1, ", 9));
    assert!(can_point_select_formula_ref("=", 1));
    assert!(can_point_select_formula_ref("=IF(A1>", 7));
    assert!(!can_point_select_formula_ref("=SUM(B2", 7));
    assert!(!can_point_select_formula_ref("hello(", 6));

    // Insert B2 into "=SUM()" right between parens, then replace with dragged range B2:B8
    let (draft1, cur1) = insert_or_replace_formula_ref("=SUM()", 5, 0, "B2");
    assert_eq!(draft1, "=SUM(B2)");
    assert_eq!(cur1, 7);

    let (draft2, cur2) = insert_or_replace_formula_ref(&draft1, 5, 2, "B2:B8");
    assert_eq!(draft2, "=SUM(B2:B8)");
    assert_eq!(cur2, 10);

    // Extract dashed highlight bounds for multi-ref formula
    let refs = extract_formula_ref_ranges("=SUM(B2:B8) + C1");
    assert_eq!(refs.len(), 2);
    assert_eq!((refs[0].r0, refs[0].c0, refs[0].r1, refs[0].c1), (1, 1, 7, 1));
    assert_eq!((refs[1].r0, refs[1].c0, refs[1].r1, refs[1].c1), (0, 2, 0, 2));

    // Auto-close unclosed parentheses on Enter commit
    assert_eq!(auto_close_formula_parens("=SUM(B2:B3"), "=SUM(B2:B3)");
    assert_eq!(auto_close_formula_parens("=IF(A1>0, SUM(B1:B2"), "=IF(A1>0, SUM(B1:B2))");
    assert_eq!(auto_close_formula_parens("=CONCAT(\"(\", A1"), "=CONCAT(\"(\", A1)");
    assert_eq!(auto_close_formula_parens("plain text ("), "plain text (");
}

#[test]
fn tsv_clipboard_paste_merge_autofit_and_autosum() {
    let tsv = "Product\tUnits\tPrice\r\nWidget\t4\t12.5\r\n\"Gadget\tPro\"\t2\t25\r\n";
    let parsed = parse_tsv_grid(tsv);
    assert_eq!(parsed.len(), 3);
    assert_eq!(parsed[2][0], "Gadget\tPro");

    let mut sheet = blank_workbook("Paste").sheets.pop().unwrap();
    let pasted_sel = paste_tsv_at(
        &mut sheet,
        Selection::single(CellCoord::from_a1("A1").unwrap()),
        tsv,
    )
    .unwrap();
    assert_eq!(pasted_sel.to_a1_range(), "A1:C3");
    assert_eq!(sheet.cells["B2"].raw, "4");
    assert_eq!(sheet.cells["C3"].raw, "25");

    // AutoSum below B2:B3 (at B4) infers =SUM(B2:B3)
    let wb = CellmateWorkbook {
        title: "Paste".into(),
        active_sheet: 0,
        sheets: vec![sheet.clone()],
    };
    let (eng, _) = build_formula_engine(&wb);
    let (target, formula) = infer_autosum_formula(
        &sheet,
        &eng,
        Selection::single(CellCoord::from_a1("B4").unwrap()),
    )
    .unwrap();
    assert_eq!(target, CellCoord::from_a1("B4").unwrap());
    assert_eq!(formula, "=SUM(B2:B3)");

    // Auto-fit column width responds to content length
    let w_a = auto_fit_column_width(&sheet, &eng, 0);
    assert!((72..=380).contains(&w_a));

    // Merge & Unmerge A5:C6
    set_cell_raw(&mut sheet, CellCoord::from_a1("A5").unwrap(), "Summary".into());
    let merge_sel = Selection {
        anchor: CellCoord::from_a1("A5").unwrap(),
        focus: CellCoord::from_a1("C6").unwrap(),
    };
    assert!(toggle_merge_selection(&mut sheet, merge_sel));
    assert_eq!(sheet.cells["A5"].style.merge_span, Some((2, 3)));
    let covered = compute_merged_covered_cells(&sheet);
    assert!(covered.contains(&(4, 1))); // B5
    assert!(covered.contains(&(5, 2))); // C6
    assert!(!covered.contains(&(4, 0))); // A5 master
    assert_eq!(
        resolve_merge_anchor(&sheet, CellCoord::from_a1("C6").unwrap()),
        CellCoord::from_a1("A5").unwrap()
    );

    // Clear formatting resets bold/underline/borders without deleting raw value
    apply_style_to_selection(
        &mut sheet,
        Selection::single(CellCoord::from_a1("A5").unwrap()),
        |st| {
            st.bold = true;
            st.underline = true;
            st.border_all = true;
        },
    );
    clear_selection_formatting(
        &mut sheet,
        Selection::single(CellCoord::from_a1("A5").unwrap()),
    );
    assert_eq!(sheet.cells["A5"].raw, "Summary");
    assert!(!sheet.cells["A5"].style.bold);
    assert!(!sheet.cells["A5"].style.underline);
    assert!(!sheet.cells["A5"].style.border_all);
    assert_eq!(sheet.cells["A5"].style.merge_span, None);
}
