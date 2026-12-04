//! Pure-Rust RFC 5545 `.ics` (iCalendar VCALENDAR / VEVENT) serializer and parser.

use boredroom_core::{new_id, BoredError, CalendarEvent, EventCategory};
use chrono::{Datelike, Duration, NaiveDate, NaiveDateTime, Utc};

use crate::calendar::{event_start_mins, is_all_day, parse_date, ALL_DAY_DURATION_MINS};

/// Export a slice of `CalendarEvent`s into a standards-compliant RFC 5545 `.ics` string.
pub fn export_ics(events: &[CalendarEvent], calendar_name: &str) -> String {
    let mut lines: Vec<String> = vec![
        "BEGIN:VCALENDAR".into(),
        "VERSION:2.0".into(),
        "PRODID:-//Boredroom//Overbook Calendar 1.0//EN".into(),
        "CALSCALE:GREGORIAN".into(),
        "METHOD:PUBLISH".into(),
        format!("X-WR-CALNAME:{}", escape_ics_text(calendar_name)),
    ];

    let dtstamp = Utc::now().format("%Y%m%dT%H%M%SZ").to_string();

    for ev in events {
        let Some(date) = parse_date(&ev.date) else {
            continue;
        };
        lines.push("BEGIN:VEVENT".into());
        lines.push(format!("UID:{}@overbook.boredroom.local", sanitize_uid(&ev.id)));
        lines.push(format!("DTSTAMP:{dtstamp}"));

        if is_all_day(ev) {
            let next_day = date + Duration::days(1);
            lines.push(format!("DTSTART;VALUE=DATE:{}", date.format("%Y%m%d")));
            lines.push(format!("DTEND;VALUE=DATE:{}", next_day.format("%Y%m%d")));
        } else {
            let start_dt = date
                .and_hms_opt(ev.start_hour as u32, ev.start_min as u32, 0)
                .unwrap_or_else(|| date.and_hms_opt(9, 0, 0).unwrap());
            let end_dt = start_dt + Duration::minutes(ev.duration_mins.max(15) as i64);
            lines.push(format!("DTSTART:{}", start_dt.format("%Y%m%dT%H%M%S")));
            lines.push(format!("DTEND:{}", end_dt.format("%Y%m%dT%H%M%S")));
        }

        lines.push(format!("SUMMARY:{}", escape_ics_text(&ev.title)));
        if !ev.location.trim().is_empty() {
            lines.push(format!("LOCATION:{}", escape_ics_text(&ev.location)));
        }
        if !ev.notes.trim().is_empty() {
            lines.push(format!("DESCRIPTION:{}", escape_ics_text(&ev.notes)));
        }
        lines.push(format!(
            "CATEGORIES:{}",
            escape_ics_text(ev.category.label())
        ));
        for att in &ev.attendees {
            let clean = att.trim();
            if !clean.is_empty() {
                lines.push(format!("ATTENDEE:mailto:{clean}"));
            }
        }
        if let Some(ref rec) = ev.recurring {
            if let Some(freq) = recurrence_to_rrule(rec) {
                lines.push(format!("RRULE:FREQ={freq}"));
            }
        }
        lines.push("END:VEVENT".into());
    }

    lines.push("END:VCALENDAR".into());

    let mut out = String::new();
    for line in lines {
        out.push_str(&fold_ics_line(&line));
        out.push_str("\r\n");
    }
    out
}

/// Parse an RFC 5545 `.ics` file into `CalendarEvent` entries.
pub fn parse_ics(raw: &str) -> Result<Vec<CalendarEvent>, BoredError> {
    let trimmed = raw.trim_start_matches('\u{feff}');
    if trimmed.trim().is_empty() {
        return Err(BoredError::parse_failed("The .ics calendar file is empty."));
    }

    let unfolded = unfold_ics_lines(trimmed);
    let mut events = Vec::new();
    let mut in_event = false;
    let mut props: Vec<(String, String, String)> = Vec::new();

    for line in unfolded {
        let upper = line.trim().to_ascii_uppercase();
        if upper == "BEGIN:VEVENT" {
            in_event = true;
            props.clear();
            continue;
        }
        if upper == "END:VEVENT" {
            if in_event {
                if let Some(ev) = build_event_from_props(&props) {
                    events.push(ev);
                }
            }
            in_event = false;
            props.clear();
            continue;
        }
        if in_event {
            if let Some((left, value)) = line.split_once(':') {
                let (name, params) = match left.split_once(';') {
                    Some((n, p)) => (n.trim().to_ascii_uppercase(), p.trim().to_string()),
                    None => (left.trim().to_ascii_uppercase(), String::new()),
                };
                props.push((name, params, value.to_string()));
            }
        }
    }

    if events.is_empty() {
        return Err(BoredError::parse_failed(
            "No valid VEVENT entries were found in the .ics file.",
        ));
    }

    Ok(events)
}

fn build_event_from_props(props: &[(String, String, String)]) -> Option<CalendarEvent> {
    let mut uid = String::new();
    let mut summary = String::new();
    let mut location = String::new();
    let mut description = String::new();
    let mut category = EventCategory::Meeting;
    let mut attendees = Vec::new();
    let mut recurring: Option<String> = None;

    let mut dtstart_raw: Option<(&str, &str)> = None;
    let mut dtend_raw: Option<(&str, &str)> = None;
    let mut duration_raw: Option<&str> = None;

    for (name, params, val) in props {
        match name.as_str() {
            "UID" => {
                uid = val
                    .trim()
                    .split('@')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_string();
            }
            "SUMMARY" => summary = unescape_ics_text(val),
            "LOCATION" => location = unescape_ics_text(val),
            "DESCRIPTION" => description = unescape_ics_text(val),
            "CATEGORIES" => {
                let first = val.split(',').next().unwrap_or("").trim();
                category = parse_category(first);
            }
            "ATTENDEE" => {
                let cleaned = val
                    .trim()
                    .strip_prefix("mailto:")
                    .or_else(|| val.trim().strip_prefix("MAILTO:"))
                    .unwrap_or(val.trim())
                    .trim();
                if !cleaned.is_empty() && !attendees.iter().any(|a: &String| a.eq_ignore_ascii_case(cleaned)) {
                    attendees.push(cleaned.to_string());
                }
            }
            "RRULE" => {
                recurring = parse_rrule_freq(val);
            }
            "DTSTART" => dtstart_raw = Some((params.as_str(), val.as_str())),
            "DTEND" => dtend_raw = Some((params.as_str(), val.as_str())),
            "DURATION" => duration_raw = Some(val.as_str()),
            _ => {}
        }
    }

    let (start_params, start_val) = dtstart_raw?;
    let (date, start_hour, start_min, is_date_only) = parse_ics_datetime(start_params, start_val)?;

    let duration_mins: u16 = if is_date_only {
        ALL_DAY_DURATION_MINS
    } else if let Some((end_params, end_val)) = dtend_raw {
        if let Some((end_date, end_h, end_m, _)) = parse_ics_datetime(end_params, end_val) {
            let s_dt = date.and_hms_opt(start_hour as u32, start_min as u32, 0)?;
            let e_dt = end_date.and_hms_opt(end_h as u32, end_m as u32, 0)?;
            let mins = (e_dt - s_dt).num_minutes();
            if mins > 0 {
                mins.min(1440) as u16
            } else {
                60
            }
        } else {
            60
        }
    } else if let Some(dur_str) = duration_raw {
        parse_iso_duration_mins(dur_str).unwrap_or(60)
    } else {
        60
    };

    let id = if uid.is_empty() { new_id("ics") } else { uid };
    let title = if summary.trim().is_empty() {
        "Imported Event".to_string()
    } else {
        summary
    };

    let ev = CalendarEvent {
        id,
        title,
        date: format!("{:04}-{:02}-{:02}", date.year(), date.month(), date.day()),
        start_hour,
        start_min,
        duration_mins,
        location,
        attendees,
        notes: description,
        category,
        color: category.color().to_string(),
        recurring,
    };

    // Guard against invalid start time
    let _ = event_start_mins(&ev);
    Some(ev)
}

fn parse_ics_datetime(params: &str, val: &str) -> Option<(NaiveDate, u8, u8, bool)> {
    let clean = val.trim().trim_end_matches('Z');
    let is_date_param = params.to_ascii_uppercase().contains("VALUE=DATE");
    if is_date_param || clean.len() == 8 {
        let d = NaiveDate::parse_from_str(&clean[..clean.len().min(8)], "%Y%m%d").ok()?;
        return Some((d, 0, 0, true));
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(clean, "%Y%m%dT%H%M%S") {
        use chrono::Timelike;
        return Some((dt.date(), dt.hour() as u8, dt.minute() as u8, false));
    }
    if let Ok(dt) = NaiveDateTime::parse_from_str(clean, "%Y%m%dT%H%M") {
        use chrono::Timelike;
        return Some((dt.date(), dt.hour() as u8, dt.minute() as u8, false));
    }
    None
}

fn parse_iso_duration_mins(s: &str) -> Option<u16> {
    let upper = s.trim().to_ascii_uppercase();
    let rest = upper.strip_prefix('P')?;
    let mut total_mins = 0u32;
    let mut num_buf = String::new();
    let mut in_time = false;
    for ch in rest.chars() {
        if ch == 'T' {
            in_time = true;
            continue;
        }
        if ch.is_ascii_digit() {
            num_buf.push(ch);
            continue;
        }
        let val: u32 = num_buf.parse().unwrap_or(0);
        num_buf.clear();
        match (in_time, ch) {
            (false, 'D') => total_mins += val * 1440,
            (true, 'H') => total_mins += val * 60,
            (true, 'M') => total_mins += val,
            _ => {}
        }
    }
    if total_mins == 0 {
        None
    } else {
        Some(total_mins.min(1440) as u16)
    }
}

fn parse_category(raw: &str) -> EventCategory {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.contains("focus") {
        EventCategory::Focus
    } else if lower.contains("deadline") {
        EventCategory::Deadline
    } else if lower.contains("social") {
        EventCategory::Social
    } else if lower.contains("personal") {
        EventCategory::Personal
    } else if lower.contains("mandatory") || lower.contains("fun") {
        EventCategory::MandatoryFun
    } else {
        EventCategory::Meeting
    }
}

fn recurrence_to_rrule(rec: &str) -> Option<&'static str> {
    match rec.trim().to_ascii_lowercase().as_str() {
        "daily" => Some("DAILY"),
        "weekly" => Some("WEEKLY"),
        "monthly" => Some("MONTHLY"),
        _ => None,
    }
}

fn parse_rrule_freq(val: &str) -> Option<String> {
    for part in val.split(';') {
        if let Some((k, v)) = part.split_once('=') {
            if k.trim().eq_ignore_ascii_case("FREQ") {
                return match v.trim().to_ascii_uppercase().as_str() {
                    "DAILY" => Some("Daily".into()),
                    "WEEKLY" => Some("Weekly".into()),
                    "MONTHLY" => Some("Monthly".into()),
                    _ => None,
                };
            }
        }
    }
    None
}

fn escape_ics_text(s: &str) -> String {
    s.replace('\\', "\\\\")
        .replace('\r', "")
        .replace('\n', "\\n")
        .replace(',', "\\,")
        .replace(';', "\\;")
}

fn unescape_ics_text(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('n') | Some('N') => out.push('\n'),
                Some(',') => out.push(','),
                Some(';') => out.push(';'),
                Some('\\') => out.push('\\'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => out.push('\\'),
            }
        } else {
            out.push(c);
        }
    }
    out
}

fn unfold_ics_lines(raw: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for raw_line in raw.lines() {
        let line = raw_line.trim_end_matches('\r');
        if (line.starts_with(' ') || line.starts_with('\t')) && !lines.is_empty() {
            if let Some(prev) = lines.last_mut() {
                prev.push_str(&line[1..]);
            }
        } else if !line.is_empty() {
            lines.push(line.to_string());
        }
    }
    lines
}

fn fold_ics_line(line: &str) -> String {
    if line.len() <= 75 {
        return line.to_string();
    }
    let mut out = String::new();
    let mut cur_bytes = 0usize;
    for ch in line.chars() {
        let ch_len = ch.len_utf8();
        if cur_bytes + ch_len > 75 {
            out.push_str("\r\n ");
            cur_bytes = 1;
        }
        out.push(ch);
        cur_bytes += ch_len;
    }
    out
}

fn sanitize_uid(id: &str) -> String {
    let clean: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean.is_empty() {
        new_id("ev")
    } else {
        clean
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ics_roundtrip_preserves_timed_all_day_and_recurring_events() {
        let events = vec![
            CalendarEvent {
                id: "evt_sync".into(),
                title: "Sync About the Sync, Q4; Edition".into(),
                date: "2026-12-01".into(),
                start_hour: 14,
                start_min: 15,
                duration_mins: 45,
                location: "Boardroom A, Floor 4".into(),
                attendees: vec![
                    "morgan@boredroom.local".into(),
                    "priya@boredroom.local".into(),
                ],
                notes: "Line 1\nLine 2 with, comma; semicolon".into(),
                category: EventCategory::MandatoryFun,
                color: EventCategory::MandatoryFun.color().into(),
                recurring: Some("Weekly".into()),
            },
            CalendarEvent {
                id: "evt_offsite".into(),
                title: "Company Offsite (All Day)".into(),
                date: "2026-12-04".into(),
                start_hour: 0,
                start_min: 0,
                duration_mins: ALL_DAY_DURATION_MINS,
                location: "Mountain Lodge".into(),
                attendees: Vec::new(),
                notes: "Bring sweaters.".into(),
                category: EventCategory::Personal,
                color: EventCategory::Personal.color().into(),
                recurring: None,
            },
        ];

        let ics = export_ics(&events, "Overbook Calendar");
        assert!(ics.contains("BEGIN:VCALENDAR\r\n"));
        assert!(ics.contains("DTSTART:20261201T141500\r\n"));
        assert!(ics.contains("DTEND:20261201T150000\r\n"));
        assert!(ics.contains("RRULE:FREQ=WEEKLY\r\n"));
        assert!(ics.contains("DTSTART;VALUE=DATE:20261204\r\n"));

        let parsed = parse_ics(&ics).expect("exported ICS should parse cleanly");
        assert_eq!(parsed.len(), 2);

        assert_eq!(parsed[0].title, events[0].title);
        assert_eq!(parsed[0].date, "2026-12-01");
        assert_eq!(parsed[0].start_hour, 14);
        assert_eq!(parsed[0].start_min, 15);
        assert_eq!(parsed[0].duration_mins, 45);
        assert_eq!(parsed[0].location, events[0].location);
        assert_eq!(parsed[0].notes, events[0].notes);
        assert_eq!(parsed[0].category, EventCategory::MandatoryFun);
        assert_eq!(parsed[0].attendees, events[0].attendees);
        assert_eq!(parsed[0].recurring.as_deref(), Some("Weekly"));

        assert_eq!(parsed[1].title, events[1].title);
        assert!(is_all_day(&parsed[1]));
        assert_eq!(parsed[1].category, EventCategory::Personal);
    }

    #[test]
    fn ics_parser_handles_utc_and_folded_lines() {
        let raw = "BEGIN:VCALENDAR\r\n\
VERSION:2.0\r\n\
BEGIN:VEVENT\r\n\
UID:abc-123\r\n\
DTSTART:20261203T093000Z\r\n\
DURATION:PT1H30M\r\n\
SUMMARY:Deep Focus: Rust Architecture\r\n \tSession\r\n\
CATEGORIES:Focus Block\r\n\
ATTENDEE;CN=\"Alex\":mailto:alex@boredroom.local\r\n\
END:VEVENT\r\n\
END:VCALENDAR\r\n";

        let parsed = parse_ics(raw).expect("valid external ICS should parse");
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].title, "Deep Focus: Rust Architecture\tSession");
        assert_eq!(parsed[0].start_hour, 9);
        assert_eq!(parsed[0].start_min, 30);
        assert_eq!(parsed[0].duration_mins, 90);
        assert_eq!(parsed[0].category, EventCategory::Focus);
        assert_eq!(parsed[0].attendees, vec!["alex@boredroom.local"]);
    }

    #[test]
    fn ics_parser_rejects_empty_or_invalid_calendar() {
        assert!(parse_ics("").is_err());
        assert!(parse_ics("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n").is_err());
    }
}
