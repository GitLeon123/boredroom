use boredroom_core::{new_id, now_iso, BlockKind, DocBlock, NoteCheckItem, TypoDoc};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const SKETCH_W: f64 = 640.0;
pub const SKETCH_H: f64 = 270.0;

#[cfg(target_arch = "wasm32")]
const SKETCH_MIRROR_KEY: &str = "boredroom_napkin_sketches_v2";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct SketchStroke {
    pub id: String,
    /// `"ink"` adapts automatically to Light/Dark mode; otherwise CSS hex color.
    pub color: String,
    pub width: f32,
    pub opacity: f32,
    /// Path points in logical `(0..=SKETCH_W, 0..=SKETCH_H)` canvas coordinates.
    pub points: Vec<[f32; 2]>,
}

impl Default for SketchStroke {
    fn default() -> Self {
        Self {
            id: new_id("strk"),
            color: "ink".into(),
            width: 2.5,
            opacity: 1.0,
            points: Vec::new(),
        }
    }
}

/// Superset of `boredroom_core::NapkinNote` storing rich WYSIWYG HTML and serializable freehand sketch paths.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct RichNapkinNote {
    pub id: String,
    pub title: String,
    pub body: String,
    pub notebook: String,
    pub tags: Vec<String>,
    pub pinned: bool,
    pub color_tint: Option<String>,
    pub checklist: Vec<NoteCheckItem>,
    pub updated_at: String,
    pub sketches: Vec<SketchStroke>,
    /// Rich WYSIWYG HTML backing the contenteditable surface (stays synced with plain `body`).
    pub body_html: Option<String>,
}

impl RichNapkinNote {
    pub fn blank(notebook: impl Into<String>) -> Self {
        Self {
            id: new_id("note"),
            title: String::new(),
            body: String::new(),
            notebook: notebook.into(),
            tags: Vec::new(),
            pinned: false,
            color_tint: None,
            checklist: Vec::new(),
            updated_at: now_iso(),
            sketches: Vec::new(),
            body_html: None,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.title.trim().is_empty()
            && self.body.trim().is_empty()
            && self.checklist.is_empty()
            && self.sketches.is_empty()
    }

    pub fn initial_editor_html(&self) -> String {
        if let Some(html) = self.body_html.as_deref() {
            if !html.trim().is_empty() {
                return html.to_string();
            }
        }
        markdown_to_initial_html(&self.body)
    }

    pub fn word_count(&self) -> usize {
        self.body.split_whitespace().count()
    }
}

/// Superset of `boredroom_core::NapkinWorkspace`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct RichNapkinWorkspace {
    pub notes: Vec<RichNapkinNote>,
    pub notebooks: Vec<String>,
}

impl RichNapkinWorkspace {
    pub fn blank() -> Self {
        Self {
            notes: vec![RichNapkinNote::blank("Notes")],
            notebooks: vec!["Notes".into()],
        }
    }

    pub fn from_json_str(raw: &str) -> Self {
        let mut ws: Self = serde_json::from_str(raw).unwrap_or_else(|_| Self::blank());
        ws.ensure_notebooks_consistent();
        ws.restore_missing_sketches_from_mirror();
        ws
    }

    pub fn to_json_pretty(&self) -> String {
        serde_json::to_string_pretty(self).unwrap_or_else(|_| "{}".into())
    }

    pub fn ensure_notebooks_consistent(&mut self) {
        if self.notebooks.is_empty() {
            self.notebooks = vec!["Notes".into()];
        }
        for n in &self.notes {
            let nb = n.notebook.trim();
            if !nb.is_empty() && !self.notebooks.iter().any(|existing| existing == nb) {
                self.notebooks.push(nb.to_string());
            }
        }
    }

    pub fn is_effectively_blank(&self) -> bool {
        self.notes.is_empty() || (self.notes.len() == 1 && self.notes[0].is_empty())
    }

    pub fn all_tags(&self) -> Vec<(String, usize)> {
        let mut counts: BTreeMap<String, usize> = BTreeMap::new();
        for n in &self.notes {
            for t in &n.tags {
                let clean = t.trim().to_lowercase();
                if !clean.is_empty() {
                    *counts.entry(clean).or_insert(0) += 1;
                }
            }
        }
        counts.into_iter().collect()
    }

    pub fn find_note_by_title(&self, title: &str) -> Option<&RichNapkinNote> {
        let needle = title.trim().to_lowercase();
        if needle.is_empty() {
            return None;
        }
        self.notes
            .iter()
            .find(|n| n.title.trim().to_lowercase() == needle)
    }

    pub fn mirror_sketches(&self) {
        #[cfg(target_arch = "wasm32")]
        {
            let mut map: BTreeMap<String, Vec<SketchStroke>> = BTreeMap::new();
            for n in &self.notes {
                if !n.sketches.is_empty() {
                    map.insert(n.id.clone(), n.sketches.clone());
                }
            }
            if let Ok(json) = serde_json::to_string(&map) {
                if let Some(storage) =
                    web_sys::window().and_then(|w| w.local_storage().ok().flatten())
                {
                    let _ = storage.set_item(SKETCH_MIRROR_KEY, &json);
                }
            }
        }
    }

    pub fn restore_missing_sketches_from_mirror(&mut self) -> bool {
        #[cfg(target_arch = "wasm32")]
        {
            let raw = web_sys::window()
                .and_then(|w| w.local_storage().ok().flatten())
                .and_then(|s| s.get_item(SKETCH_MIRROR_KEY).ok().flatten());
            let Some(raw) = raw else {
                return false;
            };
            let Ok(map) = serde_json::from_str::<BTreeMap<String, Vec<SketchStroke>>>(&raw) else {
                return false;
            };
            let mut restored = false;
            for note in &mut self.notes {
                if note.sketches.is_empty() {
                    if let Some(strokes) = map.get(&note.id) {
                        if !strokes.is_empty() {
                            note.sketches = strokes.clone();
                            restored = true;
                        }
                    }
                }
            }
            restored
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            false
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NoteFilter {
    All,
    Pinned,
    Notebook(String),
    Tag(String),
}

pub fn filter_notes<'a>(
    notes: &'a [RichNapkinNote],
    filter: &NoteFilter,
    query: &str,
) -> Vec<&'a RichNapkinNote> {
    let q = query.trim().to_lowercase();
    let mut matched: Vec<&RichNapkinNote> = notes
        .iter()
        .filter(|n| match filter {
            NoteFilter::All => true,
            NoteFilter::Pinned => n.pinned,
            NoteFilter::Notebook(nb) => n.notebook == *nb,
            NoteFilter::Tag(tag) => n
                .tags
                .iter()
                .any(|t| t.trim().eq_ignore_ascii_case(tag.trim())),
        })
        .filter(|n| {
            if q.is_empty() {
                return true;
            }
            n.title.to_lowercase().contains(&q)
                || n.body.to_lowercase().contains(&q)
                || n.notebook.to_lowercase().contains(&q)
                || n.tags.iter().any(|t| t.to_lowercase().contains(&q))
                || n.checklist.iter().any(|c| c.text.to_lowercase().contains(&q))
        })
        .collect();

    matched.sort_by(|a, b| {
        b.pinned
            .cmp(&a.pinned)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });
    matched
}

// ============================================================================
// Clean Markdown <-> Rich WYSIWYG HTML Helpers
// ============================================================================

fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

fn format_inline_markdown(escaped: &str) -> String {
    // Convert **bold** -> <strong>bold</strong>
    let mut s = String::new();
    let mut rest = escaped;
    while let Some(start) = rest.find("**") {
        s.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        if let Some(end) = after.find("**") {
            s.push_str("<strong>");
            s.push_str(&after[..end]);
            s.push_str("</strong>");
            rest = &after[end + 2..];
        } else {
            s.push_str("**");
            rest = after;
            break;
        }
    }
    s.push_str(rest);
    s
}

/// Converts a plain/markdown note body into clean initial HTML for the WYSIWYG contenteditable canvas.
pub fn markdown_to_initial_html(body: &str) -> String {
    if body.trim().is_empty() {
        return String::new();
    }
    let mut html = String::new();
    let mut in_ul = false;

    for raw_line in body.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            if in_ul {
                html.push_str("</ul>");
                in_ul = false;
            }
            continue;
        }
        if let Some(item) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
            .or_else(|| trimmed.strip_prefix("• "))
        {
            if !in_ul {
                html.push_str("<ul>");
                in_ul = true;
            }
            html.push_str("<li>");
            html.push_str(&format_inline_markdown(&escape_html(item.trim())));
            html.push_str("</li>");
            continue;
        }

        if in_ul {
            html.push_str("</ul>");
            in_ul = false;
        }

        if let Some(h) = trimmed.strip_prefix("### ") {
            html.push_str("<h3>");
            html.push_str(&format_inline_markdown(&escape_html(h.trim())));
            html.push_str("</h3>");
        } else if let Some(h) = trimmed.strip_prefix("## ") {
            html.push_str("<h2>");
            html.push_str(&format_inline_markdown(&escape_html(h.trim())));
            html.push_str("</h2>");
        } else if let Some(h) = trimmed.strip_prefix("# ") {
            html.push_str("<h2>");
            html.push_str(&format_inline_markdown(&escape_html(h.trim())));
            html.push_str("</h2>");
        } else if let Some(q) = trimmed.strip_prefix("> ") {
            html.push_str("<blockquote>");
            html.push_str(&format_inline_markdown(&escape_html(q.trim())));
            html.push_str("</blockquote>");
        } else {
            html.push_str("<p>");
            html.push_str(&format_inline_markdown(&escape_html(trimmed)));
            html.push_str("</p>");
        }
    }

    if in_ul {
        html.push_str("</ul>");
    }
    html
}

/// Converts WYSIWYG `contenteditable` HTML back into clean markdown-structured plain text
/// so search, `[[Page Links]]`, backlinks, Typo promotion, and Markdown export stay accurate.
pub fn html_to_markdown_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let chars: Vec<char> = html.chars().collect();
    let len = chars.len();
    let mut i = 0;

    while i < len {
        if chars[i] == '<' {
            let start = i + 1;
            let mut end = start;
            while end < len && chars[end] != '>' {
                end += 1;
            }
            let raw_tag: String = chars[start..end].iter().collect();
            let tag_lower = raw_tag.trim().to_ascii_lowercase();
            let tag_name = tag_lower
                .trim_start_matches('/')
                .split_whitespace()
                .next()
                .unwrap_or("")
                .trim_end_matches('/');
            let is_close = tag_lower.starts_with('/');

            match (tag_name, is_close) {
                ("br", _) => out.push('\n'),
                ("h1", false) => {
                    ensure_newline(&mut out);
                    out.push_str("# ");
                }
                ("h2", false) => {
                    ensure_newline(&mut out);
                    out.push_str("## ");
                }
                ("h3", false) => {
                    ensure_newline(&mut out);
                    out.push_str("### ");
                }
                ("blockquote", false) => {
                    ensure_newline(&mut out);
                    out.push_str("> ");
                }
                ("li", false) => {
                    ensure_newline(&mut out);
                    out.push_str("- ");
                }
                ("p" | "div" | "h1" | "h2" | "h3" | "blockquote" | "li" | "ul" | "ol", true) => {
                    ensure_newline(&mut out);
                }
                ("p" | "div", false) => {
                    if !out.is_empty() && !out.ends_with('\n') {
                        out.push('\n');
                    }
                }
                _ => {}
            }
            i = (end + 1).min(len);
        } else if chars[i] == '&' {
            let rest: String = chars[i..(i + 8).min(len)].iter().collect();
            if rest.starts_with("&nbsp;") {
                out.push(' ');
                i += 6;
            } else if rest.starts_with("&amp;") {
                out.push('&');
                i += 5;
            } else if rest.starts_with("&lt;") {
                out.push('<');
                i += 4;
            } else if rest.starts_with("&gt;") {
                out.push('>');
                i += 4;
            } else if rest.starts_with("&quot;") {
                out.push('"');
                i += 6;
            } else if rest.starts_with("&#39;") {
                out.push('\'');
                i += 5;
            } else {
                out.push('&');
                i += 1;
            }
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }

    // Normalize excess blank lines while preserving user structure
    let lines: Vec<&str> = out.lines().map(|l| l.trim_end()).collect();
    let cleaned = lines.join("\n").trim().to_string();
    cleaned
}

fn ensure_newline(s: &mut String) {
    if !s.is_empty() && !s.ends_with('\n') {
        s.push('\n');
    }
}

/// Export a Napkin note as clean, portable Markdown (`.md`).
pub fn export_note_markdown(note: &RichNapkinNote) -> String {
    let mut md = String::new();
    let title = if note.title.trim().is_empty() {
        "Untitled note"
    } else {
        note.title.trim()
    };
    md.push_str("# ");
    md.push_str(title);
    md.push('\n');

    if !note.tags.is_empty() {
        let tags: Vec<String> = note.tags.iter().map(|t| format!("#{t}")).collect();
        md.push('\n');
        md.push_str(&tags.join(" "));
        md.push('\n');
    }

    if !note.body.trim().is_empty() {
        md.push('\n');
        md.push_str(note.body.trim());
        md.push('\n');
    }

    if !note.checklist.is_empty() {
        md.push_str("\n## Checklist\n\n");
        for item in &note.checklist {
            let mark = if item.done { "x" } else { " " };
            md.push_str(&format!("- [{mark}] {}\n", item.text));
        }
    }

    md
}

// ============================================================================
// Bi-directional [[Page Links]] Parser & Backlink Engine
// ============================================================================

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BodySegment {
    Text(String),
    PageLink(String),
}

pub fn parse_body_segments(body: &str) -> Vec<BodySegment> {
    let mut segments = Vec::new();
    let mut rest = body;

    while let Some(open) = rest.find("[[") {
        if open > 0 {
            segments.push(BodySegment::Text(rest[..open].to_string()));
        }
        let after_open = &rest[open + 2..];
        if let Some(close) = after_open.find("]]") {
            let inner = after_open[..close].trim();
            if !inner.is_empty() && !inner.contains('\n') {
                segments.push(BodySegment::PageLink(inner.to_string()));
            } else {
                segments.push(BodySegment::Text(
                    rest[open..open + 2 + close + 2].to_string(),
                ));
            }
            rest = &after_open[close + 2..];
        } else {
            segments.push(BodySegment::Text(rest[open..].to_string()));
            rest = "";
            break;
        }
    }

    if !rest.is_empty() {
        segments.push(BodySegment::Text(rest.to_string()));
    }
    segments
}

pub fn extract_page_links(body: &str) -> Vec<String> {
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();
    for seg in parse_body_segments(body) {
        if let BodySegment::PageLink(target) = seg {
            let key = target.to_lowercase();
            if seen.insert(key) {
                out.push(target);
            }
        }
    }
    out
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BacklinkHit {
    pub source_id: String,
    pub source_title: String,
    pub source_notebook: String,
    pub snippet: String,
}

pub fn find_backlinks(
    ws: &RichNapkinWorkspace,
    target_note_id: &str,
    target_title: &str,
) -> Vec<BacklinkHit> {
    let needle = target_title.trim().to_lowercase();
    if needle.is_empty() {
        return Vec::new();
    }

    let mut hits = Vec::new();
    for note in &ws.notes {
        if note.id == target_note_id {
            continue;
        }
        let links = extract_page_links(&note.body);
        if links.iter().any(|l| l.trim().to_lowercase() == needle) {
            let snippet = note
                .body
                .lines()
                .find(|line| {
                    extract_page_links(line)
                        .iter()
                        .any(|l| l.trim().to_lowercase() == needle)
                })
                .map(|l| l.trim().to_string())
                .unwrap_or_else(|| note_snippet(note));
            hits.push(BacklinkHit {
                source_id: note.id.clone(),
                source_title: if note.title.trim().is_empty() {
                    "Untitled note".into()
                } else {
                    note.title.clone()
                },
                source_notebook: note.notebook.clone(),
                snippet,
            });
        }
    }
    hits
}

// ============================================================================
// Promote to Typo Document
// ============================================================================

pub fn note_to_typo_doc(note: &RichNapkinNote) -> TypoDoc {
    let title = if note.title.trim().is_empty() {
        "Untitled document".into()
    } else {
        note.title.trim().to_string()
    };

    let mut blocks = Vec::new();

    for raw_line in note.body.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let (kind, text) = if let Some(h) = line.strip_prefix("### ") {
            (BlockKind::Heading3, h.trim())
        } else if let Some(h) = line.strip_prefix("## ") {
            (BlockKind::Heading2, h.trim())
        } else if let Some(h) = line.strip_prefix("# ") {
            (BlockKind::Heading1, h.trim())
        } else if let Some(b) = line
            .strip_prefix("- ")
            .or_else(|| line.strip_prefix("* "))
        {
            (BlockKind::BulletList, b.trim())
        } else if let Some(q) = line.strip_prefix("> ") {
            (BlockKind::Quote, q.trim())
        } else {
            (BlockKind::Paragraph, line)
        };
        blocks.push(DocBlock {
            id: new_id("blk"),
            kind,
            text: text.to_string(),
            ..Default::default()
        });
    }

    if !note.checklist.is_empty() {
        blocks.push(DocBlock {
            id: new_id("blk"),
            kind: BlockKind::Heading2,
            text: "Checklist".into(),
            ..Default::default()
        });
        for item in &note.checklist {
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Checklist,
                text: item.text.clone(),
                checked: item.done,
                ..Default::default()
            });
        }
    }

    if blocks.is_empty() {
        blocks.push(DocBlock {
            id: new_id("blk"),
            kind: BlockKind::Paragraph,
            text: String::new(),
            ..Default::default()
        });
    }

    TypoDoc {
        title,
        subtitle: String::new(),
        icon: String::new(),
        blocks,
        comments: Vec::new(),
        updated_at: now_iso(),
        page_mode: true,
        font_family: "sans".into(),
    }
}

/// Checks whether a point `(px, py)` falls within `radius` of any segment in `stroke`.
pub fn stroke_hit_test(stroke: &SketchStroke, px: f32, py: f32, radius: f32) -> bool {
    let r_sq = (radius + stroke.width * 0.5).powi(2);
    if stroke.points.is_empty() {
        return false;
    }
    if stroke.points.len() == 1 {
        let [x, y] = stroke.points[0];
        let dx = px - x;
        let dy = py - y;
        return dx * dx + dy * dy <= r_sq;
    }
    for win in stroke.points.windows(2) {
        let [ax, ay] = win[0];
        let [bx, by] = win[1];
        if dist_sq_point_segment(px, py, ax, ay, bx, by) <= r_sq {
            return true;
        }
    }
    false
}

fn dist_sq_point_segment(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let abx = bx - ax;
    let aby = by - ay;
    let len_sq = abx * abx + aby * aby;
    if len_sq < 0.0001 {
        let dx = px - ax;
        let dy = py - ay;
        return dx * dx + dy * dy;
    }
    let t = (((px - ax) * abx + (py - ay) * aby) / len_sq).clamp(0.0, 1.0);
    let cx = ax + t * abx;
    let cy = ay + t * aby;
    let dx = px - cx;
    let dy = py - cy;
    dx * dx + dy * dy
}

pub fn note_snippet(note: &RichNapkinNote) -> String {
    let trimmed = note
        .body
        .lines()
        .map(|l| {
            l.trim()
                .trim_start_matches(['#', '-', '*', '>', '•'])
                .trim()
        })
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    if trimmed.is_empty() {
        if !note.checklist.is_empty() {
            let done = note.checklist.iter().filter(|c| c.done).count();
            return format!("{done} of {} completed", note.checklist.len());
        }
        if !note.sketches.is_empty() {
            return "Sketch attached".into();
        }
        return "No additional text".into();
    }
    if trimmed.chars().count() > 84 {
        let s: String = trimmed.chars().take(82).collect();
        format!("{s}…")
    } else {
        trimmed
    }
}

pub fn format_note_timestamp(iso: &str) -> String {
    let s = iso.trim();
    if s.len() >= 16 && s.contains('T') {
        let date = &s[..10];
        let time = &s[11..16];
        format!("{date} · {time}")
    } else if s.is_empty() {
        "Just now".into()
    } else {
        s.to_string()
    }
}

pub fn format_note_short_date(iso: &str) -> String {
    let s = iso.trim();
    if s.len() >= 16 && s.contains('T') {
        s[5..10].replace('-', "/")
    } else {
        "Today".into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use boredroom_core::{NapkinNote, NapkinWorkspace};

    #[test]
    fn blank_workspace_starts_clean_with_single_empty_note() {
        let ws = RichNapkinWorkspace::blank();
        assert_eq!(ws.notebooks, vec!["Notes"]);
        assert_eq!(ws.notes.len(), 1);
        assert!(ws.notes[0].is_empty());
        assert!(ws.is_effectively_blank());
    }

    #[test]
    fn html_and_markdown_roundtrip_cleanly() {
        let md = "## Heading\n- First item\n- Second item\n> A calm quote\nParagraph with [[Linked Page]]";
        let html = markdown_to_initial_html(md);
        assert!(html.contains("<h2>Heading</h2>"));
        assert!(html.contains("<ul><li>First item</li><li>Second item</li></ul>"));
        assert!(html.contains("<blockquote>A calm quote</blockquote>"));

        let back = html_to_markdown_text(&html);
        assert!(back.contains("## Heading"));
        assert!(back.contains("- First item"));
        assert!(back.contains("> A calm quote"));
        assert_eq!(extract_page_links(&back), vec!["Linked Page"]);
    }

    #[test]
    fn exports_clean_markdown_with_checklist() {
        let note = RichNapkinNote {
            id: "n1".into(),
            title: "Project Plan".into(),
            body: "Draft milestones for Q2.".into(),
            notebook: "Notes".into(),
            tags: vec!["planning".into()],
            checklist: vec![
                NoteCheckItem {
                    id: "c1".into(),
                    text: "Write spec".into(),
                    done: true,
                },
                NoteCheckItem {
                    id: "c2".into(),
                    text: "Review design".into(),
                    done: false,
                },
            ],
            ..Default::default()
        };
        let md = export_note_markdown(&note);
        assert!(md.contains("# Project Plan"));
        assert!(md.contains("#planning"));
        assert!(md.contains("- [x] Write spec"));
        assert!(md.contains("- [ ] Review design"));
    }

    #[test]
    fn parses_page_links_and_discovers_backlinks() {
        let ws = RichNapkinWorkspace {
            notebooks: vec!["Notes".into(), "Meetings".into()],
            notes: vec![
                RichNapkinNote {
                    id: "n1".into(),
                    title: "Architecture".into(),
                    body: "Discussed during [[Weekly Sync]] and [[Q2 Roadmap]].".into(),
                    notebook: "Notes".into(),
                    ..Default::default()
                },
                RichNapkinNote {
                    id: "n2".into(),
                    title: "Weekly Sync".into(),
                    body: "Follow up on [[Architecture]] before Friday.".into(),
                    notebook: "Meetings".into(),
                    ..Default::default()
                },
            ],
        };

        let links = extract_page_links(&ws.notes[0].body);
        assert_eq!(links, vec!["Weekly Sync", "Q2 Roadmap"]);

        let backlinks = find_backlinks(&ws, "n1", "Architecture");
        assert_eq!(backlinks.len(), 1);
        assert_eq!(backlinks[0].source_id, "n2");
    }

    #[test]
    fn promotes_note_with_checklist_and_links_to_typo_doc() {
        let note = RichNapkinNote {
            id: "n1".into(),
            title: "Design Brief".into(),
            body: "# Overview\n- Clear typography\n> Calm minimalism".into(),
            notebook: "Notes".into(),
            checklist: vec![NoteCheckItem {
                id: "c1".into(),
                text: "Ship release".into(),
                done: true,
            }],
            ..Default::default()
        };

        let doc = note_to_typo_doc(&note);
        assert_eq!(doc.title, "Design Brief");
        assert!(doc
            .blocks
            .iter()
            .any(|b| b.kind == BlockKind::Heading1 && b.text == "Overview"));
        assert!(doc.blocks.iter().any(|b| b.kind == BlockKind::BulletList));
        assert!(doc.blocks.iter().any(|b| b.kind == BlockKind::Quote));
        assert!(doc
            .blocks
            .iter()
            .any(|b| b.kind == BlockKind::Checklist && b.checked));
    }

    #[test]
    fn rich_napkin_json_stays_compatible_with_core_napkin_workspace() {
        let mut ws = RichNapkinWorkspace {
            notebooks: vec!["Notes".into()],
            notes: vec![RichNapkinNote {
                id: "n1".into(),
                title: "Sketch Note".into(),
                body: "Body".into(),
                notebook: "Notes".into(),
                body_html: Some("<p>Body</p>".into()),
                sketches: vec![SketchStroke {
                    id: "s1".into(),
                    color: "#0071e3".into(),
                    width: 3.0,
                    opacity: 1.0,
                    points: vec![[10.0, 10.0], [50.0, 40.0]],
                }],
                ..Default::default()
            }],
        };

        let json = ws.to_json_pretty();
        let core_back: NapkinWorkspace = serde_json::from_str(&json)
            .expect("RichNapkinWorkspace must stay compatible with boredroom_core::NapkinWorkspace");
        assert_eq!(core_back.notes.len(), 1);
        assert_eq!(core_back.notes[0].title, "Sketch Note");

        let core_seed = NapkinWorkspace {
            notebooks: vec!["Notes".into()],
            notes: vec![NapkinNote {
                id: "seed_1".into(),
                title: "From Core".into(),
                notebook: "Notes".into(),
                ..Default::default()
            }],
        };
        ws = RichNapkinWorkspace::from_json_str(&serde_json::to_string(&core_seed).unwrap());
        assert_eq!(ws.notes[0].title, "From Core");
    }

    #[test]
    fn stroke_hit_test_detects_eraser_proximity() {
        let stroke = SketchStroke {
            id: "s1".into(),
            color: "ink".into(),
            width: 3.0,
            opacity: 1.0,
            points: vec![[0.0, 0.0], [100.0, 0.0]],
        };
        assert!(stroke_hit_test(&stroke, 50.0, 5.0, 10.0));
        assert!(!stroke_hit_test(&stroke, 50.0, 40.0, 10.0));
    }
}
