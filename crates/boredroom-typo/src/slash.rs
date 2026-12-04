use boredroom_core::BlockKind;

/// Action triggered from the `/` Slash Command Menu or `+` gutter button.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SlashAction {
    Block(BlockKind),
    InlineImage,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SlashCommand {
    pub id: &'static str,
    pub badge: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    pub keywords: &'static str,
    pub action: SlashAction,
}

pub const SLASH_COMMANDS: &[SlashCommand] = &[
    SlashCommand {
        id: "p",
        badge: "P",
        label: "Normal Text",
        description: "Plain body paragraph",
        keywords: "text paragraph body plain normal p",
        action: SlashAction::Block(BlockKind::Paragraph),
    },
    SlashCommand {
        id: "h1",
        badge: "H1",
        label: "Heading 1",
        description: "Large section heading",
        keywords: "heading h1 title section large",
        action: SlashAction::Block(BlockKind::Heading1),
    },
    SlashCommand {
        id: "h2",
        badge: "H2",
        label: "Heading 2",
        description: "Medium subsection heading",
        keywords: "heading h2 subtitle medium",
        action: SlashAction::Block(BlockKind::Heading2),
    },
    SlashCommand {
        id: "h3",
        badge: "H3",
        label: "Heading 3",
        description: "Small detail heading",
        keywords: "heading h3 small sub",
        action: SlashAction::Block(BlockKind::Heading3),
    },
    SlashCommand {
        id: "bullet",
        badge: "•",
        label: "Bullet List",
        description: "Unordered list item",
        keywords: "bullet list ul unordered dot",
        action: SlashAction::Block(BlockKind::BulletList),
    },
    SlashCommand {
        id: "numbered",
        badge: "1.",
        label: "Numbered List",
        description: "Ordered list item",
        keywords: "numbered ordered list ol steps 1",
        action: SlashAction::Block(BlockKind::NumberedList),
    },
    SlashCommand {
        id: "checklist",
        badge: "☑",
        label: "Checklist",
        description: "Interactive checkbox task",
        keywords: "checklist todo task checkbox check",
        action: SlashAction::Block(BlockKind::Checklist),
    },
    SlashCommand {
        id: "quote",
        badge: "❝",
        label: "Quote",
        description: "Indented blockquote",
        keywords: "quote blockquote citation call",
        action: SlashAction::Block(BlockKind::Quote),
    },
    SlashCommand {
        id: "callout",
        badge: "💡",
        label: "Callout",
        description: "Highlighted note box",
        keywords: "callout note tip warning box alert info",
        action: SlashAction::Block(BlockKind::Callout),
    },
    SlashCommand {
        id: "code",
        badge: "</>",
        label: "Code Block",
        description: "Monospace code block",
        keywords: "code snippet pre mono rust script",
        action: SlashAction::Block(BlockKind::Code),
    },
    SlashCommand {
        id: "table",
        badge: "⊞",
        label: "Table",
        description: "Editable rows and columns",
        keywords: "table grid rows columns spreadsheet matrix",
        action: SlashAction::Block(BlockKind::Table),
    },
    SlashCommand {
        id: "image",
        badge: "🖼️",
        label: "Image",
        description: "Upload image or embed from URL",
        keywords: "image img photo picture embed diagram media",
        action: SlashAction::InlineImage,
    },
    SlashCommand {
        id: "divider",
        badge: "—",
        label: "Divider",
        description: "Horizontal line separator",
        keywords: "divider hr line rule separator break",
        action: SlashAction::Block(BlockKind::Divider),
    },
];

/// Filter slash commands by a query string (the text typed after `/`).
pub fn filter_slash_commands(query: &str) -> Vec<SlashCommand> {
    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        return SLASH_COMMANDS.to_vec();
    }
    SLASH_COMMANDS
        .iter()
        .copied()
        .filter(|cmd| {
            cmd.id.contains(&q)
                || cmd.label.to_ascii_lowercase().contains(&q)
                || cmd.description.to_ascii_lowercase().contains(&q)
                || cmd.keywords.contains(&q)
        })
        .collect()
}

pub fn block_kind_label(kind: BlockKind) -> &'static str {
    match kind {
        BlockKind::Heading1 => "Heading 1",
        BlockKind::Heading2 => "Heading 2",
        BlockKind::Heading3 => "Heading 3",
        BlockKind::Paragraph => "Normal text",
        BlockKind::BulletList => "Bullet list",
        BlockKind::NumberedList => "Numbered list",
        BlockKind::Checklist => "Checklist",
        BlockKind::Quote => "Quote",
        BlockKind::Callout => "Callout",
        BlockKind::Code => "Code block",
        BlockKind::Divider => "Divider",
        BlockKind::Table => "Table",
    }
}

pub fn block_kind_code(kind: BlockKind) -> &'static str {
    match kind {
        BlockKind::Heading1 => "h1",
        BlockKind::Heading2 => "h2",
        BlockKind::Heading3 => "h3",
        BlockKind::Paragraph => "p",
        BlockKind::BulletList => "bullet",
        BlockKind::NumberedList => "numbered",
        BlockKind::Checklist => "checklist",
        BlockKind::Quote => "quote",
        BlockKind::Callout => "callout",
        BlockKind::Code => "code",
        BlockKind::Divider => "divider",
        BlockKind::Table => "table",
    }
}

pub fn block_kind_from_code(code: &str) -> Option<BlockKind> {
    match code {
        "h1" => Some(BlockKind::Heading1),
        "h2" => Some(BlockKind::Heading2),
        "h3" => Some(BlockKind::Heading3),
        "p" => Some(BlockKind::Paragraph),
        "bullet" => Some(BlockKind::BulletList),
        "numbered" => Some(BlockKind::NumberedList),
        "checklist" => Some(BlockKind::Checklist),
        "quote" => Some(BlockKind::Quote),
        "callout" => Some(BlockKind::Callout),
        "code" => Some(BlockKind::Code),
        "divider" => Some(BlockKind::Divider),
        "table" => Some(BlockKind::Table),
        _ => None,
    }
}
