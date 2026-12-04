use boredroom_core::{new_id, now_iso, DocComment};
use leptos::ev;
use leptos::prelude::*;

use crate::controller::{scroll_to_element, CommentFilter, TypoController};
use crate::icons::svg_check_square;
use crate::markdown::{replace_all_matches, replace_single_match, DocStats, MatchTarget};
use crate::rich_dom::{block_clean_plain_text, is_doc_completely_blank};
use crate::slash::block_kind_label;
use crate::templates::DocTemplateKind;

/// Compact Find & Replace bar (`Ctrl/Cmd+F`).
#[component]
pub fn TypoFindBar(ctrl: TypoController, find_hits: Memo<Vec<MatchTarget>>) -> AnyView {
    let jump_to_match = move |idx: usize| {
        let hits = find_hits.get_untracked();
        if hits.is_empty() {
            return;
        }
        let clamped = idx % hits.len();
        ctrl.find_active_idx.set(clamped);
        let blk_id = hits[clamped].block_id().to_string();
        scroll_to_element(&format!("typo-row-{blk_id}"));
    };

    let do_replace_one = move |_| {
        let hits = find_hits.get_untracked();
        if hits.is_empty() {
            return;
        }
        let idx = ctrl.find_active_idx.get_untracked() % hits.len();
        let target = hits[idx].clone();
        let repl = ctrl.replace_query.get_untracked();
        let mut applied = false;
        ctrl.mutate_discrete(|d| {
            applied = replace_single_match(d, &target, &repl);
        });
        if applied {
            let next_len = find_hits.get_untracked().len();
            ctrl.find_active_idx
                .set(if next_len > 0 { idx % next_len } else { 0 });
        }
    };

    let do_replace_all = move |_| {
        let q = ctrl.find_query.get_untracked();
        if q.is_empty() {
            return;
        }
        let repl = ctrl.replace_query.get_untracked();
        let cs = ctrl.find_case_sensitive.get_untracked();
        let mut count = 0usize;
        ctrl.mutate_discrete(|d| {
            count = replace_all_matches(d, &q, &repl, cs);
        });
        ctrl.find_active_idx.set(0);
        if count > 0 {
            ctrl.ctx
                .toast_info(format!("Replaced {count} occurrence(s)"), "");
        } else {
            ctrl.ctx.toast_info("No matches found", "");
        }
    };

    view! {
        <div class="typo-find-bar" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
            <div class="typo-find-group">
                <input
                    id="typo-find-input"
                    class="typo-find-input typo-local-input"
                    placeholder="Find..."
                    prop:value=move || ctrl.find_query.get()
                    on:input=move |ev| {
                        ctrl.find_query.set(event_target_value(&ev));
                        ctrl.find_active_idx.set(0);
                    }
                    on:keydown=move |ev: web_sys::KeyboardEvent| {
                        if ev.key() == "Enter" {
                            ev.prevent_default();
                            let cur = ctrl.find_active_idx.get_untracked();
                            if ev.shift_key() {
                                let len = find_hits.get_untracked().len().max(1);
                                jump_to_match((cur + len - 1) % len);
                            } else {
                                jump_to_match(cur + 1);
                            }
                        } else if ev.key() == "Escape" {
                            ctrl.find_open.set(false);
                        }
                    }
                />
                <button
                    class=move || if ctrl.find_case_sensitive.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Match case"
                    on:click=move |_| {
                        ctrl.find_case_sensitive.update(|v| *v = !*v);
                        ctrl.find_active_idx.set(0);
                    }
                >"Aa"</button>
                <span class="typo-find-count">
                    {move || {
                        let q = ctrl.find_query.get();
                        if q.is_empty() {
                            String::new()
                        } else {
                            let hits = find_hits.get();
                            if hits.is_empty() {
                                "0 / 0".into()
                            } else {
                                let idx = (ctrl.find_active_idx.get() % hits.len()) + 1;
                                format!("{idx} / {}", hits.len())
                            }
                        }
                    }}
                </span>
                <button
                    class="br-tool-btn"
                    title="Previous match"
                    on:click=move |_| {
                        let len = find_hits.get_untracked().len();
                        if len > 0 {
                            let cur = ctrl.find_active_idx.get_untracked();
                            jump_to_match((cur + len - 1) % len);
                        }
                    }
                >"↑"</button>
                <button
                    class="br-tool-btn"
                    title="Next match"
                    on:click=move |_| {
                        let len = find_hits.get_untracked().len();
                        if len > 0 {
                            let cur = ctrl.find_active_idx.get_untracked();
                            jump_to_match((cur + 1) % len);
                        }
                    }
                >"↓"</button>
            </div>

            <span class="br-tool-sep"></span>

            <div class="typo-find-group">
                <input
                    class="typo-find-input typo-local-input"
                    placeholder="Replace with..."
                    prop:value=move || ctrl.replace_query.get()
                    on:input=move |ev| ctrl.replace_query.set(event_target_value(&ev))
                    on:keydown=move |ev: web_sys::KeyboardEvent| {
                        if ev.key() == "Escape" {
                            ctrl.find_open.set(false);
                        }
                    }
                />
                <button
                    class="typo-subtle-btn"
                    disabled=move || find_hits.with(|h| h.is_empty())
                    on:click=do_replace_one
                >"Replace"</button>
                <button
                    class="typo-subtle-btn"
                    disabled=move || find_hits.with(|h| h.is_empty())
                    on:click=do_replace_all
                >"Replace all"</button>
            </div>

            <button
                class="br-tool-btn"
                style="margin-left:auto;"
                title="Close (Esc)"
                on:click=move |_| ctrl.find_open.set(false)
            >"×"</button>
        </div>
    }
    .into_any()
}

/// Collapsible Document Outline Sidebar (starts collapsed).
#[component]
pub fn TypoOutlineSidebar(
    ctrl: TypoController,
    headings_toc: Memo<Vec<(String, u8, String)>>,
    stats: Memo<DocStats>,
) -> AnyView {
    view! {
        <aside class="typo-outline">
            <div class="typo-panel-header">
                <span class="typo-panel-title">"Outline"</span>
                <button
                    class="br-tool-btn"
                    title="Close outline"
                    on:click=move |_| ctrl.outline_open.set(false)
                >"×"</button>
            </div>
            <div class="typo-outline-list">
                {move || {
                    let items = headings_toc.get();
                    if items.is_empty() {
                        view! {
                            <div class="typo-panel-empty">
                                "Headings you add to the document appear here."
                            </div>
                        }.into_any()
                    } else {
                        let active_blk = ctrl.focused_block_id.get();
                        items.into_iter().map(|(bid, lvl, text)| {
                            let is_active = active_blk.as_deref() == Some(bid.as_str());
                            let cls = format!(
                                "typo-toc-item lvl-{lvl}{}",
                                if is_active { " active" } else { "" }
                            );
                            let bid_click = bid.clone();
                            let title_attr = text.clone();
                            view! {
                                <button
                                    class=cls
                                    title=title_attr
                                    on:click=move |_| {
                                        scroll_to_element(&format!("typo-row-{bid_click}"));
                                        ctrl.focus_block(&bid_click, true);
                                    }
                                >
                                    {text}
                                </button>
                            }
                        }).collect_view().into_any()
                    }
                }}
            </div>

            <Show when=move || stats.with(|s| s.checklist_total > 0)>
                <div class="typo-outline-foot">
                    <div class="typo-progress-head">
                        <span>"Tasks"</span>
                        <span>{move || stats.with(|s| format!("{}/{}", s.checklist_done, s.checklist_total))}</span>
                    </div>
                    <div class="typo-progress-track">
                        <div
                            class="typo-progress-fill"
                            style=move || {
                                stats.with(|s| {
                                    let pct = if s.checklist_total == 0 {
                                        0
                                    } else {
                                        (s.checklist_done * 100) / s.checklist_total
                                    };
                                    format!("width:{pct}%;")
                                })
                            }
                        />
                    </div>
                </div>
            </Show>
        </aside>
    }
    .into_any()
}

/// Collapsible Margin Comments Drawer (starts collapsed).
#[component]
pub fn TypoCommentsDrawer(ctrl: TypoController) -> AnyView {
    let comment_filter = RwSignal::new(CommentFilter::Open);
    let comment_draft = RwSignal::new(String::new());

    let post_comment = move || {
        let body = comment_draft.get_untracked().trim().to_string();
        if body.is_empty() {
            return;
        }
        let author = ctrl.ctx.settings.with_untracked(|s| {
            let trimmed = s.user_name.trim();
            if trimmed.is_empty() || trimmed == "Alex Mercer" {
                "You".to_string()
            } else {
                trimmed.to_string()
            }
        });
        let target_block = ctrl
            .focused_block_id
            .get_untracked()
            .or_else(|| ctrl.doc.with_untracked(|d| d.blocks.first().map(|b| b.id.clone())))
            .unwrap_or_else(|| "doc".into());

        ctrl.mutate_discrete_keep_dom(|d| {
            d.comments.insert(
                0,
                DocComment {
                    id: new_id("cmt"),
                    block_id: target_block,
                    author,
                    body,
                    created_at: now_iso(),
                    resolved: false,
                },
            );
        });
        comment_draft.set(String::new());
    };

    view! {
        <aside class="typo-comments">
            <div class="typo-panel-header">
                <span class="typo-panel-title">"Comments"</span>
                <div style="display:flex;align-items:center;gap:4px;">
                    <div class="br-segmented">
                        {[(CommentFilter::Open, "Open"), (CommentFilter::Resolved, "Done"), (CommentFilter::All, "All")]
                            .into_iter()
                            .map(|(f, label)| {
                                view! {
                                    <button
                                        class=move || if comment_filter.get() == f { "br-segmented-btn active" } else { "br-segmented-btn" }
                                        style="height:22px;padding:0 7px;font-size:11px;"
                                        on:click=move |_| comment_filter.set(f)
                                    >{label}</button>
                                }
                            })
                            .collect_view()}
                    </div>
                    <button
                        class="br-tool-btn"
                        title="Close comments"
                        on:click=move |_| ctrl.comments_open.set(false)
                    >"×"</button>
                </div>
            </div>

            <div class="typo-comments-composer">
                <div class="typo-comment-context">
                    {move || {
                        let target = ctrl.focused_block_id.get();
                        let snippet = target.as_deref().and_then(|tid| {
                            ctrl.doc.with(|d| {
                                d.blocks.iter().find(|b| b.id == tid).map(|b| {
                                    let t = block_clean_plain_text(b);
                                    let short: String = t.chars().take(30).collect();
                                    if short.trim().is_empty() {
                                        block_kind_label(b.kind).to_string()
                                    } else {
                                        short
                                    }
                                })
                            })
                        });
                        match snippet {
                            Some(s) => format!("On: \"{s}\""),
                            None => "Document comment".into(),
                        }
                    }}
                </div>
                <textarea
                    class="typo-comment-input typo-local-input"
                    rows="3"
                    placeholder="Add a comment..."
                    prop:value=move || comment_draft.get()
                    on:input=move |ev| comment_draft.set(event_target_value(&ev))
                    on:keydown=move |ev: web_sys::KeyboardEvent| {
                        if (ev.meta_key() || ev.ctrl_key()) && ev.key() == "Enter" {
                            ev.prevent_default();
                            post_comment();
                        }
                    }
                />
                <button
                    class="typo-pop-primary"
                    style="align-self:flex-end;"
                    on:click=move |_| post_comment()
                >"Comment"</button>
            </div>

            <div class="typo-comments-list">
                {move || {
                    let filter = comment_filter.get();
                    let comments: Vec<DocComment> = ctrl.doc.with(|d| {
                        d.comments
                            .iter()
                            .filter(|c| match filter {
                                CommentFilter::Open => !c.resolved,
                                CommentFilter::Resolved => c.resolved,
                                CommentFilter::All => true,
                            })
                            .cloned()
                            .collect()
                    });
                    if comments.is_empty() {
                        view! {
                            <div class="typo-panel-empty">"No comments yet."</div>
                        }.into_any()
                    } else {
                        comments.into_iter().map(|cmt| {
                            let cid_toggle = cmt.id.clone();
                            let cid_del = cmt.id.clone();
                            let bid_jump = cmt.block_id.clone();
                            let resolved = cmt.resolved;
                            let preview = ctrl.doc.with(|d| {
                                d.blocks.iter().find(|b| b.id == cmt.block_id).map(|b| {
                                    let txt = block_clean_plain_text(b);
                                    let s: String = txt.chars().take(36).collect();
                                    if s.trim().is_empty() {
                                        block_kind_label(b.kind).to_string()
                                    } else {
                                        s
                                    }
                                })
                            }).unwrap_or_else(|| "Document".into());

                            view! {
                                <div class=if resolved { "typo-comment-card resolved" } else { "typo-comment-card" }>
                                    <div class="typo-comment-head">
                                        <strong>{cmt.author}</strong>
                                        <span>{cmt.created_at.chars().take(10).collect::<String>()}</span>
                                    </div>
                                    <button
                                        class="typo-comment-target"
                                        on:click=move |_| {
                                            scroll_to_element(&format!("typo-row-{bid_jump}"));
                                            ctrl.focus_block(&bid_jump, true);
                                        }
                                    >{format!("↳ {preview}")}</button>
                                    <div class="typo-comment-body">{cmt.body}</div>
                                    <div class="typo-comment-actions">
                                        <button
                                            class="typo-subtle-btn"
                                            on:click=move |_| {
                                                ctrl.mutate_discrete_keep_dom(|d| {
                                                    if let Some(c) = d.comments.iter_mut().find(|x| x.id == cid_toggle) {
                                                        c.resolved = !c.resolved;
                                                    }
                                                });
                                            }
                                        >{if resolved { "Reopen" } else { "Resolve" }}</button>
                                        <button
                                            class="typo-subtle-btn danger"
                                            on:click=move |_| {
                                                ctrl.mutate_discrete_keep_dom(|d| {
                                                    d.comments.retain(|x| x.id != cid_del);
                                                });
                                            }
                                        >"Delete"</button>
                                    </div>
                                </div>
                            }
                        }).collect_view().into_any()
                    }
                }}
            </div>
        </aside>
    }
    .into_any()
}

/// Optional subtle subtitle shown ONLY when a document already has a non-empty subtitle.
#[component]
pub fn TypoSubtitleRow(ctrl: TypoController) -> AnyView {
    let has_subtitle = Memo::new(move |_| ctrl.doc.with(|d| !d.subtitle.trim().is_empty()));
    view! {
        <Show when=move || has_subtitle.get()>
            <input
                class="typo-doc-subtitle"
                type="text"
                aria-label="Document subtitle"
                prop:value=move || ctrl.doc.with(|d| d.subtitle.clone())
                on:input=move |ev| {
                    let v = event_target_value(&ev);
                    ctrl.mutate_typing("doc:subtitle", |d| d.subtitle = v);
                }
            />
        </Show>
    }
    .into_any()
}

/// Whisper-quiet single-line template hint rendered ONLY when the page is 100% blank.
/// Vanishes the instant the user types a single character.
#[component]
pub fn TypoBlankTemplateHint(ctrl: TypoController) -> AnyView {
    let is_blank = Memo::new(move |_| ctrl.doc.with(is_doc_completely_blank));
    view! {
        <Show when=move || is_blank.get()>
            <div class="typo-blank-hint" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                <span>"Or start from a template:"</span>
                {DocTemplateKind::ALL.into_iter().map(|kind| {
                    view! {
                        <button
                            class="typo-blank-hint-link"
                            on:click=move |_| ctrl.apply_template(kind, false)
                        >{kind.name()}</button>
                    }
                }).collect_view()}
            </div>
        </Show>
    }
    .into_any()
}

/// Whisper-quiet bottom status strip (Word / Char / Page / Reading Time).
#[component]
pub fn TypoFooter(ctrl: TypoController, stats: Memo<DocStats>) -> AnyView {
    view! {
        <footer class="typo-footer">
            <div class="typo-footer-left">
                <span>{move || stats.with(|s| format!("{} words", s.words))}</span>
                <span class="typo-dot">"·"</span>
                <span>{move || stats.with(|s| format!("{} characters", s.chars))}</span>
                <span class="typo-dot">"·"</span>
                <span>{move || stats.with(|s| if s.pages == 1 { "1 page".into() } else { format!("{} pages", s.pages) })}</span>
                <span class="typo-dot">"·"</span>
                <span>
                    {move || stats.with(|s| {
                        if s.words == 0 {
                            "< 1 min read".into()
                        } else {
                            format!("{} min read", s.reading_mins)
                        }
                    })}
                </span>
                <Show when=move || stats.with(|s| s.checklist_total > 0)>
                    <span class="typo-dot">"·"</span>
                    <span class="typo-footer-tasks">
                        {svg_check_square(11)}
                        <span>{move || stats.with(|s| format!("{}/{}", s.checklist_done, s.checklist_total))}</span>
                    </span>
                </Show>
            </div>
            <div class="typo-footer-right">
                <span>{move || ctrl.doc.with(|d| if d.page_mode { "Page view" } else { "Pageless" })}</span>
            </div>
        </footer>
    }
    .into_any()
}
