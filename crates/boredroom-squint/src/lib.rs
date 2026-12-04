//! Squint — Pure-Rust PDF Viewer for Boredroom.

pub mod helpers;
pub mod styles;

use boredroom_core::{
    clean_display_name, new_id, now_iso, AppId, BlockKind, BoredError, CrossAppEvent, DocBlock,
    PdfAnnotation as CoreAnnotation, PdfAnnotationKind as CoreKind, SquintWorkspace, ThemeMode,
    TypoDoc,
};
use boredroom_pdf::{
    generate_sample_boredroom_pdf, parse_pdf, pdf_from_base64, pdf_to_base64, render_page_svg,
    render_thumbnail_svg, search_pdf, ParsedPdf, PdfError, RenderOptions,
};
use boredroom_storage::{
    app_icon_svg, copy_text_to_clipboard, format_bytes, icon_close, icon_search,
    trigger_download_bytes, HeaderActions, HeaderCenter, IndependentAppHeader, WorkspaceContext,
    SAMPLE_PDF_FILE_ID, SAMPLE_SQUINT_FILE_ID,
};
use leptos::html;
use leptos::prelude::*;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

use crate::helpers::{
    format_extracted_text, is_pdf_file, is_underline_annotation, mutate_squint_workspace,
    needs_handbook_upgrade, resolve_initial_pdf_id, rotated_frame_dimensions,
    sanitize_pdf_filename, screen_click_to_pdf_coords, step_zoom, to_render_annotations,
    AnnotationTool, RightPanel, MAX_ZOOM, MIN_ZOOM, SQUINT_MODE_ZOOM,
};
use crate::styles::SQUINT_CSS;

const ANNOTATION_SWATCHES: &[(&str, &str)] = &[
    ("Yellow", "#fde047"),
    ("Amber", "#fbbf24"),
    ("Mint", "#86efac"),
    ("Sky", "#93c5fd"),
    ("Rose", "#fda4af"),
    ("Violet", "#c4b5fd"),
];

#[derive(Debug, Clone, PartialEq)]
struct ActivePdfData {
    file_id: String,
    file_name: String,
    display_name: String,
    size_bytes: usize,
    raw_bytes: Vec<u8>,
    base64: String,
    parsed: Result<ParsedPdf, PdfError>,
}

fn icon_sidebar() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2.5"/>
            <line x1="9" y1="3" x2="9" y2="21"/>
        </svg>
    }
}

fn icon_chevron_left() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="15 18 9 12 15 6"/>
        </svg>
    }
}

fn icon_chevron_right() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="9 18 15 12 9 6"/>
        </svg>
    }
}

fn icon_minus() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
    }
}

fn icon_plus_small() -> impl IntoView {
    view! {
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"/>
            <line x1="5" y1="12" x2="19" y2="12"/>
        </svg>
    }
}

fn icon_upload() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
        </svg>
    }
}

fn icon_download() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
    }
}

fn icon_annotate() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 20h9"/>
            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/>
        </svg>
    }
}

fn icon_rotate() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12a9 9 0 1 1-3-6.7L21 8"/>
            <path d="M21 3v5h-5"/>
        </svg>
    }
}

fn icon_dark_reading() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9"/>
            <path d="M12 3v18"/>
            <path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor"/>
        </svg>
    }
}

fn icon_documents() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/>
            <path d="M14 2v4a2 2 0 0 0 2 2h4"/>
        </svg>
    }
}

fn icon_view_options() -> impl IntoView {
    view! {
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <line x1="4" y1="6" x2="20" y2="6"/>
            <line x1="4" y1="12" x2="20" y2="12"/>
            <line x1="4" y1="18" x2="20" y2="18"/>
            <circle cx="9" cy="6" r="2" fill="var(--bg-surface)"/>
            <circle cx="15" cy="12" r="2" fill="var(--bg-surface)"/>
            <circle cx="10" cy="18" r="2" fill="var(--bg-surface)"/>
        </svg>
    }
}

/// Root Leptos component for the **Squint** PDF Viewer application.
#[component]
pub fn SquintApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    // Upgrade the minimal starter stub to the rich 3-page handbook ONLY when the user has
    // already opted into loading SAMPLE_PDF_FILE_ID (never auto-seeds on an empty workspace!).
    Effect::new(move |_| {
        let should_upgrade_existing = ctx.drive.with(|d| {
            let Some(rec) = d.get_file(SAMPLE_PDF_FILE_ID) else {
                return false;
            };
            if rec.trashed {
                return false;
            }
            if !rec.is_base64 {
                return true;
            }
            match pdf_from_base64(&rec.content) {
                Ok(bytes) => needs_handbook_upgrade(&bytes),
                Err(_) => true,
            }
        });

        if should_upgrade_existing {
            ctx.update_drive(|d| {
                let handbook = generate_sample_boredroom_pdf();
                d.ensure_sample_pdf(&handbook);
            });
        }
    });

    // Reactive list of all non-trashed `.pdf` files across VirtualDrive.
    let pdf_files = Memo::new(move |_| {
        ctx.drive.with(|d| {
            d.list_files(false)
                .into_iter()
                .filter(|f| is_pdf_file(f))
                .cloned()
                .collect::<Vec<_>>()
        })
    });

    // Resolve initial PDF without fabricating or auto-seeding anything.
    let initial_pdf_id = ctx.drive.with_untracked(|d| {
        let active = ctx.active_file_id.get_untracked();
        resolve_initial_pdf_id(d, active.as_deref())
    });

    // Viewer state signals
    let selected_file_id = RwSignal::new(initial_pdf_id);
    let current_page = RwSignal::new(0usize);
    let page_input_str = RwSignal::new("1".to_string());
    let zoom = RwSignal::new(1.05f32);
    let user_rotation = RwSignal::new(0i32);
    let dark_reading = RwSignal::new(ctx.settings.get_untracked().theme == ThemeMode::Dark);
    let show_thumbs = RwSignal::new(true);
    let right_panel = RwSignal::new(RightPanel::Closed);
    let use_native_viewer = RwSignal::new(false);
    let drag_depth = RwSignal::new(0i32);
    let is_dragging = Signal::derive(move || drag_depth.get() > 0);

    // Header popover & find bar states
    let switcher_open = RwSignal::new(false);
    let view_menu_open = RwSignal::new(false);
    let search_open = RwSignal::new(false);

    // Search state
    let search_query = RwSignal::new(String::new());
    let active_match_idx = RwSignal::new(0usize);

    // Annotation state
    let active_tool = RwSignal::new(AnnotationTool::None);
    let ann_color = RwSignal::new("#fde047".to_string());
    let ann_note_draft = RwSignal::new(String::new());
    let show_annotations = RwSignal::new(true);

    // Extract text drawer scope
    let extract_all_pages = RwSignal::new(false);

    // DOM refs
    let file_input_ref = NodeRef::<html::Input>::new();
    let search_input_ref = NodeRef::<html::Input>::new();
    let stage_ref = NodeRef::<html::Section>::new();
    let frame_ref = NodeRef::<html::Div>::new();

    // Sync immediately whenever Hoard selects a PDF, sample is loaded, or CrossAppEvent::OpenInSquint fires.
    Effect::new(move |_| {
        let active_opt = ctx.active_file_id.get();
        if let Some(active_id) = active_opt {
            let valid = ctx
                .drive
                .with(|d| d.get_file(&active_id).is_some_and(is_pdf_file));
            if valid && selected_file_id.get_untracked().as_deref() != Some(active_id.as_str()) {
                selected_file_id.set(Some(active_id));
                current_page.set(0);
                page_input_str.set("1".into());
                user_rotation.set(0);
                use_native_viewer.set(false);
                active_match_idx.set(0);
            }
        }
    });

    // React explicitly to OpenInSquint handoffs (reset to page 1 + subtle confirmation).
    Effect::new(move |last_seen_seq: Option<u64>| {
        let handoff = ctx.last_handoff.get();
        let Some(h) = handoff else {
            return last_seen_seq.unwrap_or(0);
        };
        if last_seen_seq == Some(h.seq) {
            return h.seq;
        }
        if let CrossAppEvent::OpenInSquint { ref title, .. } = h.event {
            current_page.set(0);
            page_input_str.set("1".into());
            use_native_viewer.set(false);
            ctx.toast_info(
                "Opened in Squint",
                clean_display_name(title),
            );
        }
        h.seq
    });

    // Keep dark_reading aligned when user toggles the global Light/Dark appearance.
    Effect::new(move |prev_theme: Option<ThemeMode>| {
        let theme = ctx.settings.with(|s| s.theme);
        if prev_theme.is_some() && prev_theme != Some(theme) {
            dark_reading.set(theme == ThemeMode::Dark);
        }
        theme
    });

    // Keep page input synced with current_page.
    Effect::new(move |_| {
        let p = current_page.get();
        page_input_str.set((p + 1).to_string());
    });

    // Focus inline search input whenever search bar opens.
    Effect::new(move |_| {
        if search_open.get() {
            #[cfg(target_arch = "wasm32")]
            if let Some(el) = search_input_ref.get() {
                let _ = el.focus();
            }
        }
    });

    // Load persisted SquintWorkspace reactively from VirtualDrive (defaults to empty if not created).
    let squint_workspace = Memo::new(move |_| {
        ctx.drive.with(|d| {
            d.load_json_file::<SquintWorkspace>(SAMPLE_SQUINT_FILE_ID)
                .unwrap_or_default()
        })
    });

    // Parse active PDF file bytes once per file/content change (cached for 60 FPS zoom & overlays).
    let active_pdf = Memo::new(move |_| -> Option<ActivePdfData> {
        let target_id = selected_file_id.get()?;
        let rec = ctx.drive.with(|d| {
            d.get_file(&target_id)
                .filter(|f| is_pdf_file(f))
                .cloned()
        })?;

        let (raw_bytes, base64_str, parsed) = if rec.is_base64 {
            match pdf_from_base64(&rec.content) {
                Ok(bytes) => {
                    let parsed = parse_pdf(&bytes);
                    (bytes, rec.content.clone(), parsed)
                }
                Err(err) => (Vec::new(), rec.content.clone(), Err(err)),
            }
        } else {
            let bytes = rec.content.as_bytes().to_vec();
            let b64 = pdf_to_base64(&bytes);
            let parsed = parse_pdf(&bytes);
            (bytes, b64, parsed)
        };

        let display_name = rec.display_name();
        Some(ActivePdfData {
            file_id: rec.id,
            file_name: rec.name,
            display_name,
            size_bytes: raw_bytes.len().max(rec.size_bytes),
            raw_bytes,
            base64: base64_str,
            parsed,
        })
    });

    // Reactive full-text search matches across the parsed PDF.
    let search_matches = Memo::new(move |_| {
        let q = search_query.get();
        if q.trim().is_empty() {
            return Vec::new();
        }
        active_pdf.with(|opt| match opt {
            Some(ActivePdfData {
                parsed: Ok(ref pdf),
                ..
            }) => search_pdf(pdf, &q),
            _ => Vec::new(),
        })
    });

    // Jump to first match automatically when query changes and matches are found.
    Effect::new(move |_| {
        let matches = search_matches.get();
        if matches.is_empty() {
            active_match_idx.set(0);
        } else {
            let idx = active_match_idx.get_untracked().min(matches.len() - 1);
            active_match_idx.set(idx);
            let target_page = matches[idx].page_index;
            if current_page.get_untracked() != target_page {
                current_page.set(target_page);
            }
        }
    });

    // Persist SquintWorkspace updates back to VirtualDrive.
    // `create_if_missing` is true ONLY when the user adds an annotation.
    let persist_workspace =
        move |create_if_missing: bool, mutate: Box<dyn FnOnce(&mut SquintWorkspace)>| {
            let should_write = create_if_missing
                || ctx
                    .drive
                    .with_untracked(|d| d.get_file(SAMPLE_SQUINT_FILE_ID).is_some());
            if !should_write {
                return;
            }
            ctx.update_drive(|d| {
                mutate_squint_workspace(d, create_if_missing, mutate);
            });
        };

    // Helper: select a PDF document by ID
    let select_pdf = move |id: String| {
        selected_file_id.set(Some(id.clone()));
        ctx.active_file_id.set(Some(id.clone()));
        ctx.update_document_title();
        current_page.set(0);
        user_rotation.set(0);
        use_native_viewer.set(false);
        active_match_idx.set(0);
        persist_workspace(
            false,
            Box::new(move |ws| {
                ws.recent_file_id = Some(id);
            }),
        );
    };

    // Helper: handle newly uploaded PDF bytes from file picker or drag-and-drop
    let ingest_uploaded_pdf = move |raw_name: String, bytes: Vec<u8>| {
        let file_name = sanitize_pdf_filename(&raw_name);
        let b64 = pdf_to_base64(&bytes);
        let parse_preview = parse_pdf(&bytes);

        let mut new_id_opt = None;
        ctx.update_drive(|d| {
            let rec = d.create_file(
                file_name.clone(),
                AppId::Squint.default_folder(),
                AppId::Squint,
                b64,
                true,
            );
            new_id_opt = Some(rec.id);
        });

        if let Some(fid) = new_id_opt {
            selected_file_id.set(Some(fid.clone()));
            ctx.active_file_id.set(Some(fid.clone()));
            ctx.update_document_title();
            current_page.set(0);
            user_rotation.set(0);
            use_native_viewer.set(false);
            search_query.set(String::new());
            persist_workspace(
                false,
                Box::new(move |ws| {
                    ws.recent_file_id = Some(fid);
                }),
            );
        }

        match parse_preview {
            Ok(parsed) => ctx.toast_info(
                format!("Opened {file_name}"),
                format!(
                    "{} page{} · {}",
                    parsed.page_count(),
                    if parsed.page_count() == 1 { "" } else { "s" },
                    format_bytes(bytes.len())
                ),
            ),
            Err(err) => ctx.toast(
                boredroom_core::ToastLevel::Warning,
                format!("Opened {file_name}"),
                err.clear_message().to_string(),
                None,
            ),
        }
    };

    // Helper: add an annotation to the active PDF (lazily creates SAMPLE_SQUINT_FILE_ID if absent)
    let add_annotation_at = move |tool: AnnotationTool, x: f32, y: f32| {
        if tool == AnnotationTool::None {
            return;
        }
        let Some(file_id) = active_pdf.with_untracked(|o| o.as_ref().map(|d| d.file_id.clone()))
        else {
            return;
        };
        let page = current_page.get_untracked();
        let (w, h) = tool.default_size();
        let color = ann_color.get_untracked();
        let draft = ann_note_draft.get_untracked().trim().to_string();
        let text = if draft.is_empty() {
            match tool {
                AnnotationTool::Highlight => format!("Highlighted passage on page {}", page + 1),
                AnnotationTool::Underline => format!("Underlined text on page {}", page + 1),
                AnnotationTool::StickyNote => format!("Note on page {}", page + 1),
                AnnotationTool::Bookmark => format!("Bookmark on page {}", page + 1),
                AnnotationTool::None => String::new(),
            }
        } else {
            draft
        };

        let kind = match tool {
            AnnotationTool::Highlight | AnnotationTool::Underline => CoreKind::Highlight,
            AnnotationTool::StickyNote => CoreKind::StickyNote,
            AnnotationTool::Bookmark => CoreKind::Bookmark,
            AnnotationTool::None => return,
        };

        let fid_for_recent = file_id.clone();
        let ann = CoreAnnotation {
            id: new_id("ann"),
            file_id,
            page,
            kind,
            x: (x - w * 0.15).max(8.0),
            y: (y - h * 0.5).max(8.0),
            w,
            h,
            color,
            text,
            created_at: now_iso(),
        };

        persist_workspace(
            true,
            Box::new(move |ws| {
                ws.recent_file_id = Some(fid_for_recent);
                ws.annotations.insert(0, ann);
            }),
        );
        ann_note_draft.set(String::new());
        active_tool.set(AnnotationTool::None);
        show_annotations.set(true);

        ctx.toast_info(
            format!("{} added", tool.label()),
            format!("Page {}", page + 1),
        );
    };

    // File picker change handler
    let on_file_picked = move |ev: web_sys::Event| {
        let Some(target) = ev.target() else { return };
        let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
            return;
        };
        if let Some(files) = input.files() {
            if let Some(file) = files.get(0) {
                read_pdf_file_upload(file, move |name, bytes| {
                    ingest_uploaded_pdf(name, bytes);
                });
            }
        }
        input.set_value("");
    };

    // Flicker-free drag-and-drop handlers
    let on_dragenter = move |ev: web_sys::DragEvent| {
        ev.prevent_default();
        drag_depth.update(|d| *d += 1);
    };

    let on_dragover = move |ev: web_sys::DragEvent| {
        ev.prevent_default();
    };

    let on_dragleave = move |ev: web_sys::DragEvent| {
        ev.prevent_default();
        drag_depth.update(|d| *d = (*d - 1).max(0));
    };

    let on_drop = move |ev: web_sys::DragEvent| {
        ev.prevent_default();
        drag_depth.set(0);
        if let Some(dt) = ev.data_transfer() {
            if let Some(files) = dt.files() {
                if let Some(file) = files.get(0) {
                    read_pdf_file_upload(file, move |name, bytes| {
                        ingest_uploaded_pdf(name, bytes);
                    });
                }
            }
        }
    };

    // Fit Width / Fit Page calculations
    let fit_width = move |_| {
        let Some(stage) = stage_ref.get() else { return };
        let avail_w = (stage.client_width() as f32 - 72.0).max(240.0);
        let rot = user_rotation.get_untracked();
        let page_w = active_pdf.with_untracked(|opt| {
            opt.as_ref()
                .and_then(|d| d.parsed.as_ref().ok())
                .and_then(|pdf| pdf.page(current_page.get_untracked()))
                .map(|p| if rot == 90 || rot == 270 { p.height } else { p.width })
                .unwrap_or(612.0)
        });
        let next = (avail_w / page_w.max(1.0)).clamp(MIN_ZOOM, MAX_ZOOM);
        zoom.set((next * 100.0).round() / 100.0);
    };

    let fit_page = move |_| {
        let Some(stage) = stage_ref.get() else { return };
        let avail_w = (stage.client_width() as f32 - 72.0).max(240.0);
        let avail_h = (stage.client_height() as f32 - 80.0).max(240.0);
        let rot = user_rotation.get_untracked();
        let (pw, ph) = active_pdf.with_untracked(|opt| {
            opt.as_ref()
                .and_then(|d| d.parsed.as_ref().ok())
                .and_then(|pdf| pdf.page(current_page.get_untracked()))
                .map(|p| {
                    if rot == 90 || rot == 270 {
                        (p.height, p.width)
                    } else {
                        (p.width, p.height)
                    }
                })
                .unwrap_or((612.0, 792.0))
        });
        let next = (avail_w / pw.max(1.0))
            .min(avail_h / ph.max(1.0))
            .clamp(MIN_ZOOM, MAX_ZOOM);
        zoom.set((next * 100.0).round() / 100.0);
    };

    // Match navigation helpers
    let jump_match = move |delta: isize| {
        let matches = search_matches.get_untracked();
        if matches.is_empty() {
            return;
        }
        let len = matches.len() as isize;
        let cur = active_match_idx.get_untracked() as isize;
        let next = ((cur + delta) % len + len) % len;
        let next_idx = next as usize;
        active_match_idx.set(next_idx);
        current_page.set(matches[next_idx].page_index);
    };

    // Derived counts & flags
    let page_count = move || {
        active_pdf.with(|opt| match opt {
            Some(ActivePdfData {
                parsed: Ok(ref pdf),
                ..
            }) => pdf.page_count(),
            _ => 0,
        })
    };

    let has_parsed_pdf = move || {
        active_pdf.with(|o| matches!(o, Some(ActivePdfData { parsed: Ok(_), .. })))
    };

    let current_file_annotations = Memo::new(move |_| {
        let fid = active_pdf
            .with(|o| o.as_ref().map(|d| d.file_id.clone()))
            .unwrap_or_default();
        squint_workspace.with(|ws| {
            ws.annotations
                .iter()
                .filter(|a| a.file_id == fid)
                .cloned()
                .collect::<Vec<_>>()
        })
    });

    // Header reactive title & quiet status
    let header_title = Signal::derive(move || {
        active_pdf
            .with(|opt| opt.as_ref().map(|d| d.display_name.clone()))
            .unwrap_or_else(|| "Preview".to_string())
    });

    let header_status = Signal::derive(move || {
        active_pdf.with(|opt| {
            let Some(data) = opt else {
                return String::new();
            };
            if use_native_viewer.get() {
                return format!("Native viewer · {}", format_bytes(data.size_bytes));
            }
            match &data.parsed {
                Ok(pdf) => {
                    let n = pdf.page_count();
                    let pages_lbl = if n == 1 {
                        "1 page".to_string()
                    } else {
                        format!("{n} pages")
                    };
                    if zoom.get() >= 3.9 {
                        format!("400% Squint · {pages_lbl}")
                    } else {
                        format!("{pages_lbl} · {}", format_bytes(data.size_bytes))
                    }
                }
                Err(_) => format_bytes(data.size_bytes),
            }
        })
    });

    // Window keyboard shortcuts for Preview navigation, zoom, find, and escape — cleaned up via on_cleanup.
    #[cfg(target_arch = "wasm32")]
    {
        let key_cleanup = StoredValue::new_local(install_squint_shortcuts(
            active_pdf,
            current_page,
            zoom,
            search_open,
            search_query,
            search_input_ref,
            active_tool,
            right_panel,
            switcher_open,
            view_menu_open,
        ));
        on_cleanup(move || {
            if let Some(unsub) = key_cleanup.write_value().take() {
                unsub();
            }
        });
    }

    // Click handler on the rendered SVG page frame for interactive annotation placement.
    let on_page_click = move |ev: web_sys::MouseEvent| {
        let tool = active_tool.get_untracked();
        if tool == AnnotationTool::None {
            return;
        }
        let Some(frame) = frame_ref.get() else { return };
        let rect = frame.get_bounding_client_rect();
        let rel_x = (ev.client_x() as f64 - rect.left()) as f32;
        let rel_y = (ev.client_y() as f64 - rect.top()) as f32;
        let scale = zoom.get_untracked();
        let rot = user_rotation.get_untracked();
        let (pw, ph) = active_pdf.with_untracked(|opt| {
            opt.as_ref()
                .and_then(|d| d.parsed.as_ref().ok())
                .and_then(|pdf| pdf.page(current_page.get_untracked()))
                .map(|p| (p.width, p.height))
                .unwrap_or((612.0, 792.0))
        });
        let (px, py) = screen_click_to_pdf_coords(rel_x, rel_y, pw, ph, scale, rot);
        add_annotation_at(tool, px, py);
    };

    view! {
        <div
            class="sq-app"
            on:dragenter=on_dragenter
            on:dragover=on_dragover
            on:dragleave=on_dragleave
            on:drop=on_drop
        >
            <style>{SQUINT_CSS}</style>

            // Hidden desktop PDF file picker
            <input
                type="file"
                accept=".pdf,application/pdf"
                style="display:none;"
                node_ref=file_input_ref
                on:change=on_file_picked
            />

            // Unified 48px Apple Preview Independent App Header
            <IndependentAppHeader
                app=AppId::Squint
                title=header_title
                status=header_status
            >
                <HeaderCenter slot>
                    <div class="sq-header-controls">
                        <button
                            class=move || {
                                if show_thumbs.get() && has_parsed_pdf() && !use_native_viewer.get() {
                                    "br-tool-btn active"
                                } else {
                                    "br-tool-btn"
                                }
                            }
                            title="Toggle page thumbnails"
                            aria-label="Toggle page thumbnails"
                            disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                            on:click=move |_| show_thumbs.update(|v| *v = !*v)
                        >
                            {icon_sidebar()}
                        </button>

                        <span class="br-tool-sep"></span>

                        // Page navigation: Prev, 1 / N, Next
                        <button
                            class="br-tool-btn"
                            title="Previous page"
                            aria-label="Previous page"
                            disabled=move || current_page.get() == 0 || page_count() == 0 || use_native_viewer.get()
                            on:click=move |_| current_page.update(|p| *p = p.saturating_sub(1))
                        >
                            {icon_chevron_left()}
                        </button>

                        <div class="sq-page-inline">
                            <input
                                class="sq-page-input"
                                type="text"
                                inputmode="numeric"
                                aria-label="Current page number"
                                disabled=move || page_count() == 0 || use_native_viewer.get()
                                prop:value=move || {
                                    if page_count() == 0 {
                                        "0".to_string()
                                    } else {
                                        page_input_str.get()
                                    }
                                }
                                on:input=move |ev| page_input_str.set(event_target_value(&ev))
                                on:change=move |ev| {
                                    let raw = event_target_value(&ev);
                                    let total = page_count();
                                    if let Ok(num) = raw.trim().parse::<usize>() {
                                        if total > 0 && num >= 1 {
                                            current_page.set((num - 1).min(total - 1));
                                            return;
                                        }
                                    }
                                    page_input_str.set((current_page.get_untracked() + 1).to_string());
                                }
                            />
                            <span>{move || format!("/ {}", page_count())}</span>
                        </div>

                        <button
                            class="br-tool-btn"
                            title="Next page"
                            aria-label="Next page"
                            disabled=move || {
                                let total = page_count();
                                total == 0 || current_page.get() + 1 >= total || use_native_viewer.get()
                            }
                            on:click=move |_| {
                                let total = page_count();
                                current_page.update(|p| {
                                    if *p + 1 < total {
                                        *p += 1;
                                    }
                                });
                            }
                        >
                            {icon_chevron_right()}
                        </button>

                        <span class="br-tool-sep"></span>

                        // Zoom controls: -, 100%, +, 400%
                        <button
                            class="br-tool-btn"
                            title="Zoom out"
                            aria-label="Zoom out"
                            disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                            on:click=move |_| zoom.update(|z| *z = step_zoom(*z, false))
                        >
                            {icon_minus()}
                        </button>

                        <button
                            class="br-tool-btn sq-zoom-label"
                            title="Reset zoom to 100%"
                            disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                            on:click=move |_| zoom.set(1.0)
                        >
                            {move || format!("{}%", (zoom.get() * 100.0).round() as i32)}
                        </button>

                        <button
                            class="br-tool-btn"
                            title="Zoom in"
                            aria-label="Zoom in"
                            disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                            on:click=move |_| zoom.update(|z| *z = step_zoom(*z, true))
                        >
                            {icon_plus_small()}
                        </button>

                        <button
                            class=move || {
                                if zoom.get() >= 3.9 {
                                    "br-tool-btn sq-squint-btn active"
                                } else {
                                    "br-tool-btn sq-squint-btn"
                                }
                            }
                            title="Toggle 400% Squint zoom"
                            disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                            on:click=move |_| {
                                if zoom.get_untracked() >= 3.9 {
                                    zoom.set(1.0);
                                } else {
                                    zoom.set(SQUINT_MODE_ZOOM);
                                }
                            }
                        >
                            "400%"
                        </button>
                    </div>
                </HeaderCenter>

                <HeaderActions slot>
                    // Document Switcher Popover (when PDFs exist in Drive)
                    <Show when=move || !pdf_files.with(Vec::is_empty)>
                        <div class="br-popover-anchor">
                            <button
                                class=move || if switcher_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                                title="Switch PDF document"
                                aria-label="Switch PDF document"
                                on:click=move |ev: web_sys::MouseEvent| {
                                    ev.stop_propagation();
                                    view_menu_open.set(false);
                                    switcher_open.update(|v| *v = !*v);
                                }
                            >
                                {icon_documents()}
                            </button>

                            <Show when=move || switcher_open.get()>
                                <div
                                    class="br-popover-backdrop"
                                    on:click=move |_| switcher_open.set(false)
                                />
                                <div
                                    class="br-popover br-menu br-menu-right"
                                    on:click=move |ev: web_sys::MouseEvent| ev.stop_propagation()
                                >
                                    <div class="br-menu-label">"PDFs in Drive"</div>
                                    {move || {
                                        let active_id = active_pdf.with(|o| o.as_ref().map(|d| d.file_id.clone()));
                                        pdf_files
                                            .get()
                                            .into_iter()
                                            .map(|f| {
                                                let fid = f.id.clone();
                                                let is_cur = active_id.as_deref() == Some(f.id.as_str());
                                                let label = f.display_name();
                                                let size = format_bytes(f.size_bytes);
                                                view! {
                                                    <button
                                                        class="br-menu-item"
                                                        on:click=move |_| {
                                                            switcher_open.set(false);
                                                            select_pdf(fid.clone());
                                                        }
                                                    >
                                                        <span class="br-menu-item-left" style="overflow:hidden;">
                                                            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:165px;">
                                                                {label}
                                                            </span>
                                                        </span>
                                                        <span style="display:inline-flex;align-items:center;gap:6px;flex-shrink:0;">
                                                            <span class="br-menu-shortcut">{size}</span>
                                                            {is_cur.then(|| view! { <span class="sq-menu-check">"✓"</span> })}
                                                        </span>
                                                    </button>
                                                }
                                            })
                                            .collect_view()
                                    }}
                                    <div class="br-menu-sep"></div>
                                    <button
                                        class="br-menu-item"
                                        on:click=move |_| {
                                            switcher_open.set(false);
                                            if let Some(input) = file_input_ref.get() {
                                                input.click();
                                            }
                                        }
                                    >
                                        <span class="br-menu-item-left">
                                            {icon_upload()}
                                            <span>"Open PDF from Computer..."</span>
                                        </span>
                                    </button>
                                </div>
                            </Show>
                        </div>
                    </Show>

                    // Upload PDF
                    <button
                        class="br-tool-btn"
                        title="Open PDF from computer"
                        aria-label="Open PDF"
                        on:click=move |_| {
                            switcher_open.set(false);
                            view_menu_open.set(false);
                            if let Some(input) = file_input_ref.get() {
                                input.click();
                            }
                        }
                    >
                        {icon_upload()}
                    </button>

                    // Download PDF
                    <button
                        class="br-tool-btn"
                        title="Download PDF"
                        aria-label="Download PDF"
                        disabled=move || active_pdf.with(|o| o.is_none())
                        on:click=move |_| {
                            active_pdf.with_untracked(|opt| {
                                if let Some(data) = opt {
                                    match trigger_download_bytes(
                                        &data.file_name,
                                        "application/pdf",
                                        &data.raw_bytes,
                                    ) {
                                        Ok(()) => ctx.toast_info(
                                            format!("Downloaded {}", data.display_name),
                                            format_bytes(data.raw_bytes.len()),
                                        ),
                                        Err(e) => ctx.toast_error(&e),
                                    }
                                }
                            });
                        }
                    >
                        {icon_download()}
                    </button>

                    // Search in PDF
                    <button
                        class=move || {
                            if search_open.get() || !search_query.get().trim().is_empty() {
                                "br-tool-btn active"
                            } else {
                                "br-tool-btn"
                            }
                        }
                        title="Find in document (Ctrl/Cmd+F)"
                        aria-label="Find in document"
                        disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                        on:click=move |_| {
                            let next = !search_open.get_untracked();
                            search_open.set(next);
                            if !next {
                                search_query.set(String::new());
                            }
                        }
                    >
                        {icon_search()}
                    </button>

                    // Annotate Drawer Toggle
                    <button
                        class=move || {
                            if right_panel.get() == RightPanel::Annotations {
                                "br-tool-btn active"
                            } else {
                                "br-tool-btn"
                            }
                        }
                        title="Annotations & Markup"
                        aria-label="Annotations"
                        disabled=move || !has_parsed_pdf()
                        on:click=move |_| {
                            right_panel.update(|p| {
                                *p = if *p == RightPanel::Annotations {
                                    RightPanel::Closed
                                } else {
                                    RightPanel::Annotations
                                };
                            });
                        }
                    >
                        {icon_annotate()}
                        {move || {
                            let n = current_file_annotations.with(Vec::len);
                            (n > 0).then(|| view! {
                                <span class="sq-ann-count">{n}</span>
                            })
                        }}
                    </button>

                    // Rotate 90° CW
                    <button
                        class=move || if user_rotation.get() != 0 { "br-tool-btn active" } else { "br-tool-btn" }
                        title=move || {
                            let r = user_rotation.get();
                            if r == 0 {
                                "Rotate 90° clockwise".to_string()
                            } else {
                                format!("Rotate 90° clockwise ({r}°)")
                            }
                        }
                        aria-label="Rotate page"
                        disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                        on:click=move |_| user_rotation.update(|r| *r = (*r + 90) % 360)
                    >
                        {icon_rotate()}
                    </button>

                    // Dark Reading Mode Toggle
                    <button
                        class=move || if dark_reading.get() { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Toggle Dark Reading Mode"
                        aria-label="Toggle Dark Reading Mode"
                        disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                        on:click=move |_| dark_reading.update(|d| *d = !*d)
                    >
                        {icon_dark_reading()}
                    </button>

                    // View & Tools Menu (Fit Width, Fit Page, Extract Text, Native Fallback, Sample)
                    <div class="br-popover-anchor">
                        <button
                            class=move || {
                                if view_menu_open.get() || right_panel.get() == RightPanel::ExtractText || use_native_viewer.get() {
                                    "br-tool-btn active"
                                } else {
                                    "br-tool-btn"
                                }
                            }
                            title="View, fit, and text extraction"
                            aria-label="View options"
                            on:click=move |ev: web_sys::MouseEvent| {
                                ev.stop_propagation();
                                switcher_open.set(false);
                                view_menu_open.update(|v| *v = !*v);
                            }
                        >
                            {icon_view_options()}
                        </button>

                        <Show when=move || view_menu_open.get()>
                            <div
                                class="br-popover-backdrop"
                                on:click=move |_| view_menu_open.set(false)
                            />
                            <div
                                class="br-popover br-menu br-menu-right"
                                on:click=move |ev: web_sys::MouseEvent| ev.stop_propagation()
                            >
                                <div class="br-menu-label">"Zoom & View"</div>
                                <button
                                    class="br-menu-item"
                                    disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                                    on:click=move |ev| {
                                        view_menu_open.set(false);
                                        fit_width(ev);
                                    }
                                >
                                    <span>"Fit to Width"</span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    disabled=move || !has_parsed_pdf() || use_native_viewer.get()
                                    on:click=move |ev| {
                                        view_menu_open.set(false);
                                        fit_page(ev);
                                    }
                                >
                                    <span>"Fit Entire Page"</span>
                                </button>

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    disabled=move || !has_parsed_pdf()
                                    on:click=move |_| {
                                        view_menu_open.set(false);
                                        right_panel.set(RightPanel::ExtractText);
                                    }
                                >
                                    <span>"Extract Text & Send to Typo"</span>
                                </button>

                                <button
                                    class="br-menu-item"
                                    disabled=move || active_pdf.with(|o| o.is_none())
                                    on:click=move |_| {
                                        view_menu_open.set(false);
                                        use_native_viewer.update(|v| *v = !*v);
                                    }
                                >
                                    <span>
                                        {move || if use_native_viewer.get() { "Use Pure-Rust Renderer" } else { "Browser Native Viewer" }}
                                    </span>
                                </button>

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        view_menu_open.set(false);
                                        ctx.load_sample_for_app(AppId::Squint);
                                    }
                                >
                                    <span>"Open Sample Handbook"</span>
                                </button>
                            </div>
                        </Show>
                    </div>
                </HeaderActions>
            </IndependentAppHeader>

            // Sleek Inline Apple Preview Find Bar (only rendered when Search is active)
            <Show when=move || search_open.get() && has_parsed_pdf() && !use_native_viewer.get()>
                <div class="sq-find-bar">
                    <div class="sq-find-left">
                        <div class="sq-find-input-wrap">
                            {icon_search()}
                            <input
                                node_ref=search_input_ref
                                class="sq-find-input"
                                type="text"
                                aria-label="Find in PDF"
                                placeholder="Find in document..."
                                prop:value=move || search_query.get()
                                on:input=move |ev| search_query.set(event_target_value(&ev))
                                on:keydown=move |ev: web_sys::KeyboardEvent| {
                                    if ev.key() == "Enter" {
                                        jump_match(if ev.shift_key() { -1 } else { 1 });
                                    } else if ev.key() == "Escape" {
                                        search_query.set(String::new());
                                        search_open.set(false);
                                    }
                                }
                            />
                        </div>

                        <Show when=move || !search_query.get().trim().is_empty()>
                            <span class="sq-find-count">
                                {move || {
                                    let count = search_matches.with(Vec::len);
                                    if count == 0 {
                                        "No matches".to_string()
                                    } else {
                                        format!("{} of {}", active_match_idx.get().min(count - 1) + 1, count)
                                    }
                                }}
                            </span>
                            <button
                                class="br-tool-btn"
                                title="Previous match"
                                on:click=move |_| jump_match(-1)
                            >
                                "↑"
                            </button>
                            <button
                                class="br-tool-btn"
                                title="Next match"
                                on:click=move |_| jump_match(1)
                            >
                                "↓"
                            </button>
                        </Show>
                    </div>

                    <div class="sq-find-snippet">
                        {move || {
                            let matches = search_matches.get();
                            if matches.is_empty() {
                                String::new()
                            } else {
                                let idx = active_match_idx.get().min(matches.len() - 1);
                                format!("Page {}: {}", matches[idx].page_index + 1, matches[idx].snippet)
                            }
                        }}
                    </div>

                    <button
                        class="br-tool-btn"
                        title="Close search"
                        aria-label="Close search"
                        on:click=move |_| {
                            search_query.set(String::new());
                            search_open.set(false);
                        }
                    >
                        {icon_close()}
                    </button>
                </div>
            </Show>

            // Main 3-Pane Reader Body
            <div class="sq-body">
                // Left Collapsible Page Thumbnails Sidebar
                <Show when=move || {
                    show_thumbs.get() && !use_native_viewer.get() && has_parsed_pdf()
                }>
                    <aside class="sq-thumbs" aria-label="Page thumbnails">
                        <div class="sq-thumbs-head">
                            <span>"Pages"</span>
                            <span>{move || page_count()}</span>
                        </div>
                        {move || {
                            active_pdf.with(|opt| {
                                let Some(ActivePdfData {
                                    parsed: Ok(ref pdf),
                                    ..
                                }) = opt
                                else {
                                    return Vec::new();
                                };
                                let matches = search_matches.get();
                                let anns = current_file_annotations.get();
                                (0..pdf.page_count())
                                    .map(|idx| {
                                        let thumb_svg = render_thumbnail_svg(pdf, idx, 112.0);
                                        let has_match = matches.iter().any(|m| m.page_index == idx);
                                        let has_ann = anns.iter().any(|a| a.page == idx);
                                        view! {
                                            <button
                                                class=move || {
                                                    if current_page.get() == idx {
                                                        "sq-thumb-card active"
                                                    } else {
                                                        "sq-thumb-card"
                                                    }
                                                }
                                                on:click=move |_| current_page.set(idx)
                                            >
                                                <div class="sq-thumb-preview" inner_html=thumb_svg></div>
                                                <div class="sq-thumb-meta">
                                                    <span>{idx + 1}</span>
                                                    {has_match.then(|| view! {
                                                        <span class="sq-thumb-dot match" title="Contains search match"></span>
                                                    })}
                                                    {has_ann.then(|| view! {
                                                        <span class="sq-thumb-dot note" title="Has annotation"></span>
                                                    })}
                                                </div>
                                            </button>
                                        }
                                    })
                                    .collect::<Vec<_>>()
                            })
                        }}
                    </aside>
                </Show>

                // Center Page Stage
                <section class="sq-stage" node_ref=stage_ref>
                    {move || {
                        let Some(data) = active_pdf.get() else {
                            let icon_style = format!(
                                "color:{};background:color-mix(in srgb, {} 11%, transparent);",
                                AppId::Squint.accent_color(),
                                AppId::Squint.accent_color()
                            );
                            return view! {
                                <div class="sq-empty-wrap">
                                    <div class=move || if is_dragging.get() { "sq-dropzone dragging" } else { "sq-dropzone" }>
                                        <div class="sq-dropzone-icon" style=icon_style>
                                            {app_icon_svg(AppId::Squint, 24)}
                                        </div>
                                        <h2 class="sq-dropzone-title">"Open or drop a PDF"</h2>
                                        <p class="sq-dropzone-sub">
                                            "Read, search, zoom to 400%, annotate, and extract text locally in your browser."
                                        </p>
                                        <div class="sq-dropzone-actions">
                                            <button
                                                class="br-btn br-btn-primary"
                                                on:click=move |_| {
                                                    if let Some(input) = file_input_ref.get() {
                                                        input.click();
                                                    }
                                                }
                                            >
                                                "Choose PDF"
                                            </button>
                                            <button
                                                class="br-btn br-btn-ghost"
                                                on:click=move |_| {
                                                    ctx.load_sample_for_app(AppId::Squint);
                                                }
                                            >
                                                "Open Sample Handbook"
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            }
                            .into_any();
                        };

                        // Browser-Native Fallback Viewer Mode
                        if use_native_viewer.get() {
                            let data_uri = format!("data:application/pdf;base64,{}", data.base64);
                            let data_uri_iframe = data_uri.clone();
                            let fname = data.display_name.clone();
                            return view! {
                                <div class="sq-native-wrap">
                                    <div class="sq-native-banner">
                                        <span>
                                            {format!(
                                                "Viewing {} with browser-native PDF renderer.",
                                                fname
                                            )}
                                        </span>
                                        <button
                                            class="br-btn br-btn-sm"
                                            on:click=move |_| use_native_viewer.set(false)
                                        >
                                            "Return to Pure-Rust View"
                                        </button>
                                    </div>
                                    <object
                                        class="sq-native-frame"
                                        data=data_uri
                                        type="application/pdf"
                                    >
                                        <iframe
                                            class="sq-native-frame"
                                            src=data_uri_iframe
                                            title=fname
                                        ></iframe>
                                    </object>
                                </div>
                            }
                            .into_any();
                        }

                        // Pure-Rust PDF Engine Parse Result
                        match data.parsed {
                            Err(ref err) => {
                                let clear = err.clear_message().to_string();
                                let show_fallback = err.suggest_native_fallback();
                                let heading = if err.is_encrypted() {
                                    "Encrypted PDF"
                                } else {
                                    "Unable to render PDF directly"
                                };
                                view! {
                                    <div class="sq-notice-card">
                                        <div class="sq-notice-eyebrow">"PDF Notice"</div>
                                        <h3 class="sq-notice-title">{heading}</h3>
                                        <p class="sq-notice-body">{clear}</p>
                                        <div class="sq-notice-actions">
                                            {show_fallback.then(|| view! {
                                                <button
                                                    class="br-btn br-btn-primary br-btn-sm"
                                                    on:click=move |_| use_native_viewer.set(true)
                                                >
                                                    "Open with Browser Native Viewer"
                                                </button>
                                            })}
                                            <button
                                                class="br-btn br-btn-sm"
                                                on:click=move |_| {
                                                    if let Some(input) = file_input_ref.get() {
                                                        input.click();
                                                    }
                                                }
                                            >
                                                "Choose Another PDF"
                                            </button>
                                            <button
                                                class="br-btn br-btn-ghost br-btn-sm"
                                                on:click=move |_| {
                                                    ctx.load_sample_for_app(AppId::Squint);
                                                }
                                            >
                                                "Open Sample Handbook"
                                            </button>
                                        </div>
                                    </div>
                                }
                                .into_any()
                            }
                            Ok(ref pdf) => {
                                let total_pages = pdf.page_count().max(1);
                                let page_idx = current_page.get().min(total_pages - 1);
                                let page = &pdf.pages[page_idx];
                                let scale = zoom.get();
                                let rot = user_rotation.get();
                                let matches = search_matches.get();
                                let active_match = if matches.is_empty() {
                                    None
                                } else {
                                    Some(active_match_idx.get().min(matches.len() - 1))
                                };
                                let core_anns = current_file_annotations.get();
                                let render_anns = to_render_annotations(&core_anns, &data.file_id);

                                let render_opts = RenderOptions {
                                    scale,
                                    dark_mode: dark_reading.get(),
                                    search_matches: matches,
                                    active_match_index: active_match,
                                    extra_highlights: Vec::new(),
                                    annotations: render_anns,
                                    show_annotations: show_annotations.get(),
                                    show_page_border: false,
                                };

                                let page_svg = render_page_svg(pdf, page_idx, &render_opts);
                                let (frame_w, frame_h) =
                                    rotated_frame_dimensions(page.width, page.height, scale, rot);
                                let frame_style =
                                    format!("width:{frame_w:.2}px;height:{frame_h:.2}px;");
                                let rot_style = if rot == 0 {
                                    String::new()
                                } else {
                                    format!("transform:rotate({rot}deg);")
                                };
                                let tool = active_tool.get();

                                view! {
                                    <>
                                        // Subtle placement pill only when an annotation tool is armed
                                        {(tool != AnnotationTool::None).then(|| view! {
                                            <div class="sq-tool-banner">
                                                <span>
                                                    {format!(
                                                        "Click on page {} to place a {}.",
                                                        page_idx + 1,
                                                        tool.label()
                                                    )}
                                                </span>
                                                <button
                                                    class="br-btn br-btn-ghost br-btn-sm"
                                                    on:click=move |_| active_tool.set(AnnotationTool::None)
                                                >
                                                    "Cancel"
                                                </button>
                                            </div>
                                        })}

                                        // Rendered SVG Page Surface
                                        <div
                                            class=if tool != AnnotationTool::None {
                                                "sq-page-frame placing"
                                            } else {
                                                "sq-page-frame"
                                            }
                                            style=frame_style
                                            node_ref=frame_ref
                                            on:click=on_page_click
                                        >
                                            <div
                                                class="sq-page-rotator"
                                                style=rot_style
                                                inner_html=page_svg
                                            ></div>
                                        </div>
                                    </>
                                }
                                .into_any()
                            }
                        }
                    }}
                </section>

                // Right Drawer: Annotations & Markup OR Extract Plain Text
                <Show when=move || right_panel.get() != RightPanel::Closed && has_parsed_pdf()>
                    <aside class="sq-drawer" aria-label="Document tools">
                        <div class="sq-drawer-head">
                            <div class="br-segmented" style="flex:1;">
                                <button
                                    class=move || {
                                        if right_panel.get() == RightPanel::Annotations {
                                            "br-segmented-btn active"
                                        } else {
                                            "br-segmented-btn"
                                        }
                                    }
                                    style="flex:1;"
                                    on:click=move |_| right_panel.set(RightPanel::Annotations)
                                >
                                    "Annotate"
                                </button>
                                <button
                                    class=move || {
                                        if right_panel.get() == RightPanel::ExtractText {
                                            "br-segmented-btn active"
                                        } else {
                                            "br-segmented-btn"
                                        }
                                    }
                                    style="flex:1;"
                                    on:click=move |_| right_panel.set(RightPanel::ExtractText)
                                >
                                    "Extract Text"
                                </button>
                            </div>

                            <button
                                class="br-tool-btn"
                                title="Close panel"
                                aria-label="Close panel"
                                on:click=move |_| right_panel.set(RightPanel::Closed)
                            >
                                {icon_close()}
                            </button>
                        </div>

                        {move || match right_panel.get() {
                            RightPanel::Annotations => {
                                let anns = current_file_annotations.get();
                                view! {
                                    <div class="sq-drawer-body">
                                        <div>
                                            <div class="sq-section-label">"Markup Tool"</div>
                                            <div class="sq-tool-grid">
                                                {[
                                                    AnnotationTool::Highlight,
                                                    AnnotationTool::Underline,
                                                    AnnotationTool::StickyNote,
                                                    AnnotationTool::Bookmark,
                                                ]
                                                .into_iter()
                                                .map(|t| {
                                                    view! {
                                                        <button
                                                            class=move || {
                                                                if active_tool.get() == t {
                                                                    "sq-tool-chip active"
                                                                } else {
                                                                    "sq-tool-chip"
                                                                }
                                                            }
                                                            on:click=move |_| {
                                                                if t == AnnotationTool::Bookmark {
                                                                    ann_color.set(t.default_color().into());
                                                                    add_annotation_at(t, 40.0, 40.0);
                                                                } else if active_tool.get_untracked() == t {
                                                                    active_tool.set(AnnotationTool::None);
                                                                } else {
                                                                    ann_color.set(t.default_color().into());
                                                                    active_tool.set(t);
                                                                }
                                                            }
                                                        >
                                                            {t.label()}
                                                        </button>
                                                    }
                                                })
                                                .collect_view()}
                                            </div>
                                        </div>

                                        <div>
                                            <div class="sq-section-label">"Color"</div>
                                            <div class="sq-swatch-row">
                                                {ANNOTATION_SWATCHES
                                                    .iter()
                                                    .map(|&(name, hex)| {
                                                        let hex_s = hex.to_string();
                                                        let hex_cmp = hex_s.clone();
                                                        view! {
                                                            <button
                                                                class=move || {
                                                                    if ann_color.get() == hex_cmp {
                                                                        "sq-swatch active"
                                                                    } else {
                                                                        "sq-swatch"
                                                                    }
                                                                }
                                                                style=format!("background:{hex};")
                                                                title=name
                                                                aria-label=name
                                                                on:click=move |_| ann_color.set(hex_s.clone())
                                                            ></button>
                                                        }
                                                    })
                                                    .collect_view()}
                                            </div>
                                        </div>

                                        <div>
                                            <div class="sq-section-label">"Note (optional)"</div>
                                            <textarea
                                                class="sq-textarea"
                                                placeholder="Add a comment, then click the page or Add Note..."
                                                prop:value=move || ann_note_draft.get()
                                                on:input=move |ev| ann_note_draft.set(event_target_value(&ev))
                                            ></textarea>
                                            <div style="display:flex;gap:6px;margin-top:8px;">
                                                <button
                                                    class="br-btn br-btn-primary br-btn-sm"
                                                    style="flex:1;"
                                                    on:click=move |_| {
                                                        let chosen = match active_tool.get_untracked() {
                                                            AnnotationTool::None => AnnotationTool::StickyNote,
                                                            other => other,
                                                        };
                                                        let offset = (current_file_annotations.with_untracked(Vec::len) % 6) as f32 * 36.0;
                                                        add_annotation_at(chosen, 96.0 + offset, 170.0 + offset);
                                                    }
                                                >
                                                    {move || format!("Add on Page {}", current_page.get() + 1)}
                                                </button>
                                                <button
                                                    class=move || if show_annotations.get() { "br-btn br-btn-sm" } else { "br-btn br-btn-ghost br-btn-sm" }
                                                    title="Show or hide annotation overlays"
                                                    on:click=move |_| show_annotations.update(|v| *v = !*v)
                                                >
                                                    {move || if show_annotations.get() { "Shown" } else { "Hidden" }}
                                                </button>
                                            </div>
                                        </div>

                                        <div>
                                            <div class="sq-section-label">
                                                {format!("Annotations ({})", anns.len())}
                                            </div>
                                            {if anns.is_empty() {
                                                view! {
                                                    <div style="font-size:12px;color:var(--text-muted);padding:6px 0;">
                                                        "No annotations on this document yet."
                                                    </div>
                                                }
                                                .into_any()
                                            } else {
                                                view! {
                                                    <div class="sq-ann-list">
                                                        {anns
                                                            .into_iter()
                                                            .map(|ann| {
                                                                let ann_id = ann.id.clone();
                                                                let target_page = ann.page;
                                                                let kind_label = if is_underline_annotation(&ann) {
                                                                    "Underline"
                                                                } else {
                                                                    match ann.kind {
                                                                        CoreKind::Highlight => "Highlight",
                                                                        CoreKind::StickyNote => "Sticky Note",
                                                                        CoreKind::Bookmark => "Bookmark",
                                                                    }
                                                                };
                                                                let dot_style = format!(
                                                                    "width:8px;height:8px;border-radius:50%;background:{};display:inline-block;flex-shrink:0;",
                                                                    ann.color
                                                                );
                                                                view! {
                                                                    <div
                                                                        class="sq-ann-item"
                                                                        on:click=move |_| current_page.set(target_page)
                                                                    >
                                                                        <div class="sq-ann-head">
                                                                            <span style="display:inline-flex;align-items:center;gap:6px;">
                                                                                <span style=dot_style></span>
                                                                                <span>{kind_label}</span>
                                                                                <span class="sq-ann-page">{format!("p. {}", target_page + 1)}</span>
                                                                            </span>
                                                                            <button
                                                                                class="br-tool-btn"
                                                                                style="width:22px;height:22px;min-width:22px;padding:0;"
                                                                                title="Delete annotation"
                                                                                aria-label="Delete annotation"
                                                                                on:click=move |ev| {
                                                                                    ev.stop_propagation();
                                                                                    let del_id = ann_id.clone();
                                                                                    persist_workspace(
                                                                                        false,
                                                                                        Box::new(move |ws| {
                                                                                            ws.annotations.retain(|a| a.id != del_id);
                                                                                        }),
                                                                                    );
                                                                                }
                                                                            >
                                                                                "×"
                                                                            </button>
                                                                        </div>
                                                                        <div class="sq-ann-text">{ann.text}</div>
                                                                    </div>
                                                                }
                                                            })
                                                            .collect_view()}
                                                    </div>
                                                }
                                                .into_any()
                                            }}
                                        </div>
                                    </div>
                                }
                                .into_any()
                            }
                            RightPanel::ExtractText => {
                                let extracted = active_pdf.with(|opt| match opt {
                                    Some(ActivePdfData {
                                        parsed: Ok(ref pdf),
                                        ..
                                    }) => format_extracted_text(
                                        pdf,
                                        current_page.get(),
                                        extract_all_pages.get(),
                                    ),
                                    _ => String::new(),
                                });
                                let words = extracted.split_whitespace().count();
                                let chars = extracted.chars().count();
                                let copy_payload = extracted.clone();
                                let typo_payload = extracted.clone();
                                let napkin_payload = extracted.clone();
                                let doc_name = active_pdf
                                    .with(|o| o.as_ref().map(|d| d.display_name.clone()))
                                    .unwrap_or_else(|| "PDF Document".into());
                                let doc_name_n = doc_name.clone();

                                view! {
                                    <div class="sq-drawer-body">
                                        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                                            <div class="br-segmented">
                                                <button
                                                    class=move || if !extract_all_pages.get() { "br-segmented-btn active" } else { "br-segmented-btn" }
                                                    on:click=move |_| extract_all_pages.set(false)
                                                >
                                                    {move || format!("Page {}", current_page.get() + 1)}
                                                </button>
                                                <button
                                                    class=move || if extract_all_pages.get() { "br-segmented-btn active" } else { "br-segmented-btn" }
                                                    on:click=move |_| extract_all_pages.set(true)
                                                >
                                                    "All Pages"
                                                </button>
                                            </div>
                                            <span style="font-size:11.5px;color:var(--text-muted);font-variant-numeric:tabular-nums;">
                                                {format!("{words}w · {chars}c")}
                                            </span>
                                        </div>

                                        <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                            <button
                                                class="br-btn br-btn-primary br-btn-sm"
                                                disabled=extracted.is_empty()
                                                on:click=move |_| {
                                                    copy_text_to_clipboard(&copy_payload);
                                                    ctx.toast_info(
                                                        "Text copied",
                                                        format!("{words} words copied"),
                                                    );
                                                }
                                            >
                                                "Copy"
                                            </button>
                                            <button
                                                class="br-btn br-btn-sm"
                                                disabled=extracted.is_empty()
                                                title="Open extracted text in Typo"
                                                on:click=move |_| {
                                                    let blocks: Vec<DocBlock> = typo_payload
                                                        .lines()
                                                        .filter(|l| !l.trim().is_empty())
                                                        .map(|l| DocBlock {
                                                            id: new_id("blk"),
                                                            kind: if l.starts_with("--- Page ") {
                                                                BlockKind::Heading2
                                                            } else {
                                                                BlockKind::Paragraph
                                                            },
                                                            text: l.trim_matches('-').trim().to_string(),
                                                            ..Default::default()
                                                        })
                                                        .collect();
                                                    let title = format!("Extracted — {doc_name}");
                                                    let doc = TypoDoc {
                                                        title: title.clone(),
                                                        subtitle: String::new(),
                                                        icon: String::new(),
                                                        blocks,
                                                        comments: Vec::new(),
                                                        updated_at: now_iso(),
                                                        page_mode: true,
                                                        font_family: "sans".into(),
                                                    };
                                                    if let Ok(json) = serde_json::to_string_pretty(&doc) {
                                                        ctx.dispatch(CrossAppEvent::OpenInTypo {
                                                            title,
                                                            blocks_json: json,
                                                        });
                                                    } else {
                                                        ctx.toast_error(&BoredError::parse_failed("Could not serialize document"));
                                                    }
                                                }
                                            >
                                                "Open in Typo"
                                            </button>
                                            <button
                                                class="br-btn br-btn-sm"
                                                disabled=extracted.is_empty()
                                                title="Save excerpt to Napkin"
                                                on:click=move |_| {
                                                    ctx.dispatch(CrossAppEvent::CreateNoteFromSelection {
                                                        title: format!("PDF Excerpt — {doc_name_n}"),
                                                        body: napkin_payload.clone(),
                                                        tag: "pdf".into(),
                                                    });
                                                }
                                            >
                                                "To Napkin"
                                            </button>
                                        </div>

                                        <textarea
                                            class="sq-extract-box"
                                            readonly=true
                                            prop:value=extracted
                                            placeholder="No extractable text found on this page."
                                        ></textarea>
                                    </div>
                                }
                                .into_any()
                            }
                            RightPanel::Closed => view! { <div></div> }.into_any(),
                        }}
                    </aside>
                </Show>
            </div>

            // Drag-and-Drop Overlay (shown when dragging a file over an open PDF)
            <Show when=move || is_dragging.get() && active_pdf.with(|o| o.is_some())>
                <div class="sq-drop-overlay">
                    <div class="sq-drop-title">"Drop PDF to open"</div>
                    <div class="sq-drop-sub">"Stored locally in your drive and rendered in pure Rust."</div>
                </div>
            </Show>
        </div>
    }
}

#[cfg(target_arch = "wasm32")]
#[allow(clippy::too_many_arguments)]
fn install_squint_shortcuts(
    active_pdf: Memo<Option<ActivePdfData>>,
    current_page: RwSignal<usize>,
    zoom: RwSignal<f32>,
    search_open: RwSignal<bool>,
    search_query: RwSignal<String>,
    search_input_ref: NodeRef<html::Input>,
    active_tool: RwSignal<AnnotationTool>,
    right_panel: RwSignal<RightPanel>,
    switcher_open: RwSignal<bool>,
    view_menu_open: RwSignal<bool>,
) -> Option<Box<dyn FnOnce()>> {
    let win = web_sys::window()?;
    let cb = Closure::<dyn FnMut(web_sys::KeyboardEvent)>::new(move |ev: web_sys::KeyboardEvent| {
        let key = ev.key();
        let meta_or_ctrl = ev.meta_key() || ev.ctrl_key();

        let page_total = active_pdf.with_untracked(|opt| match opt {
            Some(ActivePdfData {
                parsed: Ok(ref pdf),
                ..
            }) => pdf.page_count(),
            _ => 0,
        });

        if meta_or_ctrl && key.eq_ignore_ascii_case("f") && page_total > 0 {
            ev.prevent_default();
            search_open.set(true);
            if let Some(el) = search_input_ref.get_untracked() {
                let _ = el.focus();
            }
            return;
        }

        if key == "Escape" {
            if switcher_open.get_untracked() || view_menu_open.get_untracked() {
                switcher_open.set(false);
                view_menu_open.set(false);
            } else if active_tool.get_untracked() != AnnotationTool::None {
                active_tool.set(AnnotationTool::None);
            } else if search_open.get_untracked() {
                search_query.set(String::new());
                search_open.set(false);
            } else if right_panel.get_untracked() != RightPanel::Closed {
                right_panel.set(RightPanel::Closed);
            }
            return;
        }

        if page_total == 0 || is_typing_element(&ev) || meta_or_ctrl || ev.alt_key() {
            return;
        }

        match key.as_str() {
            "ArrowLeft" | "PageUp" => {
                ev.prevent_default();
                current_page.update(|p| *p = p.saturating_sub(1));
            }
            "ArrowRight" | "PageDown" => {
                ev.prevent_default();
                current_page.update(|p| {
                    if *p + 1 < page_total {
                        *p += 1;
                    }
                });
            }
            "+" | "=" => {
                ev.prevent_default();
                zoom.update(|z| *z = step_zoom(*z, true));
            }
            "-" => {
                ev.prevent_default();
                zoom.update(|z| *z = step_zoom(*z, false));
            }
            "0" => {
                ev.prevent_default();
                zoom.set(1.0);
            }
            _ => {}
        }
    });

    let func = cb.as_ref().unchecked_ref::<js_sys::Function>().clone();
    let _ = win.add_event_listener_with_callback("keydown", &func);
    Some(Box::new(move || {
        let _ = win.remove_event_listener_with_callback("keydown", &func);
        drop(cb);
    }))
}

#[cfg(target_arch = "wasm32")]
fn is_typing_element(ev: &web_sys::KeyboardEvent) -> bool {
    let Some(target) = ev.target() else {
        return false;
    };
    let Ok(el) = target.dyn_into::<web_sys::Element>() else {
        return false;
    };
    let tag = el.tag_name();
    matches!(tag.as_str(), "INPUT" | "TEXTAREA" | "SELECT")
        || el
            .get_attribute("contenteditable")
            .is_some_and(|v| v != "false")
}

/// Reads a browser `web_sys::File` into bytes via `FileReader::read_as_array_buffer`.
fn read_pdf_file_upload(file: web_sys::File, on_loaded: impl FnOnce(String, Vec<u8>) + 'static) {
    let name = file.name();
    let Ok(reader) = web_sys::FileReader::new() else {
        return;
    };
    let reader_clone = reader.clone();
    let onload = Closure::once(move |_ev: web_sys::Event| {
        if let Ok(result) = reader_clone.result() {
            if let Ok(buf) = result.dyn_into::<js_sys::ArrayBuffer>() {
                let bytes = js_sys::Uint8Array::new(&buf).to_vec();
                on_loaded(name, bytes);
            }
        }
    });
    reader.set_onload(Some(onload.as_ref().unchecked_ref()));
    onload.forget();
    let _ = reader.read_as_array_buffer(&file);
}
