use boredroom_core::{new_id, AppId, NoteCheckItem};
use leptos::html;
use leptos::prelude::*;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::JsCast;

use crate::model::{
    extract_page_links, find_backlinks, format_note_timestamp, html_to_markdown_text, SketchStroke,
};
use crate::sketch::NapkinSketchPad;
use crate::store::NapkinStore;

#[component]
pub(crate) fn NoteEditorPane(
    store: NapkinStore,
    note_id: String,
    sketch_open: RwSignal<bool>,
    on_open_page_link: Callback<String>,
    on_select_note: Callback<String>,
) -> impl IntoView {
    let workspace = store.workspace;
    let ctx = store.ctx;

    let editor_ref = NodeRef::<html::Div>::new();
    let new_tag_input = RwSignal::new(String::new());
    let new_check_input = RwSignal::new(String::new());
    let link_menu_open = RwSignal::new(false);
    let custom_link_input = RwSignal::new(String::new());

    // Show checklist section automatically if note already has checklist items; toggleable from toolbar.
    let initial_has_checks = workspace.with_untracked(|ws| {
        ws.notes
            .iter()
            .find(|n| n.id == note_id)
            .is_some_and(|n| !n.checklist.is_empty())
    });
    let checklist_open = RwSignal::new(initial_has_checks);

    // Live active formatting indicators
    let fmt_bold = RwSignal::new(false);
    let fmt_italic = RwSignal::new(false);
    let fmt_underline = RwSignal::new(false);
    let fmt_ul = RwSignal::new(false);
    let fmt_heading = RwSignal::new(false);
    let fmt_quote = RwSignal::new(false);

    let initial_html = workspace.with_untracked(|ws| {
        ws.notes
            .iter()
            .find(|n| n.id == note_id)
            .map(|n| n.initial_editor_html())
            .unwrap_or_default()
    });
    let initial_is_blank = workspace.with_untracked(|ws| {
        ws.notes
            .iter()
            .find(|n| n.id == note_id)
            .is_some_and(|n| n.is_empty())
    });

    // Hydrate contenteditable HTML ONCE on mount for this note (never on every keystroke -> zero cursor jump!).
    let initialized = RwSignal::new(false);
    Effect::new(move |_| {
        if initialized.get_untracked() {
            return;
        }
        if let Some(el) = editor_ref.get() {
            initialized.set(true);
            el.set_inner_html(&initial_html);
            if initial_is_blank {
                let _ = el.focus();
            }
        }
    });

    let refresh_fmt_state = move || {
        #[cfg(target_arch = "wasm32")]
        {
            fmt_bold.set(query_command_state("bold"));
            fmt_italic.set(query_command_state("italic"));
            fmt_underline.set(query_command_state("underline"));
            fmt_ul.set(query_command_state("insertUnorderedList"));
            let blk = query_command_value("formatBlock").to_ascii_lowercase();
            fmt_heading.set(blk == "h1" || blk == "h2" || blk == "h3");
            fmt_quote.set(blk == "blockquote");
        }
    };

    let nid_val = StoredValue::new(note_id.clone());

    // Keep formatting bar buttons synced with cursor selection; clean up on unmount!
    #[cfg(target_arch = "wasm32")]
    {
        if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
            let cb = wasm_bindgen::closure::Closure::<dyn FnMut()>::new(move || {
                if fmt_bold.try_get_untracked().is_some() {
                    refresh_fmt_state();
                }
            });
            let _ = doc
                .add_event_listener_with_callback("selectionchange", cb.as_ref().unchecked_ref());
            let listener_guard = StoredValue::new_local((doc, cb));
            on_cleanup(move || {
                listener_guard.with_value(|(d, c)| {
                    let _ = d.remove_event_listener_with_callback(
                        "selectionchange",
                        c.as_ref().unchecked_ref(),
                    );
                });
            });
        }
    }

    let sync_from_editor = move || {
        let Some(el) = editor_ref.get_untracked() else {
            return;
        };
        let mut raw_html = el.inner_html();
        let plain = html_to_markdown_text(&raw_html);
        if plain.trim().is_empty() && !raw_html.contains("<li") {
            if !raw_html.is_empty() {
                el.set_inner_html("");
                raw_html.clear();
            }
        }
        let html_opt = if raw_html.trim().is_empty() {
            None
        } else {
            Some(raw_html)
        };
        store.mutate_selected_note(|n| {
            n.body = plain;
            n.body_html = html_opt;
        });
    };

    let run_fmt_cmd = move |cmd: &str, value: &str| {
        if let Some(el) = editor_ref.get_untracked() {
            let _ = el.focus();
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = exec_command(cmd, value);
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (cmd, value);
        }
        sync_from_editor();
        refresh_fmt_state();
    };

    let toggle_block_tag = move |target_tag: &str| {
        if let Some(el) = editor_ref.get_untracked() {
            let _ = el.focus();
        }
        #[cfg(target_arch = "wasm32")]
        {
            let cur = query_command_value("formatBlock").to_ascii_lowercase();
            if cur == target_tag.to_ascii_lowercase() {
                let _ = exec_command("formatBlock", "p");
            } else {
                let _ = exec_command("formatBlock", target_tag);
            }
        }
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = target_tag;
        }
        sync_from_editor();
        refresh_fmt_state();
    };

    let insert_page_link_text = move |target_title: String| {
        let clean = target_title.trim().to_string();
        if clean.is_empty() {
            return;
        }
        let token = format!("[[{clean}]]");
        #[cfg(target_arch = "wasm32")]
        if let Some(el) = editor_ref.get_untracked() {
            let _ = el.focus();
            // If selection isn't currently inside the editor (e.g. came from the custom title input),
            // collapse selection to the end of the editor so the link appends naturally.
            if let Some(sel) = web_sys::window().and_then(|w| w.get_selection().ok().flatten()) {
                let inside = sel
                    .anchor_node()
                    .is_some_and(|node| el.contains(Some(&node)));
                if !inside {
                    if let Some(doc) = web_sys::window().and_then(|w| w.document()) {
                        if let Ok(range) = doc.create_range() {
                            let _ = range.select_node_contents(&el);
                            range.collapse_with_to_start(false);
                            let _ = sel.remove_all_ranges();
                            let _ = sel.add_range(&range);
                        }
                    }
                }
            }
            let ok = exec_command("insertText", &format!(" {token} "));
            if !ok {
                let mut cur = el.inner_html();
                cur.push_str(&format!(" <p>{token}</p>"));
                el.set_inner_html(&cur);
            }
        }
        #[cfg(not(target_arch = "wasm32"))]
        let _ = token;
        sync_from_editor();
        link_menu_open.set(false);
        custom_link_input.set(String::new());
    };

    let add_checklist_item = move |text: String| {
        let trimmed = text.trim().to_string();
        checklist_open.set(true);
        store.mutate_selected_note(|n| {
            n.checklist.push(NoteCheckItem {
                id: new_id("chk"),
                text: trimmed,
                done: false,
            });
        });
    };

    let nid_nb = note_id.clone();
    let nid_pin_cls = note_id.clone();
    let nid_pin_ico = note_id.clone();
    let nid_upd = note_id.clone();
    let nid_title = note_id.clone();
    let nid_tags = note_id.clone();
    let nid_out_links = note_id.clone();
    let nid_chk_ids = note_id.clone();
    let nid_sk = note_id.clone();
    let nid_bl = note_id;

    let checklist_ids = Memo::new(move |_| {
        workspace.with(|ws| {
            ws.notes
                .iter()
                .find(|n| n.id == nid_chk_ids)
                .map(|n| n.checklist.iter().map(|c| c.id.clone()).collect::<Vec<_>>())
                .unwrap_or_default()
        })
    });

    let current_strokes = Signal::derive(move || {
        workspace.with(|ws| {
            ws.notes
                .iter()
                .find(|n| n.id == nid_sk)
                .map(|n| n.sketches.clone())
                .unwrap_or_default()
        })
    });
    let theme_mode = Signal::derive(move || ctx.settings.get().theme);
    let on_sketch_commit = Callback::new(move |strokes: Vec<SketchStroke>| {
        store.mutate_selected_note(|note| {
            note.sketches = strokes;
        });
    });

    view! {
        // Single Sleek Inline Formatting Bar (Apple Notes + Notion)
        <div class="br-tool-bar nk-format-bar">
            <div class="br-tool-group">
                <button
                    class=move || if fmt_bold.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Bold (⌘B)"
                    on:mousedown=move |e| e.prevent_default()
                    on:click=move |_| run_fmt_cmd("bold", "")
                >
                    <strong>"B"</strong>
                </button>
                <button
                    class=move || if fmt_italic.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Italic (⌘I)"
                    on:mousedown=move |e| e.prevent_default()
                    on:click=move |_| run_fmt_cmd("italic", "")
                >
                    <em>"I"</em>
                </button>
                <button
                    class=move || if fmt_underline.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Underline (⌘U)"
                    on:mousedown=move |e| e.prevent_default()
                    on:click=move |_| run_fmt_cmd("underline", "")
                >
                    <u>"U"</u>
                </button>

                <span class="br-tool-sep"></span>

                <button
                    class=move || if fmt_heading.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Heading"
                    on:mousedown=move |e| e.prevent_default()
                    on:click=move |_| toggle_block_tag("h2")
                >
                    "H"
                </button>
                <button
                    class=move || if fmt_ul.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Bullet list"
                    on:mousedown=move |e| e.prevent_default()
                    on:click=move |_| run_fmt_cmd("insertUnorderedList", "")
                >
                    {ico_bullets()}
                </button>
                <button
                    class=move || if checklist_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Add checklist item"
                    on:click=move |_| {
                        if !checklist_open.get_untracked() {
                            checklist_open.set(true);
                            let empty = checklist_ids.get_untracked().is_empty();
                            if empty {
                                add_checklist_item(String::new());
                            }
                        } else {
                            add_checklist_item(String::new());
                        }
                    }
                >
                    {ico_checklist()}
                </button>
                <button
                    class=move || if fmt_quote.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Quote"
                    on:mousedown=move |e| e.prevent_default()
                    on:click=move |_| toggle_block_tag("blockquote")
                >
                    {ico_quote()}
                </button>

                <span class="br-tool-sep"></span>

                // [[Page Link]] Popover
                <div class="br-popover-anchor">
                    <button
                        class=move || if link_menu_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Insert [[Page Link]]"
                        on:mousedown=move |e| e.prevent_default()
                        on:click=move |e| {
                            e.stop_propagation();
                            link_menu_open.update(|v| *v = !*v);
                        }
                    >
                        {ico_link()}
                        <span>"[[Link]]"</span>
                    </button>
                    <Show when=move || link_menu_open.get()>
                        <div class="br-popover-backdrop" on:click=move |_| link_menu_open.set(false) />
                        <div class="br-popover nk-link-popover" on:click=move |e| e.stop_propagation()>
                            <div class="br-menu-label">"Link to Note"</div>
                            <div class="nk-link-custom-row">
                                <input
                                    type="text"
                                    class="br-input nk-mini-input"
                                    placeholder="Page title..."
                                    prop:value=move || custom_link_input.get()
                                    on:input=move |ev| custom_link_input.set(event_target_value(&ev))
                                    on:keydown=move |ev| {
                                        if ev.key() == "Enter" {
                                            insert_page_link_text(custom_link_input.get_untracked());
                                        }
                                    }
                                />
                                <button
                                    class="br-btn br-btn-sm"
                                    on:click=move |_| insert_page_link_text(custom_link_input.get_untracked())
                                >
                                    "Insert"
                                </button>
                            </div>
                            {move || {
                                let titles: Vec<String> = workspace.with(|ws| {
                                    nid_val.with_value(|cur_nid| {
                                        ws.notes
                                            .iter()
                                            .filter(|n| &n.id != cur_nid && !n.title.trim().is_empty())
                                            .map(|n| n.title.clone())
                                            .collect()
                                    })
                                });
                                if titles.is_empty() {
                                    return None;
                                }
                                Some(view! {
                                    <div class="br-menu-sep"></div>
                                    {titles
                                        .into_iter()
                                        .take(8)
                                        .map(|t| {
                                            let t_click = t.clone();
                                            view! {
                                                <button
                                                    class="br-menu-item"
                                                    on:mousedown=move |e| e.prevent_default()
                                                    on:click=move |_| insert_page_link_text(t_click.clone())
                                                >
                                                    <span>{t}</span>
                                                </button>
                                            }
                                        })
                                        .collect_view()}
                                })
                            }}
                        </div>
                    </Show>
                </div>

                <button
                    class=move || if sketch_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Toggle freehand sketch pad"
                    on:click=move |_| sketch_open.update(|v| *v = !*v)
                >
                    {ico_sketch()}
                    <span>"Sketch"</span>
                </button>
            </div>

            <div class="br-tool-group">
                <select
                    class="br-tool-select"
                    title="Notebook"
                    prop:value=move || {
                        workspace.with(|ws| {
                            ws.notes
                                .iter()
                                .find(|n| n.id == nid_nb)
                                .map(|n| n.notebook.clone())
                                .unwrap_or_else(|| "Notes".into())
                        })
                    }
                    on:change=move |ev| {
                        let nb = event_target_value(&ev);
                        store.mutate_selected_note(|n| n.notebook = nb);
                    }
                >
                    {move || {
                        workspace
                            .with(|ws| ws.notebooks.clone())
                            .into_iter()
                            .map(|nb| {
                                let val = nb.clone();
                                view! { <option value=val>{nb}</option> }
                            })
                            .collect_view()
                    }}
                </select>

                <button
                    class=move || {
                        let pinned = workspace.with(|ws| ws.notes.iter().find(|n| n.id == nid_pin_cls).is_some_and(|n| n.pinned));
                        if pinned { "br-tool-btn active" } else { "br-tool-btn" }
                    }
                    title="Pin note"
                    on:click=move |_| store.mutate_selected_note(|n| n.pinned = !n.pinned)
                >
                    {move || {
                        let pinned = workspace.with(|ws| ws.notes.iter().find(|n| n.id == nid_pin_ico).is_some_and(|n| n.pinned));
                        ico_star(pinned)
                    }}
                </button>
            </div>
        </div>

        // Expansive Calm Apple Notes + Notion Scroll Canvas
        <div class="nk-editor-scroll">
            <div class="nk-editor-inner">
                // Quiet timestamp + inline tags row
                <div class="nk-meta-row">
                    <span class="nk-meta-date">
                        {move || {
                            workspace.with(|ws| {
                                ws.notes
                                    .iter()
                                    .find(|n| n.id == nid_upd)
                                    .map(|n| format_note_timestamp(&n.updated_at))
                                    .unwrap_or_else(|| "Just now".into())
                            })
                        }}
                    </span>
                    <div class="nk-tags-bar">
                        {move || {
                            let tags = workspace.with(|ws| {
                                ws.notes
                                    .iter()
                                    .find(|n| n.id == nid_tags)
                                    .map(|n| n.tags.clone())
                                    .unwrap_or_default()
                            });
                            tags.into_iter()
                                .map(|tag| {
                                    let t_rm = tag.clone();
                                    view! {
                                        <span class="nk-tag-pill">
                                            <span>{format!("#{tag}")}</span>
                                            <button
                                                class="nk-tag-rm"
                                                title="Remove tag"
                                                on:click=move |_| {
                                                    let rm = t_rm.clone();
                                                    store.mutate_selected_note(|n| n.tags.retain(|t| t != &rm));
                                                }
                                            >
                                                "×"
                                            </button>
                                        </span>
                                    }
                                })
                                .collect_view()
                        }}
                        <input
                            type="text"
                            class="nk-tag-input"
                            placeholder="+ Add tag"
                            prop:value=move || new_tag_input.get()
                            on:input=move |ev| new_tag_input.set(event_target_value(&ev))
                            on:keydown=move |ev| {
                                if ev.key() == "Enter" || ev.key() == "," {
                                    ev.prevent_default();
                                    let clean = new_tag_input
                                        .get_untracked()
                                        .trim()
                                        .trim_start_matches('#')
                                        .trim_end_matches(',')
                                        .to_lowercase();
                                    if !clean.is_empty() {
                                        store.mutate_selected_note(|n| {
                                            if !n.tags.iter().any(|t| t.eq_ignore_ascii_case(&clean)) {
                                                n.tags.push(clean);
                                            }
                                        });
                                    }
                                    new_tag_input.set(String::new());
                                }
                            }
                        />
                    </div>
                </div>

                // Borderless Notion / Apple Notes Page Title
                <input
                    type="text"
                    class="nk-title-input"
                    placeholder="Untitled note"
                    prop:value=move || {
                        workspace.with(|ws| {
                            ws.notes
                                .iter()
                                .find(|n| n.id == nid_title)
                                .map(|n| n.title.clone())
                                .unwrap_or_default()
                        })
                    }
                    on:input=move |ev| {
                        let v = event_target_value(&ev);
                        store.mutate_selected_note(|n| n.title = v);
                    }
                    on:keydown=move |ev| {
                        if ev.key() == "Enter" {
                            ev.prevent_default();
                            if let Some(el) = editor_ref.get_untracked() {
                                let _ = el.focus();
                            }
                        }
                    }
                />

                // Real WYSIWYG Rich ContentEditable Surface (Zero Cursor Jump!)
                <div
                    node_ref=editor_ref
                    class="nk-rich-editor"
                    contenteditable="true"
                    data-placeholder="Start writing..."
                    on:input=move |_| sync_from_editor()
                    on:keyup=move |_| refresh_fmt_state()
                    on:mouseup=move |_| refresh_fmt_state()
                ></div>

                // Live Clickable [[Page Links]] Bar (appears cleanly whenever note contains [[...]])
                {move || {
                    let links: Vec<(String, bool)> = workspace.with(|ws| {
                        let Some(n) = ws.notes.iter().find(|n| n.id == nid_out_links) else {
                            return Vec::new();
                        };
                        extract_page_links(&n.body)
                            .into_iter()
                            .map(|t| {
                                let exists = ws.find_note_by_title(&t).is_some();
                                (t, exists)
                            })
                            .collect()
                    });
                    if links.is_empty() {
                        return None;
                    }
                    Some(view! {
                        <div class="nk-links-strip">
                            <span class="nk-links-strip-label">"Linked pages"</span>
                            {links
                                .into_iter()
                                .map(|(target, exists)| {
                                    let tgt = target.clone();
                                    view! {
                                        <button
                                            class=if exists { "nk-wikilink-pill" } else { "nk-wikilink-pill missing" }
                                            title=if exists { "Open linked note" } else { "Create & open note" }
                                            on:click=move |_| on_open_page_link.run(tgt.clone())
                                        >
                                            {if exists {
                                                format!("↗ {target}")
                                            } else {
                                                format!("+ {target}")
                                            }}
                                        </button>
                                    }
                                })
                                .collect_view()}
                        </div>
                    })
                }}

                // Interactive Checklist (shown cleanly when note has items or toggled from toolbar)
                <Show when=move || checklist_open.get() || !checklist_ids.get().is_empty()>
                    <div class="nk-section-block">
                        <div class="nk-section-head">
                            <span class="nk-section-title">"Checklist"</span>
                            {move || {
                                let (done, total) = workspace.with(|ws| {
                                    nid_val.with_value(|cur_nid| {
                                        ws.notes
                                            .iter()
                                            .find(|n| &n.id == cur_nid)
                                            .map(|n| (n.checklist.iter().filter(|c| c.done).count(), n.checklist.len()))
                                            .unwrap_or((0, 0))
                                    })
                                });
                                (total > 0).then(|| view! {
                                    <span class="nk-section-meta">{format!("{done} of {total}")}</span>
                                })
                            }}
                        </div>

                        <div class="nk-check-list">
                            <For
                                each=move || checklist_ids.get()
                                key=|cid| cid.clone()
                                children=move |cid| {
                                    let c_chk = cid.clone();
                                    let c_cls = cid.clone();
                                    let c_val = cid.clone();
                                    let c_tog = cid.clone();
                                    let c_ed = cid.clone();
                                    let c_del = cid.clone();
                                    let c_kd = cid.clone();
                                    view! {
                                        <div class="nk-check-row">
                                            <input
                                                type="checkbox"
                                                class="nk-check-box"
                                                prop:checked=move || {
                                                    workspace.with(|ws| {
                                                        nid_val.with_value(|cur_nid| {
                                                            ws.notes
                                                                .iter()
                                                                .find(|n| &n.id == cur_nid)
                                                                .and_then(|n| n.checklist.iter().find(|c| c.id == c_chk))
                                                                .is_some_and(|c| c.done)
                                                        })
                                                    })
                                                }
                                                on:change=move |_| {
                                                    let id = c_tog.clone();
                                                    store.mutate_selected_note(|n| {
                                                        if let Some(c) = n.checklist.iter_mut().find(|x| x.id == id) {
                                                            c.done = !c.done;
                                                        }
                                                    });
                                                }
                                            />
                                            <input
                                                type="text"
                                                placeholder="To-do item..."
                                                class=move || {
                                                    let done = workspace.with(|ws| {
                                                        nid_val.with_value(|cur_nid| {
                                                            ws.notes
                                                                .iter()
                                                                .find(|n| &n.id == cur_nid)
                                                                .and_then(|n| n.checklist.iter().find(|c| c.id == c_cls))
                                                                .is_some_and(|c| c.done)
                                                        })
                                                    });
                                                    if done { "nk-check-text done" } else { "nk-check-text" }
                                                }
                                                prop:value=move || {
                                                    workspace.with(|ws| {
                                                        nid_val.with_value(|cur_nid| {
                                                            ws.notes
                                                                .iter()
                                                                .find(|n| &n.id == cur_nid)
                                                                .and_then(|n| n.checklist.iter().find(|c| c.id == c_val))
                                                                .map(|c| c.text.clone())
                                                                .unwrap_or_default()
                                                        })
                                                    })
                                                }
                                                on:input=move |ev| {
                                                    let v = event_target_value(&ev);
                                                    let id = c_ed.clone();
                                                    store.mutate_selected_note(|n| {
                                                        if let Some(c) = n.checklist.iter_mut().find(|x| x.id == id) {
                                                            c.text = v;
                                                        }
                                                    });
                                                }
                                                on:keydown=move |ev| {
                                                    if ev.key() == "Enter" {
                                                        ev.prevent_default();
                                                        add_checklist_item(String::new());
                                                    } else if ev.key() == "Backspace" {
                                                        let val = event_target_value(&ev);
                                                        if val.is_empty() {
                                                            ev.prevent_default();
                                                            let id = c_kd.clone();
                                                            store.mutate_selected_note(|n| n.checklist.retain(|x| x.id != id));
                                                        }
                                                    }
                                                }
                                            />
                                            <button
                                                class="nk-check-del"
                                                title="Remove item"
                                                on:click=move |_| {
                                                    let id = c_del.clone();
                                                    store.mutate_selected_note(|n| n.checklist.retain(|x| x.id != id));
                                                }
                                            >
                                                "×"
                                            </button>
                                        </div>
                                    }
                                }
                            />
                        </div>

                        <div class="nk-check-add-row">
                            <input
                                type="text"
                                class="nk-check-add-input"
                                placeholder="+ Add item"
                                prop:value=move || new_check_input.get()
                                on:input=move |ev| new_check_input.set(event_target_value(&ev))
                                on:keydown=move |ev| {
                                    if ev.key() == "Enter" {
                                        let txt = new_check_input.get_untracked().trim().to_string();
                                        if !txt.is_empty() {
                                            add_checklist_item(txt);
                                            new_check_input.set(String::new());
                                        }
                                    }
                                }
                            />
                        </div>
                    </div>
                </Show>

                // Collapsible Freehand Napkin Sketch Canvas
                <Show when=move || sketch_open.get()>
                    <div class="nk-section-block">
                        <div class="nk-section-head">
                            <span class="nk-section-title">
                                {move || {
                                    let cnt = workspace.with(|ws| {
                                        nid_val.with_value(|cur_nid| {
                                            ws.notes
                                                .iter()
                                                .find(|n| &n.id == cur_nid)
                                                .map(|n| n.sketches.len())
                                                .unwrap_or(0)
                                        })
                                    });
                                    if cnt > 0 {
                                        format!("Sketch · {cnt}")
                                    } else {
                                        "Sketch".into()
                                    }
                                }}
                            </span>
                            <button
                                class="nk-subtle-link"
                                on:click=move |_| sketch_open.set(false)
                            >
                                "Hide"
                            </button>
                        </div>
                        <NapkinSketchPad
                            strokes=current_strokes
                            theme_mode=theme_mode
                            on_commit=on_sketch_commit
                        />
                    </div>
                </Show>

                // Automatic Backlinks (appears cleanly whenever other notes reference this note)
                {move || {
                    let hits = workspace.with(|ws| {
                        let title = ws
                            .notes
                            .iter()
                            .find(|n| n.id == nid_bl)
                            .map(|n| n.title.clone())
                            .unwrap_or_default();
                        find_backlinks(ws, &nid_bl, &title)
                    });
                    if hits.is_empty() {
                        return None;
                    }
                    Some(view! {
                        <div class="nk-section-block">
                            <div class="nk-section-head">
                                <span class="nk-section-title">
                                    {format!("Backlinks ({})", hits.len())}
                                </span>
                            </div>
                            <div class="nk-backlinks-list">
                                {hits
                                    .into_iter()
                                    .map(|hit| {
                                        let src_id = hit.source_id.clone();
                                        view! {
                                            <button
                                                class="nk-backlink-item"
                                                on:click=move |_| on_select_note.run(src_id.clone())
                                            >
                                                <div class="nk-backlink-head">
                                                    <span>{format!("↩ {}", hit.source_title)}</span>
                                                    <span class="nk-section-meta">{hit.source_notebook}</span>
                                                </div>
                                                <span class="nk-backlink-snippet">{hit.snippet}</span>
                                            </button>
                                        }
                                    })
                                    .collect_view()}
                            </div>
                        </div>
                    })
                }}

                // Whisper-quiet sample loader ONLY when workspace is completely blank
                {move || {
                    if !workspace.with(|ws| ws.is_effectively_blank()) {
                        return None;
                    }
                    Some(view! {
                        <div class="nk-quiet-empty-foot">
                            <span>"Blank note ready."</span>
                            <button
                                class="br-inline-link"
                                on:click=move |_| {
                                    ctx.load_sample_for_app(AppId::Napkin);
                                }
                            >
                                "Load sample notes"
                            </button>
                        </div>
                    })
                }}
            </div>
        </div>
    }
}

#[cfg(target_arch = "wasm32")]
fn exec_command(cmd: &str, value: &str) -> bool {
    let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
        return false;
    };
    let Ok(func_val) = js_sys::Reflect::get(&doc, &wasm_bindgen::JsValue::from_str("execCommand"))
    else {
        return false;
    };
    let Ok(func) = func_val.dyn_into::<js_sys::Function>() else {
        return false;
    };
    func.call3(
        &doc,
        &wasm_bindgen::JsValue::from_str(cmd),
        &wasm_bindgen::JsValue::FALSE,
        &wasm_bindgen::JsValue::from_str(value),
    )
    .ok()
    .and_then(|v| v.as_bool())
    .unwrap_or(false)
}

#[cfg(target_arch = "wasm32")]
fn query_command_state(cmd: &str) -> bool {
    let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
        return false;
    };
    let Ok(func_val) =
        js_sys::Reflect::get(&doc, &wasm_bindgen::JsValue::from_str("queryCommandState"))
    else {
        return false;
    };
    let Ok(func) = func_val.dyn_into::<js_sys::Function>() else {
        return false;
    };
    func.call1(&doc, &wasm_bindgen::JsValue::from_str(cmd))
        .ok()
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

#[cfg(target_arch = "wasm32")]
fn query_command_value(cmd: &str) -> String {
    let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
        return String::new();
    };
    let Ok(func_val) =
        js_sys::Reflect::get(&doc, &wasm_bindgen::JsValue::from_str("queryCommandValue"))
    else {
        return String::new();
    };
    let Ok(func) = func_val.dyn_into::<js_sys::Function>() else {
        return String::new();
    };
    func.call1(&doc, &wasm_bindgen::JsValue::from_str(cmd))
        .ok()
        .and_then(|v| v.as_string())
        .unwrap_or_default()
}

// Crisp Minimal SVG Icons

fn ico_bullets() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <circle cx="3" cy="4.2" r="0.8" fill="currentColor" stroke="none"/>
            <circle cx="3" cy="8" r="0.8" fill="currentColor" stroke="none"/>
            <circle cx="3" cy="11.8" r="0.8" fill="currentColor" stroke="none"/>
            <line x1="6" y1="4.2" x2="13.5" y2="4.2"/>
            <line x1="6" y1="8" x2="13.5" y2="8"/>
            <line x1="6" y1="11.8" x2="13.5" y2="11.8"/>
        </svg>
    }
}

fn ico_checklist() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="2.5" width="4.5" height="4.5" rx="1"/>
            <path d="m2.5 11.4 1.4 1.4 2.6-2.8"/>
            <line x1="8.5" y1="4.8" x2="14" y2="4.8"/>
            <line x1="8.5" y1="11.4" x2="14" y2="11.4"/>
        </svg>
    }
}

fn ico_quote() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <line x1="3" y1="3.2" x2="3" y2="12.8"/>
            <line x1="6.5" y1="5" x2="13.5" y2="5"/>
            <line x1="6.5" y1="8.2" x2="12" y2="8.2"/>
            <line x1="6.5" y1="11.4" x2="10.5" y2="11.4"/>
        </svg>
    }
}

fn ico_link() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M6.8 9.2a3.2 3.2 0 0 0 4.5 0l1.6-1.6a3.2 3.2 0 0 0-4.5-4.5L7.4 4"/>
            <path d="M9.2 6.8a3.2 3.2 0 0 0-4.5 0L3.1 8.4a3.2 3.2 0 1 0 4.5 4.5l1-1"/>
        </svg>
    }
}

fn ico_sketch() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11.6 2.4a1.6 1.6 0 0 1 2.2 2.2L6 12.4l-3.2.8.8-3.2 8-7.6Z"/>
        </svg>
    }
}

fn ico_star(filled: bool) -> impl IntoView {
    let fill = if filled { "currentColor" } else { "none" };
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill=fill stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="8,1.8 9.9,5.7 14.2,6.3 11.1,9.3 11.8,13.6 8,11.6 4.2,13.6 4.9,9.3 1.8,6.3 6.1,5.7"/>
        </svg>
    }
}
