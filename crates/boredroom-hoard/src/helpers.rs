use base64::Engine;
use boredroom_core::{
    clean_display_name, new_id, now_iso, AppId, BlockKind, CalendarWorkspace, CellData, CellStyle,
    CellmateWorkbook, DocBlock, FileRecord, FormWorkspace, MailWorkspace, NapkinWorkspace,
    SlideDeck, SpreadsheetSheet, TypoDoc,
};
use boredroom_storage::{decode_base64_bytes, format_bytes, VirtualDrive, SAMPLE_SQUINT_FILE_ID};
use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DriveView {
    All,
    Starred,
    Recent,
    Trash,
    Folder(String),
}

impl DriveView {
    pub fn label(&self) -> String {
        match self {
            DriveView::All => "All Files".into(),
            DriveView::Starred => "Starred".into(),
            DriveView::Recent => "Recents".into(),
            DriveView::Trash => "Trash".into(),
            DriveView::Folder(p) => format_folder_label(p),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SortField {
    Name,
    Updated,
    Size,
    App,
}

impl SortField {
    pub fn as_str(self) -> &'static str {
        match self {
            SortField::Name => "name",
            SortField::Updated => "updated",
            SortField::Size => "size",
            SortField::App => "app",
        }
    }

    pub fn from_str(s: &str) -> Self {
        match s {
            "updated" => SortField::Updated,
            "size" => SortField::Size,
            "app" => SortField::App,
            _ => SortField::Name,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LayoutMode {
    Grid,
    List,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StorageSegment {
    pub app: AppId,
    pub bytes: usize,
    pub count: usize,
    pub percent: f64,
}

/// Returns `false` for hidden internal metadata files (such as Squint's annotations JSON store)
/// that should never appear as clutter in Hoard's file browser.
pub fn is_user_visible_file(file: &FileRecord) -> bool {
    file.id != SAMPLE_SQUINT_FILE_ID && !file.name.to_ascii_lowercase().ends_with(".squint.json")
}

/// Understated, human-readable file kind label for Finder grid cards and list rows.
pub fn human_kind_label(file: &FileRecord) -> &'static str {
    match file.app {
        AppId::Typo => "Document",
        AppId::Cellmate => "Spreadsheet",
        AppId::Slideways => "Presentation",
        AppId::Squint => "PDF",
        AppId::Napkin => "Note",
        AppId::RedTape => "Form",
        AppId::ReplyAll => "Mailbox",
        AppId::Overbook => "Calendar",
        AppId::Hoard => {
            let lower = file.name.to_ascii_lowercase();
            if lower.ends_with(".json") {
                "JSON"
            } else if lower.ends_with(".txt") || lower.ends_with(".md") || lower.ends_with(".csv") {
                "Text"
            } else if lower.ends_with(".zip") {
                "Archive"
            } else if lower.ends_with(".png")
                || lower.ends_with(".jpg")
                || lower.ends_with(".jpeg")
                || lower.ends_with(".svg")
                || lower.ends_with(".webp")
            {
                "Image"
            } else {
                "File"
            }
        }
    }
}

/// Formats a virtual folder path cleanly (e.g. `"/Documents"` -> `"Documents"`, `"/"` -> `"Drive"`).
pub fn format_folder_label(path: &str) -> String {
    let trimmed = path.trim().trim_matches('/');
    if trimmed.is_empty() {
        "Drive".into()
    } else {
        trimmed.to_string()
    }
}

pub fn compute_storage_breakdown(drive: &VirtualDrive) -> Vec<StorageSegment> {
    let mut totals: BTreeMap<AppId, (usize, usize)> = BTreeMap::new();
    let mut grand_total = 0usize;

    for f in &drive.files {
        let entry = totals.entry(f.app).or_insert((0, 0));
        entry.0 += f.size_bytes;
        entry.1 += 1;
        grand_total += f.size_bytes;
    }

    let denom = grand_total.max(1) as f64;
    let mut segs: Vec<StorageSegment> = totals
        .into_iter()
        .map(|(app, (bytes, count))| StorageSegment {
            app,
            bytes,
            count,
            percent: (bytes as f64 / denom) * 100.0,
        })
        .collect();
    segs.sort_by(|a, b| b.bytes.cmp(&a.bytes));
    segs
}

pub fn filter_and_sort_files(
    drive: &VirtualDrive,
    view: &DriveView,
    query: &str,
    sort_field: SortField,
    ascending: bool,
) -> Vec<FileRecord> {
    let q = query.trim().to_ascii_lowercase();

    let mut list: Vec<FileRecord> = match view {
        DriveView::All => drive
            .list_files(false)
            .into_iter()
            .filter(|f| is_user_visible_file(f))
            .cloned()
            .collect(),
        DriveView::Starred => drive
            .starred_files()
            .into_iter()
            .filter(|f| is_user_visible_file(f))
            .cloned()
            .collect(),
        DriveView::Recent => {
            let mut v: Vec<FileRecord> = drive
                .list_files(false)
                .into_iter()
                .filter(|f| is_user_visible_file(f))
                .cloned()
                .collect();
            v.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
            v
        }
        DriveView::Trash => drive
            .trashed_files()
            .into_iter()
            .filter(|f| is_user_visible_file(f))
            .cloned()
            .collect(),
        DriveView::Folder(path) => drive
            .files_in_folder(path)
            .into_iter()
            .filter(|f| is_user_visible_file(f))
            .cloned()
            .collect(),
    };

    if !q.is_empty() {
        list.retain(|f| {
            f.display_name().to_ascii_lowercase().contains(&q)
                || f.name.to_ascii_lowercase().contains(&q)
                || f.folder_path.to_ascii_lowercase().contains(&q)
                || human_kind_label(f).to_ascii_lowercase().contains(&q)
                || f.app.name().to_ascii_lowercase().contains(&q)
                || f.tags.iter().any(|t| t.to_ascii_lowercase().contains(&q))
                || (!f.is_base64 && f.content.to_ascii_lowercase().contains(&q))
        });
    }

    list.sort_by(|a, b| {
        let ord = match sort_field {
            SortField::Name => a
                .display_name()
                .to_ascii_lowercase()
                .cmp(&b.display_name().to_ascii_lowercase()),
            SortField::Updated => a.updated_at.cmp(&b.updated_at),
            SortField::Size => a.size_bytes.cmp(&b.size_bytes),
            SortField::App => human_kind_label(a).cmp(human_kind_label(b)).then_with(|| {
                a.display_name()
                    .to_ascii_lowercase()
                    .cmp(&b.display_name().to_ascii_lowercase())
            }),
        };
        if ascending {
            ord
        } else {
            ord.reverse()
        }
    });

    list
}

/// Classify a desktop uploaded file and normalize it cleanly for `VirtualDrive`.
pub struct PreparedUpload {
    pub name: String,
    pub app: AppId,
    pub mime_type: String,
    pub content: String,
    pub is_base64: bool,
}

pub fn prepare_uploaded_file(filename: &str, raw_bytes: &[u8]) -> PreparedUpload {
    let lower = filename.to_ascii_lowercase();

    if lower.ends_with(".pdf") {
        return PreparedUpload {
            name: filename.to_string(),
            app: AppId::Squint,
            mime_type: "application/pdf".into(),
            content: base64::engine::general_purpose::STANDARD.encode(raw_bytes),
            is_base64: true,
        };
    }

    if let Ok(text) = std::str::from_utf8(raw_bytes) {
        if lower.ends_with(".typo.json") {
            return PreparedUpload {
                name: filename.to_string(),
                app: AppId::Typo,
                mime_type: AppId::Typo.mime_type().into(),
                content: text.to_string(),
                is_base64: false,
            };
        }
        if lower.ends_with(".md") || lower.ends_with(".txt") {
            let base = filename
                .strip_suffix(".md")
                .or_else(|| filename.strip_suffix(".txt"))
                .unwrap_or(filename);
            let doc = markdown_to_typo_doc(base, text);
            let json = serde_json::to_string_pretty(&doc).unwrap_or_else(|_| text.to_string());
            return PreparedUpload {
                name: format!("{base}.typo.json"),
                app: AppId::Typo,
                mime_type: AppId::Typo.mime_type().into(),
                content: json,
                is_base64: false,
            };
        }
        if lower.ends_with(".cell.json") {
            return PreparedUpload {
                name: filename.to_string(),
                app: AppId::Cellmate,
                mime_type: AppId::Cellmate.mime_type().into(),
                content: text.to_string(),
                is_base64: false,
            };
        }
        if lower.ends_with(".csv") {
            let base = filename.strip_suffix(".csv").unwrap_or(filename);
            let wb = csv_to_workbook(base, text);
            let json = serde_json::to_string_pretty(&wb).unwrap_or_else(|_| text.to_string());
            return PreparedUpload {
                name: format!("{base}.cell.json"),
                app: AppId::Cellmate,
                mime_type: AppId::Cellmate.mime_type().into(),
                content: json,
                is_base64: false,
            };
        }
        if lower.ends_with(".deck.json") {
            return PreparedUpload {
                name: filename.to_string(),
                app: AppId::Slideways,
                mime_type: AppId::Slideways.mime_type().into(),
                content: text.to_string(),
                is_base64: false,
            };
        }
        if lower.ends_with(".json") {
            return PreparedUpload {
                name: filename.to_string(),
                app: AppId::Hoard,
                mime_type: "application/json".into(),
                content: text.to_string(),
                is_base64: false,
            };
        }
        return PreparedUpload {
            name: filename.to_string(),
            app: AppId::Hoard,
            mime_type: "text/plain".into(),
            content: text.to_string(),
            is_base64: false,
        };
    }

    PreparedUpload {
        name: filename.to_string(),
        app: AppId::Hoard,
        mime_type: "application/octet-stream".into(),
        content: base64::engine::general_purpose::STANDARD.encode(raw_bytes),
        is_base64: true,
    }
}

fn markdown_to_typo_doc(title: &str, text: &str) -> TypoDoc {
    let mut blocks = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let (kind, body, checked) = if let Some(rest) = trimmed.strip_prefix("# ") {
            (BlockKind::Heading1, rest.to_string(), false)
        } else if let Some(rest) = trimmed.strip_prefix("## ") {
            (BlockKind::Heading2, rest.to_string(), false)
        } else if let Some(rest) = trimmed.strip_prefix("### ") {
            (BlockKind::Heading3, rest.to_string(), false)
        } else if let Some(rest) = trimmed.strip_prefix("- [x] ") {
            (BlockKind::Checklist, rest.to_string(), true)
        } else if let Some(rest) = trimmed.strip_prefix("- [ ] ") {
            (BlockKind::Checklist, rest.to_string(), false)
        } else if let Some(rest) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
        {
            (BlockKind::BulletList, rest.to_string(), false)
        } else if let Some(rest) = trimmed.strip_prefix("> ") {
            (BlockKind::Quote, rest.to_string(), false)
        } else if trimmed == "---" || trimmed == "***" {
            (BlockKind::Divider, String::new(), false)
        } else {
            (BlockKind::Paragraph, trimmed.to_string(), false)
        };
        blocks.push(DocBlock {
            id: new_id("blk"),
            kind,
            text: body,
            checked,
            ..Default::default()
        });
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
        title: title.to_string(),
        subtitle: String::new(),
        icon: String::new(),
        blocks,
        comments: Vec::new(),
        updated_at: now_iso(),
        page_mode: true,
        font_family: "sans".into(),
    }
}

fn csv_to_workbook(title: &str, csv_text: &str) -> CellmateWorkbook {
    let mut cells = BTreeMap::new();
    let mut max_cols = 8usize;
    let mut row_count = 0usize;
    for (r_idx, line) in csv_text.lines().enumerate() {
        if line.trim().is_empty() {
            continue;
        }
        row_count = r_idx + 1;
        let fields = split_csv_row(line);
        max_cols = max_cols.max(fields.len() + 2);
        for (c_idx, val) in fields.into_iter().enumerate() {
            let col = col_letters(c_idx);
            let addr = format!("{col}{}", r_idx + 1);
            cells.insert(
                addr,
                CellData {
                    raw: val,
                    style: CellStyle {
                        bold: r_idx == 0,
                        bg_color: if r_idx == 0 {
                            Some("#f1f5f9".into())
                        } else {
                            None
                        },
                        ..Default::default()
                    },
                },
            );
        }
    }
    CellmateWorkbook {
        title: title.to_string(),
        active_sheet: 0,
        sheets: vec![SpreadsheetSheet {
            name: "Sheet 1".into(),
            rows: (row_count + 12).max(25),
            cols: max_cols,
            cells,
            col_widths: BTreeMap::new(),
            charts: Vec::new(),
        }],
    }
}

fn split_csv_row(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_q = false;
    let mut it = line.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            '"' => {
                if in_q && it.peek() == Some(&'"') {
                    cur.push('"');
                    it.next();
                } else {
                    in_q = !in_q;
                }
            }
            ',' if !in_q => {
                out.push(cur.trim().to_string());
                cur.clear();
            }
            _ => cur.push(c),
        }
    }
    out.push(cur.trim().to_string());
    out
}

fn col_letters(mut idx: usize) -> String {
    let mut out = String::new();
    loop {
        out.insert(0, (b'A' + (idx % 26) as u8) as char);
        if idx < 26 {
            break;
        }
        idx = idx / 26 - 1;
    }
    out
}

/// Extract raw downloadable bytes for any `FileRecord`.
pub fn file_raw_bytes(file: &FileRecord) -> Vec<u8> {
    if file.is_base64 {
        decode_base64_bytes(&file.content).unwrap_or_else(|_| file.content.as_bytes().to_vec())
    } else {
        file.content.as_bytes().to_vec()
    }
}

/// Human-friendly short preview of a file for the Inspector drawer.
pub enum FilePreview {
    PdfThumb {
        svg: String,
        pages: usize,
        title: Option<String>,
    },
    Summary {
        headline: String,
        bullets: Vec<String>,
    },
    CodeSnippet(String),
}

pub fn build_file_preview(file: &FileRecord) -> FilePreview {
    if file.app == AppId::Squint && file.is_base64 {
        if let Ok(bytes) = decode_base64_bytes(&file.content) {
            if let Ok(parsed) = boredroom_pdf::parse_pdf(&bytes) {
                let svg = boredroom_pdf::render_thumbnail_svg(&parsed, 0, 260.0);
                return FilePreview::PdfThumb {
                    svg,
                    pages: parsed.pages.len(),
                    title: parsed.metadata.title.clone(),
                };
            }
        }
        return FilePreview::Summary {
            headline: file.display_name(),
            bullets: vec![
                format!("Size: {}", format_bytes(file.size_bytes)),
                "Open in Squint to view and annotate.".into(),
            ],
        };
    }

    if !file.is_base64 {
        match file.app {
            AppId::Typo => {
                if let Ok(doc) = serde_json::from_str::<TypoDoc>(&file.content) {
                    let mut bullets = Vec::new();
                    if !doc.subtitle.trim().is_empty() {
                        bullets.push(doc.subtitle);
                    }
                    for b in doc.blocks.iter().take(4) {
                        if !b.text.trim().is_empty() {
                            bullets.push(truncate_chars(&b.text, 88));
                        }
                    }
                    bullets.push(format!(
                        "{} blocks · {} comments",
                        doc.blocks.len(),
                        doc.comments.len()
                    ));
                    let headline = if doc.title.trim().is_empty() {
                        file.display_name()
                    } else {
                        clean_display_name(&doc.title)
                    };
                    return FilePreview::Summary { headline, bullets };
                }
            }
            AppId::Cellmate => {
                if let Ok(wb) = serde_json::from_str::<CellmateWorkbook>(&file.content) {
                    let total_cells: usize = wb.sheets.iter().map(|s| s.cells.len()).sum();
                    let names: Vec<String> = wb.sheets.iter().map(|s| s.name.clone()).collect();
                    let headline = if wb.title.trim().is_empty() {
                        file.display_name()
                    } else {
                        clean_display_name(&wb.title)
                    };
                    return FilePreview::Summary {
                        headline,
                        bullets: vec![
                            format!("Sheets ({}): {}", wb.sheets.len(), names.join(", ")),
                            format!("Populated cells: {total_cells}"),
                        ],
                    };
                }
            }
            AppId::Slideways => {
                if let Ok(deck) = serde_json::from_str::<SlideDeck>(&file.content) {
                    let mut bullets = vec![format!("{} slides", deck.slides.len())];
                    for (i, s) in deck.slides.iter().take(4).enumerate() {
                        if !s.title.trim().is_empty() {
                            bullets.push(format!("{}. {}", i + 1, truncate_chars(&s.title, 64)));
                        }
                    }
                    let headline = if deck.title.trim().is_empty() {
                        file.display_name()
                    } else {
                        clean_display_name(&deck.title)
                    };
                    return FilePreview::Summary { headline, bullets };
                }
            }
            AppId::Napkin => {
                if let Ok(ws) = serde_json::from_str::<NapkinWorkspace>(&file.content) {
                    let mut bullets = vec![format!(
                        "{} notes across {} notebooks",
                        ws.notes.len(),
                        ws.notebooks.len()
                    )];
                    for n in ws.notes.iter().take(3) {
                        if !n.title.trim().is_empty() {
                            bullets.push(truncate_chars(&n.title, 72));
                        }
                    }
                    return FilePreview::Summary {
                        headline: file.display_name(),
                        bullets,
                    };
                }
            }
            AppId::RedTape => {
                if let Ok(ws) = serde_json::from_str::<FormWorkspace>(&file.content) {
                    let subs: usize = ws.forms.iter().map(|f| f.submissions.len()).sum();
                    return FilePreview::Summary {
                        headline: file.display_name(),
                        bullets: vec![
                            format!("{} form(s)", ws.forms.len()),
                            format!("{subs} response(s)"),
                        ],
                    };
                }
            }
            AppId::ReplyAll => {
                if let Ok(ws) = serde_json::from_str::<MailWorkspace>(&file.content) {
                    return FilePreview::Summary {
                        headline: file.display_name(),
                        bullets: vec![format!("{} thread(s)", ws.threads.len())],
                    };
                }
            }
            AppId::Overbook => {
                if let Ok(ws) = serde_json::from_str::<CalendarWorkspace>(&file.content) {
                    return FilePreview::Summary {
                        headline: file.display_name(),
                        bullets: vec![format!("{} scheduled event(s)", ws.events.len())],
                    };
                }
            }
            _ => {}
        }

        return FilePreview::CodeSnippet(truncate_chars(&file.content, 480));
    }

    FilePreview::Summary {
        headline: file.display_name(),
        bullets: vec![
            format!("Kind: {}", human_kind_label(file)),
            format!("Size: {}", format_bytes(file.size_bytes)),
        ],
    }
}

pub fn truncate_chars(s: &str, max_chars: usize) -> String {
    let mut out: String = s.chars().take(max_chars).collect();
    if s.chars().count() > max_chars {
        out.push('…');
    }
    out
}

pub fn format_short_ts(iso: &str) -> String {
    if iso.len() >= 16 {
        iso[..16].replace('T', " ")
    } else {
        iso.to_string()
    }
}
