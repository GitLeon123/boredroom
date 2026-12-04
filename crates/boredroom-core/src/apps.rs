use serde::{Deserialize, Serialize};

/// All nine first-party applications in the Boredroom suite.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AppId {
    Typo,
    Cellmate,
    Slideways,
    ReplyAll,
    Overbook,
    Napkin,
    RedTape,
    Hoard,
    Squint,
}

impl AppId {
    pub const ALL: [AppId; 9] = [
        AppId::Typo,
        AppId::Cellmate,
        AppId::Slideways,
        AppId::ReplyAll,
        AppId::Overbook,
        AppId::Napkin,
        AppId::RedTape,
        AppId::Hoard,
        AppId::Squint,
    ];

    pub fn id(self) -> &'static str {
        match self {
            AppId::Typo => "typo",
            AppId::Cellmate => "cellmate",
            AppId::Slideways => "slideways",
            AppId::ReplyAll => "replyall",
            AppId::Overbook => "overbook",
            AppId::Napkin => "napkin",
            AppId::RedTape => "redtape",
            AppId::Hoard => "hoard",
            AppId::Squint => "squint",
        }
    }

    pub fn from_id(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "typo" | "docs" | "documents" => Some(AppId::Typo),
            "cellmate" | "sheets" | "spreadsheets" => Some(AppId::Cellmate),
            "slideways" | "slides" | "presentations" => Some(AppId::Slideways),
            "replyall" | "mail" | "email" => Some(AppId::ReplyAll),
            "overbook" | "calendar" => Some(AppId::Overbook),
            "napkin" | "notes" => Some(AppId::Napkin),
            "redtape" | "forms" => Some(AppId::RedTape),
            "hoard" | "files" | "drive" | "storage" => Some(AppId::Hoard),
            "squint" | "pdf" => Some(AppId::Squint),
            _ => None,
        }
    }

    pub fn from_digit(ch: char) -> Option<Self> {
        match ch {
            '1' => Some(AppId::Typo),
            '2' => Some(AppId::Cellmate),
            '3' => Some(AppId::Slideways),
            '4' => Some(AppId::ReplyAll),
            '5' => Some(AppId::Overbook),
            '6' => Some(AppId::Napkin),
            '7' => Some(AppId::RedTape),
            '8' => Some(AppId::Hoard),
            '9' => Some(AppId::Squint),
            _ => None,
        }
    }

    pub fn index(self) -> usize {
        match self {
            AppId::Typo => 0,
            AppId::Cellmate => 1,
            AppId::Slideways => 2,
            AppId::ReplyAll => 3,
            AppId::Overbook => 4,
            AppId::Napkin => 5,
            AppId::RedTape => 6,
            AppId::Hoard => 7,
            AppId::Squint => 8,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            AppId::Typo => "Typo",
            AppId::Cellmate => "Cellmate",
            AppId::Slideways => "Slideways",
            AppId::ReplyAll => "ReplyAll",
            AppId::Overbook => "Overbook",
            AppId::Napkin => "Napkin",
            AppId::RedTape => "RedTape",
            AppId::Hoard => "Hoard",
            AppId::Squint => "Squint",
        }
    }

    pub fn role(self) -> &'static str {
        match self {
            AppId::Typo => "Documents",
            AppId::Cellmate => "Spreadsheets",
            AppId::Slideways => "Presentations",
            AppId::ReplyAll => "Email",
            AppId::Overbook => "Calendar",
            AppId::Napkin => "Notes",
            AppId::RedTape => "Forms",
            AppId::Hoard => "File Storage",
            AppId::Squint => "PDF Viewer",
        }
    }

    pub fn tagline(self) -> &'static str {
        match self {
            AppId::Typo => "Draft first, apologize later.",
            AppId::Cellmate => "You're doing time with these cells anyway.",
            AppId::Slideways => "Turn three bullet points into a 45-minute epic.",
            AppId::ReplyAll => "One accidental click away from an HR meeting.",
            AppId::Overbook => "Why attend one meeting at 2 PM when you can attend three?",
            AppId::Napkin => "Where half-baked genius survives past lunch.",
            AppId::RedTape => "Mandatory questionnaires, now with soothing rounded corners.",
            AppId::Hoard => "Save everything. Delete nothing. We won't judge.",
            AppId::Squint => "Pinch, zoom, and pretend you read page 47.",
        }
    }

    pub fn icon_name(self) -> &'static str {
        match self {
            AppId::Typo => "file-text",
            AppId::Cellmate => "table",
            AppId::Slideways => "presentation",
            AppId::ReplyAll => "mail",
            AppId::Overbook => "calendar",
            AppId::Napkin => "sticky-note",
            AppId::RedTape => "clipboard-list",
            AppId::Hoard => "folder-archive",
            AppId::Squint => "file-search",
        }
    }

    pub fn glyph(self) -> &'static str {
        match self {
            AppId::Typo => "T",
            AppId::Cellmate => "C",
            AppId::Slideways => "S",
            AppId::ReplyAll => "@",
            AppId::Overbook => "O",
            AppId::Napkin => "N",
            AppId::RedTape => "R",
            AppId::Hoard => "H",
            AppId::Squint => "P",
        }
    }

    pub fn accent_color(self) -> &'static str {
        match self {
            AppId::Typo => "#0071E3",
            AppId::Cellmate => "#1D9A6C",
            AppId::Slideways => "#D97706",
            AppId::ReplyAll => "#4F46E5",
            AppId::Overbook => "#0284C7",
            AppId::Napkin => "#CA8A04",
            AppId::RedTape => "#BE185D",
            AppId::Hoard => "#52525B",
            AppId::Squint => "#DC2626",
        }
    }

    pub fn hash_route(self) -> String {
        format!("#/{}", self.id())
    }

    pub fn file_hash_route(self, file_id: &str) -> String {
        format!("#/{}/{}", self.id(), file_id)
    }

    pub fn blank_file_title(self) -> &'static str {
        match self {
            AppId::Typo => "Untitled document",
            AppId::Cellmate => "Untitled spreadsheet",
            AppId::Slideways => "Untitled presentation",
            AppId::ReplyAll => "Mailbox",
            AppId::Overbook => "Calendar",
            AppId::Napkin => "Untitled note",
            AppId::RedTape => "Untitled form",
            AppId::Hoard => "Untitled file",
            AppId::Squint => "Untitled PDF",
        }
    }

    pub fn default_folder(self) -> &'static str {
        match self {
            AppId::Typo => "/Documents",
            AppId::Cellmate => "/Spreadsheets",
            AppId::Slideways => "/Presentations",
            AppId::ReplyAll => "/Workspace",
            AppId::Overbook => "/Workspace",
            AppId::Napkin => "/Notes",
            AppId::RedTape => "/Forms",
            AppId::Hoard => "/Uploads",
            AppId::Squint => "/PDFs",
        }
    }

    pub fn shortcut(self) -> &'static str {
        match self {
            AppId::Typo => "Alt+1",
            AppId::Cellmate => "Alt+2",
            AppId::Slideways => "Alt+3",
            AppId::ReplyAll => "Alt+4",
            AppId::Overbook => "Alt+5",
            AppId::Napkin => "Alt+6",
            AppId::RedTape => "Alt+7",
            AppId::Hoard => "Alt+8",
            AppId::Squint => "Alt+9",
        }
    }

    pub fn default_extension(self) -> &'static str {
        match self {
            AppId::Typo => "typo.json",
            AppId::Cellmate => "cell.json",
            AppId::Slideways => "deck.json",
            AppId::ReplyAll => "mail.json",
            AppId::Overbook => "cal.json",
            AppId::Napkin => "napkin.json",
            AppId::RedTape => "form.json",
            AppId::Hoard => "bin",
            AppId::Squint => "pdf",
        }
    }

    pub fn mime_type(self) -> &'static str {
        match self {
            AppId::Typo => "application/vnd.boredroom.typo+json",
            AppId::Cellmate => "application/vnd.boredroom.cellmate+json",
            AppId::Slideways => "application/vnd.boredroom.slideways+json",
            AppId::ReplyAll => "application/vnd.boredroom.replyall+json",
            AppId::Overbook => "application/vnd.boredroom.overbook+json",
            AppId::Napkin => "application/vnd.boredroom.napkin+json",
            AppId::RedTape => "application/vnd.boredroom.redtape+json",
            AppId::Hoard => "application/octet-stream",
            AppId::Squint => "application/pdf",
        }
    }

    pub fn meta(self) -> AppMeta {
        AppMeta {
            id: self,
            name: self.name(),
            role: self.role(),
            tagline: self.tagline(),
            icon_name: self.icon_name(),
            accent_color: self.accent_color(),
            shortcut: self.shortcut(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppMeta {
    pub id: AppId,
    pub name: &'static str,
    pub role: &'static str,
    pub tagline: &'static str,
    pub icon_name: &'static str,
    pub accent_color: &'static str,
    pub shortcut: &'static str,
}

pub const SUITE_NAME: &str = "Boredroom";
pub const SUITE_TAGLINE: &str = "Calm, local-first productivity apps.";

/// Top-level hash route for independent multi-app navigation (`#/` or `#/<app>` or `#/<app>/<file_id>`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum WorkspaceRoute {
    #[default]
    Home,
    App {
        app: AppId,
        file_id: Option<String>,
    },
}

impl WorkspaceRoute {
    pub fn parse_hash(hash: &str) -> Self {
        let trimmed = hash.trim().trim_start_matches('#').trim_start_matches('/');
        if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("home") {
            return Self::Home;
        }
        let mut parts = trimmed.splitn(2, '/');
        let app_seg = parts.next().unwrap_or_default();
        let Some(app) = AppId::from_id(app_seg) else {
            return Self::Home;
        };
        let file_id = parts
            .next()
            .map(|s| s.trim_matches('/').trim().to_string())
            .filter(|s| !s.is_empty());
        Self::App { app, file_id }
    }

    pub fn to_hash(&self) -> String {
        match self {
            Self::Home => "#/".to_string(),
            Self::App { app, file_id: None } => format!("#/{}", app.id()),
            Self::App {
                app,
                file_id: Some(id),
            } => format!("#/{}/{}", app.id(), id),
        }
    }

    pub fn app(&self) -> Option<AppId> {
        match self {
            Self::Home => None,
            Self::App { app, .. } => Some(*app),
        }
    }

    pub fn file_id(&self) -> Option<&str> {
        match self {
            Self::Home => None,
            Self::App { file_id, .. } => file_id.as_deref(),
        }
    }
}
