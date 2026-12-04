use boredroom_core::{new_id, BoredError, CellAlign, HumorLevel, NumberFormat};
use boredroom_formulas::{format_number, search_functions, CellCoord, CellValue};
use boredroom_macros::{MacroAction, TextAlign as MacroTextAlign};
use leptos::ev;
use leptos::prelude::*;
use wasm_bindgen::JsCast;

use crate::model::{
    extract_formula_autocomplete_query, populated_bounds, sort_range_by_col, CondOp,
    ConditionalRule, Selection,
};
use crate::state::{
    utf16_to_byte_offset, CellmateState, HeaderMenu, SidePanel, ToolbarPopover,
};

const TEXT_COLOR_SWATCHES: &[(&str, &str)] = &[
    ("Default", ""),
    ("Ink", "#1D1D1F"),
    ("Muted", "#6B7280"),
    ("Blue", "#0071E3"),
    ("Green", "#1D9A6C"),
    ("Amber", "#C97A00"),
    ("Red", "#D93025"),
    ("Purple", "#7C3AED"),
    ("Teal", "#0891B2"),
    ("Pink", "#BE185D"),
    ("Navy", "#1E3A8A"),
    ("Forest", "#166534"),
    ("Brown", "#78350F"),
    ("White", "#FFFFFF"),
];

const FILL_COLOR_SWATCHES: &[(&str, &str)] = &[
    ("None", ""),
    ("Slate", "#f1f5f9"),
    ("Stone", "#f5f5f4"),
    ("Sky", "#e0f2fe"),
    ("Blue", "#e8f0fe"),
    ("Indigo", "#eef2ff"),
    ("Sage", "#dcfce7"),
    ("Mint", "#d1fae5"),
    ("Amber", "#fef3c7"),
    ("Peach", "#ffedd5"),
    ("Rose", "#fde8e8"),
    ("Pink", "#fce7f3"),
    ("Lavender", "#f3e8ff"),
    ("Cyan", "#cffafe"),
];

const FONT_SIZES: &[u8] = &[10, 11, 12, 13, 14, 16, 18, 20, 24];

#[component]
pub fn CellmateToolbar(state: CellmateState) -> impl IntoView {
    let toggle_pop = move |pop: ToolbarPopover, ev: ev::MouseEvent| {
        ev.stop_propagation();
        state.open_menu.set(HeaderMenu::None);
        state.context_menu.set(None);
        state.toolbar_popover.update(|cur| {
            *cur = if *cur == pop { ToolbarPopover::None } else { pop };
        });
    };

    view! {
        <div class="br-tool-bar cm-toolbar">
            <div class="cm-toolbar-scroll">
                // Undo / Redo
                <button
                    class="br-tool-btn cm-tb-icon-btn"
                    title="Undo (Ctrl/Cmd+Z)"
                    disabled=move || state.undo_stack.with(|s| s.is_empty())
                    on:click=move |_| state.undo()
                >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M4.5 6.5H10a3.5 3.5 0 1 1 0 7H7.5"/>
                        <path d="M6.5 4L3.5 6.5L6.5 9"/>
                    </svg>
                </button>
                <button
                    class="br-tool-btn cm-tb-icon-btn"
                    title="Redo (Ctrl/Cmd+Shift+Z)"
                    disabled=move || state.redo_stack.with(|s| s.is_empty())
                    on:click=move |_| state.redo()
                >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M11.5 6.5H6a3.5 3.5 0 1 0 0 7h2.5"/>
                        <path d="M9.5 4l3 2.5-3 2.5"/>
                    </svg>
                </button>

                <span class="br-tool-sep"></span>

                // Number Formats: $, %, .0, .00, Format select
                {number_format_group(state)}

                <span class="br-tool-sep"></span>

                // Font Size select
                <select
                    class="br-tool-select cm-tb-size-select"
                    title="Font Size"
                    aria-label="Font Size"
                    prop:value=move || state.active_cell_style().font_size.unwrap_or(13).to_string()
                    on:change=move |ev| {
                        if let Ok(sz) = event_target_value(&ev).parse::<u8>() {
                            let val = if sz == 13 { None } else { Some(sz) };
                            state.apply_style_selection(move |st| st.font_size = val);
                        }
                    }
                >
                    {FONT_SIZES.iter().map(|&sz| {
                        view! { <option value=sz.to_string()>{sz}</option> }
                    }).collect_view()}
                </select>

                <span class="br-tool-sep"></span>

                // Text Styles: B I U S
                {text_style_group(state)}

                <span class="br-tool-sep"></span>

                // Text Color, Fill Color, Borders
                {color_and_border_group(state, toggle_pop)}

                <span class="br-tool-sep"></span>

                // Align (L / C / R), Wrap, Merge
                {layout_group(state)}

                <span class="br-tool-sep"></span>

                // Freeze Row 1, Sort/Filter, Chart, Macros
                {data_and_drawer_group(state, toggle_pop)}
            </div>
        </div>
    }
}

fn number_format_group(state: CellmateState) -> AnyView {
    let apply_nf = move |nf: NumberFormat, hint: &'static str| {
        let sel = state.selection.get_untracked();
        state.apply_style_selection(move |st| st.number_format = nf);
        state.recorder.update(|r| {
            r.record(MacroAction::FormatRange {
                range: sel.to_a1_range(),
                bold: None,
                align: None,
                bg: None,
                num_fmt: Some(hint.to_string()),
            });
        });
    };

    view! {
        <div class="br-tool-group">
            <button
                class=move || if state.active_cell_style().number_format == NumberFormat::Currency { "br-tool-btn cm-tb-icon-btn cm-tb-mono active" } else { "br-tool-btn cm-tb-icon-btn cm-tb-mono" }
                title="Format as Currency ($)"
                on:click=move |_| apply_nf(NumberFormat::Currency, "$#,##0.00")
            >"$"</button>

            <button
                class=move || if state.active_cell_style().number_format == NumberFormat::Percent { "br-tool-btn cm-tb-icon-btn cm-tb-mono active" } else { "br-tool-btn cm-tb-icon-btn cm-tb-mono" }
                title="Format as Percent (%)"
                on:click=move |_| apply_nf(NumberFormat::Percent, "0.0%")
            >"%"</button>

            <button
                class=move || if state.active_cell_style().number_format == NumberFormat::Integer { "br-tool-btn cm-tb-icon-btn cm-tb-mono active" } else { "br-tool-btn cm-tb-icon-btn cm-tb-mono" }
                title="Integer format (.0)"
                on:click=move |_| apply_nf(NumberFormat::Integer, "#,##0")
            >".0"</button>

            <button
                class=move || if state.active_cell_style().number_format == NumberFormat::Decimal2 { "br-tool-btn cm-tb-icon-btn cm-tb-mono active" } else { "br-tool-btn cm-tb-icon-btn cm-tb-mono" }
                title="2 Decimal places (.00)"
                on:click=move |_| apply_nf(NumberFormat::Decimal2, "#,##0.00")
            >".00"</button>

            <select
                class="br-tool-select cm-tb-select"
                title="Number Format"
                aria-label="Number Format"
                prop:value=move || match state.active_cell_style().number_format {
                    NumberFormat::General => "general",
                    NumberFormat::Currency => "currency",
                    NumberFormat::Percent => "percent",
                    NumberFormat::Decimal2 => "decimal2",
                    NumberFormat::Integer => "integer",
                }
                on:change=move |ev| {
                    let (nf, hint) = match event_target_value(&ev).as_str() {
                        "currency" => (NumberFormat::Currency, "$#,##0.00"),
                        "percent" => (NumberFormat::Percent, "0.0%"),
                        "decimal2" => (NumberFormat::Decimal2, "#,##0.00"),
                        "integer" => (NumberFormat::Integer, "#,##0"),
                        _ => (NumberFormat::General, "general"),
                    };
                    apply_nf(nf, hint);
                }
            >
                <option value="general">"Format"</option>
                <option value="currency">"Currency"</option>
                <option value="percent">"Percent"</option>
                <option value="decimal2">"Decimal"</option>
                <option value="integer">"Integer"</option>
            </select>
        </div>
    }
    .into_any()
}

fn text_style_group(state: CellmateState) -> AnyView {
    view! {
        <div class="br-tool-group">
            <button
                class=move || if state.active_cell_style().bold { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                style="font-weight:700"
                title="Bold (Ctrl/Cmd+B)"
                on:click=move |_| {
                    let sel = state.selection.get_untracked();
                    let next = !state.active_cell_style().bold;
                    state.apply_style_selection(move |st| st.bold = next);
                    state.recorder.update(|r| {
                        r.record(MacroAction::FormatRange {
                            range: sel.to_a1_range(),
                            bold: Some(next),
                            align: None,
                            bg: None,
                            num_fmt: None,
                        });
                    });
                }
            >"B"</button>

            <button
                class=move || if state.active_cell_style().italic { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                style="font-style:italic;font-family:var(--font-serif)"
                title="Italic (Ctrl/Cmd+I)"
                on:click=move |_| {
                    let next = !state.active_cell_style().italic;
                    state.apply_style_selection(move |st| st.italic = next);
                }
            >"I"</button>

            <button
                class=move || if state.active_cell_style().underline { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                style="text-decoration:underline"
                title="Underline (Ctrl/Cmd+U)"
                on:click=move |_| {
                    let next = !state.active_cell_style().underline;
                    state.apply_style_selection(move |st| st.underline = next);
                }
            >"U"</button>

            <button
                class=move || if state.active_cell_style().strikethrough { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                style="text-decoration:line-through"
                title="Strikethrough"
                on:click=move |_| {
                    let next = !state.active_cell_style().strikethrough;
                    state.apply_style_selection(move |st| st.strikethrough = next);
                }
            >"S"</button>
        </div>
    }
    .into_any()
}

fn color_and_border_group<F>(state: CellmateState, toggle_pop: F) -> AnyView
where
    F: Fn(ToolbarPopover, ev::MouseEvent) + Copy + 'static,
{
    view! {
        <div class="br-tool-group">
            // Text Color Popover
            <div class="br-popover-anchor">
                <button
                    class=move || if state.toolbar_popover.get() == ToolbarPopover::TextColor { "br-tool-btn cm-tb-icon-btn cm-color-btn active" } else { "br-tool-btn cm-tb-icon-btn cm-color-btn" }
                    title="Text Color"
                    on:click=move |ev| toggle_pop(ToolbarPopover::TextColor, ev)
                >
                    <span style="font-size:11.5px;font-weight:700;line-height:1">"A"</span>
                    <span
                        class="cm-color-bar"
                        style=move || {
                            let c = state.active_cell_style().text_color.unwrap_or_else(|| "var(--text-primary)".into());
                            format!("background:{c};")
                        }
                    ></span>
                </button>

                <Show when=move || state.toolbar_popover.get() == ToolbarPopover::TextColor>
                    <div class="br-popover-backdrop" on:click=move |_| state.toolbar_popover.set(ToolbarPopover::None) />
                    <div class="br-popover cm-swatch-popover" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                        <span class="cm-section-label">"Text Color"</span>
                        <div class="cm-swatch-grid">
                            {TEXT_COLOR_SWATCHES.iter().map(|(label, hex)| {
                                let hex_val = (*hex).to_string();
                                let bg = if hex.is_empty() {
                                    "linear-gradient(135deg, transparent 44%, #D93025 48%, #D93025 52%, transparent 56%)".to_string()
                                } else {
                                    (*hex).to_string()
                                };
                                view! {
                                    <button
                                        class="cm-swatch"
                                        style=format!("background:{bg}")
                                        title=*label
                                        on:click=move |_| {
                                            let next = if hex_val.is_empty() { None } else { Some(hex_val.clone()) };
                                            state.apply_style_selection(move |st| st.text_color = next.clone());
                                            state.toolbar_popover.set(ToolbarPopover::None);
                                        }
                                    />
                                }
                            }).collect_view()}
                        </div>
                    </div>
                </Show>
            </div>

            // Fill Color Popover
            <div class="br-popover-anchor">
                <button
                    class=move || if state.toolbar_popover.get() == ToolbarPopover::FillColor { "br-tool-btn cm-tb-icon-btn cm-color-btn active" } else { "br-tool-btn cm-tb-icon-btn cm-color-btn" }
                    title="Fill Color"
                    on:click=move |ev| toggle_pop(ToolbarPopover::FillColor, ev)
                >
                    <svg width="13" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M2.5 8.5L7.5 3.5l5 5-5 5-5-5z"/>
                        <path d="M5.5 1.5l2 2"/>
                        <path d="M13.5 11.5c0 1.1-.8 2-1.5 2s-1.5-.9-1.5-2 1.5-2.5 1.5-2.5 1.5 1.4 1.5 2.5z"/>
                    </svg>
                    <span
                        class="cm-color-bar"
                        style=move || {
                            let c = state.active_cell_style().bg_color.unwrap_or_else(|| "var(--border-strong)".into());
                            format!("background:{c};")
                        }
                    ></span>
                </button>

                <Show when=move || state.toolbar_popover.get() == ToolbarPopover::FillColor>
                    <div class="br-popover-backdrop" on:click=move |_| state.toolbar_popover.set(ToolbarPopover::None) />
                    <div class="br-popover cm-swatch-popover" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                        <span class="cm-section-label">"Fill Color"</span>
                        <div class="cm-swatch-grid">
                            {FILL_COLOR_SWATCHES.iter().map(|(label, hex)| {
                                let hex_val = (*hex).to_string();
                                let bg = if hex.is_empty() {
                                    "linear-gradient(135deg, transparent 44%, #D93025 48%, #D93025 52%, transparent 56%)".to_string()
                                } else {
                                    (*hex).to_string()
                                };
                                view! {
                                    <button
                                        class="cm-swatch"
                                        style=format!("background:{bg}")
                                        title=*label
                                        on:click=move |_| {
                                            let sel = state.selection.get_untracked();
                                            let next = if hex_val.is_empty() { None } else { Some(hex_val.clone()) };
                                            let rec_bg = next.clone();
                                            state.apply_style_selection(move |st| st.bg_color = next.clone());
                                            if let Some(bg_hex) = rec_bg {
                                                state.recorder.update(|r| {
                                                    r.record(MacroAction::FormatRange {
                                                        range: sel.to_a1_range(),
                                                        bold: None,
                                                        align: None,
                                                        bg: Some(bg_hex),
                                                        num_fmt: None,
                                                    });
                                                });
                                            }
                                            state.toolbar_popover.set(ToolbarPopover::None);
                                        }
                                    />
                                }
                            }).collect_view()}
                        </div>
                    </div>
                </Show>
            </div>

            // Borders Popover (All / Bottom / Clear)
            <div class="br-popover-anchor">
                <button
                    class=move || {
                        let st = state.active_cell_style();
                        if state.toolbar_popover.get() == ToolbarPopover::Borders || st.border_all || st.border_bottom {
                            "br-tool-btn cm-tb-icon-btn active"
                        } else {
                            "br-tool-btn cm-tb-icon-btn"
                        }
                    }
                    title="Cell Borders (All / Bottom / Clear)"
                    on:click=move |ev| toggle_pop(ToolbarPopover::Borders, ev)
                >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
                        <rect x="2.5" y="2.5" width="11" height="11" rx="1"/>
                        <line x1="8" y1="2.5" x2="8" y2="13.5"/>
                        <line x1="2.5" y1="8" x2="13.5" y2="8"/>
                    </svg>
                </button>

                <Show when=move || state.toolbar_popover.get() == ToolbarPopover::Borders>
                    <div class="br-popover-backdrop" on:click=move |_| state.toolbar_popover.set(ToolbarPopover::None) />
                    <div class="br-popover br-menu" style="min-width:170px" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                        <button
                            class="br-menu-item"
                            on:click=move |_| {
                                state.apply_style_selection(|st| {
                                    st.border_all = true;
                                    st.border_bottom = false;
                                });
                                state.toolbar_popover.set(ToolbarPopover::None);
                            }
                        >
                            <span class="br-menu-item-left">"All Borders"</span>
                        </button>
                        <button
                            class="br-menu-item"
                            on:click=move |_| {
                                state.apply_style_selection(|st| {
                                    st.border_all = false;
                                    st.border_bottom = true;
                                });
                                state.toolbar_popover.set(ToolbarPopover::None);
                            }
                        >
                            <span class="br-menu-item-left">"Bottom Border"</span>
                        </button>
                        <div class="br-menu-sep"></div>
                        <button
                            class="br-menu-item"
                            on:click=move |_| {
                                state.apply_style_selection(|st| {
                                    st.border_all = false;
                                    st.border_bottom = false;
                                });
                                state.toolbar_popover.set(ToolbarPopover::None);
                            }
                        >
                            <span class="br-menu-item-left">"Clear Borders"</span>
                        </button>
                    </div>
                </Show>
            </div>
        </div>
    }
    .into_any()
}

fn layout_group(state: CellmateState) -> AnyView {
    let set_align = move |align: CellAlign, macro_align: MacroTextAlign| {
        let sel = state.selection.get_untracked();
        state.apply_style_selection(move |st| st.align = align);
        state.recorder.update(|r| {
            r.record(MacroAction::FormatRange {
                range: sel.to_a1_range(),
                bold: None,
                align: Some(macro_align),
                bg: None,
                num_fmt: None,
            });
        });
    };

    view! {
        <div class="br-tool-group">
            <button
                class=move || if state.active_cell_style().align == CellAlign::Left { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                title="Align Left"
                on:click=move |_| set_align(CellAlign::Left, MacroTextAlign::Left)
            >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
                    <line x1="2.5" y1="4" x2="13.5" y2="4"/>
                    <line x1="2.5" y1="8" x2="9.5" y2="8"/>
                    <line x1="2.5" y1="12" x2="12" y2="12"/>
                </svg>
            </button>

            <button
                class=move || if state.active_cell_style().align == CellAlign::Center { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                title="Align Center"
                on:click=move |_| set_align(CellAlign::Center, MacroTextAlign::Center)
            >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
                    <line x1="2.5" y1="4" x2="13.5" y2="4"/>
                    <line x1="4.5" y1="8" x2="11.5" y2="8"/>
                    <line x1="3.5" y1="12" x2="12.5" y2="12"/>
                </svg>
            </button>

            <button
                class=move || if state.active_cell_style().align == CellAlign::Right { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                title="Align Right"
                on:click=move |_| set_align(CellAlign::Right, MacroTextAlign::Right)
            >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
                    <line x1="2.5" y1="4" x2="13.5" y2="4"/>
                    <line x1="6.5" y1="8" x2="13.5" y2="8"/>
                    <line x1="4" y1="12" x2="13.5" y2="12"/>
                </svg>
            </button>

            <button
                class=move || if state.active_cell_style().wrap_text { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                title="Wrap Text"
                on:click=move |_| {
                    let next = !state.active_cell_style().wrap_text;
                    state.apply_style_selection(move |st| st.wrap_text = next);
                }
            >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="2.5" y1="4" x2="13.5" y2="4"/>
                    <path d="M2.5 8h8.5a2 2 0 1 1 0 4H8.5"/>
                    <path d="M10 10.5L8.2 12l1.8 1.5"/>
                    <line x1="2.5" y1="12" x2="5.5" y2="12"/>
                </svg>
            </button>

            <button
                class=move || if state.active_cell_style().merge_span.is_some() { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                title="Merge / Unmerge Selected Cells"
                on:click=move |_| state.toggle_merge_current()
            >
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="2" y="3" width="12" height="10" rx="1.2"/>
                    <path d="M5.5 8h5"/>
                    <path d="M6.8 6.5L5.2 8l1.6 1.5"/>
                    <path d="M9.2 6.5L10.8 8L9.2 9.5"/>
                </svg>
            </button>
        </div>
    }
    .into_any()
}

fn data_and_drawer_group<F>(state: CellmateState, toggle_pop: F) -> AnyView
where
    F: Fn(ToolbarPopover, ev::MouseEvent) + Copy + 'static,
{
    view! {
        <div class="br-tool-group">
            <button
                class=move || if state.freeze_header.get() { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                title="Freeze Row 1"
                on:click=move |_| state.freeze_header.update(|v| *v = !*v)
            >
                <span>"Freeze Row 1"</span>
            </button>

            <div class="br-popover-anchor">
                <button
                    class=move || {
                        let active = state.toolbar_popover.get() == ToolbarPopover::SortFilter
                            || state.filter_bar_open.get()
                            || !state.filter_text.with(|s| s.is_empty());
                        if active { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                    }
                    title="Sort & Filter"
                    on:click=move |ev| toggle_pop(ToolbarPopover::SortFilter, ev)
                >
                    <span>"Sort / Filter"</span>
                </button>

                <Show when=move || state.toolbar_popover.get() == ToolbarPopover::SortFilter>
                    <div class="br-popover-backdrop" on:click=move |_| state.toolbar_popover.set(ToolbarPopover::None) />
                    <div class="br-popover br-menu br-menu-right" style="min-width:196px" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                        <button
                            class="br-menu-item"
                            on:click=move |_| {
                                state.toolbar_popover.set(ToolbarPopover::None);
                                let col = state.selection.get_untracked().anchor.col;
                                let eng = state.engine_memo.get_untracked().engine;
                                state.mutate_active_sheet(|sheet| {
                                    let (max_r, max_c) = populated_bounds(sheet);
                                    if max_r >= 2 {
                                        sort_range_by_col(sheet, &eng, 1, 0, max_r, max_c.max(col), col, true);
                                    }
                                });
                            }
                        >
                            <span class="br-menu-item-left">"Sort Column A → Z"</span>
                        </button>
                        <button
                            class="br-menu-item"
                            on:click=move |_| {
                                state.toolbar_popover.set(ToolbarPopover::None);
                                let col = state.selection.get_untracked().anchor.col;
                                let eng = state.engine_memo.get_untracked().engine;
                                state.mutate_active_sheet(|sheet| {
                                    let (max_r, max_c) = populated_bounds(sheet);
                                    if max_r >= 2 {
                                        sort_range_by_col(sheet, &eng, 1, 0, max_r, max_c.max(col), col, false);
                                    }
                                });
                            }
                        >
                            <span class="br-menu-item-left">"Sort Column Z → A"</span>
                        </button>
                        <div class="br-menu-sep"></div>
                        <button
                            class="br-menu-item"
                            on:click=move |_| {
                                state.toolbar_popover.set(ToolbarPopover::None);
                                state.filter_bar_open.update(|v| *v = !*v);
                            }
                        >
                            <span class="br-menu-item-left">"Filter Rows Bar"</span>
                            {move || state.filter_bar_open.get().then(|| view! { <span class="br-menu-shortcut">"✓"</span> })}
                        </button>
                        <button
                            class="br-menu-item"
                            on:click=move |_| {
                                state.toolbar_popover.set(ToolbarPopover::None);
                                state.cond_bar_open.update(|v| *v = !*v);
                            }
                        >
                            <span class="br-menu-item-left">"Conditional Rules"</span>
                            {move || state.cond_bar_open.get().then(|| view! { <span class="br-menu-shortcut">"✓"</span> })}
                        </button>
                    </div>
                </Show>
            </div>

            <button
                class=move || if state.side_panel.get() == SidePanel::Charts { "br-tool-btn cm-tb-icon-btn active" } else { "br-tool-btn cm-tb-icon-btn" }
                title="Live SVG Charts"
                on:click=move |_| state.side_panel.update(|p| {
                    *p = if *p == SidePanel::Charts { SidePanel::None } else { SidePanel::Charts };
                })
            >
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
                    <line x1="3.5" y1="13" x2="3.5" y2="8"/>
                    <line x1="8" y1="13" x2="8" y2="4"/>
                    <line x1="12.5" y1="13" x2="12.5" y2="6.5"/>
                </svg>
                <span>"Chart"</span>
            </button>

            <button
                class=move || {
                    if state.recorder.with(|r| r.is_recording()) {
                        "br-tool-btn cm-tb-icon-btn cm-rec-btn"
                    } else if state.side_panel.get() == SidePanel::Macros {
                        "br-tool-btn cm-tb-icon-btn active"
                    } else {
                        "br-tool-btn cm-tb-icon-btn"
                    }
                }
                title="Macro Recorder & Rust Script Runner"
                on:click=move |_| state.side_panel.update(|p| {
                    *p = if *p == SidePanel::Macros { SidePanel::None } else { SidePanel::Macros };
                })
            >
                {move || if state.recorder.with(|r| r.is_recording()) {
                    view! { <span class="cm-rec-dot"></span><span>"Rec"</span> }.into_any()
                } else {
                    view! { <span>"Macros"</span> }.into_any()
                }}
            </button>
        </div>
    }
    .into_any()
}

/// Progressive-disclosure Filter & Conditional Formatting sub-strip (only shown when toggled on).
#[component]
pub fn FilterAndCondStrip(state: CellmateState) -> impl IntoView {
    view! {
        <Show when=move || {
            state.filter_bar_open.get()
                || state.cond_bar_open.get()
                || !state.filter_text.with(|s| s.is_empty())
                || !state.cond_rules.with(|r| r.is_empty())
        }>
            <div class="cm-sub-strip">
                <Show when=move || state.filter_bar_open.get() || !state.filter_text.with(|s| s.is_empty())>
                    <span style="color:var(--text-muted);font-weight:500">"Filter:"</span>
                    <input
                        type="text"
                        class="cm-strip-input"
                        style="width:170px"
                        placeholder="Match any cell in row…"
                        prop:value=move || state.filter_text.get()
                        on:input=move |ev| state.filter_text.set(event_target_value(&ev))
                    />
                    <Show when=move || !state.filter_text.with(|s| s.is_empty())>
                        <button
                            class="br-tool-btn cm-tb-icon-btn"
                            on:click=move |_| state.filter_text.set(String::new())
                        >"Clear"</button>
                    </Show>
                </Show>

                <Show when=move || state.cond_bar_open.get() || !state.cond_rules.with(|r| r.is_empty())>
                    <span style="color:var(--text-muted);font-weight:500">"Highlight >"</span>
                    <input
                        type="text"
                        class="cm-strip-input"
                        style="width:68px"
                        prop:value=move || state.cond_threshold.get()
                        on:input=move |ev| state.cond_threshold.set(event_target_value(&ev))
                    />
                    <select
                        class="br-tool-select cm-tb-select"
                        on:change=move |ev| state.cond_bg.set(event_target_value(&ev))
                    >
                        <option value="#fde8e8">"Rose"</option>
                        <option value="#dcfce7">"Sage"</option>
                        <option value="#fef3c7">"Amber"</option>
                        <option value="#e0f2fe">"Sky"</option>
                    </select>
                    <button
                        class="br-tool-btn cm-tb-icon-btn"
                        on:click=move |_| {
                            let Ok(thr) = state.cond_threshold.get_untracked().trim().parse::<f64>() else {
                                state.ctx.toast_error(&BoredError::invalid_input("Enter a numeric threshold."));
                                return;
                            };
                            let sel = state.selection.get_untracked();
                            let range = if sel.is_single() { "*".to_string() } else { sel.to_a1_range() };
                            let bg = state.cond_bg.get_untracked();
                            state.cond_rules.update(|rules| {
                                rules.push(ConditionalRule {
                                    id: new_id("cf"),
                                    range: range.clone(),
                                    op: CondOp::GreaterThan,
                                    threshold: thr,
                                    bg_color: bg.clone(),
                                });
                            });
                            state.recorder.update(|rec| {
                                rec.record(MacroAction::HighlightAboveThreshold {
                                    range,
                                    threshold: thr,
                                    bg,
                                });
                            });
                        }
                    >"+ Rule"</button>

                    {move || state.cond_rules.get().into_iter().map(|rule| {
                        let rid = rule.id.clone();
                        let label = format!("{} {} {}", rule.range, rule.op.symbol(), format_number(rule.threshold));
                        view! {
                            <span class="cm-cond-chip">
                                <span style=format!("width:8px;height:8px;border-radius:50%;background:{}", rule.bg_color)></span>
                                <span>{label}</span>
                                <button
                                    style="border:none;background:transparent;cursor:pointer;padding:0 2px;color:var(--text-muted)"
                                    on:click=move |_| state.cond_rules.update(|list| list.retain(|r| r.id != rid))
                                >"×"</button>
                            </span>
                        }
                    }).collect_view()}
                </Show>

                <button
                    class="br-tool-btn cm-tb-icon-btn"
                    style="margin-left:auto"
                    title="Hide strip"
                    on:click=move |_| {
                        state.filter_bar_open.set(false);
                        state.cond_bar_open.set(false);
                    }
                >"×"</button>
            </div>
        </Show>
    }
}

/// Sleek 32px Google Sheets Formula Bar + Live Autocomplete + Error Banner.
#[component]
pub fn FormulaBar(state: CellmateState) -> impl IntoView {
    let active_error = Memo::new(move |_| {
        let coord = state.selection.get().anchor;
        let snap = state.engine_memo.get();
        match snap.engine.get_value(coord) {
            CellValue::Error(e) => Some(e),
            _ => None,
        }
    });

    let ac_suggestions = Memo::new(move |_| {
        let draft = state.edit_draft.get();
        if let Some((prefix_idx, query)) = extract_formula_autocomplete_query(&draft) {
            let docs = search_functions(&query);
            if !docs.is_empty() {
                return Some((prefix_idx, docs.into_iter().take(7).collect::<Vec<_>>()));
            }
        }
        None
    });

    let sync_cursor_from_ev = move |ev_target: Option<web_sys::EventTarget>| {
        if let Some(target) = ev_target {
            if let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() {
                let val = input.value();
                if let Ok(Some(pos)) = input.selection_start() {
                    state.edit_cursor.set(utf16_to_byte_offset(&val, pos));
                }
            }
        }
    };

    view! {
        <div class="cm-formula-bar">
            <span class="cm-name-box" title="Active cell or range">
                {move || state.selection.get().to_a1_range()}
            </span>
            <span class=move || {
                if state.edit_draft.with(|d| d.trim_start().starts_with('=')) {
                    "cm-fx-badge is-formula"
                } else {
                    "cm-fx-badge"
                }
            }>"fx"</span>

            <input
                node_ref=state.formula_input_ref
                type="text"
                class="cm-formula-input"
                placeholder="Type a value or formula (e.g. =SUM(A1:A10))"
                prop:value=move || state.edit_draft.get()
                on:focus=move |ev: ev::FocusEvent| {
                    state.active_editor_is_bar.set(true);
                    state.editing.set(true);
                    sync_cursor_from_ev(ev.target());
                }
                on:click=move |ev: ev::MouseEvent| {
                    state.formula_pick.set(None);
                    sync_cursor_from_ev(ev.target());
                }
                on:keyup=move |ev: ev::KeyboardEvent| {
                    sync_cursor_from_ev(ev.target());
                }
                on:input=move |ev| {
                    let next = event_target_value(&ev);
                    state.edit_draft.set(next.clone());
                    state.formula_pick.set(None);
                    state.ac_index.set(0);
                    state.editing.set(true);
                    state.active_editor_is_bar.set(true);
                    sync_cursor_from_ev(ev.target());
                }
                on:keydown=move |ev: ev::KeyboardEvent| {
                    let key = ev.key();
                    let shift = ev.shift_key();
                    let ac = ac_suggestions.get_untracked();

                    if let Some((prefix_idx, ref docs)) = ac {
                        match key.as_str() {
                            "ArrowDown" => {
                                ev.prevent_default();
                                let len = docs.len();
                                state.ac_index.update(|i| *i = (*i + 1) % len);
                                return;
                            }
                            "ArrowUp" => {
                                ev.prevent_default();
                                let len = docs.len();
                                state.ac_index.update(|i| *i = (*i + len - 1) % len);
                                return;
                            }
                            "Tab" => {
                                ev.prevent_default();
                                let idx = state.ac_index.get_untracked().min(docs.len().saturating_sub(1));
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

                    match key.as_str() {
                        "Enter" => {
                            ev.prevent_default();
                            let coord = state.selection.get_untracked().anchor;
                            state.commit_edit(coord, state.edit_draft.get_untracked());
                            let (rows, _) = state.sheet_dims();
                            let next_r = if shift {
                                coord.row.saturating_sub(1)
                            } else {
                                (coord.row + 1).min(rows.saturating_sub(1))
                            };
                            let next_c = if shift {
                                coord.col
                            } else {
                                state.tab_origin_col.get_untracked().unwrap_or(coord.col)
                            };
                            state.tab_origin_col.set(None);
                            state.selection.set(Selection::single(CellCoord::new(next_r, next_c)));
                            state.focus_grid();
                        }
                        "Tab" => {
                            ev.prevent_default();
                            let coord = state.selection.get_untracked().anchor;
                            state.commit_edit(coord, state.edit_draft.get_untracked());
                            let (_, cols) = state.sheet_dims();
                            let next_c = if shift {
                                coord.col.saturating_sub(1)
                            } else {
                                (coord.col + 1).min(cols.saturating_sub(1))
                            };
                            state.selection.set(Selection::single(CellCoord::new(coord.row, next_c)));
                            state.focus_grid();
                        }
                        "Escape" => {
                            ev.prevent_default();
                            state.cancel_edit();
                        }
                        _ => {}
                    }
                }
            />

            // Formula Autocomplete Popover
            {move || {
                if !state.editing.get() {
                    return None;
                }
                let active_idx = state.ac_index.get();
                ac_suggestions.get().map(|(prefix_idx, docs)| {
                    view! {
                        <div class="cm-autocomplete">
                            {docs.into_iter().enumerate().map(move |(i, doc)| {
                                let fn_name = doc.name;
                                let cls = if i == active_idx { "cm-ac-item active" } else { "cm-ac-item" };
                                view! {
                                    <button
                                        class=cls
                                        on:mousedown=move |ev: ev::MouseEvent| {
                                            ev.prevent_default();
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
                                        }
                                    >
                                        <div class="cm-ac-top">
                                            <span class="cm-ac-sig">{doc.signature}</span>
                                            <span class="cm-ac-cat">{doc.category}</span>
                                        </div>
                                        <span class="cm-ac-desc">{doc.summary}</span>
                                    </button>
                                }
                            }).collect_view()}
                        </div>
                    }
                })
            }}
        </div>

        // Clear-First, Funny-Second Error Strip
        {move || active_error.get().map(|err| {
            let show_quip = state.ctx.settings.with(|s| s.humor == HumorLevel::Full);
            view! {
                <div class="cm-error-banner">
                    <span class="cm-err-code">{err.code()}</span>
                    <span class="cm-err-clear">{err.clear}</span>
                    {show_quip.then(|| view! { <span class="cm-err-quip">"— " {err.quip}</span> })}
                </div>
            }
        })}
    }
}
