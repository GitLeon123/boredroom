//! Pure-Rust Inbox Rules bridge (`boredroom-macros::InboxRuleEngine`), Reply All blast-radius
//! safeguard analysis, simulated hilarious incoming office mail, and `mailto:` builder.

use boredroom_core::{
    new_id, EmailAttachment, EmailMessage, EmailThread, MailFolder, MailRuleConfig, MailWorkspace,
};
use boredroom_macros::{
    EmailContext, InboxRule, InboxRuleEngine, MacroAction, RuleAction, RuleCondition, RuleField,
    RuleMatchMode,
};
use boredroom_storage::{SAMPLE_CELLMATE_FILE_ID, SAMPLE_PDF_FILE_ID, SAMPLE_TYPO_FILE_ID};
use std::collections::BTreeSet;

/// Signature ReplyAll labels always visible in the left rail.
pub const DEFAULT_LABELS: &[&str] = &[
    "Urgent",
    "Definitely Could Be An Email",
    "Finance",
    "Snack Committee",
];

/// Convert a persisted `MailRuleConfig` into `boredroom_macros::InboxRule`.
pub fn config_to_inbox_rule(cfg: &MailRuleConfig) -> InboxRule {
    let condition = match cfg.match_field.to_ascii_lowercase().as_str() {
        "sender" | "from" => RuleCondition::contains(RuleField::Sender, &cfg.match_contains),
        "body" => RuleCondition::contains(RuleField::Body, &cfg.match_contains),
        "any" | "all" => RuleCondition::contains(RuleField::AnyText, &cfg.match_contains),
        "has_attachment" => {
            let expected = !cfg.match_contains.trim().eq_ignore_ascii_case("false");
            RuleCondition::has_attachment(expected)
        }
        _ => RuleCondition::contains(RuleField::Subject, &cfg.match_contains),
    };

    let action = match cfg.action_kind.to_ascii_lowercase().as_str() {
        "star" => RuleAction::Star(!cfg.action_value.trim().eq_ignore_ascii_case("false")),
        "archive" => RuleAction::Archive,
        "mark_read" | "read" => {
            RuleAction::MarkRead(!cfg.action_value.trim().eq_ignore_ascii_case("false"))
        }
        "snooze" => {
            let until = if cfg.action_value.trim().is_empty() {
                "Tomorrow 9:00 AM".to_string()
            } else {
                cfg.action_value.trim().to_string()
            };
            RuleAction::Snooze(until)
        }
        _ => {
            let label = if cfg.action_value.trim().is_empty() {
                "Triage".to_string()
            } else {
                cfg.action_value.trim().to_string()
            };
            RuleAction::AddLabel(label)
        }
    };

    InboxRule {
        id: cfg.id.clone(),
        name: cfg.name.clone(),
        enabled: cfg.enabled,
        match_mode: RuleMatchMode::All,
        conditions: vec![condition],
        actions: vec![action],
        stop_processing: false,
    }
}

/// Project an `EmailThread` to `boredroom_macros::EmailContext` for rule evaluation.
pub fn thread_to_email_context(thread: &EmailThread) -> EmailContext {
    let sender = thread
        .messages
        .last()
        .map(|m| format!("{} <{}>", m.from_name, m.from_email))
        .unwrap_or_default();
    let body = thread
        .messages
        .iter()
        .map(|m| m.body.as_str())
        .collect::<Vec<_>>()
        .join("\n");

    EmailContext {
        thread_id: thread.id.clone(),
        sender,
        subject: thread.subject.clone(),
        body,
        has_attachment: !thread.attachments.is_empty(),
        labels: thread.labels.clone(),
        is_read: !thread.unread,
        is_starred: thread.starred,
    }
}

/// Evaluate all enabled rules on a single thread and apply resulting actions in place.
/// Returns the names of every rule that matched.
pub fn apply_rules_to_thread(thread: &mut EmailThread, rules: &[MailRuleConfig]) -> Vec<String> {
    let mut engine = InboxRuleEngine::new();
    for cfg in rules {
        if cfg.enabled && (!cfg.match_contains.trim().is_empty() || cfg.match_field == "has_attachment") {
            engine.add_rule(config_to_inbox_rule(cfg));
        }
    }

    let ctx = thread_to_email_context(thread);
    let eval = engine.evaluate_email(&ctx);
    if eval.matched_rule_ids.is_empty() {
        return Vec::new();
    }

    for action in eval.actions {
        match action {
            MacroAction::AddLabel { label, .. } => {
                if !thread
                    .labels
                    .iter()
                    .any(|existing| existing.eq_ignore_ascii_case(&label))
                {
                    thread.labels.push(label);
                }
            }
            MacroAction::StarThread { starred, .. } => {
                thread.starred = starred;
            }
            MacroAction::ArchiveThread { .. } => {
                if thread.folder == MailFolder::Inbox {
                    thread.folder = MailFolder::Archive;
                }
            }
            MacroAction::MarkRead { read, .. } => {
                thread.unread = !read;
            }
            MacroAction::SnoozeThread { until, .. } => {
                thread.folder = MailFolder::Snoozed;
                thread.snoozed_until = Some(until);
            }
            _ => {}
        }
    }

    eval.matched_rule_names
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RuleRunSummary {
    pub threads_affected: usize,
    pub total_rule_hits: usize,
    pub matched_rule_names: Vec<String>,
}

/// Evaluate all enabled rules across all Inbox threads in the workspace.
pub fn run_rules_on_inbox(ws: &mut MailWorkspace) -> RuleRunSummary {
    let rules = ws.rules.clone();
    let mut summary = RuleRunSummary::default();
    let mut seen_names = BTreeSet::new();

    for thread in &mut ws.threads {
        if thread.folder != MailFolder::Inbox {
            continue;
        }
        let hits = apply_rules_to_thread(thread, &rules);
        if !hits.is_empty() {
            summary.threads_affected += 1;
            summary.total_rule_hits += hits.len();
            for name in hits {
                if seen_names.insert(name.clone()) {
                    summary.matched_rule_names.push(name);
                }
            }
        }
    }

    summary
}

/// Analysis of a Reply All action to power the dramatic Safeguard Modal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReplyAllAnalysis {
    pub sender_name: String,
    pub sender_email: String,
    pub reply_all_to: Vec<String>,
    pub reply_all_cc: Vec<String>,
    pub unique_recipient_count: usize,
    pub estimated_coworkers: usize,
    pub includes_execs: bool,
    pub hr_risk_percent: u8,
    pub requires_safeguard: bool,
    pub headline: String,
    pub subtext: String,
}

/// Analyze how dangerous hitting "Reply All" is on a thread.
pub fn analyze_reply_all(thread: &EmailThread, current_user_email: &str) -> ReplyAllAnalysis {
    let me = current_user_email.trim().to_ascii_lowercase();
    let last_msg = thread.messages.last();

    let (sender_name, sender_email) = match last_msg {
        Some(m) => (m.from_name.clone(), m.from_email.clone()),
        None => ("Colleague".into(), "team@boredroom.local".into()),
    };

    let mut to_set: Vec<String> = Vec::new();
    let mut cc_set: Vec<String> = Vec::new();
    let mut seen = BTreeSet::new();

    let mut push_unique = |target: &mut Vec<String>, addr: &str| {
        let clean = addr.trim();
        let low = clean.to_ascii_lowercase();
        if !clean.is_empty() && low != me && seen.insert(low) {
            target.push(clean.to_string());
        }
    };

    // Primary reply target is the last sender (unless it's us).
    push_unique(&mut to_set, &sender_email);
    for msg in &thread.messages {
        push_unique(&mut to_set, &msg.from_email);
        for addr in &msg.to {
            push_unique(&mut to_set, addr);
        }
        for addr in &msg.cc {
            push_unique(&mut cc_set, addr);
        }
    }

    let unique_recipient_count = to_set.len() + cc_set.len();

    // Detect distribution lists to calculate realistic (and comedic) blast radius.
    let mut estimated_coworkers = unique_recipient_count;
    let mut includes_execs = false;
    for addr in to_set.iter().chain(cc_set.iter()) {
        let low = addr.to_ascii_lowercase();
        if low.starts_with("everyone@") || low.starts_with("all@") || low.starts_with("company@") {
            estimated_coworkers = estimated_coworkers.max(1412);
            includes_execs = true;
        } else if low.starts_with("all-hands@") || low.starts_with("hq@") {
            estimated_coworkers = estimated_coworkers.max(340);
            includes_execs = true;
        } else if low.starts_with("leadership@")
            || low.starts_with("execs@")
            || low.starts_with("ceo@")
            || low.starts_with("board@")
        {
            estimated_coworkers = estimated_coworkers.max(42);
            includes_execs = true;
        } else if low.starts_with("finance@")
            || low.starts_with("engineering@")
            || low.starts_with("product@")
            || low.starts_with("team@")
        {
            estimated_coworkers = estimated_coworkers.max(24);
        }
    }

    let requires_safeguard = unique_recipient_count >= 3 || estimated_coworkers >= 3;
    let hr_risk_percent: u8 = if estimated_coworkers >= 500 {
        98
    } else if estimated_coworkers >= 40 {
        91
    } else if estimated_coworkers >= 10 {
        76
    } else if requires_safeguard {
        64
    } else {
        12
    };

    let headline = if estimated_coworkers >= 1000 {
        format!(
            "{} coworkers including the CEO & HR will read this. Take a deep breath.",
            format_thousands(estimated_coworkers)
        )
    } else if includes_execs || estimated_coworkers >= 10 {
        format!(
            "{estimated_coworkers} coworkers including the CEO will read this. Take a deep breath."
        )
    } else {
        format!(
            "{estimated_coworkers} people are on this thread. Are you truly sure everyone needs this?"
        )
    };

    let subtext = if estimated_coworkers >= 500 {
        "Once sent, at least 14 people will Reply All asking to be removed from the list.".into()
    } else if includes_execs {
        "There is no 'Unsend' button strong enough for an executive distribution list.".into()
    } else {
        "Replying only to the sender saves collective inbox sanity and keeps your Monday calm."
            .into()
    };

    ReplyAllAnalysis {
        sender_name,
        sender_email,
        reply_all_to: to_set,
        reply_all_cc: cc_set,
        unique_recipient_count,
        estimated_coworkers,
        includes_execs,
        hr_risk_percent,
        requires_safeguard,
        headline,
        subtext,
    }
}

fn format_thousands(n: usize) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (idx, ch) in s.chars().rev().enumerate() {
        if idx > 0 && idx % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out.chars().rev().collect()
}

/// Curated pool of hilarious office emails for "Simulate Incoming Mail".
pub fn simulate_incoming_thread(seed_index: usize) -> EmailThread {
    let now_label = chrono::Local::now().format("%I:%M %p").to_string();
    let now_label = now_label.trim_start_matches('0').to_string();

    match seed_index % 7 {
        0 => EmailThread {
            id: new_id("thr"),
            subject: "URGENT: Quick sync to align on the alignment doc".into(),
            snippet: "Hey team — can we hop on a 45-min call to read the 3-bullet doc aloud?".into(),
            folder: MailFolder::Inbox,
            labels: vec!["Definitely Could Be An Email".into()],
            unread: true,
            starred: false,
            snoozed_until: None,
            attachments: vec![EmailAttachment {
                name: "Q4 Master Plan (Final_v3_ACTUALLY_FINAL)".into(),
                size_label: "2.9 KB".into(),
                file_id: Some(SAMPLE_TYPO_FILE_ID.into()),
            }],
            updated_at: now_label.clone(),
            messages: vec![EmailMessage {
                id: new_id("msg"),
                from_name: "Chadwick Sterling (VP of Synergy)".into(),
                from_email: "boss.chad@boredroom.local".into(),
                to: vec![
                    "alex@boredroom.local".into(),
                    "priya@boredroom.local".into(),
                    "jordan@boredroom.local".into(),
                    "ceo@boredroom.local".into(),
                ],
                cc: vec!["leadership@boredroom.local".into()],
                timestamp: now_label,
                body: "Hi all,\n\nI noticed we wrote a crisp 3-bullet summary in Typo. Let's schedule a 45-minute live meeting with 12 stakeholders to read those three bullets aloud and 'socialize the takeaways.'\n\nPlease Reply All with your availability!\n\nSynergistically,\nChadwick".into(),
                is_outgoing: false,
            }],
        },
        1 => EmailThread {
            id: new_id("thr"),
            subject: "Snack Committee Alert: Emergency Pretzel & Bagels Summit".into(),
            snippet: "The warm pretzel warmer passed phase 1 review. Bagels remain under investigation.".into(),
            folder: MailFolder::Inbox,
            labels: vec!["Snack Committee".into()],
            unread: true,
            starred: false,
            snoozed_until: None,
            attachments: Vec::new(),
            updated_at: now_label.clone(),
            messages: vec![EmailMessage {
                id: new_id("msg"),
                from_name: "Snack Committee".into(),
                from_email: "snacks@boredroom.local".into(),
                to: vec![
                    "alex@boredroom.local".into(),
                    "hq@boredroom.local".into(),
                ],
                cc: vec!["facilities@boredroom.local".into()],
                timestamp: now_label,
                body: "Hello hungry colleagues,\n\nPer the Q4 Snack Audit in RedTape, Facilities has officially retired unflavored rice cakes. Fresh sourdough bagels arrive Thursday at 9:00 AM.\n\nPlease do NOT hoard the everything bagels.\n\n— Snack Committee".into(),
                is_outgoing: false,
            }],
        },
        2 => EmailThread {
            id: new_id("thr"),
            subject: "Per my last email: Q4 Espresso ROI Audit".into(),
            snippet: "Finance ran the numbers — each cappuccino yields +14.2% Rust compile enthusiasm.".into(),
            folder: MailFolder::Inbox,
            labels: vec!["Finance".into()],
            unread: true,
            starred: false,
            snoozed_until: None,
            attachments: vec![EmailAttachment {
                name: "Q4 Department Budget & Coffee KPIs".into(),
                size_label: "4.2 KB".into(),
                file_id: Some(SAMPLE_CELLMATE_FILE_ID.into()),
            }],
            updated_at: now_label.clone(),
            messages: vec![EmailMessage {
                id: new_id("msg"),
                from_name: "Morgan Chen (CFO)".into(),
                from_email: "morgan@boredroom.local".into(),
                to: vec![
                    "alex@boredroom.local".into(),
                    "samira@boredroom.local".into(),
                    "finance@boredroom.local".into(),
                ],
                cc: Vec::new(),
                timestamp: now_label,
                body: "Hi Alex,\n\nPer my last email, I checked the Cellmate model and our oat-milk-to-feature-velocity ratio is somehow the strongest KPI in the company.\n\nLet's book 20 minutes in Overbook to finalize Q1 espresso capex.\n\nBest,\nMorgan".into(),
                is_outgoing: false,
            }],
        },
        3 => EmailThread {
            id: new_id("thr"),
            subject: "Who microwaved fish in Kitchen A??".into(),
            snippet: "The entire 4th floor smells like a maritime documentary. Confess peacefully.".into(),
            folder: MailFolder::Inbox,
            labels: vec!["Urgent".into(), "Snack Committee".into()],
            unread: true,
            starred: false,
            snoozed_until: None,
            attachments: Vec::new(),
            updated_at: now_label.clone(),
            messages: vec![EmailMessage {
                id: new_id("msg"),
                from_name: "Greg from Facilities".into(),
                from_email: "greg@boredroom.local".into(),
                to: vec![
                    "everyone@boredroom.local".into(),
                    "alex@boredroom.local".into(),
                    "priya@boredroom.local".into(),
                ],
                cc: vec!["hr@boredroom.local".into()],
                timestamp: now_label,
                body: "Team,\n\nSomeone reheated salmon curry at 11:47 AM in Kitchen A. Four engineers have evacuated to the fire escape with their laptops.\n\nPlease review section 9.4 of the Employee Handbook.\n\nRegards,\nGreg".into(),
                is_outgoing: false,
            }],
        },
        4 => EmailThread {
            id: new_id("thr"),
            subject: "Friendly reminder: 14-question 'Do You Like Surveys?' survey".into(),
            snippet: "Your feedback on how much you enjoy giving feedback is deeply valued.".into(),
            folder: MailFolder::Inbox,
            labels: vec!["Definitely Could Be An Email".into()],
            unread: true,
            starred: false,
            snoozed_until: None,
            attachments: vec![EmailAttachment {
                name: "Boredroom_Employee_Handbook_Q4.pdf".into(),
                size_label: "3.8 KB".into(),
                file_id: Some(SAMPLE_PDF_FILE_ID.into()),
            }],
            updated_at: now_label.clone(),
            messages: vec![EmailMessage {
                id: new_id("msg"),
                from_name: "Samira Patel (People Ops)".into(),
                from_email: "samira@boredroom.local".into(),
                to: vec!["alex@boredroom.local".into()],
                cc: Vec::new(),
                timestamp: now_label,
                body: "Hi Alex,\n\nCould you take 2 minutes to fill out our meta-survey about our quarterly surveys? Also attached the latest Handbook PDF for Squint.\n\nWarmly,\nSamira".into(),
                is_outgoing: false,
            }],
        },
        5 => EmailThread {
            id: new_id("thr"),
            subject: "URGENT: Boss asking if we can add 'AI' to the coffee mug".into(),
            snippet: "Quick question from the board — can our ceramic mugs leverage WebAssembly?".into(),
            folder: MailFolder::Inbox,
            labels: vec!["Urgent".into()],
            unread: true,
            starred: false,
            snoozed_until: None,
            attachments: Vec::new(),
            updated_at: now_label.clone(),
            messages: vec![EmailMessage {
                id: new_id("msg"),
                from_name: "Boss (Executive Sponsor)".into(),
                from_email: "boss@boredroom.local".into(),
                to: vec![
                    "alex@boredroom.local".into(),
                    "jordan@boredroom.local".into(),
                    "priya@boredroom.local".into(),
                ],
                cc: vec!["ceo@boredroom.local".into()],
                timestamp: now_label,
                body: "Team,\n\nLove the 60 FPS Boredroom demo! Quick ask before tomorrow's pitch: can we put a tiny 'Powered by Rust' sticker on the office mugs too?\n\n— Boss".into(),
                is_outgoing: false,
            }],
        },
        _ => EmailThread {
            id: new_id("thr"),
            subject: "Calendar Tetris: Moving Thursday's sync to Tuesday at 2 PM?".into(),
            snippet: "I see you only have three meetings at Tuesday 2 PM — room for a fourth?".into(),
            folder: MailFolder::Inbox,
            labels: vec!["Definitely Could Be An Email".into()],
            unread: true,
            starred: false,
            snoozed_until: None,
            attachments: Vec::new(),
            updated_at: now_label.clone(),
            messages: vec![EmailMessage {
                id: new_id("msg"),
                from_name: "Jordan Rivera (Design)".into(),
                from_email: "jordan@boredroom.local".into(),
                to: vec![
                    "alex@boredroom.local".into(),
                    "priya@boredroom.local".into(),
                    "morgan@boredroom.local".into(),
                ],
                cc: Vec::new(),
                timestamp: now_label,
                body: "Hey Alex,\n\nSaw your Tuesday 2 PM slot in Overbook only has 3 overlapping invites — mind if we squeeze in a quick 30-min border-radius brainstorm?\n\n(Just kidding, click 'Schedule in Overbook' and pick a free slot!)\n\n— Jordan".into(),
                is_outgoing: false,
            }],
        },
    }
}

/// Generate a witty automatic reply message when the user sends an email with auto-reply enabled.
pub fn build_auto_reply(to_addrs: &[String], subject: &str, seed: usize) -> EmailMessage {
    let first_recipient = to_addrs
        .first()
        .map(String::as_str)
        .unwrap_or("colleague@boredroom.local");
    let display_name = first_recipient
        .split('@')
        .next()
        .map(|s| {
            let mut chars = s.chars();
            match chars.next() {
                Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
                None => "Colleague".to_string(),
            }
        })
        .unwrap_or_else(|| "Colleague".to_string());

    let now_label = chrono::Local::now().format("%I:%M %p").to_string();
    let now_label = now_label.trim_start_matches('0').to_string();

    let bodies = [
        format!(
            "Auto-Reply: Thanks for your email about \"{subject}\"! I am currently in a meeting about why we have so many meetings. I will circle back with radical synergy shortly."
        ),
        format!(
            "Got it! Forwarding \"{subject}\" straight to my mental backlog of things I will definitely read right after one more coffee."
        ),
        format!(
            "Appreciate the note on \"{subject}\". Quick check: could this email have been a 2-word Slack emoji? Either way, consider us aligned!"
        ),
        format!(
            "OOO Auto-Responder: Away from keyboard securing the last everything bagel in Kitchen B. For genuine emergencies regarding \"{subject}\", please schedule a 4th overlapping meeting at Tuesday 2 PM."
        ),
    ];

    EmailMessage {
        id: new_id("msg"),
        from_name: format!("{display_name} (Auto-Reply)"),
        from_email: first_recipient.to_string(),
        to: vec!["alex@boredroom.local".into()],
        cc: Vec::new(),
        timestamp: now_label,
        body: bodies[seed % bodies.len()].clone(),
        is_outgoing: false,
    }
}

/// Build an RFC 6068 percent-encoded `mailto:` URL.
pub fn build_mailto_href(to: &str, cc: &str, subject: &str, body: &str) -> String {
    let clean_to = to
        .split([',', ';'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(",");
    let mut params = Vec::new();
    let clean_cc = cc
        .split([',', ';'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(",");
    if !clean_cc.is_empty() {
        params.push(format!("cc={}", percent_encode(&clean_cc)));
    }
    if !subject.trim().is_empty() {
        params.push(format!("subject={}", percent_encode(subject.trim())));
    }
    if !body.trim().is_empty() {
        params.push(format!("body={}", percent_encode(body)));
    }
    if params.is_empty() {
        format!("mailto:{clean_to}")
    } else {
        format!("mailto:{clean_to}?{}", params.join("&"))
    }
}

fn percent_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for byte in s.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

/// Deterministic pleasant color dot per label name.
pub fn label_color(label: &str) -> &'static str {
    match label.to_ascii_lowercase().as_str() {
        "urgent" | "chaos" | "triage" => "#ef4444",
        "finance" | "q4" => "#10b981",
        "snack committee" | "snacks" => "#f59e0b",
        "definitely could be an email" | "all-hands" => "#8b5cf6",
        "hr" => "#ec4899",
        "imported" => "#06b6d4",
        _ => "#3b82f6",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rule_matching_applies_label_star_and_archive_via_macros_engine() {
        let mut ws = MailWorkspace {
            threads: vec![
                EmailThread {
                    id: "t1".into(),
                    subject: "URGENT: Q4 Boss Review".into(),
                    folder: MailFolder::Inbox,
                    unread: true,
                    starred: false,
                    messages: vec![EmailMessage {
                        id: "m1".into(),
                        from_name: "The Boss".into(),
                        from_email: "boss@boredroom.local".into(),
                        body: "Please check ASAP".into(),
                        ..Default::default()
                    }],
                    ..Default::default()
                },
                EmailThread {
                    id: "t2".into(),
                    subject: "Weekly Newsletter Digest".into(),
                    folder: MailFolder::Inbox,
                    unread: true,
                    starred: false,
                    messages: vec![EmailMessage {
                        id: "m2".into(),
                        from_name: "Digest Bot".into(),
                        from_email: "noreply@digest.local".into(),
                        body: "Click to unsubscribe".into(),
                        ..Default::default()
                    }],
                    ..Default::default()
                },
            ],
            rules: vec![
                MailRuleConfig {
                    id: "r1".into(),
                    name: "Tag Urgent".into(),
                    enabled: true,
                    match_field: "subject".into(),
                    match_contains: "urgent".into(),
                    action_kind: "label".into(),
                    action_value: "Urgent".into(),
                },
                MailRuleConfig {
                    id: "r2".into(),
                    name: "Star Boss".into(),
                    enabled: true,
                    match_field: "sender".into(),
                    match_contains: "boss".into(),
                    action_kind: "star".into(),
                    action_value: "true".into(),
                },
                MailRuleConfig {
                    id: "r3".into(),
                    name: "Archive Digest".into(),
                    enabled: true,
                    match_field: "body".into(),
                    match_contains: "unsubscribe".into(),
                    action_kind: "archive".into(),
                    action_value: "".into(),
                },
                MailRuleConfig {
                    id: "r4".into(),
                    name: "Disabled rule".into(),
                    enabled: false,
                    match_field: "subject".into(),
                    match_contains: "urgent".into(),
                    action_kind: "mark_read".into(),
                    action_value: "true".into(),
                },
            ],
        };

        let summary = run_rules_on_inbox(&mut ws);
        assert_eq!(summary.threads_affected, 2);
        assert_eq!(summary.total_rule_hits, 3);
        assert!(ws.threads[0].labels.contains(&"Urgent".to_string()));
        assert!(ws.threads[0].starred);
        assert!(ws.threads[0].unread); // disabled rule did not mark read
        assert_eq!(ws.threads[1].folder, MailFolder::Archive);
    }

    #[test]
    fn reply_all_analysis_detects_safeguard_for_three_plus_or_distribution_lists() {
        let one_on_one = EmailThread {
            id: "t_solo".into(),
            messages: vec![EmailMessage {
                from_name: "Samira".into(),
                from_email: "samira@boredroom.local".into(),
                to: vec!["alex@boredroom.local".into()],
                ..Default::default()
            }],
            ..Default::default()
        };
        let solo_res = analyze_reply_all(&one_on_one, "alex@boredroom.local");
        assert!(!solo_res.requires_safeguard);
        assert_eq!(solo_res.unique_recipient_count, 1);

        let group = EmailThread {
            id: "t_group".into(),
            messages: vec![EmailMessage {
                from_name: "Morgan".into(),
                from_email: "morgan@boredroom.local".into(),
                to: vec![
                    "alex@boredroom.local".into(),
                    "priya@boredroom.local".into(),
                    "jordan@boredroom.local".into(),
                ],
                cc: vec!["samira@boredroom.local".into()],
                ..Default::default()
            }],
            ..Default::default()
        };
        let group_res = analyze_reply_all(&group, "alex@boredroom.local");
        assert!(group_res.requires_safeguard);
        assert_eq!(group_res.unique_recipient_count, 4);

        let all_hands = EmailThread {
            id: "t_all".into(),
            messages: vec![EmailMessage {
                from_name: "Greg".into(),
                from_email: "greg@boredroom.local".into(),
                to: vec!["everyone@boredroom.local".into()],
                ..Default::default()
            }],
            ..Default::default()
        };
        let all_res = analyze_reply_all(&all_hands, "alex@boredroom.local");
        assert!(all_res.requires_safeguard);
        assert!(all_res.estimated_coworkers >= 1000);
        assert!(all_res.includes_execs);
    }

    #[test]
    fn mailto_url_encodes_properly() {
        let href = build_mailto_href(
            "morgan@boredroom.local, priya@boredroom.local",
            "finance@boredroom.local",
            "Q4 Coffee & Snacks",
            "Line 1\nLine 2",
        );
        assert!(href.starts_with("mailto:morgan@boredroom.local,priya@boredroom.local?"));
        assert!(href.contains("subject=Q4%20Coffee%20%26%20Snacks"));
        assert!(href.contains("body=Line%201%0ALine%202"));
    }
}
