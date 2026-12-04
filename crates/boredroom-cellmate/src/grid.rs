use boredroom_core::{CellAlign, ThemeMode};
use boredroom_formulas::{col_to_letters, search_functions, CellCoord, CellValue};
use boredroom_macros::MacroAction;
use leptos::ev;
use leptos::prelude::*;
use std::sync::Arc;
use wasm_bindgen::JsCast;

use crate::model::{
    adapt_cell_bg_for_theme, adapt_cell_text_for_theme, compute_merged_covered_cells,
    delete_col_at, delete_row_at, extract_formula_autocomplete_query, extract_formula_ref_ranges,
    fill_down_selection, fill_preview_bounds, fill_right_selection, format_cell_display,
    insert_col_at, insert_row_at, populated_bounds, resolve_merge_anchor, row_matches_filter,
    sort_range_by_col, FillDragState, FormulaRefHighlight, Selection, DEFAULT_COL_WIDTH,
    DEFAULT_ROW_HEIGHT,
};
use crate::state::{
    utf16_to_byte_offset, CellmateState, ContextMenuState, ContextTarget,
};

const REF_COLORS: &[&str] = &[
    "#0071E3", "#1D9A6C", "#C97A00", "#7C3AED", "#D93025", "#0891B2",
];

#[component]
pub fn SpreadsheetGrid(state: CellmateState) -> impl IntoView {
    let formula_refs = Memo::new(move |_| {
        if !state.editing.get() {
            return Vec::new();
        }
        extract_formula_ref_ranges(&state.edit_draft.get())
    });

    let fill_preview = Memo::new(move |_| {
        state
            .fill_drag
            .get()
            .and_then(|d| fill_preview_bounds(d.source, d.target))
    });

    let on_grid_keydown = move |ev: ev::KeyboardEvent| {
        handle_grid_keydown(state, ev);
    };

    view! {
        <div
            node_ref=state.grid_ref
            class="cm-grid-wrap"
            tabindex="0"
            on:keydown=on_grid_keydown
        >
            <table class="cm-table">
                <thead>
                    <tr>
                        <th
                            class="cm-corner"
                            title="Select all cells"
                            on:click=move |_| {
                                state.close_all_popups();
                                let (rows, cols) = state.sheet_dims();
                                let (mr, mc) = state.workbook.with_untracked(|wb| {
                                    wb.sheets
                                        .get(wb.active_sheet)
                                        .map(populated_bounds)
                                        .unwrap_or((0, 0))
                                });
                                let end_r = if mr == 0 && mc == 0 { rows.saturating_sub(1) } else { mr };
                                let end_c = if mr == 0 && mc == 0 { cols.saturating_sub(1) } else { mc };
                                state.selection.set(Selection {
                                    anchor: CellCoord::new(0, 0),
                                    focus: CellCoord::new(end_r, end_c),
                                });
                                state.focus_grid();
                            }
                        ></th>
                        {render_col_headers(state)}
                    </tr>
                </thead>

                <tbody>
                    {move || {
                        let wb = state.workbook.get();
                        let eng = state.engine_memo.get().engine;
                        let rules = state.cond_rules.get();
                        let filt = state.filter_text.get().trim().to_ascii_lowercase();
                        let frozen = state.freeze_header.get();
                        let is_dark = state.ctx.settings.get().theme == ThemeMode::Dark;
                        let sheet_idx = wb.active_sheet.min(wb.sheets.len().saturating_sub(1));
                        let sheet = match wb.sheets.get(sheet_idx) {
                            Some(s) => s.clone(),
                            None => return Vec::new(),
                        };
                        let rows = sheet.rows;
                        let cols = sheet.cols;
                        let covered = Arc::new(compute_merged_covered_cells(&sheet));
                        let row_h_map = state.row_heights.get();

                        let visible_rows: Vec<usize> = (0..rows)
                            .filter(|&r| row_matches_filter(&sheet, &eng, r, &filt))
                            .collect();

                        visible_rows
                            .into_iter()
                            .map(move |r| {
                                let sheet_row = sheet.clone();
                                let eng_row = Arc::clone(&eng);
                                let rules_row = rules.clone();
                                let covered_row = Arc::clone(&covered);
                                let row_h = row_h_map
                                    .get(&(sheet_idx, r))
                                    .copied()
                                    .unwrap_or(DEFAULT_ROW_HEIGHT);
                                let row_cls = if frozen && r == 0 { "cm-row-frozen" } else { "" };

                                view! {
                                    <tr class=row_cls style=format!("height:{row_h}px;")>
                                        <th
                                            class=move || {
                                                let (r0, _, r1, _) = state.selection.get().bounds();
                                                if r >= r0 && r <= r1 {
                                                    "cm-row-hdr row-selected"
                                                } else {
                                                    "cm-row-hdr"
                                                }
                                            }
                                            style=format!("height:{row_h}px;")
                                            on:click=move |_| {
                                                state.close_all_popups();
                                                if state.editing.get_untracked() {
                                                    let prev = state.selection.get_untracked().anchor;
                                                    state.commit_edit(prev, state.edit_draft.get_untracked());
                                                }
                                                state.selection.set(Selection {
                                                    anchor: CellCoord::new(r, 0),
                                                    focus: CellCoord::new(r, cols.saturating_sub(1)),
                                                });
                                                state.focus_grid();
                                            }
                                            on:contextmenu=move |ev: ev::MouseEvent| {
                                                ev.prevent_default();
                                                state.close_all_popups();
                                                state.selection.set(Selection {
                                                    anchor: CellCoord::new(r, 0),
                                                    focus: CellCoord::new(r, cols.saturating_sub(1)),
                                                });
                                                state.context_menu.set(Some(ContextMenuState {
                                                    x: ev.client_x(),
                                                    y: ev.client_y(),
                                                    target: ContextTarget::Row(r),
                                                }));
                                            }
                                        >
                                            {r + 1}
                                            <div
                                                class="cm-row-resizer"
                                                title="Drag to resize row height (double-click to reset)"
                                                on:mousedown=move |ev: ev::MouseEvent| {
                                                    ev.stop_propagation();
                                                    ev.prevent_default();
                                                    let cur_h = state.get_row_height(sheet_idx, r);
                                                    state.resizing_row.set(Some((r, ev.client_y(), cur_h)));
                                                }
                                                on:dblclick=move |ev: ev::MouseEvent| {
                                                    ev.stop_propagation();
                                                    state.row_heights.update(|m| {
                                                        m.remove(&(sheet_idx, r));
                                                    });
                                                }
                                            ></div>
                                        </th>

                                        {(0..cols)
                                            .filter_map(move |c| {
                                                if covered_row.contains(&(r, c)) {
                                                    return None;
                                                }
                                                let coord = CellCoord::new(r, c);
                                                let addr = coord.to_a1();
                                                let cell_data = sheet_row.cells.get(&addr).cloned();
                                                let val = eng_row.get_value(coord);
                                                let is_err = val.is_error();
                                                let style = cell_data
                                                    .as_ref()
                                                    .map(|d| d.style.clone())
                                                    .unwrap_or_default();
                                                let display = format_cell_display(&val, style.number_format);

                                                let (row_span, col_span) = style
                                                    .merge_span
                                                    .map(|(rs, cs)| {
                                                        (
                                                            (rs as usize).max(1).min(rows - r),
                                                            (cs as usize).max(1).min(cols - c),
                                                        )
                                                    })
                                                    .unwrap_or((1, 1));

                                                let cond_bg_hit = rules_row
                                                    .iter()
                                                    .rev()
                                                    .find(|rule| rule.matches(coord, &val))
                                                    .map(|rule| rule.bg_color.clone());

                                                let effective_bg = cond_bg_hit.or(style.bg_color.clone());

                                                let mut td_css = format!("height:{row_h}px;");
                                                if style.bold {
                                                    td_css.push_str("font-weight:600;");
                                                }
                                                if style.italic {
                                                    td_css.push_str("font-style:italic;");
                                                }
                                                match (style.underline, style.strikethrough) {
                                                    (true, true) => td_css.push_str("text-decoration:underline line-through;"),
                                                    (true, false) => td_css.push_str("text-decoration:underline;"),
                                                    (false, true) => td_css.push_str("text-decoration:line-through;"),
                                                    (false, false) => {}
                                                }
                                                if let Some(sz) = style.font_size {
                                                    td_css.push_str(&format!("font-size:{sz}px;"));
                                                }
                                                if let Some(bg) = &effective_bg {
                                                    let (adapted_bg, fg_opt) = adapt_cell_bg_for_theme(bg, is_dark);
                                                    td_css.push_str(&format!("background:{adapted_bg};"));
                                                    if style.text_color.is_none() {
                                                        if let Some(fg) = fg_opt {
                                                            td_css.push_str(&format!("color:{fg};"));
                                                        }
                                                    }
                                                }
                                                if let Some(tc) = &style.text_color {
                                                    let fg = if effective_bg.is_none() {
                                                        adapt_cell_text_for_theme(tc, is_dark)
                                                    } else {
                                                        tc.clone()
                                                    };
                                                    td_css.push_str(&format!("color:{fg};"));
                                                }

                                                let align_cls = match style.align {
                                                    CellAlign::Left => {
                                                        if val.is_number() {
                                                            "align-right"
                                                        } else {
                                                            "align-left"
                                                        }
                                                    }
                                                    CellAlign::Center => "align-center",
                                                    CellAlign::Right => "align-right",
                                                };
                                                let content_cls = if style.wrap_text {
                                                    format!("cm-cell-content {align_cls} wrap-text")
                                                } else {
                                                    format!("cm-cell-content {align_cls}")
                                                };

                                                let border_cls = if style.border_all {
                                                    " border-all"
                                                } else if style.border_bottom {
                                                    " border-bottom"
                                                } else {
                                                    ""
                                                };

                                                let tooltip = match &val {
                                                    CellValue::Error(e) => e.full_message(),
                                                    _ => cell_data
                                                        .as_ref()
                                                        .filter(|d| d.raw.starts_with('='))
                                                        .map(|d| format!("{} → {}", d.raw, display))
                                                        .unwrap_or_default(),
                                                };

                                                let cell_is_formula_input = cell_data
                                                    .as_ref()
                                                    .is_some_and(|d| d.raw.starts_with('='));
                                                let _ = cell_is_formula_input;

                                                Some(view! {
                                                    <td
                                                        data-cell=addr
                                                        rowspan=(row_span > 1).then_some(row_span)
                                                        colspan=(col_span > 1).then_some(col_span)
                                                        class=move || {
                                                            let sel = state.selection.get();
                                                            let (_, _, br_r, br_c) = sel.bounds();
                                                            let mut cls = String::from("cm-cell");
                                                            cls.push_str(border_cls);
                                                            if sel.anchor == coord {
                                                                cls.push_str(" is-active");
                                                            } else if sel.contains(coord) {
                                                                cls.push_str(" in-selection");
                                                            }
                                                            if r == br_r && c == br_c {
                                                                cls.push_str(" sel-corner-br");
                                                            }
                                                            if is_err {
                                                                cls.push_str(" is-error");
                                                            }
                                                            cls
                                                        }
                                                        style=td_css
                                                        title=tooltip
                                                        on:mousedown=move |ev: ev::MouseEvent| {
                                                            if ev.button() != 0 {
                                                                return;
                                                            }
                                                            state.close_all_popups();
                                                            if state.editing.get_untracked() {
                                                                if state.try_formula_point_select_down(coord) {
                                                                    ev.prevent_default();
                                                                    return;
                                                                }
                                                                let prev = state.selection.get_untracked().anchor;
                                                                if prev != coord {
                                                                    state.commit_edit(prev, state.edit_draft.get_untracked());
                                                                } else {
                                                                    return;
                                                                }
                                                            }
                                                            if ev.shift_key() {
                                                                state.selection.update(|s| s.focus = coord);
                                                            } else {
                                                                state.selection.set(Selection::single(coord));
                                                            }
                                                            state.tab_origin_col.set(None);
                                                            state.is_dragging.set(true);
                                                            state.focus_grid();
                                                        }
                                                        on:mouseenter=move |ev: ev::MouseEvent| {
                                                            if state.fill_drag.with_untracked(|f| f.is_some()) {
                                                                let inc = ev.alt_key() || ev.ctrl_key();
                                                                state.fill_drag.update(|f| {
                                                                    if let Some(drag) = f.as_mut() {
                                                                        drag.target = coord;
                                                                        drag.increment_single = inc;
                                                                    }
                                                                });
                                                                return;
                                                            }
                                                            if state.update_formula_point_select_hover(coord) {
                                                                return;
                                                            }
                                                            if state.is_dragging.get_untracked() {
                                                                state.selection.update(|s| s.focus = coord);
                                                            }
                                                        }
                                                        on:dblclick=move |ev: ev::MouseEvent| {
                                                            ev.stop_propagation();
                                                            state.start_edit_in_place(coord);
                                                        }
                                                        on:contextmenu=move |ev: ev::MouseEvent| {
                                                            ev.prevent_default();
                                                            state.close_all_popups();
                                                            if state.editing.get_untracked() {
                                                                let prev = state.selection.get_untracked().anchor;
                                                                state.commit_edit(prev, state.edit_draft.get_untracked());
                                                            }
                                                            let cur_sel = state.selection.get_untracked();
                                                            if !cur_sel.contains(coord) {
                                                                state.selection.set(Selection::single(coord));
                                                            }
                                                            state.context_menu.set(Some(ContextMenuState {
                                                                x: ev.client_x(),
                                                                y: ev.client_y(),
                                                                target: ContextTarget::Cell(coord),
                                                            }));
                                                        }
                                                    >
                                                        {move || {
                                                            let is_editing_here = state.editing.get()
                                                                && state.selection.get().anchor == coord
                                                                && !state.active_editor_is_bar.get();
                                                            if is_editing_here {
                                                                render_cell_inline_editor(state, coord)
                                                            } else {
                                                                let disp = display.clone();
                                                                let c_cls = content_cls.clone();
                                                                view! {
                                                                    <div class=c_cls>
                                                                        <span class="cm-cell-text">{disp}</span>
                                                                    </div>
                                                                }
                                                                .into_any()
                                                            }
                                                        }}

                                                        // Multi-cell selection outer perimeter frame
                                                        {move || {
                                                            let sel = state.selection.get();
                                                            if sel.is_single() || !sel.contains(coord) {
                                                                return None;
                                                            }
                                                            let (r0, c0, r1, c1) = sel.bounds();
                                                            let mut edge_css = String::new();
                                                            if r == r0 { edge_css.push_str("border-top:2px solid var(--accent);"); }
                                                            if r == r1 { edge_css.push_str("border-bottom:2px solid var(--accent);"); }
                                                            if c == c0 { edge_css.push_str("border-left:2px solid var(--accent);"); }
                                                            if c == c1 { edge_css.push_str("border-right:2px solid var(--accent);"); }
                                                            (!edge_css.is_empty()).then(|| view! {
                                                                <div class="cm-sel-frame" style=edge_css></div>
                                                            })
                                                        }}

                                                        // Dashed Fill Preview Rectangle
                                                        {move || {
                                                            let (_, pr0, pc0, pr1, pc1) = fill_preview.get()?;
                                                            if r < pr0 || r > pr1 || c < pc0 || c > pc1 {
                                                                return None;
                                                            }
                                                            let mut css = String::from("background:color-mix(in srgb, var(--accent) 6%, transparent);");
                                                            if r == pr0 { css.push_str("border-top:2px dashed var(--accent);"); }
                                                            if r == pr1 { css.push_str("border-bottom:2px dashed var(--accent);"); }
                                                            if c == pc0 { css.push_str("border-left:2px dashed var(--accent);"); }
                                                            if c == pc1 { css.push_str("border-right:2px dashed var(--accent);"); }
                                                            Some(view! { <div class="cm-overlay-box" style=css></div> })
                                                        }}

                                                        // Colored Dashed Formula Reference Range Outlines
                                                        {move || {
                                                            let refs = formula_refs.get();
                                                            let hit: Option<FormulaRefHighlight> = refs.into_iter().rev().find(|h| h.contains(coord));
                                                            let h = hit?;
                                                            let col_hex = REF_COLORS[h.color_idx % REF_COLORS.len()];
                                                            let mut css = format!("background:color-mix(in srgb, {col_hex} 9%, transparent);");
                                                            if r == h.r0 { css.push_str(&format!("border-top:2px dashed {col_hex};")); }
                                                            if r == h.r1 { css.push_str(&format!("border-bottom:2px dashed {col_hex};")); }
                                                            if c == h.c0 { css.push_str(&format!("border-left:2px dashed {col_hex};")); }
                                                            if c == h.c1 { css.push_str(&format!("border-right:2px dashed {col_hex};")); }
                                                            Some(view! { <div class="cm-overlay-box" style=css></div> })
                                                        }}

                                                        // Copied Range Dashed Outline
                                                        {move || {
                                                            let copied = state.copied_range.get()?;
                                                            if !copied.contains(coord) {
                                                                return None;
                                                            }
                                                            let (r0, c0, r1, c1) = copied.bounds();
                                                            let mut css = String::new();
                                                            if r == r0 { css.push_str("border-top:1.5px dashed var(--accent);"); }
                                                            if r == r1 { css.push_str("border-bottom:1.5px dashed var(--accent);"); }
                                                            if c == c0 { css.push_str("border-left:1.5px dashed var(--accent);"); }
                                                            if c == c1 { css.push_str("border-right:1.5px dashed var(--accent);"); }
                                                            (!css.is_empty()).then(|| view! { <div class="cm-overlay-box" style=css></div> })
                                                        }}

                                                        // Iconic Crisp 7x7px Draggable Blue Fill Handle on bottom-right corner of selection
                                                        {move || {
                                                            let sel = state.selection.get();
                                                            let (_, _, r1, c1) = sel.bounds();
                                                            let is_corner = r == r1 && c == c1;
                                                            let hide_for_edit = state.editing.get()
                                                                && sel.anchor == coord
                                                                && !state.active_editor_is_bar.get();
                                                            (is_corner && !hide_for_edit).then(|| view! {
                                                                <div
                                                                    class="cm-fill-handle"
                                                                    title="Drag to fill formulas & series (hold Alt to increment single numbers)"
                                                                    on:mousedown=move |ev: ev::MouseEvent| {
                                                                        ev.stop_propagation();
                                                                        ev.prevent_default();
                                                                        let cur_sel = state.selection.get_untracked();
                                                                        let (_, _, br_r, br_c) = cur_sel.bounds();
                                                                        state.fill_drag.set(Some(FillDragState {
                                                                            source: cur_sel,
                                                                            target: CellCoord::new(br_r, br_c),
                                                                            increment_single: ev.alt_key() || ev.ctrl_key(),
                                                                        }));
                                                                    }
                                                                />
                                                            })
                                                        }}
                                                    </td>
                                                })
                                            })
                                            .collect_view()}
                                    </tr>
                                }
                            })
                            .collect::<Vec<_>>()
                    }}
                </tbody>
            </table>

            {render_grid_extend_bar(state)}
        </div>
    }
}

fn render_col_headers(state: CellmateState) -> AnyView {
    (move || {
        let (cols, col_widths) = state.workbook.with(|wb| {
            wb.sheets
                .get(wb.active_sheet)
                .map(|s| (s.cols, s.col_widths.clone()))
                .unwrap_or((26, Default::default()))
        });
        let sel = state.selection.get();
        let (_, c0, _, c1) = sel.bounds();
        (0..cols)
            .map(move |c| {
                let w = col_widths.get(&c).copied().unwrap_or(DEFAULT_COL_WIDTH);
                let col_sel = c >= c0 && c <= c1;
                let cls = if col_sel {
                    "cm-col-hdr col-selected"
                } else {
                    "cm-col-hdr"
                };
                view! {
                    <th
                        class=cls
                        style=format!("width:{w}px;min-width:{w}px;max-width:{w}px;")
                        on:click=move |_| {
                            state.close_all_popups();
                            if state.editing.get_untracked() {
                                let prev = state.selection.get_untracked().anchor;
                                state.commit_edit(prev, state.edit_draft.get_untracked());
                            }
                            let (rows, _) = state.sheet_dims();
                            state.selection.set(Selection {
                                anchor: CellCoord::new(0, c),
                                focus: CellCoord::new(rows.saturating_sub(1), c),
                            });
                            state.focus_grid();
                        }
                        on:contextmenu=move |ev: ev::MouseEvent| {
                            ev.prevent_default();
                            state.close_all_popups();
                            let (rows, _) = state.sheet_dims();
                            state.selection.set(Selection {
                                anchor: CellCoord::new(0, c),
                                focus: CellCoord::new(rows.saturating_sub(1), c),
                            });
                            state.context_menu.set(Some(ContextMenuState {
                                x: ev.client_x(),
                                y: ev.client_y(),
                                target: ContextTarget::Col(c),
                            }));
                        }
                    >
                        {col_to_letters(c)}
                        <div
                            class="cm-col-resizer"
                            title="Drag to resize column (double-click to auto-fit)"
                            on:mousedown=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                ev.prevent_default();
                                state.resizing_col.set(Some((c, ev.client_x(), w, false)));
                            }
                            on:dblclick=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                ev.prevent_default();
                                state.auto_fit_col(c);
                            }
                        ></div>
                    </th>
                }
            })
            .collect_view()
    })
    .into_any()
}

fn render_cell_inline_editor(state: CellmateState, coord: CellCoord) -> AnyView {
    let sync_cursor = move |target_opt: Option<web_sys::EventTarget>| {
        if let Some(target) = target_opt {
            if let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() {
                let val = input.value();
                if let Ok(Some(pos)) = input.selection_start() {
                    state.edit_cursor.set(utf16_to_byte_offset(&val, pos));
                }
            }
        }
    };

    view! {
        <input
            node_ref=state.inline_input_ref
            type="text"
            class=move || {
                if state.edit_draft.with(|d| d.trim_start().starts_with('=')) {
                    "cm-cell-input is-formula"
                } else {
                    "cm-cell-input"
                }
            }
            prop:value=move || state.edit_draft.get()
            on:mousedown=move |ev: ev::MouseEvent| ev.stop_propagation()
            on:click=move |ev: ev::MouseEvent| {
                state.formula_pick.set(None);
                sync_cursor(ev.target());
            }
            on:keyup=move |ev: ev::KeyboardEvent| {
                sync_cursor(ev.target());
            }
            on:input=move |ev| {
                let next = event_target_value(&ev);
                state.edit_draft.set(next);
                state.formula_pick.set(None);
                state.ac_index.set(0);
                sync_cursor(ev.target());
            }
            on:keydown=move |ev: ev::KeyboardEvent| {
                ev.stop_propagation();
                let key = ev.key();
                let shift = ev.shift_key();
                let draft = state.edit_draft.get_untracked();

                // Keyboard autocomplete navigation while typing a formula
                if let Some((prefix_idx, query)) = extract_formula_autocomplete_query(&draft) {
                    let docs = search_functions(&query);
                    if !docs.is_empty() {
                        let count = docs.len().min(7);
                        match key.as_str() {
                            "ArrowDown" => {
                                ev.prevent_default();
                                state.ac_index.update(|i| *i = (*i + 1) % count);
                                return;
                            }
                            "ArrowUp" => {
                                ev.prevent_default();
                                state.ac_index.update(|i| *i = (*i + count - 1) % count);
                                return;
                            }
                            "Tab" => {
                                ev.prevent_default();
                                let idx = state.ac_index.get_untracked().min(count - 1);
                                let fn_name = docs[idx].name;
                                state.edit_draft.update(|d| {
                                    if prefix_idx <= d.len() {
                                        d.truncate(prefix_idx);
                                    }
                                    d.push_str(fn_name);
                                    d.push('(');
                                });
                                let new_len = state.edit_draft.with_untracked(|d| d.len());
                                state.edit_cursor.set(new_len);
                                state.formula_pick.set(None);
                                state.sync_active_editor_cursor(new_len);
                                return;
                            }
                            _ => {}
                        }
                    }
                }

                let (rows, cols) = state.sheet_dims();
                let (span_r, span_c) = cell_merge_span(state, coord);
                match key.as_str() {
                    "Enter" => {
                        ev.prevent_default();
                        state.commit_edit(coord, state.edit_draft.get_untracked());
                        let next_r = if shift {
                            coord.row.saturating_sub(1)
                        } else {
                            (coord.row + span_r).min(rows.saturating_sub(1))
                        };
                        let next_c = if shift {
                            coord.col
                        } else {
                            state.tab_origin_col.get_untracked().unwrap_or(coord.col)
                        };
                        state.tab_origin_col.set(None);
                        state.selection.set(Selection::single(resolve_cell_dest(state, CellCoord::new(next_r, next_c))));
                        state.focus_grid();
                    }
                    "Tab" => {
                        ev.prevent_default();
                        state.commit_edit(coord, state.edit_draft.get_untracked());
                        if !shift && state.tab_origin_col.get_untracked().is_none() {
                            state.tab_origin_col.set(Some(coord.col));
                        }
                        let next_c = if shift {
                            coord.col.saturating_sub(1)
                        } else {
                            (coord.col + span_c).min(cols.saturating_sub(1))
                        };
                        state.selection.set(Selection::single(resolve_cell_dest(state, CellCoord::new(coord.row, next_c))));
                        state.focus_grid();
                    }
                    "Escape" => {
                        ev.prevent_default();
                        state.tab_origin_col.set(None);
                        state.cancel_edit();
                    }
                    _ => {}
                }
            }
        />
    }
    .into_any()
}

fn render_grid_extend_bar(state: CellmateState) -> AnyView {
    view! {
        <div class="cm-grid-extend">
            <button
                class="cm-extend-btn"
                title="Append 50 blank rows to the bottom of this sheet"
                on:click=move |_| {
                    state.mutate_active_sheet(|sheet| {
                        sheet.rows += 50;
                    });
                }
            >
                "+ Add 50 rows"
            </button>

            <button
                class="cm-extend-btn"
                title="Append 10 blank columns to the right of this sheet"
                on:click=move |_| {
                    state.mutate_active_sheet(|sheet| {
                        sheet.cols += 10;
                    });
                }
            >
                "+ Add 10 columns"
            </button>

            <span class="cm-extend-meta">
                {move || {
                    let (r, c) = state.workbook.with(|wb| {
                        wb.sheets
                            .get(wb.active_sheet)
                            .map(|s| (s.rows, s.cols))
                            .unwrap_or((50, 26))
                    });
                    format!("{r} rows × {c} columns")
                }}
            </span>
        </div>
    }
    .into_any()
}

fn cell_merge_span(state: CellmateState, coord: CellCoord) -> (usize, usize) {
    state.workbook.with_untracked(|wb| {
        wb.sheets
            .get(wb.active_sheet)
            .and_then(|s| s.cells.get(&coord.to_a1()))
            .and_then(|c| c.style.merge_span)
            .map(|(rs, cs)| ((rs as usize).max(1), (cs as usize).max(1)))
            .unwrap_or((1, 1))
    })
}

fn resolve_cell_dest(state: CellmateState, coord: CellCoord) -> CellCoord {
    state.workbook.with_untracked(|wb| {
        wb.sheets
            .get(wb.active_sheet)
            .map(|s| resolve_merge_anchor(s, coord))
            .unwrap_or(coord)
    })
}

fn handle_grid_keydown(state: CellmateState, ev: ev::KeyboardEvent) {
    let key = ev.key();
    let ctrl = ev.ctrl_key() || ev.meta_key();
    let shift = ev.shift_key();
    let alt = ev.alt_key();

    // Capture rapid keystrokes typed during the brief frame before the inline editor receives focus
    if state.editing.get_untracked() {
        if state.active_editor_is_bar.get_untracked() {
            return;
        }
        let coord = state.selection.get_untracked().anchor;
        let (rows, cols) = state.sheet_dims();
        let (span_r, span_c) = cell_merge_span(state, coord);
        match key.as_str() {
            "Enter" => {
                ev.prevent_default();
                ev.stop_propagation();
                state.commit_edit(coord, state.edit_draft.get_untracked());
                let next_r = if shift {
                    coord.row.saturating_sub(1)
                } else {
                    (coord.row + span_r).min(rows.saturating_sub(1))
                };
                let next_c = if shift {
                    coord.col
                } else {
                    state.tab_origin_col.get_untracked().unwrap_or(coord.col)
                };
                state.tab_origin_col.set(None);
                state
                    .selection
                    .set(Selection::single(resolve_cell_dest(state, CellCoord::new(next_r, next_c))));
                state.focus_grid();
            }
            "Tab" => {
                ev.prevent_default();
                ev.stop_propagation();
                state.commit_edit(coord, state.edit_draft.get_untracked());
                if !shift && state.tab_origin_col.get_untracked().is_none() {
                    state.tab_origin_col.set(Some(coord.col));
                }
                let next_c = if shift {
                    coord.col.saturating_sub(1)
                } else {
                    (coord.col + span_c).min(cols.saturating_sub(1))
                };
                state
                    .selection
                    .set(Selection::single(resolve_cell_dest(state, CellCoord::new(coord.row, next_c))));
                state.focus_grid();
            }
            "Escape" => {
                ev.prevent_default();
                ev.stop_propagation();
                state.cancel_edit();
            }
            "Backspace" => {
                ev.prevent_default();
                ev.stop_propagation();
                state.edit_draft.update(|d| {
                    d.pop();
                });
                let len = state.edit_draft.with_untracked(|d| d.len());
                state.edit_cursor.set(len);
                state.schedule_focus_inline(Some(len));
            }
            other if !ctrl && !alt && other.chars().count() == 1 => {
                ev.prevent_default();
                ev.stop_propagation();
                state.edit_draft.update(|d| d.push_str(other));
                let len = state.edit_draft.with_untracked(|d| d.len());
                state.edit_cursor.set(len);
                state.schedule_focus_inline(Some(len));
            }
            _ => {}
        }
        return;
    }

    let (rows, cols) = state.sheet_dims();
    let max_r = rows.saturating_sub(1);
    let max_c = cols.saturating_sub(1);

    if ctrl {
        match key.to_ascii_lowercase().as_str() {
            "z" => {
                ev.prevent_default();
                ev.stop_propagation();
                if shift {
                    state.redo();
                } else {
                    state.undo();
                }
                return;
            }
            "y" => {
                ev.prevent_default();
                ev.stop_propagation();
                state.redo();
                return;
            }
            "c" => {
                ev.prevent_default();
                ev.stop_propagation();
                state.copy_current();
                return;
            }
            "x" => {
                ev.prevent_default();
                ev.stop_propagation();
                state.cut_current();
                return;
            }
            "v" => {
                // Intentionally allow native browser `paste` event to fire so external Excel/Sheets TSV works!
                return;
            }
            "d" => {
                ev.prevent_default();
                let sel = state.selection.get_untracked();
                state.mutate_active_sheet(|sheet| {
                    fill_down_selection(sheet, sel);
                });
                state.recorder.update(|r| {
                    r.record(MacroAction::FillDown {
                        range: sel.to_a1_range(),
                    });
                });
                return;
            }
            "r" => {
                ev.prevent_default();
                let sel = state.selection.get_untracked();
                state.mutate_active_sheet(|sheet| {
                    fill_right_selection(sheet, sel);
                });
                return;
            }
            "b" if !shift => {
                ev.prevent_default();
                let next = !state.active_cell_style().bold;
                state.apply_style_selection(move |st| st.bold = next);
                return;
            }
            "i" if !shift => {
                ev.prevent_default();
                let next = !state.active_cell_style().italic;
                state.apply_style_selection(move |st| st.italic = next);
                return;
            }
            "u" if !shift => {
                ev.prevent_default();
                let next = !state.active_cell_style().underline;
                state.apply_style_selection(move |st| st.underline = next);
                return;
            }
            "a" => {
                ev.prevent_default();
                let (mr, mc) = state.workbook.with_untracked(|wb| {
                    wb.sheets
                        .get(wb.active_sheet)
                        .map(populated_bounds)
                        .unwrap_or((0, 0))
                });
                let cur = state.selection.get_untracked();
                let target_end = if (mr == 0 && mc == 0)
                    || (cur.bounds() == (0, 0, mr, mc))
                {
                    CellCoord::new(max_r, max_c)
                } else {
                    CellCoord::new(mr, mc)
                };
                state.selection.set(Selection {
                    anchor: CellCoord::new(0, 0),
                    focus: target_end,
                });
                return;
            }
            "s" => {
                ev.prevent_default();
                let wb = state.workbook.get_untracked();
                state.persist_workbook(&wb, Some("Manual Snapshot"));
                state.ctx.toast_info("Version snapshot saved", "");
                return;
            }
            _ => return,
        }
    }

    if alt {
        return;
    }

    let sel = state.selection.get_untracked();
    let (span_r, span_c) = cell_merge_span(state, sel.anchor);

    match key.as_str() {
        "ArrowUp" => {
            ev.prevent_default();
            state.tab_origin_col.set(None);
            if shift {
                let nr = sel.focus.row.saturating_sub(1);
                state.selection.set(Selection {
                    anchor: sel.anchor,
                    focus: CellCoord::new(nr, sel.focus.col),
                });
            } else {
                let nr = sel.anchor.row.saturating_sub(1);
                state
                    .selection
                    .set(Selection::single(resolve_cell_dest(state, CellCoord::new(nr, sel.anchor.col))));
            }
        }
        "ArrowDown" => {
            ev.prevent_default();
            state.tab_origin_col.set(None);
            if shift {
                let nr = (sel.focus.row + 1).min(max_r);
                state.selection.set(Selection {
                    anchor: sel.anchor,
                    focus: CellCoord::new(nr, sel.focus.col),
                });
            } else {
                let nr = (sel.anchor.row + span_r).min(max_r);
                state
                    .selection
                    .set(Selection::single(resolve_cell_dest(state, CellCoord::new(nr, sel.anchor.col))));
            }
        }
        "ArrowLeft" => {
            ev.prevent_default();
            state.tab_origin_col.set(None);
            if shift {
                let nc = sel.focus.col.saturating_sub(1);
                state.selection.set(Selection {
                    anchor: sel.anchor,
                    focus: CellCoord::new(sel.focus.row, nc),
                });
            } else {
                let nc = sel.anchor.col.saturating_sub(1);
                state
                    .selection
                    .set(Selection::single(resolve_cell_dest(state, CellCoord::new(sel.anchor.row, nc))));
            }
        }
        "ArrowRight" => {
            ev.prevent_default();
            state.tab_origin_col.set(None);
            if shift {
                let nc = (sel.focus.col + 1).min(max_c);
                state.selection.set(Selection {
                    anchor: sel.anchor,
                    focus: CellCoord::new(sel.focus.row, nc),
                });
            } else {
                let nc = (sel.anchor.col + span_c).min(max_c);
                state
                    .selection
                    .set(Selection::single(resolve_cell_dest(state, CellCoord::new(sel.anchor.row, nc))));
            }
        }
        "Tab" => {
            ev.prevent_default();
            if !shift && state.tab_origin_col.get_untracked().is_none() {
                state.tab_origin_col.set(Some(sel.anchor.col));
            }
            let nc = if shift {
                sel.anchor.col.saturating_sub(1)
            } else {
                (sel.anchor.col + span_c).min(max_c)
            };
            state
                .selection
                .set(Selection::single(resolve_cell_dest(state, CellCoord::new(sel.anchor.row, nc))));
        }
        "Enter" => {
            ev.prevent_default();
            if shift {
                let nr = sel.anchor.row.saturating_sub(1);
                state
                    .selection
                    .set(Selection::single(resolve_cell_dest(state, CellCoord::new(nr, sel.anchor.col))));
            } else {
                state.start_edit_in_place(sel.anchor);
            }
        }
        "F2" => {
            ev.prevent_default();
            state.start_edit_in_place(sel.anchor);
        }
        "Delete" | "Backspace" => {
            ev.prevent_default();
            state.clear_current_contents();
        }
        "Escape" => {
            state.close_all_popups();
            state.copied_range.set(None);
            state.selection.set(Selection::single(sel.anchor));
        }
        "Home" => {
            ev.prevent_default();
            state
                .selection
                .set(Selection::single(CellCoord::new(sel.anchor.row, 0)));
        }
        other if other.chars().count() == 1 => {
            ev.prevent_default();
            ev.stop_propagation();
            state.start_edit_replace(sel.anchor, other.to_string());
        }
        _ => {}
    }
}

/// Apple frosted-glass right-click context menu for cells, rows, and columns.
#[component]
pub fn ContextMenuOverlay(state: CellmateState) -> impl IntoView {
    view! {
        {move || {
            let menu = state.context_menu.get()?;
            let (win_w, win_h) = web_sys::window()
                .map(|w| {
                    let iw = w.inner_width().ok().and_then(|v| v.as_f64()).unwrap_or(1280.0) as i32;
                    let ih = w.inner_height().ok().and_then(|v| v.as_f64()).unwrap_or(800.0) as i32;
                    (iw, ih)
                })
                .unwrap_or((1280, 800));
            let left = menu.x.clamp(8, (win_w - 236).max(8));
            let top = menu.y.clamp(8, (win_h - 420).max(8));
            let target = menu.target;

            let target_row = match target {
                ContextTarget::Cell(c) => c.row,
                ContextTarget::Row(r) => r,
                ContextTarget::Col(_) => state.selection.get_untracked().anchor.row,
            };
            let target_col = match target {
                ContextTarget::Cell(c) => c.col,
                ContextTarget::Col(c) => c,
                ContextTarget::Row(_) => state.selection.get_untracked().anchor.col,
            };

            Some(view! {
                <div
                    class="br-popover-backdrop"
                    on:click=move |_| state.context_menu.set(None)
                    on:contextmenu=move |ev: ev::MouseEvent| {
                        ev.prevent_default();
                        state.context_menu.set(None);
                    }
                />
                <div
                    class="br-popover br-menu cm-context-menu"
                    style=format!("left:{left}px;top:{top}px;")
                    on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                >
                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.cut_current();
                    }>
                        <span class="br-menu-item-left">"Cut"</span>
                        <span class="br-menu-shortcut">"⌘X"</span>
                    </button>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.copy_current();
                    }>
                        <span class="br-menu-item-left">"Copy"</span>
                        <span class="br-menu-shortcut">"⌘C"</span>
                    </button>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.paste_external_or_internal(None);
                    }>
                        <span class="br-menu-item-left">"Paste"</span>
                        <span class="br-menu-shortcut">"⌘V"</span>
                    </button>

                    <div class="br-menu-sep"></div>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.mutate_active_sheet(|sheet| insert_row_at(sheet, target_row));
                    }>
                        <span class="br-menu-item-left">"Insert Row Above"</span>
                    </button>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.mutate_active_sheet(|sheet| insert_row_at(sheet, target_row + 1));
                    }>
                        <span class="br-menu-item-left">"Insert Row Below"</span>
                    </button>

                    <button class="br-menu-item danger" on:click=move |_| {
                        state.context_menu.set(None);
                        state.mutate_active_sheet(|sheet| delete_row_at(sheet, target_row));
                    }>
                        <span class="br-menu-item-left">"Delete Row"</span>
                    </button>

                    <div class="br-menu-sep"></div>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.mutate_active_sheet(|sheet| insert_col_at(sheet, target_col));
                    }>
                        <span class="br-menu-item-left">"Insert Column Left"</span>
                    </button>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.mutate_active_sheet(|sheet| insert_col_at(sheet, target_col + 1));
                    }>
                        <span class="br-menu-item-left">"Insert Column Right"</span>
                    </button>

                    <button class="br-menu-item danger" on:click=move |_| {
                        state.context_menu.set(None);
                        state.mutate_active_sheet(|sheet| delete_col_at(sheet, target_col));
                    }>
                        <span class="br-menu-item-left">"Delete Column"</span>
                    </button>

                    <div class="br-menu-sep"></div>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        let eng = state.engine_memo.get_untracked().engine;
                        state.mutate_active_sheet(|sheet| {
                            let (max_r, max_c) = populated_bounds(sheet);
                            if max_r >= 2 {
                                sort_range_by_col(sheet, &eng, 1, 0, max_r, max_c.max(target_col), target_col, true);
                            }
                        });
                    }>
                        <span class="br-menu-item-left">"Sort A → Z"</span>
                    </button>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        let eng = state.engine_memo.get_untracked().engine;
                        state.mutate_active_sheet(|sheet| {
                            let (max_r, max_c) = populated_bounds(sheet);
                            if max_r >= 2 {
                                sort_range_by_col(sheet, &eng, 1, 0, max_r, max_c.max(target_col), target_col, false);
                            }
                        });
                    }>
                        <span class="br-menu-item-left">"Sort Z → A"</span>
                    </button>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.auto_fit_col(target_col);
                    }>
                        <span class="br-menu-item-left">"Auto-Fit Column Width"</span>
                    </button>

                    <div class="br-menu-sep"></div>

                    <button class="br-menu-item" on:click=move |_| {
                        state.context_menu.set(None);
                        state.clear_current_formatting();
                    }>
                        <span class="br-menu-item-left">"Clear Formatting"</span>
                    </button>

                    <button class="br-menu-item danger" on:click=move |_| {
                        state.context_menu.set(None);
                        state.clear_current_contents();
                    }>
                        <span class="br-menu-item-left">"Clear Contents"</span>
                        <span class="br-menu-shortcut">"Del"</span>
                    </button>
                </div>
            })
        }}
    }
}
