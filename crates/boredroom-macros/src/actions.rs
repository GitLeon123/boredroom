use serde::{Deserialize, Serialize};
use std::fmt;

/// Target Boredroom application for a macro action or starter macro.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum MacroTargetApp {
    Cellmate,
    Typo,
    ReplyAll,
    CrossApp,
}

impl MacroTargetApp {
    pub const fn label(self) -> &'static str {
        match self {
            Self::Cellmate => "Cellmate",
            Self::Typo => "Typo",
            Self::ReplyAll => "ReplyAll",
            Self::CrossApp => "Cross-App",
        }
    }
}

/// Cell horizontal text alignment for Cellmate formatting actions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum TextAlign {
    Left,
    Center,
    Right,
}

impl TextAlign {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Left => "left",
            Self::Center => "center",
            Self::Right => "right",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "left" => Some(Self::Left),
            "center" | "centre" => Some(Self::Center),
            "right" => Some(Self::Right),
            _ => None,
        }
    }
}

/// Notification severity for `ShowToast`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
pub enum ToastLevel {
    #[default]
    Info,
    Success,
    Warning,
    Error,
}

impl ToastLevel {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Info => "info",
            Self::Success => "success",
            Self::Warning => "warning",
            Self::Error => "error",
        }
    }

    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "info" => Some(Self::Info),
            "success" | "ok" => Some(Self::Success),
            "warning" | "warn" => Some(Self::Warning),
            "error" | "err" => Some(Self::Error),
            _ => None,
        }
    }
}

/// Recordable, serializable, and replayable automation actions across Boredroom.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum MacroAction {
    // --- Cellmate ---
    SetCell {
        cell: String,
        value: String,
    },
    SetFormula {
        cell: String,
        formula: String,
    },
    FormatRange {
        range: String,
        bold: Option<bool>,
        align: Option<TextAlign>,
        bg: Option<String>,
        num_fmt: Option<String>,
    },
    SortRange {
        range: String,
        column: usize,
        ascending: bool,
    },
    FillDown {
        range: String,
    },
    AutoSumRow {
        range: String,
        target_cell: String,
    },
    AutoSumCol {
        range: String,
        target_cell: String,
    },
    HighlightAboveThreshold {
        range: String,
        threshold: f64,
        bg: String,
    },
    InsertRow {
        index: usize,
    },
    InsertCol {
        index: usize,
    },

    // --- Typo ---
    InsertHeading {
        level: u8,
        text: String,
    },
    InsertParagraph {
        text: String,
    },
    InsertChecklist {
        items: Vec<String>,
    },
    InsertMeetingTemplate {
        title: String,
        attendees: Vec<String>,
    },
    ReplaceText {
        find: String,
        replace: String,
        case_sensitive: bool,
    },
    CleanWhitespace,
    AppendWordCountSummary,

    // --- ReplyAll ---
    AddLabel {
        thread_id: String,
        label: String,
    },
    StarThread {
        thread_id: String,
        starred: bool,
    },
    ArchiveThread {
        thread_id: String,
    },
    MarkRead {
        thread_id: String,
        read: bool,
    },
    SnoozeThread {
        thread_id: String,
        until: String,
    },

    // --- Cross-App ---
    CreateDocFromText {
        title: String,
        text: String,
    },
    CreateSheetFromCsv {
        title: String,
        csv: String,
    },
    TriggerConfetti,
    ShowToast {
        level: ToastLevel,
        title: String,
        detail: String,
        quip: Option<String>,
    },
}

impl MacroAction {
    pub const fn target_app(&self) -> MacroTargetApp {
        match self {
            Self::SetCell { .. }
            | Self::SetFormula { .. }
            | Self::FormatRange { .. }
            | Self::SortRange { .. }
            | Self::FillDown { .. }
            | Self::AutoSumRow { .. }
            | Self::AutoSumCol { .. }
            | Self::HighlightAboveThreshold { .. }
            | Self::InsertRow { .. }
            | Self::InsertCol { .. } => MacroTargetApp::Cellmate,

            Self::InsertHeading { .. }
            | Self::InsertParagraph { .. }
            | Self::InsertChecklist { .. }
            | Self::InsertMeetingTemplate { .. }
            | Self::ReplaceText { .. }
            | Self::CleanWhitespace
            | Self::AppendWordCountSummary => MacroTargetApp::Typo,

            Self::AddLabel { .. }
            | Self::StarThread { .. }
            | Self::ArchiveThread { .. }
            | Self::MarkRead { .. }
            | Self::SnoozeThread { .. } => MacroTargetApp::ReplyAll,

            Self::CreateDocFromText { .. }
            | Self::CreateSheetFromCsv { .. }
            | Self::TriggerConfetti
            | Self::ShowToast { .. } => MacroTargetApp::CrossApp,
        }
    }

    /// Render this action as a valid, human-readable Boredroom Script statement.
    pub fn to_script_line(&self) -> String {
        match self {
            Self::SetCell { cell, value } => {
                format!("set_cell({}, {})", quote(cell), quote(value))
            }
            Self::SetFormula { cell, formula } => {
                format!("set_formula({}, {})", quote(cell), quote(formula))
            }
            Self::FormatRange {
                range,
                bold,
                align,
                bg,
                num_fmt,
            } => {
                let mut args = vec![quote(range)];
                if let Some(b) = bold {
                    args.push(format!("bold={b}"));
                }
                if let Some(a) = align {
                    args.push(format!("align={}", quote(a.as_str())));
                }
                if let Some(c) = bg {
                    args.push(format!("bg={}", quote(c)));
                }
                if let Some(f) = num_fmt {
                    args.push(format!("num_fmt={}", quote(f)));
                }
                format!("format_range({})", args.join(", "))
            }
            Self::SortRange {
                range,
                column,
                ascending,
            } => format!(
                "sort_range({}, column={}, ascending={})",
                quote(range),
                column,
                ascending
            ),
            Self::FillDown { range } => format!("fill_down({})", quote(range)),
            Self::AutoSumRow { range, target_cell } => {
                if target_cell.is_empty() {
                    format!("autosum_row({})", quote(range))
                } else {
                    format!("autosum_row({}, {})", quote(range), quote(target_cell))
                }
            }
            Self::AutoSumCol { range, target_cell } => {
                if target_cell.is_empty() {
                    format!("autosum_col({})", quote(range))
                } else {
                    format!("autosum_col({}, {})", quote(range), quote(target_cell))
                }
            }
            Self::HighlightAboveThreshold {
                range,
                threshold,
                bg,
            } => format!(
                "highlight_above({}, {}, bg={})",
                quote(range),
                format_num(*threshold),
                quote(bg)
            ),
            Self::InsertRow { index } => format!("insert_row({index})"),
            Self::InsertCol { index } => format!("insert_col({index})"),

            Self::InsertHeading { level, text } => {
                format!("insert_heading({level}, {})", quote(text))
            }
            Self::InsertParagraph { text } => format!("insert_paragraph({})", quote(text)),
            Self::InsertChecklist { items } => {
                let list = items
                    .iter()
                    .map(|s| quote(s))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("insert_checklist([{list}])")
            }
            Self::InsertMeetingTemplate { title, attendees } => {
                let list = attendees
                    .iter()
                    .map(|s| quote(s))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("insert_meeting_template({}, [{list}])", quote(title))
            }
            Self::ReplaceText {
                find,
                replace,
                case_sensitive,
            } => format!(
                "replace_text({}, {}, case_sensitive={})",
                quote(find),
                quote(replace),
                case_sensitive
            ),
            Self::CleanWhitespace => "clean_whitespace()".to_string(),
            Self::AppendWordCountSummary => "append_word_count_summary()".to_string(),

            Self::AddLabel { thread_id, label } => {
                format!("add_label({}, {})", quote(thread_id), quote(label))
            }
            Self::StarThread { thread_id, starred } => {
                format!("star_thread({}, starred={})", quote(thread_id), starred)
            }
            Self::ArchiveThread { thread_id } => {
                format!("archive_thread({})", quote(thread_id))
            }
            Self::MarkRead { thread_id, read } => {
                format!("mark_read({}, read={})", quote(thread_id), read)
            }
            Self::SnoozeThread { thread_id, until } => {
                format!("snooze_thread({}, {})", quote(thread_id), quote(until))
            }

            Self::CreateDocFromText { title, text } => {
                format!("create_doc({}, {})", quote(title), quote(text))
            }
            Self::CreateSheetFromCsv { title, csv } => {
                format!("create_sheet_csv({}, {})", quote(title), quote(csv))
            }
            Self::TriggerConfetti => "trigger_confetti()".to_string(),
            Self::ShowToast {
                level,
                title,
                detail,
                quip,
            } => {
                let mut args = vec![
                    quote(title),
                    quote(detail),
                    format!("level={}", quote(level.as_str())),
                ];
                if let Some(q) = quip {
                    args.push(format!("quip={}", quote(q)));
                }
                format!("show_toast({})", args.join(", "))
            }
        }
    }

    /// One-line human-readable description for execution traces and macro panels.
    pub fn describe(&self) -> String {
        match self {
            Self::SetCell { cell, value } => format!("Set {cell} = \"{value}\""),
            Self::SetFormula { cell, formula } => format!("Set formula {cell} = {formula}"),
            Self::FormatRange { range, .. } => format!("Format range {range}"),
            Self::SortRange {
                range,
                column,
                ascending,
            } => format!(
                "Sort {range} by col {} ({})",
                column,
                if *ascending { "asc" } else { "desc" }
            ),
            Self::FillDown { range } => format!("Fill down across {range}"),
            Self::AutoSumRow { range, target_cell } => {
                format!("AutoSum row {range} -> {target_cell}")
            }
            Self::AutoSumCol { range, target_cell } => {
                format!("AutoSum column {range} -> {target_cell}")
            }
            Self::HighlightAboveThreshold {
                range,
                threshold,
                bg,
            } => format!("Highlight {range} > {threshold} ({bg})"),
            Self::InsertRow { index } => format!("Insert row at index {index}"),
            Self::InsertCol { index } => format!("Insert column at index {index}"),
            Self::InsertHeading { level, text } => format!("Insert H{level}: \"{text}\""),
            Self::InsertParagraph { text } => {
                let preview: String = text.chars().take(48).collect();
                format!("Insert paragraph: \"{preview}\"")
            }
            Self::InsertChecklist { items } => {
                format!("Insert checklist ({} items)", items.len())
            }
            Self::InsertMeetingTemplate { title, attendees } => format!(
                "Insert meeting template \"{title}\" ({} attendees)",
                attendees.len()
            ),
            Self::ReplaceText { find, replace, .. } => {
                format!("Replace \"{find}\" -> \"{replace}\"")
            }
            Self::CleanWhitespace => "Clean extra whitespace in document".to_string(),
            Self::AppendWordCountSummary => "Append word count summary".to_string(),
            Self::AddLabel { thread_id, label } => {
                format!("Label thread {thread_id} with \"{label}\"")
            }
            Self::StarThread { thread_id, starred } => format!(
                "{} thread {thread_id}",
                if *starred { "Star" } else { "Unstar" }
            ),
            Self::ArchiveThread { thread_id } => format!("Archive thread {thread_id}"),
            Self::MarkRead { thread_id, read } => format!(
                "Mark thread {thread_id} as {}",
                if *read { "read" } else { "unread" }
            ),
            Self::SnoozeThread { thread_id, until } => {
                format!("Snooze thread {thread_id} until {until}")
            }
            Self::CreateDocFromText { title, .. } => format!("Create Typo doc \"{title}\""),
            Self::CreateSheetFromCsv { title, .. } => format!("Create Cellmate sheet \"{title}\""),
            Self::TriggerConfetti => "Launch Boredroom confetti cannon".to_string(),
            Self::ShowToast { title, .. } => format!("Show toast \"{title}\""),
        }
    }
}

impl fmt::Display for MacroAction {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.describe())
    }
}

pub fn quote(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn format_num(n: f64) -> String {
    if n.fract().abs() < 1e-12 && n.abs() < 1e15 {
        format!("{}", n.round() as i64)
    } else {
        format!("{n}")
    }
}
