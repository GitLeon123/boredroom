use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    Light,
    Dark,
}

impl ThemeMode {
    pub fn as_attr(self) -> &'static str {
        match self {
            ThemeMode::Light => "light",
            ThemeMode::Dark => "dark",
        }
    }

    pub fn toggle(self) -> Self {
        match self {
            ThemeMode::Light => ThemeMode::Dark,
            ThemeMode::Dark => ThemeMode::Light,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            ThemeMode::Light => "Light",
            ThemeMode::Dark => "Dark",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Density {
    #[default]
    Calm,
    Compact,
}

impl Density {
    pub fn as_attr(self) -> &'static str {
        match self {
            Density::Calm => "calm",
            Density::Compact => "compact",
        }
    }

    pub fn toggle(self) -> Self {
        match self {
            Density::Calm => Density::Compact,
            Density::Compact => Density::Calm,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Density::Calm => "Calm",
            Density::Compact => "Compact",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AccentPalette {
    #[default]
    Slate,
    Ocean,
    Sage,
    Amber,
    Rose,
}

impl AccentPalette {
    pub const ALL: [AccentPalette; 5] = [
        AccentPalette::Slate,
        AccentPalette::Ocean,
        AccentPalette::Sage,
        AccentPalette::Amber,
        AccentPalette::Rose,
    ];

    pub fn as_attr(self) -> &'static str {
        match self {
            AccentPalette::Slate => "slate",
            AccentPalette::Ocean => "ocean",
            AccentPalette::Sage => "sage",
            AccentPalette::Amber => "amber",
            AccentPalette::Rose => "rose",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            AccentPalette::Slate => "Slate",
            AccentPalette::Ocean => "Ocean",
            AccentPalette::Sage => "Sage",
            AccentPalette::Amber => "Amber",
            AccentPalette::Rose => "Rose",
        }
    }

    pub fn swatch_hex(self) -> &'static str {
        match self {
            AccentPalette::Slate => "#52525B",
            AccentPalette::Ocean => "#0071E3",
            AccentPalette::Sage => "#1D9A6C",
            AccentPalette::Amber => "#D97706",
            AccentPalette::Rose => "#D93025",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum HumorLevel {
    Full,
    #[default]
    Subtle,
}

impl HumorLevel {
    pub fn label(self) -> &'static str {
        match self {
            HumorLevel::Full => "Playful",
            HumorLevel::Subtle => "Calm",
        }
    }

    pub fn toggle(self) -> Self {
        match self {
            HumorLevel::Full => HumorLevel::Subtle,
            HumorLevel::Subtle => HumorLevel::Full,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct UserSettings {
    pub theme: ThemeMode,
    pub density: Density,
    pub accent: AccentPalette,
    pub humor: HumorLevel,
    pub sidebar_collapsed: bool,
    pub user_name: String,
    pub user_title: String,
    pub user_email: String,
    pub autosave_enabled: bool,
}

impl Default for UserSettings {
    fn default() -> Self {
        Self {
            theme: ThemeMode::Light,
            density: Density::Calm,
            accent: AccentPalette::Ocean,
            humor: HumorLevel::Subtle,
            sidebar_collapsed: false,
            user_name: "You".to_string(),
            user_title: String::new(),
            user_email: "you@local.workspace".to_string(),
            autosave_enabled: true,
        }
    }
}
