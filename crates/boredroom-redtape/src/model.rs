use base64::Engine;
use boredroom_core::{new_id, now_iso, BoredError, FormSubmission, QuestionKind};
use flate2::read::DeflateDecoder;
use flate2::write::DeflateEncoder;
use flate2::Compression;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::{Read, Write};

/// Extended RedTape question types (100% JSON-compatible with `boredroom_core::FormWorkspace`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FieldType {
    ShortText,
    LongText,
    SingleChoice,
    MultiChoice,
    Dropdown,
    Rating,
    Date,
    Email,
    YesNo,
}

impl FieldType {
    pub const ALL: [FieldType; 9] = [
        FieldType::ShortText,
        FieldType::LongText,
        FieldType::SingleChoice,
        FieldType::MultiChoice,
        FieldType::Dropdown,
        FieldType::Rating,
        FieldType::Date,
        FieldType::Email,
        FieldType::YesNo,
    ];

    pub fn code(self) -> &'static str {
        match self {
            FieldType::ShortText => "short_text",
            FieldType::LongText => "long_text",
            FieldType::SingleChoice => "single_choice",
            FieldType::MultiChoice => "multi_choice",
            FieldType::Dropdown => "dropdown",
            FieldType::Rating => "rating",
            FieldType::Date => "date",
            FieldType::Email => "email",
            FieldType::YesNo => "yes_no",
        }
    }

    pub fn from_code(code: &str) -> Self {
        match code {
            "long_text" => FieldType::LongText,
            "single_choice" => FieldType::SingleChoice,
            "multi_choice" => FieldType::MultiChoice,
            "dropdown" => FieldType::Dropdown,
            "rating" => FieldType::Rating,
            "date" => FieldType::Date,
            "email" => FieldType::Email,
            "yes_no" => FieldType::YesNo,
            _ => FieldType::ShortText,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            FieldType::ShortText => "Short Text",
            FieldType::LongText => "Long Text",
            FieldType::SingleChoice => "Multiple Choice",
            FieldType::MultiChoice => "Checkboxes",
            FieldType::Dropdown => "Dropdown",
            FieldType::Rating => "Rating (1–5 Stars)",
            FieldType::Date => "Date",
            FieldType::Email => "Email",
            FieldType::YesNo => "Yes / No",
        }
    }

    pub fn has_options(self) -> bool {
        matches!(
            self,
            FieldType::SingleChoice | FieldType::MultiChoice | FieldType::Dropdown
        )
    }

    pub fn is_chartable(self) -> bool {
        matches!(
            self,
            FieldType::SingleChoice
                | FieldType::MultiChoice
                | FieldType::Dropdown
                | FieldType::Rating
                | FieldType::YesNo
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct VisibilityCondition {
    pub source_question_id: String,
    pub equals_value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct StudioQuestion {
    pub id: String,
    pub prompt: String,
    pub kind: QuestionKind,
    /// Optional extended kind ("dropdown", "date", "email") preserving core `QuestionKind` compatibility.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extended_kind: Option<String>,
    pub required: bool,
    pub options: Vec<String>,
    pub helper_text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub condition: Option<VisibilityCondition>,
}

impl StudioQuestion {
    pub fn field_type(&self) -> FieldType {
        if let Some(ext) = &self.extended_kind {
            match ext.as_str() {
                "dropdown" => return FieldType::Dropdown,
                "date" => return FieldType::Date,
                "email" => return FieldType::Email,
                _ => {}
            }
        }
        match self.kind {
            QuestionKind::ShortText => FieldType::ShortText,
            QuestionKind::LongText => FieldType::LongText,
            QuestionKind::SingleChoice => FieldType::SingleChoice,
            QuestionKind::MultiChoice => FieldType::MultiChoice,
            QuestionKind::Rating => FieldType::Rating,
            QuestionKind::YesNo => FieldType::YesNo,
        }
    }

    pub fn set_field_type(&mut self, ft: FieldType) {
        match ft {
            FieldType::ShortText => {
                self.kind = QuestionKind::ShortText;
                self.extended_kind = None;
            }
            FieldType::LongText => {
                self.kind = QuestionKind::LongText;
                self.extended_kind = None;
            }
            FieldType::SingleChoice => {
                self.kind = QuestionKind::SingleChoice;
                self.extended_kind = None;
                if self.options.is_empty() {
                    self.options = vec!["Option A".into(), "Option B".into()];
                }
            }
            FieldType::MultiChoice => {
                self.kind = QuestionKind::MultiChoice;
                self.extended_kind = None;
                if self.options.is_empty() {
                    self.options = vec!["Choice 1".into(), "Choice 2".into()];
                }
            }
            FieldType::Dropdown => {
                self.kind = QuestionKind::SingleChoice;
                self.extended_kind = Some("dropdown".into());
                if self.options.is_empty() {
                    self.options = vec!["Engineering".into(), "Design".into(), "Product".into()];
                }
            }
            FieldType::Rating => {
                self.kind = QuestionKind::Rating;
                self.extended_kind = None;
                self.options = vec!["1".into(), "2".into(), "3".into(), "4".into(), "5".into()];
            }
            FieldType::Date => {
                self.kind = QuestionKind::ShortText;
                self.extended_kind = Some("date".into());
            }
            FieldType::Email => {
                self.kind = QuestionKind::ShortText;
                self.extended_kind = Some("email".into());
            }
            FieldType::YesNo => {
                self.kind = QuestionKind::YesNo;
                self.extended_kind = None;
                self.options = vec!["Yes".into(), "No".into()];
            }
        }
    }

    pub fn new_question(ft: FieldType) -> Self {
        let mut q = Self {
            id: new_id("q"),
            prompt: String::new(),
            required: false,
            helper_text: String::new(),
            ..Default::default()
        };
        q.set_field_type(ft);
        q
    }

    pub fn new_blank_short_text() -> Self {
        Self {
            id: new_id("q"),
            prompt: String::new(),
            kind: QuestionKind::ShortText,
            extended_kind: None,
            required: false,
            options: Vec::new(),
            helper_text: String::new(),
            condition: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct StudioForm {
    pub id: String,
    pub title: String,
    pub description: String,
    pub accent_color: String,
    pub published: bool,
    pub questions: Vec<StudioQuestion>,
    pub submissions: Vec<FormSubmission>,
    pub updated_at: String,
}

impl StudioForm {
    /// Clean, 100% blank form with a single empty Short Text question ready to edit immediately.
    pub fn new_blank() -> Self {
        Self {
            id: new_id("form"),
            title: "Untitled form".into(),
            description: String::new(),
            accent_color: "#0071E3".into(),
            published: false,
            questions: vec![StudioQuestion::new_blank_short_text()],
            submissions: Vec::new(),
            updated_at: now_iso(),
        }
    }

    /// Example form with conditional visibility (used for tests).
    #[cfg(test)]
    pub fn sample_with_logic() -> Self {
        let mut q1 = StudioQuestion::new_question(FieldType::SingleChoice);
        q1.prompt = "How satisfied are you with the current workflow?".into();
        q1.required = true;
        q1.options = vec![
            "Very satisfied".into(),
            "Neutral".into(),
            "Needs improvement".into(),
        ];

        let mut q2 = StudioQuestion::new_question(FieldType::ShortText);
        q2.prompt = "What should we improve first?".into();
        q2.helper_text = "Shown only when you select 'Needs improvement' above.".into();
        q2.condition = Some(VisibilityCondition {
            source_question_id: q1.id.clone(),
            equals_value: "Needs improvement".into(),
        });

        Self {
            id: new_id("form"),
            title: "Team Feedback Survey".into(),
            description: "Quick pulse check to help improve tools and workflows.".into(),
            accent_color: "#0071E3".into(),
            published: true,
            questions: vec![q1, q2],
            submissions: Vec::new(),
            updated_at: now_iso(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct StudioWorkspace {
    pub forms: Vec<StudioForm>,
}

/// Evaluate whether a question should be shown given the current draft answers.
pub fn is_question_visible(
    q: &StudioQuestion,
    answers: &BTreeMap<String, Vec<String>>,
) -> bool {
    let Some(cond) = &q.condition else {
        return true;
    };
    if cond.source_question_id.trim().is_empty() || cond.equals_value.trim().is_empty() {
        return true;
    }
    let expected = cond.equals_value.trim().to_ascii_lowercase();
    answers
        .get(&cond.source_question_id)
        .is_some_and(|vals| vals.iter().any(|v| v.trim().to_ascii_lowercase() == expected))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FieldValidationError {
    pub clear: String,
    pub quip: String,
}

pub fn is_valid_email(value: &str) -> bool {
    let s = value.trim();
    if s.is_empty() || s.contains(char::is_whitespace) {
        return false;
    }
    let Some((local, domain)) = s.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !domain.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !domain.contains('@')
}

pub fn is_valid_iso_date(value: &str) -> bool {
    let s = value.trim();
    let parts: Vec<&str> = s.split('-').collect();
    if parts.len() != 3 {
        return false;
    }
    let Ok(y) = parts[0].parse::<u32>() else { return false };
    let Ok(m) = parts[1].parse::<u32>() else { return false };
    let Ok(d) = parts[2].parse::<u32>() else { return false };
    (1900..=2150).contains(&y) && (1..=12).contains(&m) && (1..=31).contains(&d)
}

/// Validate all currently visible questions on a form, returning clear-first, funny-second errors.
pub fn validate_submission(
    form: &StudioForm,
    answers: &BTreeMap<String, Vec<String>>,
) -> BTreeMap<String, FieldValidationError> {
    let mut errors = BTreeMap::new();
    for q in &form.questions {
        if !is_question_visible(q, answers) {
            continue;
        }
        let vals = answers.get(&q.id).cloned().unwrap_or_default();
        let non_empty: Vec<&str> = vals
            .iter()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .collect();

        if q.required && non_empty.is_empty() {
            errors.insert(
                q.id.clone(),
                FieldValidationError {
                    clear: "This field is required.".into(),
                    quip: "Compliance says leaving it blank is an audit finding.".into(),
                },
            );
            continue;
        }

        if let Some(&first) = non_empty.first() {
            match q.field_type() {
                FieldType::Email if !is_valid_email(first) => {
                    errors.insert(
                        q.id.clone(),
                        FieldValidationError {
                            clear: "Please enter a valid email address (e.g. alex@boredroom.local).".into(),
                            quip: "We tried delivering a carrier pigeon to that address and HR intervened.".into(),
                        },
                    );
                }
                FieldType::Date if !is_valid_iso_date(first) => {
                    errors.insert(
                        q.id.clone(),
                        FieldValidationError {
                            clear: "Please choose a valid date (YYYY-MM-DD).".into(),
                            quip: "Even Overbook cannot schedule meetings on February 32nd.".into(),
                        },
                    );
                }
                _ => {}
            }
        }
    }
    errors
}

/// Encode a form definition (without heavy submission bloat) into a compact `#redtape=...` URL hash.
pub fn encode_shareable_hash(form: &StudioForm) -> Result<String, BoredError> {
    let mut share_copy = form.clone();
    share_copy.submissions.clear();
    let json = serde_json::to_vec(&share_copy)
        .map_err(|e| BoredError::parse_failed(format!("Form encode error: {e}")))?;

    let mut enc = DeflateEncoder::new(Vec::new(), Compression::best());
    enc.write_all(&json)
        .map_err(|e| BoredError::storage_failed(format!("Deflate error: {e}")))?;
    let compressed = enc
        .finish()
        .map_err(|e| BoredError::storage_failed(format!("Deflate finish error: {e}")))?;

    let b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(compressed);
    Ok(format!("#redtape={b64}"))
}

/// Decode a `#redtape=<payload>` hash (or full URL containing `#redtape=`) back into a `StudioForm`.
pub fn decode_shareable_hash(hash_or_url: &str) -> Result<StudioForm, BoredError> {
    let idx = hash_or_url
        .find("#redtape=")
        .ok_or_else(|| BoredError::invalid_input("Link does not contain a '#redtape=' payload."))?;
    let payload = hash_or_url[idx + "#redtape=".len()..]
        .split('&')
        .next()
        .unwrap_or("")
        .trim();

    let compressed = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload)
        .map_err(|e| BoredError::import_failed(format!("Invalid share link encoding: {e}")))?;

    let mut dec = DeflateDecoder::new(&compressed[..]);
    let mut json = Vec::new();
    dec.read_to_end(&mut json)
        .map_err(|e| BoredError::import_failed(format!("Could not decompress share link: {e}")))?;

    let mut form: StudioForm = serde_json::from_slice(&json)
        .map_err(|e| BoredError::import_failed(format!("Malformed shared form JSON: {e}")))?;
    if form.id.is_empty() {
        form.id = new_id("shared");
    }
    Ok(form)
}

/// Export all submissions of a form as clean RFC-4180 CSV (also used for "Analyze in Cellmate").
pub fn form_submissions_to_csv(form: &StudioForm) -> String {
    let mut lines = Vec::new();
    let mut header = vec!["Respondent".to_string(), "Submitted At".to_string()];
    for q in &form.questions {
        header.push(q.prompt.clone());
    }
    lines.push(join_csv_cells(&header));

    for sub in &form.submissions {
        let mut row = vec![sub.respondent.clone(), sub.submitted_at.clone()];
        for q in &form.questions {
            let joined = sub
                .answers
                .get(&q.id)
                .map(|v| v.join("; "))
                .unwrap_or_default();
            row.push(joined);
        }
        lines.push(join_csv_cells(&row));
    }
    lines.join("\n")
}

fn join_csv_cells(cells: &[String]) -> String {
    cells
        .iter()
        .map(|cell| {
            if cell.contains(',') || cell.contains('"') || cell.contains('\n') {
                format!("\"{}\"", cell.replace('"', "\"\""))
            } else {
                cell.clone()
            }
        })
        .collect::<Vec<_>>()
        .join(",")
}

/// Generate `count` realistic, funny office crowd submissions for instant analytics exploration.
pub fn simulate_crowd_responses(form: &StudioForm, count: usize) -> Vec<FormSubmission> {
    const PERSONAS: &[(&str, &str)] = &[
        ("Elena Rostova", "elena@boredroom.local"),
        ("Marcus Vance", "marcus@boredroom.local"),
        ("Devon Brooks", "devon@boredroom.local"),
        ("Hana Takahashi", "hana@boredroom.local"),
        ("Liam O'Connor", "liam@boredroom.local"),
        ("Nadia Benali", "nadia@boredroom.local"),
        ("Toby Flenderson-ish", "toby@boredroom.local"),
        ("Sora Kim", "sora@boredroom.local"),
        ("Clara Lindqvist", "clara@boredroom.local"),
        ("Omar Farooq", "omar@boredroom.local"),
    ];
    const SHORT_QUIPS: &[&str] = &[
        "Oat milk cold brew on tap, please.",
        "Dark chocolate sea-salt pretzels.",
        "Literally anything except unflavored rice cakes.",
        "Warm croissants on Tuesdays to soften the 2 PM triple-booking.",
        "Pistachios (pre-shelled for quarterly velocity).",
        "Mango chili slices and sparkling yuzu.",
        "Fresh sourdough toast bar.",
        "Matcha almonds for peak synergy.",
        "Emergency gummy bears near the CI dashboard.",
        "Good espresso beans — consider it cloud infrastructure.",
    ];
    const LONG_QUIPS: &[&str] = &[
        "Decide whether we ship on Friday or push to Monday before inviting 11 observers.",
        "Approve the Q1 WASM memory budget and retire the weekly status deck.",
        "Align on one single naming convention that bans '_FINAL_v3'.",
        "Confirm who actually owns the office espresso tamper.",
    ];

    let base_idx = form.submissions.len();
    let mut out = Vec::with_capacity(count);
    let ts = now_iso();

    for i in 0..count {
        let seed = base_idx + i * 7 + 3;
        let (name, email) = PERSONAS[(base_idx + i) % PERSONAS.len()];
        let mut answers: BTreeMap<String, Vec<String>> = BTreeMap::new();

        for (q_idx, q) in form.questions.iter().enumerate() {
            if !is_question_visible(q, &answers) {
                continue;
            }
            let h = seed + q_idx * 13;
            let vals = match q.field_type() {
                FieldType::SingleChoice | FieldType::Dropdown => {
                    if q.options.is_empty() {
                        vec!["Option A".into()]
                    } else {
                        // Slightly realistic weighted pick toward first options
                        let pick = if h % 5 == 0 {
                            0
                        } else {
                            h % q.options.len()
                        };
                        vec![q.options[pick].clone()]
                    }
                }
                FieldType::MultiChoice => {
                    if q.options.is_empty() {
                        vec![]
                    } else {
                        let first = q.options[h % q.options.len()].clone();
                        let second = q.options[(h + 1) % q.options.len()].clone();
                        if first == second {
                            vec![first]
                        } else {
                            vec![first, second]
                        }
                    }
                }
                FieldType::Rating => {
                    // Skew slightly positive (3..=5 mostly, occasional 2)
                    let score = match h % 6 {
                        0 => 2,
                        1 => 3,
                        2 | 3 => 4,
                        _ => 5,
                    };
                    vec![score.to_string()]
                }
                FieldType::YesNo => {
                    let ans = if h % 4 == 0 { "No" } else { "Yes" };
                    vec![ans.into()]
                }
                FieldType::Email => vec![email.into()],
                FieldType::Date => vec![format!("2026-12-{:02}", 10 + (h % 18))],
                FieldType::ShortText => vec![SHORT_QUIPS[h % SHORT_QUIPS.len()].into()],
                FieldType::LongText => vec![LONG_QUIPS[h % LONG_QUIPS.len()].into()],
            };
            answers.insert(q.id.clone(), vals);
        }

        out.push(FormSubmission {
            id: new_id("sub"),
            submitted_at: ts.clone(),
            respondent: name.into(),
            answers,
        });
    }
    out
}

#[derive(Debug, Clone, PartialEq)]
pub struct OptionBar {
    pub label: String,
    pub count: usize,
    pub percent: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct QuestionStats {
    pub total_answers: usize,
    pub bars: Vec<OptionBar>,
    pub average_rating: Option<f64>,
    pub text_samples: Vec<String>,
}

pub fn compute_question_stats(q: &StudioQuestion, submissions: &[FormSubmission]) -> QuestionStats {
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for opt in &q.options {
        counts.insert(opt.clone(), 0);
    }
    if q.field_type() == FieldType::YesNo {
        counts.entry("Yes".into()).or_insert(0);
        counts.entry("No".into()).or_insert(0);
    }
    if q.field_type() == FieldType::Rating {
        for n in 1..=5 {
            counts.entry(n.to_string()).or_insert(0);
        }
    }

    let mut total_answers = 0usize;
    let mut rating_sum = 0.0f64;
    let mut rating_count = 0usize;
    let mut text_samples = Vec::new();

    for sub in submissions {
        if let Some(vals) = sub.answers.get(&q.id) {
            let valid: Vec<&String> = vals.iter().filter(|v| !v.trim().is_empty()).collect();
            if valid.is_empty() {
                continue;
            }
            total_answers += 1;
            for v in valid {
                if q.field_type().is_chartable() {
                    *counts.entry(v.clone()).or_insert(0) += 1;
                    if q.field_type() == FieldType::Rating {
                        if let Ok(num) = v.parse::<f64>() {
                            rating_sum += num;
                            rating_count += 1;
                        }
                    }
                } else if text_samples.len() < 12 {
                    text_samples.push(v.clone());
                }
            }
        }
    }

    let denom = total_answers.max(1) as f64;
    let bars = if q.field_type().is_chartable() {
        let mut order: Vec<String> = if q.field_type() == FieldType::Rating {
            vec!["5".into(), "4".into(), "3".into(), "2".into(), "1".into()]
        } else if !q.options.is_empty() {
            q.options.clone()
        } else {
            counts.keys().cloned().collect()
        };
        for k in counts.keys() {
            if !order.contains(k) {
                order.push(k.clone());
            }
        }
        order
            .into_iter()
            .map(|label| {
                let c = *counts.get(&label).unwrap_or(&0);
                OptionBar {
                    label,
                    count: c,
                    percent: (c as f64 / denom) * 100.0,
                }
            })
            .collect()
    } else {
        Vec::new()
    };

    let average_rating = if rating_count > 0 {
        Some(rating_sum / rating_count as f64)
    } else {
        None
    };

    QuestionStats {
        total_answers,
        bars,
        average_rating,
        text_samples,
    }
}
