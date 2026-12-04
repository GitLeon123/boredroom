//! Core shared domain types, settings, commands, humor, and serializable data models for Boredroom.

pub mod apps;
pub mod commands;
pub mod events;
pub mod humor;
pub mod models;
pub mod settings;

pub use apps::{AppId, AppMeta, WorkspaceRoute, SUITE_NAME, SUITE_TAGLINE};
pub use commands::{
    default_commands, default_shortcuts, filter_commands, CommandAction, CommandCategory,
    GlobalCommand, ShortcutEntry, DEFAULT_SHORTCUTS,
};
pub use events::{AppHandoff, CrossAppEvent};
pub use humor::{
    empty_state, format_with_humor, loading_quip, synergy_phrase, BoredError, ToastLevel,
    ToastMessage, LOADING_QUIPS, PANIC_REPORT_LINES, SYNERGY_PHRASES,
};
pub use models::*;
pub use settings::{AccentPalette, Density, HumorLevel, ThemeMode, UserSettings};

/// Generate a fresh unique string identifier (UUID v4).
pub fn new_id(prefix: &str) -> String {
    let raw = uuid::Uuid::new_v4().to_string();
    let short = &raw[..8];
    if prefix.is_empty() {
        raw
    } else {
        format!("{prefix}_{short}")
    }
}

/// Current ISO-8601 UTC timestamp string.
pub fn now_iso() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

/// Current UTC epoch milliseconds.
pub fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_nine_apps_have_distinct_ids_and_shortcuts() {
        let mut ids = std::collections::HashSet::new();
        let mut shortcuts = std::collections::HashSet::new();
        for (idx, app) in AppId::ALL.iter().enumerate() {
            assert_eq!(app.index(), idx);
            assert!(ids.insert(app.id()));
            assert!(shortcuts.insert(app.shortcut()));
            assert_eq!(AppId::from_id(app.id()), Some(*app));
            assert!(!app.tagline().is_empty());
        }
        assert_eq!(ids.len(), 9);
        assert_eq!(AppId::from_digit('1'), Some(AppId::Typo));
        assert_eq!(AppId::from_digit('9'), Some(AppId::Squint));
        assert_eq!(AppId::from_digit('0'), None);
    }

    #[test]
    fn error_formatting_respects_humor_level() {
        let err = BoredError::not_found("Q4_Budget.cell.json");
        let full = err.formatted(HumorLevel::Full);
        let subtle = err.formatted(HumorLevel::Subtle);
        assert!(full.contains("Could not find 'Q4_Budget.cell.json'"));
        assert!(full.contains("sabbatical"));
        assert_eq!(subtle, err.clear);
        assert!(!subtle.contains("sabbatical"));
    }

    #[test]
    fn command_palette_filtering_ranks_prefix_matches_first() {
        let cmds = default_commands();
        let results = filter_commands(&cmds, "typo");
        assert!(!results.is_empty());
        assert!(results.iter().any(|c| c.id == "nav-typo"));

        let panic = filter_commands(&cmds, "boss");
        assert_eq!(panic.len(), 1);
        assert_eq!(panic[0].action, CommandAction::TogglePanicMode);
    }

    #[test]
    fn route_hash_parsing_and_display_name_cleanup() {
        assert_eq!(WorkspaceRoute::parse_hash(""), WorkspaceRoute::Home);
        assert_eq!(WorkspaceRoute::parse_hash("#/"), WorkspaceRoute::Home);
        assert_eq!(
            WorkspaceRoute::parse_hash("#/typo"),
            WorkspaceRoute::App {
                app: AppId::Typo,
                file_id: None,
            }
        );
        assert_eq!(
            WorkspaceRoute::parse_hash("#/cellmate/cell_abc123"),
            WorkspaceRoute::App {
                app: AppId::Cellmate,
                file_id: Some("cell_abc123".into()),
            }
        );
        assert_eq!(
            WorkspaceRoute::App {
                app: AppId::Slideways,
                file_id: Some("deck_1".into()),
            }
            .to_hash(),
            "#/slideways/deck_1"
        );
        assert_eq!(
            clean_display_name("Q4 Budget.cell.json"),
            "Q4 Budget"
        );
        assert_eq!(
            clean_display_name("Untitled document"),
            "Untitled document"
        );
    }

    #[test]
    fn settings_roundtrip_json() {
        let settings = UserSettings {
            theme: ThemeMode::Dark,
            density: Density::Compact,
            accent: AccentPalette::Sage,
            humor: HumorLevel::Subtle,
            sidebar_collapsed: true,
            ..Default::default()
        };
        let json = serde_json::to_string(&settings).unwrap();
        let decoded: UserSettings = serde_json::from_str(&json).unwrap();
        assert_eq!(settings, decoded);
    }
}
