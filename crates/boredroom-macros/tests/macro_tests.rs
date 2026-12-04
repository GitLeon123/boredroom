use boredroom_macros::{
    builtin_starter_macros, parse_script, run_script, EmailContext, InboxRule, InboxRuleEngine,
    MacroAction, MacroRecorder, MacroTargetApp, RuleAction, RuleCondition, RuleField,
    RuleMatchMode, RuleOperator, ScriptEngine, ScriptValue, TextAlign, ToastLevel,
};

#[test]
fn recorder_lifecycle_and_all_26_actions_round_trip() {
    let mut rec = MacroRecorder::new("Full Suite Smoke Test");
    assert!(!rec.is_recording());
    // Does not record while stopped
    assert!(!rec.record(MacroAction::TriggerConfetti));
    assert!(rec.is_empty());

    rec.start();
    assert!(rec.is_recording());

    let expected = vec![
        // Cellmate (10)
        MacroAction::SetCell {
            cell: "A1".to_string(),
            value: "Revenue \"Q4\"".to_string(),
        },
        MacroAction::SetFormula {
            cell: "F2".to_string(),
            formula: "=SUM(B2:E2)".to_string(),
        },
        MacroAction::FormatRange {
            range: "A1:F1".to_string(),
            bold: Some(true),
            align: Some(TextAlign::Center),
            bg: Some("#e8f0fe".to_string()),
            num_fmt: Some("$#,##0.00".to_string()),
        },
        MacroAction::SortRange {
            range: "A2:F10".to_string(),
            column: 2,
            ascending: false,
        },
        MacroAction::FillDown {
            range: "F2:F10".to_string(),
        },
        MacroAction::AutoSumRow {
            range: "B2:E2".to_string(),
            target_cell: "F2".to_string(),
        },
        MacroAction::AutoSumCol {
            range: "B2:B10".to_string(),
            target_cell: "B11".to_string(),
        },
        MacroAction::HighlightAboveThreshold {
            range: "B2:E10".to_string(),
            threshold: 4500.5,
            bg: "#fde8e8".to_string(),
        },
        MacroAction::InsertRow { index: 3 },
        MacroAction::InsertCol { index: 1 },
        // Typo (7)
        MacroAction::InsertHeading {
            level: 2,
            text: "Quarterly Highlights".to_string(),
        },
        MacroAction::InsertParagraph {
            text: "Line one\nLine two".to_string(),
        },
        MacroAction::InsertChecklist {
            items: vec!["Ship feature".to_string(), "Drink coffee".to_string()],
        },
        MacroAction::InsertMeetingTemplate {
            title: "Sprint Review".to_string(),
            attendees: vec!["Alex".to_string(), "Sam".to_string()],
        },
        MacroAction::ReplaceText {
            find: "synergy".to_string(),
            replace: "teamwork".to_string(),
            case_sensitive: true,
        },
        MacroAction::CleanWhitespace,
        MacroAction::AppendWordCountSummary,
        // ReplyAll (5)
        MacroAction::AddLabel {
            thread_id: "t-1".to_string(),
            label: "VIP".to_string(),
        },
        MacroAction::StarThread {
            thread_id: "t-1".to_string(),
            starred: true,
        },
        MacroAction::ArchiveThread {
            thread_id: "t-2".to_string(),
        },
        MacroAction::MarkRead {
            thread_id: "t-2".to_string(),
            read: true,
        },
        MacroAction::SnoozeThread {
            thread_id: "t-3".to_string(),
            until: "Monday 9:00 AM".to_string(),
        },
        // Cross-App (4)
        MacroAction::CreateDocFromText {
            title: "Summary".to_string(),
            text: "All green!".to_string(),
        },
        MacroAction::CreateSheetFromCsv {
            title: "Export".to_string(),
            csv: "Item,Cost\nCoffee,5".to_string(),
        },
        MacroAction::TriggerConfetti,
        MacroAction::ShowToast {
            level: ToastLevel::Success,
            title: "Done!".to_string(),
            detail: "26 actions replayed.".to_string(),
            quip: Some("Not a single spreadsheet harmed.".to_string()),
        },
    ];

    for action in &expected {
        assert!(rec.record(action.clone()));
    }
    rec.stop();
    assert_eq!(rec.len(), 26);

    let script = rec.to_script();
    assert!(script.contains("// Recorded Macro: Full Suite Smoke Test"));

    // Replay the generated script and assert 100% lossless equality!
    let result = run_script(&script).expect("recorded script must parse and execute cleanly");
    assert_eq!(result.actions, expected);
    assert_eq!(result.trace.len(), 26);

    // Undo and clear
    assert!(rec.undo_last().is_some());
    assert_eq!(rec.len(), 25);
    rec.clear();
    assert!(rec.is_empty());
}

#[test]
fn script_dsl_variables_loops_conditionals_and_helpers() {
    let script = r#"
        // Compute row formulas with conditional formatting
        let start_row = 2
        let end_row = 6
        let processed = 0

        for row in start_row..end_row {
            if row == 4 {
                continue
            }
            let target = cell(6, row)
            let rng = range(cell("B", row), cell("E", row))
            set_formula(target, "=SUM(" + rng + ")")
            processed = processed + 1

            if processed >= 2 {
                log("Reached milestone at row " + row)
            }
        }

        let labels = ["Q1", "Q2", "Q3"]
        for lbl in labels {
            if lbl == "Q3" {
                break
            }
            insert_heading(2, upper(lbl) + " Notes")
        }
    "#;

    let res = run_script(script).expect("script should succeed");
    assert_eq!(res.final_vars.get("processed"), Some(&ScriptValue::Int(3)));

    // Rows 2, 3, 5 (skipped 4) -> 3 SetFormula actions + 2 headings ("Q1 Notes", "Q2 Notes")
    assert_eq!(res.actions.len(), 5);
    assert_eq!(
        res.actions[0],
        MacroAction::SetFormula {
            cell: "F2".to_string(),
            formula: "=SUM(B2:E2)".to_string(),
        }
    );
    assert_eq!(
        res.actions[2],
        MacroAction::SetFormula {
            cell: "F5".to_string(),
            formula: "=SUM(B5:E5)".to_string(),
        }
    );
    assert_eq!(
        res.actions[3],
        MacroAction::InsertHeading {
            level: 2,
            text: "Q1 Notes".to_string(),
        }
    );
    assert_eq!(
        res.actions[4],
        MacroAction::InsertHeading {
            level: 2,
            text: "Q2 Notes".to_string(),
        }
    );

    // Log messages appear in trace without emitting actions
    assert!(res.trace.iter().any(|t| t.message.contains("[log] Reached milestone")));
}

#[test]
fn script_safety_limits_and_clear_funny_errors() {
    // Step budget prevents runaway scripts
    let engine = ScriptEngine::new().with_max_steps(20);
    let err = engine
        .run("for i in 1..1000 { set_cell(\"A\" + i, i) }")
        .unwrap_err();
    assert!(err.clear.contains("step budget"));
    assert!(!err.quip.is_empty());

    // Division by zero error
    let div_err = run_script("let x = 10 / 0").unwrap_err();
    assert!(div_err.clear.contains("Division by zero"));
    assert!(!div_err.quip.is_empty());

    // Unknown command error
    let cmd_err = run_script("launch_missiles()").unwrap_err();
    assert!(cmd_err.clear.contains("Unknown Boredroom command"));
    assert!(!cmd_err.quip.is_empty());

    // Syntax error reports line & col
    let syn_err = parse_script("let x = \n (1 + 2").unwrap_err();
    assert!(syn_err.line >= 1);
    assert!(!syn_err.quip.is_empty());
}

#[test]
fn all_builtin_starter_macros_parse_and_run_cleanly() {
    let starters = builtin_starter_macros();
    assert!(starters.len() >= 6);

    // Ensure every target app has at least one starter macro
    for app in [
        MacroTargetApp::Cellmate,
        MacroTargetApp::Typo,
        MacroTargetApp::ReplyAll,
        MacroTargetApp::CrossApp,
    ] {
        assert!(
            starters.iter().any(|m| m.target_app == app),
            "missing starter macro for {app:?}"
        );
    }

    for starter in starters {
        let res = run_script(&starter.script).unwrap_or_else(|e| {
            panic!("starter macro '{}' failed: {}", starter.name, e.full_message())
        });
        assert!(
            !res.actions.is_empty(),
            "starter macro '{}' emitted zero actions",
            starter.name
        );
        assert_eq!(res.trace.len(), res.actions.len());
    }
}

#[test]
fn inbox_rule_engine_matches_and_emits_actions() {
    let mut engine = InboxRuleEngine::with_default_rules();

    let urgent_spicy = EmailContext {
        thread_id: "thread-101".to_string(),
        sender: "vp@boredroom.co".to_string(),
        subject: "URGENT: Q4 Slide Deck".to_string(),
        body: "Per my last email, please align the chart colors.".to_string(),
        has_attachment: false,
        labels: vec![],
        is_read: false,
        is_starred: false,
    };

    let res = engine.evaluate_email(&urgent_spicy);
    assert_eq!(res.matched_rule_ids.len(), 2);
    assert!(res.actions.contains(&MacroAction::AddLabel {
        thread_id: "thread-101".to_string(),
        label: "Urgent".to_string(),
    }));
    assert!(res.actions.contains(&MacroAction::AddLabel {
        thread_id: "thread-101".to_string(),
        label: "Spicy".to_string(),
    }));

    let finance_pdf = EmailContext {
        thread_id: "thread-202".to_string(),
        sender: "finance-bot@boredroom.co".to_string(),
        subject: "Monthly Expense PDF".to_string(),
        body: "See attached spreadsheet.".to_string(),
        has_attachment: true,
        labels: vec![],
        is_read: false,
        is_starred: false,
    };
    let fin_res = engine.evaluate_email(&finance_pdf);
    assert_eq!(fin_res.matched_rule_ids, vec!["rule-attachments-finance"]);

    let newsletter = EmailContext {
        thread_id: "thread-303".to_string(),
        sender: "noreply@synergyweekly.io".to_string(),
        subject: "10 Tips for Standing Desks".to_string(),
        body: "Click here to unsubscribe anytime.".to_string(),
        has_attachment: false,
        labels: vec![],
        is_read: false,
        is_starred: false,
    };

    // Custom rule added AFTER newsletter rule shouldn't run if newsletter has stop_processing = true
    engine.add_rule(InboxRule {
        id: "rule-after-stop".to_string(),
        name: "Catch-all snooze".to_string(),
        enabled: true,
        match_mode: RuleMatchMode::All,
        conditions: vec![RuleCondition {
            field: RuleField::Subject,
            operator: RuleOperator::StartsWith,
            value: "10 Tips".to_string(),
            case_sensitive: false,
        }],
        actions: vec![RuleAction::Snooze("Next Year".to_string())],
        stop_processing: false,
    });

    let news_res = engine.evaluate_email(&newsletter);
    assert_eq!(news_res.matched_rule_ids, vec!["rule-newsletter-archive"]);
    assert!(news_res.actions.contains(&MacroAction::ArchiveThread {
        thread_id: "thread-303".to_string(),
    }));

    // Disable newsletter rule -> custom rule now triggers
    assert!(engine.set_enabled("rule-newsletter-archive", false));
    let news_res_2 = engine.evaluate_email(&newsletter);
    assert_eq!(news_res_2.matched_rule_ids, vec!["rule-after-stop"]);

    // Batch evaluation skips non-matching emails
    let boring_email = EmailContext {
        thread_id: "thread-404".to_string(),
        sender: "coworker@boredroom.co".to_string(),
        subject: "Lunch?".to_string(),
        body: "Tacos at noon?".to_string(),
        has_attachment: false,
        labels: vec![],
        is_read: false,
        is_starred: false,
    };
    let batch = engine.evaluate_batch(&[urgent_spicy, boring_email, finance_pdf]);
    assert_eq!(batch.len(), 2);
}
