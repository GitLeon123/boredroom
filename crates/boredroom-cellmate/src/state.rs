use boredroom_core::{
    AppId, CellStyle, CellmateWorkbook, CrossAppEvent, SpreadsheetSheet, ToastLevel,
};
use boredroom_formulas::{CellCoord, FormulaEngine};
use boredroom_macros::{
    builtin_starter_macros, run_script, MacroAction, MacroRecorder,
};
use boredroom_pdf::{generate_spreadsheet_pdf, pdf_to_base64};
use boredroom_storage::{copy_text_to_clipboard, trigger_download_bytes, WorkspaceContext};
use leptos::prelude::*;
use std::collections::BTreeMap;
use std::sync::Arc;

use crate::model::{
    apply_macro_actions, apply_style_to_selection, auto_close_formula_parens,
    auto_fit_column_width, blank_workbook, build_formula_engine, can_point_select_formula_ref,
    clear_selection_formatting, clear_selection_values, clipboard_to_tsv, copy_selection,
    ensure_min_grid_size, insert_or_replace_formula_ref, paste_clipboard_into_selection,
    paste_tsv_at, resolve_merge_anchor, set_cell_raw, sheet_to_csv, sheet_to_pdf_table,
    smart_fill_range, toggle_merge_selection, ClipboardBlock, ConditionalRule, FillDragState,
    FormulaPickState, Selection, UndoEntry, DEFAULT_ROW_HEIGHT, MAX_UNDO_HISTORY,
};

#[derive(Clone)]
pub struct EngineSnapshot {
    pub rev: u64,
    pub engine: Arc<FormulaEngine>,
}

impl PartialEq for EngineSnapshot {
    fn eq(&self, other: &Self) -> bool {
        self.rev == other.rev
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SidePanel {
    None,
    Charts,
    Macros,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HeaderMenu {
    None,
    File,
    Insert,
    Data,
    Tools,
    Export,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolbarPopover {
    None,
    TextColor,
    FillColor,
    Borders,
    SortFilter,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ContextTarget {
    Cell(CellCoord),
    Row(usize),
    Col(usize),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ContextMenuState {
    pub x: i32,
    pub y: i32,
    pub target: ContextTarget,
}

/// Shared `Copy` reactive state & command controller for Cellmate.
#[derive(Clone, Copy)]
pub struct CellmateState {
    pub ctx: WorkspaceContext,
    pub file_id: RwSignal<String>,
    pub workbook: RwSignal<CellmateWorkbook>,
    pub engine_memo: Memo<EngineSnapshot>,

    // Selection & direct editing
    pub selection: RwSignal<Selection>,
    pub tab_origin_col: RwSignal<Option<usize>>,
    pub editing: RwSignal<bool>,
    pub edit_draft: RwSignal<String>,
    pub edit_cursor: RwSignal<usize>,
    pub active_editor_is_bar: RwSignal<bool>,
    pub formula_pick: RwSignal<Option<FormulaPickState>>,
    pub ac_index: RwSignal<usize>,

    // Pointer drags & resize
    pub is_dragging: RwSignal<bool>,
    pub fill_drag: RwSignal<Option<FillDragState>>,
    pub resizing_col: RwSignal<Option<(usize, i32, u32, bool)>>,
    pub resizing_row: RwSignal<Option<(usize, i32, u32)>>,
    pub row_heights: RwSignal<BTreeMap<(usize, usize), u32>>,

    // Clipboard & Undo/Redo
    pub clipboard: RwSignal<Option<ClipboardBlock>>,
    pub last_copied_tsv: RwSignal<String>,
    pub copied_range: RwSignal<Option<Selection>>,
    pub undo_stack: RwSignal<Vec<UndoEntry>>,
    pub redo_stack: RwSignal<Vec<UndoEntry>>,

    // View controls, menus & side drawers
    pub freeze_header: RwSignal<bool>,
    pub filter_text: RwSignal<String>,
    pub filter_bar_open: RwSignal<bool>,
    pub cond_bar_open: RwSignal<bool>,
    pub side_panel: RwSignal<SidePanel>,
    pub open_menu: RwSignal<HeaderMenu>,
    pub toolbar_popover: RwSignal<ToolbarPopover>,
    pub context_menu: RwSignal<Option<ContextMenuState>>,
    pub renaming_sheet: RwSignal<Option<String>>,

    // Conditional formatting & Macros
    pub cond_rules: RwSignal<Vec<ConditionalRule>>,
    pub cond_threshold: RwSignal<String>,
    pub cond_bg: RwSignal<String>,
    pub recorder: RwSignal<MacroRecorder>,
    pub macro_script: RwSignal<String>,
    pub macro_trace: RwSignal<Vec<String>>,
    pub macro_error: RwSignal<Option<String>>,

    // DOM refs
    pub grid_ref: NodeRef<leptos::html::Div>,
    pub inline_input_ref: NodeRef<leptos::html::Input>,
    pub formula_input_ref: NodeRef<leptos::html::Input>,
    pub csv_input_ref: NodeRef<leptos::html::Input>,
}

impl CellmateState {
    pub fn init(ctx: WorkspaceContext) -> Self {
        let rec = ctx.ensure_active_file_for_app(AppId::Cellmate);
        let mut wb: CellmateWorkbook = ctx
            .drive
            .with_untracked(|d| d.load_json_file(&rec.id))
            .unwrap_or_else(|| blank_workbook(rec.display_name()));
        if wb.title.trim().is_empty() {
            wb.title = rec.display_name();
        }
        if wb.sheets.is_empty() {
            wb.sheets.push(SpreadsheetSheet::default());
        }
        for s in &mut wb.sheets {
            ensure_min_grid_size(s);
        }
        wb.active_sheet = wb.active_sheet.min(wb.sheets.len() - 1);

        let has_data = wb.sheets.get(wb.active_sheet).is_some_and(|s| !s.cells.is_empty());

        let file_id = RwSignal::new(rec.id);
        let workbook = RwSignal::new(wb);
        let engine_memo = Memo::new(move |prev: Option<&EngineSnapshot>| {
            let wb = workbook.get();
            let (eng, _report) = build_formula_engine(&wb);
            EngineSnapshot {
                rev: prev.map_or(1, |p| p.rev + 1),
                engine: Arc::new(eng),
            }
        });

        let default_script = builtin_starter_macros()
            .into_iter()
            .next()
            .map(|m| m.script)
            .unwrap_or_default();

        Self {
            ctx,
            file_id,
            workbook,
            engine_memo,
            selection: RwSignal::new(Selection::single(CellCoord::new(0, 0))),
            tab_origin_col: RwSignal::new(None),
            editing: RwSignal::new(false),
            edit_draft: RwSignal::new(String::new()),
            edit_cursor: RwSignal::new(0),
            active_editor_is_bar: RwSignal::new(false),
            formula_pick: RwSignal::new(None),
            ac_index: RwSignal::new(0),
            is_dragging: RwSignal::new(false),
            fill_drag: RwSignal::new(None),
            resizing_col: RwSignal::new(None),
            resizing_row: RwSignal::new(None),
            row_heights: RwSignal::new(BTreeMap::new()),
            clipboard: RwSignal::new(None),
            last_copied_tsv: RwSignal::new(String::new()),
            copied_range: RwSignal::new(None),
            undo_stack: RwSignal::new(Vec::new()),
            redo_stack: RwSignal::new(Vec::new()),
            freeze_header: RwSignal::new(has_data),
            filter_text: RwSignal::new(String::new()),
            filter_bar_open: RwSignal::new(false),
            cond_bar_open: RwSignal::new(false),
            side_panel: RwSignal::new(SidePanel::None),
            open_menu: RwSignal::new(HeaderMenu::None),
            toolbar_popover: RwSignal::new(ToolbarPopover::None),
            context_menu: RwSignal::new(None),
            renaming_sheet: RwSignal::new(None),
            cond_rules: RwSignal::new(Vec::new()),
            cond_threshold: RwSignal::new("5000".to_string()),
            cond_bg: RwSignal::new("#fde8e8".to_string()),
            recorder: RwSignal::new(MacroRecorder::new("Cellmate Recording")),
            macro_script: RwSignal::new(default_script),
            macro_trace: RwSignal::new(Vec::new()),
            macro_error: RwSignal::new(None),
            grid_ref: NodeRef::new(),
            inline_input_ref: NodeRef::new(),
            formula_input_ref: NodeRef::new(),
            csv_input_ref: NodeRef::new(),
        }
    }

    pub fn close_all_popups(self) {
        self.open_menu.set(HeaderMenu::None);
        self.toolbar_popover.set(ToolbarPopover::None);
        self.context_menu.set(None);
    }

    pub fn persist_workbook(self, wb: &CellmateWorkbook, snapshot_label: Option<&str>) {
        let fid = self.file_id.get_untracked();
        let wb_clone = wb.clone();
        let snap = snapshot_label.map(|s| s.to_string());
        self.ctx.update_drive(move |d| {
            let _ = d.save_json_file(&fid, &wb_clone, snap.as_deref());
        });
    }

    pub fn rename_workbook(self, new_title: String) {
        let fid = self.file_id.get_untracked();
        let trimmed = new_title.trim().to_string();
        self.workbook.update(|wb| {
            wb.title = new_title.clone();
            let wb_clone = wb.clone();
            let rename_target = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            };
            self.ctx.update_drive(move |d| {
                if let Some(name) = rename_target {
                    let _ = d.rename_file(&fid, &name);
                }
                let _ = d.save_json_file(&fid, &wb_clone, None);
            });
        });
    }

    pub fn load_file_by_id(self, target_id: String) {
        let maybe_loaded = self.ctx.drive.with_untracked(|d| {
            d.get_file(&target_id)
                .filter(|f| f.app == AppId::Cellmate && !f.trashed)
                .map(|rec| {
                    let wb = d
                        .load_json_file::<CellmateWorkbook>(&target_id)
                        .unwrap_or_else(|| blank_workbook(rec.display_name()));
                    (rec.display_name(), wb)
                })
        });
        let Some((display_name, mut wb)) = maybe_loaded else {
            return;
        };
        if wb.title.trim().is_empty() {
            wb.title = display_name;
        }
        if wb.sheets.is_empty() {
            wb.sheets.push(SpreadsheetSheet::default());
        }
        for s in &mut wb.sheets {
            ensure_min_grid_size(s);
        }
        wb.active_sheet = wb.active_sheet.min(wb.sheets.len() - 1);
        let has_data = wb.sheets.get(wb.active_sheet).is_some_and(|s| !s.cells.is_empty());

        self.file_id.set(target_id);
        self.workbook.set(wb);
        self.selection.set(Selection::single(CellCoord::new(0, 0)));
        self.tab_origin_col.set(None);
        self.editing.set(false);
        self.formula_pick.set(None);
        self.undo_stack.set(Vec::new());
        self.redo_stack.set(Vec::new());
        self.row_heights.set(BTreeMap::new());
        self.copied_range.set(None);
        self.freeze_header.set(has_data);
        self.close_all_popups();
        self.focus_grid();
    }

    // ========================================================================
    // Undo / Redo Stack
    // ========================================================================

    pub fn push_undo(self) {
        let entry = UndoEntry {
            workbook: self.workbook.get_untracked(),
            selection: self.selection.get_untracked(),
        };
        self.undo_stack.update(|stack| {
            stack.push(entry);
            if stack.len() > MAX_UNDO_HISTORY {
                let drop_n = stack.len() - MAX_UNDO_HISTORY;
                stack.drain(0..drop_n);
            }
        });
        self.redo_stack.set(Vec::new());
    }

    pub fn undo(self) {
        let mut popped = None;
        self.undo_stack.update(|stack| {
            popped = stack.pop();
        });
        let Some(prev) = popped else {
            return;
        };
        let current = UndoEntry {
            workbook: self.workbook.get_untracked(),
            selection: self.selection.get_untracked(),
        };
        self.redo_stack.update(|stack| stack.push(current));
        self.editing.set(false);
        self.formula_pick.set(None);
        self.workbook.set(prev.workbook.clone());
        self.selection.set(prev.selection);
        self.persist_workbook(&prev.workbook, None);
    }

    pub fn redo(self) {
        let mut popped = None;
        self.redo_stack.update(|stack| {
            popped = stack.pop();
        });
        let Some(next) = popped else {
            return;
        };
        let current = UndoEntry {
            workbook: self.workbook.get_untracked(),
            selection: self.selection.get_untracked(),
        };
        self.undo_stack.update(|stack| stack.push(current));
        self.editing.set(false);
        self.formula_pick.set(None);
        self.workbook.set(next.workbook.clone());
        self.selection.set(next.selection);
        self.persist_workbook(&next.workbook, None);
    }

    // ========================================================================
    // Sheet Mutation Helpers
    // ========================================================================

    pub fn mutate_active_sheet(self, f: impl FnOnce(&mut SpreadsheetSheet)) {
        self.push_undo();
        let mut trigger_confetti = false;
        self.workbook.update(|wb| {
            let idx = wb.active_sheet.min(wb.sheets.len().saturating_sub(1));
            if let Some(sheet) = wb.sheets.get_mut(idx) {
                f(sheet);
                ensure_min_grid_size(sheet);
            }
            let (_eng, report) = build_formula_engine(wb);
            if report.has_confetti() {
                trigger_confetti = true;
            }
            self.persist_workbook(wb, None);
        });
        if trigger_confetti {
            self.ctx.trigger_confetti();
            self.ctx.toast_success(
                "Celebrated!",
                "=CONFETTI() evaluated in Cellmate.",
                "Quarterly morale metrics just spiked off the chart.",
            );
        }
    }

    pub fn apply_style_selection(self, f: impl Fn(&mut CellStyle) + 'static) {
        let sel = self.selection.get_untracked();
        self.mutate_active_sheet(move |sheet| {
            apply_style_to_selection(sheet, sel, f);
        });
    }

    pub fn active_cell_style(self) -> CellStyle {
        let coord = self.selection.get().anchor;
        self.workbook.with(|wb| {
            wb.sheets
                .get(wb.active_sheet)
                .and_then(|s| s.cells.get(&coord.to_a1()))
                .map(|c| c.style.clone())
                .unwrap_or_default()
        })
    }

    pub fn active_cell_raw(self, coord: CellCoord) -> String {
        self.workbook.with_untracked(|wb| {
            wb.sheets
                .get(wb.active_sheet)
                .and_then(|s| s.cells.get(&coord.to_a1()))
                .map(|c| c.raw.clone())
                .unwrap_or_default()
        })
    }

    pub fn sheet_dims(self) -> (usize, usize) {
        self.workbook.with_untracked(|wb| {
            wb.sheets
                .get(wb.active_sheet)
                .map(|s| (s.rows, s.cols))
                .unwrap_or((50, 26))
        })
    }

    pub fn get_row_height(self, sheet_idx: usize, row: usize) -> u32 {
        self.row_heights
            .with(|m| m.get(&(sheet_idx, row)).copied().unwrap_or(DEFAULT_ROW_HEIGHT))
    }

    // ========================================================================
    // Direct Cell Editing & Formula Point-and-Click
    // ========================================================================

    pub fn start_edit_in_place(self, coord: CellCoord) {
        let resolved = self.workbook.with_untracked(|wb| {
            wb.sheets
                .get(wb.active_sheet)
                .map(|s| resolve_merge_anchor(s, coord))
                .unwrap_or(coord)
        });
        let raw = self.active_cell_raw(resolved);
        let len = raw.len();
        self.selection.set(Selection::single(resolved));
        self.edit_draft.set(raw);
        self.edit_cursor.set(len);
        self.active_editor_is_bar.set(false);
        self.formula_pick.set(None);
        self.ac_index.set(0);
        self.editing.set(true);
        self.schedule_focus_inline(Some(len));
    }

    pub fn start_edit_replace(self, coord: CellCoord, initial_text: String) {
        let resolved = self.workbook.with_untracked(|wb| {
            wb.sheets
                .get(wb.active_sheet)
                .map(|s| resolve_merge_anchor(s, coord))
                .unwrap_or(coord)
        });
        let len = initial_text.len();
        self.selection.set(Selection::single(resolved));
        self.edit_draft.set(initial_text);
        self.edit_cursor.set(len);
        self.active_editor_is_bar.set(false);
        self.formula_pick.set(None);
        self.ac_index.set(0);
        self.editing.set(true);
        self.schedule_focus_inline(Some(len));
    }

    pub fn commit_edit(self, coord: CellCoord, raw_val: String) {
        let raw_val = auto_close_formula_parens(&raw_val);
        let resolved = self.workbook.with_untracked(|wb| {
            wb.sheets
                .get(wb.active_sheet)
                .map(|s| resolve_merge_anchor(s, coord))
                .unwrap_or(coord)
        });
        let prev_raw = self.active_cell_raw(resolved);
        if prev_raw != raw_val {
            self.push_undo();
            let trimmed = raw_val.trim().to_string();
            let is_formula = trimmed.starts_with('=');
            let addr = resolved.to_a1();
            let had_confetti = trimmed.to_ascii_uppercase().contains("CONFETTI(");
            let raw_clone = raw_val.clone();

            self.workbook.update(|wb| {
                let idx = wb.active_sheet.min(wb.sheets.len().saturating_sub(1));
                if let Some(sheet) = wb.sheets.get_mut(idx) {
                    set_cell_raw(sheet, resolved, raw_clone);
                }
                self.persist_workbook(wb, None);
            });

            if had_confetti {
                self.ctx.trigger_confetti();
                self.ctx.toast_success(
                    "Celebrated!",
                    format!("{addr} triggered Boredroom's confetti cannon."),
                    "Finance approved this confetti expenditure retroactively.",
                );
            }

            self.recorder.update(|rec| {
                if rec.is_recording() {
                    if is_formula {
                        rec.record(MacroAction::SetFormula {
                            cell: addr,
                            formula: raw_val,
                        });
                    } else {
                        rec.record(MacroAction::SetCell {
                            cell: addr,
                            value: raw_val,
                        });
                    }
                }
            });
            self.copied_range.set(None);
        }

        self.editing.set(false);
        self.formula_pick.set(None);
        self.active_editor_is_bar.set(false);
    }

    pub fn cancel_edit(self) {
        let coord = self.selection.get_untracked().anchor;
        let orig = self.active_cell_raw(coord);
        let len = orig.len();
        self.editing.set(false);
        self.formula_pick.set(None);
        self.active_editor_is_bar.set(false);
        self.edit_draft.set(orig);
        self.edit_cursor.set(len);
        self.focus_grid();
    }

    /// Attempt formula point-and-click cell selection while editing a `=...` formula.
    /// Returns `true` if the mousedown was consumed as a formula cell reference pick.
    pub fn try_formula_point_select_down(self, coord: CellCoord) -> bool {
        if !self.editing.get_untracked() {
            return false;
        }
        let draft = self.edit_draft.get_untracked();
        if !draft.trim_start().starts_with('=') {
            return false;
        }
        let cursor = self.edit_cursor.get_untracked().min(draft.len());
        let ref_str = coord.to_a1();

        // If user just clicked a reference and clicks another cell right away, replace the previous ref
        if let Some(prev) = self.formula_pick.get_untracked() {
            if cursor == prev.insert_start + prev.insert_len {
                let (next_draft, next_cursor) =
                    insert_or_replace_formula_ref(&draft, prev.insert_start, prev.insert_len, &ref_str);
                self.edit_draft.set(next_draft);
                self.edit_cursor.set(next_cursor);
                self.formula_pick.set(Some(FormulaPickState {
                    insert_start: prev.insert_start,
                    insert_len: ref_str.len(),
                    anchor: coord,
                    focus: coord,
                    dragging: true,
                }));
                self.sync_active_editor_cursor(next_cursor);
                return true;
            }
        }

        if can_point_select_formula_ref(&draft, cursor) {
            let (next_draft, next_cursor) =
                insert_or_replace_formula_ref(&draft, cursor, 0, &ref_str);
            self.edit_draft.set(next_draft);
            self.edit_cursor.set(next_cursor);
            self.formula_pick.set(Some(FormulaPickState {
                insert_start: cursor,
                insert_len: ref_str.len(),
                anchor: coord,
                focus: coord,
                dragging: true,
            }));
            self.sync_active_editor_cursor(next_cursor);
            return true;
        }

        false
    }

    /// Update the live dragged formula range (`B2` -> `B2:B8`) while dragging across cells.
    pub fn update_formula_point_select_hover(self, coord: CellCoord) -> bool {
        let Some(mut pick) = self.formula_pick.get_untracked() else {
            return false;
        };
        if !pick.dragging {
            return false;
        }
        if pick.focus == coord {
            return true;
        }
        let range_str = Selection {
            anchor: pick.anchor,
            focus: coord,
        }
        .to_a1_range();
        let draft = self.edit_draft.get_untracked();
        let (next_draft, next_cursor) =
            insert_or_replace_formula_ref(&draft, pick.insert_start, pick.insert_len, &range_str);
        pick.insert_len = range_str.len();
        pick.focus = coord;
        self.edit_draft.set(next_draft);
        self.edit_cursor.set(next_cursor);
        self.formula_pick.set(Some(pick));
        self.sync_active_editor_cursor(next_cursor);
        true
    }

    // ========================================================================
    // Clipboard: Copy, Cut & Real TSV Paste
    // ========================================================================

    pub fn copy_current(self) {
        let sel = self.selection.get_untracked();
        let res = self.workbook.with_untracked(|wb| {
            wb.sheets.get(wb.active_sheet).map(|s| {
                let clip = copy_selection(s, sel);
                let tsv = clipboard_to_tsv(s, &self.engine_memo.get_untracked().engine, sel);
                (clip, tsv)
            })
        });
        if let Some((clip, tsv)) = res {
            copy_text_to_clipboard(&tsv);
            self.last_copied_tsv.set(tsv);
            self.clipboard.set(Some(clip));
            self.copied_range.set(Some(sel));
            self.ctx
                .toast_info(format!("Copied {}", sel.to_a1_range()), "");
        }
    }

    pub fn cut_current(self) {
        let sel = self.selection.get_untracked();
        let res = self.workbook.with_untracked(|wb| {
            wb.sheets.get(wb.active_sheet).map(|s| {
                let clip = copy_selection(s, sel);
                let tsv = clipboard_to_tsv(s, &self.engine_memo.get_untracked().engine, sel);
                (clip, tsv)
            })
        });
        if let Some((clip, tsv)) = res {
            copy_text_to_clipboard(&tsv);
            self.last_copied_tsv.set(tsv);
            self.clipboard.set(Some(clip));
            self.copied_range.set(None);
            self.mutate_active_sheet(move |sheet| {
                clear_selection_values(sheet, sel);
            });
            self.edit_draft.set(String::new());
            self.ctx
                .toast_info(format!("Cut {}", sel.to_a1_range()), "");
        }
    }

    /// Paste from system TSV (if external) or internal formula-aware clipboard block.
    pub fn paste_external_or_internal(self, external_tsv: Option<&str>) {
        let sel = self.selection.get_untracked();
        let last_tsv = self.last_copied_tsv.get_untracked();
        let internal_clip = self.clipboard.get_untracked();

        // Use internal formula-aware clipboard when system clipboard matches our last internal copy
        // (or when invoked from context menu with no external paste text).
        let use_internal = match external_tsv {
            None => internal_clip.is_some(),
            Some(text) => {
                let norm_ext = text.replace("\r\n", "\n");
                let norm_ext = norm_ext.strip_suffix('\n').unwrap_or(&norm_ext);
                internal_clip.is_some() && !last_tsv.is_empty() && norm_ext == last_tsv
            }
        };

        if use_internal {
            if let Some(clip) = internal_clip {
                let mut pasted_sel = sel;
                self.mutate_active_sheet(|sheet| {
                    pasted_sel = paste_clipboard_into_selection(sheet, &clip, sel);
                });
                self.selection.set(pasted_sel);
                return;
            }
        }

        if let Some(tsv) = external_tsv {
            if !tsv.is_empty() {
                let mut pasted_sel = None;
                self.mutate_active_sheet(|sheet| {
                    pasted_sel = paste_tsv_at(sheet, sel, tsv);
                });
                if let Some(next_sel) = pasted_sel {
                    self.selection.set(next_sel);
                }
            }
        }
    }

    // ========================================================================
    // Fill Handle, Merge, Auto-Fit, Clear
    // ========================================================================

    pub fn complete_fill_drag(self) {
        let Some(drag) = self.fill_drag.get_untracked() else {
            return;
        };
        self.fill_drag.set(None);
        let mut next_sel = None;
        self.mutate_active_sheet(|sheet| {
            next_sel = smart_fill_range(sheet, drag.source, drag.target, drag.increment_single);
        });
        if let Some(sel) = next_sel {
            self.selection.set(sel);
        }
    }

    pub fn toggle_merge_current(self) {
        let sel = self.selection.get_untracked();
        let mut did_merge = false;
        self.mutate_active_sheet(|sheet| {
            did_merge = toggle_merge_selection(sheet, sel);
        });
        if did_merge {
            let (r0, c0, _, _) = sel.bounds();
            self.selection.set(Selection::single(CellCoord::new(r0, c0)));
        }
    }

    pub fn auto_fit_col(self, col: usize) {
        let eng = self.engine_memo.get_untracked().engine;
        self.mutate_active_sheet(move |sheet| {
            let width = auto_fit_column_width(sheet, &eng, col);
            sheet.col_widths.insert(col, width);
        });
    }

    pub fn clear_current_formatting(self) {
        let sel = self.selection.get_untracked();
        self.mutate_active_sheet(move |sheet| {
            clear_selection_formatting(sheet, sel);
        });
    }

    pub fn clear_current_contents(self) {
        let sel = self.selection.get_untracked();
        self.mutate_active_sheet(move |sheet| {
            clear_selection_values(sheet, sel);
        });
        self.edit_draft.set(String::new());
    }

    // ========================================================================
    // Export CSV / PDF -> Squint / Macro Script Execution
    // ========================================================================

    pub fn export_csv(self) {
        let wb = self.workbook.get_untracked();
        let eng = self.engine_memo.get_untracked().engine;
        if let Some(sheet) = wb.sheets.get(wb.active_sheet) {
            let csv = sheet_to_csv(sheet, &eng);
            let filename = format!("{}.csv", sheet.name.replace(' ', "_"));
            match trigger_download_bytes(&filename, "text/csv;charset=utf-8", csv.as_bytes()) {
                Ok(()) => self
                    .ctx
                    .toast_info(format!("Exported {filename}"), ""),
                Err(e) => self.ctx.toast_error(&e),
            }
        }
    }

    pub fn export_pdf_to_squint(self) {
        let wb = self.workbook.get_untracked();
        let eng = self.engine_memo.get_untracked().engine;
        if let Some(sheet) = wb.sheets.get(wb.active_sheet) {
            let (headers, rows) = sheet_to_pdf_table(sheet, &eng);
            let doc_title = format!("{} — {}", wb.title, sheet.name);
            let pdf_bytes = generate_spreadsheet_pdf(&doc_title, &headers, &rows);
            let b64 = pdf_to_base64(&pdf_bytes);
            self.ctx.toast_info(format!("Opened {doc_title}.pdf in Squint"), "");
            self.ctx.dispatch(CrossAppEvent::OpenInSquint {
                title: format!("{doc_title}.pdf"),
                pdf_bytes_base64: b64,
                source_file_id: Some(self.file_id.get_untracked()),
            });
        }
    }

    pub fn execute_script(self, script_src: String) {
        self.macro_error.set(None);
        match run_script(&script_src) {
            Ok(run_res) => {
                let mut trace_lines: Vec<String> = run_res
                    .trace
                    .iter()
                    .map(|t| format!("L{}: {}", t.line, t.message))
                    .collect();

                self.push_undo();
                let mut apply_report = None;
                self.workbook.update(|wb| {
                    let idx = wb.active_sheet.min(wb.sheets.len().saturating_sub(1));
                    if let Some(sheet) = wb.sheets.get_mut(idx) {
                        self.cond_rules.update(|rules| {
                            apply_report =
                                Some(apply_macro_actions(sheet, rules, &run_res.actions));
                        });
                        ensure_min_grid_size(sheet);
                    }
                    self.persist_workbook(wb, None);
                });

                if let Some(rep) = apply_report {
                    trace_lines.push(format!(
                        "Done — applied {} action(s) in {} step(s).",
                        rep.applied_count, run_res.steps_executed
                    ));
                    if rep.trigger_confetti {
                        self.ctx.trigger_confetti();
                    }
                    for (lvl, title, detail, quip) in rep.toasts {
                        self.ctx.toast(lvl, title, detail, quip);
                    }
                    for (title, text) in rep.create_docs {
                        self.ctx.dispatch(CrossAppEvent::OpenInTypo {
                            title,
                            blocks_json: text,
                        });
                    }
                    for (title, csv) in rep.create_sheets {
                        self.ctx.dispatch(CrossAppEvent::OpenInCellmate {
                            title,
                            csv_or_rows: csv,
                        });
                    }
                    if rep.applied_count > 0 {
                        self.ctx
                            .toast_info(format!("Macro ran ({} steps)", rep.applied_count), "");
                    }
                }
                self.macro_trace.set(trace_lines);
            }
            Err(err) => {
                self.macro_error.set(Some(err.full_message()));
                self.ctx.toast(
                    ToastLevel::Error,
                    "Macro Script Error",
                    err.clear,
                    Some(err.quip),
                );
            }
        }
    }

    // ========================================================================
    // DOM Focus & Selection Range Helpers
    // ========================================================================

    pub fn focus_grid(self) {
        #[cfg(target_arch = "wasm32")]
        {
            if let Some(el) = self.grid_ref.get_untracked() {
                let _ = el.focus();
            }
        }
    }

    pub fn schedule_focus_inline(self, cursor_byte: Option<usize>) {
        #[cfg(target_arch = "wasm32")]
        {
            let input_ref = self.inline_input_ref;
            let draft_sig = self.edit_draft;
            let apply = move || {
                if let Some(el) = input_ref.get_untracked() {
                    let _ = el.focus();
                    let text = draft_sig.get_untracked();
                    let pos = byte_to_utf16_offset(&text, cursor_byte.unwrap_or(text.len()));
                    let _ = el.set_selection_range(pos, pos);
                }
            };
            if input_ref.get_untracked().is_some() {
                apply();
            } else if let Some(win) = web_sys::window() {
                use wasm_bindgen::JsCast;
                let cb = wasm_bindgen::closure::Closure::once_into_js(apply);
                let _ = win.request_animation_frame(cb.unchecked_ref());
            }
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = cursor_byte;
        }
    }

    pub fn sync_active_editor_cursor(self, cursor_byte: usize) {
        #[cfg(target_arch = "wasm32")]
        {
            let is_bar = self.active_editor_is_bar.get_untracked();
            let target_ref = if is_bar {
                self.formula_input_ref
            } else {
                self.inline_input_ref
            };
            let draft_sig = self.edit_draft;
            let apply = move || {
                if let Some(el) = target_ref.get_untracked() {
                    let _ = el.focus();
                    let text = draft_sig.get_untracked();
                    let pos = byte_to_utf16_offset(&text, cursor_byte);
                    let _ = el.set_selection_range(pos, pos);
                }
            };
            if let Some(win) = web_sys::window() {
                use wasm_bindgen::JsCast;
                let cb = wasm_bindgen::closure::Closure::once_into_js(apply);
                let _ = win.request_animation_frame(cb.unchecked_ref());
            }
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = cursor_byte;
        }
    }
}

/// Convert a UTF-8 byte offset to a UTF-16 code unit offset for HTMLInputElement `set_selection_range`.
#[cfg(target_arch = "wasm32")]
pub fn byte_to_utf16_offset(s: &str, byte_idx: usize) -> u32 {
    let mut b = byte_idx.min(s.len());
    while b > 0 && !s.is_char_boundary(b) {
        b -= 1;
    }
    s[..b].encode_utf16().count() as u32
}

/// Convert a UTF-16 code unit offset from `HTMLInputElement::selection_start()` to a UTF-8 byte offset.
pub fn utf16_to_byte_offset(s: &str, utf16_idx: u32) -> usize {
    let mut units = 0u32;
    for (byte_pos, ch) in s.char_indices() {
        if units >= utf16_idx {
            return byte_pos;
        }
        units += ch.len_utf16() as u32;
    }
    s.len()
}
