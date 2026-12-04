use crate::apps::AppId;
use crate::humor::ToastLevel;
use serde::{Deserialize, Serialize};

/// Cross-app navigation and handoff events routed through the shared workspace bus.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum CrossAppEvent {
    SwitchApp(AppId),
    OpenFile(String),
    OpenInTypo {
        title: String,
        blocks_json: String,
    },
    OpenInCellmate {
        title: String,
        csv_or_rows: String,
    },
    OpenInSlideways {
        title: String,
        slides_json: String,
    },
    OpenInSquint {
        title: String,
        pdf_bytes_base64: String,
        source_file_id: Option<String>,
    },
    ScheduleFromEmail {
        subject: String,
        attendees: Vec<String>,
        notes: String,
    },
    CreateNoteFromSelection {
        title: String,
        body: String,
        tag: String,
    },
    ComposeEmail {
        to: Vec<String>,
        subject: String,
        body: String,
    },
    TriggerConfetti,
    TogglePanicMode,
    ShowToast {
        level: ToastLevel,
        title: String,
        detail: String,
        quip: Option<String>,
    },
    MacroTriggered {
        label: String,
        script: String,
    },
}

/// Monotonically sequenced wrapper so two identical events are both observed cleanly.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppHandoff {
    pub seq: u64,
    pub event: CrossAppEvent,
}
