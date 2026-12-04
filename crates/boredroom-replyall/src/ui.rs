//! ReplyAll — Calm Apple Mail 3-pane email client with keyboard-first triage,
//! Reply All HR Safeguard modal, Hoard attachments, Inbox Rules studio, mail simulation,
//! Overbook scheduling handoff, and pure-Rust RFC 5322 `.eml` import & export.

use boredroom_core::{
    clean_display_name, new_id, AppId, BoredError, CrossAppEvent, EmailAttachment, EmailMessage,
    EmailThread, MailFolder, MailRuleConfig, MailWorkspace,
};
use boredroom_storage::{
    format_bytes, trigger_download_bytes, HeaderActions, HeaderCenter, IndependentAppHeader,
    VirtualDrive, WorkspaceContext, SAMPLE_MAIL_FILE_ID, SAMPLE_SQUINT_FILE_ID,
};
use leptos::ev;
use leptos::html;
use leptos::prelude::*;
use std::collections::BTreeSet;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

use crate::eml::{build_snippet, parse_address_list, parse_eml, thread_to_eml};
use crate::icons::{
    icon_alert, icon_archive, icon_bolt, icon_calendar, icon_chevron_down, icon_clock, icon_close,
    icon_compose, icon_download, icon_draft, icon_external, icon_forward, icon_inbox, icon_mail,
    icon_mail_open, icon_paperclip, icon_play, icon_reply, icon_reply_all, icon_search, icon_send,
    icon_sliders, icon_star, icon_trash, icon_upload,
};
use crate::rules::{
    analyze_reply_all, apply_rules_to_thread, build_auto_reply, build_mailto_href, label_color,
    run_rules_on_inbox, simulate_incoming_thread, ReplyAllAnalysis, DEFAULT_LABELS,
};
use crate::styles::REPLYALL_CSS;

#[derive(Debug, Clone, PartialEq, Eq)]
enum MailboxView {
    Folder(MailFolder),
    Label(String),
}

#[derive(Debug, Clone, Default)]
struct ComposeDraft {
    reply_thread_id: Option<String>,
    editing_draft_id: Option<String>,
    to: String,
    cc: String,
    subject: String,
    body: String,
    attachments: Vec<EmailAttachment>,
    is_bold_reply_all: bool,
    auto_reply_sim: bool,
}

#[derive(Debug, Clone)]
struct SafeguardPending {
    thread_id: String,
    subject: String,
    analysis: ReplyAllAnalysis,
}

fn resolve_mail_file_id(drive: &VirtualDrive, active_id: Option<&str>) -> Option<String> {
    if let Some(id) = active_id {
        if drive
            .get_file(id)
            .is_some_and(|f| !f.trashed && f.app == AppId::ReplyAll)
        {
            return Some(id.to_string());
        }
    }
    if drive
        .get_file(SAMPLE_MAIL_FILE_ID)
        .is_some_and(|f| !f.trashed)
    {
        return Some(SAMPLE_MAIL_FILE_ID.to_string());
    }
    drive
        .files_for_app(AppId::ReplyAll)
        .first()
        .map(|f| f.id.clone())
}

fn attachment_display_name(ctx: WorkspaceContext, att: &EmailAttachment) -> String {
    if let Some(ref fid) = att.file_id {
        if let Some(file) = ctx.drive.with_untracked(|d| d.get_file(fid).cloned()) {
            return file.display_name();
        }
    }
    clean_display_name(&att.name)
}

#[component]
pub fn ReplyAllApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    // Reactive projection of MailWorkspace from VirtualDrive (never auto-seeds on mount!)
    let workspace = Memo::new(move |_| {
        let active_id = ctx.active_file_id.get();
        ctx.drive.with(|d| {
            resolve_mail_file_id(d, active_id.as_deref())
                .and_then(|id| d.load_json_file::<MailWorkspace>(&id))
                .unwrap_or_default()
        })
    });

    // Mutate and persist MailWorkspace lazily (creates clean "Mailbox" in VirtualDrive on first write)
    let update_mail = move |mutator: Box<dyn FnOnce(&mut MailWorkspace)>| {
        let active_id = ctx.active_file_id.get_untracked();
        let mut created_id: Option<String> = None;
        ctx.update_drive(|d| {
            if let Some(existing_id) = resolve_mail_file_id(d, active_id.as_deref()) {
                let mut ws: MailWorkspace = d.load_json_file(&existing_id).unwrap_or_default();
                mutator(&mut ws);
                let _ = d.save_json_file(&existing_id, &ws, None);
            } else {
                let mut ws = MailWorkspace::default();
                mutator(&mut ws);
                if let Ok(json) = serde_json::to_string_pretty(&ws) {
                    let name = d.unique_name_in_folder(
                        AppId::ReplyAll.blank_file_title(),
                        AppId::ReplyAll.default_folder(),
                    );
                    let rec = d.create_file(
                        name,
                        AppId::ReplyAll.default_folder(),
                        AppId::ReplyAll,
                        json,
                        false,
                    );
                    created_id = Some(rec.id);
                }
            }
        });
        if let Some(new_id_str) = created_id {
            ctx.active_file_id.set(Some(new_id_str));
            ctx.update_document_title();
        }
    };

    // UI state signals
    let active_view = RwSignal::new(MailboxView::Folder(MailFolder::Inbox));
    let search_query = RwSignal::new(String::new());
    let filter_unread = RwSignal::new(false);
    let filter_has_att = RwSignal::new(false);
    let selected_thread_id = RwSignal::new(Option::<String>::None);
    let sim_counter = RwSignal::new(0usize);

    // Modals, pickers & popovers
    let compose_open = RwSignal::new(false);
    let compose_draft = RwSignal::new(ComposeDraft {
        auto_reply_sim: true,
        ..Default::default()
    });
    let hoard_picker_open = RwSignal::new(false);
    let safeguard_pending = RwSignal::new(Option::<SafeguardPending>::None);
    let rules_open = RwSignal::new(false);
    let snooze_menu_open = RwSignal::new(false);
    let eml_menu_open = RwSignal::new(false);

    // New rule form fields
    let new_rule_name = RwSignal::new(String::new());
    let new_rule_field = RwSignal::new("subject".to_string());
    let new_rule_contains = RwSignal::new(String::new());
    let new_rule_action = RwSignal::new("label".to_string());
    let new_rule_value = RwSignal::new("Urgent".to_string());

    // Hidden file input ref for .eml import
    let eml_input_ref = NodeRef::<html::Input>::new();

    // Consume CrossAppEvent::ComposeEmail handoffs
    let handled_handoff_seq = RwSignal::new(0u64);
    Effect::new(move |_| {
        if let Some(handoff) = ctx.last_handoff.get() {
            if handoff.seq > handled_handoff_seq.get_untracked() {
                if let CrossAppEvent::ComposeEmail { to, subject, body } = handoff.event {
                    handled_handoff_seq.set(handoff.seq);
                    compose_draft.set(ComposeDraft {
                        reply_thread_id: None,
                        editing_draft_id: None,
                        to: to.join(", "),
                        cc: String::new(),
                        subject,
                        body,
                        attachments: Vec::new(),
                        is_bold_reply_all: false,
                        auto_reply_sim: true,
                    });
                    hoard_picker_open.set(false);
                    compose_open.set(true);
                }
            }
        }
    });

    // All labels (4 signature default labels + any custom labels found on threads or rules)
    let all_labels = Memo::new(move |_| {
        let ws = workspace.get();
        let mut labels: Vec<String> = DEFAULT_LABELS.iter().map(|s| (*s).to_string()).collect();
        let mut seen: BTreeSet<String> = labels.iter().map(|s| s.to_ascii_lowercase()).collect();
        for t in &ws.threads {
            for l in &t.labels {
                let low = l.to_ascii_lowercase();
                if !l.trim().is_empty() && seen.insert(low) {
                    labels.push(l.clone());
                }
            }
        }
        for r in &ws.rules {
            if r.action_kind.eq_ignore_ascii_case("label") && !r.action_value.trim().is_empty() {
                let low = r.action_value.trim().to_ascii_lowercase();
                if seen.insert(low) {
                    labels.push(r.action_value.trim().to_string());
                }
            }
        }
        labels
    });

    // Filtered threads list
    let filtered_threads = Memo::new(move |_| {
        let ws = workspace.get();
        let view_mode = active_view.get();
        let query = search_query.get().trim().to_ascii_lowercase();
        let only_unread = filter_unread.get();
        let only_att = filter_has_att.get();

        ws.threads
            .into_iter()
            .filter(|t| {
                let matches_view = match &view_mode {
                    MailboxView::Folder(MailFolder::Starred) => {
                        t.folder != MailFolder::Trash
                            && (t.starred || t.folder == MailFolder::Starred)
                    }
                    MailboxView::Folder(MailFolder::Snoozed) => {
                        t.folder == MailFolder::Snoozed || t.snoozed_until.is_some()
                    }
                    MailboxView::Folder(folder) => t.folder == *folder,
                    MailboxView::Label(lbl) => {
                        t.folder != MailFolder::Trash
                            && t.labels.iter().any(|l| l.eq_ignore_ascii_case(lbl))
                    }
                };
                if !matches_view {
                    return false;
                }
                if only_unread && !t.unread {
                    return false;
                }
                if only_att && t.attachments.is_empty() {
                    return false;
                }
                if !query.is_empty() {
                    let in_subj = t.subject.to_ascii_lowercase().contains(&query);
                    let in_snip = t.snippet.to_ascii_lowercase().contains(&query);
                    let in_labels = t
                        .labels
                        .iter()
                        .any(|l| l.to_ascii_lowercase().contains(&query));
                    let in_msgs = t.messages.iter().any(|m| {
                        m.from_name.to_ascii_lowercase().contains(&query)
                            || m.from_email.to_ascii_lowercase().contains(&query)
                            || m.body.to_ascii_lowercase().contains(&query)
                            || m.to.iter().any(|a| a.to_ascii_lowercase().contains(&query))
                    });
                    if !(in_subj || in_snip || in_labels || in_msgs) {
                        return false;
                    }
                }
                true
            })
            .collect::<Vec<_>>()
    });

    // Keep a valid thread selected whenever the filtered list changes
    Effect::new(move |_| {
        let list = filtered_threads.get();
        let current = selected_thread_id.get_untracked();
        let still_present = current
            .as_ref()
            .is_some_and(|id| list.iter().any(|t| &t.id == id));
        if !still_present {
            selected_thread_id.set(list.first().map(|t| t.id.clone()));
        }
    });

    let selected_thread = Memo::new(move |_| {
        let id = selected_thread_id.get()?;
        workspace
            .get()
            .threads
            .into_iter()
            .find(|t| t.id == id)
    });

    // Counts for left rail & titlebar status
    let inbox_unread_count = Memo::new(move |_| {
        workspace.with(|ws| {
            ws.threads
                .iter()
                .filter(|t| t.folder == MailFolder::Inbox && t.unread)
                .count()
        })
    });
    let drafts_count = Memo::new(move |_| {
        workspace.with(|ws| {
            ws.threads
                .iter()
                .filter(|t| t.folder == MailFolder::Drafts)
                .count()
        })
    });
    let active_rules_count = Memo::new(move |_| {
        workspace.with(|ws| ws.rules.iter().filter(|r| r.enabled).count())
    });
    let total_thread_count = Memo::new(move |_| workspace.with(|ws| ws.threads.len()));

    let header_status = Signal::derive(move || {
        let unread = inbox_unread_count.get();
        if unread > 0 {
            format!("{unread} unread")
        } else if total_thread_count.get() == 0 {
            "Inbox Zero".to_string()
        } else {
            String::new()
        }
    });

    // Export a thread to RFC 5322 .eml
    let export_thread_eml = move |thread: &EmailThread| {
        let eml_str = thread_to_eml(thread);
        let fname = format!("{}.eml", sanitize_eml_filename(&thread.subject));
        match trigger_download_bytes(&fname, "message/rfc822", eml_str.as_bytes()) {
            Ok(()) => ctx.toast_success(
                "Exported .eml",
                format!("Downloaded {fname}."),
                "Pure RFC 5322 — ready for any mail client on Earth.",
            ),
            Err(e) => ctx.toast_error(&e),
        }
    };

    // Core thread actions (shared between toolbar buttons and keyboard shortcuts)
    let select_and_read = move |tid: String| {
        snooze_menu_open.set(false);
        selected_thread_id.set(Some(tid.clone()));
        let maybe_draft = workspace.with_untracked(|ws| {
            ws.threads
                .iter()
                .find(|t| t.id == tid && t.folder == MailFolder::Drafts)
                .cloned()
        });
        if let Some(draft_thread) = maybe_draft {
            let msg = draft_thread.messages.last().cloned().unwrap_or_default();
            compose_draft.set(ComposeDraft {
                reply_thread_id: None,
                editing_draft_id: Some(draft_thread.id),
                to: msg.to.join(", "),
                cc: msg.cc.join(", "),
                subject: draft_thread.subject,
                body: msg.body,
                attachments: draft_thread.attachments,
                is_bold_reply_all: false,
                auto_reply_sim: true,
            });
            compose_open.set(true);
            return;
        }
        let is_unread = workspace.with_untracked(|ws| {
            ws.threads
                .iter()
                .find(|t| t.id == tid)
                .is_some_and(|t| t.unread)
        });
        if is_unread {
            update_mail(Box::new(move |ws| {
                if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid) {
                    t.unread = false;
                }
            }));
        }
    };

    let archive_thread = move |tid: String| {
        update_mail(Box::new(move |ws| {
            if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid) {
                t.folder = MailFolder::Archive;
                t.snoozed_until = None;
                t.unread = false;
            }
        }));
        ctx.toast_success(
            "Thread archived",
            "Moved out of Inbox into Archive.",
            "Out of sight, out of Q4 scope.",
        );
    };

    let toggle_star_thread = move |tid: String| {
        update_mail(Box::new(move |ws| {
            if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid) {
                t.starred = !t.starred;
            }
        }));
    };

    let toggle_unread_thread = move |tid: String| {
        update_mail(Box::new(move |ws| {
            if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid) {
                t.unread = !t.unread;
            }
        }));
    };

    let trash_thread = move |tid: String| {
        let already_in_trash = workspace.with_untracked(|ws| {
            ws.threads
                .iter()
                .find(|t| t.id == tid)
                .is_some_and(|t| t.folder == MailFolder::Trash)
        });
        if already_in_trash {
            update_mail(Box::new(move |ws| {
                ws.threads.retain(|t| t.id != tid);
            }));
            ctx.toast_info("Deleted permanently", "Thread removed from Trash.");
        } else {
            update_mail(Box::new(move |ws| {
                if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid) {
                    t.folder = MailFolder::Trash;
                    t.snoozed_until = None;
                }
            }));
            ctx.toast_success(
                "Moved to Trash",
                "You can still restore it from Trash.",
                "Some emails belong in the digital shredder.",
            );
        }
    };

    let restore_to_inbox = move |tid: String| {
        update_mail(Box::new(move |ws| {
            if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid) {
                t.folder = MailFolder::Inbox;
                t.snoozed_until = None;
            }
        }));
        ctx.toast_info("Moved to Inbox", "Thread restored to your Inbox.");
    };

    let snooze_thread = move |tid: String, until_label: String| {
        let label_copy = until_label.clone();
        update_mail(Box::new(move |ws| {
            if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid) {
                t.folder = MailFolder::Snoozed;
                t.snoozed_until = Some(label_copy);
            }
        }));
        snooze_menu_open.set(false);
        ctx.toast_success(
            "Thread snoozed",
            format!("Snoozed until {until_label}."),
            "A bold gift to Future You.",
        );
    };

    let open_compose_new = move || {
        eml_menu_open.set(false);
        snooze_menu_open.set(false);
        compose_draft.set(ComposeDraft {
            auto_reply_sim: true,
            ..Default::default()
        });
        hoard_picker_open.set(false);
        compose_open.set(true);
    };

    let open_reply = move |thread: &EmailThread| {
        let my_email = ctx.settings.with_untracked(|s| s.user_email.clone());
        let target_sender = thread
            .messages
            .iter()
            .rev()
            .find(|m| !m.from_email.eq_ignore_ascii_case(&my_email))
            .or_else(|| thread.messages.last())
            .map(|m| m.from_email.clone())
            .unwrap_or_default();
        let subj = if thread.subject.to_ascii_lowercase().starts_with("re:") {
            thread.subject.clone()
        } else {
            format!("Re: {}", thread.subject)
        };
        compose_draft.set(ComposeDraft {
            reply_thread_id: Some(thread.id.clone()),
            editing_draft_id: None,
            to: target_sender,
            cc: String::new(),
            subject: subj,
            body: String::new(),
            attachments: Vec::new(),
            is_bold_reply_all: false,
            auto_reply_sim: true,
        });
        hoard_picker_open.set(false);
        compose_open.set(true);
    };

    let open_reply_all_or_safeguard = move |thread: &EmailThread| {
        let my_email = ctx.settings.with_untracked(|s| s.user_email.clone());
        let analysis = analyze_reply_all(thread, &my_email);
        if analysis.requires_safeguard {
            safeguard_pending.set(Some(SafeguardPending {
                thread_id: thread.id.clone(),
                subject: thread.subject.clone(),
                analysis,
            }));
        } else {
            let subj = if thread.subject.to_ascii_lowercase().starts_with("re:") {
                thread.subject.clone()
            } else {
                format!("Re: {}", thread.subject)
            };
            compose_draft.set(ComposeDraft {
                reply_thread_id: Some(thread.id.clone()),
                editing_draft_id: None,
                to: analysis.reply_all_to.join(", "),
                cc: analysis.reply_all_cc.join(", "),
                subject: subj,
                body: String::new(),
                attachments: Vec::new(),
                is_bold_reply_all: false,
                auto_reply_sim: true,
            });
            hoard_picker_open.set(false);
            compose_open.set(true);
        }
    };

    let trigger_simulate_mail = move || {
        eml_menu_open.set(false);
        let idx = sim_counter.get_untracked();
        sim_counter.set(idx + 1);
        let mut new_thread = simulate_incoming_thread(idx);
        let new_id_copy = new_thread.id.clone();
        let subject_copy = new_thread.subject.clone();
        let fired_sig = RwSignal::new(Vec::<String>::new());

        update_mail(Box::new(move |ws| {
            let matched = apply_rules_to_thread(&mut new_thread, &ws.rules);
            fired_sig.set(matched);
            ws.threads.insert(0, new_thread);
        }));

        let fired_rules = fired_sig.get_untracked();
        active_view.set(MailboxView::Folder(MailFolder::Inbox));
        selected_thread_id.set(Some(new_id_copy));
        let detail = if fired_rules.is_empty() {
            format!("Arrived in Inbox: \"{subject_copy}\"")
        } else {
            format!(
                "\"{subject_copy}\" — Rules fired: {}",
                fired_rules.join(", ")
            )
        };
        ctx.toast_success(
            "New incoming mail",
            detail,
            "Inbox Zero lasted a heroic 6 seconds.",
        );
    };

    let trigger_eml_import = move || {
        eml_menu_open.set(false);
        if let Some(el) = eml_input_ref.get() {
            el.click();
        }
    };

    // Keyboard-first triage listener (cleaned up automatically when ReplyAll unmounts!)
    let key_handle = window_event_listener(leptos::ev::keydown, move |ev| {
        let key = ev.key();

        if key == "Escape" {
            if safeguard_pending.get_untracked().is_some() {
                safeguard_pending.set(None);
                return;
            }
            if compose_open.get_untracked() {
                compose_open.set(false);
                return;
            }
            if rules_open.get_untracked() {
                rules_open.set(false);
                return;
            }
            if snooze_menu_open.get_untracked() {
                snooze_menu_open.set(false);
                return;
            }
            if eml_menu_open.get_untracked() {
                eml_menu_open.set(false);
                return;
            }
            return;
        }

        if is_typing_target(&ev)
            || ev.ctrl_key()
            || ev.meta_key()
            || ev.alt_key()
            || compose_open.get_untracked()
            || safeguard_pending.get_untracked().is_some()
            || rules_open.get_untracked()
            || eml_menu_open.get_untracked()
            || ctx.launcher_open.get_untracked()
            || ctx.command_palette_open.get_untracked()
            || ctx.shortcuts_open.get_untracked()
            || ctx.settings_open.get_untracked()
            || ctx.quick_capture_open.get_untracked()
            || ctx.panic_mode.get_untracked()
        {
            return;
        }

        match key.as_str() {
            "j" => {
                ev.prevent_default();
                let list = filtered_threads.get_untracked();
                if list.is_empty() {
                    return;
                }
                let cur = selected_thread_id.get_untracked();
                let next_idx = cur
                    .and_then(|id| list.iter().position(|t| t.id == id))
                    .map(|i| (i + 1).min(list.len() - 1))
                    .unwrap_or(0);
                selected_thread_id.set(Some(list[next_idx].id.clone()));
            }
            "k" => {
                ev.prevent_default();
                let list = filtered_threads.get_untracked();
                if list.is_empty() {
                    return;
                }
                let cur = selected_thread_id.get_untracked();
                let prev_idx = cur
                    .and_then(|id| list.iter().position(|t| t.id == id))
                    .map(|i| i.saturating_sub(1))
                    .unwrap_or(0);
                selected_thread_id.set(Some(list[prev_idx].id.clone()));
            }
            "e" => {
                if let Some(tid) = selected_thread_id.get_untracked() {
                    ev.prevent_default();
                    archive_thread(tid);
                }
            }
            "s" => {
                if let Some(tid) = selected_thread_id.get_untracked() {
                    ev.prevent_default();
                    toggle_star_thread(tid);
                }
            }
            "u" => {
                if let Some(tid) = selected_thread_id.get_untracked() {
                    ev.prevent_default();
                    toggle_unread_thread(tid);
                }
            }
            "r" => {
                if let Some(thr) = selected_thread.get_untracked() {
                    ev.prevent_default();
                    open_reply(&thr);
                }
            }
            "a" => {
                if let Some(thr) = selected_thread.get_untracked() {
                    ev.prevent_default();
                    open_reply_all_or_safeguard(&thr);
                }
            }
            "c" => {
                ev.prevent_default();
                open_compose_new();
            }
            "#" => {
                if let Some(tid) = selected_thread_id.get_untracked() {
                    ev.prevent_default();
                    trash_thread(tid);
                }
            }
            _ => {}
        }
    });
    on_cleanup(move || key_handle.remove());

    // Handle .eml file upload import (creates "Mailbox" cleanly if workspace is blank)
    let on_eml_file_selected = move |ev: web_sys::Event| {
        let Some(input) = ev
            .target()
            .and_then(|t| t.dyn_into::<web_sys::HtmlInputElement>().ok())
        else {
            return;
        };
        let Some(files) = input.files() else { return };
        let Some(file) = files.get(0) else { return };
        let file_name = file.name();
        input.set_value("");

        let Ok(reader) = web_sys::FileReader::new() else {
            return;
        };
        let reader_clone = reader.clone();
        let onload = Closure::once_into_js(move || {
            if let Ok(result) = reader_clone.result() {
                if let Some(text) = result.as_string() {
                    match parse_eml(&text) {
                        Ok(mut thread) => {
                            let tid = thread.id.clone();
                            let subj = thread.subject.clone();
                            update_mail(Box::new(move |ws| {
                                let _ = apply_rules_to_thread(&mut thread, &ws.rules);
                                ws.threads.insert(0, thread);
                            }));
                            active_view.set(MailboxView::Folder(MailFolder::Inbox));
                            selected_thread_id.set(Some(tid));
                            ctx.toast_success(
                                "Imported .eml message",
                                format!("Loaded \"{subj}\" from {file_name}."),
                                "RFC 5322 parsed without breaking a sweat.",
                            );
                        }
                        Err(err) => ctx.toast_error(&err),
                    }
                }
            }
        });
        reader.set_onload(Some(onload.unchecked_ref()));
        let _ = reader.read_as_text(&file);
    };

    // Folder definitions for left rail
    let folder_items: &[(MailFolder, &str)] = &[
        (MailFolder::Inbox, "Inbox"),
        (MailFolder::Starred, "Starred"),
        (MailFolder::Snoozed, "Snoozed"),
        (MailFolder::Sent, "Sent"),
        (MailFolder::Drafts, "Drafts"),
        (MailFolder::Archive, "Archive"),
        (MailFolder::Trash, "Trash"),
    ];

    view! {
        <style>{REPLYALL_CSS}</style>
        <div class="ra-shell">
            <input
                node_ref=eml_input_ref
                type="file"
                accept=".eml,message/rfc822,.txt"
                class="ra-hidden-file"
                on:change=on_eml_file_selected
            />

            // ================================================================
            // Unified Apple Mail Translucent Titlebar
            // ================================================================
            <IndependentAppHeader app=AppId::ReplyAll status=header_status>
                <HeaderCenter slot>
                    <div class="ra-header-search-wrap">
                        <span class="ra-search-icon">{icon_search()}</span>
                        <input
                            class="ra-header-search-input"
                            type="text"
                            aria-label="Search mail"
                            placeholder="Search mail"
                            prop:value=move || search_query.get()
                            on:input=move |ev| search_query.set(event_target_value(&ev))
                        />
                        {move || (!search_query.get().is_empty()).then(|| view! {
                            <button
                                class="ra-search-clear"
                                title="Clear search"
                                aria-label="Clear search"
                                on:click=move |_| search_query.set(String::new())
                            >
                                {icon_close()}
                            </button>
                        })}
                    </div>
                </HeaderCenter>

                <HeaderActions slot>
                    <button
                        class="br-btn br-btn-primary br-btn-sm"
                        title="Compose new email (c)"
                        on:click=move |_| open_compose_new()
                    >
                        <span class="ra-icon-inline">{icon_compose()}</span>
                        <span>"Compose"</span>
                    </button>

                    <button
                        class=move || if rules_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Inbox Rules"
                        aria-label="Inbox Rules"
                        on:click=move |_| {
                            eml_menu_open.set(false);
                            rules_open.set(true);
                        }
                    >
                        {icon_sliders()}
                        {move || {
                            let n = active_rules_count.get();
                            (n > 0).then(|| view! { <span class="ra-hdr-count">{n}</span> })
                        }}
                    </button>

                    <button
                        class="br-tool-btn"
                        title="Simulate Incoming Mail"
                        aria-label="Simulate Incoming Mail"
                        on:click=move |_| trigger_simulate_mail()
                    >
                        {icon_bolt()}
                    </button>

                    <div class="br-popover-anchor">
                        <button
                            class=move || if eml_menu_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                            title="Import / Export .eml & Mail Tools"
                            aria-label="Mail import and export menu"
                            on:click=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                ctx.launcher_open.set(false);
                                snooze_menu_open.set(false);
                                eml_menu_open.update(|v| *v = !*v);
                            }
                        >
                            {icon_download()}
                            <span>".eml"</span>
                            {icon_chevron_down()}
                        </button>

                        <Show when=move || eml_menu_open.get()>
                            <div
                                class="br-popover-backdrop"
                                on:click=move |_| eml_menu_open.set(false)
                            />
                            <div
                                class="br-popover br-menu br-menu-right"
                                on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                            >
                                <div class="br-menu-label">"RFC 5322 Mail"</div>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| trigger_eml_import()
                                >
                                    <span class="br-menu-item-left">
                                        {icon_upload()}
                                        <span>"Import .eml…"</span>
                                    </span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        eml_menu_open.set(false);
                                        if let Some(thr) = selected_thread.get_untracked() {
                                            export_thread_eml(&thr);
                                        } else {
                                            ctx.toast_info(
                                                "No thread selected",
                                                "Select a conversation to export as .eml.",
                                            );
                                        }
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        {icon_download()}
                                        <span>"Export Thread (.eml)"</span>
                                    </span>
                                </button>

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| trigger_simulate_mail()
                                >
                                    <span class="br-menu-item-left">
                                        {icon_bolt()}
                                        <span>"Simulate Incoming Mail"</span>
                                    </span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        eml_menu_open.set(false);
                                        active_view.set(MailboxView::Folder(MailFolder::Inbox));
                                        ctx.load_sample_for_app(AppId::ReplyAll);
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        {icon_inbox()}
                                        <span>"Load Demo Inbox"</span>
                                    </span>
                                </button>
                            </div>
                        </Show>
                    </div>
                </HeaderActions>
            </IndependentAppHeader>

            // ================================================================
            // 3-Pane Apple Mail Layout
            // ================================================================
            <div class="ra-root">
                // Column 1: Mailboxes & Labels Sidebar
                <aside class="ra-rail">
                    <div class="ra-rail-section">
                        <div class="ra-rail-heading">"Mailboxes"</div>
                        {folder_items.iter().copied().map(|(folder, label)| {
                            let is_active = move || active_view.get() == MailboxView::Folder(folder);
                            let badge_num = move || match folder {
                                MailFolder::Inbox => inbox_unread_count.get(),
                                MailFolder::Drafts => drafts_count.get(),
                                MailFolder::Starred => workspace.with(|ws| {
                                    ws.threads.iter().filter(|t| t.folder != MailFolder::Trash && t.starred).count()
                                }),
                                MailFolder::Snoozed => workspace.with(|ws| {
                                    ws.threads.iter().filter(|t| t.folder == MailFolder::Snoozed || t.snoozed_until.is_some()).count()
                                }),
                                _ => 0,
                            };
                            let icon_view = match folder {
                                MailFolder::Inbox => icon_inbox().into_any(),
                                MailFolder::Starred => icon_star(false).into_any(),
                                MailFolder::Snoozed => icon_clock().into_any(),
                                MailFolder::Sent => icon_send().into_any(),
                                MailFolder::Drafts => icon_draft().into_any(),
                                MailFolder::Archive => icon_archive().into_any(),
                                MailFolder::Trash => icon_trash().into_any(),
                            };
                            view! {
                                <button
                                    class=move || if is_active() { "ra-nav-btn active" } else { "ra-nav-btn" }
                                    on:click=move |_| active_view.set(MailboxView::Folder(folder))
                                >
                                    <span class="ra-nav-left">
                                        <span class="ra-nav-icon">{icon_view}</span>
                                        <span class="ra-nav-label">{label}</span>
                                    </span>
                                    {move || {
                                        let n = badge_num();
                                        if n > 0 {
                                            let cls = if folder == MailFolder::Inbox {
                                                "ra-count ra-count-accent"
                                            } else {
                                                "ra-count"
                                            };
                                            Some(view! { <span class=cls>{n}</span> })
                                        } else {
                                            None
                                        }
                                    }}
                                </button>
                            }
                        }).collect_view()}
                    </div>

                    <div class="ra-rail-section">
                        <div class="ra-rail-heading">"Labels"</div>
                        <For
                            each=move || all_labels.get()
                            key=|lbl| lbl.clone()
                            children=move |lbl| {
                                let lbl_click = lbl.clone();
                                let lbl_active = lbl.clone();
                                let lbl_count = lbl.clone();
                                let dot_style = format!("background:{};", label_color(&lbl));
                                view! {
                                    <button
                                        class=move || {
                                            if active_view.get() == MailboxView::Label(lbl_active.clone()) {
                                                "ra-nav-btn active"
                                            } else {
                                                "ra-nav-btn"
                                            }
                                        }
                                        on:click=move |_| active_view.set(MailboxView::Label(lbl_click.clone()))
                                    >
                                        <span class="ra-nav-left">
                                            <span class="ra-label-dot" style=dot_style></span>
                                            <span class="ra-nav-label" title=lbl.clone()>{lbl.clone()}</span>
                                        </span>
                                        {move || {
                                            let count = workspace.with(|ws| {
                                                ws.threads.iter().filter(|t| {
                                                    t.folder != MailFolder::Trash
                                                        && t.labels.iter().any(|l| l.eq_ignore_ascii_case(&lbl_count))
                                                }).count()
                                            });
                                            (count > 0).then(|| view! { <span class="ra-count">{count}</span> })
                                        }}
                                    </button>
                                }
                            }
                        />
                    </div>
                </aside>

                // Column 2: Hairline-Separated Thread List
                <section class="ra-list-col">
                    <div class="ra-list-header">
                        <div class="ra-list-title-wrap">
                            <span class="ra-list-title">
                                {move || match active_view.get() {
                                    MailboxView::Folder(f) => format!("{f:?}"),
                                    MailboxView::Label(l) => l,
                                }}
                            </span>
                            <span class="ra-list-count">
                                {move || filtered_threads.get().len()}
                            </span>
                        </div>

                        <div class="ra-list-filters">
                            <button
                                class=move || if filter_unread.get() { "br-tool-btn active" } else { "br-tool-btn" }
                                title="Filter unread messages"
                                on:click=move |_| filter_unread.update(|v| *v = !*v)
                            >
                                "Unread"
                            </button>
                            <button
                                class=move || if filter_has_att.get() { "br-tool-btn active" } else { "br-tool-btn" }
                                title="Filter messages with attachments"
                                aria-label="Filter messages with attachments"
                                on:click=move |_| filter_has_att.update(|v| *v = !*v)
                            >
                                {icon_paperclip()}
                            </button>
                        </div>
                    </div>

                    {move || {
                        let q = search_query.get();
                        (!q.trim().is_empty()).then(|| view! {
                            <div class="ra-search-banner">
                                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                                    {format!("Matching \"{}\"", q.trim())}
                                </span>
                                <button
                                    class="br-inline-link"
                                    on:click=move |_| search_query.set(String::new())
                                >
                                    "Clear"
                                </button>
                            </div>
                        })
                    }}

                    <div class="ra-thread-scroll">
                        {move || {
                            let list = filtered_threads.get();
                            if list.is_empty() {
                                let has_filters = !search_query.get().trim().is_empty()
                                    || filter_unread.get()
                                    || filter_has_att.get();
                                let empty_workspace = total_thread_count.get() == 0;
                                view! {
                                    <div class="ra-list-empty">
                                        <div class="ra-list-empty-title">
                                            {if has_filters {
                                                "No matching messages"
                                            } else if empty_workspace {
                                                "Inbox Zero"
                                            } else {
                                                "No messages"
                                            }}
                                        </div>
                                        <div class="ra-list-empty-sub">
                                            {if has_filters {
                                                "Try clearing your search or filter."
                                            } else if empty_workspace {
                                                "No conversations yet."
                                            } else {
                                                "Nothing in this mailbox."
                                            }}
                                        </div>
                                        {has_filters.then(|| view! {
                                            <button
                                                class="br-inline-link"
                                                style="margin-top:4px;font-size:12px;"
                                                on:click=move |_| {
                                                    search_query.set(String::new());
                                                    filter_unread.set(false);
                                                    filter_has_att.set(false);
                                                }
                                            >
                                                "Reset filters"
                                            </button>
                                        })}
                                    </div>
                                }.into_any()
                            } else {
                                let my_email = ctx.settings.with(|s| s.user_email.clone());
                                view! {
                                    <For
                                        each=move || filtered_threads.get()
                                        key=|t| format!(
                                            "{}-{}-{}-{}-{}-{}",
                                            t.id,
                                            t.unread,
                                            t.starred,
                                            t.labels.len(),
                                            t.messages.len(),
                                            t.snoozed_until.is_some()
                                        )
                                        children=move |thread| {
                                            let tid_sel = thread.id.clone();
                                            let tid_cls = thread.id.clone();
                                            let tid_wrap = thread.id.clone();
                                            let tid_star = thread.id.clone();
                                            let sender_label = thread
                                                .messages
                                                .last()
                                                .map(|m| m.from_name.clone())
                                                .unwrap_or_else(|| "Draft".to_string());
                                            let msg_count = thread.messages.len();
                                            let risk = analyze_reply_all(&thread, &my_email);
                                            let is_unread = thread.unread;
                                            let is_starred = thread.starred;
                                            let has_att = !thread.attachments.is_empty();
                                            let snoozed_opt = thread.snoozed_until.clone();
                                            let labels = thread.labels.clone();
                                            let subject = thread.subject.clone();
                                            let snippet = thread.snippet.clone();
                                            let updated = thread.updated_at.clone();
                                            let show_meta = has_att
                                                || risk.requires_safeguard
                                                || snoozed_opt.is_some()
                                                || !labels.is_empty();

                                            view! {
                                                <div class=move || {
                                                    if selected_thread_id.get().as_deref() == Some(&tid_wrap) {
                                                        "ra-thread-row-wrap is-selected"
                                                    } else {
                                                        "ra-thread-row-wrap"
                                                    }
                                                }>
                                                    <div
                                                        class=move || {
                                                            let sel = selected_thread_id.get().as_deref() == Some(&tid_cls);
                                                            match (sel, is_unread) {
                                                                (true, true) => "ra-thread-item selected unread",
                                                                (true, false) => "ra-thread-item selected",
                                                                (false, true) => "ra-thread-item unread",
                                                                (false, false) => "ra-thread-item",
                                                            }
                                                        }
                                                        on:click=move |_| select_and_read(tid_sel.clone())
                                                    >
                                                        {is_unread.then(|| view! { <span class="ra-unread-dot"></span> })}

                                                        <div class="ra-thread-top">
                                                            <div class="ra-thread-sender-wrap">
                                                                <span class="ra-thread-sender">{sender_label}</span>
                                                                {(msg_count > 1).then(|| view! {
                                                                    <span style="font-size:11px;color:var(--text-muted);">{msg_count}</span>
                                                                })}
                                                            </div>
                                                            <span class="ra-thread-time">{updated}</span>
                                                        </div>

                                                        <div class="ra-thread-subject-row">
                                                            <span class="ra-thread-subject">{subject}</span>
                                                            <button
                                                                class=if is_starred { "ra-star-btn starred" } else { "ra-star-btn" }
                                                                title="Star thread (s)"
                                                                aria-label="Star thread"
                                                                on:click=move |ev| {
                                                                    ev.stop_propagation();
                                                                    toggle_star_thread(tid_star.clone());
                                                                }
                                                            >
                                                                {icon_star(is_starred)}
                                                            </button>
                                                        </div>

                                                        <div class="ra-thread-snippet">{snippet}</div>

                                                        {show_meta.then(|| view! {
                                                            <div class="ra-thread-meta">
                                                                {has_att.then(|| view! {
                                                                    <span class="ra-meta-tag" title="Has attachment">
                                                                        {icon_paperclip()}
                                                                    </span>
                                                                })}
                                                                {risk.requires_safeguard.then(|| view! {
                                                                    <span class="ra-meta-tag ra-meta-warn" title="Reply All Safeguard armed">
                                                                        {icon_alert(11)}
                                                                        <span>{format!("{}", risk.estimated_coworkers)}</span>
                                                                    </span>
                                                                })}
                                                                {snoozed_opt.map(|until| view! {
                                                                    <span class="ra-meta-tag">
                                                                        {icon_clock()}
                                                                        <span>{until}</span>
                                                                    </span>
                                                                })}
                                                                {labels.into_iter().take(2).map(|lbl| {
                                                                    let dot = format!("background:{};", label_color(&lbl));
                                                                    view! {
                                                                        <span class="ra-meta-tag">
                                                                            <span class="ra-label-dot" style=dot></span>
                                                                            <span>{lbl}</span>
                                                                        </span>
                                                                    }
                                                                }).collect_view()}
                                                            </div>
                                                        })}
                                                    </div>
                                                </div>
                                            }
                                        }
                                    />
                                }.into_any()
                            }
                        }}
                    </div>

                    <div class="ra-kbd-footer">
                        <span class="ra-kbd-pair"><span class="ra-kbd-mini">"j/k"</span>"move"</span>
                        <span class="ra-kbd-pair"><span class="ra-kbd-mini">"e"</span>"archive"</span>
                        <span class="ra-kbd-pair"><span class="ra-kbd-mini">"s"</span>"star"</span>
                        <span class="ra-kbd-pair"><span class="ra-kbd-mini">"u"</span>"unread"</span>
                        <span class="ra-kbd-pair"><span class="ra-kbd-mini">"r"</span>"reply"</span>
                        <span class="ra-kbd-pair"><span class="ra-kbd-mini">"a"</span>"all"</span>
                        <span class="ra-kbd-pair"><span class="ra-kbd-mini">"c"</span>"new"</span>
                    </div>
                </section>

                // Column 3: Calm Reading Pane
                <section class="ra-reader">
                    {move || match selected_thread.get() {
                        None => {
                            let is_inbox_zero = total_thread_count.get() == 0
                                || (active_view.get() == MailboxView::Folder(MailFolder::Inbox)
                                    && filtered_threads.get().is_empty()
                                    && search_query.get().trim().is_empty()
                                    && !filter_unread.get()
                                    && !filter_has_att.get());

                            if is_inbox_zero {
                                view! {
                                    <div class="ra-zero-state">
                                        <div class="ra-zero-icon">{icon_mail(24)}</div>
                                        <h2 class="ra-zero-title">"Inbox Zero. Enjoy it while it lasts."</h2>
                                        <p class="ra-zero-sub">
                                            "Write a clear note, import an RFC 5322 .eml message, or load the demo inbox to test Reply All Safeguard and rules."
                                        </p>
                                        <div class="ra-zero-actions">
                                            <button
                                                class="br-btn br-btn-primary br-btn-sm"
                                                on:click=move |_| open_compose_new()
                                            >
                                                <span class="ra-icon-inline">{icon_compose()}</span>
                                                <span>"Compose"</span>
                                            </button>
                                            <button
                                                class="br-btn br-btn-sm"
                                                on:click=move |_| trigger_eml_import()
                                            >
                                                <span class="ra-icon-inline">{icon_upload()}</span>
                                                <span>"Import .eml"</span>
                                            </button>
                                            <button
                                                class="br-btn br-btn-ghost br-btn-sm"
                                                on:click=move |_| {
                                                    active_view.set(MailboxView::Folder(MailFolder::Inbox));
                                                    ctx.load_sample_for_app(AppId::ReplyAll);
                                                }
                                            >
                                                "Load Demo Inbox"
                                            </button>
                                        </div>
                                    </div>
                                }.into_any()
                            } else {
                                view! {
                                    <div class="ra-zero-state">
                                        <div class="ra-zero-icon">{icon_mail(24)}</div>
                                        <h2 class="ra-zero-title">"No Message Selected"</h2>
                                        <p class="ra-zero-sub">
                                            "Choose a thread from the list or press c to compose a new message."
                                        </p>
                                    </div>
                                }.into_any()
                            }
                        }
                        Some(thread) => {
                            let my_email = ctx.settings.with(|s| s.user_email.clone());
                            let risk = analyze_reply_all(&thread, &my_email);
                            let tid_arch = thread.id.clone();
                            let tid_rest = thread.id.clone();
                            let tid_star = thread.id.clone();
                            let tid_unread = thread.id.clone();
                            let tid_trash = thread.id.clone();
                            let tid_snooze1 = thread.id.clone();
                            let tid_snooze2 = thread.id.clone();
                            let tid_snooze3 = thread.id.clone();
                            let tid_add_lbl = thread.id.clone();
                            let tid_rem_base = thread.id.clone();
                            let thread_reply_top = thread.clone();
                            let thread_reply_bot = thread.clone();
                            let thread_all_top = thread.clone();
                            let thread_all_bot = thread.clone();
                            let thread_fwd_top = thread.clone();
                            let thread_fwd_bot = thread.clone();
                            let thread_eml = thread.clone();
                            let thread_sched = thread.clone();
                            let in_inbox = thread.folder == MailFolder::Inbox;
                            let is_starred = thread.starred;
                            let is_unread = thread.unread;
                            let existing_labels = thread.labels.clone();
                            let available_to_add: Vec<String> = all_labels
                                .get()
                                .into_iter()
                                .filter(|l| !existing_labels.iter().any(|ex| ex.eq_ignore_ascii_case(l)))
                                .collect();

                            let open_forward = move |t: &EmailThread| {
                                let body = t
                                    .messages
                                    .last()
                                    .map(|m| {
                                        format!(
                                            "\n\n---------- Forwarded message ----------\nFrom: {} <{}>\nSubject: {}\n\n{}",
                                            m.from_name, m.from_email, t.subject, m.body
                                        )
                                    })
                                    .unwrap_or_default();
                                compose_draft.set(ComposeDraft {
                                    reply_thread_id: None,
                                    editing_draft_id: None,
                                    to: String::new(),
                                    cc: String::new(),
                                    subject: format!("Fwd: {}", t.subject),
                                    body,
                                    attachments: t.attachments.clone(),
                                    is_bold_reply_all: false,
                                    auto_reply_sim: true,
                                });
                                hoard_picker_open.set(false);
                                compose_open.set(true);
                            };

                            view! {
                                <div class="br-tool-bar ra-reader-bar">
                                    <div class="br-tool-group">
                                        <button
                                            class="br-tool-btn"
                                            title="Reply to sender (r)"
                                            on:click=move |_| open_reply(&thread_reply_top)
                                        >
                                            {icon_reply()}
                                            <span>"Reply"</span>
                                        </button>
                                        <button
                                            class=if risk.requires_safeguard {
                                                "br-tool-btn ra-btn-warn"
                                            } else {
                                                "br-tool-btn"
                                            }
                                            title="Reply All (a) — protected by ReplyAll Safeguard"
                                            on:click=move |_| open_reply_all_or_safeguard(&thread_all_top)
                                        >
                                            {if risk.requires_safeguard {
                                                view! {
                                                    {icon_alert(13)}
                                                    <span>{format!("Reply All ({})", risk.estimated_coworkers)}</span>
                                                }.into_any()
                                            } else {
                                                view! {
                                                    {icon_reply_all()}
                                                    <span>"Reply All"</span>
                                                }.into_any()
                                            }}
                                        </button>
                                        <button
                                            class="br-tool-btn"
                                            title="Forward message"
                                            on:click=move |_| open_forward(&thread_fwd_top)
                                        >
                                            {icon_forward()}
                                            <span>"Forward"</span>
                                        </button>

                                        <span class="br-tool-sep"></span>

                                        <button
                                            class="br-tool-btn"
                                            title="Schedule meeting in Overbook from this thread"
                                            on:click=move |_| {
                                                let mut attendees = Vec::new();
                                                let mut seen = BTreeSet::new();
                                                for m in &thread_sched.messages {
                                                    for addr in std::iter::once(&m.from_email)
                                                        .chain(m.to.iter())
                                                        .chain(m.cc.iter())
                                                    {
                                                        let low = addr.trim().to_ascii_lowercase();
                                                        if !low.is_empty() && seen.insert(low) {
                                                            attendees.push(addr.trim().to_string());
                                                        }
                                                    }
                                                }
                                                let notes = thread_sched
                                                    .messages
                                                    .last()
                                                    .map(|m| format!("From {} ({}):\n\n{}", m.from_name, m.from_email, m.body))
                                                    .unwrap_or_else(|| thread_sched.snippet.clone());
                                                ctx.dispatch(CrossAppEvent::ScheduleFromEmail {
                                                    subject: thread_sched.subject.clone(),
                                                    attendees,
                                                    notes,
                                                });
                                            }
                                        >
                                            {icon_calendar()}
                                            <span>"Schedule in Overbook"</span>
                                        </button>
                                    </div>

                                    <div class="br-tool-group">
                                        {if in_inbox {
                                            view! {
                                                <button
                                                    class="br-tool-btn"
                                                    title="Archive (e)"
                                                    aria-label="Archive"
                                                    on:click=move |_| archive_thread(tid_arch.clone())
                                                >
                                                    {icon_archive()}
                                                </button>
                                            }.into_any()
                                        } else {
                                            view! {
                                                <button
                                                    class="br-tool-btn"
                                                    title="Move to Inbox"
                                                    aria-label="Move to Inbox"
                                                    on:click=move |_| restore_to_inbox(tid_rest.clone())
                                                >
                                                    {icon_inbox()}
                                                </button>
                                            }.into_any()
                                        }}

                                        <div class="br-popover-anchor">
                                            <button
                                                class=move || if snooze_menu_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                                                title="Snooze thread"
                                                aria-label="Snooze"
                                                on:click=move |ev: ev::MouseEvent| {
                                                    ev.stop_propagation();
                                                    ctx.launcher_open.set(false);
                                                    eml_menu_open.set(false);
                                                    snooze_menu_open.update(|v| *v = !*v);
                                                }
                                            >
                                                {icon_clock()}
                                            </button>
                                            <Show when=move || snooze_menu_open.get()>
                                                <div
                                                    class="br-popover-backdrop"
                                                    on:click=move |_| snooze_menu_open.set(false)
                                                />
                                                <div
                                                    class="br-popover br-menu br-menu-right"
                                                    on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                                                >
                                                    <div class="br-menu-label">"Snooze until"</div>
                                                    <button
                                                        class="br-menu-item"
                                                        on:click={
                                                            let s1 = tid_snooze1.clone();
                                                            move |_| snooze_thread(s1.clone(), "Later Today 4:00 PM".into())
                                                        }
                                                    >
                                                        <span>"Later Today"</span>
                                                        <span class="br-menu-shortcut">"4:00 PM"</span>
                                                    </button>
                                                    <button
                                                        class="br-menu-item"
                                                        on:click={
                                                            let s2 = tid_snooze2.clone();
                                                            move |_| snooze_thread(s2.clone(), "Tomorrow 9:00 AM".into())
                                                        }
                                                    >
                                                        <span>"Tomorrow"</span>
                                                        <span class="br-menu-shortcut">"9:00 AM"</span>
                                                    </button>
                                                    <button
                                                        class="br-menu-item"
                                                        on:click={
                                                            let s3 = tid_snooze3.clone();
                                                            move |_| snooze_thread(s3.clone(), "Next Monday 9:00 AM".into())
                                                        }
                                                    >
                                                        <span>"Next Monday"</span>
                                                        <span class="br-menu-shortcut">"9:00 AM"</span>
                                                    </button>
                                                </div>
                                            </Show>
                                        </div>

                                        <button
                                            class=if is_starred { "br-tool-btn active" } else { "br-tool-btn" }
                                            title="Star / Unstar (s)"
                                            aria-label="Star"
                                            on:click=move |_| toggle_star_thread(tid_star.clone())
                                        >
                                            {icon_star(is_starred)}
                                        </button>
                                        <button
                                            class="br-tool-btn"
                                            title=if is_unread { "Mark as Read (u)" } else { "Mark as Unread (u)" }
                                            aria-label="Toggle unread"
                                            on:click=move |_| toggle_unread_thread(tid_unread.clone())
                                        >
                                            {if is_unread {
                                                icon_mail_open().into_any()
                                            } else {
                                                icon_mail(14).into_any()
                                            }}
                                        </button>
                                        <button
                                            class="br-tool-btn"
                                            title="Export thread as .eml"
                                            aria-label="Export .eml"
                                            on:click=move |_| export_thread_eml(&thread_eml)
                                        >
                                            {icon_download()}
                                        </button>
                                        <button
                                            class="br-tool-btn ra-btn-danger-ghost"
                                            title="Move to Trash (#)"
                                            aria-label="Move to Trash"
                                            on:click=move |_| trash_thread(tid_trash.clone())
                                        >
                                            {icon_trash()}
                                        </button>
                                    </div>
                                </div>

                                <div class="ra-reader-scroll">
                                    <div class="ra-reader-inner">
                                        <div class="ra-reader-head">
                                            <h1 class="ra-reader-subject">{thread.subject.clone()}</h1>
                                            <div class="ra-reader-tags">
                                                {existing_labels.into_iter().map(|lbl| {
                                                    let dot = format!("background:{};", label_color(&lbl));
                                                    let tid_r = tid_rem_base.clone();
                                                    let lbl_r = lbl.clone();
                                                    view! {
                                                        <span class="ra-label-chip">
                                                            <span class="ra-label-dot" style=dot></span>
                                                            <span>{lbl}</span>
                                                            <button
                                                                class="ra-label-remove"
                                                                title="Remove label"
                                                                on:click=move |_| {
                                                                    let tid_c = tid_r.clone();
                                                                    let lbl_c = lbl_r.clone();
                                                                    update_mail(Box::new(move |ws| {
                                                                        if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid_c) {
                                                                            t.labels.retain(|x| !x.eq_ignore_ascii_case(&lbl_c));
                                                                        }
                                                                    }));
                                                                }
                                                            >"×"</button>
                                                        </span>
                                                    }
                                                }).collect_view()}

                                                {(!available_to_add.is_empty()).then(|| view! {
                                                    <select
                                                        class="br-tool-select ra-label-select"
                                                        aria-label="Add label"
                                                        on:change=move |ev| {
                                                            let val = event_target_value(&ev);
                                                            if !val.is_empty() {
                                                                let tid_c = tid_add_lbl.clone();
                                                                update_mail(Box::new(move |ws| {
                                                                    if let Some(t) = ws.threads.iter_mut().find(|t| t.id == tid_c) {
                                                                        if !t.labels.iter().any(|x| x.eq_ignore_ascii_case(&val)) {
                                                                            t.labels.push(val);
                                                                        }
                                                                    }
                                                                }));
                                                            }
                                                        }
                                                    >
                                                        <option value="">"+ Label"</option>
                                                        {available_to_add.into_iter().map(|lbl| {
                                                            let val = lbl.clone();
                                                            view! {
                                                                <option value=val>{lbl}</option>
                                                            }
                                                        }).collect_view()}
                                                    </select>
                                                })}
                                            </div>
                                        </div>

                                        {risk.requires_safeguard.then(|| view! {
                                            <div class="ra-blast-banner">
                                                <span class="ra-icon-inline" style="color:var(--warning);">{icon_alert(15)}</span>
                                                <span>
                                                    <strong>"Reply All Safeguard: "</strong>
                                                    {format!(
                                                        "~{} recipients on this thread (HR risk {}%). Pressing ",
                                                        risk.estimated_coworkers, risk.hr_risk_percent
                                                    )}
                                                    <span class="ra-kbd-mini">"a"</span>
                                                    " will ask you to confirm first."
                                                </span>
                                            </div>
                                        })}

                                        <div class="ra-msg-list">
                                            {thread.messages.iter().map(|msg| {
                                                let initials: String = msg
                                                    .from_name
                                                    .split_whitespace()
                                                    .filter_map(|w| w.chars().next())
                                                    .take(2)
                                                    .collect::<String>()
                                                    .to_uppercase();
                                                let to_str = msg.to.join(", ");
                                                let cc_str = msg.cc.join(", ");
                                                let card_cls = if msg.is_outgoing {
                                                    "ra-msg-card outgoing"
                                                } else {
                                                    "ra-msg-card"
                                                };
                                                view! {
                                                    <article class=card_cls>
                                                        <div class="ra-msg-head">
                                                            <div class="ra-msg-author">
                                                                <div class="ra-msg-avatar">
                                                                    {if initials.is_empty() { "?".to_string() } else { initials }}
                                                                </div>
                                                                <div style="min-width:0;">
                                                                    <div class="ra-msg-from">
                                                                        <span>{msg.from_name.clone()}</span>
                                                                        <span class="ra-msg-email">{format!("<{}>", msg.from_email)}</span>
                                                                        {msg.is_outgoing.then(|| view! {
                                                                            <span class="ra-msg-sent-tag">"Sent"</span>
                                                                        })}
                                                                    </div>
                                                                    <div class="ra-msg-addrs">
                                                                        {format!("To: {to_str}")}
                                                                        {(!cc_str.is_empty()).then(|| format!(" · Cc: {cc_str}"))}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <span class="ra-msg-time">{msg.timestamp.clone()}</span>
                                                        </div>
                                                        <div class="ra-msg-body">{msg.body.clone()}</div>
                                                    </article>
                                                }
                                            }).collect_view()}
                                        </div>

                                        {(!thread.attachments.is_empty()).then(|| view! {
                                            <div class="ra-attachments-section">
                                                <div class="ra-attachments-heading">
                                                    {format!("Attachments ({})", thread.attachments.len())}
                                                </div>
                                                <div class="ra-attachments-bar">
                                                    {thread.attachments.iter().map(|att| {
                                                        let file_id_opt = att.file_id.clone();
                                                        let display_name = attachment_display_name(ctx, att);
                                                        let size = att.size_label.clone();
                                                        let exists_in_drive = file_id_opt
                                                            .as_deref()
                                                            .is_some_and(|fid| ctx.drive.with_untracked(|d| d.get_file(fid).is_some()));
                                                        view! {
                                                            <button
                                                                class="ra-att-card"
                                                                title=if exists_in_drive {
                                                                    "Open attached file in Boredroom"
                                                                } else {
                                                                    "Attached file"
                                                                }
                                                                on:click=move |_| {
                                                                    if let Some(ref fid) = file_id_opt {
                                                                        if ctx.get_file(fid).is_some() {
                                                                            ctx.open_file(fid);
                                                                        } else {
                                                                            ctx.toast_info(
                                                                                "Attachment not in Drive",
                                                                                "Load the demo workspace or attach a local Hoard file to open it directly.",
                                                                            );
                                                                        }
                                                                    } else {
                                                                        ctx.toast_info(
                                                                            "Attachment preview",
                                                                            "This external attachment is metadata-only.",
                                                                        );
                                                                    }
                                                                }
                                                            >
                                                                <span class="ra-icon-inline" style="color:var(--accent);">{icon_paperclip()}</span>
                                                                <div style="text-align:left;">
                                                                    <div style="font-size:12.5px;font-weight:500;color:var(--text-primary);">{display_name}</div>
                                                                    <div style="font-size:11px;color:var(--text-muted);">
                                                                        {size}
                                                                        {exists_in_drive.then(|| " · Open in app ↗")}
                                                                    </div>
                                                                </div>
                                                            </button>
                                                        }
                                                    }).collect_view()}
                                                </div>
                                            </div>
                                        })}
                                    </div>
                                </div>

                                <div class="ra-reply-bar">
                                    <button
                                        class="br-btn br-btn-primary br-btn-sm"
                                        on:click=move |_| open_reply(&thread_reply_bot)
                                    >
                                        <span class="ra-icon-inline">{icon_reply()}</span>
                                        <span>"Reply"</span>
                                    </button>
                                    <button
                                        class=if risk.requires_safeguard {
                                            "br-btn br-btn-sm ra-btn-warn"
                                        } else {
                                            "br-btn br-btn-sm"
                                        }
                                        on:click=move |_| open_reply_all_or_safeguard(&thread_all_bot)
                                    >
                                        {if risk.requires_safeguard {
                                            view! {
                                                <span class="ra-icon-inline">{icon_alert(13)}</span>
                                                <span>{format!("Reply All ({})", risk.estimated_coworkers)}</span>
                                            }.into_any()
                                        } else {
                                            view! {
                                                <span class="ra-icon-inline">{icon_reply_all()}</span>
                                                <span>"Reply All"</span>
                                            }.into_any()
                                        }}
                                    </button>
                                    <button
                                        class="br-btn br-btn-sm"
                                        on:click=move |_| open_forward(&thread_fwd_bot)
                                    >
                                        <span class="ra-icon-inline">{icon_forward()}</span>
                                        <span>"Forward"</span>
                                    </button>
                                </div>
                            }.into_any()
                        }
                    }}
                </section>
            </div>

            // ================================================================
            // Dramatic "Are You SURE You Want to Reply All?" Safeguard Modal
            // ================================================================
            {move || safeguard_pending.get().map(|pending| {
                let p_wise = pending.clone();
                let p_bold = pending.clone();
                let analysis = pending.analysis.clone();
                let meter_style = format!("width:{}%;", analysis.hr_risk_percent);
                let all_recips: Vec<String> = analysis
                    .reply_all_to
                    .iter()
                    .chain(analysis.reply_all_cc.iter())
                    .cloned()
                    .collect();

                view! {
                    <div
                        class="br-modal-backdrop"
                        on:click=move |_| safeguard_pending.set(None)
                    >
                        <div
                            class="br-modal ra-safeguard-modal"
                            on:click=move |ev| ev.stop_propagation()
                        >
                            <div class="ra-safeguard-hero">
                                <div class="ra-safeguard-emblem">{icon_alert(24)}</div>
                                <h2 class="ra-safeguard-title">"Are You SURE You Want to Reply All?"</h2>
                                <p class="ra-safeguard-headline">{analysis.headline.clone()}</p>
                                <p class="ra-safeguard-sub">{analysis.subtext.clone()}</p>
                            </div>

                            <div class="ra-risk-box">
                                <div class="ra-risk-row">
                                    <span>"Estimated HR Meeting Probability"</span>
                                    <span style="color:var(--danger);">{format!("{}%", analysis.hr_risk_percent)}</span>
                                </div>
                                <div class="ra-risk-track">
                                    <div class="ra-risk-fill" style=meter_style></div>
                                </div>
                                <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">
                                    {format!("Blast radius addresses ({}):", all_recips.len())}
                                </div>
                                <div class="ra-recipient-preview">
                                    {all_recips.into_iter().map(|addr| view! {
                                        <span class="ra-chip">{addr}</span>
                                    }).collect_view()}
                                </div>
                            </div>

                            <div class="ra-safeguard-actions">
                                <button
                                    class="br-btn br-btn-ghost br-btn-sm"
                                    on:click=move |_| safeguard_pending.set(None)
                                >
                                    "Cancel"
                                </button>
                                <div class="ra-safeguard-actions-right">
                                    <button
                                        class="br-btn br-btn-danger br-btn-sm"
                                        on:click=move |_| {
                                            let subj = if p_bold.subject.to_ascii_lowercase().starts_with("re:") {
                                                p_bold.subject.clone()
                                            } else {
                                                format!("Re: {}", p_bold.subject)
                                            };
                                            compose_draft.set(ComposeDraft {
                                                reply_thread_id: Some(p_bold.thread_id.clone()),
                                                editing_draft_id: None,
                                                to: p_bold.analysis.reply_all_to.join(", "),
                                                cc: p_bold.analysis.reply_all_cc.join(", "),
                                                subject: subj,
                                                body: String::new(),
                                                attachments: Vec::new(),
                                                is_bold_reply_all: true,
                                                auto_reply_sim: true,
                                            });
                                            safeguard_pending.set(None);
                                            compose_open.set(true);
                                        }
                                    >
                                        "Send Anyway (Bold)"
                                    </button>
                                    <button
                                        class="br-btn br-btn-primary br-btn-sm"
                                        on:click=move |_| {
                                            let subj = if p_wise.subject.to_ascii_lowercase().starts_with("re:") {
                                                p_wise.subject.clone()
                                            } else {
                                                format!("Re: {}", p_wise.subject)
                                            };
                                            compose_draft.set(ComposeDraft {
                                                reply_thread_id: Some(p_wise.thread_id.clone()),
                                                editing_draft_id: None,
                                                to: p_wise.analysis.sender_email.clone(),
                                                cc: String::new(),
                                                subject: subj,
                                                body: String::new(),
                                                attachments: Vec::new(),
                                                is_bold_reply_all: false,
                                                auto_reply_sim: true,
                                            });
                                            safeguard_pending.set(None);
                                            compose_open.set(true);
                                            ctx.toast_success(
                                                "Wisdom prevails",
                                                format!("Switched to private reply to {}.", p_wise.analysis.sender_name),
                                                "HR has cancelled the 3 PM check-in.",
                                            );
                                        }
                                    >
                                        "Reply Only to Sender (Wise)"
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                }
            })}

            // ================================================================
            // Rich Compose Modal (To, CC, Subject, Body, Attach from Hoard, Send, Draft, mailto:)
            // ================================================================
            {move || compose_open.get().then(|| {
                let send_now = move |_| {
                    let draft = compose_draft.get_untracked();
                    let to_addrs = parse_address_list(&draft.to);
                    let cc_addrs = parse_address_list(&draft.cc);
                    if to_addrs.is_empty() {
                        ctx.toast_error(&BoredError::invalid_input(
                            "Please enter at least one recipient in the To field.",
                        ));
                        return;
                    }
                    let subject = if draft.subject.trim().is_empty() {
                        "(No Subject)".to_string()
                    } else {
                        draft.subject.trim().to_string()
                    };
                    let body = draft.body.clone();
                    let (user_name, user_email) = ctx.settings.with_untracked(|s| {
                        (s.user_name.clone(), s.user_email.clone())
                    });
                    let now_label = chrono::Local::now().format("%I:%M %p").to_string();
                    let now_label = now_label.trim_start_matches('0').to_string();

                    let out_msg = EmailMessage {
                        id: new_id("msg"),
                        from_name: user_name,
                        from_email: user_email,
                        to: to_addrs.clone(),
                        cc: cc_addrs,
                        timestamp: now_label.clone(),
                        body: body.clone(),
                        is_outgoing: true,
                    };

                    let is_bold = draft.is_bold_reply_all;
                    let want_auto_reply = draft.auto_reply_sim;
                    let editing_draft_id = draft.editing_draft_id.clone();
                    let reply_thread_id = draft.reply_thread_id.clone();
                    let attachments = draft.attachments.clone();
                    let subj_for_reply = subject.clone();
                    let target_tid = RwSignal::new(String::new());

                    update_mail(Box::new(move |ws| {
                        if let Some(did) = editing_draft_id {
                            ws.threads.retain(|t| t.id != did);
                        }

                        if let Some(rtid) = reply_thread_id {
                            if let Some(existing) = ws.threads.iter_mut().find(|t| t.id == rtid) {
                                existing.messages.push(out_msg);
                                existing.snippet = build_snippet(&body);
                                existing.updated_at = now_label;
                                for att in attachments {
                                    if !existing.attachments.iter().any(|a| a.name == att.name) {
                                        existing.attachments.push(att);
                                    }
                                }
                                target_tid.set(existing.id.clone());
                                return;
                            }
                        }

                        let new_thr = EmailThread {
                            id: new_id("thr"),
                            subject: subject.clone(),
                            snippet: build_snippet(&body),
                            folder: MailFolder::Sent,
                            labels: Vec::new(),
                            unread: false,
                            starred: false,
                            snoozed_until: None,
                            attachments,
                            messages: vec![out_msg],
                            updated_at: now_label,
                        };
                        target_tid.set(new_thr.id.clone());
                        ws.threads.insert(0, new_thr);
                    }));

                    compose_open.set(false);
                    hoard_picker_open.set(false);
                    let final_tid = target_tid.get_untracked();

                    if is_bold {
                        ctx.toast_success(
                            "Reply All Sent (Bold!)",
                            format!("Dispatched \"{subj_for_reply}\" to everyone."),
                            "May your Slack DMs remain merciful.",
                        );
                    } else {
                        ctx.toast_success(
                            "Email sent",
                            format!("Sent \"{subj_for_reply}\" to {}.", to_addrs.join(", ")),
                            "Clean, crisp, and not a single meeting required.",
                        );
                    }

                    if want_auto_reply {
                        let seed_n = sim_counter.get_untracked() + 1;
                        sim_counter.set(seed_n);
                        let reply_msg = build_auto_reply(&to_addrs, &subj_for_reply, seed_n);
                        let reply_from = reply_msg.from_name.clone();
                        let reply_snippet = build_snippet(&reply_msg.body);
                        let reply_ts = reply_msg.timestamp.clone();
                        if let Some(win) = web_sys::window() {
                            let cb = Closure::once_into_js(move || {
                                update_mail(Box::new(move |ws| {
                                    let rules = ws.rules.clone();
                                    if let Some(thr) = ws.threads.iter_mut().find(|t| t.id == final_tid) {
                                        thr.messages.push(reply_msg);
                                        thr.snippet = reply_snippet;
                                        thr.updated_at = reply_ts;
                                        thr.folder = MailFolder::Inbox;
                                        thr.unread = true;
                                        let _ = apply_rules_to_thread(thr, &rules);
                                    }
                                }));
                                ctx.toast_info(
                                    format!("Auto-reply from {reply_from}"),
                                    format!("Replied to \"{subj_for_reply}\" in your Inbox."),
                                );
                            });
                            let _ = win.set_timeout_with_callback_and_timeout_and_arguments_0(
                                cb.unchecked_ref(),
                                1200,
                            );
                        }
                    }
                };

                let save_draft = move |_| {
                    let draft = compose_draft.get_untracked();
                    let (user_name, user_email) = ctx.settings.with_untracked(|s| {
                        (s.user_name.clone(), s.user_email.clone())
                    });
                    let now_label = chrono::Local::now().format("%I:%M %p").to_string();
                    let now_label = now_label.trim_start_matches('0').to_string();
                    let draft_id = draft
                        .editing_draft_id
                        .clone()
                        .unwrap_or_else(|| new_id("draft"));
                    let subject = if draft.subject.trim().is_empty() {
                        "(Untitled Draft)".to_string()
                    } else {
                        draft.subject.trim().to_string()
                    };
                    let msg = EmailMessage {
                        id: new_id("msg"),
                        from_name: user_name,
                        from_email: user_email,
                        to: parse_address_list(&draft.to),
                        cc: parse_address_list(&draft.cc),
                        timestamp: now_label.clone(),
                        body: draft.body.clone(),
                        is_outgoing: true,
                    };
                    let thr = EmailThread {
                        id: draft_id.clone(),
                        subject: subject.clone(),
                        snippet: build_snippet(&draft.body),
                        folder: MailFolder::Drafts,
                        labels: Vec::new(),
                        unread: false,
                        starred: false,
                        snoozed_until: None,
                        attachments: draft.attachments.clone(),
                        messages: vec![msg],
                        updated_at: now_label,
                    };
                    update_mail(Box::new(move |ws| {
                        ws.threads.retain(|t| t.id != draft_id);
                        ws.threads.insert(0, thr);
                    }));
                    compose_open.set(false);
                    ctx.toast_success(
                        "Draft saved",
                        format!("Saved \"{subject}\" in Drafts."),
                        "Smart move — sleep on it before hitting send.",
                    );
                };

                let mailto_href = move || {
                    let d = compose_draft.get();
                    build_mailto_href(&d.to, &d.cc, &d.subject, &d.body)
                };

                let hoard_files = move || {
                    ctx.drive.with(|d| {
                        d.list_files(false)
                            .into_iter()
                            .filter(|f| {
                                f.id != SAMPLE_SQUINT_FILE_ID
                                    && !f.name.to_ascii_lowercase().ends_with(".squint.json")
                            })
                            .cloned()
                            .collect::<Vec<_>>()
                    })
                };

                view! {
                    <div
                        class="br-modal-backdrop"
                        on:click=move |_| compose_open.set(false)
                    >
                        <div
                            class="br-modal ra-compose-modal"
                            on:click=move |ev| ev.stop_propagation()
                        >
                            <div class="br-modal-header">
                                <h2 class="br-modal-title">
                                    {move || if compose_draft.with(|d| d.is_bold_reply_all) {
                                        "Compose — Bold Reply All"
                                    } else if compose_draft.with(|d| d.reply_thread_id.is_some()) {
                                        "Reply"
                                    } else {
                                        "New Message"
                                    }}
                                </h2>
                                <button
                                    class="br-icon-btn"
                                    title="Close (Esc)"
                                    aria-label="Close"
                                    on:click=move |_| compose_open.set(false)
                                >
                                    {icon_close()}
                                </button>
                            </div>

                            <div class="br-modal-body" style="gap:12px;">
                                {move || compose_draft.with(|d| d.is_bold_reply_all).then(|| view! {
                                    <div class="ra-blast-banner">
                                        <span class="ra-icon-inline" style="color:var(--warning);">{icon_alert(14)}</span>
                                        <span>"Bold Reply All armed. May the odds be ever in your favor."</span>
                                    </div>
                                })}

                                <div class="ra-form-field">
                                    <label class="ra-form-label">"To"</label>
                                    <input
                                        class="br-input"
                                        type="text"
                                        placeholder="morgan@boredroom.local, priya@boredroom.local"
                                        prop:value=move || compose_draft.with(|d| d.to.clone())
                                        on:input=move |ev| {
                                            let v = event_target_value(&ev);
                                            compose_draft.update(|d| d.to = v);
                                        }
                                    />
                                </div>

                                <div class="ra-form-field">
                                    <label class="ra-form-label">"CC"</label>
                                    <input
                                        class="br-input"
                                        type="text"
                                        placeholder="Optional CC recipients"
                                        prop:value=move || compose_draft.with(|d| d.cc.clone())
                                        on:input=move |ev| {
                                            let v = event_target_value(&ev);
                                            compose_draft.update(|d| d.cc = v);
                                        }
                                    />
                                </div>

                                <div class="ra-form-field">
                                    <label class="ra-form-label">"Subject"</label>
                                    <input
                                        class="br-input"
                                        type="text"
                                        placeholder="Subject"
                                        prop:value=move || compose_draft.with(|d| d.subject.clone())
                                        on:input=move |ev| {
                                            let v = event_target_value(&ev);
                                            compose_draft.update(|d| d.subject = v);
                                        }
                                    />
                                </div>

                                <div class="ra-form-field">
                                    <label class="ra-form-label">"Message"</label>
                                    <textarea
                                        class="br-textarea ra-compose-textarea"
                                        placeholder="Write your message…"
                                        prop:value=move || compose_draft.with(|d| d.body.clone())
                                        on:input=move |ev| {
                                            let v = event_target_value(&ev);
                                            compose_draft.update(|d| d.body = v);
                                        }
                                    ></textarea>
                                </div>

                                <div style="display:flex;flex-direction:column;gap:8px;">
                                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                                        <button
                                            class="br-btn br-btn-sm"
                                            on:click=move |_| hoard_picker_open.update(|v| *v = !*v)
                                        >
                                            <span class="ra-icon-inline">{icon_paperclip()}</span>
                                            <span>
                                                {move || if hoard_picker_open.get() {
                                                    "Hide Hoard Picker"
                                                } else {
                                                    "Attach from Hoard"
                                                }}
                                            </span>
                                        </button>

                                        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--text-secondary);cursor:pointer;">
                                            <input
                                                type="checkbox"
                                                prop:checked=move || compose_draft.with(|d| d.auto_reply_sim)
                                                on:change=move |ev| {
                                                    let checked = event_target_checked(&ev);
                                                    compose_draft.update(|d| d.auto_reply_sim = checked);
                                                }
                                            />
                                            <span>"Simulate witty auto-reply"</span>
                                        </label>
                                    </div>

                                    {move || {
                                        let atts = compose_draft.with(|d| d.attachments.clone());
                                        (!atts.is_empty()).then(|| view! {
                                            <div style="display:flex;flex-wrap:wrap;gap:6px;">
                                                {atts.into_iter().map(|att| {
                                                    let name_rm = att.name.clone();
                                                    let display = attachment_display_name(ctx, &att);
                                                    view! {
                                                        <span class="ra-label-chip">
                                                            <span class="ra-icon-inline">{icon_paperclip()}</span>
                                                            <span>{format!("{} ({})", display, att.size_label)}</span>
                                                            <button
                                                                class="ra-label-remove"
                                                                on:click=move |_| {
                                                                    compose_draft.update(|d| d.attachments.retain(|a| a.name != name_rm));
                                                                }
                                                            >"×"</button>
                                                        </span>
                                                    }
                                                }).collect_view()}
                                            </div>
                                        })
                                    }}

                                    {move || hoard_picker_open.get().then(|| {
                                        let files = hoard_files();
                                        view! {
                                            <div class="ra-hoard-picker">
                                                <div style="font-size:11px;font-weight:500;color:var(--text-muted);">
                                                    "Select a file from Hoard:"
                                                </div>
                                                {if files.is_empty() {
                                                    view! {
                                                        <div class="br-muted" style="font-size:12px;padding:6px 2px;">
                                                            "No files in Hoard yet."
                                                        </div>
                                                    }.into_any()
                                                } else {
                                                    files.into_iter().map(|f| {
                                                        let size_lbl = format_bytes(f.size_bytes);
                                                        let display = f.display_name();
                                                        let att = EmailAttachment {
                                                            name: display.clone(),
                                                            size_label: size_lbl.clone(),
                                                            file_id: Some(f.id.clone()),
                                                        };
                                                        view! {
                                                            <button
                                                                class="ra-hoard-item"
                                                                on:click=move |_| {
                                                                    let a = att.clone();
                                                                    compose_draft.update(|d| {
                                                                        if !d.attachments.iter().any(|x| x.file_id == a.file_id && x.name == a.name) {
                                                                            d.attachments.push(a);
                                                                        }
                                                                    });
                                                                    hoard_picker_open.set(false);
                                                                }
                                                            >
                                                                <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                                                                    <strong style="margin-right:6px;font-weight:600;">{f.app.name()}</strong>
                                                                    <span>{display}</span>
                                                                </span>
                                                                <span class="br-muted" style="font-size:11px;flex-shrink:0;">
                                                                    {format!("{} · {}", f.folder_path, size_lbl)}
                                                                </span>
                                                            </button>
                                                        }
                                                    }).collect_view().into_any()
                                                }}
                                            </div>
                                        }
                                    })}
                                </div>
                            </div>

                            <div class="ra-compose-footer">
                                <a
                                    class="br-btn br-btn-sm br-btn-ghost"
                                    href=mailto_href
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Hand off draft to your operating system's default mail client"
                                >
                                    <span class="ra-icon-inline">{icon_external()}</span>
                                    <span>"Open in Native Mail"</span>
                                </a>

                                <div style="display:flex;align-items:center;gap:8px;">
                                    <button class="br-btn br-btn-sm" on:click=save_draft>
                                        "Save Draft"
                                    </button>
                                    <button class="br-btn br-btn-primary br-btn-sm" on:click=send_now>
                                        <span class="ra-icon-inline">{icon_send()}</span>
                                        <span>"Send"</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                }
            })}

            // ================================================================
            // Inbox Automation Rules Studio Modal
            // ================================================================
            {move || rules_open.get().then(|| {
                let add_rule = move |_| {
                    let contains = new_rule_contains.get_untracked().trim().to_string();
                    let field = new_rule_field.get_untracked();
                    if contains.is_empty() && field != "has_attachment" {
                        ctx.toast_error(&BoredError::invalid_input(
                            "Enter text to match (e.g. 'urgent' or 'Boss').",
                        ));
                        return;
                    }
                    let action_kind = new_rule_action.get_untracked();
                    let action_val = new_rule_value.get_untracked().trim().to_string();
                    let name_raw = new_rule_name.get_untracked().trim().to_string();
                    let name = if name_raw.is_empty() {
                        format!("If {field} contains \"{contains}\"")
                    } else {
                        name_raw
                    };
                    let rule = MailRuleConfig {
                        id: new_id("rule"),
                        name: name.clone(),
                        enabled: true,
                        match_field: field,
                        match_contains: contains,
                        action_kind,
                        action_value: if action_val.is_empty() { "true".into() } else { action_val },
                    };
                    update_mail(Box::new(move |ws| {
                        ws.rules.push(rule);
                    }));
                    new_rule_name.set(String::new());
                    new_rule_contains.set(String::new());
                    ctx.toast_success(
                        "Inbox rule added",
                        format!("Created rule \"{name}\"."),
                        "Automated email triage unlocked.",
                    );
                };

                let run_now = move |_| {
                    let result_sig = RwSignal::new((0usize, 0usize));
                    update_mail(Box::new(move |ws| {
                        let summary = run_rules_on_inbox(ws);
                        result_sig.set((summary.threads_affected, summary.total_rule_hits));
                    }));
                    let (threads_hit, rule_hits) = result_sig.get_untracked();
                    if threads_hit == 0 {
                        ctx.toast_info(
                            "Rules evaluated",
                            "No Inbox threads matched your active rules.",
                        );
                    } else {
                        ctx.toast_success(
                            "Inbox rules executed",
                            format!("Updated {threads_hit} thread(s) with {rule_hits} rule match(es)."),
                            "Your Inbox practically manages itself.",
                        );
                    }
                };

                view! {
                    <div
                        class="br-modal-backdrop"
                        on:click=move |_| rules_open.set(false)
                    >
                        <div
                            class="br-modal ra-rules-modal"
                            on:click=move |ev| ev.stop_propagation()
                        >
                            <div class="br-modal-header">
                                <div>
                                    <h2 class="br-modal-title">"Inbox Rules"</h2>
                                    <div class="br-muted" style="font-size:12px;">
                                        "Runs automatically on incoming mail and imported .eml messages."
                                    </div>
                                </div>
                                <div style="display:flex;align-items:center;gap:6px;">
                                    <button class="br-btn br-btn-primary br-btn-sm" on:click=run_now>
                                        <span class="ra-icon-inline">{icon_play()}</span>
                                        <span>"Run Now"</span>
                                    </button>
                                    <button
                                        class="br-icon-btn"
                                        aria-label="Close"
                                        on:click=move |_| rules_open.set(false)
                                    >
                                        {icon_close()}
                                    </button>
                                </div>
                            </div>

                            <div class="br-modal-body">
                                <div style="display:flex;flex-direction:column;gap:8px;">
                                    {move || {
                                        let rules = workspace.with(|ws| ws.rules.clone());
                                        if rules.is_empty() {
                                            view! {
                                                <div class="br-muted" style="font-size:13px;padding:12px 0;text-align:center;">
                                                    "No rules yet. Create one below to auto-triage your inbox."
                                                </div>
                                            }.into_any()
                                        } else {
                                            rules.into_iter().map(|rule| {
                                                let rid_toggle = rule.id.clone();
                                                let rid_del = rule.id.clone();
                                                let summary_text = format!(
                                                    "IF {} contains \"{}\" → {} {}",
                                                    rule.match_field,
                                                    rule.match_contains,
                                                    rule.action_kind,
                                                    if rule.action_kind == "label" || rule.action_kind == "snooze" {
                                                        format!("\"{}\"", rule.action_value)
                                                    } else {
                                                        String::new()
                                                    }
                                                );
                                                view! {
                                                    <div class="ra-rule-card">
                                                        <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;flex:1;min-width:0;">
                                                            <input
                                                                type="checkbox"
                                                                style="margin-top:3px;"
                                                                prop:checked=rule.enabled
                                                                on:change=move |_| {
                                                                    let id_c = rid_toggle.clone();
                                                                    update_mail(Box::new(move |ws| {
                                                                        if let Some(r) = ws.rules.iter_mut().find(|r| r.id == id_c) {
                                                                            r.enabled = !r.enabled;
                                                                        }
                                                                    }));
                                                                }
                                                            />
                                                            <div style="min-width:0;">
                                                                <div style="font-weight:600;font-size:13px;">{rule.name}</div>
                                                                <div class="br-muted" style="font-size:12px;">{summary_text}</div>
                                                            </div>
                                                        </label>
                                                        <button
                                                            class="br-tool-btn ra-btn-danger-ghost"
                                                            title="Delete rule"
                                                            aria-label="Delete rule"
                                                            on:click=move |_| {
                                                                let id_c = rid_del.clone();
                                                                update_mail(Box::new(move |ws| {
                                                                    ws.rules.retain(|r| r.id != id_c);
                                                                }));
                                                            }
                                                        >
                                                            {icon_trash()}
                                                        </button>
                                                    </div>
                                                }
                                            }).collect_view().into_any()
                                        }
                                    }}
                                </div>

                                <div class="br-card" style="padding:14px;display:flex;flex-direction:column;gap:10px;">
                                    <div style="font-weight:600;font-size:13px;">"New Rule"</div>
                                    <div class="ra-form-field">
                                        <label class="ra-form-label">"Rule Name"</label>
                                        <input
                                            class="br-input"
                                            type="text"
                                            placeholder="e.g. Auto-star emails from Boss"
                                            prop:value=move || new_rule_name.get()
                                            on:input=move |ev| new_rule_name.set(event_target_value(&ev))
                                        />
                                    </div>
                                    <div class="ra-rule-form-grid">
                                        <div class="ra-form-field">
                                            <label class="ra-form-label">"When Field"</label>
                                            <select
                                                class="br-select"
                                                prop:value=move || new_rule_field.get()
                                                on:change=move |ev| new_rule_field.set(event_target_value(&ev))
                                            >
                                                <option value="subject">"Subject"</option>
                                                <option value="sender">"Sender (From)"</option>
                                                <option value="body">"Message Body"</option>
                                                <option value="any">"Any Text"</option>
                                                <option value="has_attachment">"Has Attachment"</option>
                                            </select>
                                        </div>
                                        <div class="ra-form-field">
                                            <label class="ra-form-label">"Contains"</label>
                                            <input
                                                class="br-input"
                                                type="text"
                                                placeholder="urgent, Boss, bagels…"
                                                prop:value=move || new_rule_contains.get()
                                                on:input=move |ev| new_rule_contains.set(event_target_value(&ev))
                                            />
                                        </div>
                                        <div class="ra-form-field">
                                            <label class="ra-form-label">"Then Action"</label>
                                            <select
                                                class="br-select"
                                                prop:value=move || new_rule_action.get()
                                                on:change=move |ev| new_rule_action.set(event_target_value(&ev))
                                            >
                                                <option value="label">"Apply Label"</option>
                                                <option value="star">"Star Thread"</option>
                                                <option value="archive">"Archive Automatically"</option>
                                                <option value="mark_read">"Mark as Read"</option>
                                                <option value="snooze">"Snooze Thread"</option>
                                            </select>
                                        </div>
                                        <div class="ra-form-field">
                                            <label class="ra-form-label">"Label / Value"</label>
                                            <input
                                                class="br-input"
                                                type="text"
                                                placeholder="Urgent / Finance / Tomorrow 9 AM"
                                                prop:value=move || new_rule_value.get()
                                                on:input=move |ev| new_rule_value.set(event_target_value(&ev))
                                            />
                                        </div>
                                    </div>
                                    <div style="display:flex;justify-content:flex-end;">
                                        <button class="br-btn br-btn-primary br-btn-sm" on:click=add_rule>
                                            "Add Rule"
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                }
            })}
        </div>
    }
}

fn is_typing_target(ev: &web_sys::KeyboardEvent) -> bool {
    let Some(target) = ev.target() else {
        return false;
    };
    let Ok(el) = target.dyn_into::<web_sys::Element>() else {
        return false;
    };
    let tag = el.tag_name().to_ascii_uppercase();
    if matches!(tag.as_str(), "INPUT" | "TEXTAREA" | "SELECT") {
        return true;
    }
    el.get_attribute("contenteditable")
        .is_some_and(|v| v != "false")
}

fn sanitize_eml_filename(subject: &str) -> String {
    let cleaned: String = subject
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else if c.is_whitespace() {
                '-'
            } else {
                '_'
            }
        })
        .take(48)
        .collect();
    let trimmed = cleaned.trim_matches(['-', '_']);
    if trimmed.is_empty() {
        "replyall-message".to_string()
    } else {
        trimmed.to_string()
    }
}
