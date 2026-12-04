use boredroom_core::{BlockKind, TypoDoc};
use boredroom_pdf::{generate_document_pdf, PdfDocBlock};

use crate::markdown::{numbered_list_index, parse_image_block, strip_inline_markdown};
use crate::rich_dom::{block_clean_plain_text, html_to_plain_text};

/// Convert a `TypoDoc` into a real, multi-page, spec-compliant PDF 1.4 byte stream
/// via `boredroom-pdf`, cleanly stripping any rich HTML tags or inline Markdown.
pub fn export_typo_pdf(doc: &TypoDoc) -> Vec<u8> {
    let title = if doc.title.trim().is_empty() {
        "Untitled document"
    } else {
        doc.title.trim()
    };
    let subtitle = doc.subtitle.trim();

    let mut pdf_blocks: Vec<PdfDocBlock> = Vec::with_capacity(doc.blocks.len());

    for (idx, block) in doc.blocks.iter().enumerate() {
        match block.kind {
            BlockKind::Heading1 => {
                pdf_blocks.push(PdfDocBlock::Heading {
                    level: 1,
                    text: block_clean_plain_text(block),
                });
            }
            BlockKind::Heading2 => {
                pdf_blocks.push(PdfDocBlock::Heading {
                    level: 2,
                    text: block_clean_plain_text(block),
                });
            }
            BlockKind::Heading3 => {
                pdf_blocks.push(PdfDocBlock::Heading {
                    level: 3,
                    text: block_clean_plain_text(block),
                });
            }
            BlockKind::Paragraph => {
                if let Some((alt, url)) = parse_image_block(&block.text) {
                    let caption = if alt.trim().is_empty() {
                        "Embedded Image".to_string()
                    } else {
                        alt
                    };
                    let url_preview = if url.starts_with("data:") {
                        "Embedded image".to_string()
                    } else {
                        url
                    };
                    pdf_blocks.push(PdfDocBlock::Callout {
                        label: "IMAGE".into(),
                        title: caption,
                        body: url_preview,
                    });
                } else {
                    let cleaned = block_clean_plain_text(block);
                    if !cleaned.trim().is_empty() {
                        pdf_blocks.push(PdfDocBlock::Paragraph(cleaned));
                    }
                }
            }
            BlockKind::BulletList => {
                pdf_blocks.push(PdfDocBlock::BulletItem(block_clean_plain_text(block)));
            }
            BlockKind::NumberedList => {
                let index = numbered_list_index(&doc.blocks, idx);
                pdf_blocks.push(PdfDocBlock::NumberedItem {
                    index,
                    text: block_clean_plain_text(block),
                });
            }
            BlockKind::Checklist => {
                pdf_blocks.push(PdfDocBlock::CheckItem {
                    checked: block.checked,
                    text: block_clean_plain_text(block),
                });
            }
            BlockKind::Quote => {
                pdf_blocks.push(PdfDocBlock::Quote(block_clean_plain_text(block)));
            }
            BlockKind::Callout => {
                let label = match block.callout_icon.as_deref() {
                    Some("⚠️") => "WARNING",
                    Some("✅") => "DONE",
                    Some("📌") => "PINNED",
                    Some("🔥") => "HIGHLIGHT",
                    Some("📈") => "SUMMARY",
                    _ => "NOTE",
                };
                pdf_blocks.push(PdfDocBlock::Callout {
                    label: label.into(),
                    title: "Note".into(),
                    body: block_clean_plain_text(block),
                });
            }
            BlockKind::Code => {
                pdf_blocks.push(PdfDocBlock::CodeBlock(block.text.clone()));
            }
            BlockKind::Divider => {
                pdf_blocks.push(PdfDocBlock::Divider);
            }
            BlockKind::Table => {
                if let Some((headers, rows)) = block.table_rows.split_first() {
                    let clean_headers = headers
                        .iter()
                        .map(|h| strip_inline_markdown(&html_to_plain_text(h)))
                        .collect();
                    let clean_rows = rows
                        .iter()
                        .map(|r| {
                            r.iter()
                                .map(|c| strip_inline_markdown(&html_to_plain_text(c)))
                                .collect()
                        })
                        .collect();
                    pdf_blocks.push(PdfDocBlock::Table {
                        headers: clean_headers,
                        rows: clean_rows,
                    });
                }
            }
        }
    }

    generate_document_pdf(title, subtitle, &pdf_blocks)
}
