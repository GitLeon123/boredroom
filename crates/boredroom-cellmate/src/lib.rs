//! Cellmate — Real-Work Spreadsheets for Boredroom ("You're doing time with these cells anyway.").

pub mod charts;
pub mod grid;
pub mod header;
pub mod model;
pub mod panels;
pub mod state;
pub mod styles;
pub mod toolbar;

use boredroom_core::{AppId, CrossAppEvent};
use boredroom_storage::WorkspaceContext;
use leptos::ev;
use leptos::prelude::*;
use wasm_bindgen::JsCast;

use crate::grid::{ContextMenuOverlay, SpreadsheetGrid};
use crate::header::CellmateHeader;
use crate::panels::{ChartsDrawer, MacrosDrawer, SheetFooter};
use crate::state::{CellmateState, SidePanel};
use crate::styles::CELLMATE_STYLES;
use crate::toolbar::{CellmateToolbar, FilterAndCondStrip, FormulaBar};

#[component]
pub fn CellmateApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let state = CellmateState::init(ctx);

    // Sync active_file_id changes (guarded strictly to AppId::Cellmate so cross-app handoffs never clobber!)
    Effect::new(move |_| {
        if ctx.active_app.get_untracked() != AppId::Cellmate {
            return;
        }
        if let Some(active_id) = ctx.active_file_id.get() {
            if active_id != state.file_id.get_untracked() {
                state.load_file_by_id(active_id);
            }
        }
    });

    // Listen for CrossAppEvent::MacroTriggered or global Automation Studio toggle
    Effect::new(move |_| {
        if let Some(handoff) = ctx.last_handoff.get() {
            if let CrossAppEvent::MacroTriggered { script, .. } = handoff.event {
                if ctx.active_app.get_untracked() == AppId::Cellmate {
                    if !script.trim().is_empty() {
                        state.macro_script.set(script);
                    }
                    state.side_panel.set(SidePanel::Macros);
                }
            }
        }
    });

    Effect::new(move |_| {
        if ctx.power_tools_open.get() && ctx.active_app.get_untracked() == AppId::Cellmate {
            state.side_panel.set(SidePanel::Macros);
        }
    });

    // Sync formula bar draft whenever selection or workbook changes while not actively editing
    Effect::new(move |_| {
        let sel = state.selection.get();
        let wb = state.workbook.get();
        if !state.editing.get_untracked() {
            let raw = wb
                .sheets
                .get(wb.active_sheet)
                .and_then(|s| s.cells.get(&sel.anchor.to_a1()))
                .map(|c| c.raw.clone())
                .unwrap_or_default();
            let len = raw.len();
            state.edit_draft.set(raw);
            state.edit_cursor.set(len);
        }
    });

    // Focus the grid on initial mount so cell A1 is immediately ready to type
    Effect::new(move |_| {
        let _ = state.grid_ref.get();
        state.focus_grid();
    });

    // Global mousemove listener for smooth column & row resizing (cleaned up via on_cleanup!)
    let move_handle = window_event_listener(ev::mousemove, move |ev: ev::MouseEvent| {
        if let Some((col_idx, start_x, start_w, pushed_undo)) = state.resizing_col.get_untracked() {
            let delta = ev.client_x() - start_x;
            let next_w = (start_w as i32 + delta).clamp(56, 480) as u32;
            if next_w != start_w && !pushed_undo {
                state.push_undo();
                state
                    .resizing_col
                    .set(Some((col_idx, start_x, start_w, true)));
            }
            state.workbook.update(|wb| {
                let idx = wb.active_sheet.min(wb.sheets.len().saturating_sub(1));
                if let Some(sheet) = wb.sheets.get_mut(idx) {
                    sheet.col_widths.insert(col_idx, next_w);
                }
            });
        }
        if let Some((row_idx, start_y, start_h)) = state.resizing_row.get_untracked() {
            let delta = ev.client_y() - start_y;
            let next_h = (start_h as i32 + delta).clamp(22, 240) as u32;
            let sheet_idx = state
                .workbook
                .with_untracked(|w| w.active_sheet.min(w.sheets.len().saturating_sub(1)));
            state.row_heights.update(|m| {
                m.insert((sheet_idx, row_idx), next_h);
            });
        }
    });
    on_cleanup(move || move_handle.remove());

    // Global mouseup listener to cleanly terminate drags, fill-handle drags, formula picking & resizes
    let up_handle = window_event_listener(ev::mouseup, move |_| {
        state.is_dragging.set(false);
        if state.formula_pick.with_untracked(|p| p.as_ref().is_some_and(|x| x.dragging)) {
            state.formula_pick.update(|p| {
                if let Some(pick) = p.as_mut() {
                    pick.dragging = false;
                }
            });
        }
        if state.fill_drag.with_untracked(|f| f.is_some()) {
            state.complete_fill_drag();
        }
        if state.resizing_col.get_untracked().is_some() {
            state.resizing_col.set(None);
            let wb = state.workbook.get_untracked();
            state.persist_workbook(&wb, None);
        }
        if state.resizing_row.get_untracked().is_some() {
            state.resizing_row.set(None);
        }
    });
    on_cleanup(move || up_handle.remove());

    // Global keydown listener for Undo/Redo even after clicking toolbar buttons (cleaned up via on_cleanup!)
    let key_handle = window_event_listener(ev::keydown, move |ev: ev::KeyboardEvent| {
        if ctx.active_app.get_untracked() != AppId::Cellmate {
            return;
        }
        if ev.key() == "Escape" {
            state.close_all_popups();
            return;
        }
        if is_text_input_target(ev.target()) || state.editing.get_untracked() {
            return;
        }
        if ctx.command_palette_open.get_untracked()
            || ctx.settings_open.get_untracked()
            || ctx.shortcuts_open.get_untracked()
            || ctx.quick_capture_open.get_untracked()
        {
            return;
        }
        let ctrl = ev.ctrl_key() || ev.meta_key();
        if !ctrl || ev.alt_key() {
            return;
        }
        match ev.key().to_ascii_lowercase().as_str() {
            "z" => {
                ev.prevent_default();
                if ev.shift_key() {
                    state.redo();
                } else {
                    state.undo();
                }
            }
            "y" => {
                ev.prevent_default();
                state.redo();
            }
            _ => {}
        }
    });
    on_cleanup(move || key_handle.remove());

    // Real system `paste` event listener for multi-row/column Excel, Google Sheets & webpage TSV paste!
    install_window_paste_listener(state);

    view! {
        <style>{CELLMATE_STYLES}</style>
        <div class="cm-root">
            <CellmateHeader state=state />
            <CellmateToolbar state=state />
            <FilterAndCondStrip state=state />
            <FormulaBar state=state />

            <div class="cm-body">
                <SpreadsheetGrid state=state />
                <ChartsDrawer state=state />
                <MacrosDrawer state=state />
            </div>

            <SheetFooter state=state />
            <ContextMenuOverlay state=state />
        </div>
    }
}

fn is_text_input_target(target_opt: Option<web_sys::EventTarget>) -> bool {
    let Some(target) = target_opt else {
        return false;
    };
    let Ok(el) = target.dyn_into::<web_sys::Element>() else {
        return false;
    };
    let tag = el.tag_name().to_ascii_uppercase();
    if matches!(tag.as_str(), "INPUT" | "TEXTAREA" | "SELECT") {
        return true;
    }
    el.get_attribute("contenteditable")
        .is_some_and(|v| v != "false")
}

#[cfg(target_arch = "wasm32")]
fn install_window_paste_listener(state: CellmateState) {
    use wasm_bindgen::closure::Closure;
    use wasm_bindgen::JsValue;

    let Some(window) = web_sys::window() else {
        return;
    };
    let cb = Closure::<dyn FnMut(web_sys::Event)>::new(move |ev: web_sys::Event| {
        if state.ctx.active_app.get_untracked() != AppId::Cellmate {
            return;
        }
        if state.editing.get_untracked() || is_text_input_target(ev.target()) {
            return;
        }
        if state.ctx.command_palette_open.get_untracked()
            || state.ctx.settings_open.get_untracked()
            || state.ctx.shortcuts_open.get_untracked()
            || state.ctx.quick_capture_open.get_untracked()
        {
            return;
        }

        let clipboard_text = js_sys::Reflect::get(&ev, &JsValue::from_str("clipboardData"))
            .ok()
            .and_then(|v| v.dyn_into::<web_sys::DataTransfer>().ok())
            .and_then(|dt| dt.get_data("text/plain").ok());

        if let Some(text) = clipboard_text {
            ev.prevent_default();
            state.paste_external_or_internal(Some(&text));
        } else if state.clipboard.with_untracked(|c| c.is_some()) {
            ev.prevent_default();
            state.paste_external_or_internal(None);
        }
    });

    let _ = window.add_event_listener_with_callback("paste", cb.as_ref().unchecked_ref());
    let guard = StoredValue::new_local(Some((window, cb)));
    on_cleanup(move || {
        if let Some((win, closure)) = guard.write_value().take() {
            let _ =
                win.remove_event_listener_with_callback("paste", closure.as_ref().unchecked_ref());
            drop(closure);
        }
    });
}

#[cfg(not(target_arch = "wasm32"))]
fn install_window_paste_listener(_state: CellmateState) {}
