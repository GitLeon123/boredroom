use crate::actions::MacroTargetApp;
use serde::{Deserialize, Serialize};

/// A ready-to-run built-in starter macro shipped with Boredroom.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StarterMacro {
    pub id: String,
    pub name: String,
    pub target_app: MacroTargetApp,
    pub description: String,
    pub humor_note: String,
    pub script: String,
}

/// Built-in starter macros spanning Cellmate, Typo, ReplyAll, and Cross-App workflows.
pub fn builtin_starter_macros() -> Vec<StarterMacro> {
    vec![
        StarterMacro {
            id: "exec-summary-formatter".to_string(),
            name: "Executive Summary Formatter".to_string(),
            target_app: MacroTargetApp::Cellmate,
            description: "Styles headers A1:F1, adds row totals for rows 2-6, adds a grand total in row 7, and applies currency formatting.".to_string(),
            humor_note: "Makes any spreadsheet look 40% more board-ready in 0.2 seconds.".to_string(),
            script: r##"// Executive Summary Formatter
// Style header row
format_range("A1:F1", bold=true, align="center", bg="#e8f0fe")

// Add row totals across B..E into column F
for row in 2..=6 {
    let target = "F" + row
    let formula = "=SUM(B" + row + ":E" + row + ")"
    set_formula(target, formula)
}

// Add totals row at row 7
set_cell("A7", "Total")
autosum_col("B2:B6", "B7")
autosum_col("C2:C6", "C7")
autosum_col("D2:D6", "D7")
autosum_col("E2:E6", "E7")
autosum_col("F2:F6", "F7")

format_range("B2:F7", align="right", num_fmt="$#,##0.00")
format_range("A7:F7", bold=true, bg="#f1f5f9")
show_toast("Executive Summary Formatted", "Headers, totals, and currency formatting applied.", level="success", quip="Finance will only ask three follow-up questions instead of twelve.")"##.to_string(),
        },
        StarterMacro {
            id: "highlight-over-budget".to_string(),
            name: "Highlight Over-Budget Cells".to_string(),
            target_app: MacroTargetApp::Cellmate,
            description: "Flags every numeric cell in B2:F10 exceeding $5,000 in soft rose and warns the owner.".to_string(),
            humor_note: "Automatically locates the artisanal espresso line item.".to_string(),
            script: r##"// Highlight Over-Budget Cells
let budget_cap = 5000
highlight_above("B2:F10", budget_cap, bg="#fde8e8")
format_range("A1:F1", bold=true)
show_toast("Budget Audit Complete", "Highlighted values above $" + budget_cap + " in B2:F10.", level="warning", quip="Somebody is getting a 'quick sync' invite from Procurement.")"##.to_string(),
        },
        StarterMacro {
            id: "meeting-notes-starter".to_string(),
            name: "Meeting Notes Starter".to_string(),
            target_app: MacroTargetApp::Typo,
            description: "Inserts a structured meeting template, pre-populated action checklist, cleans whitespace, and appends a word count.".to_string(),
            humor_note: "Guarantees at least one person looks organized on camera.".to_string(),
            script: r#"// Meeting Notes Starter
insert_meeting_template("Weekly Alignment Sync", ["Alex (Product)", "Sam (Eng)", "Jordan (Design)"])
insert_heading(2, "Decisions & Next Steps")
insert_checklist([
    "Confirm Q4 launch scope",
    "Share updated Cellmate forecast in Hoard",
    "Cancel at least one recurring meeting this week"
])
clean_whitespace()
append_word_count_summary()
show_toast("Meeting Notes Ready", "Template and action checklist inserted.", level="success", quip="Could this meeting have been an email? Statistically, yes.")"#.to_string(),
        },
        StarterMacro {
            id: "jargon-detox-cleanup".to_string(),
            name: "Document Polish & Jargon Detox".to_string(),
            target_app: MacroTargetApp::Typo,
            description: "Replaces tired corporate buzzwords with plain English, cleans stray spaces, and adds a word count.".to_string(),
            humor_note: "Translates 'circle back' into actual human speech.".to_string(),
            script: r#"// Document Polish & Jargon Detox
replace_text("synergize", "work together", case_sensitive=false)
replace_text("circle back", "follow up", case_sensitive=false)
replace_text("boil the ocean", "overcomplicate this", case_sensitive=false)
replace_text("low-hanging fruit", "quick wins", case_sensitive=false)
clean_whitespace()
append_word_count_summary()
show_toast("Jargon Detox Complete", "Cleaned buzzwords and extra whitespace.", level="info", quip="Your readers' blood pressure just dropped 15 points.")"#.to_string(),
        },
        StarterMacro {
            id: "auto-triage-urgent".to_string(),
            name: "Auto-Triage 'Urgent' Emails".to_string(),
            target_app: MacroTargetApp::ReplyAll,
            description: "Tags and stars urgent escalations while politely snoozing low-priority 'quick question' threads.".to_string(),
            humor_note: "Because if everything is URGENT, nothing is.".to_string(),
            script: r#"// Auto-Triage 'Urgent' Emails
let urgent_threads = ["thread-urgent-1", "thread-urgent-2"]
for tid in urgent_threads {
    add_label(tid, "Urgent")
    star_thread(tid, starred=true)
}
snooze_thread("thread-quick-q", "Tomorrow 9:00 AM")
mark_read("thread-newsletter", read=true)
archive_thread("thread-newsletter")
show_toast("Inbox Triaged", "Starred urgent items and tidied distractions.", level="success", quip="Inbox Zero remains a myth, but Inbox Twelve is achievable.")"#.to_string(),
        },
        StarterMacro {
            id: "friday-victory".to_string(),
            name: "Friday Victory Celebration".to_string(),
            target_app: MacroTargetApp::CrossApp,
            description: "Fires the confetti cannon, generates a Friday Wins summary doc in Typo, and celebrates shipping.".to_string(),
            humor_note: "Mandatory morale booster approved by the Fun Committee.".to_string(),
            script: r#"// Friday Victory Celebration
trigger_confetti()
create_doc("Friday Wins Summary", "Shipped features cleanly, survived all overlapping Tuesday meetings, and avoided clicking Reply All once.")
show_toast("Happy Friday!", "Created your Friday Wins Summary and launched confetti.", level="success", quip="Please close your laptop before someone schedules a 4:55 PM sync.")"#.to_string(),
        },
    ]
}
