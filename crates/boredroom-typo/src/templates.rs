use boredroom_core::{
    new_id, now_iso, BlockKind, DocBlock, Slide, SlideDeck, SlideLayout, SlideTheme, ToastLevel,
    TypoDoc,
};
use boredroom_macros::{run_script, MacroAction, ToastLevel as MacroToastLevel};

use crate::markdown::{compute_stats, replace_all_matches, strip_indent};
use crate::rich_dom::block_clean_plain_text;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocTemplateKind {
    MeetingNotes,
    ProjectSpec,
    ExecutiveBrief,
    BlankPage,
}

impl DocTemplateKind {
    pub const ALL: [DocTemplateKind; 3] = [
        DocTemplateKind::MeetingNotes,
        DocTemplateKind::ProjectSpec,
        DocTemplateKind::ExecutiveBrief,
    ];

    pub fn name(self) -> &'static str {
        match self {
            DocTemplateKind::MeetingNotes => "Meeting Notes",
            DocTemplateKind::ProjectSpec => "Project Spec",
            DocTemplateKind::ExecutiveBrief => "Executive Brief",
            DocTemplateKind::BlankPage => "Blank Document",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            DocTemplateKind::MeetingNotes => "Agenda, decisions, and action items.",
            DocTemplateKind::ProjectSpec => "Goals, technical approach, milestones, and open questions.",
            DocTemplateKind::ExecutiveBrief => "Summary, key metrics table, and recommendation.",
            DocTemplateKind::BlankPage => "Start from a clean blank page.",
        }
    }
}

fn blk(kind: BlockKind, text: impl Into<String>) -> DocBlock {
    let t = text.into();
    DocBlock {
        id: new_id("blk"),
        kind,
        text: t,
        ..Default::default()
    }
}

fn rich_blk(kind: BlockKind, plain: impl Into<String>, html: impl Into<String>) -> DocBlock {
    DocBlock {
        id: new_id("blk"),
        kind,
        text: plain.into(),
        html: Some(html.into()),
        ..Default::default()
    }
}

/// Generate a clean, practical `TypoDoc` from a built-in template.
pub fn build_template_doc(kind: DocTemplateKind) -> TypoDoc {
    let ts = now_iso();
    let today = chrono::Utc::now().format("%Y-%m-%d").to_string();

    match kind {
        DocTemplateKind::MeetingNotes => TypoDoc {
            title: format!("Meeting Notes — {today}"),
            subtitle: String::new(),
            icon: String::new(),
            updated_at: ts,
            comments: Vec::new(),
            page_mode: true,
            font_family: "sans".into(),
            blocks: vec![
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Callout,
                    text: format!("Date: {today} · Attendees: · Facilitator:"),
                    html: Some(format!(
                        "<strong>Date:</strong> {today} &nbsp;·&nbsp; <strong>Attendees:</strong> &nbsp;·&nbsp; <strong>Facilitator:</strong>"
                    )),
                    callout_icon: Some("📌".into()),
                    ..Default::default()
                },
                blk(BlockKind::Heading1, "Agenda"),
                blk(BlockKind::NumberedList, "Review progress since last sync"),
                blk(BlockKind::NumberedList, "Walk through open blockers and dependencies"),
                blk(BlockKind::NumberedList, "Confirm owners and next milestones"),
                blk(BlockKind::Heading2, "Notes & Decisions"),
                rich_blk(
                    BlockKind::BulletList,
                    "Decision: Capture agreed outcomes here.",
                    "<strong>Decision:</strong> Capture agreed outcomes here.",
                ),
                blk(BlockKind::BulletList, "Add discussion context or links to supporting docs."),
                blk(BlockKind::Heading2, "Action Items"),
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Checklist,
                    text: "Share meeting recap with stakeholders".into(),
                    checked: false,
                    ..Default::default()
                },
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Checklist,
                    text: "Follow up on open design review items".into(),
                    checked: false,
                    ..Default::default()
                },
            ],
        },
        DocTemplateKind::ProjectSpec => TypoDoc {
            title: "Project Specification".into(),
            subtitle: String::new(),
            icon: String::new(),
            updated_at: ts,
            comments: Vec::new(),
            page_mode: true,
            font_family: "sans".into(),
            blocks: vec![
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Callout,
                    text: format!("Status: Draft · Owner: · Last updated: {today}"),
                    html: Some(format!(
                        "<strong>Status:</strong> Draft &nbsp;·&nbsp; <strong>Owner:</strong> &nbsp;·&nbsp; <strong>Updated:</strong> {today}"
                    )),
                    callout_icon: Some("💡".into()),
                    ..Default::default()
                },
                blk(BlockKind::Heading1, "Overview & Goals"),
                blk(
                    BlockKind::Paragraph,
                    "Describe the problem being solved, target users, and how success will be measured.",
                ),
                blk(BlockKind::Heading2, "Scope"),
                rich_blk(
                    BlockKind::BulletList,
                    "In scope: Core workflow, data persistence, and export support.",
                    "<strong>In scope:</strong> Core workflow, data persistence, and export support.",
                ),
                rich_blk(
                    BlockKind::BulletList,
                    "Out of scope: Features deferred to a later milestone.",
                    "<strong>Out of scope:</strong> Features deferred to a later milestone.",
                ),
                blk(BlockKind::Heading2, "Milestones"),
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Table,
                    table_rows: vec![
                        vec!["Milestone".into(), "Deliverable".into(), "Owner".into(), "Target Date".into()],
                        vec!["Phase 1".into(), "Design & prototype".into(), "Design".into(), "Week 1".into()],
                        vec!["Phase 2".into(), "Core implementation".into(), "Engineering".into(), "Week 3".into()],
                        vec!["Phase 3".into(), "QA & launch".into(), "Product".into(), "Week 4".into()],
                    ],
                    ..Default::default()
                },
                blk(BlockKind::Heading2, "Open Questions"),
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Checklist,
                    text: "Confirm edge-case behavior with engineering and design".into(),
                    checked: false,
                    ..Default::default()
                },
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Checklist,
                    text: "Finalize rollout checklist and monitoring metrics".into(),
                    checked: false,
                    ..Default::default()
                },
            ],
        },
        DocTemplateKind::ExecutiveBrief => TypoDoc {
            title: "Executive Brief".into(),
            subtitle: String::new(),
            icon: String::new(),
            updated_at: ts,
            comments: Vec::new(),
            page_mode: true,
            font_family: "sans".into(),
            blocks: vec![
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Callout,
                    text: "Recommendation: Summarize the proposed decision and expected outcome in two sentences.".into(),
                    html: Some(
                        "<strong>Recommendation:</strong> Summarize the proposed decision and expected outcome in two sentences.".into()
                    ),
                    callout_icon: Some("💡".into()),
                    ..Default::default()
                },
                blk(BlockKind::Heading1, "Strategic Context"),
                blk(
                    BlockKind::Paragraph,
                    "Outline the current state, key constraints, and why action is needed now.",
                ),
                blk(BlockKind::Heading2, "Projected Impact & Owners"),
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Table,
                    table_rows: vec![
                        vec!["Metric".into(), "Baseline".into(), "Target".into(), "Owner".into()],
                        vec!["Cycle Time".into(), "5 days".into(), "2 days".into(), "Operations".into()],
                        vec!["Customer NPS".into(), "48".into(), "62".into(), "Product".into()],
                        vec!["Operating Cost".into(), "$42k/qtr".into(), "$28k/qtr".into(), "Finance".into()],
                    ],
                    ..Default::default()
                },
                blk(BlockKind::Heading2, "Risks & Mitigations"),
                rich_blk(
                    BlockKind::BulletList,
                    "Rollout risk: Phase deployment across pilot teams before general availability.",
                    "<strong>Rollout risk:</strong> Phase deployment across pilot teams before general availability.",
                ),
                rich_blk(
                    BlockKind::BulletList,
                    "Data continuity: Maintain automated snapshots and portable exports.",
                    "<strong>Data continuity:</strong> Maintain automated snapshots and portable exports.",
                ),
                blk(BlockKind::Divider, ""),
                blk(BlockKind::Heading2, "Next Steps"),
                DocBlock {
                    id: new_id("blk"),
                    kind: BlockKind::Checklist,
                    text: "Review budget allocation and sign off on Phase 1".into(),
                    checked: false,
                    ..Default::default()
                },
            ],
        },
        DocTemplateKind::BlankPage => TypoDoc {
            title: "Untitled document".into(),
            subtitle: String::new(),
            icon: String::new(),
            updated_at: ts,
            comments: Vec::new(),
            page_mode: true,
            font_family: "sans".into(),
            blocks: vec![blk(BlockKind::Paragraph, "")],
        },
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TypoMacroKind {
    CleanWhitespace,
    AppendWordCountSummary,
    SortChecklistsOpenFirst,
    TidyHeadings,
}

impl TypoMacroKind {
    pub const ALL: [TypoMacroKind; 4] = [
        TypoMacroKind::CleanWhitespace,
        TypoMacroKind::AppendWordCountSummary,
        TypoMacroKind::SortChecklistsOpenFirst,
        TypoMacroKind::TidyHeadings,
    ];

    pub fn name(self) -> &'static str {
        match self {
            TypoMacroKind::CleanWhitespace => "Clean Whitespace",
            TypoMacroKind::AppendWordCountSummary => "Append Word Count Summary",
            TypoMacroKind::SortChecklistsOpenFirst => "Sort Checklists (Open First)",
            TypoMacroKind::TidyHeadings => "Tidy Heading Spacing",
        }
    }

    pub fn description(self) -> &'static str {
        match self {
            TypoMacroKind::CleanWhitespace => "Collapses extra spaces and trims redundant empty blocks.",
            TypoMacroKind::AppendWordCountSummary => "Adds a summary callout with word count and reading time.",
            TypoMacroKind::SortChecklistsOpenFirst => "Moves unchecked items above completed ones.",
            TypoMacroKind::TidyHeadings => "Normalizes whitespace on headings.",
        }
    }
}

/// Run a built-in Typo macro in place, returning a clear summary message.
pub fn run_typo_macro(doc: &mut TypoDoc, kind: TypoMacroKind) -> String {
    match kind {
        TypoMacroKind::CleanWhitespace => clean_whitespace(doc),
        TypoMacroKind::AppendWordCountSummary => append_word_count_summary(doc),
        TypoMacroKind::SortChecklistsOpenFirst => sort_checklists_open_first(doc),
        TypoMacroKind::TidyHeadings => tidy_headings(doc),
    }
}

/// Trim trailing/leading spaces, collapse double spaces (preserving code & list indents),
/// and remove redundant consecutive empty paragraphs.
pub fn clean_whitespace(doc: &mut TypoDoc) -> String {
    let mut touched = 0usize;
    let orig_title = doc.title.clone();
    doc.title = collapse_inline_spaces(doc.title.trim());
    if doc.title != orig_title {
        touched += 1;
    }
    let orig_sub = doc.subtitle.clone();
    doc.subtitle = collapse_inline_spaces(doc.subtitle.trim());
    if doc.subtitle != orig_sub {
        touched += 1;
    }

    for block in &mut doc.blocks {
        match block.kind {
            BlockKind::Code | BlockKind::Divider => {}
            BlockKind::Table => {
                for row in &mut block.table_rows {
                    for cell in row {
                        let cleaned = collapse_inline_spaces(cell.trim());
                        if cleaned != *cell {
                            *cell = cleaned;
                            touched += 1;
                        }
                    }
                }
            }
            BlockKind::BulletList | BlockKind::NumberedList | BlockKind::Checklist => {
                let lvl = crate::markdown::indent_level(&block.text);
                let body = strip_indent(&block.text);
                let cleaned_body = collapse_inline_spaces(body.trim());
                let rebuilt = crate::markdown::set_indent(&cleaned_body, lvl);
                if rebuilt != block.text {
                    block.text = rebuilt;
                    block.html = None;
                    touched += 1;
                }
            }
            _ => {
                let cleaned: String = block
                    .text
                    .lines()
                    .map(|l| collapse_inline_spaces(l.trim()))
                    .collect::<Vec<_>>()
                    .join("\n")
                    .trim()
                    .to_string();
                if cleaned != block.text {
                    block.text = cleaned;
                    block.html = None;
                    touched += 1;
                }
            }
        }
    }

    let before_len = doc.blocks.len();
    let mut deduped: Vec<DocBlock> = Vec::with_capacity(doc.blocks.len());
    for b in doc.blocks.drain(..) {
        let is_empty_para = b.kind == BlockKind::Paragraph && b.text.trim().is_empty();
        let prev_empty_para = deduped
            .last()
            .is_some_and(|p| p.kind == BlockKind::Paragraph && p.text.trim().is_empty());
        if is_empty_para && prev_empty_para {
            continue;
        }
        deduped.push(b);
    }
    if deduped.is_empty() {
        deduped.push(blk(BlockKind::Paragraph, ""));
    }
    let removed = before_len.saturating_sub(deduped.len());
    doc.blocks = deduped;
    doc.updated_at = now_iso();

    format!("Cleaned {touched} field(s) and removed {removed} redundant blank block(s).")
}

fn collapse_inline_spaces(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev_space = false;
    for ch in s.chars() {
        if ch == ' ' || ch == '\t' {
            if !prev_space {
                out.push(' ');
                prev_space = true;
            }
        } else {
            out.push(ch);
            prev_space = false;
        }
    }
    out
}

/// Append a formatted Word Count & Reading Time summary callout to the end of the document.
pub fn append_word_count_summary(doc: &mut TypoDoc) -> String {
    let stats = compute_stats(doc);
    let stamp = chrono::Utc::now().format("%Y-%m-%d %H:%M UTC");
    let checklist_part = if stats.checklist_total > 0 {
        format!(
            " · Tasks: {}/{} done",
            stats.checklist_done, stats.checklist_total
        )
    } else {
        String::new()
    };
    let summary_text = format!(
        "Document Summary ({stamp}): {} words · {} characters · {} blocks · ~{} min read · {} heading(s){checklist_part}.",
        stats.words,
        stats.chars,
        stats.blocks,
        stats.reading_mins.max(1),
        stats.headings
    );
    let summary_html = format!(
        "<strong>Document Summary ({stamp}):</strong> {} words · {} characters · {} blocks · ~{} min read · {} heading(s){checklist_part}.",
        stats.words,
        stats.chars,
        stats.blocks,
        stats.reading_mins.max(1),
        stats.headings
    );
    if doc.blocks.last().map(|b| b.kind) != Some(BlockKind::Divider) {
        doc.blocks.push(blk(BlockKind::Divider, ""));
    }
    doc.blocks.push(DocBlock {
        id: new_id("blk"),
        kind: BlockKind::Callout,
        text: summary_text,
        html: Some(summary_html),
        callout_icon: Some("📈".into()),
        ..Default::default()
    });
    doc.updated_at = now_iso();
    format!(
        "Appended summary ({} words, ~{} min read).",
        stats.words,
        stats.reading_mins.max(1)
    )
}

/// Stable-sort contiguous Checklist block runs so unchecked tasks appear first.
pub fn sort_checklists_open_first(doc: &mut TypoDoc) -> String {
    let mut reordered_runs = 0usize;
    let mut i = 0usize;
    while i < doc.blocks.len() {
        if doc.blocks[i].kind != BlockKind::Checklist {
            i += 1;
            continue;
        }
        let start = i;
        while i < doc.blocks.len() && doc.blocks[i].kind == BlockKind::Checklist {
            i += 1;
        }
        let slice = &mut doc.blocks[start..i];
        let before: Vec<bool> = slice.iter().map(|b| b.checked).collect();
        slice.sort_by_key(|b| b.checked);
        let after: Vec<bool> = slice.iter().map(|b| b.checked).collect();
        if before != after {
            reordered_runs += 1;
        }
    }
    doc.updated_at = now_iso();
    if reordered_runs == 0 {
        "Checklists are already sorted with open items first.".into()
    } else {
        format!("Reordered {reordered_runs} checklist section(s) with open items first.")
    }
}

/// Normalize spacing and strip stray trailing colons/spaces on headings.
pub fn tidy_headings(doc: &mut TypoDoc) -> String {
    let mut fixed = 0usize;
    for b in &mut doc.blocks {
        if matches!(
            b.kind,
            BlockKind::Heading1 | BlockKind::Heading2 | BlockKind::Heading3
        ) {
            let trimmed = collapse_inline_spaces(b.text.trim())
                .trim_end_matches(':')
                .trim()
                .to_string();
            if trimmed != b.text {
                b.text = trimmed;
                b.html = None;
                fixed += 1;
            }
        }
    }
    doc.updated_at = now_iso();
    format!("Tidied {fixed} heading(s).")
}

/// Cross-app helper: convert a `TypoDoc` into a `SlideDeck` ready for Slideways.
pub fn doc_to_slide_deck(doc: &TypoDoc) -> SlideDeck {
    let mut slides = vec![Slide {
        id: new_id("sl"),
        layout: SlideLayout::TitleSlide,
        title: if doc.title.trim().is_empty() {
            "Untitled presentation".into()
        } else {
            doc.title.clone()
        },
        subtitle: doc.subtitle.clone(),
        ..Default::default()
    }];

    let mut cur_title: Option<String> = None;
    let mut cur_bullets: Vec<String> = Vec::new();
    let mut cur_notes: Vec<String> = Vec::new();

    let flush_slide = |slides: &mut Vec<Slide>,
                       title: &mut Option<String>,
                       bullets: &mut Vec<String>,
                       notes: &mut Vec<String>| {
        if let Some(t) = title.take() {
            slides.push(Slide {
                id: new_id("sl"),
                layout: SlideLayout::TitleBullets,
                title: t,
                subtitle: String::new(),
                bullets: std::mem::take(bullets),
                elements: Vec::new(),
                speaker_notes: std::mem::take(notes).join("\n"),
                accent_override: None,
            });
        }
    };

    for b in &doc.blocks {
        match b.kind {
            BlockKind::Heading1 | BlockKind::Heading2 => {
                flush_slide(&mut slides, &mut cur_title, &mut cur_bullets, &mut cur_notes);
                cur_title = Some(block_clean_plain_text(b));
            }
            BlockKind::Quote => {
                flush_slide(&mut slides, &mut cur_title, &mut cur_bullets, &mut cur_notes);
                slides.push(Slide {
                    id: new_id("sl"),
                    layout: SlideLayout::Quote,
                    title: block_clean_plain_text(b),
                    subtitle: doc.title.clone(),
                    ..Default::default()
                });
            }
            BlockKind::Divider => {}
            BlockKind::Table => {
                if cur_title.is_none() {
                    cur_title = Some("Summary Table".into());
                }
                for row in b.table_rows.iter().skip(1).take(5) {
                    cur_bullets.push(row.join(" — "));
                }
            }
            _ => {
                let text = block_clean_plain_text(b).trim().to_string();
                if text.is_empty() {
                    continue;
                }
                if cur_title.is_none() {
                    cur_title = Some("Key Points".into());
                }
                if cur_bullets.len() < 5 {
                    cur_bullets.push(text);
                } else {
                    cur_notes.push(text);
                }
            }
        }
    }
    flush_slide(&mut slides, &mut cur_title, &mut cur_bullets, &mut cur_notes);

    SlideDeck {
        title: format!("{} (Deck)", doc.title.trim()),
        theme: SlideTheme::MinimalLight,
        slides,
    }
}

/// Cross-app helper: extract the first Table block as CSV for Cellmate.
pub fn doc_first_table_to_csv(doc: &TypoDoc) -> Option<String> {
    let table = doc
        .blocks
        .iter()
        .find(|b| b.kind == BlockKind::Table && !b.table_rows.is_empty())?;
    let mut csv = String::new();
    for row in &table.table_rows {
        let escaped: Vec<String> = row
            .iter()
            .map(|cell| {
                if cell.contains(',') || cell.contains('"') || cell.contains('\n') {
                    format!("\"{}\"", cell.replace('"', "\"\""))
                } else {
                    cell.clone()
                }
            })
            .collect();
        csv.push_str(&escaped.join(","));
        csv.push('\n');
    }
    Some(csv)
}

/// Result of executing a `boredroom-macros` script against a `TypoDoc`.
#[derive(Debug, Clone, Default)]
pub struct MacroScriptOutcome {
    pub actions_applied: usize,
    pub trigger_confetti: bool,
    pub toasts: Vec<(ToastLevel, String, String, Option<String>)>,
}

/// Execute a Boredroom macro script (via `boredroom_macros::run_script`) directly on a `TypoDoc`.
pub fn apply_macro_script(doc: &mut TypoDoc, script: &str) -> Result<MacroScriptOutcome, String> {
    let result = run_script(script).map_err(|e| format!("{} ({})", e.clear, e.quip))?;
    let mut outcome = MacroScriptOutcome::default();

    for action in result.actions {
        match action {
            MacroAction::InsertHeading { level, text } => {
                let kind = match level {
                    1 => BlockKind::Heading1,
                    2 => BlockKind::Heading2,
                    _ => BlockKind::Heading3,
                };
                doc.blocks.push(blk(kind, text));
                outcome.actions_applied += 1;
            }
            MacroAction::InsertParagraph { text } => {
                doc.blocks.push(blk(BlockKind::Paragraph, text));
                outcome.actions_applied += 1;
            }
            MacroAction::InsertChecklist { items } => {
                for item in items {
                    doc.blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Checklist,
                        text: item,
                        checked: false,
                        ..Default::default()
                    });
                }
                outcome.actions_applied += 1;
            }
            MacroAction::InsertMeetingTemplate { title, attendees } => {
                if doc.title.trim().is_empty()
                    || doc.title.eq_ignore_ascii_case("Untitled document")
                {
                    doc.title = title.clone();
                }
                doc.blocks.push(blk(BlockKind::Heading1, title));
                if !attendees.is_empty() {
                    doc.blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Callout,
                        text: format!("Attendees: {}", attendees.join(", ")),
                        callout_icon: Some("🗓️".into()),
                        ..Default::default()
                    });
                }
                outcome.actions_applied += 1;
            }
            MacroAction::ReplaceText {
                find,
                replace,
                case_sensitive,
            } => {
                replace_all_matches(doc, &find, &replace, case_sensitive);
                outcome.actions_applied += 1;
            }
            MacroAction::CleanWhitespace => {
                clean_whitespace(doc);
                outcome.actions_applied += 1;
            }
            MacroAction::AppendWordCountSummary => {
                append_word_count_summary(doc);
                outcome.actions_applied += 1;
            }
            MacroAction::TriggerConfetti => {
                outcome.trigger_confetti = true;
            }
            MacroAction::ShowToast {
                level,
                title,
                detail,
                quip,
            } => {
                let mapped = match level {
                    MacroToastLevel::Info => ToastLevel::Info,
                    MacroToastLevel::Success => ToastLevel::Success,
                    MacroToastLevel::Warning => ToastLevel::Warning,
                    MacroToastLevel::Error => ToastLevel::Error,
                };
                outcome.toasts.push((mapped, title, detail, quip));
            }
            _ => {}
        }
    }

    if outcome.actions_applied > 0 {
        doc.updated_at = now_iso();
    }
    Ok(outcome)
}
