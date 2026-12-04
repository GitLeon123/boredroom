use crate::apps::AppId;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

// ============================================================================
// VirtualDrive / Hoard File Records
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct FileVersionSnapshot {
    pub id: String,
    pub label: String,
    pub timestamp: String,
    pub content: String,
    pub is_base64: bool,
    pub size_bytes: usize,
}

impl Default for FileVersionSnapshot {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: "Snapshot".into(),
            timestamp: String::new(),
            content: String::new(),
            is_base64: false,
            size_bytes: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct FileRecord {
    pub id: String,
    pub name: String,
    pub folder_path: String,
    pub app: AppId,
    pub mime_type: String,
    /// UTF-8 JSON/text content, or base64-encoded binary content when `is_base64 == true`.
    pub content: String,
    pub is_base64: bool,
    pub size_bytes: usize,
    pub starred: bool,
    pub trashed: bool,
    pub tags: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub versions: Vec<FileVersionSnapshot>,
}

impl Default for FileRecord {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: "Untitled".into(),
            folder_path: "/".into(),
            app: AppId::Typo,
            mime_type: AppId::Typo.mime_type().into(),
            content: String::new(),
            is_base64: false,
            size_bytes: 0,
            starred: false,
            trashed: false,
            tags: Vec::new(),
            created_at: String::new(),
            updated_at: String::new(),
            versions: Vec::new(),
        }
    }
}

impl FileRecord {
    /// Human-friendly display name with internal Boredroom JSON extensions stripped.
    pub fn display_name(&self) -> String {
        clean_display_name(&self.name)
    }
}

/// Strip legacy Boredroom internal extensions (`.typo.json`, `.cell.json`, etc.) for clean UI display.
pub fn clean_display_name(raw: &str) -> String {
    let trimmed = raw.trim();
    let lower = trimmed.to_ascii_lowercase();
    for suffix in [
        ".typo.json",
        ".cell.json",
        ".deck.json",
        ".mail.json",
        ".cal.json",
        ".napkin.json",
        ".form.json",
        ".squint.json",
    ] {
        if lower.ends_with(suffix) && trimmed.len() > suffix.len() {
            return trimmed[..trimmed.len() - suffix.len()].trim().to_string();
        }
    }
    trimmed.to_string()
}

// ============================================================================
// Typo (Documents)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum BlockKind {
    Heading1,
    Heading2,
    Heading3,
    #[default]
    Paragraph,
    BulletList,
    NumberedList,
    Checklist,
    Quote,
    Callout,
    Code,
    Divider,
    Table,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct DocBlock {
    pub id: String,
    pub kind: BlockKind,
    pub text: String,
    pub checked: bool,
    pub callout_icon: Option<String>,
    pub table_rows: Vec<Vec<String>>,
    /// Optional rich WYSIWYG inline HTML (bold, italic, underline, strike, code, color, links).
    pub html: Option<String>,
    /// Optional paragraph alignment ("left", "center", "right", "justify").
    pub align: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct DocComment {
    pub id: String,
    pub block_id: String,
    pub author: String,
    pub body: String,
    pub created_at: String,
    pub resolved: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct TypoDoc {
    pub title: String,
    pub subtitle: String,
    pub icon: String,
    pub blocks: Vec<DocBlock>,
    pub comments: Vec<DocComment>,
    pub updated_at: String,
    /// When true, renders as a crisp Apple Pages / Google Docs paper sheet; otherwise Notion-style page.
    pub page_mode: bool,
    /// Preferred document font family: "sans", "serif", or "mono".
    pub font_family: String,
}

// ============================================================================
// Cellmate (Spreadsheets)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum CellAlign {
    #[default]
    Left,
    Center,
    Right,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum NumberFormat {
    #[default]
    General,
    Currency,
    Percent,
    Decimal2,
    Integer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct CellStyle {
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strikethrough: bool,
    pub font_size: Option<u8>,
    pub wrap_text: bool,
    pub border_all: bool,
    pub border_bottom: bool,
    pub merge_span: Option<(u32, u32)>,
    pub align: CellAlign,
    pub bg_color: Option<String>,
    pub text_color: Option<String>,
    pub number_format: NumberFormat,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct CellData {
    pub raw: String,
    pub style: CellStyle,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ChartKind {
    #[default]
    Bar,
    Line,
    Pie,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct SheetChart {
    pub id: String,
    pub title: String,
    pub kind: ChartKind,
    pub label_range: String,
    pub value_range: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct SpreadsheetSheet {
    pub name: String,
    pub rows: usize,
    pub cols: usize,
    pub cells: BTreeMap<String, CellData>,
    pub col_widths: BTreeMap<usize, u32>,
    pub charts: Vec<SheetChart>,
}

impl Default for SpreadsheetSheet {
    fn default() -> Self {
        Self {
            name: "Sheet 1".into(),
            rows: 40,
            cols: 16,
            cells: BTreeMap::new(),
            col_widths: BTreeMap::new(),
            charts: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct CellmateWorkbook {
    pub title: String,
    pub active_sheet: usize,
    pub sheets: Vec<SpreadsheetSheet>,
}

// ============================================================================
// Slideways (Presentations)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SlideTheme {
    #[default]
    MinimalLight,
    ObsidianDark,
    NordicSlate,
    WarmEditorial,
    OceanBreeze,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SlideLayout {
    TitleSlide,
    #[default]
    TitleBullets,
    TwoColumn,
    BigNumber,
    Quote,
    Blank,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SlideElementKind {
    #[default]
    Text,
    BulletList,
    ShapeRect,
    ShapeCircle,
    MetricCard,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct SlideElement {
    pub id: String,
    pub kind: SlideElementKind,
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
    pub content: String,
    pub fill_color: Option<String>,
    pub text_color: Option<String>,
    pub font_size: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct Slide {
    pub id: String,
    pub layout: SlideLayout,
    pub title: String,
    pub subtitle: String,
    pub bullets: Vec<String>,
    pub elements: Vec<SlideElement>,
    pub speaker_notes: String,
    pub accent_override: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct SlideDeck {
    pub title: String,
    pub theme: SlideTheme,
    pub slides: Vec<Slide>,
}

// ============================================================================
// ReplyAll (Email)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum MailFolder {
    #[default]
    Inbox,
    Starred,
    Sent,
    Drafts,
    Snoozed,
    Archive,
    Trash,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct EmailAttachment {
    pub name: String,
    pub size_label: String,
    pub file_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct EmailMessage {
    pub id: String,
    pub from_name: String,
    pub from_email: String,
    pub to: Vec<String>,
    pub cc: Vec<String>,
    pub timestamp: String,
    pub body: String,
    pub is_outgoing: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct EmailThread {
    pub id: String,
    pub subject: String,
    pub snippet: String,
    pub folder: MailFolder,
    pub labels: Vec<String>,
    pub unread: bool,
    pub starred: bool,
    pub snoozed_until: Option<String>,
    pub attachments: Vec<EmailAttachment>,
    pub messages: Vec<EmailMessage>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct MailRuleConfig {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub match_field: String,
    pub match_contains: String,
    pub action_kind: String,
    pub action_value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct MailWorkspace {
    pub threads: Vec<EmailThread>,
    pub rules: Vec<MailRuleConfig>,
}

// ============================================================================
// Overbook (Calendar)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum EventCategory {
    #[default]
    Meeting,
    Focus,
    Deadline,
    Social,
    Personal,
    MandatoryFun,
}

impl EventCategory {
    pub fn label(self) -> &'static str {
        match self {
            EventCategory::Meeting => "Meeting",
            EventCategory::Focus => "Focus Block",
            EventCategory::Deadline => "Deadline",
            EventCategory::Social => "Social",
            EventCategory::Personal => "Personal",
            EventCategory::MandatoryFun => "Mandatory Fun",
        }
    }

    pub fn color(self) -> &'static str {
        match self {
            EventCategory::Meeting => "#3b82f6",
            EventCategory::Focus => "#10b981",
            EventCategory::Deadline => "#ef4444",
            EventCategory::Social => "#f59e0b",
            EventCategory::Personal => "#8b5cf6",
            EventCategory::MandatoryFun => "#ec4899",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    /// ISO date string `YYYY-MM-DD`
    pub date: String,
    pub start_hour: u8,
    pub start_min: u8,
    pub duration_mins: u16,
    pub location: String,
    pub attendees: Vec<String>,
    pub notes: String,
    pub category: EventCategory,
    pub color: String,
    pub recurring: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct CalendarWorkspace {
    pub events: Vec<CalendarEvent>,
    pub selected_date: String,
}

// ============================================================================
// Napkin (Notes)
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct NoteCheckItem {
    pub id: String,
    pub text: String,
    pub done: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct NapkinNote {
    pub id: String,
    pub title: String,
    pub body: String,
    pub notebook: String,
    pub tags: Vec<String>,
    pub pinned: bool,
    pub color_tint: Option<String>,
    pub checklist: Vec<NoteCheckItem>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct NapkinWorkspace {
    pub notes: Vec<NapkinNote>,
    pub notebooks: Vec<String>,
}

// ============================================================================
// RedTape (Forms)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum QuestionKind {
    #[default]
    ShortText,
    LongText,
    SingleChoice,
    MultiChoice,
    Rating,
    YesNo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct FormQuestion {
    pub id: String,
    pub prompt: String,
    pub kind: QuestionKind,
    pub required: bool,
    pub options: Vec<String>,
    pub helper_text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct FormSubmission {
    pub id: String,
    pub submitted_at: String,
    pub respondent: String,
    pub answers: BTreeMap<String, Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct RedTapeForm {
    pub id: String,
    pub title: String,
    pub description: String,
    pub accent_color: String,
    pub published: bool,
    pub questions: Vec<FormQuestion>,
    pub submissions: Vec<FormSubmission>,
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct FormWorkspace {
    pub forms: Vec<RedTapeForm>,
}

// ============================================================================
// Squint (PDF Annotations)
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PdfAnnotationKind {
    #[default]
    Highlight,
    StickyNote,
    Bookmark,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct PdfAnnotation {
    pub id: String,
    pub file_id: String,
    pub page: usize,
    pub kind: PdfAnnotationKind,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub color: String,
    pub text: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct SquintWorkspace {
    pub annotations: Vec<PdfAnnotation>,
    pub recent_file_id: Option<String>,
}
