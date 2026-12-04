mod editor;
pub mod model;
pub mod sketch;
mod store;
pub mod styles;

use boredroom_core::{AppId, CrossAppEvent};
use boredroom_storage::{
    icon_more_horizontal, icon_search, trigger_download_bytes, HeaderActions, HeaderCenter,
    IndependentAppHeader, WorkspaceContext, SAMPLE_NAPKIN_FILE_ID,
};
use leptos::ev;
use leptos::prelude::*;

use crate::editor::NoteEditorPane;
use crate::model::{
    export_note_markdown, filter_notes, format_note_short_date, note_snippet, note_to_typo_doc,
    NoteFilter, RichNapkinNote, RichNapkinWorkspace,
};
use crate::store::NapkinStore;
use crate::styles::NAPKIN_CSS;

#[component]
pub fn NapkinApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    // Blank-by-default: opens existing Napkin file or materializes a clean single blank note.
    let initial_rec = ctx.ensure_active_file_for_app(AppId::Napkin);
    let initial_fid = initial_rec.id.clone();
    let initial_ws = RichNapkinWorkspace::from_json_str(&initial_rec.content);
    let initial_note_id = initial_ws.notes.first().map(|n| n.id.clone());
    let initial_has_sketch = initial_ws
        .notes
        .first()
        .is_some_and(|n| !n.sketches.is_empty());

    let file_id = RwSignal::new(initial_fid);
    let workspace = RwSignal::new(initial_ws);
    let active_filter = RwSignal::new(NoteFilter::All);
    let search_query = RwSignal::new(String::new());
    let selected_note_id = RwSignal::new(initial_note_id);

    let sidebar_open = RwSignal::new(true);
    let sketch_open = RwSignal::new(initial_has_sketch);
    let menu_open = RwSignal::new(false);
    let new_notebook_input = RwSignal::new(String::new());
    let last_seen_handoff = RwSignal::new(ctx.handoff_seq.get_untracked());

    let store = NapkinStore {
        ctx,
        file_id,
        workspace,
        selected_note_id,
    };

    // Guarded sync when active file switches (e.g., user clicks "Load Sample Notes" or opens from Hoard).
    Effect::new(move |_| {
        let active = ctx.active_file_id.get();
        if ctx.active_app.get_untracked() != AppId::Napkin {
            return;
        }
        let target_rec = active
            .and_then(|aid| {
                ctx.drive.with_untracked(|d| {
                    d.get_file(&aid)
                        .filter(|f| !f.trashed && f.app == AppId::Napkin)
                        .cloned()
                })
            })
            .unwrap_or_else(|| ctx.ensure_active_file_for_app(AppId::Napkin));

        if target_rec.id != file_id.get_untracked() {
            let loaded = RichNapkinWorkspace::from_json_str(&target_rec.content);
            let first_id = loaded.notes.first().map(|n| n.id.clone());
            let has_sk = loaded.notes.first().is_some_and(|n| !n.sketches.is_empty());
            file_id.set(target_rec.id);
            workspace.set(loaded);
            active_filter.set(NoteFilter::All);
            search_query.set(String::new());
            selected_note_id.set(first_id);
            sketch_open.set(has_sk);
        }
    });

    // Listen for CrossAppEvent::CreateNoteFromSelection so quick-captured notes appear immediately.
    Effect::new(move |_| {
        let Some(handoff) = ctx.last_handoff.get() else {
            return;
        };
        if handoff.seq <= last_seen_handoff.get_untracked() {
            return;
        }
        last_seen_handoff.set(handoff.seq);

        if let CrossAppEvent::CreateNoteFromSelection { .. } = handoff.event {
            let target_id = ctx.drive.with_untracked(|d| {
                if d.get_file(SAMPLE_NAPKIN_FILE_ID).is_some() {
                    SAMPLE_NAPKIN_FILE_ID.to_string()
                } else {
                    d.files_for_app(AppId::Napkin)
                        .first()
                        .map(|f| f.id.clone())
                        .unwrap_or_else(|| file_id.get_untracked())
                }
            });
            let reloaded_opt = ctx.drive.with_untracked(|d| {
                d.get_file(&target_id)
                    .map(|f| RichNapkinWorkspace::from_json_str(&f.content))
            });
            if let Some(mut reloaded) = reloaded_opt {
                let restored = reloaded.restore_missing_sketches_from_mirror();
                let newest_id = reloaded.notes.first().map(|n| n.id.clone());
                file_id.set(target_id);
                workspace.set(reloaded);
                if restored {
                    store.persist();
                }
                active_filter.set(NoteFilter::All);
                search_query.set(String::new());
                if newest_id.is_some() {
                    selected_note_id.set(newest_id);
                }
            }
        }
    });

    // Close note actions menu on Escape; clean up listener on unmount.
    let kd_handle = window_event_listener(ev::keydown, move |e: web_sys::KeyboardEvent| {
        if ctx.active_app.get_untracked() != AppId::Napkin {
            return;
        }
        if e.key() == "Escape" && menu_open.get_untracked() {
            menu_open.set(false);
        }
    });
    on_cleanup(move || {
        kd_handle.remove();
    });

    let select_note = move |id: String| {
        let has_sk = workspace.with_untracked(|ws| {
            ws.notes
                .iter()
                .find(|n| n.id == id)
                .is_some_and(|n| !n.sketches.is_empty())
        });
        selected_note_id.set(Some(id));
        sketch_open.set(has_sk);
    };

    let create_note = move |title_opt: Option<String>, notebook_override: Option<String>| -> String {
        let target_nb = notebook_override.unwrap_or_else(|| match active_filter.get_untracked() {
            NoteFilter::Notebook(nb) => nb,
            _ => workspace.with_untracked(|ws| {
                ws.notebooks
                    .first()
                    .cloned()
                    .unwrap_or_else(|| "Notes".into())
            }),
        });
        let initial_tags = match active_filter.get_untracked() {
            NoteFilter::Tag(t) => vec![t],
            _ => Vec::new(),
        };
        let pinned = matches!(active_filter.get_untracked(), NoteFilter::Pinned);
        let mut note = RichNapkinNote::blank(target_nb.clone());
        if let Some(t) = title_opt {
            note.title = t;
        }
        note.tags = initial_tags;
        note.pinned = pinned;
        let id = note.id.clone();

        store.mutate_workspace(|ws| {
            if !ws.notebooks.iter().any(|n| n == &target_nb) {
                ws.notebooks.push(target_nb);
            }
            ws.notes.insert(0, note);
        });
        selected_note_id.set(Some(id.clone()));
        sketch_open.set(false);
        id
    };

    let open_or_create_page_link = move |target_title: String| {
        let existing_id = workspace.with_untracked(|ws| {
            ws.find_note_by_title(&target_title).map(|n| n.id.clone())
        });
        if let Some(id) = existing_id {
            active_filter.set(NoteFilter::All);
            search_query.set(String::new());
            select_note(id);
        } else {
            let cur_nb = selected_note_id.get_untracked().and_then(|nid| {
                workspace.with_untracked(|ws| {
                    ws.notes
                        .iter()
                        .find(|n| n.id == nid)
                        .map(|n| n.notebook.clone())
                })
            });
            active_filter.set(NoteFilter::All);
            search_query.set(String::new());
            let new_nid = create_note(Some(target_title.clone()), cur_nb);
            selected_note_id.set(Some(new_nid));
            ctx.toast_info(format!("Created \"{target_title}\""), "");
        }
    };

    let promote_to_typo = move |_| {
        menu_open.set(false);
        let Some(nid) = selected_note_id.get_untracked() else {
            return;
        };
        let Some(note) = workspace.with_untracked(|ws| ws.notes.iter().find(|n| n.id == nid).cloned())
        else {
            return;
        };
        let typo_doc = note_to_typo_doc(&note);
        let title = typo_doc.title.clone();
        let blocks_json = serde_json::to_string_pretty(&typo_doc).unwrap_or_default();
        ctx.dispatch(CrossAppEvent::OpenInTypo { title, blocks_json });
    };

    let do_export_markdown = move |_| {
        menu_open.set(false);
        let Some(nid) = selected_note_id.get_untracked() else {
            return;
        };
        let Some(note) = workspace.with_untracked(|ws| ws.notes.iter().find(|n| n.id == nid).cloned())
        else {
            return;
        };
        let md = export_note_markdown(&note);
        let fname = format!("{}.md", sanitize_filename(&note.title));
        match trigger_download_bytes(&fname, "text/markdown;charset=utf-8", md.as_bytes()) {
            Ok(()) => ctx.toast_info(format!("Exported {fname}"), ""),
            Err(err) => ctx.toast_error(&err),
        }
    };

    let do_delete_note = move |_| {
        menu_open.set(false);
        let Some(del_id) = selected_note_id.get_untracked() else {
            return;
        };
        let mut next_sel = None;
        store.mutate_workspace(|w| {
            w.notes.retain(|n| n.id != del_id);
            if w.notes.is_empty() {
                let nb = w
                    .notebooks
                    .first()
                    .cloned()
                    .unwrap_or_else(|| "Notes".into());
                let blank = RichNapkinNote::blank(nb);
                next_sel = Some(blank.id.clone());
                w.notes.push(blank);
            } else {
                next_sel = w.notes.first().map(|n| n.id.clone());
            }
        });
        selected_note_id.set(next_sel);
        sketch_open.set(false);
        ctx.toast_info("Note deleted", "");
    };

    let add_notebook = move |name: String| {
        let clean = name.trim().to_string();
        if clean.is_empty() {
            return;
        }
        store.mutate_workspace(|ws| {
            if !ws
                .notebooks
                .iter()
                .any(|nb| nb.eq_ignore_ascii_case(&clean))
            {
                ws.notebooks.push(clean.clone());
            }
        });
        active_filter.set(NoteFilter::Notebook(clean));
        new_notebook_input.set(String::new());
    };

    // Memoized active note ID so typing inside the editor never remounts DOM or drops focus.
    let active_note_key = Memo::new(move |_| {
        let sel = selected_note_id.get()?;
        let exists = workspace.with(|ws| ws.notes.iter().any(|n| n.id == sel));
        if exists {
            Some(sel)
        } else {
            None
        }
    });

    let header_title = Signal::derive(move || {
        let sel = selected_note_id.get();
        workspace.with(|ws| {
            sel.and_then(|id| ws.notes.iter().find(|n| n.id == id))
                .map(|n| {
                    if n.title.trim().is_empty() {
                        "Untitled note".to_string()
                    } else {
                        n.title.clone()
                    }
                })
                .unwrap_or_else(|| "Notes".into())
        })
    });

    let header_status = Signal::derive(move || {
        let sel = selected_note_id.get();
        let words = workspace.with(|ws| {
            sel.and_then(|id| ws.notes.iter().find(|n| n.id == id))
                .map(|n| n.word_count())
                .unwrap_or(0)
        });
        let saved = ctx.storage_status.get();
        if words > 0 {
            format!("{words} words · {saved}")
        } else {
            saved
        }
    });

    view! {
        <style>{NAPKIN_CSS}</style>
        <div class="nk-shell">
            // Unified 48px Independent Apple Notes + Notion Header
            <IndependentAppHeader
                app=AppId::Napkin
                title=header_title
                status=header_status
            >
                <HeaderCenter slot>
                    <div class="nk-header-search">
                        <span class="nk-header-search-ico">{icon_search()}</span>
                        <input
                            type="text"
                            class="nk-header-search-input"
                            placeholder="Search notes..."
                            prop:value=move || search_query.get()
                            on:input=move |ev| search_query.set(event_target_value(&ev))
                        />
                        <Show when=move || !search_query.get().is_empty()>
                            <button
                                class="nk-header-search-clear"
                                title="Clear search"
                                on:click=move |_| search_query.set(String::new())
                            >
                                "×"
                            </button>
                        </Show>
                    </div>
                </HeaderCenter>

                <HeaderActions slot>
                    <button
                        class=move || if sidebar_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Toggle Notebooks sidebar"
                        on:click=move |_| sidebar_open.update(|v| *v = !*v)
                    >
                        {ico_sidebar()}
                    </button>

                    <button
                        class="br-tool-btn"
                        title="New note"
                        on:click=move |_| {
                            create_note(None, None);
                        }
                    >
                        {ico_new_note()}
                        <span>"New Note"</span>
                    </button>

                    <button
                        class=move || if sketch_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Toggle freehand sketch"
                        on:click=move |_| sketch_open.update(|v| *v = !*v)
                    >
                        {ico_pen()}
                        <span>"Sketch"</span>
                    </button>

                    // Note Actions Menu (•••)
                    <div class="br-popover-anchor">
                        <button
                            class=move || if menu_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                            title="Note actions"
                            aria-label="Note actions"
                            on:click=move |e| {
                                e.stop_propagation();
                                menu_open.update(|v| *v = !*v);
                            }
                        >
                            {icon_more_horizontal()}
                        </button>
                        <Show when=move || menu_open.get()>
                            <div class="br-popover-backdrop" on:click=move |_| menu_open.set(false) />
                            <div class="br-popover br-menu br-menu-right" on:click=move |e| e.stop_propagation()>
                                <button class="br-menu-item" on:click=promote_to_typo>
                                    <span>"Promote to Typo Document"</span>
                                </button>
                                <button class="br-menu-item" on:click=do_export_markdown>
                                    <span>"Export Markdown"</span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        menu_open.set(false);
                                        ctx.load_sample_for_app(AppId::Napkin);
                                    }
                                >
                                    <span>"Load Sample Notes"</span>
                                </button>
                                <div class="br-menu-sep"></div>
                                <button class="br-menu-item danger" on:click=do_delete_note>
                                    <span>"Delete Note"</span>
                                </button>
                            </div>
                        </Show>
                    </div>
                </HeaderActions>
            </IndependentAppHeader>

            // Warm Minimal 3-Pane Body
            <div class="nk-body">
                // PANE 1: Collapsible Notebooks & Tags Sidebar
                <Show when=move || sidebar_open.get()>
                    {render_notebooks_sidebar(
                        workspace,
                        active_filter,
                        new_notebook_input,
                        Callback::new(add_notebook),
                    )}
                </Show>

                // PANE 2: Chronological Notes List
                {render_notes_list(
                    store,
                    active_filter,
                    search_query,
                    Callback::new(select_note),
                    Callback::new(move |_| {
                        search_query.set(String::new());
                        create_note(None, None);
                    }),
                )}

                // PANE 3: Expansive Calm Note Canvas
                <main class="nk-editor-pane">
                    {move || {
                        let Some(nid) = active_note_key.get() else {
                            return view! {
                                <div class="nk-empty-wrap">
                                    <p style="margin:0;">"Select a note or start a new one."</p>
                                    <button
                                        class="br-btn br-btn-sm br-btn-primary"
                                        on:click=move |_| {
                                            create_note(None, None);
                                        }
                                    >
                                        "+ New Note"
                                    </button>
                                </div>
                            }
                            .into_any();
                        };

                        view! {
                            <NoteEditorPane
                                store=store
                                note_id=nid
                                sketch_open=sketch_open
                                on_open_page_link=Callback::new(open_or_create_page_link)
                                on_select_note=Callback::new(move |id| {
                                    active_filter.set(NoteFilter::All);
                                    search_query.set(String::new());
                                    select_note(id);
                                })
                            />
                        }
                        .into_any()
                    }}
                </main>
            </div>
        </div>
    }
}

fn render_notebooks_sidebar(
    workspace: RwSignal<RichNapkinWorkspace>,
    active_filter: RwSignal<NoteFilter>,
    new_notebook_input: RwSignal<String>,
    on_add_notebook: Callback<String>,
) -> AnyView {
    view! {
        <aside class="nk-sidebar">
            <div class="nk-side-group">
                <button
                    class=move || if active_filter.get() == NoteFilter::All { "nk-nav-btn active" } else { "nk-nav-btn" }
                    on:click=move |_| active_filter.set(NoteFilter::All)
                >
                    <span class="nk-nav-left">
                        {ico_all_notes()}
                        <span class="nk-nav-name">"All Notes"</span>
                    </span>
                    <span class="nk-count">{move || workspace.with(|ws| ws.notes.len())}</span>
                </button>
                <button
                    class=move || if active_filter.get() == NoteFilter::Pinned { "nk-nav-btn active" } else { "nk-nav-btn" }
                    on:click=move |_| active_filter.set(NoteFilter::Pinned)
                >
                    <span class="nk-nav-left">
                        {ico_star_outline()}
                        <span class="nk-nav-name">"Pinned"</span>
                    </span>
                    <span class="nk-count">
                        {move || workspace.with(|ws| ws.notes.iter().filter(|n| n.pinned).count())}
                    </span>
                </button>
            </div>

            <div class="nk-side-group">
                <div class="nk-side-label">"Notebooks"</div>
                {move || {
                    let ws = workspace.get();
                    let cur = active_filter.get();
                    ws.notebooks
                        .into_iter()
                        .map(|nb| {
                            let count = ws.notes.iter().filter(|n| n.notebook == nb).count();
                            let nb_click = nb.clone();
                            let is_active = cur == NoteFilter::Notebook(nb.clone());
                            view! {
                                <button
                                    class=if is_active { "nk-nav-btn active" } else { "nk-nav-btn" }
                                    on:click=move |_| active_filter.set(NoteFilter::Notebook(nb_click.clone()))
                                >
                                    <span class="nk-nav-left">
                                        {ico_folder()}
                                        <span class="nk-nav-name">{nb}</span>
                                    </span>
                                    <span class="nk-count">{count}</span>
                                </button>
                            }
                        })
                        .collect_view()
                }}

                <div class="nk-new-nb-row">
                    <input
                        type="text"
                        class="br-input nk-mini-input"
                        placeholder="+ New notebook"
                        prop:value=move || new_notebook_input.get()
                        on:input=move |ev| new_notebook_input.set(event_target_value(&ev))
                        on:keydown=move |ev| {
                            if ev.key() == "Enter" {
                                on_add_notebook.run(new_notebook_input.get_untracked());
                            }
                        }
                    />
                </div>
            </div>

            {move || {
                let tags = workspace.with(|ws| ws.all_tags());
                if tags.is_empty() {
                    return None;
                }
                let cur = active_filter.get();
                Some(view! {
                    <div class="nk-side-group">
                        <div class="nk-side-label">"Tags"</div>
                        <div class="nk-tag-list">
                            {tags
                                .into_iter()
                                .map(|(tag, cnt)| {
                                    let t_click = tag.clone();
                                    let is_active = cur == NoteFilter::Tag(tag.clone());
                                    view! {
                                        <button
                                            class=if is_active { "nk-tag-chip active" } else { "nk-tag-chip" }
                                            on:click=move |_| {
                                                if active_filter.get_untracked() == NoteFilter::Tag(t_click.clone()) {
                                                    active_filter.set(NoteFilter::All);
                                                } else {
                                                    active_filter.set(NoteFilter::Tag(t_click.clone()));
                                                }
                                            }
                                        >
                                            <span>{format!("#{tag}")}</span>
                                            <span class="nk-count">{cnt}</span>
                                        </button>
                                    }
                                })
                                .collect_view()}
                        </div>
                    </div>
                })
            }}
        </aside>
    }
    .into_any()
}

fn render_notes_list(
    store: NapkinStore,
    active_filter: RwSignal<NoteFilter>,
    search_query: RwSignal<String>,
    on_select: Callback<String>,
    on_create: Callback<()>,
) -> AnyView {
    let workspace = store.workspace;
    let selected_note_id = store.selected_note_id;

    view! {
        <section class="nk-list-pane">
            <div class="nk-list-head">
                <span class="nk-list-title">
                    {move || match active_filter.get() {
                        NoteFilter::All => "All Notes".to_string(),
                        NoteFilter::Pinned => "Pinned".to_string(),
                        NoteFilter::Notebook(nb) => nb,
                        NoteFilter::Tag(t) => format!("#{t}"),
                    }}
                </span>
                <span class="nk-list-count">
                    {move || {
                        let q = search_query.get();
                        let flt = active_filter.get();
                        let count = workspace.with(|ws| filter_notes(&ws.notes, &flt, &q).len());
                        if count == 1 {
                            "1 note".to_string()
                        } else {
                            format!("{count} notes")
                        }
                    }}
                </span>
            </div>

            <div class="nk-notes-list">
                {move || {
                    let ws = workspace.get();
                    let flt = active_filter.get();
                    let q = search_query.get();
                    let cur_sel = selected_note_id.get();
                    let filtered: Vec<RichNapkinNote> =
                        filter_notes(&ws.notes, &flt, &q).into_iter().cloned().collect();

                    if filtered.is_empty() {
                        return view! {
                            <div class="nk-empty-wrap">
                                <p style="margin:0;">"No matching notes."</p>
                                <button
                                    class="br-inline-link"
                                    on:click=move |_| on_create.run(())
                                >
                                    "Create a new note"
                                </button>
                            </div>
                        }
                        .into_any();
                    }

                    filtered
                        .into_iter()
                        .map(|note| {
                            let nid = note.id.clone();
                            let nid_sel = nid.clone();
                            let nid_pin = nid.clone();
                            let is_active = cur_sel.as_deref() == Some(nid.as_str());
                            let is_untitled = note.title.trim().is_empty();
                            let title = if is_untitled {
                                "Untitled note".to_string()
                            } else {
                                note.title.clone()
                            };
                            let snippet = note_snippet(&note);
                            let short_date = format_note_short_date(&note.updated_at);
                            let pinned = note.pinned;
                            let has_sketch = !note.sketches.is_empty();
                            let check_total = note.checklist.len();
                            let check_done = note.checklist.iter().filter(|c| c.done).count();

                            view! {
                                <div
                                    class=if is_active { "nk-note-row active" } else { "nk-note-row" }
                                    on:click=move |_| on_select.run(nid_sel.clone())
                                >
                                    <div class="nk-note-row-top">
                                        <span class=if is_untitled { "nk-note-row-title untitled" } else { "nk-note-row-title" }>
                                            {title}
                                        </span>
                                        <button
                                            class=if pinned { "nk-pin-btn pinned" } else { "nk-pin-btn" }
                                            title=if pinned { "Unpin" } else { "Pin" }
                                            on:click=move |e| {
                                                e.stop_propagation();
                                                let target = nid_pin.clone();
                                                store.mutate_workspace(|w| {
                                                    if let Some(n) = w.notes.iter_mut().find(|x| x.id == target) {
                                                        n.pinned = !n.pinned;
                                                    }
                                                });
                                            }
                                        >
                                            {ico_star_sm(pinned)}
                                        </button>
                                    </div>

                                    <div class="nk-note-row-sub">
                                        <span class="nk-note-date">{short_date}</span>
                                        <span class="nk-note-snippet">{snippet}</span>
                                    </div>

                                    {(check_total > 0 || has_sketch).then(|| view! {
                                        <div class="nk-note-row-meta">
                                            {(check_total > 0).then(|| view! {
                                                <span>{format!("{check_done}/{check_total} tasks")}</span>
                                            })}
                                            {has_sketch.then(|| view! { <span>"Sketch"</span> })}
                                        </div>
                                    })}
                                </div>
                            }
                        })
                        .collect_view()
                        .into_any()
                }}
            </div>
        </section>
    }
    .into_any()
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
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
        "note".into()
    } else {
        trimmed.to_string()
    }
}

// Crisp Minimal SVG Icons

fn ico_sidebar() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="2.5" width="12" height="11" rx="1.8"/>
            <line x1="6" y1="2.5" x2="6" y2="13.5"/>
        </svg>
    }
}

fn ico_new_note() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M10.8 2.2a1.6 1.6 0 0 1 2.3 2.3L6.6 11l-2.9.7.7-2.9 6.4-6.6Z"/>
            <path d="M13 8.8V12a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 12V4.5A1.5 1.5 0 0 1 4 3h3.2"/>
        </svg>
    }
}

fn ico_pen() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11.6 2.4a1.6 1.6 0 0 1 2.2 2.2L6 12.4l-3.2.8.8-3.2 8-7.6Z"/>
        </svg>
    }
}

fn ico_all_notes() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2.5" y="2" width="11" height="12" rx="1.8"/>
            <path d="M5.2 5.6h5.6M5.2 8.2h5.6M5.2 10.8h3.4"/>
        </svg>
    }
}

fn ico_folder() -> impl IntoView {
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2.2 4.5A1.5 1.5 0 0 1 3.7 3h2.6l1.3 1.5h4.7a1.5 1.5 0 0 1 1.5 1.5v5.5a1.5 1.5 0 0 1-1.5 1.5H3.7a1.5 1.5 0 0 1-1.5-1.5V4.5Z"/>
        </svg>
    }
}

fn ico_star_outline() -> impl IntoView {
    ico_star_sm(false)
}

fn ico_star_sm(filled: bool) -> impl IntoView {
    let fill = if filled { "currentColor" } else { "none" };
    view! {
        <svg class="nk-ico" viewBox="0 0 16 16" fill=fill stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="8,1.8 9.9,5.7 14.2,6.3 11.1,9.3 11.8,13.6 8,11.6 4.2,13.6 4.9,9.3 1.8,6.3 6.1,5.7"/>
        </svg>
    }
}
