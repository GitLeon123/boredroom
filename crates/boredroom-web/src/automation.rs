use boredroom_core::{
    new_id, now_iso, AppId, BlockKind, BoredError, CrossAppEvent, DocBlock, MailFolder,
    MailWorkspace, ToastLevel as CoreToastLevel, TypoDoc,
};
use boredroom_macros::{
    run_script, MacroAction, MacroTargetApp, ToastLevel as MacroToastLevel,
};
use boredroom_storage::{WorkspaceContext, SAMPLE_MAIL_FILE_ID, SAMPLE_TYPO_FILE_ID};
use leptos::prelude::*;

#[derive(Debug, Clone)]
pub struct AutomationReport {
    pub succeeded: bool,
    pub steps_executed: usize,
    pub actions_applied: usize,
    pub trace_lines: Vec<String>,
    pub error: Option<BoredError>,
}

fn map_toast_level(lvl: MacroToastLevel) -> CoreToastLevel {
    match lvl {
        MacroToastLevel::Info => CoreToastLevel::Info,
        MacroToastLevel::Success => CoreToastLevel::Success,
        MacroToastLevel::Warning => CoreToastLevel::Warning,
        MacroToastLevel::Error => CoreToastLevel::Error,
    }
}

/// Execute any Boredroom Script via `boredroom_macros::run_script` and apply its actions
/// across `WorkspaceContext`, `VirtualDrive`, and active target apps.
pub fn execute_macro_script(
    ctx: WorkspaceContext,
    label: &str,
    script: &str,
) -> AutomationReport {
    let result = match run_script(script) {
        Ok(res) => res,
        Err(err) => {
            let bored_err = BoredError::new(
                format!("Line {}:{}: {}", err.line, err.col, err.clear),
                err.quip.clone(),
            );
            ctx.toast_error(&bored_err);
            return AutomationReport {
                succeeded: false,
                steps_executed: 0,
                actions_applied: 0,
                trace_lines: vec![format!("ERROR (line {}:{}): {}", err.line, err.col, err.clear)],
                error: Some(bored_err),
            };
        }
    };

    let mut trace_lines: Vec<String> = result
        .trace
        .iter()
        .map(|entry| format!("[step {}] {}", entry.step, entry.message))
        .collect();

    let mut has_cellmate = false;
    let mut typo_actions: Vec<MacroAction> = Vec::new();
    let mut mail_actions: Vec<MacroAction> = Vec::new();
    let mut emitted_toast = false;

    for action in &result.actions {
        trace_lines.push(format!("-> [{}] {}", action.target_app().label(), action.describe()));
        match action {
            MacroAction::CreateDocFromText { title, text } => {
                let blocks: Vec<DocBlock> = text
                    .split("\n\n")
                    .filter(|s| !s.trim().is_empty())
                    .map(|para| DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Paragraph,
                        text: para.trim().to_string(),
                        ..Default::default()
                    })
                    .collect();
                let doc = TypoDoc {
                    title: title.clone(),
                    subtitle: String::new(),
                    icon: String::new(),
                    blocks: if blocks.is_empty() {
                        vec![DocBlock {
                            id: new_id("blk"),
                            kind: BlockKind::Paragraph,
                            text: text.clone(),
                            ..Default::default()
                        }]
                    } else {
                        blocks
                    },
                    comments: Vec::new(),
                    updated_at: now_iso(),
                    page_mode: true,
                    font_family: "sans".into(),
                };
                let blocks_json = serde_json::to_string_pretty(&doc).unwrap_or_default();
                ctx.dispatch(CrossAppEvent::OpenInTypo {
                    title: title.clone(),
                    blocks_json,
                });
            }
            MacroAction::CreateSheetFromCsv { title, csv } => {
                ctx.dispatch(CrossAppEvent::OpenInCellmate {
                    title: title.clone(),
                    csv_or_rows: csv.clone(),
                });
            }
            MacroAction::TriggerConfetti => {
                ctx.trigger_confetti();
            }
            MacroAction::ShowToast {
                level,
                title,
                detail,
                quip,
            } => {
                emitted_toast = true;
                ctx.toast(
                    map_toast_level(*level),
                    title.clone(),
                    detail.clone(),
                    quip.clone(),
                );
            }
            other => match other.target_app() {
                MacroTargetApp::Cellmate => has_cellmate = true,
                MacroTargetApp::Typo => typo_actions.push(other.clone()),
                MacroTargetApp::ReplyAll => mail_actions.push(other.clone()),
                MacroTargetApp::CrossApp => {}
            },
        }
    }

    if !typo_actions.is_empty() {
        apply_typo_actions(ctx, &typo_actions);
    }

    if !mail_actions.is_empty() {
        apply_replyall_actions(ctx, &mail_actions);
        if let Some(refresh) = leptos::prelude::use_context::<crate::shell::ShellRefresh>() {
            refresh.0.update(|n| *n += 1);
        }
    }

    if has_cellmate {
        ctx.switch_app(AppId::Cellmate);
        ctx.dispatch(CrossAppEvent::MacroTriggered {
            label: label.to_string(),
            script: script.to_string(),
        });
    }

    if !emitted_toast {
        ctx.toast_info(
            format!("Macro finished: {label}"),
            format!("{} step(s)", result.steps_executed),
        );
    }

    AutomationReport {
        succeeded: true,
        steps_executed: result.steps_executed,
        actions_applied: result.actions.len(),
        trace_lines,
        error: None,
    }
}

fn apply_typo_actions(ctx: WorkspaceContext, actions: &[MacroAction]) {
    let target_file_id = ctx
        .active_file_id
        .get_untracked()
        .filter(|id| {
            ctx.drive
                .with_untracked(|d| d.get_file(id).is_some_and(|f| f.app == AppId::Typo && !f.trashed))
        })
        .or_else(|| {
            ctx.drive.with_untracked(|d| {
                d.get_file(SAMPLE_TYPO_FILE_ID)
                    .map(|f| f.id.clone())
                    .or_else(|| d.files_for_app(AppId::Typo).first().map(|f| f.id.clone()))
            })
        })
        .unwrap_or_else(|| ctx.create_blank_file_for_app(AppId::Typo).id);

    ctx.update_drive(|drive| {
        let mut doc: TypoDoc = drive
            .load_json_file(&target_file_id)
            .unwrap_or_else(|| TypoDoc {
                title: "Untitled document".into(),
                subtitle: String::new(),
                icon: String::new(),
                blocks: Vec::new(),
                comments: Vec::new(),
                updated_at: now_iso(),
                page_mode: true,
                font_family: "sans".into(),
            });

        for action in actions {
            match action {
                MacroAction::InsertHeading { level, text } => {
                    let kind = match level {
                        1 => BlockKind::Heading1,
                        3 => BlockKind::Heading3,
                        _ => BlockKind::Heading2,
                    };
                    doc.blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind,
                        text: text.clone(),
                        ..Default::default()
                    });
                }
                MacroAction::InsertParagraph { text } => {
                    doc.blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Paragraph,
                        text: text.clone(),
                        ..Default::default()
                    });
                }
                MacroAction::InsertChecklist { items } => {
                    for item in items {
                        doc.blocks.push(DocBlock {
                            id: new_id("blk"),
                            kind: BlockKind::Checklist,
                            text: item.clone(),
                            checked: false,
                            ..Default::default()
                        });
                    }
                }
                MacroAction::InsertMeetingTemplate { title, attendees } => {
                    doc.blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Heading1,
                        text: title.clone(),
                        ..Default::default()
                    });
                    doc.blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Callout,
                        text: format!("Attendees: {}", attendees.join(", ")),
                        callout_icon: Some("•".into()),
                        ..Default::default()
                    });
                }
                MacroAction::ReplaceText {
                    find,
                    replace,
                    case_sensitive,
                } => {
                    for block in &mut doc.blocks {
                        block.text = if *case_sensitive {
                            block.text.replace(find, replace)
                        } else {
                            replace_case_insensitive(&block.text, find, replace)
                        };
                    }
                }
                MacroAction::CleanWhitespace => {
                    for block in &mut doc.blocks {
                        block.text = block
                            .text
                            .split_whitespace()
                            .collect::<Vec<_>>()
                            .join(" ");
                    }
                }
                MacroAction::AppendWordCountSummary => {
                    let words: usize = doc
                        .blocks
                        .iter()
                        .map(|b| b.text.split_whitespace().count())
                        .sum();
                    doc.blocks.push(DocBlock {
                        id: new_id("blk"),
                        kind: BlockKind::Callout,
                        text: format!(
                            "Automated Word Count Summary: {words} words across {} blocks.",
                            doc.blocks.len()
                        ),
                        callout_icon: Some("★".into()),
                        ..Default::default()
                    });
                }
                _ => {}
            }
        }
        doc.updated_at = now_iso();
        let _ = drive.save_json_file(&target_file_id, &doc, Some("Before macro run"));
    });

    ctx.open_file(&target_file_id);
}

fn apply_replyall_actions(ctx: WorkspaceContext, actions: &[MacroAction]) {
    ctx.update_drive(|drive| {
        let mail_id = if drive.get_file(SAMPLE_MAIL_FILE_ID).is_some() {
            SAMPLE_MAIL_FILE_ID.to_string()
        } else if let Some(first) = drive.files_for_app(AppId::ReplyAll).first() {
            first.id.clone()
        } else {
            return;
        };
        let Some(mut ws) = drive.load_json_file::<MailWorkspace>(&mail_id) else {
            return;
        };

        for action in actions {
            let resolve_idx = |ws: &MailWorkspace, tid: &str| -> Option<usize> {
                if let Some(pos) = ws.threads.iter().position(|t| t.id == tid) {
                    return Some(pos);
                }
                let lower = tid.to_ascii_lowercase();
                if lower.contains("urgent") {
                    ws.threads
                        .iter()
                        .position(|t| t.subject.to_ascii_lowercase().contains("urgent"))
                        .or(Some(0))
                } else if lower.contains("quick") {
                    ws.threads
                        .iter()
                        .position(|t| t.snippet.to_ascii_lowercase().contains("quick"))
                        .or_else(|| (ws.threads.len() > 1).then_some(1))
                } else if lower.contains("newsletter") {
                    ws.threads
                        .iter()
                        .position(|t| t.subject.to_ascii_lowercase().contains("bagels"))
                        .or_else(|| (ws.threads.len() > 2).then_some(2))
                } else {
                    (!ws.threads.is_empty()).then_some(0)
                }
            };

            match action {
                MacroAction::AddLabel { thread_id, label } => {
                    if let Some(i) = resolve_idx(&ws, thread_id) {
                        if !ws.threads[i].labels.contains(label) {
                            ws.threads[i].labels.push(label.clone());
                        }
                    }
                }
                MacroAction::StarThread { thread_id, starred } => {
                    if let Some(i) = resolve_idx(&ws, thread_id) {
                        ws.threads[i].starred = *starred;
                    }
                }
                MacroAction::ArchiveThread { thread_id } => {
                    if let Some(i) = resolve_idx(&ws, thread_id) {
                        ws.threads[i].folder = MailFolder::Archive;
                    }
                }
                MacroAction::MarkRead { thread_id, read } => {
                    if let Some(i) = resolve_idx(&ws, thread_id) {
                        ws.threads[i].unread = !*read;
                    }
                }
                MacroAction::SnoozeThread { thread_id, until } => {
                    if let Some(i) = resolve_idx(&ws, thread_id) {
                        ws.threads[i].folder = MailFolder::Snoozed;
                        ws.threads[i].snoozed_until = Some(until.clone());
                    }
                }
                _ => {}
            }
        }

        let _ = drive.save_json_file(&mail_id, &ws, None);
    });

    ctx.switch_app(AppId::ReplyAll);
}

fn replace_case_insensitive(haystack: &str, needle: &str, replacement: &str) -> String {
    if needle.is_empty() {
        return haystack.to_string();
    }
    let lower_hay = haystack.to_ascii_lowercase();
    let lower_ndl = needle.to_ascii_lowercase();
    let mut out = String::with_capacity(haystack.len());
    let mut cursor = 0usize;
    while let Some(pos) = lower_hay[cursor..].find(&lower_ndl) {
        let abs = cursor + pos;
        out.push_str(&haystack[cursor..abs]);
        out.push_str(replacement);
        cursor = abs + needle.len();
    }
    out.push_str(&haystack[cursor..]);
    out
}
