use crate::apps::AppId;
use crate::settings::HumorLevel;
use serde::{Deserialize, Serialize};
use std::fmt;

/// Clear-first, funny-second error type shared across Boredroom.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BoredError {
    pub clear: String,
    pub quip: String,
}

impl BoredError {
    pub fn new(clear: impl Into<String>, quip: impl Into<String>) -> Self {
        Self {
            clear: clear.into(),
            quip: quip.into(),
        }
    }

    pub fn not_found(item: impl AsRef<str>) -> Self {
        Self::new(
            format!("Could not find '{}'.", item.as_ref()),
            "It either moved to a different folder or took an unannounced sabbatical.",
        )
    }

    pub fn storage_failed(detail: impl AsRef<str>) -> Self {
        Self::new(
            format!("Failed to persist workspace data: {}", detail.as_ref()),
            "Your browser storage declined the meeting invite.",
        )
    }

    pub fn parse_failed(detail: impl AsRef<str>) -> Self {
        Self::new(
            format!("Could not parse file content: {}", detail.as_ref()),
            "Even our Rust parser had to squint at that syntax.",
        )
    }

    pub fn invalid_input(detail: impl AsRef<str>) -> Self {
        Self::new(
            format!("Invalid input: {}", detail.as_ref()),
            "Let's circle back with values that obey the laws of physics.",
        )
    }

    pub fn import_failed(detail: impl AsRef<str>) -> Self {
        Self::new(
            format!("Import failed: {}", detail.as_ref()),
            "That archive arrived with strong 'sent from my phone' energy.",
        )
    }

    pub fn formatted(&self, humor: HumorLevel) -> String {
        format_with_humor(&self.clear, &self.quip, humor)
    }
}

impl fmt::Display for BoredError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} ({})", self.clear, self.quip)
    }
}

impl std::error::Error for BoredError {}

pub fn format_with_humor(clear: &str, quip: &str, humor: HumorLevel) -> String {
    match humor {
        HumorLevel::Full if !quip.is_empty() => format!("{clear} — {quip}"),
        _ => clear.to_string(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToastLevel {
    Info,
    Success,
    Warning,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ToastMessage {
    pub id: String,
    pub level: ToastLevel,
    pub title: String,
    pub detail: String,
    pub quip: Option<String>,
    pub timestamp_ms: i64,
}

pub const LOADING_QUIPS: &[&str] = &[
    "Aligning synergies at 60 frames per second...",
    "Compiling excuses into WebAssembly...",
    "Warming up the spreadsheet cells...",
    "Polishing the rounded corners...",
    "Rehearsing 'you're on mute'...",
    "Defragmenting the coffee budget...",
    "Converting three bullets into a Q4 strategy...",
    "Checking if this could have been an email...",
];

pub fn loading_quip(seed: usize) -> &'static str {
    LOADING_QUIPS[seed % LOADING_QUIPS.len()]
}

pub fn empty_state(app: AppId) -> (&'static str, &'static str) {
    match app {
        AppId::Typo => (
            "No document open yet",
            "Create a fresh draft now and let Future You fix the typos.",
        ),
        AppId::Cellmate => (
            "No workbook selected",
            "Start a spreadsheet and give those numbers a cozy home.",
        ),
        AppId::Slideways => (
            "Your deck is blissfully empty",
            "Add your first slide before someone asks for a 40-slide appendix.",
        ),
        AppId::ReplyAll => (
            "Inbox Zero achieved",
            "Enjoy these 14 seconds of peace before the next company-wide thread.",
        ),
        AppId::Overbook => (
            "Zero meetings scheduled",
            "A suspiciously open calendar. Enjoy it while it lasts.",
        ),
        AppId::Napkin => (
            "No notes in this notebook",
            "Jot down that billion-dollar thought before lunch erases it.",
        ),
        AppId::RedTape => (
            "No forms created yet",
            "Build a questionnaire so people can finally vote on office snacks.",
        ),
        AppId::Hoard => (
            "This folder is empty",
            "Drop files here. We promise not to ask why you have 12 versions of final_v3.",
        ),
        AppId::Squint => (
            "No PDF loaded",
            "Open a PDF from Hoard, export one from Typo, or drop one in to inspect.",
        ),
    }
}

pub const SYNERGY_PHRASES: &[&str] = &[
    "Proactive Paradigm Alignment",
    "Frictionless Deliverable Velocity",
    "Zero-Trust Snack Governance",
    "Cross-Functional Calendar Tetris",
    "Async-First Sync Strategy",
    "Actionable Synergy Runway",
];

pub fn synergy_phrase(seed: usize) -> &'static str {
    SYNERGY_PHRASES[seed % SYNERGY_PHRASES.len()]
}

pub const PANIC_REPORT_LINES: &[&str] = &[
    "QUARTERLY OPERATING REVIEW — FY26 Q4 CONSOLIDATED LEDGER [CONFIDENTIAL]",
    "========================================================================",
    "REGION        REVENUE ($M)   EBITDA (%)   VARIANCE    RUN-RATE    STATUS",
    "------------------------------------------------------------------------",
    "NA-EAST           142.80        28.4%       +4.1%       571.20    ON TRACK",
    "NA-WEST           118.45        26.9%       +2.8%       473.80    ON TRACK",
    "EMEA-NORTH         94.12        24.2%       +1.3%       376.48    REVIEW",
    "EMEA-SOUTH         67.30        22.7%       +0.9%       269.20    ON TRACK",
    "APAC-CORE          88.64        29.1%       +5.4%       354.56    EXCEED",
    "------------------------------------------------------------------------",
    "TOTAL             511.31        26.7%       +3.2%     2,045.24    NOMINAL",
    "",
    "AUDIT NOTES:",
    "  [1] Operating leverage improved 140 bps YoY following SaaS consolidation.",
    "  [2] Cloud compute amortization remains within Q4 capital envelope.",
    "  [3] Press Ctrl+Shift+B (or Esc) when the coast is clear.",
];
