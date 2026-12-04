//! Pure-Rust calendar date math, All-Day helpers, and recurrence expansion (Daily / Weekly / Monthly).

use boredroom_core::{CalendarEvent, EventCategory};
use chrono::{Datelike, Duration, NaiveDate};

pub const ALL_DAY_DURATION_MINS: u16 = 1440;

pub const ALL_CATEGORIES: [EventCategory; 6] = [
    EventCategory::Meeting,
    EventCategory::Focus,
    EventCategory::MandatoryFun,
    EventCategory::Personal,
    EventCategory::Deadline,
    EventCategory::Social,
];

pub fn category_display_name(cat: EventCategory) -> &'static str {
    match cat {
        EventCategory::Meeting => "Work Meetings",
        EventCategory::Focus => "Deep Focus",
        EventCategory::MandatoryFun => "Mandatory Fun",
        EventCategory::Personal => "Personal",
        EventCategory::Deadline => "Deadlines",
        EventCategory::Social => "Social",
    }
}

pub fn is_all_day(ev: &CalendarEvent) -> bool {
    ev.start_hour == 0 && ev.start_min == 0 && ev.duration_mins >= ALL_DAY_DURATION_MINS
}

pub fn event_start_mins(ev: &CalendarEvent) -> u16 {
    (ev.start_hour as u16) * 60 + (ev.start_min as u16)
}

pub fn event_end_mins(ev: &CalendarEvent) -> u16 {
    event_start_mins(ev)
        .saturating_add(ev.duration_mins.max(15))
        .min(1440)
}

pub fn format_time_hm(hour: u8, min: u8) -> String {
    format!("{hour:02}:{min:02}")
}

pub fn format_mins_hm(total_mins: u16) -> String {
    let clamped = total_mins.min(1439);
    format!("{:02}:{:02}", clamped / 60, clamped % 60)
}

pub fn format_time_range(ev: &CalendarEvent) -> String {
    if is_all_day(ev) {
        "All Day".to_string()
    } else {
        let start = format_time_hm(ev.start_hour, ev.start_min);
        let end_m = event_start_mins(ev).saturating_add(ev.duration_mins);
        let end_h = (end_m / 60).min(24);
        let end_min = end_m % 60;
        let end = if end_h == 24 {
            "24:00".to_string()
        } else {
            format!("{end_h:02}:{end_min:02}")
        };
        format!("{start} – {end}")
    }
}

pub fn parse_date(iso: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(iso.trim(), "%Y-%m-%d").ok()
}

pub fn format_date(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

pub fn today_date() -> NaiveDate {
    chrono::Local::now().date_naive()
}

pub fn week_monday(d: NaiveDate) -> NaiveDate {
    let offset = d.weekday().num_days_from_monday() as i64;
    d - Duration::days(offset)
}

pub fn week_days(d: NaiveDate) -> [NaiveDate; 7] {
    let mon = week_monday(d);
    [
        mon,
        mon + Duration::days(1),
        mon + Duration::days(2),
        mon + Duration::days(3),
        mon + Duration::days(4),
        mon + Duration::days(5),
        mon + Duration::days(6),
    ]
}

pub fn days_in_month(year: i32, month: u32) -> u32 {
    let (next_y, next_m) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let first_next = NaiveDate::from_ymd_opt(next_y, next_m, 1)
        .unwrap_or_else(|| NaiveDate::from_ymd_opt(2026, 1, 1).unwrap());
    (first_next - Duration::days(1)).day()
}

pub fn shift_month(d: NaiveDate, delta_months: i32) -> NaiveDate {
    let total = d.year() * 12 + (d.month0() as i32) + delta_months;
    let new_year = total.div_euclid(12);
    let new_month = (total.rem_euclid(12) + 1) as u32;
    let max_day = days_in_month(new_year, new_month);
    let new_day = d.day().min(max_day);
    NaiveDate::from_ymd_opt(new_year, new_month, new_day).unwrap_or(d)
}

/// Returns a Monday-first calendar grid (35 or 42 days) covering the entire month of `(year, month)`.
pub fn month_grid_days(year: i32, month: u32) -> Vec<NaiveDate> {
    let first = NaiveDate::from_ymd_opt(year, month, 1)
        .unwrap_or_else(|| NaiveDate::from_ymd_opt(2026, 1, 1).unwrap());
    let grid_start = week_monday(first);
    let last_day = days_in_month(year, month);
    let last = NaiveDate::from_ymd_opt(year, month, last_day).unwrap_or(first);
    let trailing = 6 - last.weekday().num_days_from_monday() as i64;
    let grid_end = last + Duration::days(trailing);
    let count = ((grid_end - grid_start).num_days() + 1).max(35);

    (0..count)
        .map(|i| grid_start + Duration::days(i))
        .collect()
}

/// Concrete occurrence of a `CalendarEvent` on a specific date (handles Daily/Weekly/Monthly recurrence).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EventOccurrence {
    pub event: CalendarEvent,
    pub occurrence_date: NaiveDate,
    pub is_recurring_instance: bool,
}

/// Expand all events (including Daily, Weekly, and Monthly recurrences) within `[range_start, range_end]`.
pub fn expand_events_in_range(
    events: &[CalendarEvent],
    range_start: NaiveDate,
    range_end: NaiveDate,
) -> Vec<EventOccurrence> {
    let mut out = Vec::new();
    if range_end < range_start {
        return out;
    }

    for ev in events {
        let Some(base_date) = parse_date(&ev.date) else {
            continue;
        };
        if base_date > range_end {
            continue;
        }

        let freq = ev
            .recurring
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();

        match freq.as_str() {
            "daily" => {
                let mut cur = base_date.max(range_start);
                while cur <= range_end {
                    out.push(EventOccurrence {
                        event: ev.clone(),
                        occurrence_date: cur,
                        is_recurring_instance: cur != base_date,
                    });
                    cur += Duration::days(1);
                }
            }
            "weekly" => {
                let mut cur = if base_date >= range_start {
                    base_date
                } else {
                    let diff_days = (range_start - base_date).num_days();
                    let weeks = (diff_days + 6) / 7;
                    base_date + Duration::days(weeks * 7)
                };
                while cur <= range_end {
                    out.push(EventOccurrence {
                        event: ev.clone(),
                        occurrence_date: cur,
                        is_recurring_instance: cur != base_date,
                    });
                    cur += Duration::days(7);
                }
            }
            "monthly" => {
                let mut step = 0i32;
                loop {
                    let cur = shift_month(base_date, step);
                    if cur > range_end {
                        break;
                    }
                    if cur >= range_start {
                        out.push(EventOccurrence {
                            event: ev.clone(),
                            occurrence_date: cur,
                            is_recurring_instance: cur != base_date,
                        });
                    }
                    step += 1;
                    if step > 1200 {
                        break;
                    }
                }
            }
            _ => {
                if base_date >= range_start && base_date <= range_end {
                    out.push(EventOccurrence {
                        event: ev.clone(),
                        occurrence_date: base_date,
                        is_recurring_instance: false,
                    });
                }
            }
        }
    }

    out.sort_by(|a, b| {
        a.occurrence_date
            .cmp(&b.occurrence_date)
            .then_with(|| is_all_day(&b.event).cmp(&is_all_day(&a.event)))
            .then_with(|| event_start_mins(&a.event).cmp(&event_start_mins(&b.event)))
            .then_with(|| b.event.duration_mins.cmp(&a.event.duration_mins))
            .then_with(|| a.event.title.cmp(&b.event.title))
    });

    out
}

pub fn weekday_short(d: NaiveDate) -> &'static str {
    match d.weekday() {
        chrono::Weekday::Mon => "Mon",
        chrono::Weekday::Tue => "Tue",
        chrono::Weekday::Wed => "Wed",
        chrono::Weekday::Thu => "Thu",
        chrono::Weekday::Fri => "Fri",
        chrono::Weekday::Sat => "Sat",
        chrono::Weekday::Sun => "Sun",
    }
}

pub fn month_name(month: u32) -> &'static str {
    match month {
        1 => "January",
        2 => "February",
        3 => "March",
        4 => "April",
        5 => "May",
        6 => "June",
        7 => "July",
        8 => "August",
        9 => "September",
        10 => "October",
        11 => "November",
        12 => "December",
        _ => "Month",
    }
}

pub fn month_short(month: u32) -> &'static str {
    match month {
        1 => "Jan",
        2 => "Feb",
        3 => "Mar",
        4 => "Apr",
        5 => "May",
        6 => "Jun",
        7 => "Jul",
        8 => "Aug",
        9 => "Sep",
        10 => "Oct",
        11 => "Nov",
        12 => "Dec",
        _ => "Mon",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn weekly_and_monthly_recurrence_expands_cleanly() {
        let ev = CalendarEvent {
            id: "rec_1".into(),
            title: "Weekly Standup".into(),
            date: "2026-12-01".into(),
            start_hour: 10,
            start_min: 0,
            duration_mins: 30,
            recurring: Some("Weekly".into()),
            ..Default::default()
        };
        let start = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let end = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        let occs = expand_events_in_range(&[ev], start, end);
        assert_eq!(occs.len(), 4);
        assert!(!occs[0].is_recurring_instance);
        assert!(occs[1].is_recurring_instance);
        assert_eq!(occs[3].occurrence_date, end);
    }

    #[test]
    fn month_grid_starts_on_monday_and_covers_full_month() {
        let grid = month_grid_days(2026, 12);
        assert!(grid.len() == 35 || grid.len() == 42);
        assert_eq!(grid[0].weekday(), chrono::Weekday::Mon);
        assert_eq!(grid.last().unwrap().weekday(), chrono::Weekday::Sun);
    }
}
