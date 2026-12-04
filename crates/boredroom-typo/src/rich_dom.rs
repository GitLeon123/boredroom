use boredroom_core::{new_id, now_iso, BlockKind, DocBlock, TypoDoc};

use crate::markdown::{
    escape_html, is_safe_url, parse_image_block, render_inline_markdown_html, strip_indent,
};

/// Curated Apple / Notion 8-color ink palette for WYSIWYG text color.
pub const TEXT_COLOR_PALETTE: &[(&str, &str)] = &[
    ("Slate", "#6B7280"),
    ("Brown", "#9A5B37"),
    ("Amber", "#D97706"),
    ("Green", "#15803D"),
    ("Blue", "#0071E3"),
    ("Purple", "#7C3AED"),
    ("Red", "#DC2626"),
    ("Pink", "#DB2777"),
];

/// Curated 6 soft pastel highlighters readable in both Light & Dark themes.
pub const HIGHLIGHT_PALETTE: &[(&str, &str, &str)] = &[
    ("Yellow", "rgba(253, 224, 71, 0.42)", "#FEF08A"),
    ("Green", "rgba(134, 239, 172, 0.36)", "#BBF7D0"),
    ("Blue", "rgba(147, 197, 253, 0.36)", "#BFDBFE"),
    ("Purple", "rgba(216, 180, 254, 0.38)", "#E9D5FF"),
    ("Pink", "rgba(249, 168, 212, 0.36)", "#FBCFE8"),
    ("Peach", "rgba(253, 186, 116, 0.38)", "#FED7AA"),
];

/// Standard WYSIWYG font size choices (in px).
pub const FONT_SIZES: &[u8] = &[11, 12, 14, 15, 16, 18, 20, 24, 30, 36];

/// Live formatting state reflected in the 38px toolbar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveFormats {
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub strikethrough: bool,
    pub inline_code: bool,
    pub in_link: bool,
    pub link_href: String,
    pub font_size: u8,
    pub text_color: String,
    pub highlight: String,
    pub block_kind: BlockKind,
    pub align: String,
}

impl Default for ActiveFormats {
    fn default() -> Self {
        Self {
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            inline_code: false,
            in_link: false,
            link_href: String::new(),
            font_size: 15,
            text_color: String::new(),
            highlight: String::new(),
            block_kind: BlockKind::Paragraph,
            align: "left".into(),
        }
    }
}

/// Default base font size (px) for each block kind.
pub fn default_font_size_for_kind(kind: BlockKind) -> u8 {
    match kind {
        BlockKind::Heading1 => 28,
        BlockKind::Heading2 => 21,
        BlockKind::Heading3 => 17,
        BlockKind::Code => 13,
        _ => 15,
    }
}

/// Decode common HTML entities back to plain UTF-8 characters.
pub fn decode_html_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'&' {
            if let Some(semi) = input[i..].find(';') {
                if semi <= 12 {
                    let entity = &input[i + 1..i + semi];
                    let decoded = match entity {
                        "amp" => Some('&'),
                        "lt" => Some('<'),
                        "gt" => Some('>'),
                        "quot" => Some('"'),
                        "apos" | "#39" | "#x27" => Some('\''),
                        "nbsp" => Some(' '),
                        "mdash" => Some('—'),
                        "ndash" => Some('–'),
                        "bull" => Some('•'),
                        _ => {
                            if let Some(hex) = entity
                                .strip_prefix("#x")
                                .or_else(|| entity.strip_prefix("#X"))
                            {
                                u32::from_str_radix(hex, 16).ok().and_then(char::from_u32)
                            } else if let Some(dec) = entity.strip_prefix('#') {
                                dec.parse::<u32>().ok().and_then(char::from_u32)
                            } else {
                                None
                            }
                        }
                    };
                    if let Some(ch) = decoded {
                        out.push(ch);
                        i += semi + 1;
                        continue;
                    }
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Strip HTML tags cleanly into plain text (preserving `<br>` as `\n` and decoding entities).
pub fn html_to_plain_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut i = 0;
    let bytes = html.as_bytes();
    let mut skip_depth: usize = 0;

    while i < bytes.len() {
        if bytes[i] == b'<' {
            if let Some(close_rel) = html[i..].find('>') {
                let tag_raw = &html[i + 1..i + close_rel];
                let tag_trim = tag_raw.trim();
                let is_closing = tag_trim.starts_with('/');
                let name = tag_trim
                    .trim_start_matches('/')
                    .split(|c: char| c.is_whitespace() || c == '/')
                    .next()
                    .unwrap_or("")
                    .to_ascii_lowercase();

                if matches!(name.as_str(), "script" | "style") {
                    if is_closing {
                        skip_depth = skip_depth.saturating_sub(1);
                    } else if !tag_trim.ends_with('/') {
                        skip_depth += 1;
                    }
                } else if skip_depth == 0 {
                    if name == "br" || (is_closing && matches!(name.as_str(), "div" | "p")) {
                        if !out.ends_with('\n') && !out.is_empty() {
                            out.push('\n');
                        }
                    }
                }
                i += close_rel + 1;
                continue;
            }
        }

        if skip_depth == 0 {
            let ch = html[i..].chars().next().unwrap();
            out.push(ch);
            i += ch.len_utf8();
        } else {
            let ch = html[i..].chars().next().unwrap();
            i += ch.len_utf8();
        }
    }

    let decoded = decode_html_entities(&out).replace('\u{00a0}', " ");
    // Strip zero-width space markers used during caret styling
    let cleaned = decoded.replace('\u{200b}', "");
    // Browsers often place a single trailing <br> in contenteditable
    cleaned.trim_end_matches('\n').to_string()
}

/// Sanitize WYSIWYG inline HTML, allowing only safe formatting tags, safe links, and safe CSS styles.
pub fn sanitize_rich_html(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "<br>" || trimmed == "<br/>" || trimmed == "<br />" {
        return String::new();
    }

    let mut out = String::with_capacity(raw.len());
    let mut stack: Vec<&'static str> = Vec::new();
    let mut skip_tag: Option<String> = None;
    let bytes = raw.as_bytes();
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'<' {
            if let Some(close_rel) = raw[i..].find('>') {
                let inner = &raw[i + 1..i + close_rel];
                let inner_trim = inner.trim();
                let is_closing = inner_trim.starts_with('/');
                let is_self_closing = inner_trim.ends_with('/');
                let after_slash = inner_trim.trim_start_matches('/').trim_end_matches('/').trim();
                let mut parts = after_slash.splitn(2, |c: char| c.is_whitespace());
                let name = parts.next().unwrap_or("").to_ascii_lowercase();
                let attrs = parts.next().unwrap_or("");

                if let Some(ref skipping) = skip_tag {
                    if is_closing && name == *skipping {
                        skip_tag = None;
                    }
                    i += close_rel + 1;
                    continue;
                }

                if !is_closing && matches!(name.as_str(), "script" | "style" | "iframe" | "object")
                {
                    if !is_self_closing {
                        skip_tag = Some(name);
                    }
                    i += close_rel + 1;
                    continue;
                }

                if is_closing {
                    let mapped_close = match name.as_str() {
                        "b" | "strong" => Some("strong"),
                        "i" | "em" => Some("em"),
                        "u" => Some("u"),
                        "s" | "strike" | "del" => Some("s"),
                        "code" => Some("code"),
                        "mark" => Some("mark"),
                        "sub" => Some("sub"),
                        "sup" => Some("sup"),
                        "a" => Some("a"),
                        "span" | "font" => Some("span"),
                        _ => None,
                    };
                    if let Some(tag) = mapped_close {
                        if let Some(pos) = stack.iter().rposition(|&t| t == tag) {
                            while stack.len() > pos {
                                let popped = stack.pop().unwrap();
                                out.push_str("</");
                                out.push_str(popped);
                                out.push('>');
                            }
                        }
                    } else if matches!(name.as_str(), "div" | "p") && !out.is_empty() && !out.ends_with("<br>") {
                        out.push_str("<br>");
                    }
                } else {
                    match name.as_str() {
                        "br" => out.push_str("<br>"),
                        "b" | "strong" => {
                            out.push_str("<strong>");
                            stack.push("strong");
                        }
                        "i" | "em" => {
                            out.push_str("<em>");
                            stack.push("em");
                        }
                        "u" => {
                            out.push_str("<u>");
                            stack.push("u");
                        }
                        "s" | "strike" | "del" => {
                            out.push_str("<s>");
                            stack.push("s");
                        }
                        "code" => {
                            out.push_str("<code class=\"typo-inline-code\">");
                            stack.push("code");
                        }
                        "mark" => {
                            out.push_str("<mark>");
                            stack.push("mark");
                        }
                        "sub" => {
                            out.push_str("<sub>");
                            stack.push("sub");
                        }
                        "sup" => {
                            out.push_str("<sup>");
                            stack.push("sup");
                        }
                        "a" => {
                            if let Some(href) = extract_attr(attrs, "href") {
                                let clean_href = decode_html_entities(&href);
                                if is_safe_url(&clean_href) {
                                    out.push_str("<a class=\"typo-inline-link\" href=\"");
                                    out.push_str(&escape_html(clean_href.trim()));
                                    out.push_str("\" target=\"_blank\" rel=\"noopener noreferrer\">");
                                    stack.push("a");
                                }
                            }
                        }
                        "span" => {
                            if let Some(style) = extract_attr(attrs, "style") {
                                let safe_style = sanitize_inline_style(&decode_html_entities(&style));
                                if !safe_style.is_empty() {
                                    out.push_str("<span style=\"");
                                    out.push_str(&safe_style);
                                    out.push_str("\">");
                                    stack.push("span");
                                }
                            }
                        }
                        "font" => {
                            let mut css_parts = Vec::new();
                            if let Some(col) = extract_attr(attrs, "color") {
                                let clean = sanitize_css_value(&col);
                                if !clean.is_empty() {
                                    css_parts.push(format!("color:{clean}"));
                                }
                            }
                            if let Some(sz) = extract_attr(attrs, "size") {
                                let px = match sz.trim() {
                                    "1" => Some(11),
                                    "2" => Some(13),
                                    "3" => Some(15),
                                    "4" => Some(18),
                                    "5" => Some(24),
                                    "6" => Some(30),
                                    "7" => Some(36),
                                    _ => None,
                                };
                                if let Some(p) = px {
                                    css_parts.push(format!("font-size:{p}px"));
                                }
                            }
                            if let Some(style) = extract_attr(attrs, "style") {
                                let safe = sanitize_inline_style(&decode_html_entities(&style));
                                if !safe.is_empty() {
                                    css_parts.push(safe);
                                }
                            }
                            if !css_parts.is_empty() {
                                out.push_str("<span style=\"");
                                out.push_str(&css_parts.join(";"));
                                out.push_str("\">");
                                stack.push("span");
                            }
                        }
                        "div" | "p" => {
                            if !out.is_empty() && !out.ends_with("<br>") {
                                out.push_str("<br>");
                            }
                        }
                        _ => {}
                    }
                }
                i += close_rel + 1;
                continue;
            }
        }

        if skip_tag.is_none() {
            let ch = raw[i..].chars().next().unwrap();
            if ch != '\u{200b}' {
                out.push(ch);
            }
            i += ch.len_utf8();
        } else {
            let ch = raw[i..].chars().next().unwrap();
            i += ch.len_utf8();
        }
    }

    while let Some(popped) = stack.pop() {
        out.push_str("</");
        out.push_str(popped);
        out.push('>');
    }

    // Trim trailing lone <br> if empty content
    let plain = html_to_plain_text(&out);
    if plain.is_empty() {
        return String::new();
    }
    out
}

fn extract_attr(attrs: &str, attr_name: &str) -> Option<String> {
    let lower = attrs.to_ascii_lowercase();
    let needle = format!("{attr_name}=");
    let mut search_from = 0usize;
    while let Some(rel) = lower[search_from..].find(&needle) {
        let pos = search_from + rel;
        let boundary_ok = pos == 0
            || attrs[..pos]
                .chars()
                .next_back()
                .is_some_and(|c| c.is_whitespace());
        if !boundary_ok {
            search_from = pos + needle.len();
            continue;
        }
        let val_start = pos + needle.len();
        let rest = attrs[val_start..].trim_start();
        if let Some(after_q) = rest.strip_prefix('"') {
            let end = after_q.find('"')?;
            return Some(after_q[..end].to_string());
        } else if let Some(after_q) = rest.strip_prefix('\'') {
            let end = after_q.find('\'')?;
            return Some(after_q[..end].to_string());
        } else {
            let end = rest
                .find(|c: char| c.is_whitespace() || c == '>')
                .unwrap_or(rest.len());
            return Some(rest[..end].to_string());
        }
    }
    None
}

fn sanitize_css_value(raw: &str) -> String {
    let trimmed = raw.trim();
    let lower = trimmed.to_ascii_lowercase();
    if trimmed.is_empty()
        || lower.contains("url(")
        || lower.contains("expression(")
        || lower.contains("javascript:")
        || trimmed.contains(['<', '>', '"', '\'', ';', '{', '}'])
    {
        return String::new();
    }
    trimmed.to_string()
}

fn sanitize_inline_style(style: &str) -> String {
    let mut parts = Vec::new();
    for decl in style.split(';') {
        let Some((k_raw, v_raw)) = decl.split_once(':') else {
            continue;
        };
        let key = k_raw.trim().to_ascii_lowercase();
        let allowed = matches!(
            key.as_str(),
            "color"
                | "background-color"
                | "background"
                | "font-size"
                | "font-weight"
                | "font-style"
                | "text-decoration"
                | "text-decoration-line"
        );
        if !allowed {
            continue;
        }
        let val = sanitize_css_value(v_raw);
        if val.is_empty() || val.eq_ignore_ascii_case("transparent") || val == "rgba(0, 0, 0, 0)" {
            continue;
        }
        parts.push(format!("{key}:{val}"));
    }
    parts.join(";")
}

/// Convert rich inline HTML back into clean GitHub-Flavored Markdown for `.md` export.
pub fn html_to_markdown(html: &str) -> String {
    let sanitized = sanitize_rich_html(html);
    if sanitized.is_empty() {
        return String::new();
    }
    let mut out = String::with_capacity(sanitized.len());
    let mut link_hrefs: Vec<String> = Vec::new();
    let bytes = sanitized.as_bytes();
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'<' {
            if let Some(close_rel) = sanitized[i..].find('>') {
                let inner = sanitized[i + 1..i + close_rel].trim();
                let is_closing = inner.starts_with('/');
                let after_slash = inner.trim_start_matches('/').trim_end_matches('/').trim();
                let mut parts = after_slash.splitn(2, |c: char| c.is_whitespace());
                let name = parts.next().unwrap_or("").to_ascii_lowercase();
                let attrs = parts.next().unwrap_or("");

                match (is_closing, name.as_str()) {
                    (false, "br") => out.push('\n'),
                    (false, "strong" | "b") | (true, "strong" | "b") => out.push_str("**"),
                    (false, "em" | "i") | (true, "em" | "i") => out.push('*'),
                    (false, "s" | "del" | "strike") | (true, "s" | "del" | "strike") => {
                        out.push_str("~~")
                    }
                    (false, "code") | (true, "code") => out.push('`'),
                    (false, "a") => {
                        let href = extract_attr(attrs, "href")
                            .map(|h| decode_html_entities(&h))
                            .unwrap_or_default();
                        link_hrefs.push(href);
                        out.push('[');
                    }
                    (true, "a") => {
                        let href = link_hrefs.pop().unwrap_or_default();
                        out.push_str("](");
                        out.push_str(&href);
                        out.push(')');
                    }
                    _ => {}
                }
                i += close_rel + 1;
                continue;
            }
        }
        // Collect text chunk until next '<'
        let next_tag = sanitized[i..].find('<').unwrap_or(sanitized.len() - i);
        let chunk = &sanitized[i..i + next_tag];
        out.push_str(&decode_html_entities(chunk));
        i += next_tag;
    }

    out.replace('\u{00a0}', " ")
}

/// Produce the sanitized WYSIWYG HTML to display inside a `contenteditable` block.
/// Uses `block.html` when present, otherwise converts legacy inline Markdown in `block.text`
/// into real rich HTML so imported `.md` or sample docs render without raw `**asterisks**`.
pub fn block_rich_html(block: &DocBlock) -> String {
    if block.kind == BlockKind::Code {
        return escape_html(&block.text);
    }
    if let Some(ref html) = block.html {
        let clean = sanitize_rich_html(html);
        if !clean.is_empty() {
            return clean;
        }
    }
    let visible = match block.kind {
        BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist => {
            strip_indent(&block.text)
        }
        _ => block.text.as_str(),
    };
    if visible.is_empty() {
        return String::new();
    }
    sanitize_rich_html(&render_inline_markdown_html(visible, None))
}

/// Clean plain text for any block (preferring stripped HTML if HTML is present, or stripped Markdown).
pub fn block_clean_plain_text(block: &DocBlock) -> String {
    let raw = match block.kind {
        BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist => {
            strip_indent(&block.text)
        }
        _ => block.text.as_str(),
    };
    if let Some(ref h) = block.html {
        let from_h = html_to_plain_text(h);
        if !from_h.is_empty() {
            return from_h;
        }
    }
    if raw.contains('<') && raw.contains('>') {
        html_to_plain_text(raw)
    } else {
        crate::markdown::strip_inline_markdown(raw)
    }
}

/// Parse an uploaded `.html` document into a structured `TypoDoc` preserving rich inline HTML.
pub fn html_to_doc(file_name: &str, raw_html: &str) -> TypoDoc {
    let mut title = file_name
        .trim_end_matches(".html")
        .trim_end_matches(".htm")
        .trim()
        .to_string();
    if title.is_empty() {
        title = "Imported Document".into();
    }

    // Try extracting <title>...</title>
    if let Some(t) = extract_tag_inner(raw_html, "title") {
        let clean_t = html_to_plain_text(&t).trim().to_string();
        if !clean_t.is_empty() {
            title = clean_t;
        }
    }

    // Focus on <body>...</body> if present
    let body = extract_tag_inner(raw_html, "body").unwrap_or_else(|| raw_html.to_string());
    let mut blocks: Vec<DocBlock> = Vec::new();
    let mut pos = 0usize;
    let lower = body.to_ascii_lowercase();

    let mut in_ordered_list = false;

    while pos < body.len() {
        let Some(rel_lt) = lower[pos..].find('<') else {
            let tail = html_to_plain_text(&body[pos..]).trim().to_string();
            if !tail.is_empty() {
                blocks.push(DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Paragraph,
                    text: tail.clone(),
                    html: Some(escape_html(&tail)),
                    ..Default::default()
                });
            }
            break;
        };

        // Any loose text before next tag
        let loose = html_to_plain_text(&body[pos..pos + rel_lt]).trim().to_string();
        if !loose.is_empty() {
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Paragraph,
                text: loose.clone(),
                html: Some(escape_html(&loose)),
                ..Default::default()
            });
        }

        let tag_start = pos + rel_lt;
        let Some(tag_end_rel) = lower[tag_start..].find('>') else {
            break;
        };
        let tag_end = tag_start + tag_end_rel + 1;
        let tag_content = body[tag_start + 1..tag_end - 1].trim();
        let tag_name = tag_content
            .trim_start_matches('/')
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();

        if tag_content.starts_with('/') {
            if tag_name == "ol" {
                in_ordered_list = false;
            }
            pos = tag_end;
            continue;
        }
        if tag_content.starts_with('!') {
            pos = tag_end;
            continue;
        }
        if tag_name == "ol" {
            in_ordered_list = true;
            pos = tag_end;
            continue;
        }
        if tag_name == "ul" {
            in_ordered_list = false;
            pos = tag_end;
            continue;
        }

        if matches!(tag_name.as_str(), "script" | "style" | "head") {
            let close_pat = format!("</{tag_name}>");
            pos = lower[tag_end..]
                .find(&close_pat)
                .map(|r| tag_end + r + close_pat.len())
                .unwrap_or(body.len());
            continue;
        }

        if tag_name == "hr" {
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Divider,
                ..Default::default()
            });
            pos = tag_end;
            continue;
        }

        if tag_name == "img" {
            if let Some(src) = extract_attr(tag_content, "src") {
                let clean_src = decode_html_entities(&src);
                if is_safe_url(&clean_src) {
                    let alt = extract_attr(tag_content, "alt")
                        .map(|a| decode_html_entities(&a))
                        .unwrap_or_default();
                    blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Paragraph,
                        text: crate::markdown::format_image_block(&alt, &clean_src),
                        ..Default::default()
                    });
                }
            }
            pos = tag_end;
            continue;
        }

        let block_kind = match tag_name.as_str() {
            "h1" => Some(BlockKind::Heading1),
            "h2" => Some(BlockKind::Heading2),
            "h3" | "h4" | "h5" | "h6" => Some(BlockKind::Heading3),
            "p" => Some(BlockKind::Paragraph),
            "li" => Some(if in_ordered_list {
                BlockKind::NumberedList
            } else {
                BlockKind::BulletList
            }),
            "blockquote" => Some(BlockKind::Quote),
            "pre" => Some(BlockKind::Code),
            _ => None,
        };

        if let Some(kind) = block_kind {
            let close_pat = format!("</{tag_name}>");
            let inner_end = lower[tag_end..]
                .find(&close_pat)
                .map(|r| tag_end + r)
                .unwrap_or(body.len());
            let inner = &body[tag_end..inner_end];
            if kind == BlockKind::Code {
                let plain = html_to_plain_text(inner);
                blocks.push(DocBlock {
                    id: new_id("blk"),
                    kind,
                    text: plain,
                    ..Default::default()
                });
            } else {
                let rich = sanitize_rich_html(inner);
                let plain = html_to_plain_text(&rich);
                if !plain.trim().is_empty() {
                    blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind,
                        text: plain,
                        html: Some(rich),
                        ..Default::default()
                    });
                }
            }
            pos = (inner_end + close_pat.len()).min(body.len());
            continue;
        }

        if tag_name == "table" {
            let close_pat = "</table>";
            let inner_end = lower[tag_end..]
                .find(close_pat)
                .map(|r| tag_end + r)
                .unwrap_or(body.len());
            let table_inner = &body[tag_end..inner_end];
            let rows = parse_html_table_rows(table_inner);
            if !rows.is_empty() {
                blocks.push(DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Table,
                    table_rows: rows,
                    ..Default::default()
                });
            }
            pos = (inner_end + close_pat.len()).min(body.len());
            continue;
        }

        pos = tag_end;
    }

    if blocks.is_empty() {
        blocks.push(DocBlock {
            id: new_id("blk"),
            kind: BlockKind::Paragraph,
            ..Default::default()
        });
    }

    TypoDoc {
        title,
        subtitle: String::new(),
        icon: String::new(),
        blocks,
        comments: Vec::new(),
        updated_at: now_iso(),
        page_mode: true,
        font_family: "sans".into(),
    }
}

fn extract_tag_inner(html: &str, tag: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let open_pat = format!("<{tag}");
    let start_idx = lower.find(&open_pat)?;
    let after_open = lower[start_idx..].find('>')? + start_idx + 1;
    let close_pat = format!("</{tag}>");
    let end_idx = lower[after_open..].find(&close_pat)? + after_open;
    Some(html[after_open..end_idx].to_string())
}

fn parse_html_table_rows(table_html: &str) -> Vec<Vec<String>> {
    let lower = table_html.to_ascii_lowercase();
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut p = 0usize;
    while let Some(rel_tr) = lower[p..].find("<tr") {
        let tr_open = p + rel_tr;
        let Some(tr_gt) = lower[tr_open..].find('>') else {
            break;
        };
        let tr_body_start = tr_open + tr_gt + 1;
        let tr_end = lower[tr_body_start..]
            .find("</tr>")
            .map(|r| tr_body_start + r)
            .unwrap_or(table_html.len());
        let tr_inner = &table_html[tr_body_start..tr_end];
        let tr_lower = tr_inner.to_ascii_lowercase();

        let mut cells = Vec::new();
        let mut c = 0usize;
        while c < tr_inner.len() {
            let next_th = tr_lower[c..].find("<th");
            let next_td = tr_lower[c..].find("<td");
            let picked = match (next_th, next_td) {
                (Some(a), Some(b)) => {
                    if a <= b {
                        Some((c + a, "</th>"))
                    } else {
                        Some((c + b, "</td>"))
                    }
                }
                (Some(a), None) => Some((c + a, "</th>")),
                (None, Some(b)) => Some((c + b, "</td>")),
                (None, None) => None,
            };
            let Some((cell_start, close_tag)) = picked else {
                break;
            };
            let Some(gt) = tr_lower[cell_start..].find('>') else {
                break;
            };
            let cell_body_start = cell_start + gt + 1;
            let cell_end = tr_lower[cell_body_start..]
                .find(close_tag)
                .map(|r| cell_body_start + r)
                .unwrap_or(tr_inner.len());
            cells.push(html_to_plain_text(&tr_inner[cell_body_start..cell_end]).trim().to_string());
            c = (cell_end + close_tag.len()).min(tr_inner.len());
        }
        if !cells.is_empty() {
            rows.push(cells);
        }
        p = (tr_end + 5).min(table_html.len());
    }
    let max_cols = rows.iter().map(Vec::len).max().unwrap_or(0);
    for r in &mut rows {
        while r.len() < max_cols {
            r.push(String::new());
        }
    }
    rows
}

/// Check if a TypoDoc is 100% blank (eligible for the whisper-quiet template hint).
pub fn is_doc_completely_blank(doc: &TypoDoc) -> bool {
    if !doc.subtitle.trim().is_empty() {
        return false;
    }
    if doc.blocks.is_empty() {
        return true;
    }
    if doc.blocks.len() > 1 {
        return false;
    }
    let b = &doc.blocks[0];
    b.kind == BlockKind::Paragraph
        && b.text.trim().is_empty()
        && b.html.as_deref().unwrap_or("").trim().is_empty()
        && parse_image_block(&b.text).is_none()
}

/// Parse stored image width percentage (50, 75, or 100) from a Paragraph image block.
pub fn image_width_percent(block: &DocBlock) -> u8 {
    match block.callout_icon.as_deref() {
        Some("50") => 50,
        Some("75") => 75,
        Some("100") => 100,
        Some(other) => other.parse::<u8>().ok().map(|v| v.clamp(25, 100)).unwrap_or(100),
        None => 100,
    }
}

// ============================================================================
// WASM Browser Selection / Range / execCommand WYSIWYG Helpers
// ============================================================================

#[cfg(target_arch = "wasm32")]
mod wasm_impl {
    use super::*;
    use std::cell::RefCell;
    use wasm_bindgen::closure::Closure;
    use wasm_bindgen::{JsCast, JsValue};

    thread_local! {
        static SAVED_RANGE: RefCell<Option<(String, web_sys::Range)>> = const { RefCell::new(None) };
    }

    pub fn exec_doc_command(cmd: &str, value: Option<&str>) -> bool {
        let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
            return false;
        };
        let Ok(func_val) = js_sys::Reflect::get(&doc, &JsValue::from_str("execCommand")) else {
            return false;
        };
        let Ok(func) = func_val.dyn_into::<js_sys::Function>() else {
            return false;
        };
        let arg_val = match value {
            Some(v) => JsValue::from_str(v),
            None => JsValue::NULL,
        };
        func.call3(&doc, &JsValue::from_str(cmd), &JsValue::FALSE, &arg_val)
            .ok()
            .and_then(|r| r.as_bool())
            .unwrap_or(false)
    }

    pub fn query_command_state(cmd: &str) -> bool {
        let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
            return false;
        };
        let Ok(func_val) = js_sys::Reflect::get(&doc, &JsValue::from_str("queryCommandState")) else {
            return false;
        };
        let Ok(func) = func_val.dyn_into::<js_sys::Function>() else {
            return false;
        };
        func.call1(&doc, &JsValue::from_str(cmd))
            .ok()
            .and_then(|r| r.as_bool())
            .unwrap_or(false)
    }

    pub fn save_current_selection(block_id: &str) {
        let Some(sel) = web_sys::window().and_then(|w| w.get_selection().ok().flatten()) else {
            return;
        };
        if sel.range_count() == 0 {
            return;
        }
        if let Ok(range) = sel.get_range_at(0) {
            let cloned = range.clone_range();
            SAVED_RANGE.with(|slot| {
                *slot.borrow_mut() = Some((block_id.to_string(), cloned));
            });
        }
    }

    pub fn restore_saved_selection() -> Option<String> {
        let saved = SAVED_RANGE.with(|slot| slot.borrow().clone())?;
        let (block_id, range) = saved;
        if let Some(el) = web_sys::window()
            .and_then(|w| w.document())
            .and_then(|d| d.get_element_by_id(&format!("typo-blk-{block_id}")))
            .and_then(|e| e.dyn_into::<web_sys::HtmlElement>().ok())
        {
            let _ = el.focus();
        }
        if let Some(sel) = web_sys::window().and_then(|w| w.get_selection().ok().flatten()) {
            let _ = sel.remove_all_ranges();
            let _ = sel.add_range(&range);
        }
        Some(block_id)
    }

    pub fn clear_saved_selection() {
        SAVED_RANGE.with(|slot| *slot.borrow_mut() = None);
    }

    pub fn has_non_collapsed_selection_in_editor() -> bool {
        let Some(sel) = web_sys::window().and_then(|w| w.get_selection().ok().flatten()) else {
            return false;
        };
        if sel.is_collapsed() || sel.range_count() == 0 {
            return false;
        }
        find_block_id_for_selection().is_some()
    }

    pub fn selected_text_string() -> String {
        web_sys::window()
            .and_then(|w| w.get_selection().ok().flatten())
            .and_then(|s| s.to_string().as_string())
            .unwrap_or_default()
    }

    /// Find the `block_id` of the `.typo-ce` contenteditable containing the current selection.
    pub fn find_block_id_for_selection() -> Option<String> {
        let sel = web_sys::window()?.get_selection().ok()??;
        let node = sel.anchor_node()?;
        let el = if node.node_type() == web_sys::Node::ELEMENT_NODE {
            node.dyn_into::<web_sys::Element>().ok()?
        } else {
            node.parent_element()?
        };
        let ce = el.closest(".typo-ce").ok()??;
        ce.get_attribute("data-block-id")
    }

    fn find_ancestor_tag(node: &web_sys::Node, tag_upper: &str, stop_at: &web_sys::Element) -> Option<web_sys::Element> {
        let mut cur = if node.node_type() == web_sys::Node::ELEMENT_NODE {
            node.clone().dyn_into::<web_sys::Element>().ok()
        } else {
            node.parent_element()
        };
        while let Some(el) = cur {
            if el.is_same_node(Some(stop_at.as_ref())) {
                return None;
            }
            if el.tag_name().eq_ignore_ascii_case(tag_upper) {
                return Some(el);
            }
            cur = el.parent_element();
        }
        None
    }

    fn find_ancestor_inline_font_size(node: &web_sys::Node, stop_at: &web_sys::Element) -> Option<u8> {
        let mut cur = if node.node_type() == web_sys::Node::ELEMENT_NODE {
            node.clone().dyn_into::<web_sys::Element>().ok()
        } else {
            node.parent_element()
        };
        while let Some(el) = cur {
            if el.is_same_node(Some(stop_at.as_ref())) {
                return None;
            }
            if let Ok(he) = el.clone().dyn_into::<web_sys::HtmlElement>() {
                if let Ok(fs) = he.style().get_property_value("font-size") {
                    if let Some(num_str) = fs.trim().strip_suffix("px") {
                        if let Ok(val) = num_str.trim().parse::<f32>() {
                            return Some(val.round().clamp(8.0, 72.0) as u8);
                        }
                    }
                }
            }
            cur = el.parent_element();
        }
        None
    }

    /// Inspect live browser Selection formatting inside the focused block.
    pub fn read_active_formats(block_kind: BlockKind, block_align: &str) -> ActiveFormats {
        let mut fmt = ActiveFormats {
            bold: query_command_state("bold"),
            italic: query_command_state("italic"),
            underline: query_command_state("underline"),
            strikethrough: query_command_state("strikeThrough"),
            font_size: default_font_size_for_kind(block_kind),
            block_kind,
            align: if block_align.is_empty() {
                "left".into()
            } else {
                block_align.to_string()
            },
            ..Default::default()
        };

        if let Some(sel) = web_sys::window().and_then(|w| w.get_selection().ok().flatten()) {
            if let Some(anchor) = sel.anchor_node() {
                let el_opt = if anchor.node_type() == web_sys::Node::ELEMENT_NODE {
                    anchor.clone().dyn_into::<web_sys::Element>().ok()
                } else {
                    anchor.parent_element()
                };
                if let Some(ce) = el_opt.and_then(|e| e.closest(".typo-ce").ok().flatten()) {
                    if find_ancestor_tag(&anchor, "CODE", &ce).is_some() {
                        fmt.inline_code = true;
                    }
                    if let Some(a_el) = find_ancestor_tag(&anchor, "A", &ce) {
                        fmt.in_link = true;
                        fmt.link_href = a_el.get_attribute("href").unwrap_or_default();
                    }
                    if let Some(px) = find_ancestor_inline_font_size(&anchor, &ce) {
                        fmt.font_size = px;
                    }
                }
            }
        }
        fmt
    }

    /// Toggle `<code class="typo-inline-code">` on the current selection.
    pub fn toggle_inline_code() -> bool {
        let Some(window) = web_sys::window() else {
            return false;
        };
        let Some(doc) = window.document() else {
            return false;
        };
        let Some(sel) = window.get_selection().ok().flatten() else {
            return false;
        };
        if sel.range_count() == 0 {
            return false;
        }
        let Ok(range) = sel.get_range_at(0) else {
            return false;
        };
        let Some(anchor) = sel.anchor_node() else {
            return false;
        };
        let el_opt = if anchor.node_type() == web_sys::Node::ELEMENT_NODE {
            anchor.clone().dyn_into::<web_sys::Element>().ok()
        } else {
            anchor.parent_element()
        };
        let Some(ce) = el_opt.and_then(|e| e.closest(".typo-ce").ok().flatten()) else {
            return false;
        };

        // If already inside <code>, unwrap it cleanly.
        if let Some(code_el) = find_ancestor_tag(&anchor, "CODE", &ce) {
            let text = code_el.text_content().unwrap_or_default();
            if let Some(parent) = code_el.parent_node() {
                let text_node = doc.create_text_node(&text);
                let _ = parent.insert_before(text_node.as_ref(), Some(code_el.as_ref()));
                let _ = parent.remove_child(code_el.as_ref());
                if let Ok(new_r) = doc.create_range() {
                    let _ = new_r.select_node_contents(text_node.as_ref());
                    let _ = sel.remove_all_ranges();
                    let _ = sel.add_range(&new_r);
                }
                return true;
            }
        }

        // Otherwise wrap selected text in <code class="typo-inline-code">
        let selected = sel.to_string().as_string().unwrap_or_default();
        if selected.is_empty() {
            let html = "<code class=\"typo-inline-code\">code</code>";
            return exec_doc_command("insertHTML", Some(html));
        }
        let html = format!("<code class=\"typo-inline-code\">{}</code>", escape_html(&selected));
        let _ = range;
        exec_doc_command("insertHTML", Some(&html))
    }

    /// Apply exact pixel font size to the active selection (or entire block if collapsed).
    pub fn apply_font_size(block_id: &str, px: u8) -> bool {
        let Some(window) = web_sys::window() else {
            return false;
        };
        let Some(doc) = window.document() else {
            return false;
        };
        let Some(sel) = window.get_selection().ok().flatten() else {
            return false;
        };
        if sel.range_count() > 0 && !sel.is_collapsed() {
            if let Ok(range) = sel.get_range_at(0) {
                let inner_html = clone_range_html(&doc, &range);
                if !inner_html.is_empty() {
                    let wrapped = format!("<span style=\"font-size:{px}px\">{inner_html}</span>");
                    return exec_doc_command("insertHTML", Some(&wrapped));
                }
            }
        }
        // Fallback: if collapsed inside block, wrap the block's contents in that font size
        if let Some(el) = doc.get_element_by_id(&format!("typo-blk-{block_id}")) {
            let cur = el.inner_html();
            if !cur.trim().is_empty() {
                el.set_inner_html(&format!("<span style=\"font-size:{px}px\">{cur}</span>"));
                place_caret_in_element(&el, true);
                return true;
            }
        }
        false
    }

    /// Apply text foreground color (or reset to default inherited ink without stripping bold/italic).
    pub fn apply_text_color(color: Option<&str>) -> bool {
        let _ = exec_doc_command("styleWithCSS", Some("true"));
        match color {
            Some(hex) => exec_doc_command("foreColor", Some(hex)),
            None => {
                if !exec_doc_command("foreColor", Some("inherit")) {
                    exec_doc_command("removeFormat", None)
                } else {
                    true
                }
            }
        }
    }

    /// Apply soft highlight background color (or clear highlight).
    pub fn apply_highlight_color(color: Option<&str>) -> bool {
        let _ = exec_doc_command("styleWithCSS", Some("true"));
        match color {
            Some(bg) => {
                if !exec_doc_command("hiliteColor", Some(bg)) {
                    exec_doc_command("backColor", Some(bg))
                } else {
                    true
                }
            }
            None => {
                let _ = exec_doc_command("hiliteColor", Some("transparent"));
                exec_doc_command("backColor", Some("transparent"))
            }
        }
    }

    /// Insert or update an inline link on the saved/active selection.
    pub fn apply_link(url: &str, label_fallback: &str) -> bool {
        let clean_url = url.trim();
        if clean_url.is_empty() {
            return false;
        }
        let normalized_url = if clean_url.contains("://")
            || clean_url.starts_with("mailto:")
            || clean_url.starts_with('/')
            || clean_url.starts_with('#')
        {
            clean_url.to_string()
        } else {
            format!("https://{clean_url}")
        };
        if !is_safe_url(&normalized_url) {
            return false;
        }

        let selected = selected_text_string();
        let display_label = if !selected.trim().is_empty() {
            selected
        } else if !label_fallback.trim().is_empty() {
            label_fallback.trim().to_string()
        } else {
            normalized_url.clone()
        };

        let html = format!(
            "<a class=\"typo-inline-link\" href=\"{}\" target=\"_blank\" rel=\"noopener noreferrer\">{}</a>",
            escape_html(&normalized_url),
            escape_html(&display_label)
        );
        exec_doc_command("insertHTML", Some(&html))
    }

    /// Remove link formatting on active selection.
    pub fn remove_link() -> bool {
        exec_doc_command("unlink", None)
    }

    fn clone_range_html(doc: &web_sys::Document, range: &web_sys::Range) -> String {
        let Ok(fn_val) = js_sys::Reflect::get(range, &JsValue::from_str("cloneContents")) else {
            return String::new();
        };
        let Ok(func) = fn_val.dyn_into::<js_sys::Function>() else {
            return String::new();
        };
        let Ok(frag_val) = func.call0(range) else {
            return String::new();
        };
        let Ok(frag_node) = frag_val.dyn_into::<web_sys::Node>() else {
            return String::new();
        };
        let Ok(tmp) = doc.create_element("div") else {
            return String::new();
        };
        let _ = tmp.append_child(&frag_node);
        tmp.inner_html()
    }

    /// Split a contenteditable element's rich HTML cleanly at the current caret position.
    pub fn split_editable_at_caret(el: &web_sys::Element) -> Option<(String, String)> {
        let window = web_sys::window()?;
        let doc = window.document()?;
        let sel = window.get_selection().ok()??;
        if sel.range_count() == 0 {
            return None;
        }
        let caret = sel.get_range_at(0).ok()?;

        let left_range = doc.create_range().ok()?;
        let _ = left_range.select_node_contents(el.as_ref());
        let _ = left_range.set_end(&caret.start_container().ok()?, caret.start_offset().ok()?);

        let right_range = doc.create_range().ok()?;
        let _ = right_range.select_node_contents(el.as_ref());
        let _ = right_range.set_start(&caret.end_container().ok()?, caret.end_offset().ok()?);

        let left_html = sanitize_rich_html(&clone_range_html(&doc, &left_range));
        let right_html = sanitize_rich_html(&clone_range_html(&doc, &right_range));
        Some((left_html, right_html))
    }

    /// True when the caret is collapsed at the very start (offset 0) of `el`.
    pub fn is_caret_at_start(el: &web_sys::Element) -> bool {
        let Some(window) = web_sys::window() else {
            return false;
        };
        let Some(doc) = window.document() else {
            return false;
        };
        let Some(sel) = window.get_selection().ok().flatten() else {
            return false;
        };
        if !sel.is_collapsed() || sel.range_count() == 0 {
            return false;
        }
        let Ok(caret) = sel.get_range_at(0) else {
            return false;
        };
        let Ok(before) = doc.create_range() else {
            return false;
        };
        let _ = before.select_node_contents(el.as_ref());
        if let (Ok(sc), Ok(so)) = (caret.start_container(), caret.start_offset()) {
            let _ = before.set_end(&sc, so);
            let before_text = before.to_string().as_string().unwrap_or_default();
            before_text.replace('\u{200b}', "").is_empty()
        } else {
            false
        }
    }

    /// True when the caret is collapsed at the very end of `el`.
    pub fn is_caret_at_end(el: &web_sys::Element) -> bool {
        let Some(window) = web_sys::window() else {
            return false;
        };
        let Some(doc) = window.document() else {
            return false;
        };
        let Some(sel) = window.get_selection().ok().flatten() else {
            return false;
        };
        if !sel.is_collapsed() || sel.range_count() == 0 {
            return false;
        }
        let Ok(caret) = sel.get_range_at(0) else {
            return false;
        };
        let Ok(after) = doc.create_range() else {
            return false;
        };
        let _ = after.select_node_contents(el.as_ref());
        if let (Ok(ec), Ok(eo)) = (caret.end_container(), caret.end_offset()) {
            let _ = after.set_start(&ec, eo);
            let after_text = after.to_string().as_string().unwrap_or_default();
            after_text.replace('\u{200b}', "").is_empty()
        } else {
            false
        }
    }

    /// Place the caret at the start or end of a DOM element immediately.
    pub fn place_caret_in_element(el: &web_sys::Element, to_end: bool) {
        if let Ok(he) = el.clone().dyn_into::<web_sys::HtmlElement>() {
            let _ = he.focus();
        }
        let Some(window) = web_sys::window() else {
            return;
        };
        let Some(doc) = window.document() else {
            return;
        };
        let Some(sel) = window.get_selection().ok().flatten() else {
            return;
        };
        if let Ok(range) = doc.create_range() {
            let _ = range.select_node_contents(el.as_ref());
            range.collapse_with_to_start(!to_end);
            let _ = sel.remove_all_ranges();
            let _ = sel.add_range(&range);
        }
    }

    /// Focus a `typo-blk-{block_id}` element on the next animation frame and place caret at start/end.
    pub fn focus_editable_block(block_id: String, to_end: bool) {
        let Some(window) = web_sys::window() else {
            return;
        };
        let cb = Closure::once_into_js(move || {
            let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
                return;
            };
            let Some(el) = doc.get_element_by_id(&format!("typo-blk-{block_id}")) else {
                return;
            };
            place_caret_in_element(&el, to_end);
        });
        let _ = window.request_animation_frame(cb.as_ref().unchecked_ref());
    }

    /// Focus a `typo-blk-{block_id}` element on the next animation frame at a specific UTF-16 char offset.
    pub fn focus_editable_block_at_offset(block_id: String, utf16_offset: usize) {
        let Some(window) = web_sys::window() else {
            return;
        };
        let cb = Closure::once_into_js(move || {
            let Some(doc) = web_sys::window().and_then(|w| w.document()) else {
                return;
            };
            let Some(el) = doc.get_element_by_id(&format!("typo-blk-{block_id}")) else {
                return;
            };
            if let Ok(he) = el.clone().dyn_into::<web_sys::HtmlElement>() {
                let _ = he.focus();
            }
            set_caret_utf16_offset(&doc, el.as_ref(), utf16_offset);
        });
        let _ = window.request_animation_frame(cb.as_ref().unchecked_ref());
    }

    fn set_caret_utf16_offset(doc: &web_sys::Document, root: &web_sys::Node, target_u16: usize) {
        let Some(sel) = web_sys::window().and_then(|w| w.get_selection().ok().flatten()) else {
            return;
        };
        let mut remaining = target_u16;
        if let Some((text_node, offset)) = find_text_node_at_offset(root, &mut remaining) {
            if let Ok(range) = doc.create_range() {
                let _ = range.set_start(&text_node, offset as u32);
                range.collapse_with_to_start(true);
                let _ = sel.remove_all_ranges();
                let _ = sel.add_range(&range);
                return;
            }
        }
        if let Ok(el) = root.clone().dyn_into::<web_sys::Element>() {
            place_caret_in_element(&el, true);
        }
    }

    fn find_text_node_at_offset(
        node: &web_sys::Node,
        remaining: &mut usize,
    ) -> Option<(web_sys::Node, usize)> {
        if node.node_type() == web_sys::Node::TEXT_NODE {
            let len = node
                .text_content()
                .map(|t| t.encode_utf16().count())
                .unwrap_or(0);
            if *remaining <= len {
                return Some((node.clone(), *remaining));
            }
            *remaining -= len;
            return None;
        }
        let mut child = node.first_child();
        while let Some(ch) = child {
            if let Some(found) = find_text_node_at_offset(&ch, remaining) {
                return Some(found);
            }
            child = ch.next_sibling();
        }
        None
    }

    /// Read sanitized HTML and plain text directly from a mounted `typo-blk-{block_id}` element.
    pub fn read_block_dom_content(block_id: &str, is_code: bool) -> Option<(String, String)> {
        let el = web_sys::window()?
            .document()?
            .get_element_by_id(&format!("typo-blk-{block_id}"))?;
        if is_code {
            let plain = el
                .clone()
                .dyn_into::<web_sys::HtmlElement>()
                .map(|he| he.inner_text())
                .unwrap_or_else(|_| el.text_content().unwrap_or_default())
                .replace('\u{00a0}', " ");
            let trimmed_end = plain.trim_end_matches('\n').to_string();
            Some((String::new(), trimmed_end))
        } else {
            let raw_html = el.inner_html();
            let clean_html = sanitize_rich_html(&raw_html);
            let plain = html_to_plain_text(&clean_html);
            Some((clean_html, plain))
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod wasm_impl {
    use super::*;

    pub fn exec_doc_command(_cmd: &str, _value: Option<&str>) -> bool {
        false
    }
    pub fn query_command_state(_cmd: &str) -> bool {
        false
    }
    pub fn save_current_selection(_block_id: &str) {}
    pub fn restore_saved_selection() -> Option<String> {
        None
    }
    pub fn clear_saved_selection() {}
    pub fn has_non_collapsed_selection_in_editor() -> bool {
        false
    }
    pub fn selected_text_string() -> String {
        String::new()
    }
    pub fn find_block_id_for_selection() -> Option<String> {
        None
    }
    pub fn read_active_formats(block_kind: BlockKind, block_align: &str) -> ActiveFormats {
        ActiveFormats {
            font_size: default_font_size_for_kind(block_kind),
            block_kind,
            align: if block_align.is_empty() {
                "left".into()
            } else {
                block_align.to_string()
            },
            ..Default::default()
        }
    }
    pub fn toggle_inline_code() -> bool {
        false
    }
    pub fn apply_font_size(_block_id: &str, _px: u8) -> bool {
        false
    }
    pub fn apply_text_color(_color: Option<&str>) -> bool {
        false
    }
    pub fn apply_highlight_color(_color: Option<&str>) -> bool {
        false
    }
    pub fn apply_link(_url: &str, _label_fallback: &str) -> bool {
        false
    }
    pub fn remove_link() -> bool {
        false
    }
    pub fn split_editable_at_caret(_el: &web_sys::Element) -> Option<(String, String)> {
        None
    }
    pub fn is_caret_at_start(_el: &web_sys::Element) -> bool {
        false
    }
    pub fn is_caret_at_end(_el: &web_sys::Element) -> bool {
        false
    }
    pub fn place_caret_in_element(_el: &web_sys::Element, _to_end: bool) {}
    pub fn focus_editable_block(_block_id: String, _to_end: bool) {}
    pub fn focus_editable_block_at_offset(_block_id: String, _utf16_offset: usize) {}
    pub fn read_block_dom_content(_block_id: &str, _is_code: bool) -> Option<(String, String)> {
        None
    }
}

pub use wasm_impl::*;
