use crate::actions::MacroAction;
use serde::{Deserialize, Serialize};

/// Records user UI actions across Boredroom apps and converts them into editable Boredroom Script.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct MacroRecorder {
    name: String,
    recording: bool,
    actions: Vec<MacroAction>,
}

impl MacroRecorder {
    pub fn new(name: impl Into<String>) -> Self {
        Self {
            name: name.into(),
            recording: false,
            actions: Vec::new(),
        }
    }

    pub fn name(&self) -> &str {
        if self.name.is_empty() {
            "Untitled Macro"
        } else {
            &self.name
        }
    }

    pub fn set_name(&mut self, name: impl Into<String>) {
        self.name = name.into();
    }

    pub fn start(&mut self) {
        self.recording = true;
    }

    pub fn stop(&mut self) {
        self.recording = false;
    }

    pub fn is_recording(&self) -> bool {
        self.recording
    }

    /// Record an action if the recorder is currently active. Returns `true` if recorded.
    pub fn record(&mut self, action: MacroAction) -> bool {
        if !self.recording {
            return false;
        }
        self.actions.push(action);
        true
    }

    /// Append an action unconditionally (even if recording is paused).
    pub fn record_force(&mut self, action: MacroAction) {
        self.actions.push(action);
    }

    pub fn undo_last(&mut self) -> Option<MacroAction> {
        self.actions.pop()
    }

    pub fn clear(&mut self) {
        self.actions.clear();
    }

    pub fn actions(&self) -> &[MacroAction] {
        &self.actions
    }

    pub fn len(&self) -> usize {
        self.actions.len()
    }

    pub fn is_empty(&self) -> bool {
        self.actions.is_empty()
    }

    /// Emit human-readable Boredroom Script that round-trips cleanly through `run_script`.
    pub fn to_script(&self) -> String {
        let mut lines = Vec::with_capacity(self.actions.len() + 3);
        lines.push(format!("// Recorded Macro: {}", self.name()));
        lines.push(format!("// {} recorded step(s)", self.actions.len()));
        if self.actions.is_empty() {
            lines.push("// (No actions recorded yet — start recording and click around!)".to_string());
        } else {
            for action in &self.actions {
                lines.push(action.to_script_line());
            }
        }
        lines.join("\n")
    }
}
