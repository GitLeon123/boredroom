//! Pure-Rust automatic conflict detection, side-by-side column overlap layout,
//! deadpan witty conflict banner generation, and deterministic "Find Next Free Slot" resolver.

use boredroom_core::{CalendarEvent, HumorLevel};
use chrono::{Datelike, Duration, NaiveDate};
use std::collections::BTreeMap;

use crate::calendar::{
    event_end_mins, event_start_mins, expand_events_in_range, format_mins_hm, is_all_day,
    month_short, weekday_short, EventOccurrence,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PositionedOccurrence {
    pub occ: EventOccurrence,
    pub col_index: usize,
    pub col_count: usize,
    /// Peak simultaneous events overlapping with this event (1 = no conflict, 2 = double-booked, 3 = triple-booked).
    pub overlap_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConflictCluster {
    pub date: NaiveDate,
    pub peak_concurrency: usize,
    pub peak_start_mins: u16,
    pub events: Vec<CalendarEvent>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FreeSlot {
    pub date: NaiveDate,
    pub start_hour: u8,
    pub start_min: u8,
}

impl FreeSlot {
    pub fn display_label(self) -> String {
        format!(
            "{} {} {} at {:02}:{:02}",
            weekday_short(self.date),
            month_short(self.date.month()),
            self.date.day(),
            self.start_hour,
            self.start_min
        )
    }
}

/// True when two timed intervals `[s1, e1)` and `[s2, e2)` overlap strictly.
pub fn intervals_overlap(s1: u16, e1: u16, s2: u16, e2: u16) -> bool {
    s1 < e2 && s2 < e1
}

/// Lay out a single day's timed (non-all-day) occurrences into clean side-by-side columns
/// and compute per-event peak concurrency.
pub fn layout_day_occurrences(day_occs: &[EventOccurrence]) -> Vec<PositionedOccurrence> {
    let mut timed: Vec<EventOccurrence> = day_occs
        .iter()
        .filter(|o| !is_all_day(&o.event))
        .cloned()
        .collect();

    timed.sort_by(|a, b| {
        event_start_mins(&a.event)
            .cmp(&event_start_mins(&b.event))
            .then_with(|| event_end_mins(&b.event).cmp(&event_end_mins(&a.event)))
            .then_with(|| a.event.title.cmp(&b.event.title))
    });

    let mut result = Vec::with_capacity(timed.len());
    let mut i = 0;

    while i < timed.len() {
        // Build connected cluster of overlapping events
        let mut cluster = vec![timed[i].clone()];
        let mut cluster_end = event_end_mins(&timed[i].event);
        i += 1;
        while i < timed.len() && event_start_mins(&timed[i].event) < cluster_end {
            cluster_end = cluster_end.max(event_end_mins(&timed[i].event));
            cluster.push(timed[i].clone());
            i += 1;
        }

        // Greedy column assignment within cluster
        let mut col_ends: Vec<u16> = Vec::new();
        let mut assigned_cols: Vec<usize> = Vec::with_capacity(cluster.len());
        for occ in &cluster {
            let s = event_start_mins(&occ.event);
            let e = event_end_mins(&occ.event);
            if let Some(col) = col_ends.iter().position(|&end| end <= s) {
                col_ends[col] = e;
                assigned_cols.push(col);
            } else {
                assigned_cols.push(col_ends.len());
                col_ends.push(e);
            }
        }
        let col_count = col_ends.len().max(1);

        // Compute exact peak concurrency during each event's span
        for (idx, occ) in cluster.iter().enumerate() {
            let s = event_start_mins(&occ.event);
            let e = event_end_mins(&occ.event);
            let mut max_sim = 1usize;
            for other in &cluster {
                let os = event_start_mins(&other.event);
                let oe = event_end_mins(&other.event);
                if intervals_overlap(s, e, os, oe) {
                    // Check concurrency at max(s, os)
                    let probe = s.max(os);
                    let sim = cluster
                        .iter()
                        .filter(|c| {
                            let cs = event_start_mins(&c.event);
                            let ce = event_end_mins(&c.event);
                            cs <= probe && probe < ce
                        })
                        .count();
                    max_sim = max_sim.max(sim);
                }
            }

            result.push(PositionedOccurrence {
                occ: occ.clone(),
                col_index: assigned_cols[idx],
                col_count,
                overlap_count: max_sim,
            });
        }
    }

    result
}

/// Detect all overlapping conflict clusters across a set of occurrences.
/// Sorted with the highest concurrency conflicts first.
pub fn detect_conflicts(occurrences: &[EventOccurrence]) -> Vec<ConflictCluster> {
    let mut by_day: BTreeMap<NaiveDate, Vec<EventOccurrence>> = BTreeMap::new();
    for occ in occurrences {
        if !is_all_day(&occ.event) {
            by_day.entry(occ.occurrence_date).or_default().push(occ.clone());
        }
    }

    let mut clusters = Vec::new();
    for (date, mut day_list) in by_day {
        day_list.sort_by_key(|o| event_start_mins(&o.event));
        let mut i = 0;
        while i < day_list.len() {
            let mut group = vec![day_list[i].clone()];
            let mut max_end = event_end_mins(&day_list[i].event);
            i += 1;
            while i < day_list.len() && event_start_mins(&day_list[i].event) < max_end {
                max_end = max_end.max(event_end_mins(&day_list[i].event));
                group.push(day_list[i].clone());
                i += 1;
            }
            if group.len() < 2 {
                continue;
            }

            // Sweep-line to find exact peak concurrency & earliest peak minute
            let mut points: Vec<(u16, i32)> = Vec::with_capacity(group.len() * 2);
            for occ in &group {
                points.push((event_start_mins(&occ.event), 1));
                points.push((event_end_mins(&occ.event), -1));
            }
            // End events (-1) before start events (+1) at the same timestamp so back-to-back is not a conflict
            points.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));

            let mut cur = 0i32;
            let mut peak = 0usize;
            let mut peak_time = event_start_mins(&group[0].event);
            for (t, delta) in points {
                cur += delta;
                if cur as usize > peak {
                    peak = cur as usize;
                    peak_time = t;
                }
            }

            if peak >= 2 {
                clusters.push(ConflictCluster {
                    date,
                    peak_concurrency: peak,
                    peak_start_mins: peak_time,
                    events: group.into_iter().map(|o| o.event).collect(),
                });
            }
        }
    }

    clusters.sort_by(|a, b| {
        b.peak_concurrency
            .cmp(&a.peak_concurrency)
            .then_with(|| a.date.cmp(&b.date))
            .then_with(|| a.peak_start_mins.cmp(&b.peak_start_mins))
    });
    clusters
}

/// Produce the deadpan witty conflict banner headline for a conflict cluster.
pub fn conflict_banner_text(cluster: &ConflictCluster, humor: HumorLevel) -> String {
    let time_str = format_mins_hm(cluster.peak_start_mins);
    let date_str = format!(
        "{}, {} {}",
        weekday_short(cluster.date),
        month_short(cluster.date.month()),
        cluster.date.day()
    );

    if humor == HumorLevel::Subtle {
        return format!(
            "{} overlapping events at {time_str} on {date_str}.",
            cluster.peak_concurrency
        );
    }

    match cluster.peak_concurrency {
        2 => format!(
            "Double-booked at {time_str} ({date_str}). Unless you've mastered mitosis, decline or move one."
        ),
        3 => format!(
            "Triple-booked at {time_str} ({date_str}). Time to master astral projection — or decline two."
        ),
        n => format!(
            "{n}× booked at {time_str} ({date_str}). Your calendar has officially achieved quantum superposition."
        ),
    }
}

/// Find the earliest conflict-free working-hours slot (09:00–18:00, 15-min grid)
/// starting from `from_date` for an event of `duration_mins`, ignoring `ignore_event_id`.
pub fn find_next_free_slot(
    all_events: &[CalendarEvent],
    ignore_event_id: &str,
    duration_mins: u16,
    from_date: NaiveDate,
    earliest_start_mins_day0: u16,
) -> FreeSlot {
    let dur = duration_mins.clamp(15, 480);
    let work_start: u16 = 9 * 60; // 09:00
    let work_end: u16 = 18 * 60; // 18:00
    let horizon_end = from_date + Duration::days(14);

    let others: Vec<CalendarEvent> = all_events
        .iter()
        .filter(|e| e.id != ignore_event_id)
        .cloned()
        .collect();
    let expanded = expand_events_in_range(&others, from_date, horizon_end);

    for day_offset in 0..=14i64 {
        let candidate_date = from_date + Duration::days(day_offset);
        let busy: Vec<(u16, u16)> = expanded
            .iter()
            .filter(|o| o.occurrence_date == candidate_date && !is_all_day(&o.event))
            .map(|o| (event_start_mins(&o.event), event_end_mins(&o.event)))
            .collect();

        let min_start = if day_offset == 0 {
            let rounded = ((earliest_start_mins_day0 + 14) / 15) * 15;
            rounded.max(work_start)
        } else {
            work_start
        };

        let mut start = min_start;
        while start + dur <= work_end {
            let end = start + dur;
            let clashes = busy
                .iter()
                .any(|&(bs, be)| intervals_overlap(start, end, bs, be));
            if !clashes {
                return FreeSlot {
                    date: candidate_date,
                    start_hour: (start / 60) as u8,
                    start_min: (start % 60) as u8,
                };
            }
            start += 15;
        }
    }

    // Fallback if every slot for 2 weeks is packed solid!
    FreeSlot {
        date: from_date + Duration::days(1),
        start_hour: 9,
        start_min: 0,
    }
}

/// Check if a candidate event overlaps any other existing event on the same date.
pub fn find_direct_overlaps(
    all_events: &[CalendarEvent],
    candidate: &CalendarEvent,
) -> Vec<CalendarEvent> {
    if is_all_day(candidate) {
        return Vec::new();
    }
    let Some(date) = crate::calendar::parse_date(&candidate.date) else {
        return Vec::new();
    };
    let s = event_start_mins(candidate);
    let e = event_end_mins(candidate);

    let occs = expand_events_in_range(all_events, date, date);
    occs.into_iter()
        .filter(|o| {
            o.event.id != candidate.id
                && !is_all_day(&o.event)
                && intervals_overlap(s, e, event_start_mins(&o.event), event_end_mins(&o.event))
        })
        .map(|o| o.event)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use boredroom_core::EventCategory;

    fn make_evt(id: &str, date: &str, h: u8, m: u8, dur: u16) -> CalendarEvent {
        CalendarEvent {
            id: id.into(),
            title: format!("Event {id}"),
            date: date.into(),
            start_hour: h,
            start_min: m,
            duration_mins: dur,
            category: EventCategory::Meeting,
            ..Default::default()
        }
    }

    #[test]
    fn detects_triple_booking_and_layouts_three_columns() {
        let d = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let events = vec![
            make_evt("e1", "2026-12-01", 14, 0, 60),
            make_evt("e2", "2026-12-01", 14, 0, 45),
            make_evt("e3", "2026-12-01", 14, 15, 45),
            make_evt("e4", "2026-12-01", 15, 0, 30), // back-to-back, NOT overlapping
        ];
        let occs = expand_events_in_range(&events, d, d);
        let clusters = detect_conflicts(&occs);
        assert_eq!(clusters.len(), 1);
        assert_eq!(clusters[0].peak_concurrency, 3);
        assert_eq!(clusters[0].peak_start_mins, 14 * 60 + 15);

        let banner = conflict_banner_text(&clusters[0], HumorLevel::Full);
        assert!(banner.contains("Triple-booked"));
        assert!(banner.contains("astral projection"));

        let laid_out = layout_day_occurrences(&occs);
        assert_eq!(laid_out.len(), 4);
        let triple_cols: Vec<usize> = laid_out
            .iter()
            .filter(|p| p.occ.event.id != "e4")
            .map(|p| p.col_index)
            .collect();
        assert_eq!(triple_cols, vec![0, 1, 2]);
        assert!(laid_out
            .iter()
            .find(|p| p.occ.event.id == "e4")
            .unwrap()
            .overlap_count
            == 1);
    }

    #[test]
    fn find_next_free_slot_skips_busy_block() {
        let d = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let events = vec![
            make_evt("e1", "2026-12-01", 14, 0, 60),
            make_evt("e2", "2026-12-01", 14, 0, 45),
        ];
        let slot = find_next_free_slot(&events, "e2", 45, d, 14 * 60);
        assert_eq!(slot.date, d);
        assert_eq!(slot.start_hour, 15);
        assert_eq!(slot.start_min, 0);
    }
}
