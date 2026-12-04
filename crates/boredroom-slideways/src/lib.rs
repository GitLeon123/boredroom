pub mod export;
mod inspector;
pub mod model;
pub mod presenter;
pub mod render;
mod store;
pub mod styles;

use boredroom_core::{new_id, AppId, CrossAppEvent};
use boredroom_storage::{
    trigger_download_bytes, HeaderActions, HeaderCenter, IndependentAppHeader, WorkspaceContext,
};
use leptos::ev;
use leptos::html;
use leptos::prelude::*;
use wasm_bindgen::JsCast;

use crate::export::{export_deck_html, export_deck_pdf};
use crate::inspector::FormatInspector;
use crate::model::{
    compute_snap, new_slide_from_preset, theme_palette, DeckHistory, LayoutPreset, RichElement,
    RichElementKind, RichSlideDeck, SlideTransition, TextAlignment, ALL_THEMES, STAGE_H, STAGE_W,
    SWATCH_COLORS,
};
use crate::presenter::PresenterOverlay;
use crate::render::{element_box_style, render_element_body, SlideCanvasView};
use crate::store::SlidewaysStore;
use crate::styles::SLIDEWAYS_CSS;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum ResizeCorner {
    Nw,
    Ne,
    Sw,
    Se,
}

#[derive(Clone, Debug)]
enum DragMode {
    Move {
        el_id: String,
        start_x: f64,
        start_y: f64,
        orig_x: i32,
        orig_y: i32,
        enter_edit_on_click: bool,
        moved: bool,
        pre_drag_snapshot: RichSlideDeck,
    },
    Resize {
        el_id: String,
        corner: ResizeCorner,
        start_x: f64,
        start_y: f64,
        orig_x: i32,
        orig_y: i32,
        orig_w: i32,
        orig_h: i32,
        moved: bool,
        pre_drag_snapshot: RichSlideDeck,
    },
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ActivePopover {
    None,
    NewSlide,
    Shape,
    Image,
    File,
    Theme,
    TextColor,
    FillColor,
}

#[component]
pub fn SlidewaysApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    // Blank-by-default: opens active Slideways file or silently creates a crisp 100% blank presentation.
    let initial_rec = ctx.ensure_active_file_for_app(AppId::Slideways);
    let initial_fid = initial_rec.id.clone();
    let initial_deck = RichSlideDeck::from_json_str(&initial_rec.content);

    let file_id = RwSignal::new(initial_fid);
    let deck = RwSignal::new(initial_deck);
    let history = RwSignal::new(DeckHistory::new(60));
    let typing_snapshot_taken = RwSignal::new(false);
    let current_slide_idx = RwSignal::new(0usize);
    let selected_el_id = RwSignal::new(Option::<String>::None);
    let editing_el_id = RwSignal::new(Option::<String>::None);
    let drag_mode = RwSignal::new(Option::<DragMode>::None);

    let snap_guide_x = RwSignal::new(Option::<f64>::None);
    let snap_guide_y = RwSignal::new(Option::<f64>::None);

    let inspector_open = RwSignal::new(false);
    let notes_open = RwSignal::new(false);
    let presenting = RwSignal::new(false);
    let present_start_idx = RwSignal::new(0usize);
    let active_popover = RwSignal::new(ActivePopover::None);
    let image_url_draft = RwSignal::new(String::new());
    let upload_target_el_id = RwSignal::new(Option::<String>::None);

    let stage_ref = NodeRef::<html::Div>::new();
    let file_input_ref = NodeRef::<html::Input>::new();

    let store = SlidewaysStore {
        ctx,
        file_id,
        deck,
        history,
        typing_snapshot_taken,
        current_slide_idx,
        selected_el_id,
        editing_el_id,
    };

    // Guarded file-switch sync when user opens/creates another Slideways file or loads sample deck.
    Effect::new(move |_| {
        let active = ctx.active_file_id.get();
        if ctx.active_app.get_untracked() != AppId::Slideways {
            return;
        }
        let target_rec = active
            .and_then(|aid| {
                ctx.drive.with_untracked(|d| {
                    d.get_file(&aid)
                        .filter(|f| !f.trashed && f.app == AppId::Slideways)
                        .cloned()
                })
            })
            .unwrap_or_else(|| ctx.ensure_active_file_for_app(AppId::Slideways));

        if target_rec.id != file_id.get_untracked() {
            let loaded = RichSlideDeck::from_json_str(&target_rec.content);
            file_id.set(target_rec.id);
            deck.set(loaded);
            history.update(|h| h.clear());
            typing_snapshot_taken.set(false);
            current_slide_idx.set(0);
            selected_el_id.set(None);
            editing_el_id.set(None);
            active_popover.set(ActivePopover::None);
        }
    });

    // Trigger hidden desktop file picker for uploading an image as Data URL.
    let trigger_image_upload = move |target_el: Option<String>| {
        upload_target_el_id.set(target_el);
        active_popover.set(ActivePopover::None);
        if let Some(input) = file_input_ref.get_untracked() {
            input.click();
        }
    };

    // Global pointer move for 60 FPS drag-to-move (with magnetic center snap) & 4-corner resize.
    let pm_handle = window_event_listener(ev::pointermove, move |e: web_sys::PointerEvent| {
        let Some(mode) = drag_mode.get_untracked() else {
            return;
        };
        let Some(stage_el) = stage_ref.get_untracked() else {
            return;
        };
        let rect = stage_el.get_bounding_client_rect();
        if rect.width() < 20.0 || rect.height() < 20.0 {
            return;
        }
        let scale_x = STAGE_W / rect.width();
        let scale_y = STAGE_H / rect.height();
        let idx = current_slide_idx.get_untracked();

        match mode {
            DragMode::Move {
                el_id,
                start_x,
                start_y,
                orig_x,
                orig_y,
                enter_edit_on_click,
                moved,
                pre_drag_snapshot,
            } => {
                let raw_px_dx = e.client_x() as f64 - start_x;
                let raw_px_dy = e.client_y() as f64 - start_y;
                if !moved && raw_px_dx.hypot(raw_px_dy) < 3.0 {
                    return;
                }
                if !moved {
                    drag_mode.set(Some(DragMode::Move {
                        el_id: el_id.clone(),
                        start_x,
                        start_y,
                        orig_x,
                        orig_y,
                        enter_edit_on_click,
                        moved: true,
                        pre_drag_snapshot,
                    }));
                }

                let dx = (raw_px_dx * scale_x).round() as i32;
                let dy = (raw_px_dy * scale_y).round() as i32;

                let (w, h, others) = deck.with_untracked(|d| {
                    let Some(sl) = d.slides.get(idx) else {
                        return (200, 80, Vec::new());
                    };
                    let dims = sl
                        .elements
                        .iter()
                        .find(|x| x.id == el_id)
                        .map(|x| (x.w, x.h))
                        .unwrap_or((200, 80));
                    let centers: Vec<(i32, i32)> = sl
                        .elements
                        .iter()
                        .filter(|x| x.id != el_id)
                        .map(|x| (x.x + x.w / 2, x.y + x.h / 2))
                        .collect();
                    (dims.0, dims.1, centers)
                });

                let snap = compute_snap(orig_x + dx, orig_y + dy, w, h, &others);
                snap_guide_x.set(snap.guide_x_pct);
                snap_guide_y.set(snap.guide_y_pct);

                deck.update(|d| {
                    if let Some(sl) = d.slides.get_mut(idx) {
                        if let Some(el) = sl.elements.iter_mut().find(|x| x.id == el_id) {
                            el.x = snap.x;
                            el.y = snap.y;
                        }
                    }
                });
            }
            DragMode::Resize {
                el_id,
                corner,
                start_x,
                start_y,
                orig_x,
                orig_y,
                orig_w,
                orig_h,
                moved,
                pre_drag_snapshot,
            } => {
                let raw_px_dx = e.client_x() as f64 - start_x;
                let raw_px_dy = e.client_y() as f64 - start_y;
                if !moved && raw_px_dx.hypot(raw_px_dy) < 2.0 {
                    return;
                }
                if !moved {
                    drag_mode.set(Some(DragMode::Resize {
                        el_id: el_id.clone(),
                        corner,
                        start_x,
                        start_y,
                        orig_x,
                        orig_y,
                        orig_w,
                        orig_h,
                        moved: true,
                        pre_drag_snapshot,
                    }));
                }

                let dx = (raw_px_dx * scale_x).round() as i32;
                let dy = (raw_px_dy * scale_y).round() as i32;

                let (nx, ny, nw, nh) = match corner {
                    ResizeCorner::Se => (
                        orig_x,
                        orig_y,
                        (orig_w + dx).clamp(60, 960),
                        (orig_h + dy).clamp(28, 540),
                    ),
                    ResizeCorner::Sw => {
                        let new_w = (orig_w - dx).clamp(60, 960);
                        let new_x = orig_x + (orig_w - new_w);
                        (new_x, orig_y, new_w, (orig_h + dy).clamp(28, 540))
                    }
                    ResizeCorner::Ne => {
                        let new_h = (orig_h - dy).clamp(28, 540);
                        let new_y = orig_y + (orig_h - new_h);
                        (orig_x, new_y, (orig_w + dx).clamp(60, 960), new_h)
                    }
                    ResizeCorner::Nw => {
                        let new_w = (orig_w - dx).clamp(60, 960);
                        let new_h = (orig_h - dy).clamp(28, 540);
                        (
                            orig_x + (orig_w - new_w),
                            orig_y + (orig_h - new_h),
                            new_w,
                            new_h,
                        )
                    }
                };

                deck.update(|d| {
                    if let Some(sl) = d.slides.get_mut(idx) {
                        if let Some(el) = sl.elements.iter_mut().find(|x| x.id == el_id) {
                            el.x = nx;
                            el.y = ny;
                            el.w = nw;
                            el.h = nh;
                        }
                    }
                });
            }
        }
    });

    let pu_handle = window_event_listener(ev::pointerup, move |_e: web_sys::PointerEvent| {
        let Some(mode) = drag_mode.get_untracked() else {
            return;
        };
        drag_mode.set(None);
        snap_guide_x.set(None);
        snap_guide_y.set(None);

        match mode {
            DragMode::Move {
                el_id,
                enter_edit_on_click,
                moved,
                pre_drag_snapshot,
                ..
            } => {
                if moved {
                    store.push_undo_snapshot(pre_drag_snapshot);
                    store.typing_snapshot_taken.set(false);
                    store.persist();
                } else if enter_edit_on_click {
                    // Single click on an empty placeholder or second click on selected text enters inline editing cleanly!
                    let idx = current_slide_idx.get_untracked();
                    let editable = deck.with_untracked(|d| {
                        d.slides
                            .get(idx)
                            .and_then(|s| s.elements.iter().find(|x| x.id == el_id))
                            .is_some_and(|x| x.effective_kind().is_text_editable())
                    });
                    if editable {
                        store.typing_snapshot_taken.set(false);
                        editing_el_id.set(Some(el_id));
                    }
                }
            }
            DragMode::Resize {
                moved,
                pre_drag_snapshot,
                ..
            } => {
                if moved {
                    store.push_undo_snapshot(pre_drag_snapshot);
                    store.typing_snapshot_taken.set(false);
                    store.persist();
                }
            }
        }
    });

    // Keyboard shortcuts: Undo/Redo, Delete, Duplicate (Cmd/Ctrl+D), Arrow Nudge, Escape.
    let kd_handle = window_event_listener(ev::keydown, move |e: web_sys::KeyboardEvent| {
        if presenting.get_untracked() || ctx.active_app.get_untracked() != AppId::Slideways {
            return;
        }
        let key = e.key();
        let meta = e.meta_key() || e.ctrl_key();

        if key == "Escape" {
            if active_popover.get_untracked() != ActivePopover::None {
                active_popover.set(ActivePopover::None);
                return;
            }
            if editing_el_id.get_untracked().is_some() {
                editing_el_id.set(None);
                store.typing_snapshot_taken.set(false);
                store.persist();
                return;
            }
            if selected_el_id.get_untracked().is_some() {
                selected_el_id.set(None);
                return;
            }
            return;
        }

        let in_text_control = is_text_input_target(&e);

        // Undo / Redo (when not inside a native text input)
        if meta && !in_text_control {
            if key.eq_ignore_ascii_case("z") {
                e.prevent_default();
                if e.shift_key() {
                    store.redo();
                } else {
                    store.undo();
                }
                return;
            }
            if key.eq_ignore_ascii_case("y") {
                e.prevent_default();
                store.redo();
                return;
            }
            if key.eq_ignore_ascii_case("d") {
                e.prevent_default();
                let idx = current_slide_idx.get_untracked();
                if let Some(sel_id) = selected_el_id.get_untracked() {
                    let mut new_sel = None;
                    store.mutate_deck(|dk| {
                        if let Some(sl) = dk.slides.get_mut(idx) {
                            if let Some(orig) = sl.elements.iter().find(|x| x.id == sel_id).cloned()
                            {
                                let mut dup = orig;
                                dup.id = new_id("el");
                                dup.x = (dup.x + 20).min(880);
                                dup.y = (dup.y + 20).min(480);
                                new_sel = Some(dup.id.clone());
                                sl.elements.push(dup);
                            }
                        }
                    });
                    if new_sel.is_some() {
                        selected_el_id.set(new_sel);
                    }
                } else {
                    store.mutate_deck(|dk| {
                        if let Some(orig) = dk.slides.get(idx).cloned() {
                            let mut dup = orig;
                            dup.id = new_id("sl");
                            for el in &mut dup.elements {
                                el.id = new_id("el");
                            }
                            dk.slides.insert(idx + 1, dup);
                        }
                    });
                    current_slide_idx.set(idx + 1);
                }
                return;
            }
        }

        if editing_el_id.get_untracked().is_some() || in_text_control {
            return;
        }

        if let Some(sel_id) = selected_el_id.get_untracked() {
            match key.as_str() {
                "Delete" | "Backspace" => {
                    e.prevent_default();
                    let idx = current_slide_idx.get_untracked();
                    store.mutate_deck(|d| {
                        if let Some(sl) = d.slides.get_mut(idx) {
                            sl.elements.retain(|el| el.id != sel_id);
                        }
                    });
                    selected_el_id.set(None);
                }
                "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" => {
                    e.prevent_default();
                    let step = if e.shift_key() { 10 } else { 2 };
                    let (dx, dy) = match key.as_str() {
                        "ArrowUp" => (0, -step),
                        "ArrowDown" => (0, step),
                        "ArrowLeft" => (-step, 0),
                        _ => (step, 0),
                    };
                    store.mutate_selected_el(|el| {
                        el.x = (el.x + dx).clamp(-60, 920);
                        el.y = (el.y + dy).clamp(-40, 510);
                    });
                }
                _ => {}
            }
        }
    });

    on_cleanup(move || {
        pm_handle.remove();
        pu_handle.remove();
        kd_handle.remove();
    });

    let add_element = move |el: RichElement, edit_immediately: bool| {
        let id = el.id.clone();
        let idx = current_slide_idx.get_untracked();
        store.mutate_deck(|d| {
            if let Some(sl) = d.slides.get_mut(idx) {
                sl.elements.push(el);
            }
        });
        selected_el_id.set(Some(id.clone()));
        editing_el_id.set(if edit_immediately { Some(id) } else { None });
        active_popover.set(ActivePopover::None);
    };

    let add_slide_preset = move |preset: LayoutPreset| {
        let new_slide = new_slide_from_preset(preset);
        let insert_at = (current_slide_idx.get_untracked() + 1)
            .min(deck.with_untracked(|d| d.slides.len()));
        store.mutate_deck(|d| {
            d.slides.insert(insert_at, new_slide);
        });
        current_slide_idx.set(insert_at);
        selected_el_id.set(None);
        editing_el_id.set(None);
        active_popover.set(ActivePopover::None);
    };

    let insert_image_url = move |url: String, alt: String| {
        let trimmed = url.trim().to_string();
        if trimmed.is_empty() {
            return;
        }
        if let Some(target_id) = upload_target_el_id.get_untracked() {
            let idx = current_slide_idx.get_untracked();
            store.mutate_deck(|d| {
                if let Some(sl) = d.slides.get_mut(idx) {
                    if let Some(el) = sl.elements.iter_mut().find(|x| x.id == target_id) {
                        el.image_url = trimmed;
                        if !alt.is_empty() {
                            el.content = alt;
                        }
                    }
                }
            });
            selected_el_id.set(Some(target_id));
            upload_target_el_id.set(None);
        } else {
            let mut img = RichElement::new_image(260, 125, 440, 290, trimmed);
            if !alt.is_empty() {
                img.content = alt;
            }
            add_element(img, false);
        }
        image_url_draft.set(String::new());
        active_popover.set(ActivePopover::None);
    };

    let on_file_input_change = move |ev: ev::Event| {
        #[cfg(target_arch = "wasm32")]
        {
            let Some(target) = ev.target() else {
                return;
            };
            let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
                return;
            };
            let Some(files) = input.files() else {
                return;
            };
            let Some(file) = files.get(0) else {
                return;
            };
            input.set_value("");

            let file_name = file.name();
            let Ok(reader) = web_sys::FileReader::new() else {
                return;
            };
            let reader_clone = reader.clone();
            let cb = wasm_bindgen::closure::Closure::once(move |_load_ev: web_sys::Event| {
                if deck.try_get_untracked().is_none() {
                    return;
                }
                if let Ok(result) = reader_clone.result() {
                    if let Some(data_url) = result.as_string() {
                        insert_image_url(data_url, file_name);
                    }
                }
            });
            reader.set_onload(Some(cb.as_ref().unchecked_ref()));
            cb.forget();
            let _ = reader.read_as_data_url(&file);
        }
        #[cfg(not(target_arch = "wasm32"))]
        let _ = ev;
    };

    let do_export_html = move |_| {
        active_popover.set(ActivePopover::None);
        let d = deck.get_untracked();
        let html = export_deck_html(&d);
        let fname = format!("{}.html", sanitize_name(&d.title));
        match trigger_download_bytes(&fname, "text/html;charset=utf-8", html.as_bytes()) {
            Ok(()) => ctx.toast_info(format!("Exported {fname}"), ""),
            Err(err) => ctx.toast_error(&err),
        }
    };

    let do_export_pdf = move |_| {
        active_popover.set(ActivePopover::None);
        let d = deck.get_untracked();
        let bytes = export_deck_pdf(&d);
        let fname = format!("{}.pdf", sanitize_name(&d.title));
        match trigger_download_bytes(&fname, "application/pdf", &bytes) {
            Ok(()) => ctx.toast_info(format!("Exported {fname}"), ""),
            Err(err) => ctx.toast_error(&err),
        }
    };

    let do_open_in_squint = move |_| {
        active_popover.set(ActivePopover::None);
        let d = deck.get_untracked();
        let bytes = export_deck_pdf(&d);
        let b64 = boredroom_pdf::pdf_to_base64(&bytes);
        let src_id = file_id.get_untracked();
        ctx.dispatch(CrossAppEvent::OpenInSquint {
            title: format!("{}.pdf", d.title),
            pdf_bytes_base64: b64,
            source_file_id: Some(src_id),
        });
    };

    let do_print = move |_| {
        active_popover.set(ActivePopover::None);
        if let Some(win) = web_sys::window() {
            let _ = win.print();
        }
    };

    let do_save_snapshot = move |_| {
        active_popover.set(ActivePopover::None);
        let fid = file_id.get_untracked();
        let slide_count = deck.with_untracked(|d| d.slides.len());
        let label = format!("Snapshot ({slide_count} slides)");
        let mut ok = false;
        ctx.update_drive(|drive| {
            ok = drive.create_snapshot(&fid, label.clone()).is_ok();
        });
        if ok {
            ctx.toast_info("Snapshot saved", "");
        }
    };

    let header_title = Signal::derive(move || deck.with(|d| d.title.clone()));
    let header_status = Signal::derive(move || {
        let total = deck.with(|d| d.slides.len().max(1));
        let idx = current_slide_idx.get().min(total - 1) + 1;
        let saved = ctx.storage_status.get();
        format!("Slide {idx} of {total} · {saved}")
    });

    let on_header_title_change = Callback::new(move |val: String| {
        store.mutate_deck_typing(|d| d.title = val);
    });

    let stage_element_ids = Memo::new(move |_| {
        let idx = current_slide_idx.get();
        deck.with(|d| {
            let safe_idx = idx.min(d.slides.len().saturating_sub(1));
            d.slides
                .get(safe_idx)
                .map(|s| s.elements.iter().map(|e| e.id.clone()).collect::<Vec<_>>())
                .unwrap_or_default()
        })
    });

    view! {
        <style>{SLIDEWAYS_CSS}</style>
        <div class="sw-root">
            // Hidden file input for real desktop image uploads (FileReader::read_as_data_url)
            <input
                node_ref=file_input_ref
                type="file"
                accept="image/*"
                style="display:none;"
                on:change=on_file_input_change
            />

            // Unified 48px Independent Apple Keynote Header
            <IndependentAppHeader
                app=AppId::Slideways
                title=header_title
                on_title_change=on_header_title_change
                status=header_status
            >
                <HeaderCenter slot>
                    <div class="sw-header-insert">
                        // + Slide Layout Popover
                        <div class="br-popover-anchor">
                            <button
                                class=move || if active_popover.get() == ActivePopover::NewSlide { "br-tool-btn active" } else { "br-tool-btn" }
                                title="Add new slide"
                                on:click=move |e| {
                                    e.stop_propagation();
                                    active_popover.update(|p| {
                                        *p = if *p == ActivePopover::NewSlide { ActivePopover::None } else { ActivePopover::NewSlide };
                                    });
                                }
                            >
                                {ico_plus_slide()}
                                <span>"Slide"</span>
                            </button>
                            <Show when=move || active_popover.get() == ActivePopover::NewSlide>
                                <div class="br-popover-backdrop" on:click=move |_| active_popover.set(ActivePopover::None) />
                                <div class="br-popover br-menu" on:click=move |e| e.stop_propagation()>
                                    <div class="br-menu-label">"Add Slide Layout"</div>
                                    {LayoutPreset::ALL
                                        .iter()
                                        .map(|&preset| {
                                            view! {
                                                <button
                                                    class="br-menu-item"
                                                    on:click=move |_| add_slide_preset(preset)
                                                >
                                                    <span>{preset.label()}</span>
                                                </button>
                                            }
                                        })
                                        .collect_view()}
                                </div>
                            </Show>
                        </div>

                        // Text
                        <button
                            class="br-tool-btn"
                            title="Insert text box"
                            on:click=move |_| {
                                let el = RichElement::new_text(200, 210, 560, 88, "");
                                add_element(el, true);
                            }
                        >
                            {ico_text()}
                            <span>"Text"</span>
                        </button>

                        // Shape Popover
                        <div class="br-popover-anchor">
                            <button
                                class=move || if active_popover.get() == ActivePopover::Shape { "br-tool-btn active" } else { "br-tool-btn" }
                                title="Insert shape"
                                on:click=move |e| {
                                    e.stop_propagation();
                                    active_popover.update(|p| {
                                        *p = if *p == ActivePopover::Shape { ActivePopover::None } else { ActivePopover::Shape };
                                    });
                                }
                            >
                                {ico_shape()}
                                <span>"Shape"</span>
                            </button>
                            <Show when=move || active_popover.get() == ActivePopover::Shape>
                                <div class="br-popover-backdrop" on:click=move |_| active_popover.set(ActivePopover::None) />
                                <div class="br-popover br-menu" on:click=move |e| e.stop_propagation()>
                                    <div class="br-menu-label">"Insert Shape"</div>
                                    <button
                                        class="br-menu-item"
                                        on:click=move |_| add_element(RichElement::new_card(280, 170, 360, 180, ""), false)
                                    >
                                        <span>"Rounded Card"</span>
                                    </button>
                                    <button
                                        class="br-menu-item"
                                        on:click=move |_| add_element(RichElement::new_circle(405, 195, 150, ""), false)
                                    >
                                        <span>"Circle"</span>
                                    </button>
                                    <button
                                        class="br-menu-item"
                                        on:click=move |_| add_element(RichElement::new_pill(380, 110, 200, 38, "SECTION"), false)
                                    >
                                        <span>"Pill Badge"</span>
                                    </button>
                                    <button
                                        class="br-menu-item"
                                        on:click=move |_| add_element(RichElement::new_arrow(340, 235, 240, 66, "Next"), false)
                                    >
                                        <span>"Arrow"</span>
                                    </button>
                                    <div class="br-menu-sep"></div>
                                    <button
                                        class="br-menu-item"
                                        on:click=move |_| add_element(RichElement::new_bullets(100, 150, 760, 260, &[]), true)
                                    >
                                        <span>"Bullet List"</span>
                                    </button>
                                    <button
                                        class="br-menu-item"
                                        on:click=move |_| add_element(RichElement::new_metric(330, 165, 300, 190, "42%", "Metric caption"), false)
                                    >
                                        <span>"Metric Card"</span>
                                    </button>
                                </div>
                            </Show>
                        </div>

                        // Image Popover (Desktop Upload + URL)
                        <div class="br-popover-anchor">
                            <button
                                class=move || if active_popover.get() == ActivePopover::Image { "br-tool-btn active" } else { "br-tool-btn" }
                                title="Insert image from computer or URL"
                                on:click=move |e| {
                                    e.stop_propagation();
                                    active_popover.update(|p| {
                                        *p = if *p == ActivePopover::Image { ActivePopover::None } else { ActivePopover::Image };
                                    });
                                }
                            >
                                {ico_image()}
                                <span>"Image"</span>
                            </button>
                            <Show when=move || active_popover.get() == ActivePopover::Image>
                                <div class="br-popover-backdrop" on:click=move |_| active_popover.set(ActivePopover::None) />
                                <div class="br-popover sw-img-popover" on:click=move |e| e.stop_propagation()>
                                    <button
                                        class="br-btn br-btn-sm br-btn-primary"
                                        style="width:100%;"
                                        on:click=move |_| trigger_image_upload(None)
                                    >
                                        "Upload from Computer..."
                                    </button>
                                    <div class="br-menu-sep" style="margin:2px 0;"></div>
                                    <span class="sw-insp-label">"Or paste image URL"</span>
                                    <div class="sw-img-url-row">
                                        <input
                                            type="text"
                                            class="br-input sw-mini-input"
                                            placeholder="https://..."
                                            prop:value=move || image_url_draft.get()
                                            on:input=move |ev| image_url_draft.set(event_target_value(&ev))
                                            on:keydown=move |ev| {
                                                if ev.key() == "Enter" {
                                                    upload_target_el_id.set(None);
                                                    insert_image_url(image_url_draft.get_untracked(), "Slide image".into());
                                                }
                                            }
                                        />
                                        <button
                                            class="br-btn br-btn-sm"
                                            on:click=move |_| {
                                                upload_target_el_id.set(None);
                                                insert_image_url(image_url_draft.get_untracked(), "Slide image".into());
                                            }
                                        >
                                            "Add"
                                        </button>
                                    </div>
                                </div>
                            </Show>
                        </div>

                        // Table
                        <button
                            class="br-tool-btn"
                            title="Insert table"
                            on:click=move |_| add_element(RichElement::new_table(160, 150, 640, 240), false)
                        >
                            {ico_table()}
                            <span>"Table"</span>
                        </button>

                        // Chart
                        <button
                            class="br-tool-btn"
                            title="Insert bar chart"
                            on:click=move |_| {
                                add_element(RichElement::new_bar_chart(200, 120, 560, 320), false);
                                inspector_open.set(true);
                            }
                        >
                            {ico_chart()}
                            <span>"Chart"</span>
                        </button>
                    </div>
                </HeaderCenter>

                <HeaderActions slot>
                    // File Menu
                    <div class="br-popover-anchor">
                        <button
                            class=move || if active_popover.get() == ActivePopover::File { "br-tool-btn active" } else { "br-tool-btn" }
                            on:click=move |e| {
                                e.stop_propagation();
                                active_popover.update(|p| {
                                    *p = if *p == ActivePopover::File { ActivePopover::None } else { ActivePopover::File };
                                });
                            }
                        >
                            "File"
                        </button>
                        <Show when=move || active_popover.get() == ActivePopover::File>
                            <div class="br-popover-backdrop" on:click=move |_| active_popover.set(ActivePopover::None) />
                            <div class="br-popover br-menu br-menu-right" on:click=move |e| e.stop_propagation()>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        active_popover.set(ActivePopover::None);
                                        ctx.create_blank_file_for_app(AppId::Slideways);
                                    }
                                >
                                    <span>"New Blank Presentation"</span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        active_popover.set(ActivePopover::None);
                                        ctx.load_sample_for_app(AppId::Slideways);
                                    }
                                >
                                    <span>"Load Sample Deck"</span>
                                </button>

                                {move || {
                                    let decks = ctx.files_for_app(AppId::Slideways);
                                    if decks.is_empty() {
                                        return None;
                                    }
                                    let cur_id = file_id.get();
                                    Some(view! {
                                        <div class="br-menu-sep"></div>
                                        <div class="br-menu-label">"Recent Decks"</div>
                                        {decks
                                            .into_iter()
                                            .take(6)
                                            .map(|f| {
                                                let fid = f.id.clone();
                                                let is_cur = fid == cur_id;
                                                let label = f.display_name();
                                                view! {
                                                    <button
                                                        class="br-menu-item"
                                                        on:click=move |_| {
                                                            active_popover.set(ActivePopover::None);
                                                            ctx.open_file(&fid);
                                                        }
                                                    >
                                                        <span>{label}</span>
                                                        {is_cur.then(|| view! { <span class="br-menu-shortcut">"✓"</span> })}
                                                    </button>
                                                }
                                            })
                                            .collect_view()}
                                    })
                                }}

                                <div class="br-menu-sep"></div>
                                <button class="br-menu-item" on:click=do_save_snapshot>
                                    <span>"Save Snapshot"</span>
                                </button>
                                <button class="br-menu-item" on:click=do_export_html>
                                    <span>"Export HTML"</span>
                                </button>
                                <button class="br-menu-item" on:click=do_export_pdf>
                                    <span>"Export PDF"</span>
                                </button>
                                <button class="br-menu-item" on:click=do_open_in_squint>
                                    <span>"Export PDF → Squint"</span>
                                </button>
                                <button class="br-menu-item" on:click=do_print>
                                    <span>"Print"</span>
                                    <span class="br-menu-shortcut">"⌘P"</span>
                                </button>
                            </div>
                        </Show>
                    </div>

                    // Theme Popover
                    <div class="br-popover-anchor">
                        <button
                            class=move || if active_popover.get() == ActivePopover::Theme { "br-tool-btn active" } else { "br-tool-btn" }
                            on:click=move |e| {
                                e.stop_propagation();
                                active_popover.update(|p| {
                                    *p = if *p == ActivePopover::Theme { ActivePopover::None } else { ActivePopover::Theme };
                                });
                            }
                        >
                            "Theme"
                        </button>
                        <Show when=move || active_popover.get() == ActivePopover::Theme>
                            <div class="br-popover-backdrop" on:click=move |_| active_popover.set(ActivePopover::None) />
                            <div class="br-popover br-menu-right sw-theme-popover" on:click=move |e| e.stop_propagation()>
                                <span class="sw-insp-label">"Presentation Theme"</span>
                                {ALL_THEMES
                                    .iter()
                                    .map(|&t| {
                                        let p = theme_palette(t);
                                        view! {
                                            <button
                                                class=move || if deck.with(|d| d.theme == t) { "sw-theme-card active" } else { "sw-theme-card" }
                                                on:click=move |_| store.mutate_deck(|dk| dk.theme = t)
                                            >
                                                <span class="sw-theme-chip" style=format!("background:{};", p.bg_css)>
                                                    <span class="sw-theme-chip-dot" style=format!("background:{};", p.accent_hex)></span>
                                                </span>
                                                <span>{p.name}</span>
                                            </button>
                                        }
                                    })
                                    .collect_view()}
                                <div class="br-menu-sep" style="margin:2px 0;"></div>
                                <span class="sw-insp-label">"Slide Transition"</span>
                                <div class="sw-grid-2">
                                    {SlideTransition::ALL
                                        .iter()
                                        .map(|&tr| {
                                            view! {
                                                <button
                                                    class=move || if deck.with(|d| d.transition == tr) { "br-btn br-btn-sm br-btn-primary" } else { "br-btn br-btn-sm" }
                                                    on:click=move |_| store.mutate_deck(|dk| dk.transition = tr)
                                                >
                                                    {tr.label()}
                                                </button>
                                            }
                                        })
                                        .collect_view()}
                                </div>
                            </div>
                        </Show>
                    </div>

                    // Format Inspector Toggle
                    <button
                        class=move || if inspector_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Toggle Format inspector"
                        on:click=move |_| inspector_open.update(|v| *v = !*v)
                    >
                        {ico_format()}
                        <span>"Format"</span>
                    </button>

                    // Sleek Play Button
                    <button
                        class="br-btn br-btn-primary sw-play-btn"
                        title="Play presentation"
                        on:click=move |_| {
                            active_popover.set(ActivePopover::None);
                            editing_el_id.set(None);
                            present_start_idx.set(current_slide_idx.get_untracked());
                            presenting.set(true);
                        }
                    >
                        {ico_play()}
                        <span>"Play"</span>
                    </button>
                </HeaderActions>
            </IndependentAppHeader>

            // Contextual Inline Formatting Bar (Undo/Redo + Text/Color/Element Controls)
            {render_contextual_bar(
                store,
                active_popover,
                inspector_open,
                Callback::new(move |id| trigger_image_upload(Some(id))),
            )}

            // Main Workspace: Filmstrip | 16:9 Stage + Collapsible Notes | Collapsible Format Inspector
            <div class="sw-body">
                {render_filmstrip(store, active_popover)}

                // CENTER: 16:9 Keynote Stage + Collapsible Speaker Notes
                <section class="sw-stage-col">
                    <div
                        class="sw-stage-viewport"
                        on:click=move |_| {
                            active_popover.set(ActivePopover::None);
                            selected_el_id.set(None);
                            editing_el_id.set(None);
                            store.typing_snapshot_taken.set(false);
                        }
                    >
                        <div class="sw-stage-frame">
                            <div
                                node_ref=stage_ref
                                class="sw-slide-surface"
                                style=move || {
                                    let idx = current_slide_idx.get();
                                    deck.with(|d| {
                                        let palette = theme_palette(d.theme);
                                        let safe_idx = idx.min(d.slides.len().saturating_sub(1));
                                        let accent = d
                                            .slides
                                            .get(safe_idx)
                                            .and_then(|s| s.accent_override.as_deref())
                                            .unwrap_or(palette.accent_hex);
                                        format!(
                                            "background:{};color:{};--sl-accent:{};--sl-surface:{};--sl-border:{};--sl-muted:{};",
                                            palette.bg_css,
                                            palette.text_hex,
                                            accent,
                                            palette.surface_css,
                                            palette.border_css,
                                            palette.muted_hex,
                                        )
                                    })
                                }
                                on:click=move |e| {
                                    e.stop_propagation();
                                    active_popover.set(ActivePopover::None);
                                    selected_el_id.set(None);
                                    editing_el_id.set(None);
                                    store.typing_snapshot_taken.set(false);
                                }
                            >
                                // Magnetic Snap-to-Center Alignment Guides
                                {move || {
                                    snap_guide_x.get().map(|pct| {
                                        view! {
                                            <div class="sw-snap-guide-v" style=format!("left:{pct:.3}%;")></div>
                                        }
                                    })
                                }}
                                {move || {
                                    snap_guide_y.get().map(|pct| {
                                        view! {
                                            <div class="sw-snap-guide-h" style=format!("top:{pct:.3}%;")></div>
                                        }
                                    })
                                }}

                                // Interactive Slide Elements
                                <For
                                    each=move || stage_element_ids.get()
                                    key=|id| id.clone()
                                    children=move |el_id| {
                                        render_stage_element(
                                            store,
                                            el_id,
                                            drag_mode,
                                            Callback::new(move |id| trigger_image_upload(Some(id))),
                                        )
                                    }
                                />

                                <div class="sw-slide-page-badge">
                                    {move || {
                                        let total = deck.with(|d| d.slides.len().max(1));
                                        let idx = current_slide_idx.get().min(total - 1);
                                        format!("{} / {}", idx + 1, total)
                                    }}
                                </div>
                            </div>
                        </div>
                    </div>

                    // Collapsible Speaker Notes Drawer
                    <div class="sw-notes-drawer">
                        <button
                            class="sw-notes-toggle"
                            on:click=move |_| notes_open.update(|v| *v = !*v)
                        >
                            <span>
                                {move || {
                                    let idx = current_slide_idx.get();
                                    let words = deck.with(|d| {
                                        d.slides
                                            .get(idx)
                                            .map(|s| s.speaker_notes.split_whitespace().count())
                                            .unwrap_or(0)
                                    });
                                    if words > 0 {
                                        format!("Presenter Notes · {words} words")
                                    } else {
                                        "Presenter Notes".into()
                                    }
                                }}
                            </span>
                            <span>{move || if notes_open.get() { "Hide" } else { "Show" }}</span>
                        </button>
                        <Show when=move || notes_open.get()>
                            <div class="sw-notes-body">
                                <textarea
                                    class="br-textarea sw-notes-textarea"
                                    placeholder="Add speaker notes for this slide..."
                                    prop:value=move || {
                                        let idx = current_slide_idx.get();
                                        deck.with(|d| {
                                            d.slides
                                                .get(idx)
                                                .map(|s| s.speaker_notes.clone())
                                                .unwrap_or_default()
                                        })
                                    }
                                    on:input=move |ev| {
                                        let next = event_target_value(&ev);
                                        let idx = current_slide_idx.get_untracked();
                                        store.mutate_deck_typing(|d| {
                                            if let Some(sl) = d.slides.get_mut(idx) {
                                                sl.speaker_notes = next;
                                            }
                                        });
                                    }
                                    on:blur=move |_| store.typing_snapshot_taken.set(false)
                                ></textarea>
                            </div>
                        </Show>
                    </div>
                </section>

                // RIGHT: Collapsible Apple Keynote Format Inspector
                <Show when=move || inspector_open.get()>
                    <FormatInspector
                        store=store
                        on_close=Callback::new(move |_| inspector_open.set(false))
                        on_upload_image_for=Callback::new(move |id| trigger_image_upload(Some(id)))
                    />
                </Show>
            </div>

            // Full-Screen Presenter Mode
            <Show when=move || presenting.get()>
                <PresenterOverlay
                    deck=deck
                    initial_index=present_start_idx.get_untracked()
                    on_close=Callback::new(move |_| presenting.set(false))
                />
            </Show>
        </div>
    }
}

fn render_contextual_bar(
    store: SlidewaysStore,
    active_popover: RwSignal<ActivePopover>,
    inspector_open: RwSignal<bool>,
    on_upload_image_for: Callback<String>,
) -> AnyView {
    let deck = store.deck;
    let history = store.history;
    let current_slide_idx = store.current_slide_idx;
    let selected_el_id = store.selected_el_id;
    let editing_el_id = store.editing_el_id;

    let selected_kind = Memo::new(move |_| {
        let sel = selected_el_id.get()?;
        let idx = current_slide_idx.get();
        deck.with(|d| {
            d.slides
                .get(idx)?
                .elements
                .iter()
                .find(|e| e.id == sel)
                .map(|e| (sel.clone(), e.effective_kind()))
        })
    });

    view! {
        <div class="br-tool-bar sw-ctx-bar">
            <div class="sw-ctx-left">
                // Undo / Redo
                <button
                    class="br-tool-btn"
                    title="Undo (⌘Z)"
                    disabled=move || !history.with(|h| h.can_undo())
                    on:mousedown=move |e| e.prevent_default()
                    on:click=move |_| store.undo()
                >
                    {ico_undo()}
                </button>
                <button
                    class="br-tool-btn"
                    title="Redo (⌘⇧Z)"
                    disabled=move || !history.with(|h| h.can_redo())
                    on:mousedown=move |e| e.prevent_default()
                    on:click=move |_| store.redo()
                >
                    {ico_redo()}
                </button>

                <span class="br-tool-sep"></span>

                {move || {
                    if let Some((sel_id, kind)) = selected_kind.get() {
                        let s_sz = sel_id.clone();
                        let s_b = sel_id.clone();
                        let s_i = sel_id.clone();
                        let s_al = sel_id.clone();
                        let s_ac = sel_id.clone();
                        let s_ar = sel_id.clone();
                        let s_tc = sel_id.clone();
                        let s_fc = sel_id.clone();
                        let s_up = sel_id.clone();
                        let s_dup = sel_id.clone();
                        let s_del = sel_id.clone();

                        view! {
                            // Font Size Stepper
                            <div class="sw-font-size-stepper" title="Font size">
                                <button
                                    on:mousedown=move |e| e.prevent_default()
                                    on:click=move |_| {
                                        store.mutate_selected_el(|x| x.font_size = x.font_size.saturating_sub(2).max(10));
                                    }
                                >
                                    "−"
                                </button>
                                <span class="sw-font-size-val">
                                    {move || {
                                        let idx = current_slide_idx.get();
                                        deck.with(|d| {
                                            d.slides
                                                .get(idx)
                                                .and_then(|s| s.elements.iter().find(|e| e.id == s_sz))
                                                .map(|e| e.font_size)
                                                .unwrap_or(20)
                                        })
                                    }}
                                </span>
                                <button
                                    on:mousedown=move |e| e.prevent_default()
                                    on:click=move |_| {
                                        store.mutate_selected_el(|x| x.font_size = (x.font_size + 2).min(96));
                                    }
                                >
                                    "+"
                                </button>
                            </div>

                            // Bold & Italic
                            <button
                                class=move || {
                                    let idx = current_slide_idx.get();
                                    let on = deck.with(|d| d.slides.get(idx).and_then(|s| s.elements.iter().find(|e| e.id == s_b)).is_some_and(|e| e.bold));
                                    if on { "br-tool-btn active" } else { "br-tool-btn" }
                                }
                                title="Bold"
                                on:mousedown=move |e| e.prevent_default()
                                on:click=move |_| store.mutate_selected_el(|x| x.bold = !x.bold)
                            >
                                <strong>"B"</strong>
                            </button>
                            <button
                                class=move || {
                                    let idx = current_slide_idx.get();
                                    let on = deck.with(|d| d.slides.get(idx).and_then(|s| s.elements.iter().find(|e| e.id == s_i)).is_some_and(|e| e.italic));
                                    if on { "br-tool-btn active" } else { "br-tool-btn" }
                                }
                                title="Italic"
                                on:mousedown=move |e| e.prevent_default()
                                on:click=move |_| store.mutate_selected_el(|x| x.italic = !x.italic)
                            >
                                <em>"I"</em>
                            </button>

                            <span class="br-tool-sep"></span>

                            // Alignment
                            <button
                                class=move || {
                                    let idx = current_slide_idx.get();
                                    let on = deck.with(|d| d.slides.get(idx).and_then(|s| s.elements.iter().find(|e| e.id == s_al)).is_some_and(|e| e.align == TextAlignment::Left));
                                    if on { "br-tool-btn active" } else { "br-tool-btn" }
                                }
                                title="Align Left"
                                on:mousedown=move |e| e.prevent_default()
                                on:click=move |_| store.mutate_selected_el(|x| x.align = TextAlignment::Left)
                            >
                                {ico_align_left()}
                            </button>
                            <button
                                class=move || {
                                    let idx = current_slide_idx.get();
                                    let on = deck.with(|d| d.slides.get(idx).and_then(|s| s.elements.iter().find(|e| e.id == s_ac)).is_some_and(|e| e.align == TextAlignment::Center));
                                    if on { "br-tool-btn active" } else { "br-tool-btn" }
                                }
                                title="Align Center"
                                on:mousedown=move |e| e.prevent_default()
                                on:click=move |_| store.mutate_selected_el(|x| x.align = TextAlignment::Center)
                            >
                                {ico_align_center()}
                            </button>
                            <button
                                class=move || {
                                    let idx = current_slide_idx.get();
                                    let on = deck.with(|d| d.slides.get(idx).and_then(|s| s.elements.iter().find(|e| e.id == s_ar)).is_some_and(|e| e.align == TextAlignment::Right));
                                    if on { "br-tool-btn active" } else { "br-tool-btn" }
                                }
                                title="Align Right"
                                on:mousedown=move |e| e.prevent_default()
                                on:click=move |_| store.mutate_selected_el(|x| x.align = TextAlignment::Right)
                            >
                                {ico_align_right()}
                            </button>

                            <span class="br-tool-sep"></span>

                            // Text Color Popover
                            <div class="br-popover-anchor">
                                <button
                                    class=move || if active_popover.get() == ActivePopover::TextColor { "br-tool-btn active" } else { "br-tool-btn" }
                                    title="Text color"
                                    on:mousedown=move |e| e.prevent_default()
                                    on:click=move |e| {
                                        e.stop_propagation();
                                        active_popover.update(|p| {
                                            *p = if *p == ActivePopover::TextColor { ActivePopover::None } else { ActivePopover::TextColor };
                                        });
                                    }
                                >
                                    <span>"A"</span>
                                    <span
                                        class="sw-color-dot-indicator"
                                        style=move || {
                                            let idx = current_slide_idx.get();
                                            let col = deck.with(|d| {
                                                let palette = theme_palette(d.theme);
                                                d.slides
                                                    .get(idx)
                                                    .and_then(|s| s.elements.iter().find(|e| e.id == s_tc))
                                                    .and_then(|e| e.text_color.clone())
                                                    .unwrap_or_else(|| palette.text_hex.to_string())
                                            });
                                            format!("background:{col};")
                                        }
                                    ></span>
                                </button>
                                <Show when=move || active_popover.get() == ActivePopover::TextColor>
                                    <div class="br-popover-backdrop" on:click=move |_| active_popover.set(ActivePopover::None) />
                                    <div class="br-popover sw-color-popover" on:click=move |e| e.stop_propagation()>
                                        <div class="sw-color-popover-head">
                                            <span>"Text Color"</span>
                                            <button
                                                class="sw-text-link"
                                                on:click=move |_| {
                                                    store.mutate_selected_el(|x| x.text_color = None);
                                                    active_popover.set(ActivePopover::None);
                                                }
                                            >
                                                "Auto"
                                            </button>
                                        </div>
                                        <div class="sw-swatches">
                                            {SWATCH_COLORS
                                                .iter()
                                                .map(|&(name, hex)| {
                                                    view! {
                                                        <button
                                                            class="sw-swatch"
                                                            title=name
                                                            style=format!("background:{hex};")
                                                            on:mousedown=move |e| e.prevent_default()
                                                            on:click=move |_| {
                                                                store.mutate_selected_el(|x| x.text_color = Some(hex.into()));
                                                                active_popover.set(ActivePopover::None);
                                                            }
                                                        ></button>
                                                    }
                                                })
                                                .collect_view()}
                                        </div>
                                    </div>
                                </Show>
                            </div>

                            // Fill Color Popover
                            <div class="br-popover-anchor">
                                <button
                                    class=move || if active_popover.get() == ActivePopover::FillColor { "br-tool-btn active" } else { "br-tool-btn" }
                                    title="Fill color"
                                    on:mousedown=move |e| e.prevent_default()
                                    on:click=move |e| {
                                        e.stop_propagation();
                                        active_popover.update(|p| {
                                            *p = if *p == ActivePopover::FillColor { ActivePopover::None } else { ActivePopover::FillColor };
                                        });
                                    }
                                >
                                    <span>"Fill"</span>
                                    <span
                                        class="sw-color-dot-indicator"
                                        style=move || {
                                            let idx = current_slide_idx.get();
                                            let col = deck.with(|d| {
                                                d.slides
                                                    .get(idx)
                                                    .and_then(|s| s.elements.iter().find(|e| e.id == s_fc))
                                                    .and_then(|e| e.fill_color.clone())
                                                    .unwrap_or_else(|| "transparent".to_string())
                                            });
                                            format!("background:{col};")
                                        }
                                    ></span>
                                </button>
                                <Show when=move || active_popover.get() == ActivePopover::FillColor>
                                    <div class="br-popover-backdrop" on:click=move |_| active_popover.set(ActivePopover::None) />
                                    <div class="br-popover sw-color-popover" on:click=move |e| e.stop_propagation()>
                                        <div class="sw-color-popover-head">
                                            <span>"Fill Color"</span>
                                            <button
                                                class="sw-text-link"
                                                on:click=move |_| {
                                                    store.mutate_selected_el(|x| x.fill_color = None);
                                                    active_popover.set(ActivePopover::None);
                                                }
                                            >
                                                "None"
                                            </button>
                                        </div>
                                        <div class="sw-swatches">
                                            {SWATCH_COLORS
                                                .iter()
                                                .map(|&(name, hex)| {
                                                    view! {
                                                        <button
                                                            class="sw-swatch"
                                                            title=name
                                                            style=format!("background:{hex};")
                                                            on:mousedown=move |e| e.prevent_default()
                                                            on:click=move |_| {
                                                                store.mutate_selected_el(|x| x.fill_color = Some(hex.into()));
                                                                active_popover.set(ActivePopover::None);
                                                            }
                                                        ></button>
                                                    }
                                                })
                                                .collect_view()}
                                        </div>
                                    </div>
                                </Show>
                            </div>

                            // Contextual Element-Specific Shortcuts
                            {match kind {
                                RichElementKind::Image => view! {
                                    <span class="br-tool-sep"></span>
                                    <button
                                        class="br-tool-btn"
                                        on:click=move |_| on_upload_image_for.run(s_up.clone())
                                    >
                                        "Replace Image..."
                                    </button>
                                }
                                .into_any(),
                                RichElementKind::Table => view! {
                                    <span class="br-tool-sep"></span>
                                    <button
                                        class="br-tool-btn"
                                        on:click=move |_| {
                                            store.mutate_selected_el(|x| {
                                                let cols = x.table_rows.first().map(|r| r.len()).unwrap_or(3).max(1);
                                                x.table_rows.push(vec![String::new(); cols]);
                                            });
                                        }
                                    >
                                        "+ Row"
                                    </button>
                                    <button
                                        class="br-tool-btn"
                                        on:click=move |_| {
                                            store.mutate_selected_el(|x| {
                                                for (ri, r) in x.table_rows.iter_mut().enumerate() {
                                                    r.push(if ri == 0 { format!("Column {}", r.len() + 1) } else { String::new() });
                                                }
                                            });
                                        }
                                    >
                                        "+ Col"
                                    </button>
                                }
                                .into_any(),
                                RichElementKind::BarChart => view! {
                                    <span class="br-tool-sep"></span>
                                    <button
                                        class="br-tool-btn"
                                        on:click=move |_| inspector_open.set(true)
                                    >
                                        "Edit Chart Data"
                                    </button>
                                }
                                .into_any(),
                                _ => view! { <span></span> }.into_any(),
                            }}

                            <span class="br-tool-sep"></span>

                            <button
                                class="br-tool-btn"
                                title="Duplicate (⌘D)"
                                on:click=move |_| {
                                    let idx = current_slide_idx.get_untracked();
                                    let sid = s_dup.clone();
                                    let mut new_sel = None;
                                    store.mutate_deck(|dk| {
                                        if let Some(sl) = dk.slides.get_mut(idx) {
                                            if let Some(orig) = sl.elements.iter().find(|e| e.id == sid).cloned() {
                                                let mut dup = orig;
                                                dup.id = new_id("el");
                                                dup.x = (dup.x + 20).min(880);
                                                dup.y = (dup.y + 20).min(480);
                                                new_sel = Some(dup.id.clone());
                                                sl.elements.push(dup);
                                            }
                                        }
                                    });
                                    if new_sel.is_some() {
                                        selected_el_id.set(new_sel);
                                    }
                                }
                            >
                                "Duplicate"
                            </button>
                            <button
                                class="br-tool-btn"
                                title="Delete (Backspace)"
                                on:click=move |_| {
                                    let idx = current_slide_idx.get_untracked();
                                    let sid = s_del.clone();
                                    store.mutate_deck(|dk| {
                                        if let Some(sl) = dk.slides.get_mut(idx) {
                                            sl.elements.retain(|x| x.id != sid);
                                        }
                                    });
                                    selected_el_id.set(None);
                                    editing_el_id.set(None);
                                }
                            >
                                "Delete"
                            </button>
                        }
                        .into_any()
                    } else {
                        view! {
                            <span class="sw-ctx-hint">
                                "Click text to edit · Drag elements to align · ⌘Z to undo"
                            </span>
                        }
                        .into_any()
                    }
                }}
            </div>

            <div class="sw-ctx-right">
                <span class="sw-ctx-hint">
                    {move || {
                        let p = theme_palette(deck.with(|d| d.theme));
                        p.name
                    }}
                </span>
            </div>
        </div>
    }
    .into_any()
}

fn render_filmstrip(store: SlidewaysStore, active_popover: RwSignal<ActivePopover>) -> AnyView {
    let deck = store.deck;
    let current_slide_idx = store.current_slide_idx;
    let selected_el_id = store.selected_el_id;
    let editing_el_id = store.editing_el_id;

    view! {
        <aside class="sw-filmstrip">
            <div class="sw-filmstrip-head">
                <span class="sw-section-title">
                    {move || {
                        let n = deck.with(|d| d.slides.len());
                        if n == 1 { "1 Slide".into() } else { format!("{n} Slides") }
                    }}
                </span>
                <button
                    class="br-tool-btn"
                    title="Add blank title & body slide"
                    on:click=move |_| {
                        active_popover.set(ActivePopover::None);
                        let new_slide = new_slide_from_preset(LayoutPreset::Bullets);
                        let insert_at = (current_slide_idx.get_untracked() + 1)
                            .min(deck.with_untracked(|d| d.slides.len()));
                        store.mutate_deck(|d| d.slides.insert(insert_at, new_slide));
                        current_slide_idx.set(insert_at);
                        selected_el_id.set(None);
                        editing_el_id.set(None);
                    }
                >
                    "+"
                </button>
            </div>

            <div class="sw-thumbs-list">
                {move || {
                    let d = deck.get();
                    let total = d.slides.len();
                    let active_idx = current_slide_idx.get().min(total.saturating_sub(1));
                    d.slides
                        .into_iter()
                        .enumerate()
                        .map(|(idx, sl)| {
                            let is_active = idx == active_idx;
                            let is_last = idx + 1 >= total;
                            let theme = d.theme;
                            view! {
                                <div
                                    class=if is_active { "sw-thumb-row active" } else { "sw-thumb-row" }
                                    on:click=move |_| {
                                        current_slide_idx.set(idx);
                                        selected_el_id.set(None);
                                        editing_el_id.set(None);
                                        store.typing_snapshot_taken.set(false);
                                    }
                                >
                                    <span class="sw-thumb-num">{idx + 1}</span>
                                    <div class="sw-thumb-main">
                                        <div class="sw-thumb-preview">
                                            <SlideCanvasView
                                                slide=sl
                                                theme=theme
                                                show_placeholders=true
                                            />
                                        </div>
                                        <div class="sw-thumb-actions">
                                            <button
                                                class="sw-mini-icon-btn"
                                                title="Move up"
                                                disabled=idx == 0
                                                on:click=move |e| {
                                                    e.stop_propagation();
                                                    if idx > 0 {
                                                        store.mutate_deck(|dk| dk.slides.swap(idx, idx - 1));
                                                        current_slide_idx.set(idx - 1);
                                                    }
                                                }
                                            >
                                                "↑"
                                            </button>
                                            <button
                                                class="sw-mini-icon-btn"
                                                title="Move down"
                                                disabled=is_last
                                                on:click=move |e| {
                                                    e.stop_propagation();
                                                    if idx + 1 < total {
                                                        store.mutate_deck(|dk| dk.slides.swap(idx, idx + 1));
                                                        current_slide_idx.set(idx + 1);
                                                    }
                                                }
                                            >
                                                "↓"
                                            </button>
                                            <button
                                                class="sw-mini-icon-btn"
                                                title="Duplicate slide"
                                                on:click=move |e| {
                                                    e.stop_propagation();
                                                    store.mutate_deck(|dk| {
                                                        if let Some(orig) = dk.slides.get(idx).cloned() {
                                                            let mut dup = orig;
                                                            dup.id = new_id("sl");
                                                            for el in &mut dup.elements {
                                                                el.id = new_id("el");
                                                            }
                                                            dk.slides.insert(idx + 1, dup);
                                                        }
                                                    });
                                                    current_slide_idx.set(idx + 1);
                                                    selected_el_id.set(None);
                                                }
                                            >
                                                {ico_copy_sm()}
                                            </button>
                                            <button
                                                class="sw-mini-icon-btn"
                                                title="Delete slide"
                                                disabled=total <= 1
                                                on:click=move |e| {
                                                    e.stop_propagation();
                                                    if total <= 1 {
                                                        return;
                                                    }
                                                    store.mutate_deck(|dk| {
                                                        if idx < dk.slides.len() {
                                                            dk.slides.remove(idx);
                                                        }
                                                    });
                                                    let next = idx.min(total - 2);
                                                    current_slide_idx.set(next);
                                                    selected_el_id.set(None);
                                                    editing_el_id.set(None);
                                                }
                                            >
                                                "×"
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            }
                        })
                        .collect_view()
                }}
            </div>
        </aside>
    }
    .into_any()
}

fn render_stage_element(
    store: SlidewaysStore,
    el_id: String,
    drag_mode: RwSignal<Option<DragMode>>,
    on_upload_image_for: Callback<String>,
) -> impl IntoView {
    let deck = store.deck;
    let current_slide_idx = store.current_slide_idx;
    let selected_el_id = store.selected_el_id;
    let editing_el_id = store.editing_el_id;

    let id_cls = el_id.clone();
    let id_style = el_id.clone();
    let id_click = el_id.clone();
    let id_down = el_id.clone();
    let id_dbl = el_id.clone();
    let id_body = el_id.clone();
    let id_sel = el_id.clone();
    let id_handles = el_id.clone();

    let is_editing_this = Memo::new(move |_| editing_el_id.get().as_deref() == Some(id_body.as_str()));
    let is_selected_this = Memo::new(move |_| selected_el_id.get().as_deref() == Some(id_sel.as_str()));

    let start_resize = move |corner: ResizeCorner, e: web_sys::PointerEvent, id: String| {
        e.stop_propagation();
        e.prevent_default();
        let idx = current_slide_idx.get_untracked();
        let snapshot = deck.get_untracked();
        let dims = snapshot
            .slides
            .get(idx)
            .and_then(|s| s.elements.iter().find(|x| x.id == id))
            .map(|x| (x.x, x.y, x.w, x.h));
        if let Some((orig_x, orig_y, orig_w, orig_h)) = dims {
            drag_mode.set(Some(DragMode::Resize {
                el_id: id,
                corner,
                start_x: e.client_x() as f64,
                start_y: e.client_y() as f64,
                orig_x,
                orig_y,
                orig_w,
                orig_h,
                moved: false,
                pre_drag_snapshot: snapshot,
            }));
        }
    };

    view! {
        <div
            class=move || {
                let sel = selected_el_id.get().as_deref() == Some(id_cls.as_str());
                let ed = editing_el_id.get().as_deref() == Some(id_cls.as_str());
                let idx = current_slide_idx.get();
                let is_ph = deck.with(|d| {
                    d.slides
                        .get(idx)
                        .and_then(|s| s.elements.iter().find(|e| e.id == id_cls))
                        .is_some_and(|e| {
                            e.content.trim().is_empty()
                                && matches!(
                                    e.effective_kind(),
                                    RichElementKind::Heading
                                        | RichElementKind::Text
                                        | RichElementKind::BulletList
                                        | RichElementKind::MetricCard
                                )
                        })
                });
                match (sel, ed, is_ph) {
                    (_, true, _) => "sw-el-box sw-el-interactive selected editing",
                    (true, false, true) => "sw-el-box sw-el-interactive selected is-placeholder",
                    (true, false, false) => "sw-el-box sw-el-interactive selected",
                    (false, false, true) => "sw-el-box sw-el-interactive is-placeholder",
                    (false, false, false) => "sw-el-box sw-el-interactive",
                }
            }
            style=move || {
                let idx = current_slide_idx.get();
                deck.with(|d| {
                    let palette = theme_palette(d.theme);
                    let safe_idx = idx.min(d.slides.len().saturating_sub(1));
                    d.slides
                        .get(safe_idx)
                        .and_then(|s| s.elements.iter().find(|e| e.id == id_style))
                        .map(|e| element_box_style(e, palette.text_hex))
                        .unwrap_or_default()
                })
            }
            on:click=move |e: ev::MouseEvent| {
                e.stop_propagation();
                #[cfg(target_arch = "wasm32")]
                if editing_el_id.get_untracked().as_deref() == Some(id_click.as_str()) {
                    if let Some(cur) = e
                        .current_target()
                        .and_then(|t| t.dyn_into::<web_sys::Element>().ok())
                    {
                        if let Ok(Some(ta)) = cur.query_selector("textarea.sw-inline-editor") {
                            if let Ok(html_ta) = ta.dyn_into::<web_sys::HtmlElement>() {
                                let _ = html_ta.focus();
                            }
                        }
                    }
                }
                #[cfg(not(target_arch = "wasm32"))]
                let _ = &id_click;
            }
            on:pointerdown=move |e: web_sys::PointerEvent| {
                if e.button() != 0 {
                    return;
                }
                e.stop_propagation();
                if editing_el_id.get_untracked().as_deref() == Some(id_down.as_str()) {
                    return;
                }
                let was_selected = selected_el_id.get_untracked().as_deref() == Some(id_down.as_str());
                let idx = current_slide_idx.get_untracked();
                let snapshot = deck.get_untracked();
                let info = snapshot
                    .slides
                    .get(idx)
                    .and_then(|s| s.elements.iter().find(|x| x.id == id_down))
                    .map(|x| (x.x, x.y, x.content.trim().is_empty(), x.effective_kind()));

                selected_el_id.set(Some(id_down.clone()));
                editing_el_id.set(None);
                store.typing_snapshot_taken.set(false);

                if let Some((orig_x, orig_y, is_empty, kind)) = info {
                    let is_text_placeholder = is_empty
                        && matches!(
                            kind,
                            RichElementKind::Heading
                                | RichElementKind::Text
                                | RichElementKind::BulletList
                                | RichElementKind::MetricCard
                        );
                    let enter_edit_on_click =
                        is_text_placeholder || (was_selected && kind.is_text_editable());
                    drag_mode.set(Some(DragMode::Move {
                        el_id: id_down.clone(),
                        start_x: e.client_x() as f64,
                        start_y: e.client_y() as f64,
                        orig_x,
                        orig_y,
                        enter_edit_on_click,
                        moved: false,
                        pre_drag_snapshot: snapshot,
                    }));
                }
            }
            on:dblclick=move |e| {
                e.stop_propagation();
                selected_el_id.set(Some(id_dbl.clone()));
                let idx = current_slide_idx.get_untracked();
                let editable = deck.with_untracked(|d| {
                    d.slides
                        .get(idx)
                        .and_then(|s| s.elements.iter().find(|x| x.id == id_dbl))
                        .is_some_and(|x| x.effective_kind().is_text_editable())
                });
                if editable {
                    store.typing_snapshot_taken.set(false);
                    editing_el_id.set(Some(id_dbl.clone()));
                }
            }
        >
            {
                let id_vis = el_id.clone();
                let id_ed = el_id.clone();
                let id_tbl = el_id.clone();
                let id_img = el_id.clone();
                move || {
                    if is_editing_this.get() {
                        return view! {
                            <InlineTextEditor store=store el_id=id_ed.clone() />
                        }
                        .into_any();
                    }

                    // Interactive inline Table cells when Table is selected!
                    let idx = current_slide_idx.get();
                    let kind_opt = deck.with(|d| {
                        d.slides
                            .get(idx)
                            .and_then(|s| s.elements.iter().find(|x| x.id == id_vis))
                            .map(|x| (x.effective_kind(), x.image_url.trim().is_empty()))
                    });

                    if let Some((RichElementKind::Table, _)) = kind_opt {
                        if is_selected_this.get() {
                            return render_editable_table(store, id_tbl.clone());
                        }
                    }

                    let id_r = id_vis.clone();
                    let id_up = id_img.clone();
                    let show_img_upload_btn =
                        matches!(kind_opt, Some((RichElementKind::Image, true)));

                    view! {
                        {move || {
                            let idx = current_slide_idx.get();
                            deck.with(|d| {
                                let palette = theme_palette(d.theme);
                                let safe_idx = idx.min(d.slides.len().saturating_sub(1));
                                let Some(sl) = d.slides.get(safe_idx) else {
                                    return view! { <div></div> }.into_any();
                                };
                                let accent = sl
                                    .accent_override
                                    .as_deref()
                                    .unwrap_or(palette.accent_hex);
                                if let Some(el) = sl.elements.iter().find(|x| x.id == id_r) {
                                    if show_img_upload_btn {
                                        let style = format!(
                                            "background:{};border:1.5px dashed {};color:{};",
                                            palette.surface_css, palette.border_css, palette.muted_hex
                                        );
                                        let target_id = id_up.clone();
                                        view! {
                                            <div class="sw-el-img-empty" style=style>
                                                <svg class="sw-el-img-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                                                    <rect x="3" y="4" width="18" height="16" rx="2.5"/>
                                                    <circle cx="8.5" cy="9" r="1.5"/>
                                                    <path d="m4 17 5-4.5 3.8 3.4 2.7-2.4L20 17"/>
                                                </svg>
                                                <button
                                                    class="sw-el-img-upload-btn"
                                                    on:pointerdown=move |e| e.stop_propagation()
                                                    on:click=move |e| {
                                                        e.stop_propagation();
                                                        on_upload_image_for.run(target_id.clone());
                                                    }
                                                >
                                                    "Upload image..."
                                                </button>
                                            </div>
                                        }
                                        .into_any()
                                    } else {
                                        render_element_body(
                                            el,
                                            accent,
                                            palette.surface_css,
                                            palette.border_css,
                                            palette.text_hex,
                                            palette.muted_hex,
                                            true,
                                        )
                                    }
                                } else {
                                    view! { <div></div> }.into_any()
                                }
                            })
                        }}
                    }
                    .into_any()
                }
            }

            // 4 Crisp Corner Resize Handles when Selected
            {move || {
                if !is_selected_this.get() {
                    return None;
                }
                let h_nw = id_handles.clone();
                let h_ne = id_handles.clone();
                let h_sw = id_handles.clone();
                let h_se = id_handles.clone();
                Some(view! {
                    <div
                        class="sw-handle sw-handle-nw"
                        title="Resize"
                        on:click=move |e| e.stop_propagation()
                        on:pointerdown=move |e| start_resize(ResizeCorner::Nw, e, h_nw.clone())
                    ></div>
                    <div
                        class="sw-handle sw-handle-ne"
                        title="Resize"
                        on:click=move |e| e.stop_propagation()
                        on:pointerdown=move |e| start_resize(ResizeCorner::Ne, e, h_ne.clone())
                    ></div>
                    <div
                        class="sw-handle sw-handle-sw"
                        title="Resize"
                        on:click=move |e| e.stop_propagation()
                        on:pointerdown=move |e| start_resize(ResizeCorner::Sw, e, h_sw.clone())
                    ></div>
                    <div
                        class="sw-handle sw-handle-se"
                        title="Resize"
                        on:click=move |e| e.stop_propagation()
                        on:pointerdown=move |e| start_resize(ResizeCorner::Se, e, h_se.clone())
                    ></div>
                })
            }}
        </div>
    }
}

/// Auto-focusing direct on-canvas text editor matching exact slide typography.
#[component]
fn InlineTextEditor(store: SlidewaysStore, el_id: String) -> impl IntoView {
    let ta_ref = NodeRef::<html::Textarea>::new();
    let deck = store.deck;
    let current_slide_idx = store.current_slide_idx;
    let editing_el_id = store.editing_el_id;
    let id_focus = el_id.clone();

    Effect::new(move |_| {
        if let Some(ta) = ta_ref.get() {
            let _ = ta.focus();
            let expected = id_focus.clone();
            request_animation_frame(move || {
                if editing_el_id.try_get_untracked().flatten().as_deref()
                    == Some(expected.as_str())
                {
                    if let Some(ta2) = ta_ref.get_untracked() {
                        let _ = ta2.focus();
                    }
                }
            });
        }
    });

    let id_val = el_id.clone();
    let id_ph = el_id.clone();
    let id_in = el_id;

    let placeholder_str = deck.with_untracked(|d| {
        let idx = current_slide_idx.get_untracked();
        d.slides
            .get(idx)
            .and_then(|s| s.elements.iter().find(|x| x.id == id_ph))
            .map(|x| x.effective_placeholder().to_string())
            .unwrap_or_default()
    });

    view! {
        <textarea
            node_ref=ta_ref
            class="sw-inline-editor"
            placeholder=placeholder_str
            prop:value=move || {
                let idx = current_slide_idx.get();
                deck.with(|d| {
                    d.slides
                        .get(idx)
                        .and_then(|s| s.elements.iter().find(|x| x.id == id_val))
                        .map(|x| x.content.clone())
                        .unwrap_or_default()
                })
            }
            on:pointerdown=move |e| e.stop_propagation()
            on:click=move |e| e.stop_propagation()
            on:input=move |ev| {
                let next_text = event_target_value(&ev);
                let idx = current_slide_idx.get_untracked();
                let target = id_in.clone();
                store.mutate_deck_typing(|dk| {
                    if let Some(sl) = dk.slides.get_mut(idx) {
                        if let Some(item) = sl.elements.iter_mut().find(|x| x.id == target) {
                            item.content = next_text;
                        }
                    }
                });
            }
            on:blur=move |_| {
                store.typing_snapshot_taken.set(false);
            }
        ></textarea>
    }
}

/// Direct inline editable table rendered on the canvas when selected.
fn render_editable_table(store: SlidewaysStore, el_id: String) -> AnyView {
    let deck = store.deck;
    let current_slide_idx = store.current_slide_idx;
    let id_dims = el_id.clone();
    let id_cells = el_id;

    let dims = Memo::new(move |_| {
        let idx = current_slide_idx.get();
        deck.with(|d| {
            d.slides
                .get(idx)
                .and_then(|s| s.elements.iter().find(|e| e.id == id_dims))
                .map(|e| (e.table_rows.len(), e.table_rows.first().map(|r| r.len()).unwrap_or(0)))
                .unwrap_or((0, 0))
        })
    });

    view! {
        <div
            class="sw-el-table-wrap"
            style="background:var(--sl-surface);border:1px solid var(--sl-border);"
        >
            <table class="sw-el-table">
                <tbody>
                    <For
                        each=move || 0..dims.get().0
                        key=|r| *r
                        children=move |ri| {
                            let id_r = id_cells.clone();
                            view! {
                                <tr>
                                    <For
                                        each=move || 0..dims.get().1
                                        key=|c| *c
                                        children=move |ci| {
                                            let id_c = id_r.clone();
                                            let id_in = id_r.clone();
                                            let input_el = view! {
                                                <input
                                                    type="text"
                                                    class="sw-el-table-input"
                                                    prop:value=move || {
                                                        let idx = current_slide_idx.get();
                                                        deck.with(|d| {
                                                            d.slides
                                                                .get(idx)
                                                                .and_then(|s| s.elements.iter().find(|e| e.id == id_c))
                                                                .and_then(|e| e.table_rows.get(ri))
                                                                .and_then(|row| row.get(ci))
                                                                .cloned()
                                                                .unwrap_or_default()
                                                        })
                                                    }
                                                    on:pointerdown=move |e| e.stop_propagation()
                                                    on:click=move |e| e.stop_propagation()
                                                    on:input=move |ev| {
                                                        let v = event_target_value(&ev);
                                                        let idx = current_slide_idx.get_untracked();
                                                        let target = id_in.clone();
                                                        store.mutate_deck_typing(|dk| {
                                                            if let Some(sl) = dk.slides.get_mut(idx) {
                                                                if let Some(el) = sl.elements.iter_mut().find(|e| e.id == target) {
                                                                    if let Some(row) = el.table_rows.get_mut(ri) {
                                                                        if let Some(cell) = row.get_mut(ci) {
                                                                            *cell = v;
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                        });
                                                    }
                                                    on:blur=move |_| store.typing_snapshot_taken.set(false)
                                                />
                                            };
                                            if ri == 0 {
                                                view! { <th>{input_el}</th> }.into_any()
                                            } else {
                                                view! { <td>{input_el}</td> }.into_any()
                                            }
                                        }
                                    />
                                </tr>
                            }
                        }
                    />
                </tbody>
            </table>
        </div>
    }
    .into_any()
}

fn is_text_input_target(e: &web_sys::KeyboardEvent) -> bool {
    if let Some(target) = e.target() {
        if let Ok(el) = target.dyn_into::<web_sys::Element>() {
            let tag = el.tag_name().to_ascii_uppercase();
            if matches!(tag.as_str(), "INPUT" | "TEXTAREA" | "SELECT") {
                return true;
            }
            if el.get_attribute("contenteditable").as_deref() == Some("true") {
                return true;
            }
        }
    }
    false
}

fn sanitize_name(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_');
    if trimmed.is_empty() {
        "presentation".into()
    } else {
        trimmed.to_string()
    }
}

// Crisp Minimal SVG Icons (Apple SF Symbols / Lucide aesthetic)

fn ico_plus_slide() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="3" width="12" height="10" rx="1.8"/>
            <line x1="8" y1="5.8" x2="8" y2="10.2"/>
            <line x1="5.8" y1="8" x2="10.2" y2="8"/>
        </svg>
    }
}

fn ico_text() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3.5 4h9"/>
            <path d="M8 4v8.5"/>
            <path d="M6 12.5h4"/>
        </svg>
    }
}

fn ico_shape() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2.2" y="5.5" width="7.3" height="7.3" rx="1.5"/>
            <circle cx="10.6" cy="5.4" r="3.1"/>
        </svg>
    }
}

fn ico_image() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="3" width="12" height="10" rx="1.8"/>
            <circle cx="5.8" cy="6.4" r="1.1"/>
            <path d="M2.5 11.2 6 8.2l2.6 2.3 2-1.7 2.9 2.6"/>
        </svg>
    }
}

fn ico_table() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="3" width="12" height="10" rx="1.5"/>
            <line x1="2" y1="6.5" x2="14" y2="6.5"/>
            <line x1="2" y1="10" x2="14" y2="10"/>
            <line x1="6.5" y1="3" x2="6.5" y2="13"/>
            <line x1="10.5" y1="3" x2="10.5" y2="13"/>
        </svg>
    }
}

fn ico_chart() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2.5 13h11"/>
            <rect x="3.5" y="7.8" width="2.2" height="5.2" rx="0.5"/>
            <rect x="6.9" y="4.8" width="2.2" height="8.2" rx="0.5"/>
            <rect x="10.3" y="2.8" width="2.2" height="10.2" rx="0.5"/>
        </svg>
    }
}

fn ico_format() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="2.5" width="12" height="11" rx="1.8"/>
            <line x1="9.5" y1="2.5" x2="9.5" y2="13.5"/>
        </svg>
    }
}

fn ico_play() -> impl IntoView {
    view! {
        <svg class="sw-ico-sm" viewBox="0 0 12 12" fill="currentColor">
            <polygon points="2.5,1.5 10.5,6 2.5,10.5"/>
        </svg>
    }
}

fn ico_undo() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3.5 6.5h6.2a3.3 3.3 0 1 1 0 6.6H7"/>
            <polyline points="6 4 3.5 6.5 6 9"/>
        </svg>
    }
}

fn ico_redo() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12.5 6.5H6.3a3.3 3.3 0 1 0 0 6.6H9"/>
            <polyline points="10 4 12.5 6.5 10 9"/>
        </svg>
    }
}

fn ico_align_left() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <line x1="2.5" y1="4" x2="13.5" y2="4"/>
            <line x1="2.5" y1="8" x2="10.5" y2="8"/>
            <line x1="2.5" y1="12" x2="12" y2="12"/>
        </svg>
    }
}

fn ico_align_center() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <line x1="2.5" y1="4" x2="13.5" y2="4"/>
            <line x1="4" y1="8" x2="12" y2="8"/>
            <line x1="3" y1="12" x2="13" y2="12"/>
        </svg>
    }
}

fn ico_align_right() -> impl IntoView {
    view! {
        <svg class="sw-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <line x1="2.5" y1="4" x2="13.5" y2="4"/>
            <line x1="5.5" y1="8" x2="13.5" y2="8"/>
            <line x1="4" y1="12" x2="13.5" y2="12"/>
        </svg>
    }
}

fn ico_copy_sm() -> impl IntoView {
    view! {
        <svg class="sw-ico-sm" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="5.5" y="5.5" width="8" height="8" rx="1.4"/>
            <path d="M10.5 5.5V3.9A1.4 1.4 0 0 0 9.1 2.5H3.9A1.4 1.4 0 0 0 2.5 3.9v5.2a1.4 1.4 0 0 0 1.4 1.4h1.6"/>
        </svg>
    }
}
