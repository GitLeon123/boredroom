use crate::apps::AppId;
use crate::settings::AccentPalette;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CommandCategory {
    Navigation,
    Create,
    Appearance,
    Workspace,
    Tools,
    Fun,
}

impl CommandCategory {
    pub fn label(self) -> &'static str {
        match self {
            CommandCategory::Navigation => "Apps",
            CommandCategory::Create => "Create",
            CommandCategory::Appearance => "Appearance",
            CommandCategory::Workspace => "Workspace",
            CommandCategory::Tools => "Power Tools",
            CommandCategory::Fun => "Delight",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum CommandAction {
    GoHome,
    SwitchApp(AppId),
    CreateNewFile(AppId),
    ToggleTheme,
    ToggleDensity,
    SetAccent(AccentPalette),
    ToggleSidebar,
    TogglePowerTools,
    OpenSettings,
    OpenShortcuts,
    OpenQuickCapture,
    TogglePanicMode,
    TriggerConfetti,
    ExportWorkspaceBackup,
    LoadDemoWorkspace,
    ClearToBlank,
    OpenFile(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GlobalCommand {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub category: CommandCategory,
    pub shortcut: Option<String>,
    pub keywords: Vec<String>,
    pub action: CommandAction,
}

pub fn default_commands() -> Vec<GlobalCommand> {
    let mut cmds = vec![GlobalCommand {
        id: "nav-home".into(),
        title: "Home Launchpad".into(),
        subtitle: "Browse all applications and recent files".into(),
        category: CommandCategory::Navigation,
        shortcut: Some("Alt+0".into()),
        keywords: vec!["home".into(), "launchpad".into(), "apps".into(), "start".into()],
        action: CommandAction::GoHome,
    }];

    for app in AppId::ALL {
        cmds.push(GlobalCommand {
            id: format!("nav-{}", app.id()),
            title: format!("Open {}", app.name()),
            subtitle: app.role().to_string(),
            category: CommandCategory::Navigation,
            shortcut: Some(app.shortcut().to_string()),
            keywords: vec![
                app.id().to_string(),
                app.name().to_lowercase(),
                app.role().to_lowercase(),
            ],
            action: CommandAction::SwitchApp(app),
        });
    }

    for (app, verb) in [
        (AppId::Typo, "New Document"),
        (AppId::Cellmate, "New Spreadsheet"),
        (AppId::Slideways, "New Presentation"),
        (AppId::Napkin, "New Note"),
        (AppId::RedTape, "New Form"),
    ] {
        cmds.push(GlobalCommand {
            id: format!("create-{}", app.id()),
            title: verb.to_string(),
            subtitle: format!("Start a blank file in {}", app.name()),
            category: CommandCategory::Create,
            shortcut: None,
            keywords: vec![
                "new".to_string(),
                "create".to_string(),
                "blank".to_string(),
                app.id().to_string(),
                app.name().to_lowercase(),
                app.role().to_lowercase(),
            ],
            action: CommandAction::CreateNewFile(app),
        });
    }

    cmds.extend([
        GlobalCommand {
            id: "quick-capture".into(),
            title: "Quick Capture Note".into(),
            subtitle: "Save a fast note into Napkin".into(),
            category: CommandCategory::Create,
            shortcut: Some("Alt+N".into()),
            keywords: vec!["capture".into(), "note".into(), "jot".into(), "napkin".into()],
            action: CommandAction::OpenQuickCapture,
        },
        GlobalCommand {
            id: "toggle-theme".into(),
            title: "Toggle Light / Dark Appearance".into(),
            subtitle: "Switch between Light and Dark mode".into(),
            category: CommandCategory::Appearance,
            shortcut: Some("Ctrl+Shift+L".into()),
            keywords: vec!["theme".into(), "dark".into(), "light".into(), "mode".into()],
            action: CommandAction::ToggleTheme,
        },
        GlobalCommand {
            id: "toggle-density".into(),
            title: "Toggle Calm / Compact Density".into(),
            subtitle: "Adjust interface spacing".into(),
            category: CommandCategory::Appearance,
            shortcut: None,
            keywords: vec!["density".into(), "compact".into(), "calm".into(), "spacing".into()],
            action: CommandAction::ToggleDensity,
        },
        GlobalCommand {
            id: "toggle-power-tools".into(),
            title: "Automation Studio".into(),
            subtitle: "Run scripts and workspace macros".into(),
            category: CommandCategory::Tools,
            shortcut: Some("Ctrl+Shift+M".into()),
            keywords: vec!["macro".into(), "script".into(), "automation".into(), "power".into()],
            action: CommandAction::TogglePowerTools,
        },
        GlobalCommand {
            id: "open-settings".into(),
            title: "Settings".into(),
            subtitle: "Appearance, profile, backups, and sample data".into(),
            category: CommandCategory::Workspace,
            shortcut: Some("Ctrl+,".into()),
            keywords: vec!["settings".into(), "preferences".into(), "profile".into()],
            action: CommandAction::OpenSettings,
        },
        GlobalCommand {
            id: "open-shortcuts".into(),
            title: "Keyboard Shortcuts".into(),
            subtitle: "View navigation and editing shortcuts".into(),
            category: CommandCategory::Workspace,
            shortcut: Some("?".into()),
            keywords: vec!["shortcuts".into(), "keys".into(), "help".into(), "hotkeys".into()],
            action: CommandAction::OpenShortcuts,
        },
        GlobalCommand {
            id: "export-backup".into(),
            title: "Export Workspace Backup (ZIP)".into(),
            subtitle: "Download all local files as a portable ZIP archive".into(),
            category: CommandCategory::Workspace,
            shortcut: None,
            keywords: vec!["backup".into(), "zip".into(), "export".into(), "hoard".into()],
            action: CommandAction::ExportWorkspaceBackup,
        },
        GlobalCommand {
            id: "load-demo".into(),
            title: "Explore with Sample Files".into(),
            subtitle: "Load optional sample documents, sheets, and decks".into(),
            category: CommandCategory::Workspace,
            shortcut: None,
            keywords: vec!["sample".into(), "demo".into(), "template".into(), "example".into()],
            action: CommandAction::LoadDemoWorkspace,
        },
        GlobalCommand {
            id: "clear-blank".into(),
            title: "Clear Workspace to Blank".into(),
            subtitle: "Remove all local files and start fresh".into(),
            category: CommandCategory::Workspace,
            shortcut: None,
            keywords: vec!["clear".into(), "reset".into(), "blank".into(), "empty".into()],
            action: CommandAction::ClearToBlank,
        },
        GlobalCommand {
            id: "panic-mode".into(),
            title: "Panic Mode (Boss Screen)".into(),
            subtitle: "Switch screen to a read-only financial ledger".into(),
            category: CommandCategory::Fun,
            shortcut: Some("Ctrl+Shift+B".into()),
            keywords: vec!["boss".into(), "panic".into(), "hide".into(), "stealth".into()],
            action: CommandAction::TogglePanicMode,
        },
        GlobalCommand {
            id: "celebrate".into(),
            title: "Launch Confetti".into(),
            subtitle: "Celebrate finishing a task".into(),
            category: CommandCategory::Fun,
            shortcut: None,
            keywords: vec!["confetti".into(), "party".into(), "celebrate".into(), "fun".into()],
            action: CommandAction::TriggerConfetti,
        },
    ]);

    for accent in AccentPalette::ALL {
        cmds.push(GlobalCommand {
            id: format!("accent-{}", accent.as_attr()),
            title: format!("Accent Color: {}", accent.label()),
            subtitle: "Update primary accent tint".into(),
            category: CommandCategory::Appearance,
            shortcut: None,
            keywords: vec!["accent".into(), "color".into(), accent.as_attr().into()],
            action: CommandAction::SetAccent(accent),
        });
    }

    cmds
}

/// Filter and rank global commands by case-insensitive substring and word matching.
pub fn filter_commands(commands: &[GlobalCommand], query: &str) -> Vec<GlobalCommand> {
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return commands.to_vec();
    }

    let terms: Vec<&str> = q.split_whitespace().collect();
    let mut scored: Vec<(i32, GlobalCommand)> = commands
        .iter()
        .filter_map(|cmd| {
            let title_l = cmd.title.to_ascii_lowercase();
            let sub_l = cmd.subtitle.to_ascii_lowercase();
            let kw_joined = cmd.keywords.join(" ").to_ascii_lowercase();

            let mut score = 0i32;
            for term in &terms {
                if title_l.starts_with(term) {
                    score += 100;
                } else if title_l.contains(term) {
                    score += 60;
                } else if kw_joined.contains(term) {
                    score += 40;
                } else if sub_l.contains(term) {
                    score += 20;
                } else {
                    return None;
                }
            }
            Some((score, cmd.clone()))
        })
        .collect();

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.title.cmp(&b.1.title)));
    scored.into_iter().map(|(_, c)| c).collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShortcutEntry {
    pub keys: &'static str,
    pub description: &'static str,
    pub group: &'static str,
}

pub const DEFAULT_SHORTCUTS: &[ShortcutEntry] = &[
    ShortcutEntry {
        keys: "Ctrl/Cmd + K",
        description: "Search apps, files, and commands",
        group: "Global",
    },
    ShortcutEntry {
        keys: "Alt + 0",
        description: "Return to Home Launchpad",
        group: "Navigation",
    },
    ShortcutEntry {
        keys: "Alt + 1 .. 9",
        description: "Open Typo (1) through Squint (9)",
        group: "Navigation",
    },
    ShortcutEntry {
        keys: "Ctrl/Cmd + Shift + L",
        description: "Toggle Light / Dark appearance",
        group: "Appearance",
    },
    ShortcutEntry {
        keys: "Ctrl/Cmd + ,",
        description: "Open Settings",
        group: "Workspace",
    },
    ShortcutEntry {
        keys: "Ctrl/Cmd + Shift + M",
        description: "Toggle Automation Studio",
        group: "Workspace",
    },
    ShortcutEntry {
        keys: "Alt + N",
        description: "Quick Capture note to Napkin",
        group: "Workspace",
    },
    ShortcutEntry {
        keys: "?",
        description: "Show Keyboard Shortcuts",
        group: "Global",
    },
    ShortcutEntry {
        keys: "Ctrl/Cmd + Shift + B",
        description: "Toggle Panic Mode ledger",
        group: "Extras",
    },
    ShortcutEntry {
        keys: "Esc",
        description: "Close popover, modal, or menu",
        group: "Global",
    },
];

pub fn default_shortcuts() -> &'static [ShortcutEntry] {
    DEFAULT_SHORTCUTS
}
