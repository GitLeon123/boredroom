pub mod block_row;
pub mod components;
pub mod controller;
pub mod history;
pub mod icons;
pub mod markdown;
pub mod pdf_export;
pub mod rich_dom;
pub mod slash;
pub mod styles;
pub mod templates;
pub mod toolbar;

use boredroom_core::{new_id, AppId, BlockKind, CrossAppEvent, DocBlock, TypoDoc};
use boredroom_storage::WorkspaceContext;
use leptos::ev;
use leptos::prelude::*;
use std::cell::Cell;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

thread_local! {
    static LAST_CONSUMED_HANDOFF_SEQ: Cell<u64> = const { Cell::new(0) };
}

use crate::block_row::TypoBlockRow;
use crate::components::{
    TypoBlankTemplateHint, TypoCommentsDrawer, TypoFindBar, TypoFooter, TypoOutlineSidebar,
    TypoSubtitleRow,
};
use crate::controller::{
    focus_element_by_id, is_local_utility_input, load_typo_doc_from_record, sanitize_filename,
    ActivePopover, SlashState, TypoController,
};
use crate::history::HistoryStack;
use crate::markdown::{compute_stats, find_matches, markdown_to_doc, parse_image_block};
pub use crate::pdf_export::export_typo_pdf;
use crate::rich_dom::{
    block_clean_plain_text, find_block_id_for_selection, html_to_doc, is_doc_completely_blank,
    ActiveFormats,
};
use crate::styles::TYPO_STYLES;
use crate::templates::{apply_macro_script, TypoMacroKind};
use crate::toolbar::{TypoAppHeader, TypoFormatToolbar};

#[component]
pub fn TypoApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    let current_file_id: RwSignal<Option<String>> = RwSignal::new(None);
    let last_saved_json: RwSignal<String> = RwSignal::new(String::new());
    let doc: RwSignal<TypoDoc> = RwSignal::new(TypoDoc {
        page_mode: true,
        font_family: "sans".into(),
        ..Default::default()
    });
    let history: RwSignal<HistoryStack<TypoDoc>> = RwSignal::new(HistoryStack::new(100));
    let last_typed_key: RwSignal<Option<(String, f64)>> = RwSignal::new(None);
    let dom_sync_rev: RwSignal<u64> = RwSignal::new(0);
    let focused_block_id: RwSignal<Option<String>> = RwSignal::new(None);
    let active_formats: RwSignal<ActiveFormats> = RwSignal::new(ActiveFormats::default());
    let editing_image_block: RwSignal<Option<String>> = RwSignal::new(None);
    let image_upload_target: RwSignal<Option<String>> = RwSignal::new(None);
    let slash_state: RwSignal<Option<SlashState>> = RwSignal::new(None);
    let active_popover: RwSignal<ActivePopover> = RwSignal::new(ActivePopover::None);
    // Both sidebars start collapsed so the user sees a serene, focused writing canvas.
    let outline_open: RwSignal<bool> = RwSignal::new(false);
    let comments_open: RwSignal<bool> = RwSignal::new(false);
    let find_open: RwSignal<bool> = RwSignal::new(false);
    let find_query: RwSignal<String> = RwSignal::new(String::new());
    let replace_query: RwSignal<String> = RwSignal::new(String::new());
    let find_case_sensitive: RwSignal<bool> = RwSignal::new(false);
    let find_active_idx: RwSignal<usize> = RwSignal::new(0);

    let ctrl = TypoController {
        ctx,
        current_file_id,
        last_saved_json,
        doc,
        history,
        last_typed_key,
        dom_sync_rev,
        focused_block_id,
        active_formats,
        editing_image_block,
        image_upload_target,
        slash_state,
        active_popover,
        outline_open,
        comments_open,
        find_open,
        find_query,
        replace_query,
        find_case_sensitive,
        find_active_idx,
    };

    // Synchronize active Typo file from VirtualDrive; opens a 100% blank document when none exist.
    Effect::new(move |_| {
        if ctx.active_app.get() != AppId::Typo {
            return;
        }
        let requested_id = ctx.active_file_id.get();
        let resolved: Option<(String, String, String)> = ctx.drive.with(|d| {
            let candidate = requested_id
                .as_deref()
                .and_then(|id| d.get_file(id))
                .filter(|f| f.app == AppId::Typo && !f.trashed)
                .or_else(|| d.files_for_app(AppId::Typo).into_iter().next());
            candidate.map(|f| (f.id.clone(), f.display_name(), f.content.clone()))
        });

        match resolved {
            Some((fid, fname, content)) => {
                let prev_fid = current_file_id.get_untracked();
                let prev_saved = last_saved_json.get_untracked();
                let switched = prev_fid.as_deref() != Some(fid.as_str());
                let externally_changed = !switched && content != prev_saved;

                if switched || externally_changed {
                    let loaded = load_typo_doc_from_record(&fname, &content);
                    let first_id = loaded.blocks.first().map(|b| b.id.clone());
                    let should_auto_focus = switched && is_doc_completely_blank(&loaded);
                    current_file_id.set(Some(fid.clone()));
                    last_saved_json.set(content);
                    doc.set(loaded);
                    ctrl.bump_dom_sync();
                    if switched {
                        history.update(|h| h.clear());
                        last_typed_key.set(None);
                        editing_image_block.set(None);
                        slash_state.set(None);
                        active_popover.set(ActivePopover::None);
                        if should_auto_focus {
                            if let Some(ref bid) = first_id {
                                ctrl.focus_block(bid, false);
                            }
                        } else {
                            focused_block_id.set(first_id);
                        }
                    }
                    ctrl.refresh_active_formats();
                }
                if requested_id.as_deref() != Some(fid.as_str()) {
                    ctx.active_file_id.set(Some(fid));
                }
            }
            None => {
                let created = ctx.ensure_active_file_for_app(AppId::Typo);
                let loaded = load_typo_doc_from_record(&created.display_name(), &created.content);
                let first_id = loaded.blocks.first().map(|b| b.id.clone());
                current_file_id.set(Some(created.id));
                last_saved_json.set(created.content);
                doc.set(loaded);
                history.update(|h| h.clear());
                ctrl.bump_dom_sync();
                if let Some(bid) = first_id {
                    ctrl.focus_block(&bid, false);
                }
            }
        }
    });

    // React to CrossAppEvent handoffs (`OpenInTypo`, `MacroTriggered`).
    Effect::new(move |_| {
        let Some(handoff) = ctx.last_handoff.get() else {
            return;
        };
        let already_seen = LAST_CONSUMED_HANDOFF_SEQ.with(|c| {
            if handoff.seq <= c.get() {
                true
            } else {
                c.set(handoff.seq);
                false
            }
        });
        if already_seen {
            return;
        }

        match handoff.event {
            CrossAppEvent::OpenInTypo { title, .. } => {
                ctx.toast_info(format!("Opened \"{title}\""), "");
            }
            CrossAppEvent::MacroTriggered { label, script } => {
                if ctx.active_app.get_untracked() == AppId::Typo {
                    let mut ran_dsl = false;
                    let mut dsl_applied = 0usize;
                    let mut dsl_confetti = false;
                    let mut dsl_toasts = Vec::new();
                    ctrl.mutate_discrete(|d| {
                        if let Ok(outcome) = apply_macro_script(d, &script) {
                            if outcome.actions_applied > 0 {
                                ran_dsl = true;
                                dsl_applied = outcome.actions_applied;
                                dsl_confetti = outcome.trigger_confetti;
                                dsl_toasts = outcome.toasts;
                            }
                        }
                    });
                    if ran_dsl {
                        if dsl_confetti {
                            ctx.trigger_confetti();
                        }
                        for (lvl, t, det, q) in dsl_toasts {
                            ctx.toast(lvl, t, det, q);
                        }
                        if dsl_applied > 0 {
                            ctx.toast_info(
                                format!("Ran {label}"),
                                format!("Applied {dsl_applied} action(s)"),
                            );
                        }
                    } else {
                        let lower = script.to_ascii_lowercase();
                        if lower.contains("whitespace") || lower.contains("clean") {
                            ctrl.run_macro(TypoMacroKind::CleanWhitespace);
                        } else if lower.contains("word_count") || lower.contains("summary") {
                            ctrl.run_macro(TypoMacroKind::AppendWordCountSummary);
                        } else if lower.contains("checklist") || lower.contains("sort") {
                            ctrl.run_macro(TypoMacroKind::SortChecklistsOpenFirst);
                        }
                    }
                }
            }
            _ => {}
        }
    });

    // Window-level shortcuts scoped to Typo (explicitly cleaned up on unmount).
    let kbd_handle = window_event_listener(ev::keydown, move |ev: web_sys::KeyboardEvent| {
        if ctx.active_app.get_untracked() != AppId::Typo {
            return;
        }
        let meta = ev.meta_key() || ev.ctrl_key();
        let shift = ev.shift_key();
        let alt = ev.alt_key();
        let key = ev.key();

        if key == "Escape" {
            if slash_state.get_untracked().is_some() {
                slash_state.set(None);
                return;
            }
            if active_popover.get_untracked() != ActivePopover::None {
                active_popover.set(ActivePopover::None);
                return;
            }
            if find_open.get_untracked() {
                find_open.set(false);
                return;
            }
        }

        if meta && !alt && key.eq_ignore_ascii_case("s") {
            ev.prevent_default();
            ctrl.save_snapshot(None);
            return;
        }

        if meta && !alt && !shift && key.eq_ignore_ascii_case("p") {
            ev.prevent_default();
            ctrl.print_document();
            return;
        }

        if meta && !alt && !shift && key.eq_ignore_ascii_case("f") {
            ev.prevent_default();
            find_open.set(true);
            focus_element_by_id("typo-find-input".into(), true);
            return;
        }

        if meta && !alt && !is_local_utility_input(&ev) {
            if key.eq_ignore_ascii_case("z") && !shift {
                ev.prevent_default();
                ctrl.undo();
                return;
            }
            if (key.eq_ignore_ascii_case("z") && shift) || key.eq_ignore_ascii_case("y") {
                ev.prevent_default();
                ctrl.redo();
            }
        }
    });
    on_cleanup(move || kbd_handle.remove());

    // Live selection listener on document to keep Bold/Italic/Underline/etc. toolbar states synced.
    if let Some(document) = web_sys::window().and_then(|w| w.document()) {
        let sel_cb = Closure::<dyn FnMut(web_sys::Event)>::new(move |_ev: web_sys::Event| {
            if ctx.active_app.get_untracked() != AppId::Typo {
                return;
            }
            if let Some(bid) = find_block_id_for_selection() {
                if focused_block_id.get_untracked().as_deref() != Some(bid.as_str()) {
                    focused_block_id.set(Some(bid.clone()));
                }
                ctrl.refresh_active_formats_for(Some(&bid));
            }
        });
        let _ = document
            .add_event_listener_with_callback("selectionchange", sel_cb.as_ref().unchecked_ref());
        let sel_guard = StoredValue::new_local(Some((document, sel_cb)));
        on_cleanup(move || {
            if let Some((doc_el, cb)) = sel_guard.write_value().take() {
                let _ = doc_el.remove_event_listener_with_callback(
                    "selectionchange",
                    cb.as_ref().unchecked_ref(),
                );
                drop(cb);
            }
        });
    }

    let block_ids = Memo::new(move |_| {
        doc.with(|d| d.blocks.iter().map(|b| b.id.clone()).collect::<Vec<_>>())
    });

    let stats = Memo::new(move |_| doc.with(compute_stats));

    let find_hits = Memo::new(move |_| {
        if !find_open.get() {
            return Vec::new();
        }
        let q = find_query.get();
        let cs = find_case_sensitive.get();
        doc.with(|d| find_matches(d, &q, cs))
    });

    let open_comment_count = Memo::new(move |_| {
        doc.with(|d| d.comments.iter().filter(|c| !c.resolved).count())
    });

    let headings_toc = Memo::new(move |_| {
        doc.with(|d| {
            d.blocks
                .iter()
                .filter_map(|b| {
                    let level = match b.kind {
                        BlockKind::Heading1 => 1u8,
                        BlockKind::Heading2 => 2u8,
                        BlockKind::Heading3 => 3u8,
                        _ => return None,
                    };
                    let label = block_clean_plain_text(b).trim().to_string();
                    Some((
                        b.id.clone(),
                        level,
                        if label.is_empty() {
                            format!("Heading {level}")
                        } else {
                            label
                        },
                    ))
                })
                .collect::<Vec<_>>()
        })
    });

    // Real file import (.md / .txt / .html)
    let on_import_file_change = move |ev: ev::Event| {
        let Some(target) = ev.target() else { return };
        let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
            return;
        };
        let Some(files) = input.files() else { return };
        let Some(file) = files.get(0) else { return };
        let file_name = file.name();
        let Ok(reader) = web_sys::FileReader::new() else {
            return;
        };
        let reader_clone = reader.clone();
        let input_clone = input.clone();
        let onload = Closure::once(move |_e: web_sys::Event| {
            if let Ok(result) = reader_clone.result() {
                if let Some(text) = result.as_string() {
                    let lower = file_name.to_ascii_lowercase();
                    let imported_doc = if lower.ends_with(".html") || lower.ends_with(".htm") {
                        html_to_doc(&file_name, &text)
                    } else {
                        markdown_to_doc(&file_name, &text)
                    };
                    let json = serde_json::to_string_pretty(&imported_doc).unwrap_or_default();
                    let clean_name = sanitize_filename(&imported_doc.title);
                    let mut created_id = None;
                    ctx.update_drive(|d| {
                        let unique = d.unique_name_in_folder(&clean_name, "/Documents");
                        let rec = d.create_file(unique, "/Documents", AppId::Typo, json, false);
                        created_id = Some(rec.id);
                    });
                    if let Some(id) = created_id {
                        ctx.open_file(&id);
                    }
                    ctx.toast_info(format!("Imported {file_name}"), "");
                }
            }
            input_clone.set_value("");
        });
        reader.set_onload(Some(onload.as_ref().unchecked_ref()));
        onload.forget();
        let _ = reader.read_as_text(&file);
    };

    // Real desktop image upload via FileReader::read_as_data_url
    let on_image_file_change = move |ev: ev::Event| {
        let Some(target) = ev.target() else { return };
        let Ok(input) = target.dyn_into::<web_sys::HtmlInputElement>() else {
            return;
        };
        let Some(files) = input.files() else { return };
        let Some(file) = files.get(0) else { return };
        let file_name = file.name();
        let caption = file_name
            .rsplit_once('.')
            .map(|(stem, _)| stem.to_string())
            .unwrap_or(file_name);
        let Ok(reader) = web_sys::FileReader::new() else {
            return;
        };
        let reader_clone = reader.clone();
        let input_clone = input.clone();
        let target_blk = image_upload_target.get_untracked();
        image_upload_target.set(None);

        let onload = Closure::once(move |_e: web_sys::Event| {
            if let Ok(result) = reader_clone.result() {
                if let Some(data_url) = result.as_string() {
                    ctrl.insert_or_update_image(target_blk, caption, data_url);
                    ctx.toast_info("Image inserted", "");
                }
            }
            input_clone.set_value("");
        });
        reader.set_onload(Some(onload.as_ref().unchecked_ref()));
        onload.forget();
        let _ = reader.read_as_data_url(&file);
    };

    let focus_end_of_doc = move || {
        let last_info = doc.with_untracked(|d| {
            d.blocks.last().map(|b| {
                let is_text = !matches!(b.kind, BlockKind::Table | BlockKind::Divider)
                    && parse_image_block(&b.text).is_none();
                (b.id.clone(), is_text)
            })
        });
        if let Some((lid, true)) = last_info {
            ctrl.focus_block(&lid, true);
        } else {
            let new_blk = DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Paragraph,
                ..Default::default()
            };
            let nid = new_blk.id.clone();
            ctrl.mutate_discrete(|d| d.blocks.push(new_blk));
            ctrl.focus_block(&nid, false);
        }
    };

    view! {
        <style>{TYPO_STYLES}</style>
        <div
            class="typo-root"
            on:click=move |_| {
                if active_popover.get_untracked() != ActivePopover::None {
                    active_popover.set(ActivePopover::None);
                }
            }
        >
            <input
                id="typo-import-file-input"
                type="file"
                accept=".md,.markdown,.txt,.html,.htm,text/markdown,text/plain,text/html"
                style="display:none;"
                on:change=on_import_file_change
            />
            <input
                id="typo-image-file-input"
                type="file"
                accept="image/*"
                style="display:none;"
                on:change=on_image_file_change
            />

            <TypoAppHeader ctrl=ctrl open_comment_count=open_comment_count />
            <TypoFormatToolbar ctrl=ctrl />

            <Show when=move || find_open.get()>
                <TypoFindBar ctrl=ctrl find_hits=find_hits />
            </Show>

            <div class="typo-body">
                <Show when=move || outline_open.get()>
                    <TypoOutlineSidebar ctrl=ctrl headings_toc=headings_toc stats=stats />
                </Show>

                <section
                    class=move || {
                        if doc.with(|d| d.page_mode) {
                            "typo-canvas-scroll page-mode"
                        } else {
                            "typo-canvas-scroll pageless-mode"
                        }
                    }
                    on:click=move |_| {
                        slash_state.set(None);
                        active_popover.set(ActivePopover::None);
                    }
                >
                    <article
                        class=move || {
                            doc.with(|d| {
                                let mode = if d.page_mode { "page-mode" } else { "pageless-mode" };
                                let font = match d.font_family.as_str() {
                                    "serif" => "font-serif",
                                    "mono" => "font-mono",
                                    _ => "font-sans",
                                };
                                format!("typo-page {mode} {font}")
                            })
                        }
                        on:click=move |ev: ev::MouseEvent| {
                            ev.stop_propagation();
                            if active_popover.get_untracked() != ActivePopover::None {
                                active_popover.set(ActivePopover::None);
                            }
                        }
                    >
                        <TypoSubtitleRow ctrl=ctrl />

                        <div class="typo-blocks">
                            <For
                                each=move || block_ids.get()
                                key=|id| id.clone()
                                let:block_id
                            >
                                <TypoBlockRow
                                    block_id=block_id
                                    ctrl=ctrl
                                    find_hits=find_hits
                                />
                            </For>
                        </div>

                        <TypoBlankTemplateHint ctrl=ctrl />

                        <div
                            class="typo-sheet-tail"
                            on:click=move |_| focus_end_of_doc()
                        />
                    </article>
                </section>

                <Show when=move || comments_open.get()>
                    <TypoCommentsDrawer ctrl=ctrl />
                </Show>
            </div>

            <TypoFooter ctrl=ctrl stats=stats />
        </div>
    }
    .into_any()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::HistoryStack;
    use crate::markdown::{
        compute_stats, doc_to_html, doc_to_markdown, find_matches, indent_level, markdown_to_doc,
        parse_image_block, render_inline_markdown_html, replace_all_matches, set_indent,
        strip_indent,
    };
    use crate::rich_dom::{
        html_to_doc, html_to_markdown, html_to_plain_text, is_doc_completely_blank,
        sanitize_rich_html,
    };
    use crate::slash::{filter_slash_commands, SlashAction};
    use crate::templates::{
        apply_macro_script, build_template_doc, doc_first_table_to_csv, doc_to_slide_deck,
        run_typo_macro, DocTemplateKind, TypoMacroKind,
    };
    use boredroom_macros::builtin_starter_macros;

    fn sample_rich_doc() -> TypoDoc {
        TypoDoc {
            title: "Q4 Product Roadmap".into(),
            subtitle: "Milestones and deliverables.".into(),
            icon: String::new(),
            updated_at: "2026-12-03T12:00:00Z".into(),
            comments: Vec::new(),
            page_mode: true,
            font_family: "sans".into(),
            blocks: vec![
                DocBlock {
                    id: "b1".into(),
                    kind: BlockKind::Heading1,
                    text: "Overview".into(),
                    ..Default::default()
                },
                DocBlock {
                    id: "b2".into(),
                    kind: BlockKind::Paragraph,
                    text: "Hello **Boredroom** with *calm* `Rust` and [Docs](https://example.com)."
                        .into(),
                    ..Default::default()
                },
                DocBlock {
                    id: "b3".into(),
                    kind: BlockKind::Heading2,
                    text: "Nested Lists".into(),
                    ..Default::default()
                },
                DocBlock {
                    id: "b4".into(),
                    kind: BlockKind::BulletList,
                    text: "Top bullet".into(),
                    ..Default::default()
                },
                DocBlock {
                    id: "b5".into(),
                    kind: BlockKind::BulletList,
                    text: set_indent("Nested bullet", 1),
                    ..Default::default()
                },
                DocBlock {
                    id: "b6".into(),
                    kind: BlockKind::NumberedList,
                    text: "Step one".into(),
                    ..Default::default()
                },
                DocBlock {
                    id: "b7".into(),
                    kind: BlockKind::NumberedList,
                    text: "Step two".into(),
                    ..Default::default()
                },
                DocBlock {
                    id: "b8".into(),
                    kind: BlockKind::Checklist,
                    text: "Ship pure-Rust PDF".into(),
                    checked: true,
                    ..Default::default()
                },
                DocBlock {
                    id: "b9".into(),
                    kind: BlockKind::Checklist,
                    text: "Finalize design review".into(),
                    checked: false,
                    ..Default::default()
                },
                DocBlock {
                    id: "b10".into(),
                    kind: BlockKind::Quote,
                    text: "Clarity beats clutter.".into(),
                    ..Default::default()
                },
                DocBlock {
                    id: "b11".into(),
                    kind: BlockKind::Callout,
                    text: "Remember Ctrl+S snapshots.".into(),
                    callout_icon: Some("💡".into()),
                    ..Default::default()
                },
                DocBlock {
                    id: "b12".into(),
                    kind: BlockKind::Code,
                    text: "fn ship() -> bool {\n    true\n}".into(),
                    ..Default::default()
                },
                DocBlock {
                    id: "b13".into(),
                    kind: BlockKind::Divider,
                    ..Default::default()
                },
                DocBlock {
                    id: "b14".into(),
                    kind: BlockKind::Table,
                    table_rows: vec![
                        vec!["App".into(), "Role".into()],
                        vec!["Typo".into(), "Documents".into()],
                        vec!["Squint".into(), "PDF".into()],
                    ],
                    ..Default::default()
                },
                DocBlock {
                    id: "b15".into(),
                    kind: BlockKind::Paragraph,
                    text: "![Architecture Diagram](https://example.com/arch.png)".into(),
                    ..Default::default()
                },
            ],
        }
    }

    #[test]
    fn rich_html_sanitizer_strips_xss_and_preserves_formatting() {
        let dirty = r#"<b>Bold</b> and <i>italic</i> <span style="color:#0071E3;font-size:18px;background:url(evil)">styled</span> <a href="javascript:alert(1)">bad</a> <a href="https://apple.com">Apple</a><script>alert(9)</script>"#;
        let clean = sanitize_rich_html(dirty);
        assert!(clean.contains("<strong>Bold</strong>"));
        assert!(clean.contains("<em>italic</em>"));
        assert!(clean.contains("color:#0071E3;font-size:18px"));
        assert!(!clean.contains("url(evil)"));
        assert!(!clean.contains("javascript:"));
        assert!(!clean.contains("<script>"));
        assert!(!clean.contains("alert(9)"));
        assert!(clean.contains("href=\"https://apple.com\""));

        let plain = html_to_plain_text(&clean);
        assert_eq!(plain, "Bold and italic styled bad Apple");

        let md = html_to_markdown(&clean);
        assert!(md.contains("**Bold**"));
        assert!(md.contains("*italic*"));
        assert!(md.contains("[Apple](https://apple.com)"));
    }

    #[test]
    fn html_import_and_pdf_export_strip_tags_cleanly() {
        let html_file = r#"<!DOCTYPE html><html><head><title>Imported Spec</title></head><body><h1>Goals</h1><p>Write <strong>rich</strong> text with <span style="color:#DC2626">color</span>.</p><ul><li>Item one</li></ul><table><tr><th>K</th><th>V</th></tr><tr><td>A</td><td>1</td></tr></table></body></html>"#;
        let imported = html_to_doc("spec.html", html_file);
        assert_eq!(imported.title, "Imported Spec");
        assert_eq!(imported.blocks[0].kind, BlockKind::Heading1);
        assert_eq!(imported.blocks[0].text, "Goals");
        assert!(imported.blocks[1].html.as_deref().unwrap().contains("<strong>rich</strong>"));
        assert_eq!(imported.blocks[1].text, "Write rich text with color.");

        let pdf_bytes = export_typo_pdf(&imported);
        assert!(pdf_bytes.starts_with(b"%PDF-1.4\n"));
        let parsed_pdf = boredroom_pdf::parse_pdf(&pdf_bytes).expect("exported PDF must parse");
        let extracted = boredroom_pdf::extract_all_text(&parsed_pdf).join("\n");
        assert!(extracted.contains("Imported Spec"));
        assert!(extracted.contains("Write rich text with color."));
        assert!(!extracted.contains("<strong>"));
        assert!(!extracted.contains("<span"));
    }

    #[test]
    fn blank_document_detection_works() {
        let blank = build_template_doc(DocTemplateKind::BlankPage);
        assert!(is_doc_completely_blank(&blank));
        assert!(blank.page_mode);

        let spec = build_template_doc(DocTemplateKind::ProjectSpec);
        assert!(!is_doc_completely_blank(&spec));
    }

    #[test]
    fn markdown_serialization_and_import_roundtrip_all_blocks() {
        let doc = sample_rich_doc();
        let md = doc_to_markdown(&doc);

        assert!(md.contains("# Q4 Product Roadmap"));
        assert!(md.contains("*Milestones and deliverables.*"));
        assert!(md.contains("# Overview"));
        assert!(md.contains("- Top bullet"));
        assert!(md.contains("  - Nested bullet"));
        assert!(md.contains("1. Step one"));
        assert!(md.contains("2. Step two"));
        assert!(md.contains("- [x] Ship pure-Rust PDF"));
        assert!(md.contains("- [ ] Finalize design review"));
        assert!(md.contains("> [!NOTE] 💡 Remember Ctrl+S snapshots."));
        assert!(md.contains("```\nfn ship() -> bool"));
        assert!(md.contains("| App | Role |"));
        assert!(md.contains("![Architecture Diagram](https://example.com/arch.png)"));

        let parsed = markdown_to_doc("fallback.md", &md);
        assert_eq!(parsed.title, "Q4 Product Roadmap");
        assert_eq!(parsed.subtitle, "Milestones and deliverables.");
        assert_eq!(parsed.blocks.len(), doc.blocks.len());

        assert_eq!(parsed.blocks[0].kind, BlockKind::Heading1);
        assert_eq!(parsed.blocks[0].text, "Overview");
        assert_eq!(parsed.blocks[4].kind, BlockKind::BulletList);
        assert_eq!(indent_level(&parsed.blocks[4].text), 1);
        assert_eq!(strip_indent(&parsed.blocks[4].text), "Nested bullet");
        assert_eq!(parsed.blocks[7].kind, BlockKind::Checklist);
        assert!(parsed.blocks[7].checked);
        assert!(!parsed.blocks[8].checked);
        assert_eq!(parsed.blocks[10].kind, BlockKind::Callout);
        assert_eq!(parsed.blocks[10].callout_icon.as_deref(), Some("💡"));
        assert_eq!(parsed.blocks[11].kind, BlockKind::Code);
        assert!(parsed.blocks[11].text.contains("fn ship()"));
        assert_eq!(parsed.blocks[12].kind, BlockKind::Divider);
        assert_eq!(parsed.blocks[13].kind, BlockKind::Table);
        assert_eq!(parsed.blocks[13].table_rows.len(), 3);
        assert_eq!(parsed.blocks[13].table_rows[1][0], "Typo");
        assert_eq!(
            parse_image_block(&parsed.blocks[14].text),
            Some((
                "Architecture Diagram".into(),
                "https://example.com/arch.png".into()
            ))
        );
    }

    #[test]
    fn undo_redo_history_stack_works_and_deduplicates() {
        let mut stack: HistoryStack<TypoDoc> = HistoryStack::new(3);
        let mut doc = sample_rich_doc();

        assert!(!stack.can_undo());
        assert!(!stack.can_redo());

        stack.push(doc.clone());
        stack.push(doc.clone());
        assert_eq!(stack.undo_len(), 1);
        doc.title = "Draft v2".into();

        stack.push(doc.clone());
        doc.title = "Draft v3".into();

        doc = stack.undo(doc).expect("should undo to v2");
        assert_eq!(doc.title, "Draft v2");
        assert!(stack.can_redo());

        doc = stack.undo(doc).expect("should undo to v1");
        assert_eq!(doc.title, "Q4 Product Roadmap");
        assert!(!stack.can_undo());

        doc = stack.redo(doc).expect("should redo to v2");
        assert_eq!(doc.title, "Draft v2");

        stack.push(doc.clone());
        doc.title = "Branched Draft".into();
        assert!(!stack.can_redo());
        assert_eq!(stack.redo_len(), 0);

        for i in 0..5 {
            stack.push(doc.clone());
            doc.title = format!("Step {i}");
        }
        assert_eq!(stack.undo_len(), 3);
    }

    #[test]
    fn find_and_replace_across_rich_blocks_and_tables() {
        let mut doc = sample_rich_doc();
        doc.blocks[0].html = Some("<strong>Overview</strong>".into());

        let hits = find_matches(&doc, "typo", false);
        assert_eq!(hits.len(), 1);

        let count = replace_all_matches(&mut doc, "Typo", "Typo Pro", true);
        assert_eq!(count, 1);
        assert_eq!(doc.blocks[13].table_rows[1][0], "Typo Pro");

        let count2 = replace_all_matches(&mut doc, "Overview", "Summary", true);
        assert_eq!(count2, 1);
        assert_eq!(doc.blocks[0].text, "Summary");
        assert_eq!(
            doc.blocks[0].html.as_deref(),
            Some("<strong>Summary</strong>")
        );
    }

    #[test]
    fn inline_markdown_html_escapes_xss_and_highlights_search() {
        let rendered = render_inline_markdown_html(
            "Check **<script>alert(1)</script>** and [Bad](javascript:alert(1)) plus [Good](https://boredroom.dev)",
            Some(("Good", true)),
        );
        assert!(!rendered.contains("<script>"));
        assert!(rendered.contains("<strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong>"));
        assert!(!rendered.contains("href=\"javascript:"));
        assert!(rendered.contains("[Bad](javascript:alert(1))"));
        assert!(rendered.contains("href=\"https://boredroom.dev\""));
        assert!(rendered.contains("<mark class=\"typo-mark\">Good</mark>"));
    }

    #[test]
    fn templates_macros_html_and_real_pdf_export() {
        let mut brief = build_template_doc(DocTemplateKind::ExecutiveBrief);
        brief.blocks.push(DocBlock {
            id: "empty1".into(),
            kind: BlockKind::Paragraph,
            text: "   ".into(),
            ..Default::default()
        });
        brief.blocks.push(DocBlock {
            id: "empty2".into(),
            kind: BlockKind::Paragraph,
            text: "   ".into(),
            ..Default::default()
        });

        let msg = run_typo_macro(&mut brief, TypoMacroKind::CleanWhitespace);
        assert!(msg.contains("removed 1 redundant blank"));

        run_typo_macro(&mut brief, TypoMacroKind::AppendWordCountSummary);
        assert_eq!(brief.blocks.last().map(|b| b.kind), Some(BlockKind::Callout));

        let stats = compute_stats(&brief);
        assert!(stats.words > 30);
        assert!(stats.headings >= 2);
        assert!(stats.pages >= 1);

        let html = doc_to_html(&brief);
        assert!(html.contains("<!DOCTYPE html>"));
        assert!(html.contains("Executive Brief"));

        let pdf_bytes = export_typo_pdf(&brief);
        assert!(pdf_bytes.starts_with(b"%PDF-1.4\n"));
        let parsed_pdf = boredroom_pdf::parse_pdf(&pdf_bytes).expect("exported PDF must parse");
        let extracted = boredroom_pdf::extract_all_text(&parsed_pdf).join("\n");
        assert!(extracted.contains("Executive Brief"));
        assert!(extracted.contains("Strategic Context"));

        let deck = doc_to_slide_deck(&brief);
        assert!(deck.slides.len() >= 3);
        let csv = doc_first_table_to_csv(&brief).expect("brief has a table");
        assert!(csv.contains("Metric,Baseline,Target,Owner"));
    }

    #[test]
    fn slash_command_filter_matches_keywords() {
        assert!(!filter_slash_commands("").is_empty());
        let img = filter_slash_commands("img");
        assert_eq!(img.len(), 1);
        assert_eq!(img[0].action, SlashAction::InlineImage);
        let tbl = filter_slash_commands("grid");
        assert_eq!(tbl.len(), 1);
        assert_eq!(tbl[0].action, SlashAction::Block(BlockKind::Table));
    }

    #[test]
    fn boredroom_macros_dsl_runs_directly_on_typo_doc() {
        let mut doc = sample_rich_doc();
        doc.blocks[1].text = "We should synergize and circle back on low-hanging fruit.".into();

        let detox = builtin_starter_macros()
            .into_iter()
            .find(|m| m.id == "jargon-detox-cleanup")
            .expect("jargon detox starter macro exists");

        let outcome = apply_macro_script(&mut doc, &detox.script)
            .expect("jargon detox macro should execute cleanly");
        assert!(outcome.actions_applied >= 5);
        assert_eq!(
            doc.blocks[1].text,
            "We should work together and follow up on quick wins."
        );
        assert_eq!(doc.blocks.last().map(|b| b.kind), Some(BlockKind::Callout));
    }
}
