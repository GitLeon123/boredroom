use crate::actions::MacroAction;
use serde::{Deserialize, Serialize};

/// Lightweight email thread projection evaluated by ReplyAll's `InboxRuleEngine`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EmailContext {
    pub thread_id: String,
    pub sender: String,
    pub subject: String,
    pub body: String,
    pub has_attachment: bool,
    pub labels: Vec<String>,
    pub is_read: bool,
    pub is_starred: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RuleField {
    Sender,
    Subject,
    Body,
    AnyText,
    HasAttachment,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum RuleOperator {
    Contains,
    NotContains,
    Equals,
    StartsWith,
    EndsWith,
    IsTrue,
    IsFalse,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuleCondition {
    pub field: RuleField,
    pub operator: RuleOperator,
    pub value: String,
    pub case_sensitive: bool,
}

impl RuleCondition {
    pub fn contains(field: RuleField, value: impl Into<String>) -> Self {
        Self {
            field,
            operator: RuleOperator::Contains,
            value: value.into(),
            case_sensitive: false,
        }
    }

    pub fn has_attachment(expected: bool) -> Self {
        Self {
            field: RuleField::HasAttachment,
            operator: if expected {
                RuleOperator::IsTrue
            } else {
                RuleOperator::IsFalse
            },
            value: String::new(),
            case_sensitive: false,
        }
    }

    pub fn matches(&self, email: &EmailContext) -> bool {
        if self.field == RuleField::HasAttachment {
            return match self.operator {
                RuleOperator::IsTrue => email.has_attachment,
                RuleOperator::IsFalse => !email.has_attachment,
                RuleOperator::Equals => {
                    let expected = self.value.trim().eq_ignore_ascii_case("true");
                    email.has_attachment == expected
                }
                _ => false,
            };
        }

        let haystack_owned;
        let haystack: &str = match self.field {
            RuleField::Sender => &email.sender,
            RuleField::Subject => &email.subject,
            RuleField::Body => &email.body,
            RuleField::AnyText => {
                haystack_owned = format!("{} {} {}", email.sender, email.subject, email.body);
                &haystack_owned
            }
            RuleField::HasAttachment => unreachable!(),
        };

        let (h, v) = if self.case_sensitive {
            (haystack.to_string(), self.value.clone())
        } else {
            (haystack.to_lowercase(), self.value.to_lowercase())
        };

        match self.operator {
            RuleOperator::Contains => h.contains(&v),
            RuleOperator::NotContains => !h.contains(&v),
            RuleOperator::Equals => h.trim() == v.trim(),
            RuleOperator::StartsWith => h.starts_with(&v),
            RuleOperator::EndsWith => h.ends_with(&v),
            RuleOperator::IsTrue => !h.trim().is_empty(),
            RuleOperator::IsFalse => h.trim().is_empty(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub enum RuleMatchMode {
    #[default]
    All,
    Any,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum RuleAction {
    AddLabel(String),
    Star(bool),
    Archive,
    MarkRead(bool),
    Snooze(String),
}

impl RuleAction {
    pub fn to_macro_action(&self, thread_id: &str) -> MacroAction {
        let tid = thread_id.to_string();
        match self {
            Self::AddLabel(label) => MacroAction::AddLabel {
                thread_id: tid,
                label: label.clone(),
            },
            Self::Star(starred) => MacroAction::StarThread {
                thread_id: tid,
                starred: *starred,
            },
            Self::Archive => MacroAction::ArchiveThread { thread_id: tid },
            Self::MarkRead(read) => MacroAction::MarkRead {
                thread_id: tid,
                read: *read,
            },
            Self::Snooze(until) => MacroAction::SnoozeThread {
                thread_id: tid,
                until: until.clone(),
            },
        }
    }
}

/// An inbox automation rule evaluated against incoming or existing ReplyAll threads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InboxRule {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub match_mode: RuleMatchMode,
    pub conditions: Vec<RuleCondition>,
    pub actions: Vec<RuleAction>,
    pub stop_processing: bool,
}

impl InboxRule {
    pub fn matches(&self, email: &EmailContext) -> bool {
        if !self.enabled || self.conditions.is_empty() {
            return false;
        }
        match self.match_mode {
            RuleMatchMode::All => self.conditions.iter().all(|c| c.matches(email)),
            RuleMatchMode::Any => self.conditions.iter().any(|c| c.matches(email)),
        }
    }
}

/// Result of running `InboxRuleEngine` against a single email thread.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
pub struct RuleEvaluationResult {
    pub thread_id: String,
    pub matched_rule_ids: Vec<String>,
    pub matched_rule_names: Vec<String>,
    pub actions: Vec<MacroAction>,
}

/// Pure-Rust inbox automation rules engine for ReplyAll.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct InboxRuleEngine {
    rules: Vec<InboxRule>,
}

impl InboxRuleEngine {
    pub fn new() -> Self {
        Self { rules: Vec::new() }
    }

    /// Pre-populated with helpful (and mildly dry) ReplyAll starter rules.
    pub fn with_default_rules() -> Self {
        Self {
            rules: vec![
                InboxRule {
                    id: "rule-urgent-vip".to_string(),
                    name: "Star & Tag Urgent Emails".to_string(),
                    enabled: true,
                    match_mode: RuleMatchMode::Any,
                    conditions: vec![
                        RuleCondition::contains(RuleField::Subject, "urgent"),
                        RuleCondition::contains(RuleField::Subject, "asap"),
                    ],
                    actions: vec![
                        RuleAction::AddLabel("Urgent".to_string()),
                        RuleAction::Star(true),
                    ],
                    stop_processing: false,
                },
                InboxRule {
                    id: "rule-passive-aggressive".to_string(),
                    name: "Flag 'Per My Last Email'".to_string(),
                    enabled: true,
                    match_mode: RuleMatchMode::All,
                    conditions: vec![RuleCondition::contains(
                        RuleField::Body,
                        "per my last email",
                    )],
                    actions: vec![
                        RuleAction::AddLabel("Spicy".to_string()),
                        RuleAction::Star(true),
                    ],
                    stop_processing: false,
                },
                InboxRule {
                    id: "rule-attachments-finance".to_string(),
                    name: "Tag Finance Attachments".to_string(),
                    enabled: true,
                    match_mode: RuleMatchMode::All,
                    conditions: vec![
                        RuleCondition::contains(RuleField::Sender, "finance"),
                        RuleCondition::has_attachment(true),
                    ],
                    actions: vec![RuleAction::AddLabel("Finance".to_string())],
                    stop_processing: false,
                },
                InboxRule {
                    id: "rule-newsletter-archive".to_string(),
                    name: "Auto-Archive Newsletters".to_string(),
                    enabled: true,
                    match_mode: RuleMatchMode::Any,
                    conditions: vec![
                        RuleCondition::contains(RuleField::Sender, "noreply@"),
                        RuleCondition::contains(RuleField::Body, "unsubscribe"),
                    ],
                    actions: vec![
                        RuleAction::AddLabel("Newsletter".to_string()),
                        RuleAction::MarkRead(true),
                        RuleAction::Archive,
                    ],
                    stop_processing: true,
                },
            ],
        }
    }

    pub fn rules(&self) -> &[InboxRule] {
        &self.rules
    }

    pub fn add_rule(&mut self, rule: InboxRule) {
        self.rules.push(rule);
    }

    pub fn remove_rule(&mut self, rule_id: &str) -> bool {
        let before = self.rules.len();
        self.rules.retain(|r| r.id != rule_id);
        self.rules.len() < before
    }

    pub fn set_enabled(&mut self, rule_id: &str, enabled: bool) -> bool {
        if let Some(rule) = self.rules.iter_mut().find(|r| r.id == rule_id) {
            rule.enabled = enabled;
            true
        } else {
            false
        }
    }

    /// Evaluate all enabled rules against one email and return the concrete `MacroAction`s to apply.
    pub fn evaluate_email(&self, email: &EmailContext) -> RuleEvaluationResult {
        let mut res = RuleEvaluationResult {
            thread_id: email.thread_id.clone(),
            ..Default::default()
        };

        for rule in &self.rules {
            if rule.matches(email) {
                res.matched_rule_ids.push(rule.id.clone());
                res.matched_rule_names.push(rule.name.clone());
                for action in &rule.actions {
                    res.actions.push(action.to_macro_action(&email.thread_id));
                }
                if rule.stop_processing {
                    break;
                }
            }
        }

        res
    }

    /// Evaluate all enabled rules across a batch of emails, returning results for emails that matched at least one rule.
    pub fn evaluate_batch(&self, emails: &[EmailContext]) -> Vec<RuleEvaluationResult> {
        emails
            .iter()
            .map(|email| self.evaluate_email(email))
            .filter(|res| !res.matched_rule_ids.is_empty())
            .collect()
    }
}
