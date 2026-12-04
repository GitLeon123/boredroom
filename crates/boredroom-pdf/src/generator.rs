//! Pure-Rust spec-compliant PDF 1.4 generator.
//!
//! Generates genuine PDF 1.4 documents with proper indirect object tables, exact 20-byte
//! `xref` entries, `/Info` metadata, built-in Type 1 fonts (`Helvetica`, `Helvetica-Bold`,
//! `Helvetica-Oblique`, `Courier`, `Courier-Bold`), optional FlateDecode compression,
//! word wrapping, tables, headers/footers, and high-level builders for Typo, Cellmate,
//! Slideways, and the pre-loaded Boredroom Employee Handbook.

use std::fmt::Write as FmtWrite;
use std::io::Write as IoWrite;

use flate2::write::ZlibEncoder;
use flate2::Compression;

use crate::encoding::{
    encode_pdf_literal_string, layout_width_scale, measure_text_width, truncate_text, wrap_text,
    BuiltinFont,
};
use crate::types::{PdfDocBlock, PdfMetadata, PdfSlide, RgbColor, SlideLayout};

/// US Letter portrait width in points (8.5 in).
pub const LETTER_WIDTH: f32 = 612.0;
/// US Letter portrait height in points (11 in).
pub const LETTER_HEIGHT: f32 = 792.0;
/// Widescreen 16:9 presentation slide width in points.
pub const SLIDE_WIDTH: f32 = 960.0;
/// Widescreen 16:9 presentation slide height in points.
pub const SLIDE_HEIGHT: f32 = 540.0;

/// Horizontal text alignment within a bounding box.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextAlign {
    Left,
    Center,
    Right,
}

/// Low-level drawing canvas for a single PDF page.
///
/// Accepts **top-left page-point coordinates** (`y = 0` at top of page) and converts
/// them to PDF bottom-left coordinates automatically when emitting operators.
#[derive(Debug, Clone)]
pub struct PdfPageCanvas {
    pub width: f32,
    pub height: f32,
    ops: String,
}

impl PdfPageCanvas {
    pub fn new(width: f32, height: f32) -> Self {
        Self {
            width,
            height,
            ops: String::with_capacity(4096),
        }
    }

    #[inline]
    fn pdf_y(&self, y_top: f32) -> f32 {
        self.height - y_top
    }

    /// Emits raw PDF content stream operators directly (advanced usage / tests).
    pub fn push_raw_op(&mut self, op: &str) {
        self.ops.push_str(op);
        if !op.ends_with('\n') {
            self.ops.push('\n');
        }
    }

    /// Draws a filled rectangle at top-left `(x, y)` with `(width, height)`.
    pub fn fill_rect(&mut self, x: f32, y: f32, width: f32, height: f32, color: RgbColor) {
        let py = self.pdf_y(y + height);
        let _ = writeln!(
            self.ops,
            "q {:.4} {:.4} {:.4} rg {:.2} {:.2} {:.2} {:.2} re f Q",
            color.r, color.g, color.b, x, py, width, height
        );
    }

    /// Draws a stroked rectangle outline.
    pub fn stroke_rect(
        &mut self,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        color: RgbColor,
        line_width: f32,
    ) {
        let py = self.pdf_y(y + height);
        let _ = writeln!(
            self.ops,
            "q {:.4} {:.4} {:.4} RG {:.2} w {:.2} {:.2} {:.2} {:.2} re S Q",
            color.r, color.g, color.b, line_width, x, py, width, height
        );
    }

    /// Draws a filled and stroked rectangle.
    pub fn fill_stroke_rect(
        &mut self,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        fill: RgbColor,
        stroke: RgbColor,
        line_width: f32,
    ) {
        let py = self.pdf_y(y + height);
        let _ = writeln!(
            self.ops,
            "q {:.4} {:.4} {:.4} rg {:.4} {:.4} {:.4} RG {:.2} w {:.2} {:.2} {:.2} {:.2} re B Q",
            fill.r, fill.g, fill.b, stroke.r, stroke.g, stroke.b, line_width, x, py, width, height
        );
    }

    /// Draws a straight line between two top-left points.
    pub fn draw_line(
        &mut self,
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        color: RgbColor,
        line_width: f32,
    ) {
        let py1 = self.pdf_y(y1);
        let py2 = self.pdf_y(y2);
        let _ = writeln!(
            self.ops,
            "q {:.4} {:.4} {:.4} RG {:.2} w {:.2} {:.2} m {:.2} {:.2} l S Q",
            color.r, color.g, color.b, line_width, x1, py1, x2, py2
        );
    }

    /// Draws a small vector checkmark inside a checkbox rectangle.
    pub fn draw_checkmark(&mut self, x: f32, y: f32, size: f32, color: RgbColor) {
        let p1x = x + size * 0.22;
        let p1y = self.pdf_y(y + size * 0.54);
        let p2x = x + size * 0.44;
        let p2y = self.pdf_y(y + size * 0.76);
        let p3x = x + size * 0.80;
        let p3y = self.pdf_y(y + size * 0.26);
        let _ = writeln!(
            self.ops,
            "q {:.4} {:.4} {:.4} RG 1.40 w {:.2} {:.2} m {:.2} {:.2} l {:.2} {:.2} l S Q",
            color.r, color.g, color.b, p1x, p1y, p2x, p2y, p3x, p3y
        );
    }

    /// Draws a single line of text with top edge at `y_top`.
    pub fn draw_text(
        &mut self,
        x: f32,
        y_top: f32,
        text: &str,
        font: BuiltinFont,
        size: f32,
        color: RgbColor,
    ) {
        if text.is_empty() {
            return;
        }
        let baseline_y_top = y_top + size * 0.82;
        let pdf_baseline_y = self.pdf_y(baseline_y_top);
        let encoded = encode_pdf_literal_string(text);
        let _ = writeln!(
            self.ops,
            "q {:.4} {:.4} {:.4} rg BT /{} {:.2} Tf 1 0 0 1 {:.2} {:.2} Tm {} Tj ET Q",
            color.r,
            color.g,
            color.b,
            font.resource_name(),
            size,
            x,
            pdf_baseline_y,
            encoded
        );
    }

    /// Draws aligned single-line text within `[x, x + box_width]`.
    pub fn draw_text_aligned(
        &mut self,
        x: f32,
        y_top: f32,
        box_width: f32,
        align: TextAlign,
        text: &str,
        font: BuiltinFont,
        size: f32,
        color: RgbColor,
    ) {
        let tw = measure_text_width(text, size, font.is_bold(), font.is_monospace())
            * layout_width_scale(font.is_bold(), font.is_monospace());
        let draw_x = match align {
            TextAlign::Left => x,
            TextAlign::Center => x + ((box_width - tw) * 0.5).max(0.0),
            TextAlign::Right => x + (box_width - tw).max(0.0),
        };
        self.draw_text(draw_x, y_top, text, font, size, color);
    }

    /// Draws word-wrapped text and returns the resulting `y_top` after the last line.
    pub fn draw_wrapped_text(
        &mut self,
        x: f32,
        y_top: f32,
        max_width: f32,
        line_height: f32,
        text: &str,
        font: BuiltinFont,
        size: f32,
        color: RgbColor,
    ) -> f32 {
        let lines = wrap_text(text, max_width, size, font.is_bold(), font.is_monospace());
        let mut cursor_y = y_top;
        for line in &lines {
            if !line.is_empty() {
                self.draw_text(x, cursor_y, line, font, size, color);
            }
            cursor_y += line_height;
        }
        cursor_y
    }

    pub fn into_bytes(self) -> Vec<u8> {
        self.ops.into_bytes()
    }
}

/// Spec-compliant PDF 1.4 multi-page document builder.
#[derive(Debug, Clone)]
pub struct PdfDocumentBuilder {
    pub metadata: PdfMetadata,
    pub pages: Vec<PdfPageCanvas>,
    pub compress_streams: bool,
}

impl Default for PdfDocumentBuilder {
    fn default() -> Self {
        Self::new()
    }
}

impl PdfDocumentBuilder {
    pub fn new() -> Self {
        Self {
            metadata: PdfMetadata {
                creator: Some("Boredroom Pure-Rust PDF Engine".to_string()),
                producer: Some("boredroom-pdf 0.1.0".to_string()),
                ..PdfMetadata::default()
            },
            pages: Vec::new(),
            compress_streams: false,
        }
    }

    pub fn with_title(mut self, title: impl Into<String>) -> Self {
        self.metadata.title = Some(title.into());
        self
    }

    pub fn with_author(mut self, author: impl Into<String>) -> Self {
        self.metadata.author = Some(author.into());
        self
    }

    pub fn with_subject(mut self, subject: impl Into<String>) -> Self {
        self.metadata.subject = Some(subject.into());
        self
    }

    pub fn with_compression(mut self, compress: bool) -> Self {
        self.compress_streams = compress;
        self
    }

    pub fn add_page(&mut self, width: f32, height: f32) -> &mut PdfPageCanvas {
        self.pages.push(PdfPageCanvas::new(width, height));
        self.pages.last_mut().expect("just pushed page")
    }

    /// Serializes the document into a valid PDF 1.4 byte stream.
    pub fn finish(mut self) -> Vec<u8> {
        if self.pages.is_empty() {
            self.add_page(LETTER_WIDTH, LETTER_HEIGHT);
        }

        // Fixed object IDs:
        // 1 = Catalog
        // 2 = Pages
        // 3..=7 = Built-in Type 1 fonts (F1..F5)
        // 8 = Info dictionary
        // For each page i (0..N):
        //   content_id = 9 + i * 2
        //   page_id    = 10 + i * 2
        let fonts = [
            BuiltinFont::Helvetica,
            BuiltinFont::HelveticaBold,
            BuiltinFont::HelveticaOblique,
            BuiltinFont::Courier,
            BuiltinFont::CourierBold,
        ];
        let num_pages = self.pages.len();
        let total_objects = 8 + num_pages * 2;
        let mut offsets: Vec<usize> = vec![0; total_objects + 1];

        let mut buf: Vec<u8> = Vec::with_capacity(16 * 1024);
        buf.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

        // 1 0 obj: Catalog
        offsets[1] = buf.len();
        buf.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

        // 2 0 obj: Pages
        offsets[2] = buf.len();
        let mut kids = String::new();
        for i in 0..num_pages {
            let page_id = 10 + i * 2;
            let _ = write!(kids, "{page_id} 0 R ");
        }
        let pages_obj = format!(
            "2 0 obj\n<< /Type /Pages /Kids [ {kids}] /Count {num_pages} >>\nendobj\n"
        );
        buf.extend_from_slice(pages_obj.as_bytes());

        // 3..=7 0 obj: Type 1 standard fonts
        for (idx, font) in fonts.iter().enumerate() {
            let obj_id = 3 + idx;
            offsets[obj_id] = buf.len();
            let font_obj = format!(
                "{obj_id} 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /{} /Encoding /WinAnsiEncoding >>\nendobj\n",
                font.base_font_name()
            );
            buf.extend_from_slice(font_obj.as_bytes());
        }

        // 8 0 obj: Info metadata dictionary
        offsets[8] = buf.len();
        let mut info = String::from("8 0 obj\n<< ");
        if let Some(ref t) = self.metadata.title {
            let _ = write!(info, "/Title {} ", encode_pdf_literal_string(t));
        }
        if let Some(ref a) = self.metadata.author {
            let _ = write!(info, "/Author {} ", encode_pdf_literal_string(a));
        }
        if let Some(ref s) = self.metadata.subject {
            let _ = write!(info, "/Subject {} ", encode_pdf_literal_string(s));
        }
        if let Some(ref c) = self.metadata.creator {
            let _ = write!(info, "/Creator {} ", encode_pdf_literal_string(c));
        }
        if let Some(ref p) = self.metadata.producer {
            let _ = write!(info, "/Producer {} ", encode_pdf_literal_string(p));
        }
        info.push_str(">>\nendobj\n");
        buf.extend_from_slice(info.as_bytes());

        // Pages & Content Streams
        let compress = self.compress_streams;
        for (i, page) in self.pages.into_iter().enumerate() {
            let content_id = 9 + i * 2;
            let page_id = 10 + i * 2;
            let pw = page.width;
            let ph = page.height;
            let raw_stream = page.into_bytes();

            // Content stream object
            offsets[content_id] = buf.len();
            if compress {
                let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
                let _ = encoder.write_all(&raw_stream);
                let compressed = encoder.finish().unwrap_or(raw_stream);
                let header = format!(
                    "{content_id} 0 obj\n<< /Length {} /Filter /FlateDecode >>\nstream\n",
                    compressed.len()
                );
                buf.extend_from_slice(header.as_bytes());
                buf.extend_from_slice(&compressed);
                buf.extend_from_slice(b"\nendstream\nendobj\n");
            } else {
                let header = format!(
                    "{content_id} 0 obj\n<< /Length {} >>\nstream\n",
                    raw_stream.len()
                );
                buf.extend_from_slice(header.as_bytes());
                buf.extend_from_slice(&raw_stream);
                buf.extend_from_slice(b"\nendstream\nendobj\n");
            }

            // Page dictionary object
            offsets[page_id] = buf.len();
            let page_obj = format!(
                "{page_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {pw:.2} {ph:.2}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R /F5 7 0 R >> >> /Contents {content_id} 0 R >>\nendobj\n"
            );
            buf.extend_from_slice(page_obj.as_bytes());
        }

        // Cross-reference table (exact 20-byte entries per PDF 1.4 spec)
        let xref_offset = buf.len();
        let _ = writeln_bytes(&mut buf, format!("xref\n0 {}", total_objects + 1));
        buf.extend_from_slice(b"0000000000 65535 f \n");
        for offset in &offsets[1..=total_objects] {
            let entry = format!("{offset:010} 00000 n \n");
            buf.extend_from_slice(entry.as_bytes());
        }

        // Trailer
        let trailer = format!(
            "trailer\n<< /Size {} /Root 1 0 R /Info 8 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n",
            total_objects + 1
        );
        buf.extend_from_slice(trailer.as_bytes());
        buf
    }
}

fn writeln_bytes(buf: &mut Vec<u8>, s: String) {
    buf.extend_from_slice(s.as_bytes());
    buf.push(b'\n');
}

// ============================================================================
// High-Level Builder 1: Typo Document PDF
// ============================================================================

struct DocFlow {
    doc: PdfDocumentBuilder,
    margin_x: f32,
    margin_top: f32,
    margin_bottom: f32,
    cursor_y: f32,
}

impl DocFlow {
    fn new(title: &str, author: &str) -> Self {
        let mut doc = PdfDocumentBuilder::new()
            .with_title(title)
            .with_author(author)
            .with_subject("Exported from Boredroom Typo");
        doc.add_page(LETTER_WIDTH, LETTER_HEIGHT);
        Self {
            doc,
            margin_x: 54.0,
            margin_top: 56.0,
            margin_bottom: 58.0,
            cursor_y: 56.0,
        }
    }

    fn content_width(&self) -> f32 {
        LETTER_WIDTH - self.margin_x * 2.0
    }

    fn max_y(&self) -> f32 {
        LETTER_HEIGHT - self.margin_bottom
    }

    fn page(&mut self) -> &mut PdfPageCanvas {
        self.doc.pages.last_mut().expect("at least one page")
    }

    fn new_page(&mut self) {
        self.doc.add_page(LETTER_WIDTH, LETTER_HEIGHT);
        self.cursor_y = self.margin_top + 10.0;
    }

    fn ensure_space(&mut self, needed: f32) {
        if self.cursor_y + needed > self.max_y() {
            self.new_page();
        }
    }

    fn render_table(&mut self, headers: &[String], rows: &[Vec<String>]) {
        let col_count = headers
            .len()
            .max(rows.iter().map(Vec::len).max().unwrap_or(0));
        if col_count == 0 {
            return;
        }
        let cw = self.content_width();
        let col_widths = compute_column_widths(headers, rows, col_count, cw);
        let font_size = if col_count > 5 { 8.5 } else { 9.5 };
        let header_h = 24.0;
        let line_h = font_size * 1.38;
        let cell_pad_x = 7.0;
        let cell_pad_y = 6.0;

        self.ensure_space(header_h + 24.0);
        self.draw_table_header(headers, &col_widths, header_h, font_size, cell_pad_x);

        for (row_idx, row) in rows.iter().enumerate() {
            let mut wrapped_cells: Vec<Vec<String>> = Vec::with_capacity(col_count);
            let mut max_lines = 1usize;
            for c in 0..col_count {
                let text = row.get(c).map(String::as_str).unwrap_or("");
                let avail = (col_widths[c] - cell_pad_x * 2.0).max(16.0);
                let lines = wrap_text(text, avail, font_size, false, false);
                max_lines = max_lines.max(lines.len());
                wrapped_cells.push(lines);
            }
            let row_h = (max_lines as f32 * line_h + cell_pad_y * 2.0).max(22.0);
            if self.cursor_y + row_h > self.max_y() {
                self.new_page();
                self.draw_table_header(headers, &col_widths, header_h, font_size, cell_pad_x);
            }

            let y = self.cursor_y;
            let bg = if row_idx % 2 == 1 {
                RgbColor::SLATE_100
            } else {
                RgbColor::WHITE
            };
            let mx = self.margin_x;
            let page = self.page();
            page.fill_rect(mx, y, cw, row_h, bg);
            page.stroke_rect(mx, y, cw, row_h, RgbColor::SLATE_300, 0.5);

            let mut cx = mx;
            for (c, lines) in wrapped_cells.iter().enumerate() {
                let w = col_widths[c];
                if c > 0 {
                    page.draw_line(cx, y, cx, y + row_h, RgbColor::SLATE_300, 0.5);
                }
                let raw = row.get(c).map(String::as_str).unwrap_or("");
                let align = if looks_numeric(raw) {
                    TextAlign::Right
                } else {
                    TextAlign::Left
                };
                for (li, line) in lines.iter().enumerate() {
                    page.draw_text_aligned(
                        cx + cell_pad_x,
                        y + cell_pad_y + li as f32 * line_h,
                        (w - cell_pad_x * 2.0).max(8.0),
                        align,
                        line,
                        BuiltinFont::Helvetica,
                        font_size,
                        RgbColor::SLATE_900,
                    );
                }
                cx += w;
            }
            self.cursor_y += row_h;
        }
        self.cursor_y += 10.0;
    }

    fn draw_table_header(
        &mut self,
        headers: &[String],
        col_widths: &[f32],
        header_h: f32,
        font_size: f32,
        cell_pad_x: f32,
    ) {
        let y = self.cursor_y;
        let mx = self.margin_x;
        let cw = self.content_width();
        let page = self.page();
        page.fill_rect(mx, y, cw, header_h, RgbColor::SLATE_900);

        let mut cx = mx;
        for (c, &w) in col_widths.iter().enumerate() {
            let label = headers.get(c).map(String::as_str).unwrap_or("");
            let fitted = truncate_text(label, (w - cell_pad_x * 2.0).max(12.0), font_size, true, false);
            page.draw_text(
                cx + cell_pad_x,
                y + (header_h - font_size) * 0.48,
                &fitted,
                BuiltinFont::HelveticaBold,
                font_size,
                RgbColor::WHITE,
            );
            cx += w;
        }
        self.cursor_y += header_h;
    }

    fn stamp_chrome(&mut self, title: &str, footer_left: &str) {
        let total = self.doc.pages.len();
        let mx = self.margin_x;
        let cw = self.content_width();
        let short_title = truncate_text(title, cw * 0.72, 8.5, false, false);

        for (idx, page) in self.doc.pages.iter_mut().enumerate() {
            if idx > 0 {
                page.draw_text(
                    mx,
                    24.0,
                    &short_title,
                    BuiltinFont::Helvetica,
                    8.5,
                    RgbColor::SLATE_500,
                );
                page.draw_line(mx, 39.0, mx + cw, 39.0, RgbColor::SLATE_300, 0.5);
            }
            let footer_y = LETTER_HEIGHT - 36.0;
            page.draw_line(
                mx,
                footer_y - 7.0,
                mx + cw,
                footer_y - 7.0,
                RgbColor::SLATE_300,
                0.5,
            );
            page.draw_text(
                mx,
                footer_y,
                footer_left,
                BuiltinFont::Helvetica,
                8.5,
                RgbColor::SLATE_500,
            );
            let page_label = format!("Page {} of {}", idx + 1, total);
            page.draw_text_aligned(
                mx,
                footer_y,
                cw,
                TextAlign::Right,
                &page_label,
                BuiltinFont::Helvetica,
                8.5,
                RgbColor::SLATE_500,
            );
        }
    }
}

/// Generates a cleanly typeset multi-page PDF document from Typo blocks.
pub fn generate_document_pdf(title: &str, subtitle: &str, blocks: &[PdfDocBlock]) -> Vec<u8> {
    let mut flow = DocFlow::new(title, "Boredroom Typo");
    let cw = flow.content_width();
    let mx = flow.margin_x;

    // Top accent bar & document title block
    {
        let y0 = flow.cursor_y;
        let page = flow.page();
        page.fill_rect(mx, y0, 44.0, 4.0, RgbColor::OCEAN_600);
    }
    flow.cursor_y += 14.0;

    if !title.trim().is_empty() {
        let lines = wrap_text(title, cw, 22.0, true, false);
        for line in &lines {
            flow.ensure_space(28.0);
            let y = flow.cursor_y;
            flow.page()
                .draw_text(mx, y, line, BuiltinFont::HelveticaBold, 22.0, RgbColor::SLATE_900);
            flow.cursor_y += 27.0;
        }
    }

    if !subtitle.trim().is_empty() {
        let lines = wrap_text(subtitle, cw, 11.5, false, false);
        for line in &lines {
            flow.ensure_space(17.0);
            let y = flow.cursor_y;
            flow.page().draw_text(
                mx,
                y,
                line,
                BuiltinFont::HelveticaOblique,
                11.5,
                RgbColor::SLATE_500,
            );
            flow.cursor_y += 16.0;
        }
    }

    flow.cursor_y += 6.0;
    {
        let y = flow.cursor_y;
        flow.page()
            .draw_line(mx, y, mx + cw, y, RgbColor::SLATE_300, 0.8);
    }
    flow.cursor_y += 16.0;

    for block in blocks {
        render_doc_block(&mut flow, block);
    }

    flow.stamp_chrome(title, "Generated by Boredroom Typo");
    flow.doc.finish()
}

fn render_doc_block(flow: &mut DocFlow, block: &PdfDocBlock) {
    let mx = flow.margin_x;
    let cw = flow.content_width();

    match block {
        PdfDocBlock::Heading { level, text } => {
            let (size, line_h, space_before, space_after, accent_rule) = match *level {
                1 => (17.0, 22.0, 12.0, 8.0, true),
                2 => (13.5, 18.0, 10.0, 6.0, false),
                _ => (11.5, 15.5, 7.0, 4.0, false),
            };
            let lines = wrap_text(text, cw, size, true, false);
            let block_h = space_before + lines.len() as f32 * line_h + space_after + 24.0;
            flow.ensure_space(block_h.min(120.0));
            flow.cursor_y += space_before;
            for line in &lines {
                let y = flow.cursor_y;
                flow.page().draw_text(
                    mx,
                    y,
                    line,
                    BuiltinFont::HelveticaBold,
                    size,
                    RgbColor::SLATE_900,
                );
                flow.cursor_y += line_h;
            }
            if accent_rule {
                let y = flow.cursor_y + 1.0;
                flow.page()
                    .draw_line(mx, y, mx + cw, y, RgbColor::SLATE_300, 0.6);
                flow.cursor_y += 4.0;
            }
            flow.cursor_y += space_after;
        }
        PdfDocBlock::Paragraph(text) => {
            let size = 10.5;
            let line_h = 15.5;
            let lines = wrap_text(text, cw, size, false, false);
            for line in &lines {
                flow.ensure_space(line_h);
                let y = flow.cursor_y;
                if !line.is_empty() {
                    flow.page().draw_text(
                        mx,
                        y,
                        line,
                        BuiltinFont::Helvetica,
                        size,
                        RgbColor::SLATE_700,
                    );
                }
                flow.cursor_y += line_h;
            }
            flow.cursor_y += 7.0;
        }
        PdfDocBlock::BulletItem(text) => {
            let size = 10.5;
            let line_h = 15.0;
            let indent = 16.0;
            let lines = wrap_text(text, cw - indent, size, false, false);
            for (i, line) in lines.iter().enumerate() {
                flow.ensure_space(line_h);
                let y = flow.cursor_y;
                let page = flow.page();
                if i == 0 {
                    page.draw_text(
                        mx + 4.0,
                        y,
                        "\u{2022}",
                        BuiltinFont::HelveticaBold,
                        size,
                        RgbColor::OCEAN_600,
                    );
                }
                page.draw_text(
                    mx + indent,
                    y,
                    line,
                    BuiltinFont::Helvetica,
                    size,
                    RgbColor::SLATE_700,
                );
                flow.cursor_y += line_h;
            }
            flow.cursor_y += 3.5;
        }
        PdfDocBlock::NumberedItem { index, text } => {
            let size = 10.5;
            let line_h = 15.0;
            let indent = 22.0;
            let lines = wrap_text(text, cw - indent, size, false, false);
            let marker = format!("{index}.");
            for (i, line) in lines.iter().enumerate() {
                flow.ensure_space(line_h);
                let y = flow.cursor_y;
                let page = flow.page();
                if i == 0 {
                    page.draw_text(
                        mx + 2.0,
                        y,
                        &marker,
                        BuiltinFont::HelveticaBold,
                        size,
                        RgbColor::SLATE_900,
                    );
                }
                page.draw_text(
                    mx + indent,
                    y,
                    line,
                    BuiltinFont::Helvetica,
                    size,
                    RgbColor::SLATE_700,
                );
                flow.cursor_y += line_h;
            }
            flow.cursor_y += 3.5;
        }
        PdfDocBlock::CheckItem { checked, text } => {
            let size = 10.5;
            let line_h = 15.5;
            let indent = 22.0;
            let lines = wrap_text(text, cw - indent, size, false, false);
            for (i, line) in lines.iter().enumerate() {
                flow.ensure_space(line_h);
                let y = flow.cursor_y;
                let page = flow.page();
                if i == 0 {
                    let box_size = 10.5;
                    let bx = mx + 2.0;
                    let by = y + 1.5;
                    if *checked {
                        page.fill_rect(bx, by, box_size, box_size, RgbColor::SAGE_600);
                        page.draw_checkmark(bx, by, box_size, RgbColor::WHITE);
                    } else {
                        page.stroke_rect(bx, by, box_size, box_size, RgbColor::SLATE_500, 1.0);
                    }
                }
                let text_color = if *checked {
                    RgbColor::SLATE_500
                } else {
                    RgbColor::SLATE_700
                };
                page.draw_text(
                    mx + indent,
                    y,
                    line,
                    BuiltinFont::Helvetica,
                    size,
                    text_color,
                );
                flow.cursor_y += line_h;
            }
            flow.cursor_y += 4.0;
        }
        PdfDocBlock::Quote(text) => {
            let size = 10.5;
            let line_h = 15.5;
            let pad = 12.0;
            let lines = wrap_text(text, cw - pad * 2.0 - 4.0, size, false, false);
            let box_h = lines.len() as f32 * line_h + pad * 1.4;
            flow.ensure_space(box_h);
            let y0 = flow.cursor_y;
            let page = flow.page();
            page.fill_rect(mx, y0, cw, box_h, RgbColor::SLATE_100);
            page.fill_rect(mx, y0, 3.5, box_h, RgbColor::OCEAN_600);
            let mut ty = y0 + pad * 0.7;
            for line in &lines {
                page.draw_text(
                    mx + pad + 4.0,
                    ty,
                    line,
                    BuiltinFont::HelveticaOblique,
                    size,
                    RgbColor::SLATE_700,
                );
                ty += line_h;
            }
            flow.cursor_y = y0 + box_h + 10.0;
        }
        PdfDocBlock::Callout { label, title, body } => {
            let title_size = 10.5;
            let body_size = 9.8;
            let line_h = 14.5;
            let pad = 12.0;
            let inner_w = cw - pad * 2.0 - 4.0;
            let header_text = if label.trim().is_empty() {
                title.clone()
            } else {
                format!("[{}] {}", label.trim(), title)
            };
            let title_lines = wrap_text(&header_text, inner_w, title_size, true, false);
            let body_lines = wrap_text(body, inner_w, body_size, false, false);
            let box_h = pad * 1.6
                + title_lines.len() as f32 * 15.0
                + 3.0
                + body_lines.len() as f32 * line_h;
            flow.ensure_space(box_h);
            let y0 = flow.cursor_y;
            let page = flow.page();
            page.fill_stroke_rect(
                mx,
                y0,
                cw,
                box_h,
                RgbColor::OCEAN_50,
                RgbColor::SLATE_300,
                0.6,
            );
            page.fill_rect(mx, y0, 4.0, box_h, RgbColor::OCEAN_600);
            let mut ty = y0 + pad * 0.8;
            for line in &title_lines {
                page.draw_text(
                    mx + pad + 4.0,
                    ty,
                    line,
                    BuiltinFont::HelveticaBold,
                    title_size,
                    RgbColor::SLATE_900,
                );
                ty += 15.0;
            }
            ty += 2.0;
            for line in &body_lines {
                page.draw_text(
                    mx + pad + 4.0,
                    ty,
                    line,
                    BuiltinFont::Helvetica,
                    body_size,
                    RgbColor::SLATE_700,
                );
                ty += line_h;
            }
            flow.cursor_y = y0 + box_h + 10.0;
        }
        PdfDocBlock::CodeBlock(code) => {
            let size = 9.0;
            let line_h = 13.0;
            let pad = 10.0;
            let inner_w = cw - pad * 2.0;
            let mut lines = Vec::new();
            for raw_line in code.lines() {
                if raw_line.is_empty() {
                    lines.push(String::new());
                } else {
                    lines.extend(wrap_text(raw_line, inner_w, size, false, true));
                }
            }
            if lines.is_empty() {
                lines.push(String::new());
            }
            let box_h = lines.len() as f32 * line_h + pad * 1.6;
            flow.ensure_space(box_h);
            let y0 = flow.cursor_y;
            let page = flow.page();
            page.fill_stroke_rect(
                mx,
                y0,
                cw,
                box_h,
                RgbColor::SLATE_100,
                RgbColor::SLATE_300,
                0.6,
            );
            let mut ty = y0 + pad * 0.8;
            for line in &lines {
                if !line.is_empty() {
                    page.draw_text(
                        mx + pad,
                        ty,
                        line,
                        BuiltinFont::Courier,
                        size,
                        RgbColor::SLATE_900,
                    );
                }
                ty += line_h;
            }
            flow.cursor_y = y0 + box_h + 10.0;
        }
        PdfDocBlock::Divider => {
            flow.ensure_space(16.0);
            let y = flow.cursor_y + 6.0;
            flow.page()
                .draw_line(mx, y, mx + cw, y, RgbColor::SLATE_300, 0.8);
            flow.cursor_y += 16.0;
        }
        PdfDocBlock::Table { headers, rows } => {
            flow.render_table(headers, rows);
        }
    }
}

// ============================================================================
// High-Level Builder 2: Cellmate Spreadsheet PDF
// ============================================================================

/// Generates a clean grid-table PDF from Cellmate headers and rows.
/// Automatically switches to landscape orientation for wide sheets (> 5 columns)
/// and splits gracefully across multiple pages with repeated headers.
pub fn generate_spreadsheet_pdf(
    title: &str,
    headers: &[String],
    rows: &[Vec<String>],
) -> Vec<u8> {
    let col_count = headers
        .len()
        .max(rows.iter().map(Vec::len).max().unwrap_or(0))
        .max(1);
    let landscape = col_count > 5;
    let (page_w, page_h) = if landscape {
        (LETTER_HEIGHT, LETTER_WIDTH)
    } else {
        (LETTER_WIDTH, LETTER_HEIGHT)
    };
    let margin_x = 40.0;
    let margin_top = 42.0;
    let margin_bottom = 48.0;
    let content_w = page_w - margin_x * 2.0;

    let mut doc = PdfDocumentBuilder::new()
        .with_title(title)
        .with_author("Boredroom Cellmate")
        .with_subject("Spreadsheet Export");

    // If extremely wide (> 10 columns), split horizontally into column chunks so nothing is crushed.
    let max_cols_per_page = if landscape { 10 } else { 6 };
    let col_chunks: Vec<(usize, usize)> = (0..col_count)
        .step_by(max_cols_per_page)
        .map(|start| (start, (start + max_cols_per_page).min(col_count)))
        .collect();

    let font_size = if col_count > 7 { 8.5 } else { 9.5 };
    let line_h = font_size * 1.35;
    let header_h = 24.0;
    let pad_x = 6.0;
    let pad_y = 5.0;

    for (chunk_idx, &(c_start, c_end)) in col_chunks.iter().enumerate() {
        let sub_headers: Vec<String> = (c_start..c_end)
            .map(|c| {
                headers
                    .get(c)
                    .cloned()
                    .unwrap_or_else(|| column_letter(c))
            })
            .collect();
        let sub_rows: Vec<Vec<String>> = rows
            .iter()
            .map(|r| {
                (c_start..c_end)
                    .map(|c| r.get(c).cloned().unwrap_or_default())
                    .collect()
            })
            .collect();

        let sub_col_count = c_end - c_start;
        let col_widths = compute_column_widths(&sub_headers, &sub_rows, sub_col_count, content_w);

        let mut cursor_y = start_sheet_page(
            &mut doc,
            page_w,
            page_h,
            margin_x,
            margin_top,
            content_w,
            title,
            rows.len(),
            col_count,
            if col_chunks.len() > 1 {
                Some((chunk_idx + 1, col_chunks.len()))
            } else {
                None
            },
            &sub_headers,
            &col_widths,
            header_h,
            font_size,
            pad_x,
        );

        let max_y = page_h - margin_bottom;
        for (row_idx, row) in sub_rows.iter().enumerate() {
            let mut wrapped: Vec<Vec<String>> = Vec::with_capacity(sub_col_count);
            let mut max_lines = 1usize;
            for (c, cell) in row.iter().enumerate() {
                let avail = (col_widths[c] - pad_x * 2.0).max(16.0);
                let mut lines = wrap_text(cell, avail, font_size, false, false);
                if lines.len() > 3 {
                    lines.truncate(3);
                    if let Some(last) = lines.last_mut() {
                        *last = truncate_text(last, avail, font_size, false, false);
                    }
                }
                max_lines = max_lines.max(lines.len());
                wrapped.push(lines);
            }
            let row_h = (max_lines as f32 * line_h + pad_y * 2.0).max(20.0);
            if cursor_y + row_h > max_y {
                cursor_y = start_sheet_page(
                    &mut doc,
                    page_w,
                    page_h,
                    margin_x,
                    margin_top,
                    content_w,
                    title,
                    rows.len(),
                    col_count,
                    if col_chunks.len() > 1 {
                        Some((chunk_idx + 1, col_chunks.len()))
                    } else {
                        None
                    },
                    &sub_headers,
                    &col_widths,
                    header_h,
                    font_size,
                    pad_x,
                );
            }

            let page = doc.pages.last_mut().expect("page exists");
            let bg = if row_idx % 2 == 1 {
                RgbColor::SLATE_100
            } else {
                RgbColor::WHITE
            };
            page.fill_rect(margin_x, cursor_y, content_w, row_h, bg);
            page.stroke_rect(margin_x, cursor_y, content_w, row_h, RgbColor::SLATE_300, 0.5);

            let mut cx = margin_x;
            for (c, lines) in wrapped.iter().enumerate() {
                let w = col_widths[c];
                if c > 0 {
                    page.draw_line(cx, cursor_y, cx, cursor_y + row_h, RgbColor::SLATE_300, 0.5);
                }
                let align = if looks_numeric(&row[c]) {
                    TextAlign::Right
                } else {
                    TextAlign::Left
                };
                for (li, line) in lines.iter().enumerate() {
                    page.draw_text_aligned(
                        cx + pad_x,
                        cursor_y + pad_y + li as f32 * line_h,
                        (w - pad_x * 2.0).max(8.0),
                        align,
                        line,
                        BuiltinFont::Helvetica,
                        font_size,
                        RgbColor::SLATE_900,
                    );
                }
                cx += w;
            }
            cursor_y += row_h;
        }
    }

    let total = doc.pages.len();
    for (idx, page) in doc.pages.iter_mut().enumerate() {
        let fy = page.height - 28.0;
        page.draw_line(
            margin_x,
            fy - 6.0,
            page.width - margin_x,
            fy - 6.0,
            RgbColor::SLATE_300,
            0.5,
        );
        page.draw_text(
            margin_x,
            fy,
            "Generated by Boredroom Cellmate",
            BuiltinFont::Helvetica,
            8.5,
            RgbColor::SLATE_500,
        );
        page.draw_text_aligned(
            margin_x,
            fy,
            page.width - margin_x * 2.0,
            TextAlign::Right,
            &format!("Page {} of {}", idx + 1, total),
            BuiltinFont::Helvetica,
            8.5,
            RgbColor::SLATE_500,
        );
    }

    doc.finish()
}

#[allow(clippy::too_many_arguments)]
fn start_sheet_page(
    doc: &mut PdfDocumentBuilder,
    page_w: f32,
    page_h: f32,
    margin_x: f32,
    margin_top: f32,
    content_w: f32,
    title: &str,
    total_rows: usize,
    total_cols: usize,
    section: Option<(usize, usize)>,
    headers: &[String],
    col_widths: &[f32],
    header_h: f32,
    font_size: f32,
    pad_x: f32,
) -> f32 {
    let page = doc.add_page(page_w, page_h);
    let mut y = margin_top;

    // Header band
    page.fill_rect(margin_x, y, 4.0, 28.0, RgbColor::SAGE_600);
    let display_title = if title.trim().is_empty() {
        "Untitled Spreadsheet"
    } else {
        title
    };
    page.draw_text(
        margin_x + 12.0,
        y,
        display_title,
        BuiltinFont::HelveticaBold,
        15.0,
        RgbColor::SLATE_900,
    );
    let meta = match section {
        Some((s, n)) => format!("{total_rows} rows x {total_cols} columns  |  Columns section {s}/{n}"),
        None => format!("{total_rows} rows x {total_cols} columns"),
    };
    page.draw_text(
        margin_x + 12.0,
        y + 18.0,
        &meta,
        BuiltinFont::Helvetica,
        8.5,
        RgbColor::SLATE_500,
    );
    y += 38.0;

    // Table header row
    page.fill_rect(margin_x, y, content_w, header_h, RgbColor::SLATE_900);
    let mut cx = margin_x;
    for (c, &w) in col_widths.iter().enumerate() {
        let h = headers.get(c).map(String::as_str).unwrap_or("");
        let fitted = truncate_text(h, (w - pad_x * 2.0).max(10.0), font_size, true, false);
        page.draw_text(
            cx + pad_x,
            y + (header_h - font_size) * 0.46,
            &fitted,
            BuiltinFont::HelveticaBold,
            font_size,
            RgbColor::WHITE,
        );
        cx += w;
    }
    y + header_h
}

// ============================================================================
// High-Level Builder 3: Slideways Presentation PDF
// ============================================================================

/// Generates a landscape 16:9 presentation PDF from Slideways slides.
pub fn generate_slides_pdf(title: &str, slides: &[PdfSlide]) -> Vec<u8> {
    let mut doc = PdfDocumentBuilder::new()
        .with_title(title)
        .with_author("Boredroom Slideways")
        .with_subject("Presentation Export");

    let fallback_slides;
    let slice: &[PdfSlide] = if slides.is_empty() {
        fallback_slides = vec![PdfSlide::new(if title.is_empty() {
            "Untitled Presentation"
        } else {
            title
        })
        .with_subtitle("Created in Boredroom Slideways")
        .with_layout(SlideLayout::Title)];
        &fallback_slides
    } else {
        slides
    };

    let total = slice.len();
    for (idx, slide) in slice.iter().enumerate() {
        let page = doc.add_page(SLIDE_WIDTH, SLIDE_HEIGHT);

        // Full-bleed background
        page.fill_rect(0.0, 0.0, SLIDE_WIDTH, SLIDE_HEIGHT, slide.bg_color);

        // Subtle geometric top accent bar
        page.fill_rect(0.0, 0.0, SLIDE_WIDTH, 8.0, slide.accent_color);

        // Subtle decorative corner accent
        let muted_text = if slide.bg_color.luminance() < 0.4 {
            RgbColor::new(0.75, 0.80, 0.88)
        } else {
            RgbColor::SLATE_500
        };

        // Optional custom shapes (drawn before main text or in their coordinates)
        for shape in &slide.shapes {
            match (shape.fill, shape.stroke) {
                (Some(f), Some(s)) => {
                    page.fill_stroke_rect(shape.x, shape.y, shape.width, shape.height, f, s, 1.2)
                }
                (Some(f), None) => page.fill_rect(shape.x, shape.y, shape.width, shape.height, f),
                (None, Some(s)) => {
                    page.stroke_rect(shape.x, shape.y, shape.width, shape.height, s, 1.2)
                }
                (None, None) => {}
            }
            if let Some(ref label) = shape.label {
                let lc = shape.text_color.unwrap_or(slide.text_color);
                page.draw_wrapped_text(
                    shape.x + 12.0,
                    shape.y + 12.0,
                    (shape.width - 24.0).max(20.0),
                    18.0,
                    label,
                    BuiltinFont::HelveticaBold,
                    13.0,
                    lc,
                );
            }
        }

        match slide.layout {
            SlideLayout::Title | SlideLayout::Section => {
                // Centered executive hero layout
                page.fill_rect(64.0, 154.0, 68.0, 5.0, slide.accent_color);
                let after_title = page.draw_wrapped_text(
                    64.0,
                    178.0,
                    SLIDE_WIDTH - 128.0,
                    48.0,
                    &slide.title,
                    BuiltinFont::HelveticaBold,
                    38.0,
                    slide.text_color,
                );
                if let Some(ref sub) = slide.subtitle {
                    page.draw_wrapped_text(
                        64.0,
                        after_title + 10.0,
                        SLIDE_WIDTH - 160.0,
                        28.0,
                        sub,
                        BuiltinFont::Helvetica,
                        19.0,
                        muted_text,
                    );
                }
            }
            SlideLayout::BigStat => {
                page.draw_wrapped_text(
                    64.0,
                    48.0,
                    SLIDE_WIDTH - 128.0,
                    34.0,
                    &slide.title,
                    BuiltinFont::HelveticaBold,
                    28.0,
                    slide.text_color,
                );
                if let Some(stat) = slide.bullets.first() {
                    page.draw_text(
                        64.0,
                        170.0,
                        stat,
                        BuiltinFont::HelveticaBold,
                        64.0,
                        slide.accent_color,
                    );
                }
                if let Some(ref sub) = slide.subtitle {
                    page.draw_wrapped_text(
                        64.0,
                        265.0,
                        SLIDE_WIDTH - 160.0,
                        26.0,
                        sub,
                        BuiltinFont::Helvetica,
                        18.0,
                        muted_text,
                    );
                }
                let mut by = 325.0;
                for bullet in slide.bullets.iter().skip(1) {
                    if by > SLIDE_HEIGHT - 86.0 {
                        break;
                    }
                    page.fill_rect(66.0, by + 6.0, 7.0, 7.0, slide.accent_color);
                    by = page.draw_wrapped_text(
                        86.0,
                        by,
                        SLIDE_WIDTH - 150.0,
                        24.0,
                        bullet,
                        BuiltinFont::Helvetica,
                        15.0,
                        slide.text_color,
                    ) + 8.0;
                }
            }
            SlideLayout::TwoColumn => {
                page.draw_wrapped_text(
                    64.0,
                    44.0,
                    SLIDE_WIDTH - 128.0,
                    34.0,
                    &slide.title,
                    BuiltinFont::HelveticaBold,
                    28.0,
                    slide.text_color,
                );
                page.draw_line(
                    64.0,
                    92.0,
                    SLIDE_WIDTH - 64.0,
                    92.0,
                    slide.accent_color,
                    1.5,
                );
                let mid = (slide.bullets.len() + 1) / 2;
                let col_w = (SLIDE_WIDTH - 160.0) * 0.5;
                let mut ly = 122.0;
                for bullet in slide.bullets.iter().take(mid) {
                    if ly > SLIDE_HEIGHT - 90.0 {
                        break;
                    }
                    page.fill_rect(64.0, ly + 7.0, 7.0, 7.0, slide.accent_color);
                    ly = page.draw_wrapped_text(
                        82.0,
                        ly,
                        col_w - 22.0,
                        24.0,
                        bullet,
                        BuiltinFont::Helvetica,
                        16.0,
                        slide.text_color,
                    ) + 12.0;
                }
                let rx = 64.0 + col_w + 32.0;
                let mut ry = 122.0;
                for bullet in slide.bullets.iter().skip(mid) {
                    if ry > SLIDE_HEIGHT - 90.0 {
                        break;
                    }
                    page.fill_rect(rx, ry + 7.0, 7.0, 7.0, slide.accent_color);
                    ry = page.draw_wrapped_text(
                        rx + 18.0,
                        ry,
                        col_w - 22.0,
                        24.0,
                        bullet,
                        BuiltinFont::Helvetica,
                        16.0,
                        slide.text_color,
                    ) + 12.0;
                }
            }
            SlideLayout::Content => {
                let after_title = page.draw_wrapped_text(
                    64.0,
                    44.0,
                    SLIDE_WIDTH - 128.0,
                    36.0,
                    &slide.title,
                    BuiltinFont::HelveticaBold,
                    29.0,
                    slide.text_color,
                );
                let mut y = after_title + 4.0;
                if let Some(ref sub) = slide.subtitle {
                    y = page.draw_wrapped_text(
                        64.0,
                        y,
                        SLIDE_WIDTH - 128.0,
                        22.0,
                        sub,
                        BuiltinFont::HelveticaOblique,
                        15.0,
                        muted_text,
                    ) + 4.0;
                }
                page.draw_line(64.0, y + 4.0, 180.0, y + 4.0, slide.accent_color, 2.5);
                y += 24.0;

                for bullet in &slide.bullets {
                    if y > SLIDE_HEIGHT - 96.0 {
                        break;
                    }
                    page.fill_rect(66.0, y + 7.0, 7.5, 7.5, slide.accent_color);
                    y = page.draw_wrapped_text(
                        88.0,
                        y,
                        SLIDE_WIDTH - 152.0,
                        26.0,
                        bullet,
                        BuiltinFont::Helvetica,
                        17.0,
                        slide.text_color,
                    ) + 12.0;
                }
            }
        }

        // Speaker notes strip (if provided) + slide number footer
        let footer_top = SLIDE_HEIGHT - 44.0;
        if let Some(ref notes) = slide.notes {
            if !notes.trim().is_empty() {
                let notes_bg = if slide.bg_color.luminance() < 0.4 {
                    RgbColor::new(
                        (slide.bg_color.r + 0.06).min(1.0),
                        (slide.bg_color.g + 0.06).min(1.0),
                        (slide.bg_color.b + 0.08).min(1.0),
                    )
                } else {
                    RgbColor::SLATE_100
                };
                page.fill_rect(0.0, footer_top - 22.0, SLIDE_WIDTH, 22.0, notes_bg);
                let fitted_note = truncate_text(
                    &format!("Notes: {}", notes.trim()),
                    SLIDE_WIDTH - 128.0,
                    9.5,
                    false,
                    false,
                );
                page.draw_text(
                    64.0,
                    footer_top - 16.0,
                    &fitted_note,
                    BuiltinFont::HelveticaOblique,
                    9.5,
                    muted_text,
                );
            }
        }

        let deck_label = if title.trim().is_empty() {
            "Boredroom Slideways"
        } else {
            title
        };
        page.draw_text(
            64.0,
            footer_top + 12.0,
            &truncate_text(deck_label, SLIDE_WIDTH * 0.6, 10.0, false, false),
            BuiltinFont::Helvetica,
            10.0,
            muted_text,
        );
        page.draw_text_aligned(
            64.0,
            footer_top + 12.0,
            SLIDE_WIDTH - 128.0,
            TextAlign::Right,
            &format!("{} / {}", idx + 1, total),
            BuiltinFont::HelveticaBold,
            10.0,
            muted_text,
        );
    }

    doc.finish()
}

// ============================================================================
// High-Level Builder 4: Pre-Loaded 3-Page Sample Boredroom Handbook PDF
// ============================================================================

/// Generates the pre-loaded 3-page "Boredroom Employee Handbook & Quarterly Synergy Report"
/// bundled into Squint and Hoard.
pub fn generate_sample_boredroom_pdf() -> Vec<u8> {
    let mut doc = PdfDocumentBuilder::new()
        .with_title("Boredroom Employee Handbook & Quarterly Synergy Report")
        .with_author("Boredroom Office of Executive Synergy")
        .with_subject("Q4 Productivity Guidelines & Mandatory Reading");

    let mx = 52.0;
    let cw = LETTER_WIDTH - mx * 2.0;

    // ------------------------------------------------------------------------
    // PAGE 1: Cover Banner, Welcome Manifesto & Quarterly Synergy KPIs
    // ------------------------------------------------------------------------
    {
        let p1 = doc.add_page(LETTER_WIDTH, LETTER_HEIGHT);

        // Hero Banner
        p1.fill_rect(0.0, 0.0, LETTER_WIDTH, 162.0, RgbColor::SLATE_900);
        p1.fill_rect(0.0, 158.0, LETTER_WIDTH, 6.0, RgbColor::OCEAN_600);
        p1.draw_text(
            mx,
            32.0,
            "BOREDROOM CORP.  |  EDITION 4.2  |  CONFIDENTIAL-ISH",
            BuiltinFont::HelveticaBold,
            8.8,
            RgbColor::new(0.56, 0.82, 0.96),
        );
        p1.draw_wrapped_text(
            mx,
            54.0,
            cw,
            26.0,
            "Boredroom Employee Handbook & Quarterly Synergy Report",
            BuiltinFont::HelveticaBold,
            19.5,
            RgbColor::WHITE,
        );
        p1.draw_text(
            mx,
            122.0,
            "\"Look wildly productive at 60 frames per second.\"",
            BuiltinFont::HelveticaOblique,
            11.5,
            RgbColor::SLATE_300,
        );

        let mut y = 184.0;
        p1.draw_text(
            mx,
            y,
            "1. Welcome to Boredroom",
            BuiltinFont::HelveticaBold,
            15.0,
            RgbColor::SLATE_900,
        );
        y += 23.0;
        y = p1.draw_wrapped_text(
            mx,
            y,
            cw,
            15.0,
            "Congratulations on joining Boredroom, the world's only WebAssembly-powered office suite engineered to make clicking between spreadsheets and calendar conflicts feel genuinely serene. Please read all three pages carefully—or, if you are reading this inside Squint, pinch, zoom, and pretend you read page 47.",
            BuiltinFont::Helvetica,
            10.2,
            RgbColor::SLATE_700,
        ) + 12.0;

        // Executive Callout Box (auto-sized height so wrapped lines never clip)
        let callout_text = "Align vertically, circle back horizontally, and never admit you forgot to attach the spreadsheet before hitting Send. When in doubt, add a sleek pastel callout box and schedule a 30-minute sync.";
        let callout_lines = wrap_text(callout_text, cw - 32.0, 9.6, false, false);
        let callout_h = 34.0 + callout_lines.len() as f32 * 14.0 + 10.0;
        p1.fill_stroke_rect(mx, y, cw, callout_h, RgbColor::OCEAN_50, RgbColor::SLATE_300, 0.7);
        p1.fill_rect(mx, y, 4.5, callout_h, RgbColor::OCEAN_600);
        p1.draw_text(
            mx + 16.0,
            y + 10.0,
            "[MISSION CRITICAL] Core Operating Principles",
            BuiltinFont::HelveticaBold,
            10.2,
            RgbColor::SLATE_900,
        );
        let mut cy_box = y + 29.0;
        for line in &callout_lines {
            p1.draw_text(mx + 16.0, cy_box, line, BuiltinFont::Helvetica, 9.6, RgbColor::SLATE_700);
            cy_box += 14.0;
        }
        y += callout_h + 18.0;

        // Q4 Synergy Metrics Table
        p1.draw_text(
            mx,
            y,
            "2. Q4 Executive Synergy Dashboard",
            BuiltinFont::HelveticaBold,
            15.0,
            RgbColor::SLATE_900,
        );
        y += 24.0;

        let cols = [204.0, 68.0, 64.0, cw - 336.0];
        let headers = ["Quarterly KPI Metric", "Q4 Actual", "QoQ Delta", "Executive Commentary"];
        p1.fill_rect(mx, y, cw, 24.0, RgbColor::SLATE_900);
        let mut cx = mx;
        for (i, h) in headers.iter().enumerate() {
            let fitted = truncate_text(h, cols[i] - 12.0, 8.6, true, false);
            p1.draw_text(
                cx + 6.0,
                y + 7.5,
                &fitted,
                BuiltinFont::HelveticaBold,
                8.6,
                RgbColor::WHITE,
            );
            cx += cols[i];
        }
        y += 24.0;

        let metrics = [
            ("Meetings that could have been an email", "412", "+18%", "Record alignment achieved"),
            ("Reply-All incidents narrowly prevented", "3", "+200%", "HR remains cautiously calm"),
            ("Espresso liters consumed in Cellmate", "1,847 L", "+9%", "Sustained =VLOOKUP velocity"),
            ("Slide decks exceeding 45 minutes", "29", "+41%", "From just 3 bullet points"),
            ("Unapproved spreadsheet hardcodes", "14", "-30%", "Replaced by =SYNERGY()"),
            ("Actual deliverables shipped on time", "Classified", "N/A", "See Appendix B (missing)"),
        ];

        for (ri, row) in metrics.iter().enumerate() {
            let rh = 23.0;
            let bg = if ri % 2 == 1 {
                RgbColor::SLATE_100
            } else {
                RgbColor::WHITE
            };
            p1.fill_rect(mx, y, cw, rh, bg);
            p1.stroke_rect(mx, y, cw, rh, RgbColor::SLATE_300, 0.5);
            let cells = [row.0, row.1, row.2, row.3];
            let mut rx = mx;
            for (ci, val) in cells.iter().enumerate() {
                if ci > 0 {
                    p1.draw_line(rx, y, rx, y + rh, RgbColor::SLATE_300, 0.5);
                }
                let align = if ci == 1 || ci == 2 {
                    TextAlign::Right
                } else {
                    TextAlign::Left
                };
                let is_bold = ci == 1;
                let fitted = truncate_text(val, cols[ci] - 12.0, 8.5, is_bold, false);
                p1.draw_text_aligned(
                    rx + 6.0,
                    y + 7.0,
                    cols[ci] - 12.0,
                    align,
                    &fitted,
                    if is_bold {
                        BuiltinFont::HelveticaBold
                    } else {
                        BuiltinFont::Helvetica
                    },
                    8.5,
                    RgbColor::SLATE_900,
                );
                rx += cols[ci];
            }
            y += rh;
        }

        y += 16.0;
        // Quote box (auto-sized height)
        let quote_text = "\"If a tree falls in the Boredroom and nobody puts it in a Q4 deck with a 28% YoY bar chart, did it really create shareholder value?\" — Chief Synergy Officer";
        let quote_lines = wrap_text(quote_text, cw - 32.0, 9.8, false, false);
        let quote_h = quote_lines.len() as f32 * 14.5 + 20.0;
        p1.fill_rect(mx, y, cw, quote_h, RgbColor::AMBER_50);
        p1.fill_rect(mx, y, 4.0, quote_h, RgbColor::AMBER_600);
        let mut qy = y + 10.0;
        for line in &quote_lines {
            p1.draw_text(mx + 16.0, qy, line, BuiltinFont::HelveticaOblique, 9.8, RgbColor::SLATE_700);
            qy += 14.5;
        }
    }

    // ------------------------------------------------------------------------
    // PAGE 2: Official Suite Etiquette & Day-One Onboarding Checklist
    // ------------------------------------------------------------------------
    {
        let p2 = doc.add_page(LETTER_WIDTH, LETTER_HEIGHT);
        let mut y = 62.0;

        p2.draw_text(
            mx,
            y,
            "3. Suite Etiquette & App-by-App Standards",
            BuiltinFont::HelveticaBold,
            16.5,
            RgbColor::SLATE_900,
        );
        p2.draw_line(mx, y + 23.0, mx + cw, y + 23.0, RgbColor::OCEAN_600, 1.2);
        y += 36.0;

        let apps = [
            (
                "Typo (Documents)",
                "Draft first, apologize later. Always include at least one bold subheading and two thoughtful dividers so drafts appear deeply peer-reviewed.",
            ),
            (
                "Cellmate (Spreadsheets)",
                "You're doing time with these cells anyway. Never hardcode a KPI you can dynamically compute using =SUM, =VLOOKUP, or =COFFEENEEDED(hours).",
            ),
            (
                "Slideways (Presentations)",
                "Turn three bullet points into a 45-minute epic. Speaker notes are encouraged for remembering what your own acronyms stand for.",
            ),
            (
                "ReplyAll (Email)",
                "One accidental click away from an HR meeting. Pause ten full seconds before thanking 4,000 colleagues for removing you from a mailing list.",
            ),
            (
                "Overbook (Calendar)",
                "Why attend one meeting at 2:00 PM when you can attend three? Triple-booked Tuesday afternoons demonstrate undeniable executive momentum.",
            ),
            (
                "Napkin, RedTape & Hoard",
                "Capture lunch genius in Napkin, enforce soothing snack questionnaires in RedTape, and store every v17_FINAL_FINAL.pdf inside Hoard forever.",
            ),
        ];

        for (name, desc) in apps {
            p2.fill_rect(mx, y + 4.0, 6.0, 6.0, RgbColor::OCEAN_600);
            p2.draw_text(
                mx + 15.0,
                y,
                name,
                BuiltinFont::HelveticaBold,
                11.0,
                RgbColor::SLATE_900,
            );
            y = p2.draw_wrapped_text(
                mx + 15.0,
                y + 16.0,
                cw - 15.0,
                14.5,
                desc,
                BuiltinFont::Helvetica,
                10.0,
                RgbColor::SLATE_700,
            ) + 12.0;
        }

        y += 8.0;
        p2.draw_text(
            mx,
            y,
            "4. First-Week Onboarding Checklist",
            BuiltinFont::HelveticaBold,
            15.0,
            RgbColor::SLATE_900,
        );
        p2.draw_line(mx, y + 21.0, mx + cw, y + 21.0, RgbColor::SLATE_300, 0.7);
        y += 32.0;

        let checklist = [
            (true, "Press Cmd/Ctrl+K to open the Command Palette and look intensely busy."),
            (true, "Toggle Light and Dark mode with Cmd/Ctrl+Shift+L three times during standup."),
            (true, "Test the =MEANING() formula in Cellmate to verify universal constants equal 42."),
            (false, "Memorize Cmd/Ctrl+Shift+B for the Boss-Is-Coming Panic Mode terminal screen."),
            (false, "Respond to the mandatory RedTape Breakroom Snack Audit before Friday 5 PM."),
            (false, "Highlight one sentence in Squint so management knows you definitely read this PDF."),
        ];

        for (checked, item) in checklist {
            let box_size = 11.0;
            if checked {
                p2.fill_rect(mx + 2.0, y + 1.5, box_size, box_size, RgbColor::SAGE_600);
                p2.draw_checkmark(mx + 2.0, y + 1.5, box_size, RgbColor::WHITE);
            } else {
                p2.stroke_rect(mx + 2.0, y + 1.5, box_size, box_size, RgbColor::SLATE_500, 1.0);
            }
            y = p2.draw_wrapped_text(
                mx + 22.0,
                y,
                cw - 22.0,
                15.0,
                item,
                BuiltinFont::Helvetica,
                10.2,
                if checked {
                    RgbColor::SLATE_500
                } else {
                    RgbColor::SLATE_900
                },
            ) + 7.0;
        }
    }

    // ------------------------------------------------------------------------
    // PAGE 3: Emergency Protocols, Approved Automation Macro & Expense Tiers
    // ------------------------------------------------------------------------
    {
        let p3 = doc.add_page(LETTER_WIDTH, LETTER_HEIGHT);
        let mut y = 62.0;

        p3.draw_text(
            mx,
            y,
            "5. Appendix A: Emergency Protocols & Automation",
            BuiltinFont::HelveticaBold,
            16.5,
            RgbColor::SLATE_900,
        );
        p3.draw_line(mx, y + 23.0, mx + cw, y + 23.0, RgbColor::ROSE_600, 1.2);
        y += 36.0;

        // Emergency callout (auto-sized height so wrapped lines never overflow box)
        let panic_body = "Should a Vice President approach your desk unexpectedly while you are drafting your fantasy snack ranking, press Cmd/Ctrl+Shift+B immediately to invoke an ultra-boring quarterly compliance console.";
        let panic_lines = wrap_text(panic_body, cw - 32.0, 9.6, false, false);
        let panic_h = 34.0 + panic_lines.len() as f32 * 14.0 + 10.0;
        p3.fill_stroke_rect(
            mx,
            y,
            cw,
            panic_h,
            RgbColor::new(1.0, 0.95, 0.96),
            RgbColor::SLATE_300,
            0.7,
        );
        p3.fill_rect(mx, y, 4.5, panic_h, RgbColor::ROSE_600);
        p3.draw_text(
            mx + 16.0,
            y + 10.0,
            "[PANIC PROTOCOL] Sudden Executive Proximity",
            BuiltinFont::HelveticaBold,
            10.2,
            RgbColor::ROSE_600,
        );
        let mut py_box = y + 28.0;
        for line in &panic_lines {
            p3.draw_text(mx + 16.0, py_box, line, BuiltinFont::Helvetica, 9.6, RgbColor::SLATE_700);
            py_box += 14.0;
        }
        y += panic_h + 18.0;

        // Macro code snippet
        p3.draw_text(
            mx,
            y,
            "Approved Boredroom Macro Script (Friday Victory Automation):",
            BuiltinFont::HelveticaBold,
            11.0,
            RgbColor::SLATE_900,
        );
        y += 19.0;

        let code_lines = [
            "// Certified Executive Productivity Macro v1.4",
            "let threshold = 5000;",
            "highlight_above(\"B2:B10\", threshold);",
            "autosum_col(\"B2:B10\", \"B11\");",
            "show_toast(\"Q4 Synergy Complete\", \"Zero spreadsheets harmed.\");",
            "trigger_confetti();",
        ];
        let code_h = code_lines.len() as f32 * 14.0 + 20.0;
        p3.fill_stroke_rect(mx, y, cw, code_h, RgbColor::SLATE_100, RgbColor::SLATE_300, 0.7);
        let mut cy = y + 10.0;
        for cl in code_lines {
            p3.draw_text(
                mx + 12.0,
                cy,
                cl,
                BuiltinFont::Courier,
                9.2,
                RgbColor::SLATE_900,
            );
            cy += 14.0;
        }
        y += code_h + 22.0;

        // Expense Approval Matrix
        p3.draw_text(
            mx,
            y,
            "6. Expense Approval Thresholds",
            BuiltinFont::HelveticaBold,
            14.0,
            RgbColor::SLATE_900,
        );
        y += 22.0;

        let e_cols = [170.0, 95.0, cw - 265.0];
        let e_headers = ["Expense Category", "Auto-Approve", "Required Justification"];
        p3.fill_rect(mx, y, cw, 24.0, RgbColor::SLATE_900);
        let mut ex = mx;
        for (i, h) in e_headers.iter().enumerate() {
            p3.draw_text(
                ex + 7.0,
                y + 7.0,
                h,
                BuiltinFont::HelveticaBold,
                9.2,
                RgbColor::WHITE,
            );
            ex += e_cols[i];
        }
        y += 24.0;

        let exp_rows = [
            ("Artisanal Coffee Beans", "$250.00", "None; legally classified as oxygen"),
            ("Mechanical Keyboards", "$180.00", "Must sound audibly productive on calls"),
            ("Team Building Bowling", "$400.00", "Minimum 2 synergy buzzwords on receipt"),
            ("Standing Desk Hammock", "$0.00", "Denied by Legal (again)"),
        ];
        for (ri, r) in exp_rows.iter().enumerate() {
            let rh = 24.0;
            p3.fill_rect(
                mx,
                y,
                cw,
                rh,
                if ri % 2 == 1 {
                    RgbColor::SLATE_100
                } else {
                    RgbColor::WHITE
                },
            );
            p3.stroke_rect(mx, y, cw, rh, RgbColor::SLATE_300, 0.5);
            let vals = [r.0, r.1, r.2];
            let mut rx = mx;
            for (ci, v) in vals.iter().enumerate() {
                if ci > 0 {
                    p3.draw_line(rx, y, rx, y + rh, RgbColor::SLATE_300, 0.5);
                }
                p3.draw_text_aligned(
                    rx + 6.0,
                    y + 7.0,
                    e_cols[ci] - 12.0,
                    if ci == 1 {
                        TextAlign::Right
                    } else {
                        TextAlign::Left
                    },
                    v,
                    BuiltinFont::Helvetica,
                    9.2,
                    RgbColor::SLATE_900,
                );
                rx += e_cols[ci];
            }
            y += rh;
        }

        y += 24.0;
        // Official Certification Stamp Box (auto-sized height)
        let cert_body = "By scrolling rapidly to the bottom of Page 3, you hereby certify that you have absorbed all Boredroom synergy doctrines, tested full-text search in Squint, and earned one complimentary virtual gold star.";
        let cert_lines = wrap_text(cert_body, cw - 32.0, 9.5, false, false);
        let cert_h = 34.0 + cert_lines.len() as f32 * 14.0 + 10.0;
        p3.fill_stroke_rect(mx, y, cw, cert_h, RgbColor::SLATE_100, RgbColor::SLATE_300, 0.8);
        p3.draw_text(
            mx + 14.0,
            y + 11.0,
            "CERTIFICATE OF COMPLETELY THOROUGH READING",
            BuiltinFont::HelveticaBold,
            10.2,
            RgbColor::SLATE_900,
        );
        let mut cby = y + 29.0;
        for line in &cert_lines {
            p3.draw_text(mx + 14.0, cby, line, BuiltinFont::Helvetica, 9.5, RgbColor::SLATE_700);
            cby += 14.0;
        }
    }

    // Stamp running headers (pages 2-3) & footers (all 3 pages)
    let total = doc.pages.len();
    for (idx, page) in doc.pages.iter_mut().enumerate() {
        if idx > 0 {
            page.draw_text(
                mx,
                24.0,
                "Boredroom Employee Handbook & Quarterly Synergy Report",
                BuiltinFont::Helvetica,
                8.5,
                RgbColor::SLATE_500,
            );
            page.draw_line(mx, 39.0, mx + cw, 39.0, RgbColor::SLATE_300, 0.5);
        }
        let fy = LETTER_HEIGHT - 36.0;
        page.draw_line(mx, fy - 7.0, mx + cw, fy - 7.0, RgbColor::SLATE_300, 0.5);
        page.draw_text(
            mx,
            fy,
            "Boredroom Pure-Rust PDF Engine  |  Squint Reference Edition",
            BuiltinFont::Helvetica,
            8.5,
            RgbColor::SLATE_500,
        );
        page.draw_text_aligned(
            mx,
            fy,
            cw,
            TextAlign::Right,
            &format!("Page {} of {}", idx + 1, total),
            BuiltinFont::Helvetica,
            8.5,
            RgbColor::SLATE_500,
        );
    }

    doc.finish()
}

// ============================================================================
// Helpers
// ============================================================================

fn compute_column_widths(
    headers: &[String],
    rows: &[Vec<String>],
    col_count: usize,
    total_width: f32,
) -> Vec<f32> {
    if col_count == 0 {
        return Vec::new();
    }
    let mut scores = vec![8.0f32; col_count];
    for (c, s) in scores.iter_mut().enumerate() {
        if let Some(h) = headers.get(c) {
            *s = s.max((h.chars().count() as f32).clamp(6.0, 32.0));
        }
        for r in rows.iter().take(30) {
            if let Some(cell) = r.get(c) {
                *s = s.max((cell.chars().count() as f32).clamp(6.0, 36.0));
            }
        }
    }
    let sum: f32 = scores.iter().sum::<f32>().max(1.0);
    let min_w = (total_width / col_count as f32 * 0.45).min(48.0);
    let mut widths: Vec<f32> = scores
        .iter()
        .map(|&s| (total_width * (s / sum)).max(min_w))
        .collect();
    let actual_sum: f32 = widths.iter().sum();
    if actual_sum > 0.0 {
        let scale = total_width / actual_sum;
        for w in &mut widths {
            *w *= scale;
        }
    }
    widths
}

fn looks_numeric(s: &str) -> bool {
    let t = s.trim();
    if t.is_empty() {
        return false;
    }
    let stripped = t
        .trim_start_matches(['$', '€', '£', '+', '-', '('])
        .trim_end_matches(['%', ')']);
    if stripped.is_empty() {
        return false;
    }
    let mut has_digit = false;
    for ch in stripped.chars() {
        if ch.is_ascii_digit() {
            has_digit = true;
        } else if !matches!(ch, '.' | ',' | ' ') {
            return false;
        }
    }
    has_digit
}

fn column_letter(mut col: usize) -> String {
    let mut out = Vec::new();
    loop {
        out.push((b'A' + (col % 26) as u8) as char);
        if col < 26 {
            break;
        }
        col = col / 26 - 1;
    }
    out.into_iter().rev().collect()
}
