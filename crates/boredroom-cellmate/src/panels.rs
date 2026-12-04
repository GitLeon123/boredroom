use boredroom_core::{new_id, ChartKind, SheetChart, SpreadsheetSheet};
use boredroom_formulas::{format_number, CellCoord};
use boredroom_macros::{builtin_starter_macros, MacroTargetApp};
use leptos::ev;
use leptos::prelude::*;

use crate::charts::{extract_chart_points, infer_chart_ranges_from_selection, render_chart_svg};
use crate::model::{compute_selection_stats, ensure_min_grid_size, Selection};
use crate::state::{CellmateState, SidePanel};

#[component]
pub fn ChartsDrawer(state: CellmateState) -> impl IntoView {
    view! {
        <Show when=move || state.side_panel.get() == SidePanel::Charts>
            <aside class="cm-drawer">
                <div class="cm-drawer-hdr">
                    <span class="cm-drawer-title">"Live SVG Charts"</span>
                    <div style="display:flex;gap:6px;align-items:center">
                        <button
                            class="br-btn br-btn-primary br-btn-sm"
                            title="Create a live chart from the currently selected range"
                            on:click=move |_| {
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
                            }
                        >"+ Chart"</button>
                        <button
                            class="br-icon-btn"
                            title="Close charts"
                            on:click=move |_| state.side_panel.set(SidePanel::None)
                        >"×"</button>
                    </div>
                </div>

                <div class="cm-drawer-body">
                    {move || {
                        let wb = state.workbook.get();
                        let eng = state.engine_memo.get().engine;
                        let charts = wb
                            .sheets
                            .get(wb.active_sheet)
                            .map(|s| s.charts.clone())
                            .unwrap_or_default();

                        if charts.is_empty() {
                            return view! {
                                <div class="br-empty-state" style="padding:36px 14px">
                                    <div style="font-size:13.5px;font-weight:600;color:var(--text-primary)">"No charts yet"</div>
                                    <p style="font-size:12px;margin:0;color:var(--text-muted)">
                                        "Select a range like A2:C6 and click \"+ Chart\" to render a live SVG Bar, Line, or Pie chart."
                                    </p>
                                </div>
                            }
                            .into_any();
                        }

                        charts
                            .into_iter()
                            .map(move |ch| {
                                let points = extract_chart_points(&eng, &ch);
                                let svg = render_chart_svg(&ch, &points);
                                let cid_title = ch.id.clone();
                                let cid_kind = ch.id.clone();
                                let cid_lbl = ch.id.clone();
                                let cid_val = ch.id.clone();
                                let cid_del = ch.id.clone();
                                let cur_kind = ch.kind;

                                view! {
                                    <div class="cm-chart-card">
                                        <div class="cm-chart-card-hdr">
                                            <input
                                                type="text"
                                                class="cm-chart-title-input"
                                                prop:value=ch.title.clone()
                                                on:change=move |ev| {
                                                    let next = event_target_value(&ev);
                                                    let id = cid_title.clone();
                                                    state.mutate_active_sheet(|s| {
                                                        if let Some(c) = s.charts.iter_mut().find(|x| x.id == id) {
                                                            c.title = next;
                                                        }
                                                    });
                                                }
                                            />
                                            <button
                                                class="br-icon-btn"
                                                style="width:24px;height:24px"
                                                title="Remove chart"
                                                on:click=move |_| {
                                                    let id = cid_del.clone();
                                                    state.mutate_active_sheet(|s| {
                                                        s.charts.retain(|x| x.id != id);
                                                    });
                                                }
                                            >"×"</button>
                                        </div>

                                        <div class="cm-chart-controls">
                                            <select
                                                class="br-tool-select cm-tb-select"
                                                on:change=move |ev| {
                                                    let k = match event_target_value(&ev).as_str() {
                                                        "line" => ChartKind::Line,
                                                        "pie" => ChartKind::Pie,
                                                        _ => ChartKind::Bar,
                                                    };
                                                    let id = cid_kind.clone();
                                                    state.mutate_active_sheet(|s| {
                                                        if let Some(c) = s.charts.iter_mut().find(|x| x.id == id) {
                                                            c.kind = k;
                                                        }
                                                    });
                                                }
                                            >
                                                <option value="bar" selected=cur_kind == ChartKind::Bar>"Bar"</option>
                                                <option value="line" selected=cur_kind == ChartKind::Line>"Line"</option>
                                                <option value="pie" selected=cur_kind == ChartKind::Pie>"Pie / Donut"</option>
                                            </select>

                                            <input
                                                type="text"
                                                class="cm-strip-input"
                                                style="width:76px"
                                                title="Label range (e.g. A2:A6)"
                                                placeholder="Labels"
                                                prop:value=ch.label_range.clone()
                                                on:change=move |ev| {
                                                    let next = event_target_value(&ev);
                                                    let id = cid_lbl.clone();
                                                    state.mutate_active_sheet(|s| {
                                                        if let Some(c) = s.charts.iter_mut().find(|x| x.id == id) {
                                                            c.label_range = next;
                                                        }
                                                    });
                                                }
                                            />
                                            <input
                                                type="text"
                                                class="cm-strip-input"
                                                style="width:76px"
                                                title="Value range (e.g. C2:C6)"
                                                placeholder="Values"
                                                prop:value=ch.value_range.clone()
                                                on:change=move |ev| {
                                                    let next = event_target_value(&ev);
                                                    let id = cid_val.clone();
                                                    state.mutate_active_sheet(|s| {
                                                        if let Some(c) = s.charts.iter_mut().find(|x| x.id == id) {
                                                            c.value_range = next;
                                                        }
                                                    });
                                                }
                                            />
                                        </div>

                                        <div class="cm-chart-svg-wrap" inner_html=svg></div>
                                    </div>
                                }
                            })
                            .collect_view()
                            .into_any()
                    }}
                </div>
            </aside>
        </Show>
    }
}

#[component]
pub fn MacrosDrawer(state: CellmateState) -> impl IntoView {
    view! {
        <Show when=move || state.side_panel.get() == SidePanel::Macros>
            <aside class="cm-drawer">
                <div class="cm-drawer-hdr">
                    <span class="cm-drawer-title">"Macros & Rust Script"</span>
                    <button
                        class="br-icon-btn"
                        title="Close macros"
                        on:click=move |_| state.side_panel.set(SidePanel::None)
                    >"×"</button>
                </div>

                <div class="cm-drawer-body">
                    // Recorder Controls
                    <div class="cm-macro-section">
                        <span class="cm-section-label">"Macro Recorder"</span>
                        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                            <button
                                class=move || if state.recorder.with(|r| r.is_recording()) { "br-btn br-btn-sm cm-rec-btn" } else { "br-btn br-btn-sm" }
                                on:click=move |_| {
                                    let was_rec = state.recorder.with_untracked(|r| r.is_recording());
                                    if was_rec {
                                        let generated = state.recorder.with_untracked(|r| r.to_script());
                                        state.recorder.update(|r| r.stop());
                                        state.macro_script.set(generated);
                                        state.ctx.toast_info("Recording stopped", "");
                                    } else {
                                        state.recorder.update(|r| r.start());
                                        state.ctx.toast_info("Recording macro actions…", "");
                                    }
                                }
                            >
                                {move || if state.recorder.with(|r| r.is_recording()) {
                                    view! { <span class="cm-rec-dot"></span><span>"Stop"</span> }.into_any()
                                } else {
                                    view! { <span>"● Record"</span> }.into_any()
                                }}
                            </button>

                            <button
                                class="br-btn br-btn-sm"
                                on:click=move |_| {
                                    let generated = state.recorder.with_untracked(|r| r.to_script());
                                    state.macro_script.set(generated);
                                }
                            >"To Script"</button>

                            <button
                                class="br-btn br-btn-sm"
                                on:click=move |_| state.recorder.update(|r| r.clear())
                            >"Clear"</button>

                            <span style="font-size:11.5px;color:var(--text-muted)">
                                {move || format!("{} step(s)", state.recorder.with(|r| r.len()))}
                            </span>
                        </div>
                    </div>

                    // Starter Macros
                    <div class="cm-macro-section">
                        <span class="cm-section-label">"Starter Macros"</span>
                        <div class="cm-starter-grid">
                            {builtin_starter_macros()
                                .into_iter()
                                .filter(|m| matches!(m.target_app, MacroTargetApp::Cellmate | MacroTargetApp::CrossApp))
                                .map(|m| {
                                    let script_load = m.script.clone();
                                    let script_run = m.script.clone();
                                    view! {
                                        <div class="cm-starter-card">
                                            <div class="cm-starter-meta">
                                                <span class="cm-starter-name">{m.name}</span>
                                                <span class="cm-starter-desc">{m.humor_note}</span>
                                            </div>
                                            <div style="display:flex;gap:4px;flex-shrink:0">
                                                <button
                                                    class="br-btn br-btn-sm"
                                                    on:click=move |_| state.macro_script.set(script_load.clone())
                                                >"Edit"</button>
                                                <button
                                                    class="br-btn br-btn-primary br-btn-sm"
                                                    on:click=move |_| {
                                                        state.macro_script.set(script_run.clone());
                                                        state.execute_script(script_run.clone());
                                                    }
                                                >"Run"</button>
                                            </div>
                                        </div>
                                    }
                                })
                                .collect_view()}
                        </div>
                    </div>

                    // Script Editor
                    <div class="cm-macro-section">
                        <div style="display:flex;justify-content:space-between;align-items:center">
                            <span class="cm-section-label">"Boredroom Script"</span>
                            <button
                                class="br-btn br-btn-primary br-btn-sm"
                                on:click=move |_| state.execute_script(state.macro_script.get_untracked())
                            >"Run Script"</button>
                        </div>
                        <textarea
                            class="cm-script-editor"
                            spellcheck="false"
                            prop:value=move || state.macro_script.get()
                            on:input=move |ev| state.macro_script.set(event_target_value(&ev))
                        />
                    </div>

                    {move || state.macro_error.get().map(|err| view! {
                        <div class="cm-error-banner" style="border-radius:8px;border:1px solid color-mix(in srgb, var(--danger) 25%, transparent)">
                            <span class="cm-err-clear">{err}</span>
                        </div>
                    })}

                    <Show when=move || !state.macro_trace.with(|t| t.is_empty())>
                        <div class="cm-macro-section">
                            <span class="cm-section-label">"Execution Trace"</span>
                            <div class="cm-trace-box">
                                {move || state.macro_trace.get().into_iter().map(|line| view! {
                                    <div>{line}</div>
                                }).collect_view()}
                            </div>
                        </div>
                    </Show>
                </div>
            </aside>
        </Show>
    }
}

#[component]
pub fn SheetFooter(state: CellmateState) -> impl IntoView {
    let sel_stats = Memo::new(move |_| {
        let snap = state.engine_memo.get();
        let sel = state.selection.get();
        compute_selection_stats(&snap.engine, sel)
    });

    view! {
        <div class="cm-footer">
            <div class="cm-tabs">
                <button
                    class="br-tool-btn cm-tb-icon-btn"
                    title="Add new worksheet"
                    on:click=move |_| {
                        if state.editing.get_untracked() {
                            let coord = state.selection.get_untracked().anchor;
                            state.commit_edit(coord, state.edit_draft.get_untracked());
                        }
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
                >"+"</button>

                {move || {
                    let wb = state.workbook.get();
                    let active = wb.active_sheet;
                    let total = wb.sheets.len();
                    wb.sheets
                        .into_iter()
                        .enumerate()
                        .map(move |(idx, s)| {
                            let is_active = idx == active;
                            let cls = if is_active { "cm-tab active" } else { "cm-tab" };
                            let sname = s.name.clone();
                            view! {
                                <div
                                    class=cls
                                    role="tab"
                                    title="Click to switch sheet, double-click to rename"
                                    on:click=move |_| {
                                        if state.editing.get_untracked() {
                                            let coord = state.selection.get_untracked().anchor;
                                            state.commit_edit(coord, state.edit_draft.get_untracked());
                                        }
                                        state.workbook.update(|w| {
                                            w.active_sheet = idx;
                                            state.persist_workbook(w, None);
                                        });
                                        state.selection.set(Selection::single(CellCoord::new(0, 0)));
                                        state.renaming_sheet.set(None);
                                    }
                                    on:dblclick=move |_| {
                                        state.renaming_sheet.set(Some(sname.clone()));
                                    }
                                >
                                    <span>{s.name}</span>
                                    {(total > 1 && is_active).then(|| view! {
                                        <button
                                            class="cm-tab-close"
                                            title="Delete sheet"
                                            on:click=move |ev: ev::MouseEvent| {
                                                ev.stop_propagation();
                                                state.push_undo();
                                                state.workbook.update(|w| {
                                                    if w.sheets.len() > 1 {
                                                        let del = idx.min(w.sheets.len() - 1);
                                                        w.sheets.remove(del);
                                                        w.active_sheet = del.saturating_sub(1);
                                                        state.persist_workbook(w, None);
                                                    }
                                                });
                                                state.selection.set(Selection::single(CellCoord::new(0, 0)));
                                            }
                                        >"×"</button>
                                    })}
                                </div>
                            }
                        })
                        .collect_view()
                }}

                {move || state.renaming_sheet.get().map(|draft_name| view! {
                    <input
                        type="text"
                        class="cm-strip-input"
                        style="width:118px;height:24px"
                        prop:value=draft_name
                        on:keydown=move |ev: ev::KeyboardEvent| {
                            ev.stop_propagation();
                            if ev.key() == "Enter" {
                                let next = event_target_value(&ev).trim().to_string();
                                if !next.is_empty() {
                                    state.push_undo();
                                    state.workbook.update(|w| {
                                        let idx = w.active_sheet;
                                        if let Some(s) = w.sheets.get_mut(idx) {
                                            s.name = next;
                                        }
                                        state.persist_workbook(w, None);
                                    });
                                }
                                state.renaming_sheet.set(None);
                            } else if ev.key() == "Escape" {
                                state.renaming_sheet.set(None);
                            }
                        }
                        on:blur=move |_| state.renaming_sheet.set(None)
                    />
                })}
            </div>

            // Live Range Statistics (Sum, Avg, Count, Min, Max)
            <div class="cm-stats">
                {move || {
                    let st = sel_stats.get();
                    view! {
                        {st.avg.map(|avg| view! {
                            <span class="cm-stat-item">"Sum " <strong>{format_number(st.sum)}</strong></span>
                            <span class="cm-stat-item">"Avg " <strong>{format_number(avg)}</strong></span>
                            <span class="cm-stat-item">"Min " <strong>{format_number(st.min.unwrap_or(0.0))}</strong></span>
                            <span class="cm-stat-item">"Max " <strong>{format_number(st.max.unwrap_or(0.0))}</strong></span>
                        })}
                        <span class="cm-stat-item">"Count " <strong>{st.count}</strong></span>
                    }
                }}
            </div>
        </div>
    }
}
