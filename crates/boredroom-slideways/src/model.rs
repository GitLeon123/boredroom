use boredroom_core::{new_id, SlideElementKind, SlideLayout, SlideTheme};
use serde::{Deserialize, Serialize};

pub const STAGE_W: f64 = 960.0;
pub const STAGE_H: f64 = 540.0;
pub const SNAP_THRESHOLD: i32 = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SlideTransition {
    #[default]
    Fade,
    Slide,
    Zoom,
    DramaticSpin,
}

impl SlideTransition {
    pub const ALL: [Self; 4] = [Self::Fade, Self::Slide, Self::Zoom, Self::DramaticSpin];

    pub fn label(self) -> &'static str {
        match self {
            Self::Fade => "Fade",
            Self::Slide => "Slide",
            Self::Zoom => "Scale",
            Self::DramaticSpin => "Pivot",
        }
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::Fade => "fade",
            Self::Slide => "slide",
            Self::Zoom => "zoom",
            Self::DramaticSpin => "dramatic_spin",
        }
    }

    pub fn from_id(id: &str) -> Self {
        match id {
            "slide" => Self::Slide,
            "zoom" => Self::Zoom,
            "dramatic_spin" => Self::DramaticSpin,
            _ => Self::Fade,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum TextAlignment {
    #[default]
    Left,
    Center,
    Right,
}

impl TextAlignment {
    pub fn as_css(self) -> &'static str {
        match self {
            Self::Left => "left",
            Self::Center => "center",
            Self::Right => "right",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RichElementKind {
    Heading,
    Text,
    BulletList,
    RoundedCard,
    PillBadge,
    Circle,
    Arrow,
    MetricCard,
    Table,
    BarChart,
    Image,
}

impl RichElementKind {
    pub fn label(self) -> &'static str {
        match self {
            Self::Heading => "Heading",
            Self::Text => "Text",
            Self::BulletList => "Bullet List",
            Self::RoundedCard => "Card",
            Self::PillBadge => "Badge",
            Self::Circle => "Circle",
            Self::Arrow => "Arrow",
            Self::MetricCard => "Metric",
            Self::Table => "Table",
            Self::BarChart => "Bar Chart",
            Self::Image => "Image",
        }
    }

    pub fn is_text_editable(self) -> bool {
        !matches!(self, Self::Table | Self::BarChart | Self::Image)
    }

    pub fn base_kind(self) -> SlideElementKind {
        match self {
            Self::Heading | Self::Text => SlideElementKind::Text,
            Self::BulletList => SlideElementKind::BulletList,
            Self::RoundedCard | Self::PillBadge | Self::Arrow | Self::Table | Self::Image => {
                SlideElementKind::ShapeRect
            }
            Self::Circle => SlideElementKind::ShapeCircle,
            Self::MetricCard | Self::BarChart => SlideElementKind::MetricCard,
        }
    }

    pub fn from_base(base: SlideElementKind) -> Self {
        match base {
            SlideElementKind::Text => Self::Text,
            SlideElementKind::BulletList => Self::BulletList,
            SlideElementKind::ShapeRect => Self::RoundedCard,
            SlideElementKind::ShapeCircle => Self::Circle,
            SlideElementKind::MetricCard => Self::MetricCard,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct BarDatum {
    pub label: String,
    pub value: f64,
}

impl Default for BarDatum {
    fn default() -> Self {
        Self {
            label: "Item".into(),
            value: 50.0,
        }
    }
}

fn default_opacity() -> u8 {
    100
}

fn default_font_size() -> u32 {
    20
}

/// Superset of `boredroom_core::SlideElement` with rich layout, placeholder, chart, table, image, and styling fields.
/// Serializes all core fields intact so `boredroom_core::SlideDeck` can always deserialize it cleanly.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct RichElement {
    pub id: String,
    pub kind: SlideElementKind,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub content: String,
    pub fill_color: Option<String>,
    pub text_color: Option<String>,
    #[serde(default = "default_font_size")]
    pub font_size: u32,

    // Rich Slideways extensions
    pub extra_kind: Option<RichElementKind>,
    pub align: TextAlignment,
    pub bold: bool,
    pub italic: bool,
    #[serde(default = "default_opacity")]
    pub opacity: u8,
    pub table_rows: Vec<Vec<String>>,
    pub chart_title: String,
    pub chart_data: Vec<BarDatum>,
    pub image_url: String,
    pub role: Option<String>,
    pub placeholder: Option<String>,
}

impl Default for RichElement {
    fn default() -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::Text,
            x: 80,
            y: 120,
            w: 360,
            h: 80,
            content: String::new(),
            fill_color: None,
            text_color: None,
            font_size: 20,
            extra_kind: Some(RichElementKind::Text),
            align: TextAlignment::Left,
            bold: false,
            italic: false,
            opacity: 100,
            table_rows: Vec::new(),
            chart_title: String::new(),
            chart_data: Vec::new(),
            image_url: String::new(),
            role: None,
            placeholder: None,
        }
    }
}

impl RichElement {
    pub fn effective_kind(&self) -> RichElementKind {
        self.extra_kind
            .unwrap_or_else(|| RichElementKind::from_base(self.kind))
    }

    pub fn effective_placeholder(&self) -> &str {
        if let Some(p) = self.placeholder.as_deref() {
            if !p.is_empty() {
                return p;
            }
        }
        match self.role.as_deref() {
            Some("title") => "Click to add title",
            Some("subtitle") => "Click to add subtitle",
            Some("bullets") => "Click to add bullet points",
            _ => match self.effective_kind() {
                RichElementKind::Heading => "Click to add heading",
                RichElementKind::Text => "Click to add text",
                RichElementKind::BulletList => "Click to add bullet points",
                RichElementKind::RoundedCard => "Click to add card text",
                RichElementKind::PillBadge => "Label",
                RichElementKind::Circle => "Text",
                RichElementKind::Arrow => "Step",
                RichElementKind::MetricCard => "0%\nCaption",
                _ => "",
            },
        }
    }

    pub fn new_heading(x: i32, y: i32, w: i32, h: i32, text: impl Into<String>) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::Text,
            extra_kind: Some(RichElementKind::Heading),
            x,
            y,
            w,
            h,
            content: text.into(),
            font_size: 42,
            bold: true,
            placeholder: Some("Click to add title".into()),
            ..Default::default()
        }
    }

    pub fn new_text(x: i32, y: i32, w: i32, h: i32, text: impl Into<String>) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::Text,
            extra_kind: Some(RichElementKind::Text),
            x,
            y,
            w,
            h,
            content: text.into(),
            font_size: 20,
            placeholder: Some("Click to add text".into()),
            ..Default::default()
        }
    }

    pub fn new_bullets(x: i32, y: i32, w: i32, h: i32, lines: &[String]) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::BulletList,
            extra_kind: Some(RichElementKind::BulletList),
            x,
            y,
            w,
            h,
            content: lines.join("\n"),
            font_size: 21,
            placeholder: Some("Click to add bullet points\nOne point per line".into()),
            ..Default::default()
        }
    }

    pub fn new_card(x: i32, y: i32, w: i32, h: i32, text: impl Into<String>) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::ShapeRect,
            extra_kind: Some(RichElementKind::RoundedCard),
            x,
            y,
            w,
            h,
            content: text.into(),
            font_size: 18,
            placeholder: Some("Click to add text".into()),
            ..Default::default()
        }
    }

    pub fn new_pill(x: i32, y: i32, w: i32, h: i32, text: impl Into<String>) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::ShapeRect,
            extra_kind: Some(RichElementKind::PillBadge),
            x,
            y,
            w,
            h,
            content: text.into(),
            font_size: 14,
            bold: true,
            align: TextAlignment::Center,
            placeholder: Some("LABEL".into()),
            ..Default::default()
        }
    }

    pub fn new_circle(x: i32, y: i32, size: i32, text: impl Into<String>) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::ShapeCircle,
            extra_kind: Some(RichElementKind::Circle),
            x,
            y,
            w: size,
            h: size,
            content: text.into(),
            font_size: 20,
            bold: true,
            align: TextAlignment::Center,
            placeholder: Some("Label".into()),
            ..Default::default()
        }
    }

    pub fn new_arrow(x: i32, y: i32, w: i32, h: i32, label: impl Into<String>) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::ShapeRect,
            extra_kind: Some(RichElementKind::Arrow),
            x,
            y,
            w,
            h,
            content: label.into(),
            font_size: 14,
            bold: true,
            align: TextAlignment::Center,
            placeholder: Some("Next".into()),
            ..Default::default()
        }
    }

    pub fn new_metric(x: i32, y: i32, w: i32, h: i32, stat: &str, caption: &str) -> Self {
        let content = if stat.is_empty() && caption.is_empty() {
            String::new()
        } else if caption.is_empty() {
            stat.to_string()
        } else {
            format!("{stat}\n{caption}")
        };
        Self {
            id: new_id("el"),
            kind: SlideElementKind::MetricCard,
            extra_kind: Some(RichElementKind::MetricCard),
            x,
            y,
            w,
            h,
            content,
            font_size: 56,
            bold: true,
            align: TextAlignment::Center,
            placeholder: Some("42%\nClick to add metric caption".into()),
            ..Default::default()
        }
    }

    pub fn new_table(x: i32, y: i32, w: i32, h: i32) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::ShapeRect,
            extra_kind: Some(RichElementKind::Table),
            x,
            y,
            w,
            h,
            content: "Table".into(),
            font_size: 15,
            table_rows: vec![
                vec!["Column 1".into(), "Column 2".into(), "Column 3".into()],
                vec!["".into(), "".into(), "".into()],
                vec!["".into(), "".into(), "".into()],
            ],
            ..Default::default()
        }
    }

    pub fn new_bar_chart(x: i32, y: i32, w: i32, h: i32) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::MetricCard,
            extra_kind: Some(RichElementKind::BarChart),
            x,
            y,
            w,
            h,
            content: "Chart Title".into(),
            font_size: 15,
            chart_title: "Chart Title".into(),
            chart_data: vec![
                BarDatum {
                    label: "Q1".into(),
                    value: 35.0,
                },
                BarDatum {
                    label: "Q2".into(),
                    value: 52.0,
                },
                BarDatum {
                    label: "Q3".into(),
                    value: 68.0,
                },
                BarDatum {
                    label: "Q4".into(),
                    value: 84.0,
                },
            ],
            ..Default::default()
        }
    }

    pub fn new_image(x: i32, y: i32, w: i32, h: i32, url: impl Into<String>) -> Self {
        Self {
            id: new_id("el"),
            kind: SlideElementKind::ShapeRect,
            extra_kind: Some(RichElementKind::Image),
            x,
            y,
            w,
            h,
            content: "Slide image".into(),
            image_url: url.into(),
            font_size: 14,
            ..Default::default()
        }
    }

    pub fn bullet_lines(&self) -> Vec<String> {
        self.content
            .lines()
            .map(|l| l.trim().trim_start_matches(['-', '•', '*']).trim())
            .filter(|l| !l.is_empty())
            .map(ToString::to_string)
            .collect()
    }
}

/// Superset of `boredroom_core::Slide`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct RichSlide {
    pub id: String,
    pub layout: SlideLayout,
    pub title: String,
    pub subtitle: String,
    pub bullets: Vec<String>,
    pub elements: Vec<RichElement>,
    pub speaker_notes: String,
    pub accent_override: Option<String>,
    pub extra_layout: Option<String>,
}

impl RichSlide {
    /// Materializes interactive canvas elements when loaded from a compact `boredroom_core::Slide`.
    /// For a blank `TitleSlide`, creates clean Keynote placeholders with empty underlying text.
    pub fn ensure_hydrated(&mut self) {
        if !self.elements.is_empty() {
            return;
        }
        if self.layout == SlideLayout::Blank
            && self.title.is_empty()
            && self.subtitle.is_empty()
            && self.bullets.is_empty()
        {
            return;
        }
        self.elements = materialize_layout_elements(
            self.layout,
            self.extra_layout.as_deref(),
            &self.title,
            &self.subtitle,
            &self.bullets,
        );
    }

    /// Keep core `title`, `subtitle`, and `bullets` fields synchronized with canvas elements.
    pub fn sync_summary_from_elements(&mut self) {
        if let Some(el) = self
            .elements
            .iter()
            .find(|e| e.role.as_deref() == Some("title"))
            .or_else(|| {
                self.elements
                    .iter()
                    .find(|e| e.effective_kind() == RichElementKind::Heading)
            })
        {
            self.title = el.content.clone();
        } else {
            self.title.clear();
        }

        if let Some(el) = self
            .elements
            .iter()
            .find(|e| e.role.as_deref() == Some("subtitle"))
        {
            self.subtitle = el.content.clone();
        } else {
            self.subtitle.clear();
        }

        let mut collected_bullets = Vec::new();
        for el in &self.elements {
            if el.effective_kind() == RichElementKind::BulletList {
                collected_bullets.extend(el.bullet_lines());
            }
        }
        self.bullets = collected_bullets;
    }

    pub fn display_title(&self) -> String {
        if !self.title.trim().is_empty() {
            return self.title.trim().to_string();
        }
        for el in &self.elements {
            if !el.content.trim().is_empty()
                && !matches!(
                    el.effective_kind(),
                    RichElementKind::Image | RichElementKind::Table
                )
            {
                if let Some(first) = el.content.lines().next() {
                    return first.trim().to_string();
                }
            }
        }
        "Untitled slide".into()
    }
}

/// Superset of `boredroom_core::SlideDeck`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct RichSlideDeck {
    pub title: String,
    pub theme: SlideTheme,
    pub slides: Vec<RichSlide>,
    pub transition: SlideTransition,
}

impl Default for RichSlideDeck {
    fn default() -> Self {
        Self::blank("Untitled presentation")
    }
}

impl RichSlideDeck {
    pub fn blank(title: impl Into<String>) -> Self {
        let first = new_slide_from_preset(LayoutPreset::Title);
        Self {
            title: title.into(),
            theme: SlideTheme::MinimalLight,
            slides: vec![first],
            transition: SlideTransition::Fade,
        }
    }

    pub fn from_json_str(raw: &str) -> Self {
        let mut deck: Self = serde_json::from_str(raw).unwrap_or_default();
        if deck.title.trim().is_empty() {
            deck.title = "Untitled presentation".into();
        }
        if deck.slides.is_empty() {
            deck.slides.push(new_slide_from_preset(LayoutPreset::Title));
        }
        for s in &mut deck.slides {
            if s.id.is_empty() {
                s.id = new_id("sl");
            }
            s.ensure_hydrated();
        }
        deck
    }

    pub fn to_json_pretty(&self) -> String {
        serde_json::to_string_pretty(self).unwrap_or_else(|_| "{}".into())
    }
}

/// Pure-Rust Undo/Redo history stack for Slideways edits.
#[derive(Debug, Clone, Default)]
pub struct DeckHistory {
    undo: Vec<RichSlideDeck>,
    redo: Vec<RichSlideDeck>,
    max_entries: usize,
}

impl DeckHistory {
    pub fn new(max_entries: usize) -> Self {
        Self {
            undo: Vec::new(),
            redo: Vec::new(),
            max_entries: max_entries.max(8),
        }
    }

    pub fn push(&mut self, snapshot: RichSlideDeck) {
        if self.undo.last().is_some_and(|last| last == &snapshot) {
            return;
        }
        self.undo.push(snapshot);
        if self.undo.len() > self.max_entries {
            self.undo.remove(0);
        }
        self.redo.clear();
    }

    pub fn undo(&mut self, current: RichSlideDeck) -> Option<RichSlideDeck> {
        let prev = self.undo.pop()?;
        self.redo.push(current);
        Some(prev)
    }

    pub fn redo(&mut self, current: RichSlideDeck) -> Option<RichSlideDeck> {
        let next = self.redo.pop()?;
        self.undo.push(current);
        Some(next)
    }

    pub fn clear(&mut self) {
        self.undo.clear();
        self.redo.clear();
    }

    pub fn can_undo(&self) -> bool {
        !self.undo.is_empty()
    }

    pub fn can_redo(&self) -> bool {
        !self.redo.is_empty()
    }
}

/// Snap result for magnetic center alignment guides while dragging an element on the 960×540 canvas.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SnapResult {
    pub x: i32,
    pub y: i32,
    /// Vertical alignment guide X position in percentage (0.0..=100.0).
    pub guide_x_pct: Option<f64>,
    /// Horizontal alignment guide Y position in percentage (0.0..=100.0).
    pub guide_y_pct: Option<f64>,
}

pub fn compute_snap(
    raw_x: i32,
    raw_y: i32,
    w: i32,
    h: i32,
    other_centers: &[(i32, i32)],
) -> SnapResult {
    let mut x = raw_x.clamp(-60, 920);
    let mut y = raw_y.clamp(-40, 510);
    let mut guide_x_pct = None;
    let mut guide_y_pct = None;

    let stage_cx = (STAGE_W / 2.0) as i32; // 480
    let stage_cy = (STAGE_H / 2.0) as i32; // 270
    let el_cx = x + w / 2;
    let el_cy = y + h / 2;

    if (el_cx - stage_cx).abs() <= SNAP_THRESHOLD {
        x = stage_cx - w / 2;
        guide_x_pct = Some(50.0);
    } else if let Some(&(ocx, _)) = other_centers
        .iter()
        .find(|&&(ocx, _)| (el_cx - ocx).abs() <= SNAP_THRESHOLD - 2)
    {
        x = ocx - w / 2;
        guide_x_pct = Some((ocx as f64 / STAGE_W) * 100.0);
    }

    if (el_cy - stage_cy).abs() <= SNAP_THRESHOLD {
        y = stage_cy - h / 2;
        guide_y_pct = Some(50.0);
    } else if let Some(&(_, ocy)) = other_centers
        .iter()
        .find(|&&(_, ocy)| (el_cy - ocy).abs() <= SNAP_THRESHOLD - 2)
    {
        y = ocy - h / 2;
        guide_y_pct = Some((ocy as f64 / STAGE_H) * 100.0);
    }

    SnapResult {
        x,
        y,
        guide_x_pct,
        guide_y_pct,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LayoutPreset {
    Title,
    Bullets,
    TwoColumn,
    Section,
    BigNumber,
    Quote,
    ChartVisual,
    Blank,
}

impl LayoutPreset {
    pub const ALL: [Self; 8] = [
        Self::Title,
        Self::Bullets,
        Self::TwoColumn,
        Self::Section,
        Self::BigNumber,
        Self::Quote,
        Self::ChartVisual,
        Self::Blank,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::Title => "Title Slide",
            Self::Bullets => "Title & Body",
            Self::TwoColumn => "Two Column",
            Self::Section => "Section Header",
            Self::BigNumber => "Big Number",
            Self::Quote => "Quote",
            Self::ChartVisual => "Chart & Metric",
            Self::Blank => "Blank",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            Self::Title => "Centered title and subtitle",
            Self::Bullets => "Headline with bullet list",
            Self::TwoColumn => "Headline with two side-by-side columns",
            Self::Section => "Minimal section divider",
            Self::BigNumber => "Hero statistic and caption",
            Self::Quote => "Pull quote with attribution",
            Self::ChartVisual => "Bar chart alongside a key metric",
            Self::Blank => "Clean empty canvas",
        }
    }
}

pub fn new_slide_from_preset(preset: LayoutPreset) -> RichSlide {
    let mut slide = match preset {
        LayoutPreset::Title => RichSlide {
            id: new_id("sl"),
            layout: SlideLayout::TitleSlide,
            title: String::new(),
            subtitle: String::new(),
            bullets: Vec::new(),
            elements: Vec::new(),
            speaker_notes: String::new(),
            accent_override: None,
            extra_layout: None,
        },
        LayoutPreset::Section => RichSlide {
            id: new_id("sl"),
            layout: SlideLayout::TitleSlide,
            title: String::new(),
            subtitle: String::new(),
            bullets: Vec::new(),
            elements: Vec::new(),
            speaker_notes: String::new(),
            accent_override: None,
            extra_layout: Some("section".into()),
        },
        LayoutPreset::Bullets => RichSlide {
            id: new_id("sl"),
            layout: SlideLayout::TitleBullets,
            title: String::new(),
            subtitle: String::new(),
            bullets: Vec::new(),
            elements: Vec::new(),
            speaker_notes: String::new(),
            accent_override: None,
            extra_layout: None,
        },
        LayoutPreset::TwoColumn => RichSlide {
            id: new_id("sl"),
            layout: SlideLayout::TwoColumn,
            title: String::new(),
            subtitle: String::new(),
            bullets: Vec::new(),
            elements: Vec::new(),
            speaker_notes: String::new(),
            accent_override: None,
            extra_layout: None,
        },
        LayoutPreset::ChartVisual => RichSlide {
            id: new_id("sl"),
            layout: SlideLayout::BigNumber,
            title: String::new(),
            subtitle: String::new(),
            bullets: Vec::new(),
            elements: Vec::new(),
            speaker_notes: String::new(),
            accent_override: None,
            extra_layout: Some("chart".into()),
        },
        LayoutPreset::Quote => RichSlide {
            id: new_id("sl"),
            layout: SlideLayout::Quote,
            title: String::new(),
            subtitle: String::new(),
            bullets: Vec::new(),
            elements: Vec::new(),
            speaker_notes: String::new(),
            accent_override: None,
            extra_layout: None,
        },
        LayoutPreset::BigNumber => RichSlide {
            id: new_id("sl"),
            layout: SlideLayout::BigNumber,
            title: String::new(),
            subtitle: String::new(),
            bullets: Vec::new(),
            elements: Vec::new(),
            speaker_notes: String::new(),
            accent_override: None,
            extra_layout: None,
        },
        LayoutPreset::Blank => RichSlide {
            id: new_id("sl"),
            layout: SlideLayout::Blank,
            title: String::new(),
            subtitle: String::new(),
            bullets: Vec::new(),
            elements: Vec::new(),
            speaker_notes: String::new(),
            accent_override: None,
            extra_layout: Some("blank".into()),
        },
    };
    slide.ensure_hydrated();
    slide
}

pub fn materialize_layout_elements(
    layout: SlideLayout,
    extra_layout: Option<&str>,
    title: &str,
    subtitle: &str,
    bullets: &[String],
) -> Vec<RichElement> {
    if extra_layout == Some("blank") {
        return Vec::new();
    }

    if extra_layout == Some("section") {
        let mut h = RichElement::new_heading(84, 196, 792, 86, title);
        h.font_size = 48;
        h.role = Some("title".into());
        h.placeholder = Some("Click to add section title".into());

        let mut sub = RichElement::new_text(84, 294, 720, 62, subtitle);
        sub.font_size = 21;
        sub.role = Some("subtitle".into());
        sub.placeholder = Some("Click to add subtitle".into());

        return vec![h, sub];
    }

    if extra_layout == Some("chart") {
        let mut h = RichElement::new_heading(64, 42, 832, 58, title);
        h.font_size = 36;
        h.role = Some("title".into());
        h.placeholder = Some("Click to add slide title".into());

        let chart = RichElement::new_bar_chart(64, 128, 540, 354);
        let kpi = RichElement::new_metric(632, 128, 264, 190, "84%", "Quarter highlight");
        let note = RichElement::new_card(632, 340, 264, 142, "");
        return vec![h, chart, kpi, note];
    }

    match layout {
        SlideLayout::TitleSlide => {
            let mut h = RichElement::new_heading(96, 178, 768, 108, title);
            h.font_size = 52;
            h.align = TextAlignment::Center;
            h.role = Some("title".into());
            h.placeholder = Some("Click to add title".into());

            let mut sub = RichElement::new_text(140, 298, 680, 76, subtitle);
            sub.font_size = 22;
            sub.align = TextAlignment::Center;
            sub.role = Some("subtitle".into());
            sub.placeholder = Some("Click to add subtitle".into());

            vec![h, sub]
        }
        SlideLayout::TitleBullets => {
            let mut h = RichElement::new_heading(64, 48, 832, 64, title);
            h.font_size = 38;
            h.role = Some("title".into());
            h.placeholder = Some("Click to add title".into());

            let mut out = vec![h];
            let body_y = if !subtitle.trim().is_empty() {
                let mut sub = RichElement::new_text(64, 112, 832, 40, subtitle);
                sub.font_size = 18;
                sub.role = Some("subtitle".into());
                sub.placeholder = Some("Click to add subtitle".into());
                out.push(sub);
                172
            } else {
                136
            };

            let mut bl = RichElement::new_bullets(64, body_y, 832, 500 - body_y, bullets);
            bl.role = Some("bullets".into());
            out.push(bl);
            out
        }
        SlideLayout::TwoColumn => {
            let mut h = RichElement::new_heading(64, 48, 832, 62, title);
            h.font_size = 36;
            h.role = Some("title".into());
            h.placeholder = Some("Click to add title".into());

            let mut out = vec![h];
            if !subtitle.trim().is_empty() {
                let mut sub = RichElement::new_text(64, 110, 832, 36, subtitle);
                sub.font_size = 18;
                sub.role = Some("subtitle".into());
                out.push(sub);
            }

            let mid = bullets.len().div_ceil(2);
            let left_lines = &bullets[..mid.min(bullets.len())];
            let right_lines = if mid < bullets.len() {
                &bullets[mid..]
            } else {
                &[]
            };

            let mut left_col = if left_lines.is_empty() {
                let mut t = RichElement::new_text(64, 154, 400, 326, "");
                t.placeholder = Some("Click to add left column".into());
                t
            } else {
                RichElement::new_bullets(64, 154, 400, 326, left_lines)
            };
            left_col.font_size = 20;

            let mut right_col = if right_lines.is_empty() {
                let mut t = RichElement::new_text(496, 154, 400, 326, "");
                t.placeholder = Some("Click to add right column".into());
                t
            } else {
                RichElement::new_bullets(496, 154, 400, 326, right_lines)
            };
            right_col.font_size = 20;

            out.push(left_col);
            out.push(right_col);
            out
        }
        SlideLayout::BigNumber => {
            let mut metric = RichElement::new_metric(140, 126, 680, 224, title, subtitle);
            metric.font_size = 86;
            metric.role = Some("title".into());
            metric.placeholder = Some("94%\nClick to add key takeaway".into());
            let mut out = vec![metric];
            if let Some(first_bullet) = bullets.first() {
                let mut note = RichElement::new_text(180, 376, 600, 56, first_bullet);
                note.font_size = 18;
                note.align = TextAlignment::Center;
                out.push(note);
            }
            out
        }
        SlideLayout::Quote => {
            let mut q = RichElement::new_heading(112, 156, 736, 174, title);
            q.font_size = 36;
            q.italic = true;
            q.align = TextAlignment::Center;
            q.role = Some("title".into());
            q.placeholder = Some("“Click to add quote”".into());

            let mut attr = RichElement::new_text(164, 342, 632, 54, subtitle);
            attr.font_size = 19;
            attr.align = TextAlignment::Center;
            attr.role = Some("subtitle".into());
            attr.placeholder = Some("— Attribution".into());

            vec![q, attr]
        }
        SlideLayout::Blank => Vec::new(),
    }
}

#[derive(Debug, Clone, Copy)]
pub struct ThemePalette {
    pub theme: SlideTheme,
    pub name: &'static str,
    pub bg_hex: &'static str,
    pub bg_css: &'static str,
    pub surface_css: &'static str,
    pub border_css: &'static str,
    pub text_hex: &'static str,
    pub muted_hex: &'static str,
    pub accent_hex: &'static str,
    pub accent_soft_css: &'static str,
    pub is_dark: bool,
}

pub const ALL_THEMES: [SlideTheme; 5] = [
    SlideTheme::MinimalLight,
    SlideTheme::ObsidianDark,
    SlideTheme::WarmEditorial,
    SlideTheme::NordicSlate,
    SlideTheme::OceanBreeze,
];

pub fn theme_palette(theme: SlideTheme) -> ThemePalette {
    match theme {
        SlideTheme::MinimalLight => ThemePalette {
            theme,
            name: "Minimal White",
            bg_hex: "#ffffff",
            bg_css: "#ffffff",
            surface_css: "#f5f5f7",
            border_css: "rgba(29, 29, 31, 0.10)",
            text_hex: "#1d1d1f",
            muted_hex: "#6e6e73",
            accent_hex: "#0071e3",
            accent_soft_css: "rgba(0, 113, 227, 0.10)",
            is_dark: false,
        },
        SlideTheme::ObsidianDark => ThemePalette {
            theme,
            name: "Obsidian Dark",
            bg_hex: "#141416",
            bg_css: "#141416",
            surface_css: "rgba(255, 255, 255, 0.065)",
            border_css: "rgba(255, 255, 255, 0.12)",
            text_hex: "#f5f5f7",
            muted_hex: "#a1a1a6",
            accent_hex: "#2f81f7",
            accent_soft_css: "rgba(47, 129, 247, 0.16)",
            is_dark: true,
        },
        SlideTheme::WarmEditorial => ThemePalette {
            theme,
            name: "Editorial Paper",
            bg_hex: "#faf8f5",
            bg_css: "#faf8f5",
            surface_css: "#f1ede6",
            border_css: "rgba(41, 37, 36, 0.11)",
            text_hex: "#1c1917",
            muted_hex: "#57534e",
            accent_hex: "#c97a00",
            accent_soft_css: "rgba(201, 122, 0, 0.12)",
            is_dark: false,
        },
        SlideTheme::NordicSlate => ThemePalette {
            theme,
            name: "Sage Studio",
            bg_hex: "#f5f7f6",
            bg_css: "#f5f7f6",
            surface_css: "#ffffff",
            border_css: "rgba(20, 38, 31, 0.10)",
            text_hex: "#182620",
            muted_hex: "#4b6358",
            accent_hex: "#1d9a6c",
            accent_soft_css: "rgba(29, 154, 108, 0.12)",
            is_dark: false,
        },
        SlideTheme::OceanBreeze => ThemePalette {
            theme,
            name: "Midnight Keynote",
            bg_hex: "#0d1322",
            bg_css: "linear-gradient(155deg, #0d1322 0%, #151d36 100%)",
            surface_css: "rgba(255, 255, 255, 0.075)",
            border_css: "rgba(255, 255, 255, 0.14)",
            text_hex: "#ffffff",
            muted_hex: "#94a3b8",
            accent_hex: "#38bdf8",
            accent_soft_css: "rgba(56, 189, 248, 0.16)",
            is_dark: true,
        },
    }
}

pub const SWATCH_COLORS: &[(&str, &str)] = &[
    ("Blue", "#0071e3"),
    ("Sky", "#0284c7"),
    ("Sage", "#1d9a6c"),
    ("Amber", "#c97a00"),
    ("Rose", "#d93025"),
    ("Indigo", "#5e5ce6"),
    ("Slate", "#52525b"),
    ("Ink", "#1d1d1f"),
    ("Mist", "#f5f5f7"),
    ("White", "#ffffff"),
];

pub fn format_elapsed(secs: u64) -> String {
    let m = secs / 60;
    let s = secs % 60;
    format!("{m:02}:{s:02}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use boredroom_core::{Slide, SlideDeck};

    #[test]
    fn blank_deck_starts_with_clean_empty_placeholders() {
        let deck = RichSlideDeck::blank("Untitled presentation");
        assert_eq!(deck.title, "Untitled presentation");
        assert_eq!(deck.theme, SlideTheme::MinimalLight);
        assert_eq!(deck.slides.len(), 1);
        let sl = &deck.slides[0];
        assert!(sl.title.is_empty());
        assert!(sl.subtitle.is_empty());
        assert_eq!(sl.elements.len(), 2);
        assert!(sl.elements[0].content.is_empty());
        assert_eq!(sl.elements[0].effective_placeholder(), "Click to add title");
        assert!(sl.elements[1].content.is_empty());
        assert_eq!(
            sl.elements[1].effective_placeholder(),
            "Click to add subtitle"
        );
    }

    #[test]
    fn hydrates_core_slide_deck_and_preserves_roundtrip() {
        let core_deck = SlideDeck {
            title: "Q4 Review".into(),
            theme: SlideTheme::MinimalLight,
            slides: vec![
                Slide {
                    id: "s1".into(),
                    layout: SlideLayout::TitleSlide,
                    title: "Hello Board".into(),
                    subtitle: "Calm presentations".into(),
                    bullets: Vec::new(),
                    elements: Vec::new(),
                    speaker_notes: "Opening notes".into(),
                    accent_override: None,
                },
                Slide {
                    id: "s2".into(),
                    layout: SlideLayout::TitleBullets,
                    title: "Points".into(),
                    subtitle: "Sub".into(),
                    bullets: vec!["One".into(), "Two".into()],
                    elements: Vec::new(),
                    speaker_notes: String::new(),
                    accent_override: None,
                },
            ],
        };

        let raw = serde_json::to_string(&core_deck).unwrap();
        let rich = RichSlideDeck::from_json_str(&raw);
        assert_eq!(rich.title, "Q4 Review");
        assert_eq!(rich.slides.len(), 2);
        assert_eq!(rich.slides[0].elements.len(), 2);
        assert!(rich.slides[1]
            .elements
            .iter()
            .any(|e| e.effective_kind() == RichElementKind::BulletList));

        let out_json = rich.to_json_pretty();
        let back: SlideDeck = serde_json::from_str(&out_json)
            .expect("RichSlideDeck JSON must remain compatible with boredroom_core::SlideDeck");
        assert_eq!(back.title, "Q4 Review");
        assert_eq!(back.slides.len(), 2);
        assert_eq!(back.slides[1].bullets, vec!["One", "Two"]);
    }

    #[test]
    fn magnetic_snap_aligns_to_slide_center() {
        // Element width 200 -> center at x=380 is 480. Raw x=384 -> el_cx=484 (within 8px of 480)
        let res = compute_snap(384, 224, 200, 100, &[]);
        assert_eq!(res.x, 380);
        assert_eq!(res.y, 220);
        assert_eq!(res.guide_x_pct, Some(50.0));
        assert_eq!(res.guide_y_pct, Some(50.0));

        // Far from center -> no snap
        let res2 = compute_snap(100, 80, 200, 100, &[]);
        assert_eq!(res2.x, 100);
        assert_eq!(res2.y, 80);
        assert_eq!(res2.guide_x_pct, None);
        assert_eq!(res2.guide_y_pct, None);
    }

    #[test]
    fn undo_redo_history_roundtrips_cleanly() {
        let mut hist = DeckHistory::new(20);
        let d1 = RichSlideDeck::blank("V1");
        let d2 = RichSlideDeck::blank("V2");
        let d3 = RichSlideDeck::blank("V3");

        hist.push(d1.clone());
        hist.push(d2.clone());
        assert!(hist.can_undo());
        assert!(!hist.can_redo());

        let back = hist.undo(d3.clone()).unwrap();
        assert_eq!(back.title, "V2");
        assert!(hist.can_redo());

        let back2 = hist.undo(back).unwrap();
        assert_eq!(back2.title, "V1");
        assert!(!hist.can_undo());

        let fwd = hist.redo(back2).unwrap();
        assert_eq!(fwd.title, "V2");
        let fwd2 = hist.redo(fwd).unwrap();
        assert_eq!(fwd2.title, "V3");
        assert!(!hist.can_redo());
    }

    #[test]
    fn chart_preset_contains_bar_chart_and_metric() {
        let slide = new_slide_from_preset(LayoutPreset::ChartVisual);
        assert!(slide
            .elements
            .iter()
            .any(|e| e.effective_kind() == RichElementKind::BarChart));
        assert!(slide
            .elements
            .iter()
            .any(|e| e.effective_kind() == RichElementKind::MetricCard));
    }

    #[test]
    fn elapsed_timer_formats_mm_ss() {
        assert_eq!(format_elapsed(0), "00:00");
        assert_eq!(format_elapsed(65), "01:05");
        assert_eq!(format_elapsed(605), "10:05");
    }
}
