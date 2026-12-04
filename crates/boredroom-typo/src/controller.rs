use boredroom_core::{
    new_id, now_iso, AppId, BlockKind, BoredError, CrossAppEvent, DocBlock, TypoDoc,
};
use boredroom_pdf::pdf_to_base64;
use boredroom_storage::{
    copy_text_to_clipboard, format_bytes, trigger_download_bytes, WorkspaceContext,
};
use leptos::prelude::*;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

use crate::history::HistoryStack;
use crate::markdown::{
    doc_to_html, doc_to_markdown, format_image_block, indent_level, markdown_to_doc,
    parse_image_block, set_indent, strip_indent, MAX_LIST_INDENT,
};
use crate::pdf_export::export_typo_pdf;
use crate::rich_dom::{
    apply_font_size, apply_highlight_color, apply_link, apply_text_color, block_clean_plain_text,
    clear_saved_selection, exec_doc_command, find_block_id_for_selection, focus_editable_block,
    html_to_plain_text, read_active_formats, read_block_dom_content, remove_link,
    restore_saved_selection, sanitize_rich_html, save_current_selection, toggle_inline_code,
    ActiveFormats,
};
use crate::slash::SlashAction;
use crate::templates::{
    apply_macro_script, build_template_doc, doc_first_table_to_csv, doc_to_slide_deck,
    run_typo_macro, DocTemplateKind, TypoMacroKind,
};

pub const CALLOUT_ICON_CYCLE: &[&str] = &["💡", "⚠️", "✅", "📌", "🔥", "📈"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActivePopover {
    None,
    FileMenu,
    ShareMenu,
    History,
    StyleMenu,
    FontMenu,
    SizeMenu,
    TextColor,
    Highlight,
    AlignMenu,
    Link,
    TableInsert,
    ImageInsert,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CommentFilter {
    Open,
    Resolved,
    All,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlashState {
    pub block_id: String,
    pub query: String,
    pub selected_idx: usize,
    pub insert_below: bool,
}

pub fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' {
                c
            } else {
                ' '
            }
        })
        .collect();
    let trimmed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    if trimmed.is_empty() {
        "Untitled document".into()
    } else {
        trimmed
    }
}

pub fn load_typo_doc_from_record(name: &str, content: &str) -> TypoDoc {
    let mut doc = serde_json::from_str::<TypoDoc>(content)
        .unwrap_or_else(|_| markdown_to_doc(name, content));
    if doc.blocks.is_empty() {
        doc.blocks.push(DocBlock {
            id: new_id("blk"),
            kind: BlockKind::Paragraph,
            ..Default::default()
        });
    }
    if doc.font_family.trim().is_empty() {
        doc.font_family = "sans".into();
    }
    doc
}

pub fn make_table_rows(rows: usize, cols: usize) -> Vec<Vec<String>> {
    let r_count = rows.clamp(2, 12);
    let c_count = cols.clamp(1, 8);
    let mut out = Vec::with_capacity(r_count);
    out.push(
        (0..c_count)
            .map(|c| format!("Column {}", c + 1))
            .collect::<Vec<_>>(),
    );
    for _ in 1..r_count {
        out.push(vec![String::new(); c_count]);
    }
    out
}

pub fn default_table_rows() -> Vec<Vec<String>> {
    make_table_rows(3, 3)
}

pub fn focus_element_by_id(dom_id: String, caret_to_end: bool) {
    let Some(window) = web_sys::window() else {
        return;
    };
    let cb = Closure::once_into_js(move || {
        let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
            return;
        };
        let Some(el) = doc.get_element_by_id(&dom_id) else {
            return;
        };
        if let Ok(ta) = el.clone().dyn_into::<web_sys::HtmlTextAreaElement>() {
            let _ = ta.focus();
            if caret_to_end {
                let len = ta.value().encode_utf16().count() as u32;
                let _ = ta.set_selection_range(len, len);
            }
        } else if let Ok(inp) = el.clone().dyn_into::<web_sys::HtmlInputElement>() {
            let _ = inp.focus();
            if caret_to_end {
                let len = inp.value().encode_utf16().count() as u32;
                let _ = inp.set_selection_range(len, len);
            }
        } else if let Ok(html) = el.dyn_into::<web_sys::HtmlElement>() {
            let _ = html.focus();
        }
    });
    let _ = window.request_animation_frame(cb.as_ref().unchecked_ref());
}

pub fn scroll_to_element(dom_id: &str) {
    if let Some(el) = web_sys::window()
        .and_then(|w| w.document())
        .and_then(|d| d.get_element_by_id(dom_id))
    {
        el.scroll_into_view();
    }
}

pub fn trigger_import_click() {
    if let Some(el) = web_sys::window()
        .and_then(|w| w.document())
        .and_then(|d| d.get_element_by_id("typo-import-file-input"))
        .and_then(|e| e.dyn_into::<web_sys::HtmlElement>().ok())
    {
        el.click();
    }
}

pub fn trigger_image_file_input() {
    if let Some(el) = web_sys::window()
        .and_then(|w| w.document())
        .and_then(|d| d.get_element_by_id("typo-image-file-input"))
        .and_then(|e| e.dyn_into::<web_sys::HtmlElement>().ok())
    {
        el.click();
    }
}

pub fn is_local_utility_input(ev: &web_sys::KeyboardEvent) -> bool {
    let Some(target) = ev.target() else {
        return false;
    };
    let Ok(el) = target.dyn_into::<web_sys::Element>() else {
        return false;
    };
    el.closest(".typo-local-input, .typo-find-bar, .typo-comments, .br-popover, .br-doc-title-input")
        .ok()
        .flatten()
        .is_some()
}

pub fn make_block_for_action(action: SlashAction) -> DocBlock {
    match action {
        SlashAction::Block(BlockKind::Table) => DocBlock {
            id: new_id("blk"),
            kind: BlockKind::Table,
            table_rows: default_table_rows(),
            ..Default::default()
        },
        SlashAction::Block(BlockKind::Callout) => DocBlock {
            id: new_id("blk"),
            kind: BlockKind::Callout,
            callout_icon: Some("💡".into()),
            ..Default::default()
        },
        SlashAction::Block(kind) => DocBlock {
            id: new_id("blk"),
            kind,
            ..Default::default()
        },
        SlashAction::InlineImage => DocBlock {
            id: new_id("blk"),
            kind: BlockKind::Paragraph,
            text: format_image_block("Image", &crate::markdown::sample_diagram_data_uri()),
            callout_icon: Some("100".into()),
            ..Default::default()
        },
    }
}

/// Shared `Copy` controller for all reactive Typo document actions.
#[derive(Clone, Copy)]
pub struct TypoController {
    pub ctx: WorkspaceContext,
    pub current_file_id: RwSignal<Option<String>>,
    pub last_saved_json: RwSignal<String>,
    pub doc: RwSignal<TypoDoc>,
    pub history: RwSignal<HistoryStack<TypoDoc>>,
    pub last_typed_key: RwSignal<Option<(String, f64)>>,
    /// Incremented ONLY on non-typing document changes (undo, redo, external load, replace, split/merge, template, macro)
    /// so mounted `contenteditable` blocks never overwrite innerHTML while the user is typing!
    pub dom_sync_rev: RwSignal<u64>,
    pub focused_block_id: RwSignal<Option<String>>,
    pub active_formats: RwSignal<ActiveFormats>,
    pub editing_image_block: RwSignal<Option<String>>,
    pub image_upload_target: RwSignal<Option<String>>,
    pub slash_state: RwSignal<Option<SlashState>>,
    pub active_popover: RwSignal<ActivePopover>,
    pub outline_open: RwSignal<bool>,
    pub comments_open: RwSignal<bool>,
    pub find_open: RwSignal<bool>,
    pub find_query: RwSignal<String>,
    pub replace_query: RwSignal<String>,
    pub find_case_sensitive: RwSignal<bool>,
    pub find_active_idx: RwSignal<usize>,
}

impl TypoController {
    pub fn bump_dom_sync(&self) {
        self.dom_sync_rev.update(|n| *n += 1);
    }

    pub fn persist_doc(&self, updated: &TypoDoc) {
        let Some(fid) = self.current_file_id.get_untracked() else {
            return;
        };
        let json = serde_json::to_string_pretty(updated).unwrap_or_default();
        self.last_saved_json.set(json.clone());
        self.ctx.update_drive(|d| {
            let _ = d.save_content(&fid, json, None);
        });
    }

    /// Discrete mutation that syncs mounted contenteditable DOM afterward (undoable).
    pub fn mutate_discrete<F>(&self, f: F)
    where
        F: FnOnce(&mut TypoDoc),
    {
        self.mutate_discrete_inner(f, true);
    }

    /// Discrete mutation that does NOT overwrite contenteditable DOM (e.g. changing block kind/align/checklist or committing live DOM formatting).
    pub fn mutate_discrete_keep_dom<F>(&self, f: F)
    where
        F: FnOnce(&mut TypoDoc),
    {
        self.mutate_discrete_inner(f, false);
    }

    fn mutate_discrete_inner<F>(&self, f: F, sync_dom: bool)
    where
        F: FnOnce(&mut TypoDoc),
    {
        let before = self.doc.get_untracked();
        let mut next = before.clone();
        f(&mut next);
        next.updated_at = now_iso();
        if next.blocks.is_empty() {
            next.blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Paragraph,
                ..Default::default()
            });
        }
        if next != before {
            self.last_typed_key.set(None);
            self.history.update(|h| h.push(before));
            self.doc.set(next.clone());
            self.persist_doc(&next);
            if sync_dom {
                self.bump_dom_sync();
            }
        }
    }

    /// Throttled typing mutation — NEVER bumps `dom_sync_rev`, keeping caret rock-solid.
    pub fn mutate_typing<F>(&self, field_key: &str, f: F)
    where
        F: FnOnce(&mut TypoDoc),
    {
        let now = js_sys::Date::now();
        let should_checkpoint = self.last_typed_key.with_untracked(|prev| match prev {
            Some((k, ts)) => k != field_key || (now - *ts) > 1200.0,
            None => true,
        });
        let before = self.doc.get_untracked();
        let mut next = before.clone();
        f(&mut next);
        next.updated_at = now_iso();
        if next != before {
            if should_checkpoint {
                self.history.update(|h| h.push(before));
            }
            self.last_typed_key
                .set(Some((field_key.to_string(), now)));
            self.doc.set(next.clone());
            self.persist_doc(&next);
        }
    }

    pub fn undo(&self) {
        let current = self.doc.get_untracked();
        let restored = self.history.try_update(|h| h.undo(current)).flatten();
        if let Some(prev) = restored {
            self.last_typed_key.set(None);
            self.slash_state.set(None);
            self.doc.set(prev.clone());
            self.persist_doc(&prev);
            self.bump_dom_sync();
            self.refresh_active_formats();
        }
    }

    pub fn redo(&self) {
        let current = self.doc.get_untracked();
        let restored = self.history.try_update(|h| h.redo(current)).flatten();
        if let Some(next) = restored {
            self.last_typed_key.set(None);
            self.slash_state.set(None);
            self.doc.set(next.clone());
            self.persist_doc(&next);
            self.bump_dom_sync();
            self.refresh_active_formats();
        }
    }

    pub fn rename_document(&self, new_title: String) {
        let clean = new_title.replace('\n', " ");
        self.mutate_typing("doc:title", |d| {
            d.title = clean.clone();
        });
        if let Some(fid) = self.current_file_id.get_untracked() {
            let trimmed = clean.trim();
            if !trimmed.is_empty() {
                let target_name = sanitize_filename(trimmed);
                self.ctx.update_drive(|d| {
                    let _ = d.rename_file(&fid, &target_name);
                });
            }
        }
    }

    pub fn save_snapshot(&self, custom_label: Option<String>) {
        let Some(fid) = self.current_file_id.get_untracked() else {
            return;
        };
        let current = self.doc.get_untracked();
        self.persist_doc(&current);
        let label = custom_label
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                format!(
                    "Snapshot — {}",
                    chrono::Utc::now().format("%b %d, %H:%M UTC")
                )
            });

        let mut err_opt: Option<BoredError> = None;
        self.ctx.update_drive(|d| {
            if let Err(e) = d.create_snapshot(&fid, label.clone()) {
                err_opt = Some(e);
            }
        });
        if let Some(e) = err_opt {
            self.ctx.toast_error(&e);
        } else {
            self.ctx.toast_info("Version snapshot saved", label);
        }
    }

    pub fn focus_block(&self, block_id: &str, to_end: bool) {
        self.focused_block_id.set(Some(block_id.to_string()));
        focus_editable_block(block_id.to_string(), to_end);
        self.refresh_active_formats_for(Some(block_id));
    }

    pub fn resolve_target_block_id(&self) -> Option<String> {
        find_block_id_for_selection()
            .or_else(|| self.focused_block_id.get_untracked())
            .or_else(|| self.doc.with_untracked(|d| d.blocks.first().map(|b| b.id.clone())))
    }

    /// Sync live DOM content from a mounted `contenteditable` block into `TypoDoc`.
    pub fn commit_block_dom_change(&self, block_id: &str, discrete: bool) {
        let is_code = self.doc.with_untracked(|d| {
            d.blocks
                .iter()
                .find(|b| b.id == block_id)
                .is_some_and(|b| b.kind == BlockKind::Code)
        });
        let Some((clean_html, plain)) = read_block_dom_content(block_id, is_code) else {
            return;
        };
        let bid = block_id.to_string();
        let apply = move |d: &mut TypoDoc| {
            if let Some(b) = d.blocks.iter_mut().find(|x| x.id == bid) {
                let is_list = matches!(
                    b.kind,
                    BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
                );
                b.text = if is_list {
                    let lvl = indent_level(&b.text);
                    set_indent(&plain, lvl)
                } else {
                    plain
                };
                if is_code {
                    b.html = None;
                } else if clean_html.is_empty() {
                    b.html = None;
                } else {
                    b.html = Some(clean_html);
                }
            }
        };
        if discrete {
            self.mutate_discrete_keep_dom(apply);
        } else {
            self.mutate_typing(&format!("blk:{block_id}"), apply);
        }
    }

    pub fn refresh_active_formats(&self) {
        let target = self.resolve_target_block_id();
        self.refresh_active_formats_for(target.as_deref());
    }

    pub fn refresh_active_formats_for(&self, block_id: Option<&str>) {
        let (kind, align) = self.doc.with_untracked(|d| {
            block_id
                .and_then(|id| d.blocks.iter().find(|b| b.id == id))
                .or_else(|| d.blocks.first())
                .map(|b| (b.kind, b.align.clone().unwrap_or_else(|| "left".into())))
                .unwrap_or((BlockKind::Paragraph, "left".into()))
        });
        let next = read_active_formats(kind, &align);
        if self.active_formats.get_untracked() != next {
            self.active_formats.set(next);
        }
    }

    /// Execute standard inline WYSIWYG command (`bold`, `italic`, `underline`, `strikeThrough`).
    pub fn exec_inline_command(&self, cmd: &str) {
        let Some(bid) = self.resolve_target_block_id() else {
            return;
        };
        if exec_doc_command(cmd, None) {
            self.commit_block_dom_change(&bid, true);
        }
        self.refresh_active_formats_for(Some(&bid));
    }

    pub fn toggle_code_format(&self) {
        let Some(bid) = self.resolve_target_block_id() else {
            return;
        };
        if toggle_inline_code() {
            self.commit_block_dom_change(&bid, true);
        }
        self.refresh_active_formats_for(Some(&bid));
    }

    pub fn set_inline_font_size(&self, px: u8) {
        let Some(bid) = self.resolve_target_block_id() else {
            return;
        };
        if apply_font_size(&bid, px) {
            self.commit_block_dom_change(&bid, true);
        }
        self.active_popover.set(ActivePopover::None);
        self.refresh_active_formats_for(Some(&bid));
    }

    pub fn set_text_color(&self, color: Option<&str>) {
        let Some(bid) = self.resolve_target_block_id() else {
            return;
        };
        if apply_text_color(color) {
            self.commit_block_dom_change(&bid, true);
        }
        self.active_popover.set(ActivePopover::None);
        self.refresh_active_formats_for(Some(&bid));
    }

    pub fn set_highlight_color(&self, color: Option<&str>) {
        let Some(bid) = self.resolve_target_block_id() else {
            return;
        };
        if apply_highlight_color(color) {
            self.commit_block_dom_change(&bid, true);
        }
        self.active_popover.set(ActivePopover::None);
        self.refresh_active_formats_for(Some(&bid));
    }

    pub fn open_link_popover(&self) {
        if let Some(bid) = self.resolve_target_block_id() {
            save_current_selection(&bid);
            self.focused_block_id.set(Some(bid));
        }
        self.active_popover.set(ActivePopover::Link);
    }

    pub fn apply_saved_link(&self, url: &str, label_fallback: &str) {
        let target_bid = restore_saved_selection().or_else(|| self.resolve_target_block_id());
        if let Some(bid) = target_bid {
            if apply_link(url, label_fallback) {
                self.commit_block_dom_change(&bid, true);
            }
            self.refresh_active_formats_for(Some(&bid));
        }
        clear_saved_selection();
        self.active_popover.set(ActivePopover::None);
    }

    pub fn remove_saved_link(&self) {
        let target_bid = restore_saved_selection().or_else(|| self.resolve_target_block_id());
        if let Some(bid) = target_bid {
            if remove_link() {
                self.commit_block_dom_change(&bid, true);
            }
            self.refresh_active_formats_for(Some(&bid));
        }
        clear_saved_selection();
        self.active_popover.set(ActivePopover::None);
    }

    /// Change block style (Normal Text, Heading 1..3, Quote, Callout, Code, or toggle List kinds).
    pub fn set_active_block_kind(&self, target_kind: BlockKind, toggle_if_same: bool) {
        let Some(bid) = self.resolve_target_block_id() else {
            return;
        };
        let mut needs_dom_sync = false;
        let bid_clone = bid.clone();
        self.mutate_discrete_keep_dom(|d| {
            let Some(blk) = d.blocks.iter_mut().find(|b| b.id == bid_clone) else {
                return;
            };
            if matches!(blk.kind, BlockKind::Table | BlockKind::Divider)
                || parse_image_block(&blk.text).is_some()
            {
                return;
            }
            let effective = if toggle_if_same && blk.kind == target_kind {
                BlockKind::Paragraph
            } else {
                target_kind
            };
            let was_list = matches!(
                blk.kind,
                BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
            );
            let now_list = matches!(
                effective,
                BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
            );
            if was_list && !now_list {
                blk.text = strip_indent(&blk.text).to_string();
                blk.checked = false;
            }
            if effective == BlockKind::Code && blk.kind != BlockKind::Code {
                blk.text = block_clean_plain_text(blk);
                blk.html = None;
                needs_dom_sync = true;
            } else if blk.kind == BlockKind::Code && effective != BlockKind::Code {
                needs_dom_sync = true;
            }
            if effective == BlockKind::Callout && blk.callout_icon.is_none() {
                blk.callout_icon = Some("💡".into());
            }
            blk.kind = effective;
        });
        if needs_dom_sync {
            self.bump_dom_sync();
        }
        self.active_popover.set(ActivePopover::None);
        self.refresh_active_formats_for(Some(&bid));
    }

    pub fn set_active_block_align(&self, align: &str) {
        let Some(bid) = self.resolve_target_block_id() else {
            return;
        };
        let align_owned = align.to_string();
        let bid_clone = bid.clone();
        self.mutate_discrete_keep_dom(|d| {
            if let Some(blk) = d.blocks.iter_mut().find(|b| b.id == bid_clone) {
                blk.align = if align_owned == "left" {
                    None
                } else {
                    Some(align_owned)
                };
            }
        });
        self.active_popover.set(ActivePopover::None);
        self.refresh_active_formats_for(Some(&bid));
    }

    pub fn adjust_active_indent(&self, increase: bool) {
        let Some(bid) = self.resolve_target_block_id() else {
            return;
        };
        let bid_clone = bid.clone();
        self.mutate_discrete_keep_dom(|d| {
            let Some(blk) = d.blocks.iter_mut().find(|b| b.id == bid_clone) else {
                return;
            };
            let is_list = matches!(
                blk.kind,
                BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
            );
            if is_list {
                let cur = indent_level(&blk.text);
                if increase {
                    let next = (cur + 1).min(MAX_LIST_INDENT);
                    blk.text = set_indent(&blk.text, next);
                } else if cur > 0 {
                    blk.text = set_indent(&blk.text, cur - 1);
                } else {
                    blk.kind = BlockKind::Paragraph;
                    blk.text = strip_indent(&blk.text).to_string();
                    blk.checked = false;
                }
            } else if increase && blk.kind == BlockKind::Paragraph {
                blk.kind = BlockKind::BulletList;
            }
        });
        self.refresh_active_formats_for(Some(&bid));
    }

    pub fn set_font_family(&self, family: &str) {
        let fam = family.to_string();
        self.mutate_discrete_keep_dom(|d| {
            d.font_family = fam;
        });
        self.active_popover.set(ActivePopover::None);
    }

    pub fn set_page_mode(&self, page_mode: bool) {
        self.mutate_discrete_keep_dom(|d| {
            d.page_mode = page_mode;
        });
    }

    pub fn insert_table(&self, rows: usize, cols: usize) {
        let target_bid = self.resolve_target_block_id();
        let mut created_id = String::new();
        self.mutate_discrete(|d| {
            let new_tbl = DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Table,
                table_rows: make_table_rows(rows, cols),
                ..Default::default()
            };
            created_id = new_tbl.id.clone();
            if let Some(pos) = target_bid
                .as_deref()
                .and_then(|id| d.blocks.iter().position(|b| b.id == id))
            {
                let cur_empty_para = d.blocks[pos].kind == BlockKind::Paragraph
                    && d.blocks[pos].text.trim().is_empty();
                if cur_empty_para {
                    d.blocks[pos] = new_tbl;
                    if pos + 1 == d.blocks.len() {
                        d.blocks.push(DocBlock {
                            id: new_id("blk"),
                            kind: BlockKind::Paragraph,
                            ..Default::default()
                        });
                    }
                } else {
                    d.blocks.insert(pos + 1, new_tbl);
                    if pos + 2 == d.blocks.len() {
                        d.blocks.push(DocBlock {
                            id: new_id("blk"),
                            kind: BlockKind::Paragraph,
                            ..Default::default()
                        });
                    }
                }
            } else {
                d.blocks.push(new_tbl);
                d.blocks.push(DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Paragraph,
                    ..Default::default()
                });
            }
        });
        self.active_popover.set(ActivePopover::None);
        self.focused_block_id.set(Some(created_id.clone()));
        focus_element_by_id(format!("typo-cell-{created_id}-0-0"), true);
    }

    pub fn insert_or_update_image(&self, target_block: Option<String>, caption: String, url: String) {
        let clean_url = url.trim().to_string();
        if clean_url.is_empty() {
            return;
        }
        let img_text = format_image_block(&caption, &clean_url);
        let fallback_bid = self.resolve_target_block_id();
        let mut img_id = String::new();

        self.mutate_discrete(|d| {
            if let Some(ref edit_id) = target_block {
                if let Some(blk) = d.blocks.iter_mut().find(|b| b.id == *edit_id) {
                    blk.kind = BlockKind::Paragraph;
                    blk.text = img_text;
                    blk.html = None;
                    if blk.callout_icon.is_none() {
                        blk.callout_icon = Some("100".into());
                    }
                    img_id = blk.id.clone();
                    return;
                }
            }
            let new_img = DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Paragraph,
                text: img_text,
                callout_icon: Some("100".into()),
                ..Default::default()
            };
            img_id = new_img.id.clone();
            if let Some(pos) = fallback_bid
                .as_deref()
                .and_then(|id| d.blocks.iter().position(|b| b.id == id))
            {
                let cur_empty = d.blocks[pos].kind == BlockKind::Paragraph
                    && d.blocks[pos].text.trim().is_empty();
                if cur_empty {
                    d.blocks[pos] = new_img;
                } else {
                    d.blocks.insert(pos + 1, new_img);
                }
            } else {
                d.blocks.push(new_img);
            }
            if d.blocks
                .last()
                .is_some_and(|b| parse_image_block(&b.text).is_some())
            {
                d.blocks.push(DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Paragraph,
                    ..Default::default()
                });
            }
        });
        self.active_popover.set(ActivePopover::None);
        self.editing_image_block.set(None);
        self.focused_block_id.set(Some(img_id));
    }

    pub fn insert_divider_block(&self) {
        let target_bid = self.resolve_target_block_id();
        let mut focus_after = String::new();
        self.mutate_discrete(|d| {
            let div = DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Divider,
                ..Default::default()
            };
            let pos = target_bid
                .as_deref()
                .and_then(|id| d.blocks.iter().position(|b| b.id == id))
                .unwrap_or_else(|| d.blocks.len().saturating_sub(1));
            let cur_empty = d
                .blocks
                .get(pos)
                .is_some_and(|b| b.kind == BlockKind::Paragraph && b.text.trim().is_empty());
            let insert_at = if cur_empty {
                d.blocks[pos] = div;
                pos + 1
            } else {
                d.blocks.insert(pos + 1, div);
                pos + 2
            };
            if insert_at >= d.blocks.len() {
                let tail = DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Paragraph,
                    ..Default::default()
                };
                focus_after = tail.id.clone();
                d.blocks.push(tail);
            } else {
                focus_after = d.blocks[insert_at].id.clone();
            }
        });
        if !focus_after.is_empty() {
            self.focus_block(&focus_after, false);
        }
    }

    pub fn apply_slash_action(&self, block_id: &str, action: SlashAction, insert_below: bool) {
        self.slash_state.set(None);
        let mut focus_target = block_id.to_string();
        let mut open_img_editor = false;

        self.mutate_discrete(|d| {
            let Some(pos) = d.blocks.iter().position(|b| b.id == block_id) else {
                return;
            };
            if insert_below {
                let new_blk = make_block_for_action(action);
                focus_target = new_blk.id.clone();
                if action == SlashAction::InlineImage {
                    open_img_editor = true;
                }
                d.blocks.insert(pos + 1, new_blk);
                if matches!(
                    action,
                    SlashAction::Block(BlockKind::Divider)
                        | SlashAction::Block(BlockKind::Table)
                        | SlashAction::InlineImage
                ) && pos + 2 == d.blocks.len()
                {
                    let tail = DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Paragraph,
                        ..Default::default()
                    };
                    if action == SlashAction::Block(BlockKind::Divider) {
                        focus_target = tail.id.clone();
                    }
                    d.blocks.push(tail);
                }
            } else {
                let blk = &mut d.blocks[pos];
                let clean_plain = strip_indent(&blk.text).trim().to_string();
                let was_slash = clean_plain.starts_with('/');
                let existing_text = if was_slash {
                    String::new()
                } else {
                    blk.text.clone()
                };
                let existing_html = if was_slash {
                    None
                } else {
                    blk.html.clone()
                };

                match action {
                    SlashAction::InlineImage => {
                        blk.kind = BlockKind::Paragraph;
                        blk.text = format_image_block(
                            "Embedded Diagram",
                            &crate::markdown::sample_diagram_data_uri(),
                        );
                        blk.html = None;
                        blk.callout_icon = Some("100".into());
                        open_img_editor = true;
                        if pos + 1 == d.blocks.len() {
                            d.blocks.push(DocBlock {
                                id: new_id("blk"),
                                kind: BlockKind::Paragraph,
                                ..Default::default()
                            });
                        }
                    }
                    SlashAction::Block(BlockKind::Table) => {
                        blk.kind = BlockKind::Table;
                        blk.text.clear();
                        blk.html = None;
                        if blk.table_rows.is_empty() {
                            blk.table_rows = default_table_rows();
                        }
                        if pos + 1 == d.blocks.len() {
                            d.blocks.push(DocBlock {
                                id: new_id("blk"),
                                kind: BlockKind::Paragraph,
                                ..Default::default()
                            });
                        }
                    }
                    SlashAction::Block(BlockKind::Divider) => {
                        blk.kind = BlockKind::Divider;
                        blk.text.clear();
                        blk.html = None;
                        if pos + 1 == d.blocks.len() {
                            let tail = DocBlock {
                                id: new_id("blk"),
                                kind: BlockKind::Paragraph,
                                ..Default::default()
                            };
                            focus_target = tail.id.clone();
                            d.blocks.push(tail);
                        }
                    }
                    SlashAction::Block(BlockKind::Callout) => {
                        blk.kind = BlockKind::Callout;
                        blk.text = existing_text;
                        blk.html = existing_html;
                        if blk.callout_icon.is_none() {
                            blk.callout_icon = Some("💡".into());
                        }
                    }
                    SlashAction::Block(BlockKind::Code) => {
                        blk.kind = BlockKind::Code;
                        blk.text = existing_text;
                        blk.html = None;
                    }
                    SlashAction::Block(kind) => {
                        blk.kind = kind;
                        blk.text = existing_text;
                        blk.html = existing_html;
                    }
                }
            }
        });

        if open_img_editor {
            self.editing_image_block.set(Some(focus_target.clone()));
            self.focused_block_id.set(Some(focus_target));
        } else if action == SlashAction::Block(BlockKind::Table) {
            self.focused_block_id.set(Some(focus_target.clone()));
            focus_element_by_id(format!("typo-cell-{focus_target}-0-0"), true);
        } else {
            self.focus_block(&focus_target, true);
        }
    }

    pub fn split_block_with_html(
        &self,
        block_id: &str,
        left_html: String,
        right_html: String,
    ) {
        let mut new_blk_id = String::new();
        let bid = block_id.to_string();

        self.mutate_discrete(|d| {
            let Some(pos) = d.blocks.iter().position(|b| b.id == bid) else {
                return;
            };
            let kind = d.blocks[pos].kind;
            let is_list = matches!(
                kind,
                BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
            );
            let lvl = if is_list {
                indent_level(&d.blocks[pos].text)
            } else {
                0
            };

            let left_clean = sanitize_rich_html(&left_html);
            let right_clean = sanitize_rich_html(&right_html);
            let left_plain = html_to_plain_text(&left_clean);
            let right_plain = html_to_plain_text(&right_clean);

            d.blocks[pos].text = if is_list {
                set_indent(&left_plain, lvl)
            } else {
                left_plain
            };
            d.blocks[pos].html = if left_clean.is_empty() {
                None
            } else {
                Some(left_clean)
            };

            let next_kind = if is_list { kind } else { BlockKind::Paragraph };
            let next_blk = DocBlock {
                id: new_id("blk"),
                kind: next_kind,
                text: if is_list {
                    set_indent(&right_plain, lvl)
                } else {
                    right_plain
                },
                html: if right_clean.is_empty() {
                    None
                } else {
                    Some(right_clean)
                },
                align: d.blocks[pos].align.clone(),
                ..Default::default()
            };
            new_blk_id = next_blk.id.clone();
            d.blocks.insert(pos + 1, next_blk);
        });

        if !new_blk_id.is_empty() {
            self.focus_block(&new_blk_id, false);
        }
    }

    pub fn export_to_squint(&self) {
        let current = self.doc.get_untracked();
        let bytes = export_typo_pdf(&current);
        let b64 = pdf_to_base64(&bytes);
        let title = format!("{}.pdf", sanitize_filename(&current.title));
        let source_id = self.current_file_id.get_untracked();
        self.active_popover.set(ActivePopover::None);
        self.ctx.dispatch(CrossAppEvent::OpenInSquint {
            title: title.clone(),
            pdf_bytes_base64: b64,
            source_file_id: source_id,
        });
        self.ctx
            .toast_info(format!("Opened {title} in Squint"), format_bytes(bytes.len()));
    }

    pub fn download_pdf(&self) {
        let current = self.doc.get_untracked();
        let bytes = export_typo_pdf(&current);
        let filename = format!("{}.pdf", sanitize_filename(&current.title));
        self.active_popover.set(ActivePopover::None);
        match trigger_download_bytes(&filename, "application/pdf", &bytes) {
            Ok(()) => self
                .ctx
                .toast_info(format!("Downloaded {filename}"), format_bytes(bytes.len())),
            Err(e) => self.ctx.toast_error(&e),
        }
    }

    pub fn export_markdown(&self) {
        let current = self.doc.get_untracked();
        let md = doc_to_markdown(&current);
        let filename = format!("{}.md", sanitize_filename(&current.title));
        self.active_popover.set(ActivePopover::None);
        match trigger_download_bytes(&filename, "text/markdown;charset=utf-8", md.as_bytes()) {
            Ok(()) => self.ctx.toast_info(format!("Exported {filename}"), ""),
            Err(e) => self.ctx.toast_error(&e),
        }
    }

    pub fn export_html(&self) {
        let current = self.doc.get_untracked();
        let html = doc_to_html(&current);
        let filename = format!("{}.html", sanitize_filename(&current.title));
        self.active_popover.set(ActivePopover::None);
        match trigger_download_bytes(&filename, "text/html;charset=utf-8", html.as_bytes()) {
            Ok(()) => self.ctx.toast_info(format!("Exported {filename}"), ""),
            Err(e) => self.ctx.toast_error(&e),
        }
    }

    pub fn copy_markdown(&self) {
        let current = self.doc.get_untracked();
        let md = doc_to_markdown(&current);
        self.active_popover.set(ActivePopover::None);
        copy_text_to_clipboard(&md);
        self.ctx.toast_info("Copied as Markdown", "");
    }

    pub fn print_document(&self) {
        self.active_popover.set(ActivePopover::None);
        if let Some(window) = web_sys::window() {
            if window.print().is_err() {
                self.ctx.toast_error(&BoredError::new(
                    "Could not open the browser print dialog.",
                    "",
                ));
            }
        }
    }

    pub fn apply_template(&self, kind: DocTemplateKind, as_new_doc: bool) {
        let tpl = build_template_doc(kind);
        self.active_popover.set(ActivePopover::None);
        if as_new_doc {
            let json = serde_json::to_string_pretty(&tpl).unwrap_or_default();
            let clean_name = sanitize_filename(&tpl.title);
            let mut created_id = None;
            self.ctx.update_drive(|d| {
                let unique = d.unique_name_in_folder(&clean_name, "/Documents");
                let rec = d.create_file(unique, "/Documents", AppId::Typo, json, false);
                created_id = Some(rec.id);
            });
            if let Some(id) = created_id {
                self.ctx.open_file(&id);
            }
            self.ctx.toast_info(format!("Created {}", kind.name()), "");
        } else {
            let new_title = tpl.title.clone();
            self.mutate_discrete(|d| *d = tpl);
            if let Some(fid) = self.current_file_id.get_untracked() {
                let target_name = sanitize_filename(&new_title);
                self.ctx.update_drive(|d| {
                    let _ = d.rename_file(&fid, &target_name);
                });
            }
            if let Some(first_id) = self.doc.with_untracked(|d| d.blocks.first().map(|b| b.id.clone())) {
                self.focus_block(&first_id, false);
            }
        }
    }

    pub fn run_macro(&self, kind: TypoMacroKind) {
        let mut msg = String::new();
        self.mutate_discrete(|d| {
            msg = run_typo_macro(d, kind);
        });
        self.active_popover.set(ActivePopover::None);
        self.ctx.toast_info(kind.name(), msg);
    }

    pub fn run_dsl_macro(&self, label: &str, script: &str) {
        let mut result_opt = None;
        self.mutate_discrete(|d| {
            result_opt = Some(apply_macro_script(d, script));
        });
        self.active_popover.set(ActivePopover::None);
        match result_opt {
            Some(Ok(outcome)) => {
                if outcome.trigger_confetti {
                    self.ctx.trigger_confetti();
                }
                if outcome.toasts.is_empty() && outcome.actions_applied > 0 {
                    self.ctx.toast_info(
                        label.to_string(),
                        format!("Applied {} action(s)", outcome.actions_applied),
                    );
                } else {
                    for (level, title, detail, quip) in outcome.toasts {
                        self.ctx.toast(level, title, detail, quip);
                    }
                }
            }
            Some(Err(err_msg)) => {
                self.ctx.toast_error(&BoredError::new(err_msg, ""));
            }
            None => {}
        }
    }

    pub fn send_to_slideways(&self) {
        let current = self.doc.get_untracked();
        let deck = doc_to_slide_deck(&current);
        let slides_json = serde_json::to_string_pretty(&deck).unwrap_or_default();
        self.active_popover.set(ActivePopover::None);
        self.ctx.dispatch(CrossAppEvent::OpenInSlideways {
            title: current.title,
            slides_json,
        });
        self.ctx.toast_info(
            "Opened in Slideways",
            format!("{} slides created", deck.slides.len()),
        );
    }

    pub fn send_table_to_cellmate(&self, specific_rows: Option<Vec<Vec<String>>>) {
        let current = self.doc.get_untracked();
        let csv_opt = if let Some(rows) = specific_rows {
            let mut csv = String::new();
            for row in rows {
                let escaped: Vec<String> = row
                    .iter()
                    .map(|c| {
                        if c.contains(',') || c.contains('"') {
                            format!("\"{}\"", c.replace('"', "\"\""))
                        } else {
                            c.clone()
                        }
                    })
                    .collect();
                csv.push_str(&escaped.join(","));
                csv.push('\n');
            }
            Some(csv)
        } else {
            doc_first_table_to_csv(&current)
        };

        self.active_popover.set(ActivePopover::None);
        if let Some(csv) = csv_opt {
            self.ctx.dispatch(CrossAppEvent::OpenInCellmate {
                title: format!("{} — Table", current.title),
                csv_or_rows: csv,
            });
            self.ctx.toast_info("Opened table in Cellmate", "");
        } else {
            self.ctx
                .toast_info("No table in document", "Insert a table first");
        }
    }
}
