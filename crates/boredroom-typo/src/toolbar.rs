use boredroom_core::{AppId, BlockKind, FileVersionSnapshot};
use boredroom_storage::{format_bytes, HeaderActions, IndependentAppHeader};
use leptos::ev;
use leptos::prelude::*;

use crate::controller::{
    focus_element_by_id, trigger_image_file_input, trigger_import_click, ActivePopover,
    TypoController,
};
use crate::icons::{
    svg_align_center, svg_align_justify, svg_align_left, svg_align_right, svg_bulb,
    svg_check_square, svg_chevron_down, svg_clock, svg_code, svg_comment, svg_copy, svg_divider,
    svg_doc, svg_download, svg_file_plus, svg_highlighter, svg_image, svg_indent, svg_link,
    svg_list_bullet, svg_list_number, svg_outdent, svg_outline, svg_printer, svg_redo, svg_search,
    svg_share, svg_slides, svg_table, svg_undo, svg_upload,
};
use crate::rich_dom::{FONT_SIZES, HIGHLIGHT_PALETTE, TEXT_COLOR_PALETTE};
use crate::slash::block_kind_label;
use crate::templates::DocTemplateKind;

fn toggle_popover(ctrl: TypoController, target: ActivePopover) {
    ctrl.active_popover.update(|p| {
        *p = if *p == target {
            ActivePopover::None
        } else {
            target
        };
    });
}

/// Unified independent Typo top titlebar (`<IndependentAppHeader>`).
/// Automatically suppresses the shell fallback header so there is never a double top bar.
#[component]
pub fn TypoAppHeader(ctrl: TypoController, open_comment_count: Memo<usize>) -> AnyView {
    let title_sig = Signal::derive(move || ctrl.doc.with(|d| d.title.clone()));
    let status_sig = Signal::derive(move || ctrl.ctx.storage_status.get());
    let on_title_change = Callback::new(move |next: String| {
        ctrl.rename_document(next);
    });

    view! {
        <IndependentAppHeader
            app=AppId::Typo
            title=title_sig
            on_title_change=on_title_change
            status=status_sig
        >
            <HeaderActions slot>
                <div class="br-popover-anchor" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::FileMenu { "br-tool-btn active" } else { "br-tool-btn" }
                        title="File menu"
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::FileMenu)
                    >
                        <span>"File"</span>
                        {svg_chevron_down(12)}
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::FileMenu>
                        <FileMenuPopover ctrl=ctrl />
                    </Show>
                </div>

                <div class="br-popover-anchor" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::History { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Version history (Ctrl/Cmd+S to snapshot)"
                        aria-label="Version history"
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::History)
                    >
                        {svg_clock(15)}
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::History>
                        <HistoryMenuPopover ctrl=ctrl />
                    </Show>
                </div>

                <div class="br-popover-anchor" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::ShareMenu { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Share & Export"
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::ShareMenu)
                    >
                        {svg_share(14)}
                        <span>"Export"</span>
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::ShareMenu>
                        <ShareMenuPopover ctrl=ctrl />
                    </Show>
                </div>

                <span class="br-tool-sep"></span>

                <button
                    class=move || if ctrl.find_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Find & Replace (Ctrl/Cmd+F)"
                    aria-label="Find and Replace"
                    on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        let next = !ctrl.find_open.get_untracked();
                        ctrl.find_open.set(next);
                        if next {
                            focus_element_by_id("typo-find-input".into(), true);
                        }
                    }
                >
                    {svg_search(15)}
                </button>

                <button
                    class=move || if ctrl.outline_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Document Outline"
                    aria-label="Toggle Outline"
                    on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        ctrl.outline_open.update(|v| *v = !*v);
                    }
                >
                    {svg_outline(15)}
                </button>

                <button
                    class=move || if ctrl.comments_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Comments"
                    aria-label="Toggle Comments"
                    on:click=move |ev: ev::MouseEvent| {
                        ev.stop_propagation();
                        ctrl.comments_open.update(|v| *v = !*v);
                    }
                >
                    {svg_comment(15)}
                    {move || {
                        let n = open_comment_count.get();
                        (n > 0).then(|| view! { <span class="typo-count-pill">{n}</span> })
                    }}
                </button>
            </HeaderActions>
        </IndependentAppHeader>
    }
    .into_any()
}

/// Sleek 38px Google Docs / Apple Pages WYSIWYG Formatting Toolbar.
/// Every formatting button prevents `mousedown` default so clicking never steals editor focus/selection!
#[component]
pub fn TypoFormatToolbar(ctrl: TypoController) -> AnyView {
    let keep_sel = move |ev: ev::MouseEvent| {
        ev.prevent_default();
    };

    view! {
        <div class="br-tool-bar typo-format-bar" on:click=move |ev: ev::MouseEvent| ev.stop_propagation()>
            // Group 1: Undo / Redo / Print
            <div class="br-tool-group">
                <button
                    class="br-tool-btn"
                    title="Undo (Ctrl/Cmd+Z)"
                    aria-label="Undo"
                    disabled=move || !ctrl.history.with(|h| h.can_undo())
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.undo()
                >{svg_undo(15)}</button>
                <button
                    class="br-tool-btn"
                    title="Redo (Ctrl/Cmd+Shift+Z)"
                    aria-label="Redo"
                    disabled=move || !ctrl.history.with(|h| h.can_redo())
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.redo()
                >{svg_redo(15)}</button>
                <button
                    class="br-tool-btn"
                    title="Print (Ctrl/Cmd+P)"
                    aria-label="Print"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.print_document()
                >{svg_printer(15)}</button>
            </div>

            <span class="br-tool-sep"></span>

            // Group 2: Text Style, Font Family, Font Size
            <div class="br-tool-group">
                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::StyleMenu { "br-tool-btn typo-tb-dropdown active" } else { "br-tool-btn typo-tb-dropdown" }
                        title="Text style"
                        on:mousedown=keep_sel
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::StyleMenu)
                    >
                        <span class="typo-tb-label">
                            {move || block_kind_label(ctrl.active_formats.with(|f| f.block_kind))}
                        </span>
                        {svg_chevron_down(12)}
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::StyleMenu>
                        <StylePopover ctrl=ctrl />
                    </Show>
                </div>

                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::FontMenu { "br-tool-btn typo-tb-dropdown active" } else { "br-tool-btn typo-tb-dropdown" }
                        title="Font family"
                        on:mousedown=keep_sel
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::FontMenu)
                    >
                        <span class="typo-tb-label">
                            {move || ctrl.doc.with(|d| match d.font_family.as_str() {
                                "serif" => "Serif",
                                "mono" => "Mono",
                                _ => "Sans",
                            })}
                        </span>
                        {svg_chevron_down(12)}
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::FontMenu>
                        <FontPopover ctrl=ctrl />
                    </Show>
                </div>

                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::SizeMenu { "br-tool-btn typo-tb-size active" } else { "br-tool-btn typo-tb-size" }
                        title="Font size"
                        on:mousedown=keep_sel
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::SizeMenu)
                    >
                        <span>{move || ctrl.active_formats.with(|f| f.font_size.to_string())}</span>
                        {svg_chevron_down(11)}
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::SizeMenu>
                        <SizePopover ctrl=ctrl />
                    </Show>
                </div>
            </div>

            <span class="br-tool-sep"></span>

            // Group 3: Inline Rich-Text Styles (B, I, U, S, Inline Code)
            <div class="br-tool-group">
                <button
                    class=move || if ctrl.active_formats.with(|f| f.bold) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Bold (Ctrl/Cmd+B)"
                    aria-label="Bold"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.exec_inline_command("bold")
                ><strong class="typo-fmt-glyph">"B"</strong></button>
                <button
                    class=move || if ctrl.active_formats.with(|f| f.italic) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Italic (Ctrl/Cmd+I)"
                    aria-label="Italic"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.exec_inline_command("italic")
                ><em class="typo-fmt-glyph typo-fmt-italic">"I"</em></button>
                <button
                    class=move || if ctrl.active_formats.with(|f| f.underline) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Underline (Ctrl/Cmd+U)"
                    aria-label="Underline"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.exec_inline_command("underline")
                ><u class="typo-fmt-glyph">"U"</u></button>
                <button
                    class=move || if ctrl.active_formats.with(|f| f.strikethrough) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Strikethrough (Ctrl/Cmd+Shift+X)"
                    aria-label="Strikethrough"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.exec_inline_command("strikeThrough")
                ><s class="typo-fmt-glyph">"S"</s></button>
                <button
                    class=move || if ctrl.active_formats.with(|f| f.inline_code) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Inline code (Ctrl/Cmd+E)"
                    aria-label="Inline code"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.toggle_code_format()
                >{svg_code(15)}</button>
            </div>

            <span class="br-tool-sep"></span>

            // Group 4: Text Color & Highlight
            <div class="br-tool-group">
                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::TextColor { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Text color"
                        aria-label="Text color"
                        on:mousedown=keep_sel
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::TextColor)
                    >
                        <span class="typo-color-icon">
                            <span>"A"</span>
                            <span class="typo-color-bar"></span>
                        </span>
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::TextColor>
                        <TextColorPopover ctrl=ctrl />
                    </Show>
                </div>

                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::Highlight { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Highlight color"
                        aria-label="Highlight color"
                        on:mousedown=keep_sel
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::Highlight)
                    >
                        {svg_highlighter(14)}
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::Highlight>
                        <HighlightPopover ctrl=ctrl />
                    </Show>
                </div>
            </div>

            <span class="br-tool-sep"></span>

            // Group 5: Alignment
            <div class="br-tool-group">
                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::AlignMenu { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Alignment"
                        aria-label="Text alignment"
                        on:mousedown=keep_sel
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::AlignMenu)
                    >
                        {move || ctrl.active_formats.with(|f| match f.align.as_str() {
                            "center" => svg_align_center(15),
                            "right" => svg_align_right(15),
                            "justify" => svg_align_justify(15),
                            _ => svg_align_left(15),
                        })}
                        {svg_chevron_down(11)}
                    </button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::AlignMenu>
                        <AlignPopover ctrl=ctrl />
                    </Show>
                </div>
            </div>

            <span class="br-tool-sep"></span>

            // Group 6: Lists & Indentation
            <div class="br-tool-group">
                <button
                    class=move || if ctrl.active_formats.with(|f| f.block_kind == BlockKind::BulletList) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Bulleted list"
                    aria-label="Bulleted list"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.set_active_block_kind(BlockKind::BulletList, true)
                >{svg_list_bullet(15)}</button>
                <button
                    class=move || if ctrl.active_formats.with(|f| f.block_kind == BlockKind::NumberedList) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Numbered list"
                    aria-label="Numbered list"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.set_active_block_kind(BlockKind::NumberedList, true)
                >{svg_list_number(15)}</button>
                <button
                    class=move || if ctrl.active_formats.with(|f| f.block_kind == BlockKind::Checklist) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Checklist"
                    aria-label="Checklist"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.set_active_block_kind(BlockKind::Checklist, true)
                >{svg_check_square(15)}</button>
                <button
                    class="br-tool-btn"
                    title="Decrease indent (Shift+Tab)"
                    aria-label="Decrease indent"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.adjust_active_indent(false)
                >{svg_outdent(15)}</button>
                <button
                    class="br-tool-btn"
                    title="Increase indent (Tab)"
                    aria-label="Increase indent"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.adjust_active_indent(true)
                >{svg_indent(15)}</button>
            </div>

            <span class="br-tool-sep"></span>

            // Group 7: Insert Link, Table, Image, Divider, Callout
            <div class="br-tool-group">
                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::Link || ctrl.active_formats.with(|f| f.in_link) { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Insert link (Ctrl/Cmd+K with selection)"
                        aria-label="Insert link"
                        on:mousedown=keep_sel
                        on:click=move |_| {
                            if ctrl.active_popover.get_untracked() == ActivePopover::Link {
                                ctrl.active_popover.set(ActivePopover::None);
                            } else {
                                ctrl.open_link_popover();
                            }
                        }
                    >{svg_link(15)}</button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::Link>
                        <LinkPopover ctrl=ctrl />
                    </Show>
                </div>

                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::TableInsert { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Insert table"
                        aria-label="Insert table"
                        on:mousedown=keep_sel
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::TableInsert)
                    >{svg_table(15)}</button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::TableInsert>
                        <TableInsertPopover ctrl=ctrl />
                    </Show>
                </div>

                <div class="br-popover-anchor">
                    <button
                        class=move || if ctrl.active_popover.get() == ActivePopover::ImageInsert { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Insert image"
                        aria-label="Insert image"
                        on:mousedown=keep_sel
                        on:click=move |_| toggle_popover(ctrl, ActivePopover::ImageInsert)
                    >{svg_image(15)}</button>
                    <Show when=move || ctrl.active_popover.get() == ActivePopover::ImageInsert>
                        <ImageInsertPopover ctrl=ctrl />
                    </Show>
                </div>

                <button
                    class="br-tool-btn"
                    title="Insert horizontal divider"
                    aria-label="Insert divider"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.insert_divider_block()
                >{svg_divider(15)}</button>

                <button
                    class=move || if ctrl.active_formats.with(|f| f.block_kind == BlockKind::Callout) { "br-tool-btn active" } else { "br-tool-btn" }
                    title="Callout box"
                    aria-label="Callout box"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.set_active_block_kind(BlockKind::Callout, true)
                >{svg_bulb(15)}</button>
            </div>

            // Right-aligned Page / Pageless Segmented Control
            <div class="typo-tb-spacer"></div>

            <div class="br-segmented typo-page-toggle" role="group" aria-label="Document view mode">
                <button
                    class=move || if ctrl.doc.with(|d| d.page_mode) { "br-segmented-btn active" } else { "br-segmented-btn" }
                    title="US-Letter paper sheet view"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.set_page_mode(true)
                >"Page"</button>
                <button
                    class=move || if ctrl.doc.with(|d| !d.page_mode) { "br-segmented-btn active" } else { "br-segmented-btn" }
                    title="Full-width pageless view"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.set_page_mode(false)
                >"Pageless"</button>
            </div>
        </div>
    }
    .into_any()
}

// ============================================================================
// Header Menus: File, History, Share/Export
// ============================================================================

#[component]
fn FileMenuPopover(ctrl: TypoController) -> AnyView {
    view! {
        <div class="br-popover br-menu br-menu-right typo-menu-wide">
            <button
                class="br-menu-item"
                on:click=move |_| {
                    ctrl.active_popover.set(ActivePopover::None);
                    ctrl.ctx.create_blank_file_for_app(AppId::Typo);
                }
            >
                <span class="br-menu-item-left">
                    {svg_file_plus(14)}
                    <span>"New Blank Document"</span>
                </span>
            </button>
            <button
                class="br-menu-item"
                on:click=move |_| {
                    ctrl.active_popover.set(ActivePopover::None);
                    trigger_import_click();
                }
            >
                <span class="br-menu-item-left">
                    {svg_upload(14)}
                    <span>"Import .md / .txt / .html"</span>
                </span>
            </button>

            <div class="br-menu-sep"></div>
            <div class="br-menu-label">"Templates"</div>
            {DocTemplateKind::ALL.into_iter().map(|kind| {
                view! {
                    <button
                        class="br-menu-item"
                        on:click=move |_| ctrl.apply_template(kind, true)
                    >
                        <span class="br-menu-item-left">
                            {svg_doc(14)}
                            <span>{kind.name()}</span>
                        </span>
                    </button>
                }
            }).collect_view()}
            <button
                class="br-menu-item"
                on:click=move |_| {
                    ctrl.active_popover.set(ActivePopover::None);
                    ctrl.ctx.load_sample_for_app(AppId::Typo);
                }
            >
                <span class="br-menu-item-left">
                    {svg_doc(14)}
                    <span>"Load Sample Document"</span>
                </span>
            </button>

            <div class="br-menu-sep"></div>
            <div class="br-menu-label">"Documents"</div>
            <div class="typo-menu-scroll">
                {move || {
                    let files = ctrl.ctx.files_for_app(AppId::Typo);
                    let active_fid = ctrl.current_file_id.get();
                    files.into_iter().map(|f| {
                        let fid = f.id.clone();
                        let is_cur = active_fid.as_deref() == Some(fid.as_str());
                        let label = f.display_name();
                        view! {
                            <button
                                class=if is_cur { "br-menu-item typo-menu-active" } else { "br-menu-item" }
                                on:click=move |_| {
                                    ctrl.active_popover.set(ActivePopover::None);
                                    ctrl.ctx.open_file(&fid);
                                }
                            >
                                <span class="br-menu-item-left">
                                    {svg_doc(13)}
                                    <span class="typo-truncate">{label}</span>
                                </span>
                                {is_cur.then(|| view! { <span class="br-menu-shortcut">"Open"</span> })}
                            </button>
                        }
                    }).collect_view()
                }}
            </div>

            <div class="br-menu-sep"></div>
            <button
                class="br-menu-item"
                on:click=move |_| {
                    ctrl.active_popover.set(ActivePopover::None);
                    ctrl.save_snapshot(None);
                }
            >
                <span class="br-menu-item-left">
                    {svg_clock(14)}
                    <span>"Save Version Snapshot"</span>
                </span>
                <span class="br-menu-shortcut">"⌘S"</span>
            </button>
            <button
                class="br-menu-item"
                on:click=move |_| ctrl.print_document()
            >
                <span class="br-menu-item-left">
                    {svg_printer(14)}
                    <span>"Print"</span>
                </span>
                <span class="br-menu-shortcut">"⌘P"</span>
            </button>
        </div>
    }
    .into_any()
}

#[component]
fn ShareMenuPopover(ctrl: TypoController) -> AnyView {
    view! {
        <div class="br-popover br-menu br-menu-right typo-menu-wide">
            <div class="br-menu-label">"PDF & Print"</div>
            <button class="br-menu-item" on:click=move |_| ctrl.export_to_squint()>
                <span class="br-menu-item-left">
                    {svg_doc(14)}
                    <span>"Export PDF & Open in Squint"</span>
                </span>
            </button>
            <button class="br-menu-item" on:click=move |_| ctrl.download_pdf()>
                <span class="br-menu-item-left">
                    {svg_download(14)}
                    <span>"Download PDF (.pdf)"</span>
                </span>
            </button>
            <button class="br-menu-item" on:click=move |_| ctrl.print_document()>
                <span class="br-menu-item-left">
                    {svg_printer(14)}
                    <span>"Print Page"</span>
                </span>
            </button>

            <div class="br-menu-sep"></div>
            <div class="br-menu-label">"Document Formats"</div>
            <button class="br-menu-item" on:click=move |_| ctrl.export_html()>
                <span class="br-menu-item-left">
                    {svg_code(14)}
                    <span>"Export Styled HTML (.html)"</span>
                </span>
            </button>
            <button class="br-menu-item" on:click=move |_| ctrl.export_markdown()>
                <span class="br-menu-item-left">
                    {svg_download(14)}
                    <span>"Export Markdown (.md)"</span>
                </span>
            </button>
            <button class="br-menu-item" on:click=move |_| ctrl.copy_markdown()>
                <span class="br-menu-item-left">
                    {svg_copy(14)}
                    <span>"Copy as Markdown"</span>
                </span>
            </button>

            <div class="br-menu-sep"></div>
            <div class="br-menu-label">"Send to Suite"</div>
            <button class="br-menu-item" on:click=move |_| ctrl.send_to_slideways()>
                <span class="br-menu-item-left">
                    {svg_slides(14)}
                    <span>"Convert to Slideways Deck"</span>
                </span>
            </button>
            <button class="br-menu-item" on:click=move |_| ctrl.send_table_to_cellmate(None)>
                <span class="br-menu-item-left">
                    {svg_table(14)}
                    <span>"Open Table in Cellmate"</span>
                </span>
            </button>
        </div>
    }
    .into_any()
}

#[component]
fn HistoryMenuPopover(ctrl: TypoController) -> AnyView {
    let label_input = RwSignal::new(String::new());

    let versions = move || -> Vec<FileVersionSnapshot> {
        let Some(fid) = ctrl.current_file_id.get() else {
            return Vec::new();
        };
        ctrl.ctx.drive.with(|d| {
            d.get_file(&fid)
                .map(|f| {
                    let mut v = f.versions.clone();
                    v.reverse();
                    v
                })
                .unwrap_or_default()
        })
    };

    view! {
        <div class="br-popover br-menu br-menu-right typo-popover-panel">
            <div class="br-menu-label">"Version History"</div>
            <div class="typo-pop-form-row">
                <input
                    class="typo-pop-input typo-local-input"
                    placeholder="Snapshot label..."
                    prop:value=move || label_input.get()
                    on:input=move |ev| label_input.set(event_target_value(&ev))
                    on:keydown=move |ev: web_sys::KeyboardEvent| {
                        if ev.key() == "Enter" {
                            let lbl = label_input.get_untracked();
                            label_input.set(String::new());
                            ctrl.save_snapshot(Some(lbl));
                        }
                    }
                />
                <button
                    class="typo-pop-primary"
                    on:click=move |_| {
                        let lbl = label_input.get_untracked();
                        label_input.set(String::new());
                        ctrl.save_snapshot(Some(lbl));
                    }
                >"Save"</button>
            </div>
            <div class="br-menu-sep"></div>
            <div class="typo-menu-scroll">
                {move || {
                    let list = versions();
                    if list.is_empty() {
                        view! {
                            <div class="typo-pop-empty">
                                "No saved snapshots yet. Press Ctrl+S to capture a version."
                            </div>
                        }.into_any()
                    } else {
                        list.into_iter().map(|ver| {
                            let ver_id = ver.id.clone();
                            let ver_label = ver.label.clone();
                            let meta = format!(
                                "{} · {}",
                                ver.timestamp.chars().take(16).collect::<String>().replace('T', " "),
                                format_bytes(ver.size_bytes)
                            );
                            view! {
                                <div class="typo-version-row">
                                    <div class="typo-version-meta">
                                        <span class="typo-version-title">{ver.label}</span>
                                        <span class="typo-version-sub">{meta}</span>
                                    </div>
                                    <button
                                        class="typo-subtle-btn"
                                        on:click=move |_| {
                                            if let Some(fid) = ctrl.current_file_id.get_untracked() {
                                                let before = ctrl.doc.get_untracked();
                                                ctrl.history.update(|h| h.push(before));
                                                let mut err_opt = None;
                                                ctrl.ctx.update_drive(|d| {
                                                    if let Err(e) = d.restore_version(&fid, &ver_id) {
                                                        err_opt = Some(e);
                                                    }
                                                });
                                                if let Some(e) = err_opt {
                                                    ctrl.ctx.toast_error(&e);
                                                } else {
                                                    ctrl.active_popover.set(ActivePopover::None);
                                                    ctrl.ctx.toast_info("Version restored", ver_label.clone());
                                                }
                                            }
                                        }
                                    >"Restore"</button>
                                </div>
                            }
                        }).collect_view().into_any()
                    }
                }}
            </div>
        </div>
    }
    .into_any()
}

// ============================================================================
// Formatting Toolbar Popovers
// ============================================================================

#[component]
fn StylePopover(ctrl: TypoController) -> AnyView {
    let keep_sel = move |ev: ev::MouseEvent| ev.prevent_default();
    let options = [
        (BlockKind::Paragraph, "Normal text", "typo-style-opt-p"),
        (BlockKind::Heading1, "Heading 1", "typo-style-opt-h1"),
        (BlockKind::Heading2, "Heading 2", "typo-style-opt-h2"),
        (BlockKind::Heading3, "Heading 3", "typo-style-opt-h3"),
        (BlockKind::Quote, "Quote", "typo-style-opt-quote"),
        (BlockKind::Callout, "Callout", "typo-style-opt-callout"),
        (BlockKind::Code, "Code block", "typo-style-opt-code"),
    ];

    view! {
        <div class="br-popover br-menu">
            {options.into_iter().map(|(kind, label, cls)| {
                view! {
                    <button
                        class=move || {
                            if ctrl.active_formats.with(|f| f.block_kind == kind) {
                                "br-menu-item typo-menu-active"
                            } else {
                                "br-menu-item"
                            }
                        }
                        on:mousedown=keep_sel
                        on:click=move |_| ctrl.set_active_block_kind(kind, false)
                    >
                        <span class=cls>{label}</span>
                    </button>
                }
            }).collect_view()}
        </div>
    }
    .into_any()
}

#[component]
fn FontPopover(ctrl: TypoController) -> AnyView {
    let keep_sel = move |ev: ev::MouseEvent| ev.prevent_default();
    let fonts = [
        ("sans", "Sans", "Inter", "var(--font-sans)"),
        ("serif", "Serif", "Source Serif 4", "var(--font-serif)"),
        ("mono", "Mono", "JetBrains Mono", "var(--font-mono)"),
    ];
    view! {
        <div class="br-popover br-menu">
            {fonts.into_iter().map(|(key, label, sub, stack)| {
                view! {
                    <button
                        class=move || {
                            if ctrl.doc.with(|d| d.font_family == key || (key == "sans" && d.font_family.is_empty())) {
                                "br-menu-item typo-menu-active"
                            } else {
                                "br-menu-item"
                            }
                        }
                        on:mousedown=keep_sel
                        on:click=move |_| ctrl.set_font_family(key)
                    >
                        <span style=format!("font-family:{stack};font-weight:500;")>{label}</span>
                        <span class="br-menu-shortcut">{sub}</span>
                    </button>
                }
            }).collect_view()}
        </div>
    }
    .into_any()
}

#[component]
fn SizePopover(ctrl: TypoController) -> AnyView {
    let keep_sel = move |ev: ev::MouseEvent| ev.prevent_default();
    view! {
        <div class="br-popover br-menu typo-size-menu">
            {FONT_SIZES.iter().copied().map(|px| {
                view! {
                    <button
                        class=move || {
                            if ctrl.active_formats.with(|f| f.font_size == px) {
                                "br-menu-item typo-menu-active"
                            } else {
                                "br-menu-item"
                            }
                        }
                        on:mousedown=keep_sel
                        on:click=move |_| ctrl.set_inline_font_size(px)
                    >
                        <span>{format!("{px}")}</span>
                    </button>
                }
            }).collect_view()}
        </div>
    }
    .into_any()
}

#[component]
fn TextColorPopover(ctrl: TypoController) -> AnyView {
    let keep_sel = move |ev: ev::MouseEvent| ev.prevent_default();
    view! {
        <div class="br-popover typo-palette-popover">
            <div class="br-menu-label">"Text color"</div>
            <div class="typo-swatch-grid">
                <button
                    class="typo-swatch-btn typo-swatch-reset"
                    title="Default text color"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.set_text_color(None)
                >"A"</button>
                {TEXT_COLOR_PALETTE.iter().copied().map(|(name, hex)| {
                    view! {
                        <button
                            class="typo-swatch-btn"
                            title=name
                            style=format!("color:{hex};")
                            on:mousedown=keep_sel
                            on:click=move |_| ctrl.set_text_color(Some(hex))
                        >"A"</button>
                    }
                }).collect_view()}
            </div>
        </div>
    }
    .into_any()
}

#[component]
fn HighlightPopover(ctrl: TypoController) -> AnyView {
    let keep_sel = move |ev: ev::MouseEvent| ev.prevent_default();
    view! {
        <div class="br-popover typo-palette-popover">
            <div class="br-menu-label">"Highlight"</div>
            <div class="typo-swatch-grid">
                <button
                    class="typo-swatch-btn typo-swatch-none"
                    title="No highlight"
                    on:mousedown=keep_sel
                    on:click=move |_| ctrl.set_highlight_color(None)
                >"∅"</button>
                {HIGHLIGHT_PALETTE.iter().copied().map(|(name, rgba, preview)| {
                    view! {
                        <button
                            class="typo-swatch-btn"
                            title=name
                            style=format!("background:{preview};color:#1D1D1F;")
                            on:mousedown=keep_sel
                            on:click=move |_| ctrl.set_highlight_color(Some(rgba))
                        >"A"</button>
                    }
                }).collect_view()}
            </div>
        </div>
    }
    .into_any()
}

#[component]
fn AlignPopover(ctrl: TypoController) -> AnyView {
    let keep_sel = move |ev: ev::MouseEvent| ev.prevent_default();
    view! {
        <div class="br-popover br-menu typo-align-menu">
            <button
                class=move || if ctrl.active_formats.with(|f| f.align == "left") { "br-menu-item typo-menu-active" } else { "br-menu-item" }
                on:mousedown=keep_sel
                on:click=move |_| ctrl.set_active_block_align("left")
            >
                <span class="br-menu-item-left">{svg_align_left(14)}<span>"Left"</span></span>
            </button>
            <button
                class=move || if ctrl.active_formats.with(|f| f.align == "center") { "br-menu-item typo-menu-active" } else { "br-menu-item" }
                on:mousedown=keep_sel
                on:click=move |_| ctrl.set_active_block_align("center")
            >
                <span class="br-menu-item-left">{svg_align_center(14)}<span>"Center"</span></span>
            </button>
            <button
                class=move || if ctrl.active_formats.with(|f| f.align == "right") { "br-menu-item typo-menu-active" } else { "br-menu-item" }
                on:mousedown=keep_sel
                on:click=move |_| ctrl.set_active_block_align("right")
            >
                <span class="br-menu-item-left">{svg_align_right(14)}<span>"Right"</span></span>
            </button>
            <button
                class=move || if ctrl.active_formats.with(|f| f.align == "justify") { "br-menu-item typo-menu-active" } else { "br-menu-item" }
                on:mousedown=keep_sel
                on:click=move |_| ctrl.set_active_block_align("justify")
            >
                <span class="br-menu-item-left">{svg_align_justify(14)}<span>"Justify"</span></span>
            </button>
        </div>
    }
    .into_any()
}

#[component]
fn LinkPopover(ctrl: TypoController) -> AnyView {
    let initial_url = ctrl.active_formats.with_untracked(|f| f.link_href.clone());
    let has_existing = !initial_url.is_empty();
    let url_input = RwSignal::new(initial_url);
    let label_input = RwSignal::new(crate::rich_dom::selected_text_string());

    Effect::new(move |_| {
        focus_element_by_id("typo-link-url-input".into(), true);
    });

    view! {
        <div class="br-popover typo-popover-panel">
            <div class="br-menu-label">"Insert Link"</div>
            <div class="typo-pop-stack">
                <input
                    id="typo-link-url-input"
                    class="typo-pop-input typo-local-input"
                    placeholder="https://example.com"
                    prop:value=move || url_input.get()
                    on:input=move |ev| url_input.set(event_target_value(&ev))
                    on:keydown=move |ev: web_sys::KeyboardEvent| {
                        if ev.key() == "Enter" {
                            ev.prevent_default();
                            ctrl.apply_saved_link(&url_input.get_untracked(), &label_input.get_untracked());
                        } else if ev.key() == "Escape" {
                            ctrl.active_popover.set(ActivePopover::None);
                        }
                    }
                />
                <input
                    class="typo-pop-input typo-local-input"
                    placeholder="Display text (optional)"
                    prop:value=move || label_input.get()
                    on:input=move |ev| label_input.set(event_target_value(&ev))
                    on:keydown=move |ev: web_sys::KeyboardEvent| {
                        if ev.key() == "Enter" {
                            ev.prevent_default();
                            ctrl.apply_saved_link(&url_input.get_untracked(), &label_input.get_untracked());
                        }
                    }
                />
                <div class="typo-pop-actions">
                    {has_existing.then(|| view! {
                        <button
                            class="typo-subtle-btn danger"
                            on:click=move |_| ctrl.remove_saved_link()
                        >"Remove"</button>
                    })}
                    <button
                        class="typo-pop-primary"
                        on:click=move |_| ctrl.apply_saved_link(&url_input.get_untracked(), &label_input.get_untracked())
                    >"Apply"</button>
                </div>
            </div>
        </div>
    }
    .into_any()
}

#[component]
fn TableInsertPopover(ctrl: TypoController) -> AnyView {
    let hover_dims = RwSignal::new((3usize, 3usize));
    let custom_rows = RwSignal::new("3".to_string());
    let custom_cols = RwSignal::new("3".to_string());

    view! {
        <div class="br-popover typo-popover-panel typo-table-picker">
            <div class="typo-table-picker-head">
                <span class="br-menu-label" style="padding:0;">"Insert Table"</span>
                <span class="typo-picker-dims">
                    {move || {
                        let (r, c) = hover_dims.get();
                        format!("{r} × {c}")
                    }}
                </span>
            </div>
            <div class="typo-grid-matrix">
                {(1..=6usize).map(|r| {
                    (1..=6usize).map(move |c| {
                        let is_lit = move || {
                            let (hr, hc) = hover_dims.get();
                            r <= hr && c <= hc
                        };
                        view! {
                            <button
                                class=move || if is_lit() { "typo-grid-cell lit" } else { "typo-grid-cell" }
                                title=format!("{r} × {c} table")
                                on:mouseenter=move |_| {
                                    hover_dims.set((r, c));
                                    custom_rows.set(r.to_string());
                                    custom_cols.set(c.to_string());
                                }
                                on:click=move |_| ctrl.insert_table(r.max(2), c)
                            />
                        }
                    }).collect_view()
                }).collect_view()}
            </div>
            <div class="br-menu-sep"></div>
            <div class="typo-pop-form-row">
                <input
                    class="typo-pop-input typo-pop-num typo-local-input"
                    type="number"
                    min="2"
                    max="12"
                    aria-label="Rows"
                    prop:value=move || custom_rows.get()
                    on:input=move |ev| custom_rows.set(event_target_value(&ev))
                />
                <span class="typo-picker-x">"×"</span>
                <input
                    class="typo-pop-input typo-pop-num typo-local-input"
                    type="number"
                    min="1"
                    max="8"
                    aria-label="Columns"
                    prop:value=move || custom_cols.get()
                    on:input=move |ev| custom_cols.set(event_target_value(&ev))
                />
                <button
                    class="typo-pop-primary"
                    on:click=move |_| {
                        let r = custom_rows.get_untracked().parse::<usize>().unwrap_or(3);
                        let c = custom_cols.get_untracked().parse::<usize>().unwrap_or(3);
                        ctrl.insert_table(r, c);
                    }
                >"Insert"</button>
            </div>
        </div>
    }
    .into_any()
}

#[component]
fn ImageInsertPopover(ctrl: TypoController) -> AnyView {
    let url_input = RwSignal::new(String::new());
    let caption_input = RwSignal::new(String::new());

    view! {
        <div class="br-popover typo-popover-panel">
            <div class="br-menu-label">"Insert Image"</div>
            <div class="typo-pop-stack">
                <button
                    class="typo-upload-btn"
                    on:click=move |_| {
                        ctrl.image_upload_target.set(None);
                        ctrl.active_popover.set(ActivePopover::None);
                        trigger_image_file_input();
                    }
                >
                    {svg_upload(14)}
                    <span>"Upload from device..."</span>
                </button>
                <div class="br-menu-sep"></div>
                <input
                    class="typo-pop-input typo-local-input"
                    placeholder="Or paste image URL (https://...)"
                    prop:value=move || url_input.get()
                    on:input=move |ev| url_input.set(event_target_value(&ev))
                    on:keydown=move |ev: web_sys::KeyboardEvent| {
                        if ev.key() == "Enter" {
                            ev.prevent_default();
                            ctrl.insert_or_update_image(None, caption_input.get_untracked(), url_input.get_untracked());
                        }
                    }
                />
                <input
                    class="typo-pop-input typo-local-input"
                    placeholder="Caption (optional)"
                    prop:value=move || caption_input.get()
                    on:input=move |ev| caption_input.set(event_target_value(&ev))
                />
                <div class="typo-pop-actions">
                    <button
                        class="typo-pop-primary"
                        on:click=move |_| {
                            let u = url_input.get_untracked();
                            if u.trim().is_empty() {
                                ctrl.ctx.toast_info("Image URL required", "Paste a URL or upload a file");
                                return;
                            }
                            ctrl.insert_or_update_image(None, caption_input.get_untracked(), u);
                        }
                    >"Insert"</button>
                </div>
            </div>
        </div>
    }
    .into_any()
}
