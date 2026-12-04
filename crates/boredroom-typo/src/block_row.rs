use boredroom_core::{new_id, BlockKind, DocBlock};
use boredroom_storage::copy_text_to_clipboard;
use leptos::ev;
use leptos::prelude::*;
use wasm_bindgen::JsCast;

use crate::controller::{
    default_table_rows, focus_element_by_id, trigger_image_file_input, SlashState, TypoController,
    CALLOUT_ICON_CYCLE,
};
use crate::icons::{
    render_callout_icon, render_slash_badge, svg_comment, svg_copy, svg_trash, svg_upload,
};
use crate::markdown::{
    format_numbered_marker, indent_level, is_safe_url, numbered_list_index, parse_image_block,
    set_indent, strip_indent, MatchTarget, MAX_LIST_INDENT,
};
use crate::rich_dom::{
    block_rich_html, exec_doc_command, focus_editable_block_at_offset,
    has_non_collapsed_selection_in_editor, html_to_plain_text, image_width_percent,
    is_caret_at_end, is_caret_at_start, is_doc_completely_blank, sanitize_rich_html,
    split_editable_at_caret,
};
use crate::slash::filter_slash_commands;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BlockRenderMode {
    Text,
    Table,
    Divider,
    Image,
}

#[component]
pub fn TypoBlockRow(
    block_id: String,
    ctrl: TypoController,
    find_hits: Memo<Vec<MatchTarget>>,
) -> AnyView {
    let bid = StoredValue::new(block_id.clone());

    let mode_memo = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            let Some(b) = d.blocks.iter().find(|x| x.id == id) else {
                return BlockRenderMode::Text;
            };
            match b.kind {
                BlockKind::Divider => BlockRenderMode::Divider,
                BlockKind::Table => BlockRenderMode::Table,
                BlockKind::Paragraph if parse_image_block(&b.text).is_some() => {
                    BlockRenderMode::Image
                }
                _ => BlockRenderMode::Text,
            }
        })
    });

    let is_focused = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.focused_block_id
            .with(|f| f.as_deref() == Some(id.as_str()))
    });

    let slash_for_me = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.slash_state
            .with(|st| st.as_ref().filter(|s| s.block_id == id).cloned())
    });

    let has_find_hit = Memo::new(move |_| {
        let id = bid.get_value();
        find_hits.with(|hits| hits.iter().any(|h| h.block_id() == id))
    });

    let open_comments = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            d.comments
                .iter()
                .filter(|c| !c.resolved && c.block_id == id)
                .count()
        })
    });

    let row_dom_id = format!("typo-row-{block_id}");

    view! {
        <div
            id=row_dom_id
            class=move || {
                let mut cls = String::from("typo-block-row");
                if is_focused.get() {
                    cls.push_str(" is-focused");
                }
                if has_find_hit.get() {
                    cls.push_str(" has-find-hit");
                }
                cls
            }
        >
            <div class="typo-gutter" aria-hidden="true">
                <button
                    class="typo-gutter-btn"
                    title="Insert block below (/)"
                    tabindex="-1"
                    on:mousedown=move |ev: ev::MouseEvent| ev.prevent_default()
                    on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        let id = bid.get_value();
                        ctrl.focused_block_id.set(Some(id.clone()));
                        ctrl.slash_state.update(|st| {
                            if st.as_ref().is_some_and(|s| s.block_id == id && s.insert_below) {
                                *st = None;
                            } else {
                                *st = Some(SlashState {
                                    block_id: id,
                                    query: String::new(),
                                    selected_idx: 0,
                                    insert_below: true,
                                });
                            }
                        });
                    }
                >"+"</button>
                <button
                    class="typo-gutter-btn"
                    title="Delete block"
                    tabindex="-1"
                    on:mousedown=move |ev: ev::MouseEvent| ev.prevent_default()
                    on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        delete_block_by_id(&bid.get_value(), ctrl);
                    }
                >"×"</button>
            </div>

            <div class="typo-block-main">
                {move || match mode_memo.get() {
                    BlockRenderMode::Divider => view! {
                        <div
                            class="typo-kind-divider"
                            on:click=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                ctrl.focused_block_id.set(Some(bid.get_value()));
                            }
                        >
                            <div class="typo-divider-line"></div>
                        </div>
                    }.into_any(),
                    BlockRenderMode::Table => view! {
                        <TypoTableBlock block_id=bid.get_value() ctrl=ctrl />
                    }.into_any(),
                    BlockRenderMode::Image => view! {
                        <TypoImageBlock block_id=bid.get_value() ctrl=ctrl />
                    }.into_any(),
                    BlockRenderMode::Text => view! {
                        <TypoRichTextBlock block_id=bid.get_value() ctrl=ctrl />
                    }.into_any(),
                }}

                <Show when=move || slash_for_me.with(|s| s.is_some())>
                    <TypoSlashMenu bid=bid slash_for_me=slash_for_me ctrl=ctrl />
                </Show>
            </div>

            <Show when=move || open_comments.with(|n| *n > 0)>
                <button
                    class="typo-block-comment-pill"
                    title="View comments"
                    on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        ctrl.focused_block_id.set(Some(bid.get_value()));
                        ctrl.comments_open.set(true);
                    }
                >
                    {svg_comment(11)}
                    <span>{move || open_comments.get()}</span>
                </button>
            </Show>
        </div>
    }
    .into_any()
}

fn delete_block_by_id(id: &str, ctrl: TypoController) {
    let mut prev_focus = None;
    let id_owned = id.to_string();
    ctrl.mutate_discrete(|d| {
        if let Some(pos) = d.blocks.iter().position(|b| b.id == id_owned) {
            if d.blocks.len() == 1 {
                d.blocks[0] = DocBlock {
                    id: d.blocks[0].id.clone(),
                    kind: BlockKind::Paragraph,
                    ..Default::default()
                };
                prev_focus = Some(d.blocks[0].id.clone());
            } else {
                d.blocks.remove(pos);
                let target_idx = pos.saturating_sub(1);
                prev_focus = d.blocks.get(target_idx).map(|b| b.id.clone());
            }
        }
    });
    if let Some(pf) = prev_focus {
        ctrl.focus_block(&pf, true);
    }
}

/// Persistent `contenteditable="true"` WYSIWYG block component.
/// Never overwrites `innerHTML` on user keystrokes — only hydrates on mount or when `dom_sync_rev` increments.
#[component]
fn TypoRichTextBlock(block_id: String, ctrl: TypoController) -> AnyView {
    let bid = StoredValue::new(block_id.clone());
    let editor_ref = NodeRef::<leptos::html::Div>::new();

    let kind_memo = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc
            .with(|d| d.blocks.iter().find(|b| b.id == id).map(|b| b.kind))
            .unwrap_or(BlockKind::Paragraph)
    });

    let align_memo = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            d.blocks
                .iter()
                .find(|b| b.id == id)
                .and_then(|b| b.align.clone())
                .unwrap_or_else(|| "left".into())
        })
    });

    let indent_memo = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            d.blocks
                .iter()
                .find(|b| b.id == id)
                .map(|b| {
                    if matches!(
                        b.kind,
                        BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
                    ) {
                        indent_level(&b.text)
                    } else {
                        0
                    }
                })
                .unwrap_or(0)
        })
    });

    let checked_memo = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc
            .with(|d| d.blocks.iter().find(|b| b.id == id).is_some_and(|b| b.checked))
    });

    let callout_icon_memo = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            d.blocks
                .iter()
                .find(|b| b.id == id)
                .and_then(|b| b.callout_icon.clone())
                .unwrap_or_else(|| "💡".into())
        })
    });

    let is_empty_memo = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            d.blocks.iter().find(|b| b.id == id).is_none_or(|b| {
                let txt = if matches!(
                    b.kind,
                    BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
                ) {
                    strip_indent(&b.text)
                } else {
                    b.text.as_str()
                };
                txt.is_empty() && b.html.as_deref().unwrap_or("").is_empty()
            })
        })
    });

    let is_first_blank_block = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            d.blocks.first().is_some_and(|b| b.id == id) && is_doc_completely_blank(d)
        })
    });

    let is_focused = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.focused_block_id
            .with(|f| f.as_deref() == Some(id.as_str()))
    });

    let numbered_label = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            let Some(pos) = d.blocks.iter().position(|b| b.id == id) else {
                return "1.".into();
            };
            let lvl = indent_level(&d.blocks[pos].text);
            let num = numbered_list_index(&d.blocks, pos);
            format_numbered_marker(num, lvl)
        })
    });

    // Sync DOM content ONLY on initial mount or explicit `dom_sync_rev` bumps (never during typing!).
    Effect::new(move |_| {
        let _rev = ctrl.dom_sync_rev.get();
        let Some(div) = editor_ref.get() else {
            return;
        };
        let id = bid.get_value();
        let blk_opt = ctrl
            .doc
            .with_untracked(|d| d.blocks.iter().find(|b| b.id == id).cloned());
        let Some(blk) = blk_opt else {
            return;
        };
        let el: &web_sys::Element = div.as_ref();
        if blk.kind == BlockKind::Code {
            if el.text_content().unwrap_or_default() != blk.text {
                el.set_text_content(Some(&blk.text));
            }
        } else {
            let target_html = block_rich_html(&blk);
            if el.inner_html() != target_html {
                el.set_inner_html(&target_html);
            }
        }
    });

    let dom_id = format!("typo-blk-{block_id}");
    let data_bid = block_id.clone();

    let wrapper_class = move || {
        let kind = kind_memo.get();
        let mut cls = match kind {
            BlockKind::Heading1 => "typo-kind-h1",
            BlockKind::Heading2 => "typo-kind-h2",
            BlockKind::Heading3 => "typo-kind-h3",
            BlockKind::Paragraph => "typo-kind-p",
            BlockKind::BulletList => "typo-kind-list typo-list-bullet",
            BlockKind::NumberedList => "typo-kind-list typo-list-numbered",
            BlockKind::Checklist => "typo-kind-list typo-list-check",
            BlockKind::Quote => "typo-kind-quote",
            BlockKind::Callout => "typo-kind-callout",
            BlockKind::Code => "typo-kind-code",
            BlockKind::Divider | BlockKind::Table => "typo-kind-p",
        }
        .to_string();
        if kind == BlockKind::Checklist && checked_memo.get() {
            cls.push_str(" is-checked");
        }
        cls
    };

    let wrapper_style = move || {
        let lvl = indent_memo.get();
        if lvl > 0 {
            format!("padding-left:{}px;", lvl * 24)
        } else {
            String::new()
        }
    };

    let ce_style = move || {
        let a = align_memo.get();
        if a == "left" || a.is_empty() {
            String::new()
        } else {
            format!("text-align:{a};")
        }
    };

    let placeholder_text = move || {
        let kind = kind_memo.get();
        if is_first_blank_block.get() {
            return "Start writing, or press / for commands...";
        }
        match kind {
            BlockKind::Heading1 => "Heading 1",
            BlockKind::Heading2 => "Heading 2",
            BlockKind::Heading3 => "Heading 3",
            BlockKind::Paragraph => {
                if is_focused.get() {
                    "Type / for commands..."
                } else {
                    ""
                }
            }
            BlockKind::BulletList => "List item",
            BlockKind::NumberedList => "List item",
            BlockKind::Checklist => "To-do",
            BlockKind::Quote => "Quote",
            BlockKind::Callout => "Note...",
            BlockKind::Code => "Code...",
            BlockKind::Divider | BlockKind::Table => "",
        }
    };

    let on_input = move |ev: ev::Event| {
        let Some(target) = ev.target() else { return };
        let Ok(el) = target.dyn_into::<web_sys::Element>() else {
            return;
        };
        let cur_bid = bid.get_value();
        let kind = kind_memo.get_untracked();

        if kind == BlockKind::Code {
            let plain = el
                .clone()
                .dyn_into::<web_sys::HtmlElement>()
                .map(|he| he.inner_text())
                .unwrap_or_else(|_| el.text_content().unwrap_or_default())
                .replace('\u{00a0}', " ");
            let trimmed = plain.trim_end_matches('\n').to_string();
            ctrl.mutate_typing(&format!("blk:{cur_bid}"), |d| {
                if let Some(b) = d.blocks.iter_mut().find(|x| x.id == cur_bid) {
                    b.text = trimmed;
                    b.html = None;
                }
            });
            return;
        }

        let raw_html = el.inner_html();
        let clean_html = sanitize_rich_html(&raw_html);
        let plain = html_to_plain_text(&clean_html);

        // Quick Markdown prefix auto-conversion on plain paragraphs (`# `, `## `, `### `, `- `, `1. `, `[] `, `> `)
        if kind == BlockKind::Paragraph {
            let shortcut_kind = match plain.as_str() {
                "# " => Some(BlockKind::Heading1),
                "## " => Some(BlockKind::Heading2),
                "### " => Some(BlockKind::Heading3),
                "- " | "* " => Some(BlockKind::BulletList),
                "1. " => Some(BlockKind::NumberedList),
                "[] " | "[ ] " => Some(BlockKind::Checklist),
                "> " => Some(BlockKind::Quote),
                _ => None,
            };
            if let Some(new_kind) = shortcut_kind {
                el.set_inner_html("");
                let id_for_mut = cur_bid.clone();
                ctrl.mutate_discrete_keep_dom(|d| {
                    if let Some(b) = d.blocks.iter_mut().find(|x| x.id == id_for_mut) {
                        b.kind = new_kind;
                        b.text.clear();
                        b.html = None;
                    }
                });
                ctrl.slash_state.set(None);
                ctrl.refresh_active_formats_for(Some(&cur_bid));
                return;
            }
        }

        // Notion-style `/` slash command menu at start of an empty/single-line block
        if plain.starts_with('/') && !plain.contains('\n') && plain.len() <= 24 {
            ctrl.slash_state.set(Some(SlashState {
                block_id: cur_bid.clone(),
                query: plain[1..].to_string(),
                selected_idx: 0,
                insert_below: false,
            }));
        } else if ctrl.slash_state.with_untracked(|s| {
            s.as_ref()
                .is_some_and(|x| x.block_id == cur_bid && !x.insert_below)
        }) {
            ctrl.slash_state.set(None);
        }

        ctrl.mutate_typing(&format!("blk:{cur_bid}"), |d| {
            if let Some(b) = d.blocks.iter_mut().find(|x| x.id == cur_bid) {
                let is_list = matches!(
                    b.kind,
                    BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
                );
                b.text = if is_list {
                    let cur_lvl = indent_level(&b.text);
                    set_indent(&plain, cur_lvl)
                } else {
                    plain
                };
                b.html = if clean_html.is_empty() {
                    None
                } else {
                    Some(clean_html)
                };
            }
        });
    };

    let on_paste = move |ev: ev::ClipboardEvent| {
        let cur_bid = bid.get_value();
        let kind = kind_memo.get_untracked();
        // Extract clipboardData safely via js_sys::Reflect
        if let Ok(cd) = js_sys::Reflect::get(&ev, &"clipboardData".into()) {
            if let Ok(get_data_val) = js_sys::Reflect::get(&cd, &"getData".into()) {
                if let Ok(get_data) = get_data_val.dyn_into::<js_sys::Function>() {
                    ev.prevent_default();
                    let plain = get_data
                        .call1(&cd, &"text/plain".into())
                        .ok()
                        .and_then(|v| v.as_string())
                        .unwrap_or_default();
                    if kind == BlockKind::Code {
                        let _ = exec_doc_command("insertText", Some(&plain));
                    } else {
                        let html = get_data
                            .call1(&cd, &"text/html".into())
                            .ok()
                            .and_then(|v| v.as_string())
                            .unwrap_or_default();
                        let clean_html = sanitize_rich_html(&html);
                        if !clean_html.is_empty() {
                            let _ = exec_doc_command("insertHTML", Some(&clean_html));
                        } else {
                            let _ = exec_doc_command("insertText", Some(&plain));
                        }
                    }
                    ctrl.commit_block_dom_change(&cur_bid, true);
                    ctrl.refresh_active_formats_for(Some(&cur_bid));
                }
            }
        }
    };

    view! {
        <div class=wrapper_class style=wrapper_style>
            // Code block header bar (only when Code)
            <Show when=move || kind_memo.get() == BlockKind::Code>
                <div class="typo-code-head">
                    <span>"Code"</span>
                    <button
                        class="typo-subtle-btn"
                        on:mousedown=move |ev: ev::MouseEvent| ev.prevent_default()
                        on:click=move |ev: ev::MouseEvent| {
                            ev.stop_propagation();
                            let id = bid.get_value();
                            let text = ctrl.doc.with_untracked(|d| {
                                d.blocks
                                    .iter()
                                    .find(|b| b.id == id)
                                    .map(|b| b.text.clone())
                                    .unwrap_or_default()
                            });
                            copy_text_to_clipboard(&text);
                            ctrl.ctx.toast_info("Code copied", "");
                        }
                    >{svg_copy(12)}<span>"Copy"</span></button>
                </div>
            </Show>

            <div class="typo-ce-row">
                // Reactive block prefix markers (Bullet, Number, Checklist checkbox, Callout icon)
                {move || match kind_memo.get() {
                    BlockKind::BulletList => {
                        let bullet = match indent_memo.get() {
                            0 => "•",
                            1 => "◦",
                            _ => "▪",
                        };
                        view! { <span class="typo-list-marker typo-bullet-marker">{bullet}</span> }.into_any()
                    }
                    BlockKind::NumberedList => {
                        view! { <span class="typo-list-marker">{move || numbered_label.get()}</span> }.into_any()
                    }
                    BlockKind::Checklist => {
                        let checked = checked_memo.get();
                        view! {
                            <button
                                class=if checked { "typo-check-box checked" } else { "typo-check-box" }
                                title="Toggle task"
                                on:mousedown=move |ev: ev::MouseEvent| ev.prevent_default()
                                on:click=move |ev: ev::MouseEvent| {
                                    ev.stop_propagation();
                                    let id = bid.get_value();
                                    ctrl.mutate_discrete_keep_dom(|d| {
                                        if let Some(b) = d.blocks.iter_mut().find(|x| x.id == id) {
                                            b.checked = !b.checked;
                                        }
                                    });
                                }
                            >{if checked { "✓" } else { "" }}</button>
                        }.into_any()
                    }
                    BlockKind::Callout => {
                        let icon = callout_icon_memo.get();
                        view! {
                            <button
                                class="typo-callout-icon-btn"
                                title="Change callout icon"
                                on:mousedown=move |ev: ev::MouseEvent| ev.prevent_default()
                                on:click=move |ev: ev::MouseEvent| {
                                    ev.stop_propagation();
                                    let id = bid.get_value();
                                    ctrl.mutate_discrete_keep_dom(|d| {
                                        if let Some(b) = d.blocks.iter_mut().find(|x| x.id == id) {
                                            let cur = b.callout_icon.as_deref().unwrap_or("💡");
                                            let idx = CALLOUT_ICON_CYCLE.iter().position(|&x| x == cur).unwrap_or(0);
                                            b.callout_icon = Some(CALLOUT_ICON_CYCLE[(idx + 1) % CALLOUT_ICON_CYCLE.len()].into());
                                        }
                                    });
                                }
                            >{render_callout_icon(&icon, 16)}</button>
                        }.into_any()
                    }
                    _ => view! { <span style="display:none;"/> }.into_any(),
                }}

                // Persistent WYSIWYG contenteditable div
                <div
                    id=dom_id
                    node_ref=editor_ref
                    class="typo-ce"
                    data-block-id=data_bid
                    data-empty=move || if is_empty_memo.get() { "true" } else { "false" }
                    data-placeholder=placeholder_text
                    style=ce_style
                    contenteditable="true"
                    spellcheck=move || if kind_memo.get() == BlockKind::Code { "false" } else { "true" }
                    on:focus=move |_| {
                        let id = bid.get_value();
                        ctrl.focused_block_id.set(Some(id.clone()));
                        ctrl.refresh_active_formats_for(Some(&id));
                    }
                    on:keyup=move |_| {
                        ctrl.refresh_active_formats_for(Some(&bid.get_value()));
                    }
                    on:mouseup=move |ev: ev::MouseEvent| {
                        ctrl.refresh_active_formats_for(Some(&bid.get_value()));
                        if ev.meta_key() || ev.ctrl_key() {
                            if let Some(target) = ev.target() {
                                if let Ok(el) = target.dyn_into::<web_sys::Element>() {
                                    if let Ok(Some(anchor)) = el.closest("a.typo-inline-link") {
                                        if let Some(href) = anchor.get_attribute("href") {
                                            if is_safe_url(&href) {
                                                if let Some(win) = web_sys::window() {
                                                    let _ = win.open_with_url_and_target(&href, "_blank");
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    on:input=on_input
                    on:paste=on_paste
                    on:keydown=move |ev: web_sys::KeyboardEvent| {
                        handle_rich_keydown(ev, &bid.get_value(), ctrl);
                    }
                />
            </div>
        </div>
    }
    .into_any()
}

fn handle_rich_keydown(ev: web_sys::KeyboardEvent, block_id: &str, ctrl: TypoController) {
    let key = ev.key();
    let meta = ev.meta_key() || ev.ctrl_key();
    let shift = ev.shift_key();
    let alt = ev.alt_key();

    // 1. Slash command keyboard navigation
    if let Some(st) = ctrl.slash_state.get_untracked() {
        if st.block_id == block_id && !st.insert_below {
            let commands = filter_slash_commands(&st.query);
            if key == "ArrowDown" && !commands.is_empty() {
                ev.prevent_default();
                ctrl.slash_state.update(|s| {
                    if let Some(x) = s {
                        x.selected_idx = (x.selected_idx + 1) % commands.len();
                    }
                });
                return;
            }
            if key == "ArrowUp" && !commands.is_empty() {
                ev.prevent_default();
                ctrl.slash_state.update(|s| {
                    if let Some(x) = s {
                        x.selected_idx = (x.selected_idx + commands.len() - 1) % commands.len();
                    }
                });
                return;
            }
            if key == "Enter" && !commands.is_empty() {
                ev.prevent_default();
                let chosen = commands[st.selected_idx % commands.len()];
                ctrl.apply_slash_action(block_id, chosen.action, false);
                return;
            }
            if key == "Escape" {
                ev.prevent_default();
                ctrl.slash_state.set(None);
                return;
            }
        }
    }

    let Some(blk) = ctrl
        .doc
        .with_untracked(|d| d.blocks.iter().find(|b| b.id == block_id).cloned())
    else {
        return;
    };

    // 2. WYSIWYG inline formatting shortcuts
    if meta && !alt && blk.kind != BlockKind::Code {
        if !shift && key.eq_ignore_ascii_case("b") {
            ev.prevent_default();
            ctrl.exec_inline_command("bold");
            return;
        }
        if !shift && key.eq_ignore_ascii_case("i") {
            ev.prevent_default();
            ctrl.exec_inline_command("italic");
            return;
        }
        if !shift && key.eq_ignore_ascii_case("u") {
            ev.prevent_default();
            ctrl.exec_inline_command("underline");
            return;
        }
        if shift && key.eq_ignore_ascii_case("x") {
            ev.prevent_default();
            ctrl.exec_inline_command("strikeThrough");
            return;
        }
        if !shift && key.eq_ignore_ascii_case("e") {
            ev.prevent_default();
            ctrl.toggle_code_format();
            return;
        }
        if !shift && key.eq_ignore_ascii_case("k") && has_non_collapsed_selection_in_editor() {
            ev.prevent_default();
            ev.stop_propagation();
            ctrl.open_link_popover();
            return;
        }
    }

    let target_el = ev
        .target()
        .and_then(|t| t.dyn_into::<web_sys::Element>().ok());

    // 3. Tab / Shift+Tab for lists & code blocks
    if key == "Tab" {
        if matches!(
            blk.kind,
            BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
        ) {
            ev.prevent_default();
            let cur_lvl = indent_level(&blk.text);
            let next_lvl = if shift {
                cur_lvl.saturating_sub(1)
            } else {
                (cur_lvl + 1).min(MAX_LIST_INDENT)
            };
            if next_lvl != cur_lvl {
                let bid = block_id.to_string();
                ctrl.mutate_discrete_keep_dom(|d| {
                    if let Some(b) = d.blocks.iter_mut().find(|x| x.id == bid) {
                        b.text = set_indent(&b.text, next_lvl);
                    }
                });
            }
            return;
        } else if blk.kind == BlockKind::Code && !shift {
            ev.prevent_default();
            let _ = exec_doc_command("insertText", Some("  "));
            ctrl.commit_block_dom_change(block_id, false);
            return;
        }
    }

    // 4. Enter: split block preserving rich HTML, or exit empty list item
    if key == "Enter" {
        if blk.kind == BlockKind::Code {
            if meta {
                ev.prevent_default();
                let mut new_id_str = String::new();
                let bid = block_id.to_string();
                ctrl.mutate_discrete(|d| {
                    if let Some(pos) = d.blocks.iter().position(|x| x.id == bid) {
                        let next_blk = DocBlock {
                            id: new_id("blk"),
                            kind: BlockKind::Paragraph,
                            ..Default::default()
                        };
                        new_id_str = next_blk.id.clone();
                        d.blocks.insert(pos + 1, next_blk);
                    }
                });
                if !new_id_str.is_empty() {
                    ctrl.focus_block(&new_id_str, false);
                }
            } else {
                ev.prevent_default();
                let _ = exec_doc_command("insertText", Some("\n"));
                ctrl.commit_block_dom_change(block_id, false);
            }
            return;
        }

        if shift {
            // Soft line break inside same block
            ev.prevent_default();
            let _ = exec_doc_command("insertLineBreak", None);
            ctrl.commit_block_dom_change(block_id, false);
            return;
        }

        ev.prevent_default();

        // Markdown `---` + Enter -> Divider
        if blk.kind == BlockKind::Paragraph && blk.text.trim() == "---" {
            let mut next_focus = String::new();
            let bid = block_id.to_string();
            ctrl.mutate_discrete(|d| {
                if let Some(pos) = d.blocks.iter().position(|x| x.id == bid) {
                    d.blocks[pos].kind = BlockKind::Divider;
                    d.blocks[pos].text.clear();
                    d.blocks[pos].html = None;
                    let tail = DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Paragraph,
                        ..Default::default()
                    };
                    next_focus = tail.id.clone();
                    d.blocks.insert(pos + 1, tail);
                }
            });
            if !next_focus.is_empty() {
                ctrl.focus_block(&next_focus, false);
            }
            return;
        }

        let is_list = matches!(
            blk.kind,
            BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
        );
        let lvl = if is_list { indent_level(&blk.text) } else { 0 };
        let visible_plain = if is_list {
            strip_indent(&blk.text)
        } else {
            blk.text.as_str()
        };

        if is_list && visible_plain.trim().is_empty() {
            let bid = block_id.to_string();
            ctrl.mutate_discrete_keep_dom(|d| {
                if let Some(b) = d.blocks.iter_mut().find(|x| x.id == bid) {
                    if lvl > 0 {
                        b.text = set_indent("", lvl - 1);
                    } else {
                        b.kind = BlockKind::Paragraph;
                        b.text.clear();
                        b.html = None;
                        b.checked = false;
                    }
                }
            });
            ctrl.refresh_active_formats_for(Some(block_id));
            return;
        }

        if let Some(ref el) = target_el {
            if let Some((left_html, right_html)) = split_editable_at_caret(el) {
                ctrl.split_block_with_html(block_id, left_html, right_html);
                return;
            }
        }
        ctrl.split_block_with_html(block_id, block_rich_html(&blk), String::new());
        return;
    }

    // 5. Backspace at start of block: outdent -> unwrap kind -> merge with previous block
    if key == "Backspace" {
        let at_start = target_el.as_ref().is_some_and(is_caret_at_start);
        if !at_start {
            return;
        }

        let is_list = matches!(
            blk.kind,
            BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
        );
        let lvl = if is_list { indent_level(&blk.text) } else { 0 };
        let visible_plain = if is_list {
            strip_indent(&blk.text).to_string()
        } else {
            blk.text.clone()
        };

        if is_list && lvl > 0 {
            ev.prevent_default();
            let bid = block_id.to_string();
            ctrl.mutate_discrete_keep_dom(|d| {
                if let Some(b) = d.blocks.iter_mut().find(|x| x.id == bid) {
                    b.text = set_indent(&visible_plain, lvl - 1);
                }
            });
            return;
        }

        if blk.kind != BlockKind::Paragraph {
            ev.prevent_default();
            let bid = block_id.to_string();
            ctrl.mutate_discrete_keep_dom(|d| {
                if let Some(b) = d.blocks.iter_mut().find(|x| x.id == bid) {
                    b.kind = BlockKind::Paragraph;
                    b.text = visible_plain;
                    b.checked = false;
                }
            });
            ctrl.refresh_active_formats_for(Some(block_id));
            return;
        }

        let merge_plan = ctrl.doc.with_untracked(|d| {
            let pos = d.blocks.iter().position(|b| b.id == block_id)?;
            if pos == 0 {
                return None;
            }
            let prev = &d.blocks[pos - 1];
            let prev_is_text = !matches!(prev.kind, BlockKind::Table | BlockKind::Divider)
                && parse_image_block(&prev.text).is_none();
            Some((pos, prev.id.clone(), prev_is_text))
        });

        if let Some((pos, prev_id, prev_is_text)) = merge_plan {
            if visible_plain.is_empty() && blk.html.as_deref().unwrap_or("").is_empty() {
                ev.prevent_default();
                ctrl.mutate_discrete(|d| {
                    if pos < d.blocks.len() && d.blocks.len() > 1 {
                        d.blocks.remove(pos);
                    }
                });
                ctrl.focus_block(&prev_id, true);
            } else if prev_is_text {
                ev.prevent_default();
                let mut join_offset_u16 = 0usize;
                ctrl.mutate_discrete(|d| {
                    if pos < d.blocks.len() && pos > 0 {
                        let cur_html = block_rich_html(&d.blocks[pos]);
                        let prev = &mut d.blocks[pos - 1];
                        let prev_vis_plain = if matches!(
                            prev.kind,
                            BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
                        ) {
                            strip_indent(&prev.text).to_string()
                        } else {
                            prev.text.clone()
                        };
                        join_offset_u16 = prev_vis_plain.encode_utf16().count();

                        if prev.kind == BlockKind::Code {
                            prev.text.push_str(&visible_plain);
                            prev.html = None;
                        } else {
                            let prev_html = block_rich_html(prev);
                            let combined_html = sanitize_rich_html(&format!("{prev_html}{cur_html}"));
                            let combined_plain = html_to_plain_text(&combined_html);
                            prev.text = if matches!(
                                prev.kind,
                                BlockKind::BulletList
                                    | BlockKind::NumberedList
                                    | BlockKind::Checklist
                            ) {
                                let p_lvl = indent_level(&prev.text);
                                set_indent(&combined_plain, p_lvl)
                            } else {
                                combined_plain
                            };
                            prev.html = if combined_html.is_empty() {
                                None
                            } else {
                                Some(combined_html)
                            };
                        }
                        d.blocks.remove(pos);
                    }
                });
                ctrl.focused_block_id.set(Some(prev_id.clone()));
                focus_editable_block_at_offset(prev_id, join_offset_u16);
            }
        }
        return;
    }

    // 6. ArrowUp / ArrowDown across blocks
    if key == "ArrowUp" && !shift && target_el.as_ref().is_some_and(is_caret_at_start) {
        if let Some(prev_id) = ctrl.doc.with_untracked(|d| {
            let pos = d.blocks.iter().position(|b| b.id == block_id)?;
            if pos > 0 {
                Some(d.blocks[pos - 1].id.clone())
            } else {
                None
            }
        }) {
            ev.prevent_default();
            ctrl.focus_block(&prev_id, true);
        }
        return;
    }

    if key == "ArrowDown" && !shift && target_el.as_ref().is_some_and(is_caret_at_end) {
        if let Some(next_id) = ctrl.doc.with_untracked(|d| {
            let pos = d.blocks.iter().position(|b| b.id == block_id)?;
            d.blocks.get(pos + 1).map(|b| b.id.clone())
        }) {
            ev.prevent_default();
            ctrl.focus_block(&next_id, false);
        }
    }
}

// ============================================================================
// Notion-Style Slash Command Popover
// ============================================================================

#[component]
fn TypoSlashMenu(
    bid: StoredValue<String>,
    slash_for_me: Memo<Option<SlashState>>,
    ctrl: TypoController,
) -> AnyView {
    view! {
        <div
            class="br-popover typo-slash-menu"
            on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
        >
            {move || {
                let Some(st) = slash_for_me.get() else {
                    return view! { <div/> }.into_any();
                };
                let commands = filter_slash_commands(&st.query);
                let sel = if commands.is_empty() {
                    0
                } else {
                    st.selected_idx % commands.len()
                };
                let insert_below = st.insert_below;

                view! {
                    <div>
                        <div class="br-menu-label">
                            {if insert_below { "Insert block" } else { "Blocks" }}
                        </div>
                        {insert_below.then(|| view! {
                            <div style="padding:2px 4px 6px;">
                                <input
                                    class="typo-pop-input typo-local-input"
                                    style="width:100%;"
                                    placeholder="Filter..."
                                    prop:value=st.query.clone()
                                    on:input=move |ev| {
                                        let q = event_target_value(&ev);
                                        ctrl.slash_state.update(|s| {
                                            if let Some(x) = s {
                                                x.query = q;
                                                x.selected_idx = 0;
                                            }
                                        });
                                    }
                                />
                            </div>
                        })}
                        {if commands.is_empty() {
                            view! {
                                <div class="typo-pop-empty">"No matching blocks"</div>
                            }.into_any()
                        } else {
                            commands.into_iter().enumerate().map(|(idx, cmd)| {
                                let is_sel = idx == sel;
                                view! {
                                    <button
                                        class=if is_sel { "typo-slash-item selected" } else { "typo-slash-item" }
                                        on:mousedown=move |ev: ev::MouseEvent| ev.prevent_default()
                                        on:mouseenter=move |_| {
                                            ctrl.slash_state.update(|s| {
                                                if let Some(x) = s {
                                                    x.selected_idx = idx;
                                                }
                                            });
                                        }
                                        on:click=move |_| {
                                            ctrl.apply_slash_action(&bid.get_value(), cmd.action, insert_below);
                                        }
                                    >
                                        <span class="typo-slash-badge">{render_slash_badge(cmd.id)}</span>
                                        <span class="typo-slash-text">
                                            <span class="typo-slash-title">{cmd.label}</span>
                                            <span class="typo-slash-desc">{cmd.description}</span>
                                        </span>
                                    </button>
                                }
                            }).collect_view().into_any()
                        }}
                    </div>
                }.into_any()
            }}
        </div>
    }
    .into_any()
}

// ============================================================================
// Real Inline Editable Table Block (Tab / Shift+Tab / Enter cell navigation)
// ============================================================================

#[component]
fn TypoTableBlock(block_id: String, ctrl: TypoController) -> AnyView {
    let bid = StoredValue::new(block_id);

    let dims_memo = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            let rows = d
                .blocks
                .iter()
                .find(|b| b.id == id)
                .map(|b| b.table_rows.as_slice())
                .unwrap_or(&[]);
            if rows.is_empty() {
                (3usize, 3usize)
            } else {
                (rows.len(), rows[0].len().max(1))
            }
        })
    });

    let handle_cell_keydown = move |ev: web_sys::KeyboardEvent, r_idx: usize, c_idx: usize| {
        let key = ev.key();
        let (num_rows, num_cols) = dims_memo.get_untracked();
        let id = bid.get_value();

        if key == "Tab" {
            ev.prevent_default();
            if ev.shift_key() {
                if c_idx > 0 {
                    focus_element_by_id(format!("typo-cell-{id}-{r_idx}-{}", c_idx - 1), true);
                } else if r_idx > 0 {
                    focus_element_by_id(
                        format!("typo-cell-{id}-{}-{}", r_idx - 1, num_cols.saturating_sub(1)),
                        true,
                    );
                }
            } else if c_idx + 1 < num_cols {
                focus_element_by_id(format!("typo-cell-{id}-{r_idx}-{}", c_idx + 1), true);
            } else if r_idx + 1 < num_rows {
                focus_element_by_id(format!("typo-cell-{id}-{}-0", r_idx + 1), true);
            } else {
                // Auto-append a new row on Tab in the final cell (like Google Docs & Word!)
                let next_row = num_rows;
                let id_for_mut = id.clone();
                ctrl.mutate_discrete_keep_dom(|d| {
                    if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id_for_mut) {
                        let cols = blk.table_rows.first().map(|r| r.len()).unwrap_or(3).max(1);
                        blk.table_rows.push(vec![String::new(); cols]);
                    }
                });
                focus_element_by_id(format!("typo-cell-{id}-{next_row}-0"), true);
            }
        } else if key == "Enter" {
            ev.prevent_default();
            if r_idx + 1 < num_rows {
                focus_element_by_id(format!("typo-cell-{id}-{}-{c_idx}", r_idx + 1), true);
            } else {
                let next_row = num_rows;
                let id_for_mut = id.clone();
                ctrl.mutate_discrete_keep_dom(|d| {
                    if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id_for_mut) {
                        let cols = blk.table_rows.first().map(|r| r.len()).unwrap_or(3).max(1);
                        blk.table_rows.push(vec![String::new(); cols]);
                    }
                });
                focus_element_by_id(format!("typo-cell-{id}-{next_row}-{c_idx}"), true);
            }
        }
    };

    view! {
        <div
            class="typo-table-wrap"
            on:click=move |ev: ev::MouseEvent| {
                ev.stop_propagation();
                ctrl.focused_block_id.set(Some(bid.get_value()));
            }
        >
            <div class="typo-table-scroll">
                <table class="typo-table">
                    {move || {
                        let (num_rows, num_cols) = dims_memo.get();
                        let id_str = bid.get_value();
                        view! {
                            <thead>
                                <tr>
                                    {(0..num_cols).map(|c_idx| {
                                        let cell_id = format!("typo-cell-{id_str}-0-{c_idx}");
                                        view! {
                                            <th>
                                                <input
                                                    id=cell_id
                                                    class="typo-table-cell-input"
                                                    placeholder=format!("Column {}", c_idx + 1)
                                                    prop:value=move || {
                                                        let id = bid.get_value();
                                                        ctrl.doc.with(|d| {
                                                            d.blocks.iter().find(|b| b.id == id)
                                                                .and_then(|b| b.table_rows.first())
                                                                .and_then(|r| r.get(c_idx))
                                                                .cloned()
                                                                .unwrap_or_default()
                                                        })
                                                    }
                                                    on:focus=move |_| ctrl.focused_block_id.set(Some(bid.get_value()))
                                                    on:keydown=move |ev| handle_cell_keydown(ev, 0, c_idx)
                                                    on:input=move |ev| {
                                                        let v = event_target_value(&ev);
                                                        let id = bid.get_value();
                                                        ctrl.mutate_typing(&format!("tbl:{id}:0:{c_idx}"), |d| {
                                                            if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id) {
                                                                if blk.table_rows.is_empty() {
                                                                    blk.table_rows = default_table_rows();
                                                                }
                                                                if let Some(cell) = blk.table_rows[0].get_mut(c_idx) {
                                                                    *cell = v;
                                                                }
                                                            }
                                                        });
                                                    }
                                                />
                                            </th>
                                        }
                                    }).collect_view()}
                                </tr>
                            </thead>
                            <tbody>
                                {(1..num_rows).map(|r_idx| {
                                    let id_row = id_str.clone();
                                    view! {
                                        <tr>
                                            {(0..num_cols).map(|c_idx| {
                                                let cell_id = format!("typo-cell-{id_row}-{r_idx}-{c_idx}");
                                                view! {
                                                    <td>
                                                        <input
                                                            id=cell_id
                                                            class="typo-table-cell-input"
                                                            prop:value=move || {
                                                                let id = bid.get_value();
                                                                ctrl.doc.with(|d| {
                                                                    d.blocks.iter().find(|b| b.id == id)
                                                                        .and_then(|b| b.table_rows.get(r_idx))
                                                                        .and_then(|r| r.get(c_idx))
                                                                        .cloned()
                                                                        .unwrap_or_default()
                                                                })
                                                            }
                                                            on:focus=move |_| ctrl.focused_block_id.set(Some(bid.get_value()))
                                                            on:keydown=move |ev| handle_cell_keydown(ev, r_idx, c_idx)
                                                            on:input=move |ev| {
                                                                let v = event_target_value(&ev);
                                                                let id = bid.get_value();
                                                                ctrl.mutate_typing(&format!("tbl:{id}:{r_idx}:{c_idx}"), |d| {
                                                                    if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id) {
                                                                        if let Some(cell) = blk.table_rows.get_mut(r_idx).and_then(|r| r.get_mut(c_idx)) {
                                                                            *cell = v;
                                                                        }
                                                                    }
                                                                });
                                                            }
                                                        />
                                                    </td>
                                                }
                                            }).collect_view()}
                                        </tr>
                                    }
                                }).collect_view()}
                            </tbody>
                        }
                    }}
                </table>
            </div>

            <div class="typo-table-controls">
                <div class="typo-table-btn-group">
                    <button class="typo-subtle-btn" on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        let id = bid.get_value();
                        ctrl.mutate_discrete_keep_dom(|d| {
                            if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id) {
                                let cols = blk.table_rows.first().map(|r| r.len()).unwrap_or(3).max(1);
                                blk.table_rows.push(vec![String::new(); cols]);
                            }
                        });
                    }>"+ Row"</button>
                    <button class="typo-subtle-btn" on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        let id = bid.get_value();
                        ctrl.mutate_discrete_keep_dom(|d| {
                            if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id) {
                                if blk.table_rows.len() > 2 {
                                    blk.table_rows.pop();
                                }
                            }
                        });
                    }>"− Row"</button>
                    <button class="typo-subtle-btn" on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        let id = bid.get_value();
                        ctrl.mutate_discrete_keep_dom(|d| {
                            if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id) {
                                for (idx, row) in blk.table_rows.iter_mut().enumerate() {
                                    row.push(if idx == 0 { format!("Column {}", row.len() + 1) } else { String::new() });
                                }
                            }
                        });
                    }>"+ Col"</button>
                    <button class="typo-subtle-btn" on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        let id = bid.get_value();
                        ctrl.mutate_discrete_keep_dom(|d| {
                            if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id) {
                                if blk.table_rows.first().is_some_and(|r| r.len() > 1) {
                                    for row in &mut blk.table_rows {
                                        row.pop();
                                    }
                                }
                            }
                        });
                    }>"− Col"</button>
                </div>

                <button
                    class="typo-subtle-btn"
                    title="Open table in Cellmate"
                    on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        let id = bid.get_value();
                        let rows = ctrl.doc.with_untracked(|d| {
                            d.blocks.iter().find(|x| x.id == id).map(|x| x.table_rows.clone())
                        });
                        ctrl.send_table_to_cellmate(rows);
                    }
                >"Open in Cellmate ↗"</button>
            </div>
        </div>
    }
    .into_any()
}

// ============================================================================
// Real Image Block (Desktop Upload, URL, Caption, Width 50% / 75% / 100%)
// ============================================================================

#[component]
fn TypoImageBlock(block_id: String, ctrl: TypoController) -> AnyView {
    let bid = StoredValue::new(block_id);

    let img_info = Memo::new(move |_| {
        let id = bid.get_value();
        ctrl.doc.with(|d| {
            d.blocks.iter().find(|b| b.id == id).map(|b| {
                let (alt, url) = parse_image_block(&b.text).unwrap_or_default();
                let width = image_width_percent(b);
                (alt, url, width)
            })
        })
    });

    let is_editing = move || {
        let id = bid.get_value();
        ctrl.editing_image_block
            .with(|e| e.as_deref() == Some(id.as_str()))
    };

    let url_draft = RwSignal::new(String::new());
    let alt_draft = RwSignal::new(String::new());

    let set_width = move |pct: u8| {
        let id = bid.get_value();
        let clamped = pct.clamp(25, 100);
        ctrl.mutate_discrete_keep_dom(|d| {
            if let Some(blk) = d.blocks.iter_mut().find(|x| x.id == id) {
                blk.callout_icon = Some(clamped.to_string());
            }
        });
    };

    view! {
        <div
            class="typo-image-card"
            on:click=move |ev: ev::MouseEvent| {
                ev.stop_propagation();
                ctrl.focused_block_id.set(Some(bid.get_value()));
            }
        >
            {move || {
                let Some((alt, url, width)) = img_info.get() else {
                    return view! { <div/> }.into_any();
                };
                let safe = is_safe_url(&url);
                let alt_for_cap = alt.clone();
                let url_for_edit = url.clone();
                let alt_for_edit = alt.clone();

                view! {
                    <figure class="typo-image-figure">
                        {if safe {
                            view! {
                                <img
                                    class="typo-image-el"
                                    style=format!("width:{width}%;")
                                    src=url
                                    alt=alt
                                />
                            }.into_any()
                        } else {
                            view! {
                                <div class="typo-image-blocked">
                                    "Unsupported image URL. Use https://, http://, or upload an image file."
                                </div>
                            }.into_any()
                        }}

                        {(!alt_for_cap.trim().is_empty()).then(|| view! {
                            <figcaption class="typo-image-caption">{alt_for_cap}</figcaption>
                        })}

                        <div class="typo-image-bar">
                            <div class="typo-image-widths">
                                {[50u8, 75u8, 100u8].into_iter().map(|pct| {
                                    view! {
                                        <button
                                            class=if width == pct { "typo-subtle-btn active" } else { "typo-subtle-btn" }
                                            on:click=move |ev: ev::MouseEvent| {
                                                ev.stop_propagation();
                                                set_width(pct);
                                            }
                                        >{format!("{pct}%")}</button>
                                    }
                                }).collect_view()}
                                <input
                                    class="typo-width-slider"
                                    type="range"
                                    min="30"
                                    max="100"
                                    step="5"
                                    aria-label="Image width"
                                    prop:value=width.to_string()
                                    on:input=move |ev| {
                                        if let Ok(v) = event_target_value(&ev).parse::<u8>() {
                                            set_width(v);
                                        }
                                    }
                                />
                            </div>
                            <div class="typo-table-btn-group">
                                <button
                                    class="typo-subtle-btn"
                                    on:click=move |ev: ev::MouseEvent| {
                                        ev.stop_propagation();
                                        ctrl.image_upload_target.set(Some(bid.get_value()));
                                        trigger_image_file_input();
                                    }
                                >{svg_upload(12)}<span>"Replace"</span></button>
                                <button
                                    class="typo-subtle-btn"
                                    on:click=move |ev: ev::MouseEvent| {
                                        ev.stop_propagation();
                                        let id = bid.get_value();
                                        url_draft.set(url_for_edit.clone());
                                        alt_draft.set(alt_for_edit.clone());
                                        ctrl.editing_image_block.update(|cur| {
                                            if cur.as_deref() == Some(id.as_str()) {
                                                *cur = None;
                                            } else {
                                                *cur = Some(id);
                                            }
                                        });
                                    }
                                >"Caption / URL"</button>
                                <button
                                    class="typo-subtle-btn danger"
                                    title="Remove image"
                                    on:click=move |ev: ev::MouseEvent| {
                                        ev.stop_propagation();
                                        delete_block_by_id(&bid.get_value(), ctrl);
                                    }
                                >{svg_trash(12)}</button>
                            </div>
                        </div>
                    </figure>
                }.into_any()
            }}

            <Show when=is_editing>
                <div class="typo-image-editor" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <input
                        class="typo-pop-input typo-local-input"
                        placeholder="Caption"
                        prop:value=move || alt_draft.get()
                        on:input=move |ev| alt_draft.set(event_target_value(&ev))
                    />
                    <input
                        class="typo-pop-input typo-local-input"
                        placeholder="Image URL (https://... or data:image/...)"
                        prop:value=move || url_draft.get()
                        on:input=move |ev| url_draft.set(event_target_value(&ev))
                    />
                    <div class="typo-pop-actions">
                        <button
                            class="typo-subtle-btn"
                            on:click=move |_| ctrl.editing_image_block.set(None)
                        >"Cancel"</button>
                        <button
                            class="typo-pop-primary"
                            on:click=move |_| {
                                let u = url_draft.get_untracked();
                                let a = alt_draft.get_untracked();
                                if !u.trim().is_empty() {
                                    ctrl.insert_or_update_image(Some(bid.get_value()), a, u);
                                }
                            }
                        >"Apply"</button>
                    </div>
                </div>
            </Show>
        </div>
    }
    .into_any()
}
