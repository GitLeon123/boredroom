//! Shared serializable types for PDF generation, parsing, search, and SVG rendering.
//!
//! ## Coordinate Convention
//! All parsed geometry (`TextSpan`, `GraphicOp`, `PdfRect`, `PdfSearchMatch`, `PdfAnnotation`)
//! uses **top-left page-point coordinates** (`1 pt = 1/72 in`):
//! - `x = 0.0` is the left edge of the page; `x` increases to the right.
//! - `y = 0.0` is the top edge of the page; `y` increases downward.
//! - `width` and `height` are always non-negative.
//!
//! This matches SVG and browser DOM coordinates directly, eliminating Y-inversion bugs
//! in Squint highlights, search overlays, and sticky-note placement.

use serde::{Deserialize, Serialize};

/// RGB color with floating-point channels in `[0.0, 1.0]`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct RgbColor {
    pub r: f32,
    pub g: f32,
    pub b: f32,
}

impl RgbColor {
    pub const BLACK: Self = Self { r: 0.0, g: 0.0, b: 0.0 };
    pub const WHITE: Self = Self { r: 1.0, g: 1.0, b: 1.0 };
    pub const SLATE_900: Self = Self { r: 0.06, g: 0.09, b: 0.16 };
    pub const SLATE_700: Self = Self { r: 0.20, g: 0.25, b: 0.33 };
    pub const SLATE_500: Self = Self { r: 0.39, g: 0.45, b: 0.55 };
    pub const SLATE_300: Self = Self { r: 0.80, g: 0.84, b: 0.88 };
    pub const SLATE_100: Self = Self { r: 0.95, g: 0.96, b: 0.98 };
    pub const OCEAN_600: Self = Self { r: 0.01, g: 0.52, b: 0.78 };
    pub const OCEAN_50: Self = Self { r: 0.94, g: 0.98, b: 1.0 };
    pub const AMBER_600: Self = Self { r: 0.85, g: 0.47, b: 0.02 };
    pub const AMBER_50: Self = Self { r: 1.0, g: 0.98, b: 0.92 };
    pub const SAGE_600: Self = Self { r: 0.02, g: 0.59, b: 0.41 };
    pub const ROSE_600: Self = Self { r: 0.88, g: 0.11, b: 0.28 };

    pub const fn new(r: f32, g: f32, b: f32) -> Self {
        Self { r, g, b }
    }

    pub fn from_u8(r: u8, g: u8, b: u8) -> Self {
        Self {
            r: r as f32 / 255.0,
            g: g as f32 / 255.0,
            b: b as f32 / 255.0,
        }
    }

    pub fn from_gray(g: f32) -> Self {
        let g = g.clamp(0.0, 1.0);
        Self { r: g, g, b: g }
    }

    pub fn from_cmyk(c: f32, m: f32, y: f32, k: f32) -> Self {
        let c = c.clamp(0.0, 1.0);
        let m = m.clamp(0.0, 1.0);
        let y = y.clamp(0.0, 1.0);
        let k = k.clamp(0.0, 1.0);
        Self {
            r: (1.0 - c) * (1.0 - k),
            g: (1.0 - m) * (1.0 - k),
            b: (1.0 - y) * (1.0 - k),
        }
    }

    /// Parses `#RGB` or `#RRGGBB` (with or without leading `#`).
    pub fn from_hex(hex: &str) -> Option<Self> {
        let s = hex.trim().trim_start_matches('#');
        if s.len() == 6 {
            let r = u8::from_str_radix(&s[0..2], 16).ok()?;
            let g = u8::from_str_radix(&s[2..4], 16).ok()?;
            let b = u8::from_str_radix(&s[4..6], 16).ok()?;
            Some(Self::from_u8(r, g, b))
        } else if s.len() == 3 {
            let r = u8::from_str_radix(&s[0..1], 16).ok()? * 17;
            let g = u8::from_str_radix(&s[1..2], 16).ok()? * 17;
            let b = u8::from_str_radix(&s[2..3], 16).ok()? * 17;
            Some(Self::from_u8(r, g, b))
        } else {
            None
        }
    }

    pub fn to_hex(self) -> String {
        let r = (self.r.clamp(0.0, 1.0) * 255.0).round() as u8;
        let g = (self.g.clamp(0.0, 1.0) * 255.0).round() as u8;
        let b = (self.b.clamp(0.0, 1.0) * 255.0).round() as u8;
        format!("#{r:02x}{g:02x}{b:02x}")
    }

    /// Relative perceived luminance in `[0.0, 1.0]`.
    pub fn luminance(self) -> f32 {
        0.2126 * self.r.clamp(0.0, 1.0)
            + 0.7152 * self.g.clamp(0.0, 1.0)
            + 0.0722 * self.b.clamp(0.0, 1.0)
    }

    /// Maps a color into a calm dark-mode reading palette while preserving chromatic accents
    /// and ensuring white/light text on dark banners remains crisp and readable.
    pub fn to_dark_reading_color(self, is_background: bool) -> Self {
        let max_c = self.r.max(self.g).max(self.b);
        let min_c = self.r.min(self.g).min(self.b);
        let chroma = max_c - min_c;
        let lum = self.luminance();

        if is_background {
            if lum > 0.96 {
                // Pure/near-white paper -> calm charcoal surface
                Self::from_u8(30, 33, 42)
            } else if lum > 0.84 {
                if chroma < 0.06 {
                    // Neutral subtle zebra/card fill (e.g. SLATE_100)
                    Self::from_u8(39, 44, 57)
                } else {
                    // Soft pastel callout tint (e.g. OCEAN_50, AMBER_50, soft rose) -> moody tinted dark surface
                    Self::new(
                        (0.13 + self.r * 0.12).min(0.28),
                        (0.15 + self.g * 0.12).min(0.30),
                        (0.19 + self.b * 0.13).min(0.35),
                    )
                }
            } else if lum > 0.58 && chroma < 0.12 {
                // Subtle gray dividers/borders
                Self::from_u8(64, 72, 90)
            } else if lum < 0.14 {
                // Dark header banners / table headers (e.g. SLATE_900): keep dark with clean contrast
                Self::from_u8(15, 21, 34)
            } else {
                // Chromatic accents (ocean bars, amber stripes, sage checkboxes) stay vibrant
                self
            }
        } else {
            // Foreground text and vector strokes
            if lum > 0.78 {
                // White or very light text (e.g. titles on dark banners & table headers): keep crisp white!
                if chroma < 0.15 {
                    Self::from_u8(248, 250, 252)
                } else {
                    self
                }
            } else if chroma < 0.22 {
                // Neutral and slate-tinted inks (including Tailwind SLATE_900 / SLATE_700 / SLATE_500)
                if lum < 0.18 {
                    // Headings & primary dark ink -> crisp off-white
                    Self::from_u8(241, 245, 249)
                } else if lum < 0.36 {
                    // Body copy slate -> soft high-contrast silver-white
                    Self::from_u8(216, 224, 236)
                } else {
                    // Muted captions, footers, subtle border strokes
                    Self::from_u8(156, 168, 188)
                }
            } else if lum < 0.36 {
                // Deep chromatic text/strokes -> boost lightness for clear dark-mode contrast
                Self::new(
                    (self.r * 1.25 + 0.28).min(0.96),
                    (self.g * 1.25 + 0.28).min(0.96),
                    (self.b * 1.25 + 0.28).min(0.96),
                )
            } else {
                self
            }
        }
    }
}

impl Default for RgbColor {
    fn default() -> Self {
        Self::BLACK
    }
}

/// Axis-aligned rectangle in top-left page-point coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
pub struct PdfRect {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
}

impl PdfRect {
    pub const fn new(x: f32, y: f32, width: f32, height: f32) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }

    pub fn union(self, other: Self) -> Self {
        let min_x = self.x.min(other.x);
        let min_y = self.y.min(other.y);
        let max_x = (self.x + self.width).max(other.x + other.width);
        let max_y = (self.y + self.height).max(other.y + other.height);
        Self {
            x: min_x,
            y: min_y,
            width: (max_x - min_x).max(0.0),
            height: (max_y - min_y).max(0.0),
        }
    }
}

// ============================================================================
// Generator Input Types (Typo, Cellmate, Slideways)
// ============================================================================

/// High-level document content blocks for `generate_document_pdf` (Typo export).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum PdfDocBlock {
    /// Heading (`level` 1, 2, or 3).
    Heading { level: u8, text: String },
    /// Standard body paragraph.
    Paragraph(String),
    /// Bulleted list item.
    BulletItem(String),
    /// Numbered list item.
    NumberedItem { index: usize, text: String },
    /// Interactive-style checklist item.
    CheckItem { checked: bool, text: String },
    /// Styled blockquote with left accent bar.
    Quote(String),
    /// Highlighted callout box with badge/label, title, and body text.
    Callout {
        label: String,
        title: String,
        body: String,
    },
    /// Monospace code or macro block.
    CodeBlock(String),
    /// Horizontal divider rule.
    Divider,
    /// Multi-column table with header row and body rows.
    Table {
        headers: Vec<String>,
        rows: Vec<Vec<String>>,
    },
}

/// Visual layout style for a generated presentation slide.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum SlideLayout {
    Title,
    #[default]
    Content,
    TwoColumn,
    Section,
    BigStat,
}

/// Optional decorative or informational shape placed on a generated slide.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PdfSlideShape {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub fill: Option<RgbColor>,
    pub stroke: Option<RgbColor>,
    pub label: Option<String>,
    pub text_color: Option<RgbColor>,
}

/// Slide definition for `generate_slides_pdf` (Slideways export).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PdfSlide {
    pub title: String,
    pub subtitle: Option<String>,
    pub bullets: Vec<String>,
    pub notes: Option<String>,
    pub bg_color: RgbColor,
    pub accent_color: RgbColor,
    pub text_color: RgbColor,
    pub layout: SlideLayout,
    pub shapes: Vec<PdfSlideShape>,
}

impl Default for PdfSlide {
    fn default() -> Self {
        Self {
            title: String::new(),
            subtitle: None,
            bullets: Vec::new(),
            notes: None,
            bg_color: RgbColor::WHITE,
            accent_color: RgbColor::OCEAN_600,
            text_color: RgbColor::SLATE_900,
            layout: SlideLayout::Content,
            shapes: Vec::new(),
        }
    }
}

impl PdfSlide {
    pub fn new(title: impl Into<String>) -> Self {
        Self {
            title: title.into(),
            ..Self::default()
        }
    }

    pub fn with_subtitle(mut self, subtitle: impl Into<String>) -> Self {
        self.subtitle = Some(subtitle.into());
        self
    }

    pub fn with_bullets<I, S>(mut self, bullets: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.bullets = bullets.into_iter().map(Into::into).collect();
        self
    }

    pub fn with_notes(mut self, notes: impl Into<String>) -> Self {
        self.notes = Some(notes.into());
        self
    }

    pub fn with_theme(mut self, bg: RgbColor, accent: RgbColor, text: RgbColor) -> Self {
        self.bg_color = bg;
        self.accent_color = accent;
        self.text_color = text;
        self
    }

    pub fn with_layout(mut self, layout: SlideLayout) -> Self {
        self.layout = layout;
        self
    }

    pub fn with_shape(mut self, shape: PdfSlideShape) -> Self {
        self.shapes.push(shape);
        self
    }
}

// ============================================================================
// Parsed PDF Representation
// ============================================================================

/// Document-level metadata extracted from the PDF `/Info` dictionary.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct PdfMetadata {
    pub title: Option<String>,
    pub author: Option<String>,
    pub subject: Option<String>,
    pub creator: Option<String>,
    pub producer: Option<String>,
    pub keywords: Option<String>,
    pub creation_date: Option<String>,
}

/// Positioned text run extracted from a PDF page content stream.
/// Coordinates are in top-left page points.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TextSpan {
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub baseline_y: f32,
    pub font_name: String,
    pub font_size: f32,
    pub bold: bool,
    pub italic: bool,
    pub monospace: bool,
    pub color: RgbColor,
    pub text: String,
}

impl TextSpan {
    pub fn bbox(&self) -> PdfRect {
        PdfRect {
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
        }
    }
}

/// Individual vector path command in top-left page points.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum PathCommand {
    MoveTo(f32, f32),
    LineTo(f32, f32),
    CurveTo(f32, f32, f32, f32, f32, f32),
    Close,
}

/// Vector graphic primitive painted on a PDF page.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum GraphicOp {
    Rect {
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        fill: Option<RgbColor>,
        stroke: Option<RgbColor>,
        stroke_width: f32,
    },
    Path {
        commands: Vec<PathCommand>,
        fill: Option<RgbColor>,
        fill_even_odd: bool,
        stroke: Option<RgbColor>,
        stroke_width: f32,
    },
}

/// A single parsed PDF page with dimensions, vector graphics, and text spans.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ParsedPage {
    pub index: usize,
    pub width: f32,
    pub height: f32,
    pub media_box: PdfRect,
    pub crop_box: Option<PdfRect>,
    pub rotation: i32,
    pub text_spans: Vec<TextSpan>,
    pub graphics: Vec<GraphicOp>,
    pub plain_text: String,
}

/// Complete parsed representation of a PDF document.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ParsedPdf {
    pub version: String,
    pub metadata: PdfMetadata,
    pub pages: Vec<ParsedPage>,
    pub warnings: Vec<String>,
}

impl ParsedPdf {
    pub fn page_count(&self) -> usize {
        self.pages.len()
    }

    pub fn page(&self, index: usize) -> Option<&ParsedPage> {
        self.pages.get(index)
    }

    pub fn title_or_fallback<'a>(&'a self, fallback: &'a str) -> &'a str {
        self.metadata
            .title
            .as_deref()
            .filter(|t| !t.trim().is_empty())
            .unwrap_or(fallback)
    }
}

// ============================================================================
// Search, Annotations & SVG Rendering Options
// ============================================================================

/// A full-text search hit with page index, context snippet, and highlight rectangle.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PdfSearchMatch {
    pub page_index: usize,
    pub span_index: usize,
    pub match_text: String,
    pub snippet: String,
    pub bbox: PdfRect,
}

/// Annotation overlay kind supported by Squint.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub enum PdfAnnotationKind {
    #[default]
    Highlight,
    Underline,
    StickyNote,
}

/// User annotation overlay placed on a PDF page in top-left page-point coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PdfAnnotation {
    pub id: String,
    pub page_index: usize,
    pub kind: PdfAnnotationKind,
    pub bbox: PdfRect,
    pub color: String,
    pub note: Option<String>,
    pub author: Option<String>,
}

/// Options controlling SVG rendering in `render_page_svg`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RenderOptions {
    /// Zoom scale multiplier (1.0 = 100%, 1 pt -> 1 px).
    pub scale: f32,
    /// Enable smart dark-mode reading palette.
    pub dark_mode: bool,
    /// Search match highlights (filtered automatically by `page_index`).
    pub search_matches: Vec<PdfSearchMatch>,
    /// Optional index into `search_matches` to render with active emphasis.
    pub active_match_index: Option<usize>,
    /// Additional highlight rectangles directly on this page.
    pub extra_highlights: Vec<PdfRect>,
    /// User highlight/underline/sticky-note annotations (filtered by `page_index`).
    pub annotations: Vec<PdfAnnotation>,
    /// Whether to display user annotations.
    pub show_annotations: bool,
    /// Whether to draw a subtle border around the page.
    pub show_page_border: bool,
}

impl Default for RenderOptions {
    fn default() -> Self {
        Self {
            scale: 1.0,
            dark_mode: false,
            search_matches: Vec::new(),
            active_match_index: None,
            extra_highlights: Vec::new(),
            annotations: Vec::new(),
            show_annotations: true,
            show_page_border: true,
        }
    }
}
