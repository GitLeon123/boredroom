use boredroom_core::{new_id, AppId, ChartKind, SheetChart, SpreadsheetSheet};
use boredroom_formulas::CellCoord;
use boredroom_macros::MacroAction;
use boredroom_storage::{HeaderActions, IndependentAppHeader};
use leptos::ev;
use leptos::prelude::*;
use wasm_bindgen::JsCast;

use crate::charts::infer_chart_ranges_from_selection;
use crate::model::{
    ensure_min_grid_size, fill_down_selection, fill_right_selection, infer_autosum_formula,
    insert_col_at, insert_row_at, parse_csv_to_sheet, populated_bounds, set_cell_raw,
    sort_range_by_col, Selection,
};
use crate::state::{CellmateState, HeaderMenu, SidePanel, ToolbarPopover};

#[component]
pub fn CellmateHeader(state: CellmateState) -> impl IntoView {
    let title_sig = Signal::derive(move || state.workbook.with(|w| w.title.clone()));
    let status_sig = Signal::derive(move || state.ctx.storage_status.get());
    let on_title_change = Callback::new(move |next: String| {
        state.rename_workbook(next);
    });

    view! {
        <IndependentAppHeader
            app=AppId::Cellmate
            title=title_sig
            on_title_change=on_title_change
            status=status_sig
        >
            <HeaderActions slot>
                {file_menu_view(state)}
                {insert_menu_view(state)}
                {data_menu_view(state)}
                {tools_menu_view(state)}
                {export_menu_view(state)}
                {hidden_csv_input(state)}
            </HeaderActions>
        </IndependentAppHeader>
    }
}

fn toggle_menu(state: CellmateState, menu: HeaderMenu, ev: ev::MouseEvent) {
    ev.stop_propagation();
    state.ctx.launcher_open.set(false);
    state.toolbar_popover.set(ToolbarPopover::None);
    state.context_menu.set(None);
    state.open_menu.update(|cur| {
        *cur = if *cur == menu { HeaderMenu::None } else { menu };
    });
}

fn file_menu_view(state: CellmateState) -> AnyView {
    let cellmate_files = Memo::new(move |_| state.ctx.files_for_app(AppId::Cellmate));

    view! {
        <div class="br-popover-anchor">
            <button
                class=move || if state.open_menu.get() == HeaderMenu::File { "br-tool-btn cm-menu-trigger active" } else { "br-tool-btn cm-menu-trigger" }
                on:click=move |ev| toggle_menu(state, HeaderMenu::File, ev)
            >
                "File"
            </button>

            <Show when=move || state.open_menu.get() == HeaderMenu::File>
                <div class="br-popover-backdrop" on:click=move |_| state.open_menu.set(HeaderMenu::None) />
                <div class="br-popover br-menu br-menu-right" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let rec = state.ctx.create_blank_file_for_app(AppId::Cellmate);
                            state.load_file_by_id(rec.id);
                        }
                    >
                        <span class="br-menu-item-left">"New Blank Spreadsheet"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let rec = state.ctx.load_sample_for_app(AppId::Cellmate);
                            state.load_file_by_id(rec.id);
                        }
                    >
                        <span class="br-menu-item-left">"Load Sample Budget"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let wb = state.workbook.get_untracked();
                            state.persist_workbook(&wb, Some("Manual Snapshot"));
                            state.ctx.toast_info("Version snapshot saved", "");
                        }
                    >
                        <span class="br-menu-item-left">"Save Version Snapshot"</span>
                        <span class="br-menu-shortcut">"⌘S"</span>
                    </button>

                    <div class="br-menu-sep"></div>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            if let Some(el) = state.csv_input_ref.get_untracked() {
                                el.click();
                            }
                        }
                    >
                        <span class="br-menu-item-left">"Import CSV…"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.mutate_active_sheet(|sheet| {
                                sheet.rows += 50;
                            });
                        }
                    >
                        <span class="br-menu-item-left">"Add 50 Rows"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.mutate_active_sheet(|sheet| {
                                sheet.cols += 10;
                            });
                        }
                    >
                        <span class="br-menu-item-left">"Add 10 Columns"</span>
                    </button>

                    {move || {
                        let files = cellmate_files.get();
                        if files.len() <= 1 {
                            return None;
                        }
                        let current = state.file_id.get();
                        Some(view! {
                            <div class="br-menu-sep"></div>
                            <div class="br-menu-label">"Spreadsheets"</div>
                            {files.into_iter().take(6).map(move |f| {
                                let is_cur = f.id == current;
                                let fid = f.id.clone();
                                let label = f.display_name();
                                view! {
                                    <button
                                        class="br-menu-item"
                                        on:click=move |_| {
                                            state.open_menu.set(HeaderMenu::None);
                                            state.ctx.open_file(&fid);
                                        }
                                    >
                                        <span class="br-menu-item-left" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                                            {label}
                                        </span>
                                        {is_cur.then(|| view! { <span class="br-menu-shortcut">"●"</span> })}
                                    </button>
                                }
                            }).collect_view()}
                        })
                    }}
                </div>
            </Show>
        </div>
    }
    .into_any()
}

fn insert_menu_view(state: CellmateState) -> AnyView {
    view! {
        <div class="br-popover-anchor">
            <button
                class=move || if state.open_menu.get() == HeaderMenu::Insert { "br-tool-btn cm-menu-trigger active" } else { "br-tool-btn cm-menu-trigger" }
                on:click=move |ev| toggle_menu(state, HeaderMenu::Insert, ev)
            >
                "Insert"
            </button>

            <Show when=move || state.open_menu.get() == HeaderMenu::Insert>
                <div class="br-popover-backdrop" on:click=move |_| state.open_menu.set(HeaderMenu::None) />
                <div class="br-popover br-menu br-menu-right" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let r = state.selection.get_untracked().anchor.row;
                            state.mutate_active_sheet(|sheet| insert_row_at(sheet, r));
                            state.recorder.update(|rec| { rec.record(MacroAction::InsertRow { index: r }); });
                        }
                    >
                        <span class="br-menu-item-left">"Row Above"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let (_, _, r1, _) = state.selection.get_untracked().bounds();
                            state.mutate_active_sheet(|sheet| insert_row_at(sheet, r1 + 1));
                            state.recorder.update(|rec| { rec.record(MacroAction::InsertRow { index: r1 + 1 }); });
                        }
                    >
                        <span class="br-menu-item-left">"Row Below"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let c = state.selection.get_untracked().anchor.col;
                            state.mutate_active_sheet(|sheet| insert_col_at(sheet, c));
                            state.recorder.update(|rec| { rec.record(MacroAction::InsertCol { index: c }); });
                        }
                    >
                        <span class="br-menu-item-left">"Column Left"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let (_, _, _, c1) = state.selection.get_untracked().bounds();
                            state.mutate_active_sheet(|sheet| insert_col_at(sheet, c1 + 1));
                            state.recorder.update(|rec| { rec.record(MacroAction::InsertCol { index: c1 + 1 }); });
                        }
                    >
                        <span class="br-menu-item-left">"Column Right"</span>
                    </button>

                    <div class="br-menu-sep"></div>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.push_undo();
                            state.workbook.update(|w| {
                                let n = w.sheets.len() + 1;
                                let mut sheet = SpreadsheetSheet {
                                    name: format!("Sheet {n}"),
                                    ..Default::default()
                                };
                                ensure_min_grid_size(&mut sheet);
                                w.sheets.push(sheet);
                                w.active_sheet = w.sheets.len() - 1;
                                state.persist_workbook(w, None);
                            });
                            state.selection.set(Selection::single(CellCoord::new(0, 0)));
                        }
                    >
                        <span class="br-menu-item-left">"New Sheet"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let sel = state.selection.get_untracked();
                            state.mutate_active_sheet(|sheet| {
                                let (lr, vr) = infer_chart_ranges_from_selection(sheet, sel);
                                let idx = sheet.charts.len() + 1;
                                sheet.charts.push(SheetChart {
                                    id: new_id("chart"),
                                    title: format!("Chart {idx}"),
                                    kind: ChartKind::Bar,
                                    label_range: lr,
                                    value_range: vr,
                                });
                            });
                            state.side_panel.set(SidePanel::Charts);
                        }
                    >
                        <span class="br-menu-item-left">"Chart from Selection"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let sel = state.selection.get_untracked();
                            let eng = state.engine_memo.get_untracked().engine;
                            let inferred = state.workbook.with_untracked(|wb| {
                                wb.sheets
                                    .get(wb.active_sheet)
                                    .and_then(|s| infer_autosum_formula(s, &eng, sel))
                            });
                            if let Some((target, formula)) = inferred {
                                if formula == "=SUM()" {
                                    state.selection.set(Selection::single(target));
                                    state.start_edit_replace(target, "=SUM(".to_string());
                                } else {
                                    state.mutate_active_sheet(|sheet| {
                                        set_cell_raw(sheet, target, formula);
                                    });
                                    state.selection.set(Selection::single(target));
                                }
                            }
                        }
                    >
                        <span class="br-menu-item-left">"AutoSum (=SUM)"</span>
                    </button>
                </div>
            </Show>
        </div>
    }
    .into_any()
}

fn data_menu_view(state: CellmateState) -> AnyView {
    view! {
        <div class="br-popover-anchor">
            <button
                class=move || if state.open_menu.get() == HeaderMenu::Data { "br-tool-btn cm-menu-trigger active" } else { "br-tool-btn cm-menu-trigger" }
                on:click=move |ev| toggle_menu(state, HeaderMenu::Data, ev)
            >
                "Data"
            </button>

            <Show when=move || state.open_menu.get() == HeaderMenu::Data>
                <div class="br-popover-backdrop" on:click=move |_| state.open_menu.set(HeaderMenu::None) />
                <div class="br-popover br-menu br-menu-right" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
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
                        <span class="br-menu-item-left">"Sort A → Z"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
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
                        <span class="br-menu-item-left">"Sort Z → A"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.filter_bar_open.update(|v| *v = !*v);
                        }
                    >
                        <span class="br-menu-item-left">"Filter Rows…"</span>
                        {move || state.filter_bar_open.get().then(|| view! { <span class="br-menu-shortcut">"✓"</span> })}
                    </button>

                    <div class="br-menu-sep"></div>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let sel = state.selection.get_untracked();
                            state.mutate_active_sheet(|sheet| {
                                fill_down_selection(sheet, sel);
                            });
                            state.recorder.update(|r| {
                                r.record(MacroAction::FillDown {
                                    range: sel.to_a1_range(),
                                });
                            });
                        }
                    >
                        <span class="br-menu-item-left">"Fill Down"</span>
                        <span class="br-menu-shortcut">"⌘D"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let sel = state.selection.get_untracked();
                            state.mutate_active_sheet(|sheet| {
                                fill_right_selection(sheet, sel);
                            });
                        }
                    >
                        <span class="br-menu-item-left">"Fill Right"</span>
                        <span class="br-menu-shortcut">"⌘R"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let col = state.selection.get_untracked().anchor.col;
                            state.auto_fit_col(col);
                        }
                    >
                        <span class="br-menu-item-left">"Auto-Fit Active Column"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.freeze_header.update(|v| *v = !*v);
                        }
                    >
                        <span class="br-menu-item-left">"Freeze Row 1"</span>
                        {move || state.freeze_header.get().then(|| view! { <span class="br-menu-shortcut">"✓"</span> })}
                    </button>

                    <div class="br-menu-sep"></div>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.cond_bar_open.update(|v| *v = !*v);
                        }
                    >
                        <span class="br-menu-item-left">"Conditional Formatting…"</span>
                        {move || state.cond_bar_open.get().then(|| view! { <span class="br-menu-shortcut">"✓"</span> })}
                    </button>
                </div>
            </Show>
        </div>
    }
    .into_any()
}

fn tools_menu_view(state: CellmateState) -> AnyView {
    view! {
        <div class="br-popover-anchor">
            <button
                class=move || if state.open_menu.get() == HeaderMenu::Tools { "br-tool-btn cm-menu-trigger active" } else { "br-tool-btn cm-menu-trigger" }
                on:click=move |ev| toggle_menu(state, HeaderMenu::Tools, ev)
            >
                "Tools"
            </button>

            <Show when=move || state.open_menu.get() == HeaderMenu::Tools>
                <div class="br-popover-backdrop" on:click=move |_| state.open_menu.set(HeaderMenu::None) />
                <div class="br-popover br-menu br-menu-right" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.side_panel.update(|p| {
                                *p = if *p == SidePanel::Charts { SidePanel::None } else { SidePanel::Charts };
                            });
                        }
                    >
                        <span class="br-menu-item-left">"Charts Drawer"</span>
                        {move || (state.side_panel.get() == SidePanel::Charts).then(|| view! { <span class="br-menu-shortcut">"✓"</span> })}
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.side_panel.update(|p| {
                                *p = if *p == SidePanel::Macros { SidePanel::None } else { SidePanel::Macros };
                            });
                        }
                    >
                        <span class="br-menu-item-left">"Macros & Rust Scripts"</span>
                        {move || (state.side_panel.get() == SidePanel::Macros).then(|| view! { <span class="br-menu-shortcut">"✓"</span> })}
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            let was_rec = state.recorder.with_untracked(|r| r.is_recording());
                            if was_rec {
                                let generated = state.recorder.with_untracked(|r| r.to_script());
                                state.recorder.update(|r| r.stop());
                                state.macro_script.set(generated);
                                state.side_panel.set(SidePanel::Macros);
                                state.ctx.toast_info("Macro recording stopped", "");
                            } else {
                                state.recorder.update(|r| r.start());
                                state.ctx.toast_info("Recording macro actions…", "");
                            }
                        }
                    >
                        <span class="br-menu-item-left">
                            {move || if state.recorder.with(|r| r.is_recording()) { "Stop Macro Recording" } else { "Record Macro" }}
                        </span>
                    </button>

                    <div class="br-menu-sep"></div>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.clear_current_formatting();
                        }
                    >
                        <span class="br-menu-item-left">"Clear Formatting"</span>
                    </button>

                    <button
                        class="br-menu-item danger"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.clear_current_contents();
                        }
                    >
                        <span class="br-menu-item-left">"Clear Contents"</span>
                        <span class="br-menu-shortcut">"Del"</span>
                    </button>
                </div>
            </Show>
        </div>
    }
    .into_any()
}

fn export_menu_view(state: CellmateState) -> AnyView {
    view! {
        <div class="br-popover-anchor">
            <button
                class="cm-export-btn"
                title="Share or export spreadsheet"
                on:click=move |ev| toggle_menu(state, HeaderMenu::Export, ev)
            >
                <span>"Share / Export"</span>
                <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 6l4 4 4-4"/>
                </svg>
            </button>

            <Show when=move || state.open_menu.get() == HeaderMenu::Export>
                <div class="br-popover-backdrop" on:click=move |_| state.open_menu.set(HeaderMenu::None) />
                <div class="br-popover br-menu br-menu-right" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.export_pdf_to_squint();
                        }
                    >
                        <span class="br-menu-item-left">"Export PDF → Squint"</span>
                        <span class="br-menu-shortcut">"PDF"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.export_csv();
                        }
                    >
                        <span class="br-menu-item-left">"Download CSV (.csv)"</span>
                    </button>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.copy_current();
                        }
                    >
                        <span class="br-menu-item-left">"Copy Selection as TSV"</span>
                        <span class="br-menu-shortcut">"⌘C"</span>
                    </button>

                    <div class="br-menu-sep"></div>

                    <button
                        class="br-menu-item"
                        on:click=move |_| {
                            state.open_menu.set(HeaderMenu::None);
                            state.ctx.open_current_in_new_tab();
                        }
                    >
                        <span class="br-menu-item-left">"Open in New Tab"</span>
                        <span class="br-menu-shortcut">"↗"</span>
                    </button>
                </div>
            </Show>
        </div>
    }
    .into_any()
}

fn hidden_csv_input(state: CellmateState) -> AnyView {
    view! {
        <input
            node_ref=state.csv_input_ref
            type="file"
            accept=".csv,text/csv"
            style="display:none"
            on:change=move |ev| {
                let Some(target) = ev.target() else { return; };
                let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else { return; };
                let Some(files) = input.files() else { return; };
                let Some(file) = files.get(0) else { return; };
                let fname = file.name();
                let Ok(reader) = web_sys::FileReader::new() else { return; };
                let reader_clone = reader.clone();
                let onload = wasm_bindgen::closure::Closure::once_into_js(move || {
                    if let Ok(res) = reader_clone.result() {
                        if let Some(csv_text) = res.as_string() {
                            let sheet_name = fname
                                .strip_suffix(".csv")
                                .unwrap_or(&fname)
                                .to_string();
                            let imported = parse_csv_to_sheet(sheet_name.clone(), &csv_text);
                            state.push_undo();
                            state.workbook.update(|wb| {
                                wb.sheets.push(imported);
                                wb.active_sheet = wb.sheets.len() - 1;
                                state.persist_workbook(wb, Some("Imported CSV"));
                            });
                            state.selection.set(Selection::single(CellCoord::new(0, 0)));
                            state.ctx.toast_info(format!("Imported CSV into \"{sheet_name}\""), "");
                        }
                    }
                });
                reader.set_onload(Some(onload.unchecked_ref()));
                let _ = reader.read_as_text(&file);
                input.set_value("");
            }
        />
    }
    .into_any()
}
