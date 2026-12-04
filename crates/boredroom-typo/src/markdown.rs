use boredroom_core::{new_id, now_iso, BlockKind, DocBlock, TypoDoc};

pub const MAX_LIST_INDENT: usize = 3;

/// Compute indentation level (0..=3) for list/checklist items encoded as leading 2-space pairs.
pub fn indent_level(text: &str) -> usize {
    let mut level = 0usize;
    let mut rest = text;
    while level < MAX_LIST_INDENT {
        if let Some(after) = rest.strip_prefix("  ") {
            level += 1;
            rest = after;
        } else if let Some(after) = rest.strip_prefix('\t') {
            level += 1;
            rest = after;
        } else {
            break;
        }
    }
    level
}

/// Strip leading list indentation (up to `MAX_LIST_INDENT` levels).
pub fn strip_indent(text: &str) -> &str {
    let mut level = 0usize;
    let mut rest = text;
    while level < MAX_LIST_INDENT {
        if let Some(after) = rest.strip_prefix("  ") {
            level += 1;
            rest = after;
        } else if let Some(after) = rest.strip_prefix('\t') {
            level += 1;
            rest = after;
        } else {
            break;
        }
    }
    rest
}

/// Encode indentation level (0..=3) onto a list item body.
pub fn set_indent(text: &str, level: usize) -> String {
    let clamped = level.min(MAX_LIST_INDENT);
    let body = strip_indent(text);
    format!("{}{}", "  ".repeat(clamped), body)
}

/// Parse an inline image block formatted as `![caption](url)`.
pub fn parse_image_block(text: &str) -> Option<(String, String)> {
    let trimmed = text.trim();
    if !trimmed.starts_with("![") || !trimmed.ends_with(')') || trimmed.contains('\n') {
        return None;
    }
    let inner = &trimmed[2..trimmed.len() - 1];
    let split_idx = inner.find("](")?;
    let alt = inner[..split_idx].to_string();
    let url = inner[split_idx + 2..].trim().to_string();
    if url.is_empty() {
        return None;
    }
    Some((alt, url))
}

/// Format an inline image block as standard Markdown `![alt](url)`.
pub fn format_image_block(alt: &str, url: &str) -> String {
    let clean_alt = alt.replace([']', '\n', '\r'], " ").trim().to_string();
    let clean_url = url.replace([')', '\n', '\r'], "").trim().to_string();
    format!("![{clean_alt}]({clean_url})")
}

/// Allow safe web/image URLs only (prevents javascript: injection).
pub fn is_safe_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("mailto:")
        || lower.starts_with('/')
        || lower.starts_with('#')
        || lower.starts_with("data:image/svg+xml")
        || lower.starts_with("data:image/png")
        || lower.starts_with("data:image/jpeg")
        || lower.starts_with("data:image/webp")
        || lower.starts_with("data:image/gif")
}

/// Built-in crisp offline SVG data URI for inserting an inline image without external network.
pub fn sample_diagram_data_uri() -> String {
    let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#eff6ff"/><stop offset="100%" stop-color="#eef2ff"/></linearGradient></defs><rect width="640" height="240" rx="16" fill="url(#g)"/><rect x="36" y="42" width="150" height="72" rx="12" fill="#ffffff" stroke="#bfdbfe" stroke-width="1.5"/><text x="111" y="75" text-anchor="middle" font-family="Inter,sans-serif" font-size="13" font-weight="700" fill="#1e3a8a">Draft in Typo</text><text x="111" y="95" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" fill="#64748b">Calm blocks, 60 FPS</text><path d="M186 78 L244 78" stroke="#2563eb" stroke-width="2" stroke-dasharray="4 3"/><rect x="245" y="42" width="150" height="72" rx="12" fill="#ffffff" stroke="#c7d2fe" stroke-width="1.5"/><text x="320" y="75" text-anchor="middle" font-family="Inter,sans-serif" font-size="13" font-weight="700" fill="#312e81">Sync to Hoard</text><text x="320" y="95" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" fill="#64748b">Local-first snapshots</text><path d="M395 78 L453 78" stroke="#2563eb" stroke-width="2" stroke-dasharray="4 3"/><rect x="454" y="42" width="150" height="72" rx="12" fill="#ffffff" stroke="#a7f3d0" stroke-width="1.5"/><text x="529" y="75" text-anchor="middle" font-family="Inter,sans-serif" font-size="13" font-weight="700" fill="#065f46">Ship to Squint</text><text x="529" y="95" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" fill="#64748b">Pure-Rust PDF</text><rect x="36" y="144" width="568" height="58" rx="10" fill="#ffffff" fill-opacity="0.72" stroke="#dbeafe"/><text x="320" y="170" text-anchor="middle" font-family="Inter,sans-serif" font-size="12" font-weight="600" fill="#334155">Boredroom Workflow Pipeline — Zero Cloud Spinners</text><text x="320" y="189" text-anchor="middle" font-family="Inter,sans-serif" font-size="11" fill="#64748b">Replace this sample URL with any https:// or data:image/... URL</text></svg>"##;
    use base64::Engine as _;
    let encoded = base64::engine::general_purpose::STANDARD.encode(svg.as_bytes());
    format!("data:image/svg+xml;base64,{encoded}")
}

/// Compute dynamic numbered-list index (1-based) for block at `idx` at its indent level.
pub fn numbered_list_index(blocks: &[DocBlock], idx: usize) -> usize {
    let Some(cur) = blocks.get(idx) else {
        return 1;
    };
    if cur.kind != BlockKind::NumberedList {
        return 1;
    }
    let target_indent = indent_level(&cur.text);
    let mut count = 1usize;
    let mut i = idx;
    while i > 0 {
        i -= 1;
        let prev = &blocks[i];
        if prev.kind != BlockKind::NumberedList {
            break;
        }
        let prev_indent = indent_level(&prev.text);
        if prev_indent == target_indent {
            count += 1;
        } else if prev_indent < target_indent {
            break;
        }
    }
    count
}

/// Format list marker for numbered lists by nesting depth (`1.`, `a.`, `i.`, `1.`).
pub fn format_numbered_marker(num: usize, indent: usize) -> String {
    match indent {
        0 => format!("{num}."),
        1 => {
            let letter = (b'a' + ((num.saturating_sub(1)) % 26) as u8) as char;
            format!("{letter}.")
        }
        2 => format!("{}.", to_roman_lower(num)),
        _ => format!("{num})"),
    }
}

fn to_roman_lower(mut n: usize) -> String {
    if n == 0 {
        return "0".into();
    }
    let table = [
        (100, "c"),
        (90, "xc"),
        (50, "l"),
        (40, "xl"),
        (10, "x"),
        (9, "ix"),
        (5, "v"),
        (4, "iv"),
        (1, "i"),
    ];
    let mut out = String::new();
    for (val, sym) in table {
        while n >= val {
            out.push_str(sym);
            n -= val;
        }
    }
    out
}

/// Serialize a `TypoDoc` into clean, GitHub-Flavored Markdown.
pub fn doc_to_markdown(doc: &TypoDoc) -> String {
    let mut out = String::new();

    if !doc.title.trim().is_empty() {
        out.push_str("# ");
        out.push_str(doc.title.trim());
        out.push_str("\n\n");
    }
    if !doc.subtitle.trim().is_empty() {
        out.push('*');
        out.push_str(doc.subtitle.trim());
        out.push_str("*\n\n");
    }

    for (idx, block) in doc.blocks.iter().enumerate() {
        let prev_is_list = idx > 0
            && matches!(
                doc.blocks[idx - 1].kind,
                BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
            );
        let cur_is_list = matches!(
            block.kind,
            BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist
        );
        if idx > 0 && !(prev_is_list && cur_is_list) {
            if !out.ends_with("\n\n") {
                if !out.ends_with('\n') {
                    out.push('\n');
                }
                out.push('\n');
            }
        }

        match block.kind {
            BlockKind::Heading1 => {
                out.push_str("# ");
                out.push_str(&block_markdown_body(block));
                out.push('\n');
            }
            BlockKind::Heading2 => {
                out.push_str("## ");
                out.push_str(&block_markdown_body(block));
                out.push('\n');
            }
            BlockKind::Heading3 => {
                out.push_str("### ");
                out.push_str(&block_markdown_body(block));
                out.push('\n');
            }
            BlockKind::Paragraph => {
                if parse_image_block(&block.text).is_some() {
                    out.push_str(&block.text);
                } else {
                    out.push_str(&block_markdown_body(block));
                }
                out.push('\n');
            }
            BlockKind::BulletList => {
                let lvl = indent_level(&block.text);
                let body = block_markdown_list_body(block);
                out.push_str(&"  ".repeat(lvl));
                out.push_str("- ");
                out.push_str(&body);
                out.push('\n');
            }
            BlockKind::NumberedList => {
                let lvl = indent_level(&block.text);
                let body = block_markdown_list_body(block);
                let num = numbered_list_index(&doc.blocks, idx);
                out.push_str(&"  ".repeat(lvl));
                out.push_str(&format!("{num}. {body}\n"));
            }
            BlockKind::Checklist => {
                let lvl = indent_level(&block.text);
                let body = block_markdown_list_body(block);
                let mark = if block.checked { "x" } else { " " };
                out.push_str(&"  ".repeat(lvl));
                out.push_str(&format!("- [{mark}] {body}\n"));
            }
            BlockKind::Quote => {
                let body = block_markdown_body(block);
                for line in body.lines() {
                    out.push_str("> ");
                    out.push_str(line);
                    out.push('\n');
                }
                if body.is_empty() {
                    out.push_str("> \n");
                }
            }
            BlockKind::Callout => {
                let icon = block.callout_icon.as_deref().unwrap_or("💡");
                let body = block_markdown_body(block);
                out.push_str(&format!("> [!NOTE] {icon} {}\n", body.replace('\n', " ")));
            }
            BlockKind::Code => {
                out.push_str("```\n");
                out.push_str(&block.text);
                if !block.text.ends_with('\n') {
                    out.push('\n');
                }
                out.push_str("```\n");
            }
            BlockKind::Divider => {
                out.push_str("---\n");
            }
            BlockKind::Table => {
                if !block.table_rows.is_empty() {
                    let cols = block.table_rows.iter().map(|r| r.len()).max().unwrap_or(1).max(1);
                    for (r_idx, row) in block.table_rows.iter().enumerate() {
                        out.push('|');
                        for c in 0..cols {
                            let cell = row.get(c).map(|s| s.as_str()).unwrap_or("");
                            out.push(' ');
                            out.push_str(&cell.replace('|', "\\|").replace('\n', " "));
                            out.push_str(" |");
                        }
                        out.push('\n');
                        if r_idx == 0 {
                            out.push('|');
                            for _ in 0..cols {
                                out.push_str(" --- |");
                            }
                            out.push('\n');
                        }
                    }
                }
            }
        }
    }

    out.trim_end().to_string() + "\n"
}

fn block_markdown_body(block: &DocBlock) -> String {
    if let Some(ref html) = block.html {
        let md = crate::rich_dom::html_to_markdown(html);
        if !md.is_empty() {
            return md;
        }
    }
    block.text.clone()
}

fn block_markdown_list_body(block: &DocBlock) -> String {
    if let Some(ref html) = block.html {
        let md = crate::rich_dom::html_to_markdown(html);
        if !md.is_empty() {
            return md;
        }
    }
    strip_indent(&block.text).to_string()
}

/// Parse Markdown or plain text into a structured `TypoDoc`.
pub fn markdown_to_doc(title_hint: &str, md: &str) -> TypoDoc {
    let normalized = md.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalized.lines().collect();
    let mut title = title_hint
        .trim_end_matches(".md")
        .trim_end_matches(".markdown")
        .trim_end_matches(".txt")
        .trim()
        .to_string();
    if title.is_empty() {
        title = "Imported Document".into();
    }
    let mut subtitle = String::new();
    let mut blocks: Vec<DocBlock> = Vec::new();

    let mut i = 0usize;
    let mut consumed_doc_title = false;
    let mut just_consumed_title = false;

    while i < lines.len() {
        let raw_line = lines[i];
        let trimmed = raw_line.trim();

        if trimmed.is_empty() {
            i += 1;
            continue;
        }

        // Fenced code block ```
        if trimmed.starts_with("```") {
            just_consumed_title = false;
            i += 1;
            let mut code_lines = Vec::new();
            while i < lines.len() && !lines[i].trim().starts_with("```") {
                code_lines.push(lines[i]);
                i += 1;
            }
            if i < lines.len() {
                i += 1; // consume closing ```
            }
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Code,
                text: code_lines.join("\n"),
                ..Default::default()
            });
            continue;
        }

        // Horizontal rule
        if is_markdown_divider(trimmed) {
            just_consumed_title = false;
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Divider,
                ..Default::default()
            });
            i += 1;
            continue;
        }

        // Headings
        if let Some(h3) = trimmed.strip_prefix("### ") {
            just_consumed_title = false;
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Heading3,
                text: h3.trim().to_string(),
                ..Default::default()
            });
            i += 1;
            continue;
        }
        if let Some(h2) = trimmed.strip_prefix("## ") {
            just_consumed_title = false;
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Heading2,
                text: h2.trim().to_string(),
                ..Default::default()
            });
            i += 1;
            continue;
        }
        if let Some(h1) = trimmed.strip_prefix("# ") {
            if !consumed_doc_title && blocks.is_empty() {
                title = h1.trim().to_string();
                consumed_doc_title = true;
                just_consumed_title = true;
            } else {
                just_consumed_title = false;
                blocks.push(DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Heading1,
                    text: h1.trim().to_string(),
                    ..Default::default()
                });
            }
            i += 1;
            continue;
        }

        // Subtitle immediately after top-level `# Title` formatted as `*subtitle*` or `_subtitle_`
        if just_consumed_title && subtitle.is_empty() {
            let is_single_italic_star = trimmed.starts_with('*')
                && trimmed.ends_with('*')
                && !trimmed.starts_with("**")
                && trimmed.len() > 2;
            let is_single_italic_under = trimmed.starts_with('_')
                && trimmed.ends_with('_')
                && !trimmed.starts_with("__")
                && trimmed.len() > 2;
            if is_single_italic_star || is_single_italic_under {
                subtitle = trimmed[1..trimmed.len() - 1].trim().to_string();
                just_consumed_title = false;
                i += 1;
                continue;
            }
        }
        just_consumed_title = false;

        // Callout `> [!NOTE] ...`
        if let Some(rest) = strip_callout_prefix(trimmed) {
            let (icon, body) = extract_leading_callout_icon(rest);
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Callout,
                text: body,
                callout_icon: Some(icon),
                ..Default::default()
            });
            i += 1;
            continue;
        }

        // Blockquote `> ...`
        if trimmed.starts_with('>') {
            let mut quote_lines = Vec::new();
            while i < lines.len() {
                let t = lines[i].trim();
                if let Some(after) = t.strip_prefix('>') {
                    if strip_callout_prefix(t).is_some() {
                        break;
                    }
                    quote_lines.push(after.trim_start().to_string());
                    i += 1;
                } else {
                    break;
                }
            }
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Quote,
                text: quote_lines.join("\n"),
                ..Default::default()
            });
            continue;
        }

        // GFM Table: current line has `|` and next line looks like `| --- |`
        if trimmed.contains('|')
            && i + 1 < lines.len()
            && is_table_separator_row(lines[i + 1].trim())
        {
            let mut rows = Vec::new();
            rows.push(parse_table_row(trimmed));
            i += 2; // skip header + separator
            while i < lines.len() {
                let row_trim = lines[i].trim();
                if row_trim.is_empty() || !row_trim.contains('|') {
                    break;
                }
                rows.push(parse_table_row(row_trim));
                i += 1;
            }
            let max_cols = rows.iter().map(|r| r.len()).max().unwrap_or(1).max(1);
            for r in &mut rows {
                while r.len() < max_cols {
                    r.push(String::new());
                }
            }
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Table,
                table_rows: rows,
                ..Default::default()
            });
            continue;
        }

        // Checklist, Bullet list, or Numbered list (preserving leading 2-space indents)
        let lvl = indent_level(raw_line);
        let after_indent = strip_indent(raw_line).trim_start();

        if let Some((checked, body)) = parse_checklist_line(after_indent) {
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Checklist,
                text: set_indent(body, lvl),
                checked,
                ..Default::default()
            });
            i += 1;
            continue;
        }

        if let Some(body) = parse_bullet_line(after_indent) {
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::BulletList,
                text: set_indent(body, lvl),
                ..Default::default()
            });
            i += 1;
            continue;
        }

        if let Some(body) = parse_numbered_line(after_indent) {
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::NumberedList,
                text: set_indent(body, lvl),
                ..Default::default()
            });
            i += 1;
            continue;
        }

        // Inline image on its own line
        if parse_image_block(trimmed).is_some() {
            blocks.push(DocBlock {
                id: new_id("blk"),
                kind: BlockKind::Paragraph,
                text: trimmed.to_string(),
                ..Default::default()
            });
            i += 1;
            continue;
        }

        // Regular paragraph (consume consecutive plain text lines)
        let mut para = vec![trimmed.to_string()];
        i += 1;
        while i < lines.len() {
            let next_raw = lines[i];
            let next = next_raw.trim();
            if next.is_empty()
                || next.starts_with('#')
                || next.starts_with("```")
                || next.starts_with('>')
                || is_markdown_divider(next)
                || parse_image_block(next).is_some()
                || parse_checklist_line(strip_indent(next_raw).trim_start()).is_some()
                || parse_bullet_line(strip_indent(next_raw).trim_start()).is_some()
                || parse_numbered_line(strip_indent(next_raw).trim_start()).is_some()
                || (next.contains('|')
                    && i + 1 < lines.len()
                    && is_table_separator_row(lines[i + 1].trim()))
            {
                break;
            }
            para.push(next.to_string());
            i += 1;
        }
        blocks.push(DocBlock {
            id: new_id("blk"),
            kind: BlockKind::Paragraph,
            text: para.join(" "),
            ..Default::default()
        });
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
        subtitle,
        icon: String::new(),
        blocks,
        comments: Vec::new(),
        updated_at: now_iso(),
        page_mode: true,
        font_family: "sans".into(),
    }
}

fn is_markdown_divider(s: &str) -> bool {
    let chars: Vec<char> = s.chars().filter(|c| !c.is_whitespace()).collect();
    if chars.len() < 3 {
        return false;
    }
    let first = chars[0];
    matches!(first, '-' | '*' | '_') && chars.iter().all(|&c| c == first)
}

fn strip_callout_prefix(trimmed: &str) -> Option<&str> {
    let after_gt = trimmed.strip_prefix('>')?.trim_start();
    for tag in ["[!NOTE]", "[!TIP]", "[!IMPORTANT]", "[!WARNING]", "[!CAUTION]", "[!CALLOUT]"] {
        if let Some(rest) = after_gt.strip_prefix(tag) {
            return Some(rest.trim_start());
        }
    }
    None
}

fn extract_leading_callout_icon(rest: &str) -> (String, String) {
    let mut chars = rest.chars();
    if let Some(first) = chars.next() {
        // Treat non-ASCII emoji / symbol as icon if followed by whitespace
        if !first.is_ascii() {
            let remaining = chars.as_str();
            if let Some(after_space) = remaining.strip_prefix(' ') {
                return (first.to_string(), after_space.trim_start().to_string());
            }
            // Handle emoji with variation selector like ⚠️
            if let Some(second) = remaining.chars().next() {
                if second == '\u{fe0f}' {
                    let after_vs = &remaining[second.len_utf8()..];
                    if let Some(after_space) = after_vs.strip_prefix(' ') {
                        return (
                            format!("{first}{second}"),
                            after_space.trim_start().to_string(),
                        );
                    }
                }
            }
        }
    }
    ("💡".into(), rest.to_string())
}

fn is_table_separator_row(s: &str) -> bool {
    if !s.contains('-') || !s.contains('|') {
        return false;
    }
    s.chars()
        .all(|c| matches!(c, '|' | '-' | ':' | ' ' | '\t'))
}

fn parse_table_row(s: &str) -> Vec<String> {
    let inner = s.trim().trim_start_matches('|').trim_end_matches('|');
    let mut cells = Vec::new();
    let mut cur = String::new();
    let mut escaped = false;
    for ch in inner.chars() {
        if escaped {
            cur.push(ch);
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == '|' {
            cells.push(cur.trim().to_string());
            cur.clear();
        } else {
            cur.push(ch);
        }
    }
    cells.push(cur.trim().to_string());
    cells
}

fn parse_checklist_line(s: &str) -> Option<(bool, &str)> {
    for prefix in ["- [x] ", "- [X] ", "* [x] ", "* [X] "] {
        if let Some(rest) = s.strip_prefix(prefix) {
            return Some((true, rest));
        }
    }
    for prefix in ["- [ ] ", "* [ ] "] {
        if let Some(rest) = s.strip_prefix(prefix) {
            return Some((false, rest));
        }
    }
    if s == "- [x]" || s == "- [X]" {
        return Some((true, ""));
    }
    if s == "- [ ]" {
        return Some((false, ""));
    }
    None
}

fn parse_bullet_line(s: &str) -> Option<&str> {
    for prefix in ["- ", "* ", "+ "] {
        if let Some(rest) = s.strip_prefix(prefix) {
            return Some(rest);
        }
    }
    None
}

fn parse_numbered_line(s: &str) -> Option<&str> {
    let dot_idx = s.find(". ")?;
    if dot_idx == 0 || dot_idx > 4 {
        return None;
    }
    if s[..dot_idx].chars().all(|c| c.is_ascii_digit()) {
        Some(&s[dot_idx + 2..])
    } else {
        None
    }
}

/// Escape HTML entities cleanly.
pub fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

/// Render plain text with HTML escaping and optional search match `<mark>` highlighting.
fn render_text_with_highlight(text: &str, highlight: Option<(&str, bool)>) -> String {
    let Some((query, case_sensitive)) = highlight else {
        return escape_html(text);
    };
    if query.is_empty() {
        return escape_html(text);
    }

    if case_sensitive {
        let mut out = String::new();
        let mut rest = text;
        while let Some(pos) = rest.find(query) {
            out.push_str(&escape_html(&rest[..pos]));
            out.push_str("<mark class=\"typo-mark\">");
            out.push_str(&escape_html(&rest[pos..pos + query.len()]));
            out.push_str("</mark>");
            rest = &rest[pos + query.len()..];
        }
        out.push_str(&escape_html(rest));
        out
    } else {
        // Case-insensitive char-safe matching
        let hay_chars: Vec<(usize, char)> = text.char_indices().collect();
        let needle_lower: Vec<char> = query.to_lowercase().chars().collect();
        if needle_lower.is_empty() {
            return escape_html(text);
        }
        let hay_lower: Vec<char> = text.chars().flat_map(|c| c.to_lowercase()).collect();
        // Simple fallback if unicode case folding changes length
        if hay_lower.len() != hay_chars.len() {
            return escape_html(text);
        }
        let mut out = String::new();
        let mut idx = 0usize;
        let mut last_byte = 0usize;
        while idx + needle_lower.len() <= hay_lower.len() {
            if hay_lower[idx..idx + needle_lower.len()] == needle_lower[..] {
                let start_byte = hay_chars[idx].0;
                let end_byte = if idx + needle_lower.len() < hay_chars.len() {
                    hay_chars[idx + needle_lower.len()].0
                } else {
                    text.len()
                };
                out.push_str(&escape_html(&text[last_byte..start_byte]));
                out.push_str("<mark class=\"typo-mark\">");
                out.push_str(&escape_html(&text[start_byte..end_byte]));
                out.push_str("</mark>");
                last_byte = end_byte;
                idx += needle_lower.len();
            } else {
                idx += 1;
            }
        }
        out.push_str(&escape_html(&text[last_byte..]));
        out
    }
}

/// Render inline Markdown (`**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, `[text](url)`)
/// to safe HTML with optional Find & Replace `<mark>` highlights.
pub fn render_inline_markdown_html(text: &str, highlight: Option<(&str, bool)>) -> String {
    let mut out = String::with_capacity(text.len() + 32);
    let bytes = text.as_bytes();
    let len = bytes.len();
    let mut i = 0usize;
    let mut plain_start = 0usize;

    let flush_plain = |out: &mut String, start: usize, end: usize| {
        if end > start {
            out.push_str(&render_text_with_highlight(&text[start..end], highlight));
        }
    };

    while i < len {
        // Inline code: `...`
        if bytes[i] == b'`' {
            if let Some(rel_end) = text[i + 1..].find('`') {
                if rel_end > 0 {
                    flush_plain(&mut out, plain_start, i);
                    let inner = &text[i + 1..i + 1 + rel_end];
                    out.push_str("<code class=\"typo-inline-code\">");
                    out.push_str(&render_text_with_highlight(inner, highlight));
                    out.push_str("</code>");
                    i = i + 1 + rel_end + 1;
                    plain_start = i;
                    continue;
                }
            }
        }

        // Bold: **...**
        if i + 1 < len && bytes[i] == b'*' && bytes[i + 1] == b'*' {
            if let Some(rel_end) = text[i + 2..].find("**") {
                if rel_end > 0 {
                    flush_plain(&mut out, plain_start, i);
                    let inner = &text[i + 2..i + 2 + rel_end];
                    out.push_str("<strong>");
                    out.push_str(&render_inline_markdown_html(inner, highlight));
                    out.push_str("</strong>");
                    i = i + 2 + rel_end + 2;
                    plain_start = i;
                    continue;
                }
            }
        }

        // Strikethrough: ~~...~~
        if i + 1 < len && bytes[i] == b'~' && bytes[i + 1] == b'~' {
            if let Some(rel_end) = text[i + 2..].find("~~") {
                if rel_end > 0 {
                    flush_plain(&mut out, plain_start, i);
                    let inner = &text[i + 2..i + 2 + rel_end];
                    out.push_str("<del>");
                    out.push_str(&render_inline_markdown_html(inner, highlight));
                    out.push_str("</del>");
                    i = i + 2 + rel_end + 2;
                    plain_start = i;
                    continue;
                }
            }
        }

        // Italic: *...*
        if bytes[i] == b'*' {
            if let Some(rel_end) = text[i + 1..].find('*') {
                if rel_end > 0 && !text[i + 1..i + 1 + rel_end].starts_with(' ') {
                    flush_plain(&mut out, plain_start, i);
                    let inner = &text[i + 1..i + 1 + rel_end];
                    out.push_str("<em>");
                    out.push_str(&render_text_with_highlight(inner, highlight));
                    out.push_str("</em>");
                    i = i + 1 + rel_end + 1;
                    plain_start = i;
                    continue;
                }
            }
        }

        // Link: [label](url)
        if bytes[i] == b'[' {
            if let Some(mid) = text[i + 1..].find("](") {
                let url_start = i + 1 + mid + 2;
                if let Some(end_paren) = text[url_start..].find(')') {
                    let label = &text[i + 1..i + 1 + mid];
                    let url = text[url_start..url_start + end_paren].trim();
                    if !label.is_empty() && is_safe_url(url) {
                        flush_plain(&mut out, plain_start, i);
                        out.push_str("<a class=\"typo-inline-link\" href=\"");
                        out.push_str(&escape_html(url));
                        out.push_str("\" target=\"_blank\" rel=\"noopener noreferrer\">");
                        out.push_str(&render_text_with_highlight(label, highlight));
                        out.push_str("</a>");
                        i = url_start + end_paren + 1;
                        plain_start = i;
                        continue;
                    }
                }
            }
        }

        // Advance one UTF-8 char
        let ch_len = text[i..].chars().next().map(|c| c.len_utf8()).unwrap_or(1);
        i += ch_len;
    }

    flush_plain(&mut out, plain_start, len);
    out.replace('\n', "<br/>")
}

/// Strip inline markdown markers for plain-text word counts and PDF rendering.
pub fn strip_inline_markdown(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let bytes = text.as_bytes();
    let len = bytes.len();
    let mut i = 0usize;

    while i < len {
        if bytes[i] == b'`' {
            if let Some(rel_end) = text[i + 1..].find('`') {
                out.push_str(&text[i + 1..i + 1 + rel_end]);
                i += rel_end + 2;
                continue;
            }
        }
        if i + 1 < len && bytes[i] == b'*' && bytes[i + 1] == b'*' {
            if let Some(rel_end) = text[i + 2..].find("**") {
                out.push_str(&text[i + 2..i + 2 + rel_end]);
                i += rel_end + 4;
                continue;
            }
        }
        if i + 1 < len && bytes[i] == b'~' && bytes[i + 1] == b'~' {
            if let Some(rel_end) = text[i + 2..].find("~~") {
                out.push_str(&text[i + 2..i + 2 + rel_end]);
                i += rel_end + 4;
                continue;
            }
        }
        if bytes[i] == b'*' {
            if let Some(rel_end) = text[i + 1..].find('*') {
                if rel_end > 0 && !text[i + 1..i + 1 + rel_end].starts_with(' ') {
                    out.push_str(&text[i + 1..i + 1 + rel_end]);
                    i += rel_end + 2;
                    continue;
                }
            }
        }
        if bytes[i] == b'[' {
            if let Some(mid) = text[i + 1..].find("](") {
                let url_start = i + 1 + mid + 2;
                if let Some(end_paren) = text[url_start..].find(')') {
                    out.push_str(&text[i + 1..i + 1 + mid]);
                    i = url_start + end_paren + 1;
                    continue;
                }
            }
        }
        let ch = text[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Export a `TypoDoc` as a standalone, Word-compatible, styled HTML document.
pub fn doc_to_html(doc: &TypoDoc) -> String {
    let mut body = String::new();
    let title_esc = escape_html(&doc.title);
    let sub_esc = escape_html(&doc.subtitle);

    if !doc.title.trim().is_empty() || !doc.subtitle.trim().is_empty() {
        body.push_str("<header class=\"doc-header\">\n");
        if !doc.title.trim().is_empty() {
            body.push_str(&format!("<h1 class=\"doc-title\">{title_esc}</h1>\n"));
        }
        if !doc.subtitle.trim().is_empty() {
            body.push_str(&format!("<p class=\"doc-subtitle\">{sub_esc}</p>\n"));
        }
        body.push_str("</header>\n");
    }
    body.push_str("<main class=\"doc-body\">\n");

    let align_attr = |block: &DocBlock| -> String {
        match block.align.as_deref() {
            Some("center") => " style=\"text-align:center\"".into(),
            Some("right") => " style=\"text-align:right\"".into(),
            Some("justify") => " style=\"text-align:justify\"".into(),
            _ => String::new(),
        }
    };

    for (idx, block) in doc.blocks.iter().enumerate() {
        let a_attr = align_attr(block);
        let rich = crate::rich_dom::block_rich_html(block);
        match block.kind {
            BlockKind::Heading1 => {
                body.push_str(&format!("<h1{a_attr}>{rich}</h1>\n"));
            }
            BlockKind::Heading2 => {
                body.push_str(&format!("<h2{a_attr}>{rich}</h2>\n"));
            }
            BlockKind::Heading3 => {
                body.push_str(&format!("<h3{a_attr}>{rich}</h3>\n"));
            }
            BlockKind::Paragraph => {
                if let Some((alt, url)) = parse_image_block(&block.text) {
                    if is_safe_url(&url) {
                        let w = crate::rich_dom::image_width_percent(block);
                        let cap_html = if alt.trim().is_empty() {
                            String::new()
                        } else {
                            format!("<figcaption>{}</figcaption>", escape_html(&alt))
                        };
                        body.push_str(&format!(
                            "<figure class=\"doc-figure\"><img src=\"{}\" alt=\"{}\" style=\"width:{w}%\"/>{cap_html}</figure>\n",
                            escape_html(&url),
                            escape_html(&alt),
                        ));
                    } else {
                        body.push_str(&format!("<p{a_attr}>{}</p>\n", escape_html(&block.text)));
                    }
                } else {
                    body.push_str(&format!("<p{a_attr}>{rich}</p>\n"));
                }
            }
            BlockKind::BulletList => {
                let lvl = indent_level(&block.text);
                let bullet = match lvl {
                    0 => "&bull;",
                    1 => "&#9702;",
                    _ => "&#9642;",
                };
                body.push_str(&format!(
                    "<div class=\"doc-list\" style=\"padding-left:{}px\"><span class=\"marker\">{bullet}</span><span>{rich}</span></div>\n",
                    lvl * 24,
                ));
            }
            BlockKind::NumberedList => {
                let lvl = indent_level(&block.text);
                let marker = format_numbered_marker(numbered_list_index(&doc.blocks, idx), lvl);
                body.push_str(&format!(
                    "<div class=\"doc-list\" style=\"padding-left:{}px\"><span class=\"marker\">{}</span><span>{rich}</span></div>\n",
                    lvl * 24,
                    escape_html(&marker),
                ));
            }
            BlockKind::Checklist => {
                let lvl = indent_level(&block.text);
                let cls = if block.checked { "doc-check checked" } else { "doc-check" };
                let box_ch = if block.checked { "&#9745;" } else { "&#9744;" };
                body.push_str(&format!(
                    "<div class=\"{cls}\" style=\"padding-left:{}px\"><span class=\"chk\">{box_ch}</span><span>{rich}</span></div>\n",
                    lvl * 24,
                ));
            }
            BlockKind::Quote => {
                body.push_str(&format!("<blockquote{a_attr}>{rich}</blockquote>\n"));
            }
            BlockKind::Callout => {
                body.push_str(&format!(
                    "<div class=\"doc-callout\"{a_attr}><div>{rich}</div></div>\n",
                ));
            }
            BlockKind::Code => {
                body.push_str(&format!(
                    "<pre><code>{}</code></pre>\n",
                    escape_html(&block.text)
                ));
            }
            BlockKind::Divider => {
                body.push_str("<hr/>\n");
            }
            BlockKind::Table => {
                if !block.table_rows.is_empty() {
                    body.push_str("<table><thead><tr>");
                    for cell in &block.table_rows[0] {
                        body.push_str(&format!(
                            "<th>{}</th>",
                            render_inline_markdown_html(cell, None)
                        ));
                    }
                    body.push_str("</tr></thead><tbody>");
                    for row in block.table_rows.iter().skip(1) {
                        body.push_str("<tr>");
                        for cell in row {
                            body.push_str(&format!(
                                "<td>{}</td>",
                                render_inline_markdown_html(cell, None)
                            ));
                        }
                        body.push_str("</tr>");
                    }
                    body.push_str("</tbody></table>\n");
                }
            }
        }
    }

    body.push_str("</main>");

    let font_stack = match doc.font_family.as_str() {
        "serif" => "\"Source Serif 4\", Georgia, Cambria, serif",
        "mono" => "\"JetBrains Mono\", ui-monospace, SFMono-Regular, Menlo, monospace",
        _ => "\"Inter\", -apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif",
    };

    format!(
        r##"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>{title_esc}</title>
<style>
:root {{
  color-scheme: light;
  --bg: #F5F5F7; --surface: #FFFFFF; --subtle: #F7F7F5;
  --text: #1D1D1F; --muted: #5C5B57; --border: rgba(55,53,47,0.12); --accent: #0071E3;
}}
body {{
  margin: 0; padding: 40px 20px 72px; background: var(--bg); color: var(--text);
  font-family: {font_stack}; line-height: 1.65; font-size: 15px;
}}
.page {{
  max-width: 816px; margin: 0 auto; background: var(--surface);
  border: 1px solid var(--border); padding: 72px 84px;
  box-shadow: 0 2px 12px rgba(0,0,0,0.04);
}}
.doc-title {{ font-size: 28px; line-height: 1.25; letter-spacing: -0.025em; margin: 0 0 8px; }}
.doc-subtitle {{ font-size: 15px; color: var(--muted); margin: 0 0 24px; }}
h1 {{ font-size: 26px; margin: 24px 0 8px; letter-spacing: -0.025em; }}
h2 {{ font-size: 20px; margin: 20px 0 6px; letter-spacing: -0.018em; }}
h3 {{ font-size: 17px; margin: 16px 0 4px; }}
p {{ margin: 0 0 10px; }}
.doc-list, .doc-check {{ display: flex; gap: 10px; margin: 4px 0; }}
.doc-list .marker {{ color: var(--muted); font-weight: 500; min-width: 18px; }}
.doc-check.checked span:last-child {{ text-decoration: line-through; color: var(--muted); }}
blockquote {{ margin: 14px 0; padding: 6px 16px; border-left: 2.5px solid var(--border); color: var(--muted); font-style: italic; }}
.doc-callout {{ padding: 12px 16px; border-radius: 8px; background: var(--subtle); border: 1px solid var(--border); margin: 12px 0; }}
pre {{ background: var(--subtle); padding: 14px 16px; border-radius: 8px; overflow-x: auto; font-size: 13px; border: 1px solid var(--border); }}
code {{ font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }}
.typo-inline-code {{ background: var(--subtle); padding: 1px 5px; border-radius: 4px; }}
a {{ color: var(--accent); text-decoration: underline; }}
hr {{ border: none; border-top: 1px solid var(--border); margin: 22px 0; }}
table {{ width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 14px; }}
th, td {{ border: 1px solid var(--border); padding: 8px 11px; text-align: left; }}
th {{ background: var(--subtle); font-weight: 600; }}
.doc-figure {{ margin: 18px 0; text-align: center; }}
.doc-figure img {{ max-width: 100%; border-radius: 6px; }}
.doc-figure figcaption {{ font-size: 12.5px; color: var(--muted); margin-top: 6px; }}
@media print {{ body {{ background: #fff; padding: 0; }} .page {{ box-shadow: none; border: none; padding: 0; max-width: 100%; }} }}
</style>
</head>
<body>
<article class="page">
{body}
</article>
</body>
</html>
"##
    )
}

/// Live document telemetry for the quiet footer bar and word-count summary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocStats {
    pub words: usize,
    pub chars: usize,
    pub pages: usize,
    pub blocks: usize,
    pub reading_mins: usize,
    pub headings: usize,
    pub checklist_done: usize,
    pub checklist_total: usize,
}

pub fn compute_stats(doc: &TypoDoc) -> DocStats {
    let mut words = 0usize;
    let mut chars = 0usize;
    let mut headings = 0usize;
    let mut checklist_done = 0usize;
    let mut checklist_total = 0usize;

    let mut count_plain = |plain: &str| {
        words += plain.split_whitespace().count();
        chars += plain.chars().count();
    };

    if !doc.subtitle.trim().is_empty() {
        count_plain(&strip_inline_markdown(&doc.subtitle));
    }

    for b in &doc.blocks {
        match b.kind {
            BlockKind::Heading1 | BlockKind::Heading2 | BlockKind::Heading3 => {
                headings += 1;
                count_plain(&crate::rich_dom::block_clean_plain_text(b));
            }
            BlockKind::Checklist => {
                checklist_total += 1;
                if b.checked {
                    checklist_done += 1;
                }
                count_plain(&crate::rich_dom::block_clean_plain_text(b));
            }
            BlockKind::BulletList | BlockKind::NumberedList => {
                count_plain(&crate::rich_dom::block_clean_plain_text(b));
            }
            BlockKind::Table => {
                for row in &b.table_rows {
                    for cell in row {
                        count_plain(&strip_inline_markdown(cell));
                    }
                }
            }
            BlockKind::Divider => {}
            BlockKind::Paragraph => {
                if let Some((alt, _)) = parse_image_block(&b.text) {
                    count_plain(&alt);
                } else {
                    count_plain(&crate::rich_dom::block_clean_plain_text(b));
                }
            }
            _ => count_plain(&crate::rich_dom::block_clean_plain_text(b)),
        }
    }

    let reading_mins = if words == 0 {
        0
    } else {
        words.div_ceil(220).max(1)
    };
    let pages = if words == 0 {
        1
    } else {
        words.div_ceil(450).max(1)
    };

    DocStats {
        words,
        chars,
        pages,
        blocks: doc.blocks.len(),
        reading_mins,
        headings,
        checklist_done,
        checklist_total,
    }
}

pub fn productivity_quip(words: usize, subtle: bool) -> &'static str {
    if subtle {
        return match words {
            0 => "Ready to draft.",
            1..=100 => "Concise draft.",
            101..=400 => "Solid progress.",
            _ => "Detailed document.",
        };
    }
    match words {
        0 => "A pristine void of limitless synergy.",
        1..=45 => "Short enough to survive a Slack thread.",
        46..=150 => "Officially longer than the meeting agenda it replaces.",
        151..=350 => "Substantial enough to earn a nod in Q4 review.",
        351..=700 => "Approaching thought-leadership velocity.",
        _ => "Full manifesto achieved. Finance is nervously taking notes.",
    }
}

/// Location of a match in Find & Replace.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MatchTarget {
    BlockText {
        block_id: String,
        block_idx: usize,
        byte_start: usize,
        byte_end: usize,
    },
    TableCell {
        block_id: String,
        block_idx: usize,
        row: usize,
        col: usize,
        byte_start: usize,
        byte_end: usize,
    },
}

impl MatchTarget {
    pub fn block_id(&self) -> &str {
        match self {
            MatchTarget::BlockText { block_id, .. } | MatchTarget::TableCell { block_id, .. } => {
                block_id
            }
        }
    }
}

/// Find all occurrences of `query` across all document blocks and table cells.
pub fn find_matches(doc: &TypoDoc, query: &str, case_sensitive: bool) -> Vec<MatchTarget> {
    if query.is_empty() {
        return Vec::new();
    }
    let mut matches = Vec::new();

    for (block_idx, block) in doc.blocks.iter().enumerate() {
        if block.kind == BlockKind::Table {
            for (row_idx, row) in block.table_rows.iter().enumerate() {
                for (col_idx, cell) in row.iter().enumerate() {
                    for (start, end) in find_byte_spans(cell, query, case_sensitive) {
                        matches.push(MatchTarget::TableCell {
                            block_id: block.id.clone(),
                            block_idx,
                            row: row_idx,
                            col: col_idx,
                            byte_start: start,
                            byte_end: end,
                        });
                    }
                }
            }
        } else if block.kind != BlockKind::Divider {
            for (start, end) in find_byte_spans(&block.text, query, case_sensitive) {
                matches.push(MatchTarget::BlockText {
                    block_id: block.id.clone(),
                    block_idx,
                    byte_start: start,
                    byte_end: end,
                });
            }
        }
    }

    matches
}

fn find_byte_spans(haystack: &str, needle: &str, case_sensitive: bool) -> Vec<(usize, usize)> {
    if needle.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    if case_sensitive {
        let mut offset = 0usize;
        while let Some(pos) = haystack[offset..].find(needle) {
            let start = offset + pos;
            let end = start + needle.len();
            out.push((start, end));
            offset = end;
        }
    } else {
        let hay_chars: Vec<(usize, char)> = haystack.char_indices().collect();
        let hay_lower: Vec<char> = haystack.chars().flat_map(|c| c.to_lowercase()).collect();
        let needle_lower: Vec<char> = needle.to_lowercase().chars().collect();
        if hay_lower.len() != hay_chars.len() || needle_lower.is_empty() {
            return out;
        }
        let mut idx = 0usize;
        while idx + needle_lower.len() <= hay_lower.len() {
            if hay_lower[idx..idx + needle_lower.len()] == needle_lower[..] {
                let start = hay_chars[idx].0;
                let end = if idx + needle_lower.len() < hay_chars.len() {
                    hay_chars[idx + needle_lower.len()].0
                } else {
                    haystack.len()
                };
                out.push((start, end));
                idx += needle_lower.len();
            } else {
                idx += 1;
            }
        }
    }
    out
}

/// Replace a single match inside `doc`, returning true if applied.
pub fn replace_single_match(doc: &mut TypoDoc, target: &MatchTarget, replacement: &str) -> bool {
    match target {
        MatchTarget::BlockText {
            block_idx,
            byte_start,
            byte_end,
            ..
        } => {
            if let Some(block) = doc.blocks.get_mut(*block_idx) {
                if *byte_end <= block.text.len()
                    && block.text.is_char_boundary(*byte_start)
                    && block.text.is_char_boundary(*byte_end)
                {
                    let matched = block.text[*byte_start..*byte_end].to_string();
                    block.text.replace_range(*byte_start..*byte_end, replacement);
                    if let Some(ref html) = block.html {
                        let (next_html, n) =
                            replace_first_in_html_text_nodes(html, &matched, replacement);
                        if n > 0 {
                            block.html = Some(next_html);
                        } else {
                            block.html = None;
                        }
                    }
                    return true;
                }
            }
            false
        }
        MatchTarget::TableCell {
            block_idx,
            row,
            col,
            byte_start,
            byte_end,
            ..
        } => {
            if let Some(cell) = doc
                .blocks
                .get_mut(*block_idx)
                .and_then(|b| b.table_rows.get_mut(*row))
                .and_then(|r| r.get_mut(*col))
            {
                if *byte_end <= cell.len()
                    && cell.is_char_boundary(*byte_start)
                    && cell.is_char_boundary(*byte_end)
                {
                    cell.replace_range(*byte_start..*byte_end, replacement);
                    return true;
                }
            }
            false
        }
    }
}

/// Replace every match of `query` with `replacement` across the document. Returns count replaced.
pub fn replace_all_matches(
    doc: &mut TypoDoc,
    query: &str,
    replacement: &str,
    case_sensitive: bool,
) -> usize {
    if query.is_empty() {
        return 0;
    }
    let mut total = 0usize;
    for block in &mut doc.blocks {
        if block.kind == BlockKind::Table {
            for row in &mut block.table_rows {
                for cell in row {
                    let (next, n) = replace_in_string(cell, query, replacement, case_sensitive);
                    if n > 0 {
                        *cell = next;
                        total += n;
                    }
                }
            }
        } else if block.kind != BlockKind::Divider {
            let (next, n) = replace_in_string(&block.text, query, replacement, case_sensitive);
            if n > 0 {
                block.text = next;
                if let Some(ref html) = block.html {
                    let (next_html, hn) =
                        replace_all_in_html_text_nodes(html, query, replacement, case_sensitive);
                    if hn > 0 {
                        block.html = Some(next_html);
                    } else {
                        block.html = None;
                    }
                }
                total += n;
            }
        }
    }
    total
}

fn replace_first_in_html_text_nodes(html: &str, query: &str, replacement: &str) -> (String, usize) {
    let mut out = String::with_capacity(html.len());
    let mut i = 0;
    let mut replaced = 0usize;
    let esc_repl = escape_html(replacement);
    while i < html.len() {
        if html.as_bytes()[i] == b'<' {
            if let Some(rel) = html[i..].find('>') {
                out.push_str(&html[i..=i + rel]);
                i += rel + 1;
                continue;
            }
        }
        let next_lt = html[i..].find('<').unwrap_or(html.len() - i);
        let chunk = &html[i..i + next_lt];
        if replaced == 0 {
            if let Some(pos) = chunk.find(query) {
                out.push_str(&chunk[..pos]);
                out.push_str(&esc_repl);
                out.push_str(&chunk[pos + query.len()..]);
                replaced = 1;
            } else {
                out.push_str(chunk);
            }
        } else {
            out.push_str(chunk);
        }
        i += next_lt;
    }
    (out, replaced)
}

fn replace_all_in_html_text_nodes(
    html: &str,
    query: &str,
    replacement: &str,
    case_sensitive: bool,
) -> (String, usize) {
    let mut out = String::with_capacity(html.len());
    let mut i = 0;
    let mut total = 0usize;
    let esc_repl = escape_html(replacement);
    while i < html.len() {
        if html.as_bytes()[i] == b'<' {
            if let Some(rel) = html[i..].find('>') {
                out.push_str(&html[i..=i + rel]);
                i += rel + 1;
                continue;
            }
        }
        let next_lt = html[i..].find('<').unwrap_or(html.len() - i);
        let chunk = &html[i..i + next_lt];
        let (next, n) = replace_in_string(chunk, query, &esc_repl, case_sensitive);
        out.push_str(&next);
        total += n;
        i += next_lt;
    }
    (out, total)
}

fn replace_in_string(
    input: &str,
    query: &str,
    replacement: &str,
    case_sensitive: bool,
) -> (String, usize) {
    let spans = find_byte_spans(input, query, case_sensitive);
    if spans.is_empty() {
        return (input.to_string(), 0);
    }
    let mut out = String::with_capacity(input.len());
    let mut last = 0usize;
    for (start, end) in &spans {
        out.push_str(&input[last..*start]);
        out.push_str(replacement);
        last = *end;
    }
    out.push_str(&input[last..]);
    (out, spans.len())
}
