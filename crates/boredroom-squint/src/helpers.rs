//! Pure-Rust helpers for Squint PDF Viewer (file filtering, annotation bridging,
//! zoom/rotation coordinate math, lazy annotation persistence, and text extraction formatting).

use boredroom_core::{
    now_iso, AppId, FileRecord, PdfAnnotation as CoreAnnotation, PdfAnnotationKind as CoreKind,
    SquintWorkspace,
};
use boredroom_pdf::{
    extract_all_text, ParsedPdf, PdfAnnotation as RenderAnnotation,
    PdfAnnotationKind as RenderKind, PdfRect,
};
use boredroom_storage::{VirtualDrive, SAMPLE_SQUINT_FILE_ID};

pub const MIN_ZOOM: f32 = 0.25;
pub const MAX_ZOOM: f32 = 4.0;
pub const SQUINT_MODE_ZOOM: f32 = 4.0;

/// Interactive annotation placement tool in Squint.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnnotationTool {
    None,
    Highlight,
    Underline,
    StickyNote,
    Bookmark,
}

impl AnnotationTool {
    pub fn label(self) -> &'static str {
        match self {
            Self::None => "Browse",
            Self::Highlight => "Highlight",
            Self::Underline => "Underline",
            Self::StickyNote => "Sticky Note",
            Self::Bookmark => "Bookmark",
        }
    }

    pub fn default_color(self) -> &'static str {
        match self {
            Self::Highlight => "#fde047",
            Self::Underline => "#38bdf8",
            Self::StickyNote => "#fbbf24",
            Self::Bookmark => "#a78bfa",
            Self::None => "#fde047",
        }
    }

    pub fn default_size(self) -> (f32, f32) {
        match self {
            Self::Highlight => (180.0, 16.0),
            // Thin height (<= 4.0 pt) signals Underline in boredroom_core::PdfAnnotationKind::Highlight
            Self::Underline => (180.0, 3.0),
            Self::StickyNote => (20.0, 20.0),
            Self::Bookmark => (24.0, 24.0),
            Self::None => (120.0, 16.0),
        }
    }
}

/// Which right-hand drawer panel is active.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RightPanel {
    Closed,
    Annotations,
    ExtractText,
}

/// Returns `true` if a `FileRecord` is an actual displayable PDF file (excluding the
/// `SquintWorkspace` JSON metadata file stored in `SAMPLE_SQUINT_FILE_ID`).
pub fn is_pdf_file(rec: &FileRecord) -> bool {
    if rec.trashed || rec.id == SAMPLE_SQUINT_FILE_ID {
        return false;
    }
    let lower_name = rec.name.to_ascii_lowercase();
    rec.mime_type.eq_ignore_ascii_case("application/pdf") || lower_name.ends_with(".pdf")
}

/// Resolves the initial PDF file ID to display on mount without ever fabricating or seeding files.
/// Returns `None` when the workspace has no PDFs so Squint renders its serene dropzone.
pub fn resolve_initial_pdf_id(
    drive: &VirtualDrive,
    active_file_id: Option<&str>,
) -> Option<String> {
    if let Some(active) = active_file_id {
        if drive.get_file(active).is_some_and(is_pdf_file) {
            return Some(active.to_string());
        }
    }
    if let Some(ws) = drive.load_json_file::<SquintWorkspace>(SAMPLE_SQUINT_FILE_ID) {
        if let Some(recent) = ws.recent_file_id {
            if drive.get_file(&recent).is_some_and(is_pdf_file) {
                return Some(recent);
            }
        }
    }
    drive
        .list_files(false)
        .into_iter()
        .find(|f| is_pdf_file(f))
        .map(|f| f.id.clone())
}

/// Updates Squint's persistent annotations store in `VirtualDrive`.
///
/// When `create_if_missing` is `false`, this is a no-op if `SAMPLE_SQUINT_FILE_ID` does not
/// exist yet — preventing Squint from polluting a blank workspace on mount or passive browsing.
/// When `create_if_missing` is `true` (only when a user adds an annotation), the store is
/// created lazily.
pub fn mutate_squint_workspace(
    drive: &mut VirtualDrive,
    create_if_missing: bool,
    mutate: impl FnOnce(&mut SquintWorkspace),
) {
    let exists = drive.get_file(SAMPLE_SQUINT_FILE_ID).is_some();
    if !exists && !create_if_missing {
        return;
    }

    let mut ws = drive
        .load_json_file::<SquintWorkspace>(SAMPLE_SQUINT_FILE_ID)
        .unwrap_or_default();
    mutate(&mut ws);

    if exists {
        let _ = drive.save_json_file(SAMPLE_SQUINT_FILE_ID, &ws, None);
    } else {
        let json = serde_json::to_string_pretty(&ws).unwrap_or_default();
        let ts = now_iso();
        drive.upsert_file(FileRecord {
            id: SAMPLE_SQUINT_FILE_ID.into(),
            name: "Squint Annotations.squint.json".into(),
            folder_path: "/Workspace".into(),
            app: AppId::Squint,
            mime_type: "application/vnd.boredroom.squint+json".into(),
            size_bytes: json.len(),
            content: json,
            is_base64: false,
            starred: false,
            trashed: false,
            tags: vec!["annotations".into(), "pdf".into()],
            created_at: ts.clone(),
            updated_at: ts,
            versions: Vec::new(),
        });
    }
}

/// Detects whether `SAMPLE_PDF_FILE_ID` is still the minimal 2-page stub from `boredroom-storage`
/// and should be upgraded to the full 3-page `boredroom-pdf` Employee Handbook.
pub fn needs_handbook_upgrade(bytes: &[u8]) -> bool {
    if bytes.is_empty() {
        return true;
    }
    !bytes
        .windows(b"boredroom-pdf".len())
        .any(|w| w == b"boredroom-pdf")
}

/// Returns `true` when a `boredroom_core::PdfAnnotation` represents an underline overlay.
pub fn is_underline_annotation(ann: &CoreAnnotation) -> bool {
    ann.kind == CoreKind::Highlight && ann.h <= 4.0
}

/// Converts persisted `boredroom_core::PdfAnnotation` records for `file_id` into
/// `boredroom_pdf::PdfAnnotation` overlays understood by `render_page_svg`.
pub fn to_render_annotations(core_anns: &[CoreAnnotation], file_id: &str) -> Vec<RenderAnnotation> {
    core_anns
        .iter()
        .filter(|a| a.file_id == file_id)
        .filter_map(|a| {
            let kind = match a.kind {
                CoreKind::Highlight if a.h <= 4.0 => RenderKind::Underline,
                CoreKind::Highlight => RenderKind::Highlight,
                CoreKind::StickyNote => RenderKind::StickyNote,
                CoreKind::Bookmark => return None,
            };
            Some(RenderAnnotation {
                id: a.id.clone(),
                page_index: a.page,
                kind,
                bbox: PdfRect::new(a.x, a.y, a.w.max(12.0), a.h.max(3.0)),
                color: a.color.clone(),
                note: if a.text.trim().is_empty() {
                    None
                } else {
                    Some(a.text.clone())
                },
                author: None,
            })
        })
        .collect()
}

/// Converts a click offset `(rel_x, rel_y)` inside the rotated rendered page container
/// back into unrotated top-left PDF page-point coordinates.
pub fn screen_click_to_pdf_coords(
    rel_x: f32,
    rel_y: f32,
    page_w: f32,
    page_h: f32,
    scale: f32,
    user_rotation: i32,
) -> (f32, f32) {
    let s = scale.max(0.05);
    let rot = ((user_rotation % 360) + 360) % 360;
    let ux = rel_x / s;
    let uy = rel_y / s;

    let (px, py) = match rot {
        90 => (uy, (page_h - ux).clamp(0.0, page_h)),
        180 => (
            (page_w - ux).clamp(0.0, page_w),
            (page_h - uy).clamp(0.0, page_h),
        ),
        270 => ((page_w - uy).clamp(0.0, page_w), ux),
        _ => (ux, uy),
    };
    (px.clamp(0.0, page_w), py.clamp(0.0, page_h))
}

/// Computes container dimensions `(width_px, height_px)` accounting for zoom scale and user rotation.
pub fn rotated_frame_dimensions(
    page_w: f32,
    page_h: f32,
    scale: f32,
    user_rotation: i32,
) -> (f32, f32) {
    let rot = ((user_rotation % 360) + 360) % 360;
    if rot == 90 || rot == 270 {
        (page_h * scale, page_w * scale)
    } else {
        (page_w * scale, page_h * scale)
    }
}

/// Computes next zoom-in or zoom-out step clamped to `[MIN_ZOOM, MAX_ZOOM]`.
pub fn step_zoom(current: f32, zoom_in: bool) -> f32 {
    let step = if current >= 2.0 { 0.5 } else { 0.15 };
    let next = if zoom_in {
        current + step
    } else {
        current - step
    };
    ((next * 100.0).round() / 100.0).clamp(MIN_ZOOM, MAX_ZOOM)
}

/// Formats extracted plain text for either a single page or the full document.
pub fn format_extracted_text(pdf: &ParsedPdf, page_index: usize, all_pages: bool) -> String {
    let pages = extract_all_text(pdf);
    if all_pages {
        pages
            .iter()
            .enumerate()
            .map(|(idx, text)| format!("--- Page {} ---\n{}", idx + 1, text))
            .collect::<Vec<_>>()
            .join("\n\n")
    } else {
        pages.get(page_index).cloned().unwrap_or_default()
    }
}

/// Ensures an uploaded file has a clean `.pdf` filename.
pub fn sanitize_pdf_filename(name: &str) -> String {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return "Document.pdf".to_string();
    }
    if trimmed.to_ascii_lowercase().ends_with(".pdf") {
        trimmed.to_string()
    } else {
        format!("{trimmed}.pdf")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use boredroom_core::AppId;
    use boredroom_pdf::{generate_sample_boredroom_pdf, parse_pdf};
    use boredroom_storage::generate_minimal_starter_pdf;

    #[test]
    fn filters_out_squint_workspace_json_from_pdf_list() {
        let ws_rec = FileRecord {
            id: SAMPLE_SQUINT_FILE_ID.into(),
            name: "Squint Annotations.squint.json".into(),
            app: AppId::Squint,
            mime_type: "application/vnd.boredroom.squint+json".into(),
            ..Default::default()
        };
        assert!(!is_pdf_file(&ws_rec));

        let pdf_rec = FileRecord {
            id: "pdf_1".into(),
            name: "Report.pdf".into(),
            app: AppId::Hoard,
            mime_type: "application/pdf".into(),
            ..Default::default()
        };
        assert!(is_pdf_file(&pdf_rec));
    }

    #[test]
    fn blank_drive_returns_no_initial_pdf_and_creates_annotations_only_lazily() {
        let mut drive = VirtualDrive::blank();
        assert_eq!(resolve_initial_pdf_id(&drive, None), None);

        // Passive mutation must NOT fabricate SAMPLE_SQUINT_FILE_ID on an empty workspace.
        mutate_squint_workspace(&mut drive, false, |ws| {
            ws.recent_file_id = Some("nonexistent".into());
        });
        assert!(drive.files.is_empty());

        // Adding an annotation creates SAMPLE_SQUINT_FILE_ID lazily.
        mutate_squint_workspace(&mut drive, true, |ws| {
            ws.annotations.push(CoreAnnotation {
                id: "ann_1".into(),
                file_id: "pdf_1".into(),
                page: 0,
                kind: CoreKind::StickyNote,
                x: 20.0,
                y: 20.0,
                w: 20.0,
                h: 20.0,
                color: "#fde047".into(),
                text: "Check section 2".into(),
                created_at: String::new(),
            });
        });
        assert!(drive.get_file(SAMPLE_SQUINT_FILE_ID).is_some());
        let saved: SquintWorkspace = drive.load_json_file(SAMPLE_SQUINT_FILE_ID).unwrap();
        assert_eq!(saved.annotations.len(), 1);
    }

    #[test]
    fn detects_minimal_stub_vs_upgraded_handbook() {
        let stub = generate_minimal_starter_pdf();
        assert!(needs_handbook_upgrade(&stub));

        let full = generate_sample_boredroom_pdf();
        assert!(!needs_handbook_upgrade(&full));
    }

    #[test]
    fn bridges_core_annotations_including_underline_and_bookmarks() {
        let core_anns = vec![
            CoreAnnotation {
                id: "a1".into(),
                file_id: "f1".into(),
                page: 0,
                kind: CoreKind::Highlight,
                x: 40.0,
                y: 80.0,
                w: 150.0,
                h: 16.0,
                color: "#fde047".into(),
                text: "Important".into(),
                created_at: String::new(),
            },
            CoreAnnotation {
                id: "a2".into(),
                file_id: "f1".into(),
                page: 0,
                kind: CoreKind::Highlight,
                x: 40.0,
                y: 120.0,
                w: 160.0,
                h: 3.0,
                color: "#38bdf8".into(),
                text: "Underlined".into(),
                created_at: String::new(),
            },
            CoreAnnotation {
                id: "a3".into(),
                file_id: "f1".into(),
                page: 1,
                kind: CoreKind::StickyNote,
                x: 200.0,
                y: 200.0,
                w: 20.0,
                h: 20.0,
                color: "#fbbf24".into(),
                text: "Check Q4".into(),
                created_at: String::new(),
            },
            CoreAnnotation {
                id: "a4".into(),
                file_id: "f1".into(),
                page: 2,
                kind: CoreKind::Bookmark,
                ..Default::default()
            },
            CoreAnnotation {
                id: "other_file".into(),
                file_id: "f2".into(),
                page: 0,
                kind: CoreKind::StickyNote,
                ..Default::default()
            },
        ];

        let mapped = to_render_annotations(&core_anns, "f1");
        assert_eq!(mapped.len(), 3);
        assert_eq!(mapped[0].kind, RenderKind::Highlight);
        assert_eq!(mapped[1].kind, RenderKind::Underline);
        assert_eq!(mapped[2].kind, RenderKind::StickyNote);
    }

    #[test]
    fn rotation_click_mapping_and_text_extraction() {
        let (x0, y0) = screen_click_to_pdf_coords(100.0, 200.0, 600.0, 800.0, 1.0, 0);
        assert!((x0 - 100.0).abs() < 0.01 && (y0 - 200.0).abs() < 0.01);

        let (x180, y180) = screen_click_to_pdf_coords(100.0, 200.0, 600.0, 800.0, 1.0, 180);
        assert!((x180 - 500.0).abs() < 0.01 && (y180 - 600.0).abs() < 0.01);

        let (fw, fh) = rotated_frame_dimensions(600.0, 800.0, 1.5, 90);
        assert!((fw - 1200.0).abs() < 0.01 && (fh - 900.0).abs() < 0.01);

        let parsed = parse_pdf(&generate_sample_boredroom_pdf()).unwrap();
        let all = format_extracted_text(&parsed, 0, true);
        assert!(all.contains("--- Page 1 ---"));
        assert!(all.contains("--- Page 3 ---"));
    }
}
