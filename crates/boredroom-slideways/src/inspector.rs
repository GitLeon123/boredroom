use boredroom_core::new_id;
use leptos::prelude::*;

use crate::model::{
    new_slide_from_preset, theme_palette, BarDatum, LayoutPreset, RichElement, RichElementKind,
    SlideTransition, TextAlignment, ALL_THEMES, SWATCH_COLORS,
};
use crate::store::SlidewaysStore;

/// Apple Keynote-style collapsible right Format Inspector.
/// Keyed by `(slide_idx, selected_el_id, kind)` so typing inside inputs never drops cursor focus.
#[component]
pub(crate) fn FormatInspector(
    store: SlidewaysStore,
    on_close: Callback<()>,
    on_upload_image_for: Callback<String>,
) -> impl IntoView {
    let deck = store.deck;
    let current_slide_idx = store.current_slide_idx;
    let selected_el_id = store.selected_el_id;
    let editing_el_id = store.editing_el_id;

    let inspector_key = Memo::new(move |_| {
        let idx = current_slide_idx.get();
        let sel = selected_el_id.get();
        let kind = sel.as_ref().and_then(|sid| {
            deck.with(|d| {
                let safe_idx = idx.min(d.slides.len().saturating_sub(1));
                d.slides
                    .get(safe_idx)?
                    .elements
                    .iter()
                    .find(|e| &e.id == sid)
                    .map(|e| e.effective_kind())
            })
        });
        (idx, sel, kind)
    });

    view! {
        <aside class="sw-inspector">
            <div class="sw-insp-topbar">
                <span class="sw-insp-title">
                    {move || {
                        let (_, _, kind_opt) = inspector_key.get();
                        match kind_opt {
                            Some(k) => format!("Format · {}", k.label()),
                            None => "Format · Slide".to_string(),
                        }
                    }}
                </span>
                <button
                    class="br-tool-btn"
                    title="Hide Format inspector"
                    aria-label="Hide Format inspector"
                    on:click=move |_| on_close.run(())
                >
                    "×"
                </button>
            </div>

            <div class="sw-insp-scroll">
                {move || {
                    let (s_idx, sel_opt, kind_opt) = inspector_key.get();
                    if let (Some(sel_id), Some(kind)) = (sel_opt, kind_opt) {
                        render_element_inspector(
                            store,
                            s_idx,
                            sel_id,
                            kind,
                            selected_el_id,
                            editing_el_id,
                            on_upload_image_for,
                        )
                    } else {
                        render_slide_inspector(store, s_idx)
                    }
                }}
            </div>
        </aside>
    }
}

fn render_element_inspector(
    store: SlidewaysStore,
    s_idx: usize,
    sel_id: String,
    kind: RichElementKind,
    selected_el_id: RwSignal<Option<String>>,
    editing_el_id: RwSignal<Option<String>>,
    on_upload_image_for: Callback<String>,
) -> AnyView {
    let deck = store.deck;
    let sid_dup = sel_id.clone();
    let sid_del = sel_id.clone();
    let sid_read = sel_id.clone();
    let sid_font = sel_id.clone();
    let sid_align = sel_id.clone();
    let sid_fill = sel_id.clone();
    let sid_txtc = sel_id.clone();
    let sid_op = sel_id.clone();
    let sid_z = sel_id.clone();
    let sid_geo = sel_id.clone();

    let get_el = move |f: fn(&RichElement) -> String| -> String {
        let sid = sid_read.clone();
        deck.with(|d| {
            d.slides
                .get(s_idx)
                .and_then(|s| s.elements.iter().find(|e| e.id == sid))
                .map(f)
                .unwrap_or_default()
        })
    };

    let data_section: AnyView = match kind {
        RichElementKind::BarChart => render_chart_editor(store, s_idx, sel_id.clone()),
        RichElementKind::Table => render_table_editor(store, s_idx, sel_id.clone()),
        RichElementKind::Image => {
            let sid_up = sel_id.clone();
            let get_el_url = get_el.clone();
            let get_el_alt = get_el;
            view! {
                <div class="sw-insp-section">
                    <label class="sw-insp-label">"Image Source"</label>
                    <button
                        class="br-btn br-btn-sm"
                        style="width:100%;"
                        on:click=move |_| on_upload_image_for.run(sid_up.clone())
                    >
                        "Upload Image from Computer..."
                    </button>
                    <input
                        type="text"
                        class="br-input sw-mini-input"
                        placeholder="Or paste image URL (https://...)"
                        prop:value=move || get_el_url(|e| e.image_url.clone())
                        on:input=move |ev| {
                            let url = event_target_value(&ev);
                            store.mutate_selected_el_typing(|x| x.image_url = url);
                        }
                    />
                    <label class="sw-insp-label">"Alt Text"</label>
                    <input
                        type="text"
                        class="br-input sw-mini-input"
                        placeholder="Describe image..."
                        prop:value=move || get_el_alt(|e| e.content.clone())
                        on:input=move |ev| {
                            let alt = event_target_value(&ev);
                            store.mutate_selected_el_typing(|x| x.content = alt);
                        }
                    />
                </div>
            }
            .into_any()
        }
        _ => view! {
            <div class="sw-insp-section">
                <label class="sw-insp-label">
                    {match kind {
                        RichElementKind::BulletList => "Bullets (one per line)",
                        RichElementKind::MetricCard => "Value & Caption (2 lines)",
                        _ => "Text Content",
                    }}
                </label>
                <textarea
                    class="br-textarea sw-insp-textarea"
                    placeholder="Type directly on slide or here..."
                    prop:value=move || get_el(|e| e.content.clone())
                    on:input=move |ev| {
                        let txt = event_target_value(&ev);
                        store.mutate_selected_el_typing(|x| x.content = txt);
                    }
                    on:blur=move |_| store.typing_snapshot_taken.set(false)
                ></textarea>
            </div>
        }
        .into_any(),
    };

    view! {
        // Quick Actions
        <div class="sw-insp-actions">
            <button
                class="br-btn br-btn-sm"
                title="Duplicate element (⌘D)"
                on:click=move |_| {
                    let sid = sid_dup.clone();
                    let mut new_sel = None;
                    store.mutate_deck(|dk| {
                        if let Some(sl) = dk.slides.get_mut(s_idx) {
                            if let Some(orig) = sl.elements.iter().find(|e| e.id == sid).cloned() {
                                let mut dup = orig;
                                dup.id = new_id("el");
                                dup.x = (dup.x + 22).min(860);
                                dup.y = (dup.y + 22).min(460);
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
                class="br-btn br-btn-sm br-btn-danger"
                title="Delete element (Backspace)"
                on:click=move |_| {
                    let target = sid_del.clone();
                    store.mutate_deck(|dk| {
                        if let Some(sl) = dk.slides.get_mut(s_idx) {
                            sl.elements.retain(|x| x.id != target);
                        }
                    });
                    selected_el_id.set(None);
                    editing_el_id.set(None);
                }
            >
                "Delete"
            </button>
        </div>

        {data_section}

        // Typography
        <div class="sw-insp-section">
            <div class="sw-insp-label">
                <span>"Typography"</span>
                <span class="sw-insp-val">
                    {
                        let sf = sid_font.clone();
                        move || {
                            let sz = deck.with(|d| {
                                d.slides
                                    .get(s_idx)
                                    .and_then(|s| s.elements.iter().find(|e| e.id == sf))
                                    .map(|e| e.font_size)
                                    .unwrap_or(20)
                            });
                            format!("{sz} pt")
                        }
                    }
                </span>
            </div>
            <input
                type="range"
                class="sw-slider"
                min="12"
                max="96"
                prop:value=move || {
                    deck.with(|d| {
                        d.slides
                            .get(s_idx)
                            .and_then(|s| s.elements.iter().find(|e| e.id == sid_font))
                            .map(|e| e.font_size)
                            .unwrap_or(20)
                    })
                }
                on:input=move |ev| {
                    if let Ok(sz) = event_target_value(&ev).parse::<u32>() {
                        store.mutate_selected_el_typing(|x| x.font_size = sz);
                    }
                }
                on:change=move |_| store.typing_snapshot_taken.set(false)
            />
            <div class="sw-row">
                {
                    let s_l = sid_align.clone();
                    let s_c = sid_align.clone();
                    let s_r = sid_align.clone();
                    let s_b = sid_align.clone();
                    let s_i = sid_align.clone();
                    view! {
                        <div class="br-segmented" style="flex:1;">
                            <button
                                class=move || {
                                    let on = deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == s_l)).is_some_and(|e| e.align == TextAlignment::Left));
                                    if on { "br-segmented-btn active" } else { "br-segmented-btn" }
                                }
                                style="flex:1;"
                                title="Align Left"
                                on:click=move |_| store.mutate_selected_el(|x| x.align = TextAlignment::Left)
                            >
                                "L"
                            </button>
                            <button
                                class=move || {
                                    let on = deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == s_c)).is_some_and(|e| e.align == TextAlignment::Center));
                                    if on { "br-segmented-btn active" } else { "br-segmented-btn" }
                                }
                                style="flex:1;"
                                title="Align Center"
                                on:click=move |_| store.mutate_selected_el(|x| x.align = TextAlignment::Center)
                            >
                                "C"
                            </button>
                            <button
                                class=move || {
                                    let on = deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == s_r)).is_some_and(|e| e.align == TextAlignment::Right));
                                    if on { "br-segmented-btn active" } else { "br-segmented-btn" }
                                }
                                style="flex:1;"
                                title="Align Right"
                                on:click=move |_| store.mutate_selected_el(|x| x.align = TextAlignment::Right)
                            >
                                "R"
                            </button>
                        </div>
                        <button
                            class=move || {
                                let on = deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == s_b)).is_some_and(|e| e.bold));
                                if on { "br-tool-btn active" } else { "br-tool-btn" }
                            }
                            title="Bold"
                            on:click=move |_| store.mutate_selected_el(|x| x.bold = !x.bold)
                        >
                            <strong>"B"</strong>
                        </button>
                        <button
                            class=move || {
                                let on = deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == s_i)).is_some_and(|e| e.italic));
                                if on { "br-tool-btn active" } else { "br-tool-btn" }
                            }
                            title="Italic"
                            on:click=move |_| store.mutate_selected_el(|x| x.italic = !x.italic)
                        >
                            <em>"I"</em>
                        </button>
                    }
                }
            </div>
        </div>

        // Fill Color
        <div class="sw-insp-section">
            <div class="sw-insp-label">
                <span>"Fill"</span>
                <button
                    class="sw-text-link"
                    on:click=move |_| store.mutate_selected_el(|x| x.fill_color = None)
                >
                    "None"
                </button>
            </div>
            <div class="sw-swatches">
                {SWATCH_COLORS
                    .iter()
                    .map(|&(name, hex)| {
                        let sid = sid_fill.clone();
                        view! {
                            <button
                                class=move || {
                                    let active = deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == sid)).is_some_and(|e| e.fill_color.as_deref() == Some(hex)));
                                    if active { "sw-swatch active" } else { "sw-swatch" }
                                }
                                title=name
                                style=format!("background:{hex};")
                                on:click=move |_| store.mutate_selected_el(|x| x.fill_color = Some(hex.into()))
                            ></button>
                        }
                    })
                    .collect_view()}
            </div>
        </div>

        // Text Color
        <div class="sw-insp-section">
            <div class="sw-insp-label">
                <span>"Text Color"</span>
                <button
                    class="sw-text-link"
                    on:click=move |_| store.mutate_selected_el(|x| x.text_color = None)
                >
                    "Auto"
                </button>
            </div>
            <div class="sw-swatches">
                {SWATCH_COLORS
                    .iter()
                    .map(|&(name, hex)| {
                        let sid = sid_txtc.clone();
                        view! {
                            <button
                                class=move || {
                                    let active = deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == sid)).is_some_and(|e| e.text_color.as_deref() == Some(hex)));
                                    if active { "sw-swatch active" } else { "sw-swatch" }
                                }
                                title=name
                                style=format!("background:{hex};")
                                on:click=move |_| store.mutate_selected_el(|x| x.text_color = Some(hex.into()))
                            ></button>
                        }
                    })
                    .collect_view()}
            </div>
        </div>

        // Opacity
        <div class="sw-insp-section">
            <div class="sw-insp-label">
                <span>"Opacity"</span>
                <span class="sw-insp-val">
                    {
                        let sid = sid_op.clone();
                        move || {
                            let op = deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == sid)).map(|e| e.opacity).unwrap_or(100));
                            format!("{op}%")
                        }
                    }
                </span>
            </div>
            <input
                type="range"
                class="sw-slider"
                min="10"
                max="100"
                prop:value=move || {
                    deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == sid_op)).map(|e| e.opacity).unwrap_or(100))
                }
                on:input=move |ev| {
                    if let Ok(op) = event_target_value(&ev).parse::<u8>() {
                        store.mutate_selected_el_typing(|x| x.opacity = op);
                    }
                }
                on:change=move |_| store.typing_snapshot_taken.set(false)
            />
        </div>

        // Arrange / Layer Order
        <div class="sw-insp-section">
            {
                let sz_lbl = sid_z.clone();
                let sz_back = sid_z.clone();
                let sz_front = sid_z.clone();
                let sz_bwd = sid_z.clone();
                let sz_fwd = sid_z.clone();
                view! {
                    <div class="sw-insp-label">
                        <span>"Arrange"</span>
                        <span class="sw-insp-val">
                            {move || {
                                deck.with(|d| {
                                    let Some(sl) = d.slides.get(s_idx) else { return String::new(); };
                                    let pos = sl.elements.iter().position(|e| e.id == sz_lbl).unwrap_or(0);
                                    format!("Layer {} of {}", pos + 1, sl.elements.len())
                                })
                            }}
                        </span>
                    </div>
                    <div class="sw-grid-2">
                        <button
                            class="br-btn br-btn-sm"
                            on:click=move |_| {
                                let sid = sz_back.clone();
                                store.mutate_deck(|dk| {
                                    if let Some(sl) = dk.slides.get_mut(s_idx) {
                                        if let Some(p) = sl.elements.iter().position(|e| e.id == sid) {
                                            if p > 0 {
                                                let item = sl.elements.remove(p);
                                                sl.elements.insert(0, item);
                                            }
                                        }
                                    }
                                });
                            }
                        >
                            "Back"
                        </button>
                        <button
                            class="br-btn br-btn-sm"
                            on:click=move |_| {
                                let sid = sz_front.clone();
                                store.mutate_deck(|dk| {
                                    if let Some(sl) = dk.slides.get_mut(s_idx) {
                                        if let Some(p) = sl.elements.iter().position(|e| e.id == sid) {
                                            if p + 1 < sl.elements.len() {
                                                let item = sl.elements.remove(p);
                                                sl.elements.push(item);
                                            }
                                        }
                                    }
                                });
                            }
                        >
                            "Front"
                        </button>
                        <button
                            class="br-btn br-btn-sm"
                            on:click=move |_| {
                                let sid = sz_bwd.clone();
                                store.mutate_deck(|dk| {
                                    if let Some(sl) = dk.slides.get_mut(s_idx) {
                                        if let Some(p) = sl.elements.iter().position(|e| e.id == sid) {
                                            if p > 0 {
                                                sl.elements.swap(p, p - 1);
                                            }
                                        }
                                    }
                                });
                            }
                        >
                            "Backward"
                        </button>
                        <button
                            class="br-btn br-btn-sm"
                            on:click=move |_| {
                                let sid = sz_fwd.clone();
                                store.mutate_deck(|dk| {
                                    if let Some(sl) = dk.slides.get_mut(s_idx) {
                                        if let Some(p) = sl.elements.iter().position(|e| e.id == sid) {
                                            if p + 1 < sl.elements.len() {
                                                sl.elements.swap(p, p + 1);
                                            }
                                        }
                                    }
                                });
                            }
                        >
                            "Forward"
                        </button>
                    </div>
                }
            }
        </div>

        // Position & Size
        <div class="sw-insp-section">
            <label class="sw-insp-label">"Position & Size"</label>
            <div class="sw-grid-2">
                {
                    let sx = sid_geo.clone();
                    let sy = sid_geo.clone();
                    let sw = sid_geo.clone();
                    let sh = sid_geo.clone();
                    view! {
                        <label class="sw-geo-field">
                            <span>"X"</span>
                            <input
                                type="number"
                                class="br-input sw-mini-input"
                                prop:value=move || deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == sx)).map(|e| e.x).unwrap_or(0))
                                on:input=move |ev| {
                                    if let Ok(v) = event_target_value(&ev).parse::<i32>() {
                                        store.mutate_selected_el_typing(|x| x.x = v);
                                    }
                                }
                                on:blur=move |_| store.typing_snapshot_taken.set(false)
                            />
                        </label>
                        <label class="sw-geo-field">
                            <span>"Y"</span>
                            <input
                                type="number"
                                class="br-input sw-mini-input"
                                prop:value=move || deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == sy)).map(|e| e.y).unwrap_or(0))
                                on:input=move |ev| {
                                    if let Ok(v) = event_target_value(&ev).parse::<i32>() {
                                        store.mutate_selected_el_typing(|x| x.y = v);
                                    }
                                }
                                on:blur=move |_| store.typing_snapshot_taken.set(false)
                            />
                        </label>
                        <label class="sw-geo-field">
                            <span>"W"</span>
                            <input
                                type="number"
                                class="br-input sw-mini-input"
                                prop:value=move || deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == sw)).map(|e| e.w).unwrap_or(100))
                                on:input=move |ev| {
                                    if let Ok(v) = event_target_value(&ev).parse::<i32>() {
                                        store.mutate_selected_el_typing(|x| x.w = v.clamp(60, 960));
                                    }
                                }
                                on:blur=move |_| store.typing_snapshot_taken.set(false)
                            />
                        </label>
                        <label class="sw-geo-field">
                            <span>"H"</span>
                            <input
                                type="number"
                                class="br-input sw-mini-input"
                                prop:value=move || deck.with(|d| d.slides.get(s_idx).and_then(|s| s.elements.iter().find(|e| e.id == sh)).map(|e| e.h).unwrap_or(60))
                                on:input=move |ev| {
                                    if let Ok(v) = event_target_value(&ev).parse::<i32>() {
                                        store.mutate_selected_el_typing(|x| x.h = v.clamp(28, 540));
                                    }
                                }
                                on:blur=move |_| store.typing_snapshot_taken.set(false)
                            />
                        </label>
                    }
                }
            </div>
        </div>
    }
    .into_any()
}

fn render_chart_editor(store: SlidewaysStore, s_idx: usize, sel_id: String) -> AnyView {
    let deck = store.deck;
    let sid_c0 = sel_id.clone();
    let sid_c1 = sel_id.clone();
    let sid_c2 = sel_id;
    let bar_len = Memo::new(move |_| {
        deck.with(|d| {
            d.slides
                .get(s_idx)
                .and_then(|s| s.elements.iter().find(|e| e.id == sid_c1))
                .map(|e| e.chart_data.len())
                .unwrap_or(0)
        })
    });

    view! {
        <div class="sw-insp-section">
            <label class="sw-insp-label">"Chart Title"</label>
            <input
                type="text"
                class="br-input sw-mini-input"
                prop:value=move || {
                    deck.with(|d| {
                        d.slides
                            .get(s_idx)
                            .and_then(|s| s.elements.iter().find(|e| e.id == sid_c0))
                            .map(|e| e.chart_title.clone())
                            .unwrap_or_default()
                    })
                }
                on:input=move |ev| {
                    let v = event_target_value(&ev);
                    store.mutate_selected_el_typing(|x| {
                        x.chart_title = v.clone();
                        x.content = v;
                    });
                }
                on:blur=move |_| store.typing_snapshot_taken.set(false)
            />
            <div class="sw-insp-label">
                <span>"Data Series"</span>
                <button
                    class="sw-text-link"
                    on:click=move |_| {
                        store.mutate_selected_el(|x| {
                            let n = x.chart_data.len() + 1;
                            x.chart_data.push(BarDatum {
                                label: format!("Q{n}"),
                                value: 50.0,
                            });
                        });
                    }
                >
                    "+ Add bar"
                </button>
            </div>
            <For
                each=move || 0..bar_len.get()
                key=|i| *i
                children=move |di| {
                    let sid_l = sid_c2.clone();
                    let sid_v = sid_c2.clone();
                    view! {
                        <div class="sw-chart-editor-row">
                            <input
                                type="text"
                                class="br-input sw-mini-input"
                                prop:value=move || {
                                    deck.with(|d| {
                                        d.slides
                                            .get(s_idx)
                                            .and_then(|s| s.elements.iter().find(|e| e.id == sid_l))
                                            .and_then(|e| e.chart_data.get(di))
                                            .map(|b| b.label.clone())
                                            .unwrap_or_default()
                                    })
                                }
                                on:input=move |ev| {
                                    let v = event_target_value(&ev);
                                    store.mutate_selected_el_typing(|x| {
                                        if let Some(row) = x.chart_data.get_mut(di) {
                                            row.label = v;
                                        }
                                    });
                                }
                            />
                            <input
                                type="number"
                                class="br-input sw-mini-input"
                                prop:value=move || {
                                    deck.with(|d| {
                                        d.slides
                                            .get(s_idx)
                                            .and_then(|s| s.elements.iter().find(|e| e.id == sid_v))
                                            .and_then(|e| e.chart_data.get(di))
                                            .map(|b| format!("{}", b.value))
                                            .unwrap_or_default()
                                    })
                                }
                                on:input=move |ev| {
                                    if let Ok(num) = event_target_value(&ev).parse::<f64>() {
                                        store.mutate_selected_el_typing(|x| {
                                            if let Some(row) = x.chart_data.get_mut(di) {
                                                row.value = num;
                                            }
                                        });
                                    }
                                }
                            />
                            <button
                                class="sw-mini-icon-btn"
                                title="Remove bar"
                                on:click=move |_| {
                                    store.mutate_selected_el(|x| {
                                        if x.chart_data.len() > 1 && di < x.chart_data.len() {
                                            x.chart_data.remove(di);
                                        }
                                    });
                                }
                            >
                                "×"
                            </button>
                        </div>
                    }
                }
            />
        </div>
    }
    .into_any()
}

fn render_table_editor(store: SlidewaysStore, s_idx: usize, sel_id: String) -> AnyView {
    let deck = store.deck;
    let sid_t1 = sel_id.clone();
    let sid_t2 = sel_id;
    let dims = Memo::new(move |_| {
        deck.with(|d| {
            d.slides
                .get(s_idx)
                .and_then(|s| s.elements.iter().find(|e| e.id == sid_t1))
                .map(|e| (e.table_rows.len(), e.table_rows.first().map(|r| r.len()).unwrap_or(0)))
                .unwrap_or((0, 0))
        })
    });

    view! {
        <div class="sw-insp-section">
            <div class="sw-insp-label">
                <span>"Table Cells"</span>
                <div class="sw-row">
                    <button
                        class="sw-text-link"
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
                        class="sw-text-link"
                        on:click=move |_| {
                            store.mutate_selected_el(|x| {
                                for (r_i, row) in x.table_rows.iter_mut().enumerate() {
                                    row.push(if r_i == 0 {
                                        format!("Column {}", row.len() + 1)
                                    } else {
                                        String::new()
                                    });
                                }
                            });
                        }
                    >
                        "+ Col"
                    </button>
                </div>
            </div>
            <For
                each=move || 0..dims.get().0
                key=|r| *r
                children=move |ri| {
                    let sid_r = sid_t2.clone();
                    view! {
                        <div class="sw-table-editor-row">
                            <For
                                each=move || 0..dims.get().1
                                key=|c| *c
                                children=move |ci| {
                                    let sid_c = sid_r.clone();
                                    view! {
                                        <input
                                            type="text"
                                            class="br-input sw-mini-input"
                                            placeholder=if ri == 0 { "Header" } else { "Cell" }
                                            prop:value=move || {
                                                deck.with(|d| {
                                                    d.slides
                                                        .get(s_idx)
                                                        .and_then(|s| s.elements.iter().find(|e| e.id == sid_c))
                                                        .and_then(|e| e.table_rows.get(ri))
                                                        .and_then(|row| row.get(ci))
                                                        .cloned()
                                                        .unwrap_or_default()
                                                })
                                            }
                                            on:input=move |ev| {
                                                let v = event_target_value(&ev);
                                                store.mutate_selected_el_typing(|x| {
                                                    if let Some(row) = x.table_rows.get_mut(ri) {
                                                        if let Some(cell) = row.get_mut(ci) {
                                                            *cell = v;
                                                        }
                                                    }
                                                });
                                            }
                                        />
                                    }
                                }
                            />
                        </div>
                    }
                }
            />
        </div>
    }
    .into_any()
}

fn render_slide_inspector(store: SlidewaysStore, s_idx: usize) -> AnyView {
    let deck = store.deck;
    view! {
        <div class="sw-insp-section">
            <label class="sw-insp-label">"Slide Layout"</label>
            <div class="sw-grid-2">
                {LayoutPreset::ALL
                    .iter()
                    .map(|&preset| {
                        view! {
                            <button
                                class="br-btn br-btn-sm"
                                on:click=move |_| {
                                    let mut fresh = new_slide_from_preset(preset);
                                    store.mutate_deck(|dk| {
                                        if let Some(sl) = dk.slides.get_mut(s_idx) {
                                            fresh.id = sl.id.clone();
                                            if !sl.speaker_notes.is_empty() {
                                                fresh.speaker_notes = sl.speaker_notes.clone();
                                            }
                                            *sl = fresh;
                                        }
                                    });
                                }
                            >
                                {preset.label()}
                            </button>
                        }
                    })
                    .collect_view()}
            </div>
        </div>

        <div class="sw-insp-section">
            <label class="sw-insp-label">"Theme"</label>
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
        </div>

        <div class="sw-insp-section">
            <label class="sw-insp-label">"Transition"</label>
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

        <div class="sw-insp-section">
            <div class="sw-insp-label">
                <span>"Accent Color"</span>
                <button
                    class="sw-text-link"
                    on:click=move |_| {
                        store.mutate_deck(|dk| {
                            if let Some(sl) = dk.slides.get_mut(s_idx) {
                                sl.accent_override = None;
                            }
                        });
                    }
                >
                    "Default"
                </button>
            </div>
            <div class="sw-swatches">
                {SWATCH_COLORS
                    .iter()
                    .take(7)
                    .map(|&(name, hex)| {
                        view! {
                            <button
                                class=move || {
                                    let active = deck.with(|d| d.slides.get(s_idx).is_some_and(|s| s.accent_override.as_deref() == Some(hex)));
                                    if active { "sw-swatch active" } else { "sw-swatch" }
                                }
                                title=name
                                style=format!("background:{hex};")
                                on:click=move |_| {
                                    store.mutate_deck(|dk| {
                                        if let Some(sl) = dk.slides.get_mut(s_idx) {
                                            sl.accent_override = Some(hex.into());
                                        }
                                    });
                                }
                            ></button>
                        }
                    })
                    .collect_view()}
            </div>
        </div>
    }
    .into_any()
}
