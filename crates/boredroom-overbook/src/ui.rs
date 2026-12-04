//! Overbook — Calm Apple Calendar + Notion Calendar app with unified translucent titlebar,
//! blank-by-default current week, Day/Week/Month views, Mini-Month & Agenda sidebar,
//! color-coded categories, automatic conflict detection & "Find Next Free Slot" resolver,
//! RFC 5545 `.ics` import/export, and ReplyAll handoff.

use boredroom_core::{
    new_id, AppId, BoredError, CalendarEvent, CalendarWorkspace, CrossAppEvent, EventCategory,
};
use boredroom_storage::{
    trigger_download_bytes, HeaderActions, HeaderCenter, IndependentAppHeader, VirtualDrive,
    WorkspaceContext, SAMPLE_CALENDAR_FILE_ID,
};
use chrono::{Datelike, Duration, NaiveDate, Timelike};
use leptos::ev;
use leptos::html;
use leptos::prelude::*;
use std::collections::BTreeSet;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

use crate::calendar::{
    category_display_name, event_end_mins, event_start_mins, expand_events_in_range, format_date,
    format_time_hm, format_time_range, is_all_day, month_grid_days, month_name, month_short,
    parse_date, shift_month, today_date, week_days, week_monday, weekday_short, ALL_CATEGORIES,
    ALL_DAY_DURATION_MINS,
};
use crate::conflicts::{
    conflict_banner_text, detect_conflicts, find_direct_overlaps, find_next_free_slot,
    layout_day_occurrences,
};
use crate::icons::{
    icon_alert, icon_calendar, icon_check, icon_check_circle, icon_chevron_down,
    icon_chevron_left, icon_chevron_right, icon_close, icon_download, icon_mail, icon_plus,
    icon_repeat, icon_upload,
};
use crate::ics::{export_ics, parse_ics};
use crate::styles::OVERBOOK_CSS;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CalendarViewMode {
    Day,
    Week,
    Month,
}

#[derive(Debug, Clone)]
struct EventDraft {
    editing_id: Option<String>,
    title: String,
    date: String,
    all_day: bool,
    start_time: String, // HH:MM
    end_time: String,   // HH:MM
    location: String,
    attendees_csv: String,
    category: EventCategory,
    recurring: String, // "", "Daily", "Weekly", "Monthly"
    notes: String,
}

impl EventDraft {
    fn new_at(date: NaiveDate, start_hour: u8, start_min: u8) -> Self {
        let end_h = (start_hour + 1).min(23);
        Self {
            editing_id: None,
            title: String::new(),
            date: format_date(date),
            all_day: false,
            start_time: format_time_hm(start_hour, start_min),
            end_time: format_time_hm(end_h, start_min),
            location: String::new(),
            attendees_csv: String::new(),
            category: EventCategory::Meeting,
            recurring: String::new(),
            notes: String::new(),
        }
    }

    fn from_event(ev: &CalendarEvent) -> Self {
        let all_day = is_all_day(ev);
        let start_time = if all_day {
            "09:00".to_string()
        } else {
            format_time_hm(ev.start_hour, ev.start_min)
        };
        let end_m = event_end_mins(ev).min(23 * 60 + 55);
        let end_time = if all_day {
            "10:00".to_string()
        } else {
            format_time_hm((end_m / 60) as u8, (end_m % 60) as u8)
        };
        Self {
            editing_id: Some(ev.id.clone()),
            title: ev.title.clone(),
            date: ev.date.clone(),
            all_day,
            start_time,
            end_time,
            location: ev.location.clone(),
            attendees_csv: ev.attendees.join(", "),
            category: ev.category,
            recurring: ev.recurring.clone().unwrap_or_default(),
            notes: ev.notes.clone(),
        }
    }

    fn to_calendar_event(&self) -> CalendarEvent {
        let (start_hour, start_min, duration_mins) = if self.all_day {
            (0, 0, ALL_DAY_DURATION_MINS)
        } else {
            let (sh, sm) = parse_hm(&self.start_time).unwrap_or((10, 0));
            let (eh, em) = parse_hm(&self.end_time).unwrap_or(((sh + 1).min(23), sm));
            let s_total = (sh as u16) * 60 + (sm as u16);
            let e_total = (eh as u16) * 60 + (em as u16);
            let dur = if e_total > s_total {
                (e_total - s_total).clamp(15, 1435)
            } else {
                30
            };
            (sh, sm, dur)
        };

        let attendees: Vec<String> = self
            .attendees_csv
            .split([',', ';'])
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();

        let recurring = {
            let r = self.recurring.trim();
            if r.is_empty() || r.eq_ignore_ascii_case("none") {
                None
            } else {
                Some(r.to_string())
            }
        };

        CalendarEvent {
            id: self
                .editing_id
                .clone()
                .unwrap_or_else(|| new_id("evt")),
            title: if self.title.trim().is_empty() {
                "Untitled Event".to_string()
            } else {
                self.title.trim().to_string()
            },
            date: self.date.clone(),
            start_hour,
            start_min,
            duration_mins,
            location: self.location.trim().to_string(),
            attendees,
            notes: self.notes.clone(),
            category: self.category,
            color: self.category.color().to_string(),
            recurring,
        }
    }
}

fn parse_hm(s: &str) -> Option<(u8, u8)> {
    let (h_str, m_str) = s.trim().split_once(':')?;
    let h: u8 = h_str.parse().ok()?;
    let m: u8 = m_str.parse().ok()?;
    if h < 24 && m < 60 {
        Some((h, m))
    } else {
        None
    }
}

fn resolve_calendar_file_id(drive: &VirtualDrive, active_id: Option<&str>) -> Option<String> {
    if let Some(id) = active_id {
        if drive
            .get_file(id)
            .is_some_and(|f| !f.trashed && f.app == AppId::Overbook)
        {
            return Some(id.to_string());
        }
    }
    if drive
        .get_file(SAMPLE_CALENDAR_FILE_ID)
        .is_some_and(|f| !f.trashed)
    {
        return Some(SAMPLE_CALENDAR_FILE_ID.to_string());
    }
    drive
        .files_for_app(AppId::Overbook)
        .first()
        .map(|f| f.id.clone())
}

#[component]
pub fn OverbookApp() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();

    // Reactive CalendarWorkspace projection from VirtualDrive (starts 100% blank if none exists!)
    let workspace = Memo::new(move |_| {
        let active_id = ctx.active_file_id.get();
        ctx.drive.with(|d| {
            resolve_calendar_file_id(d, active_id.as_deref())
                .and_then(|id| d.load_json_file::<CalendarWorkspace>(&id))
                .unwrap_or_default()
        })
    });

    let today = today_date();
    let initial_date = workspace
        .with_untracked(|ws| parse_date(&ws.selected_date))
        .unwrap_or(today);

    // Core Calendar UI state (boots on current week/date cleanly)
    let view_mode = RwSignal::new(CalendarViewMode::Week);
    let selected_date = RwSignal::new(initial_date);
    let mini_month = RwSignal::new((initial_date.year(), initial_date.month()));
    let hidden_categories = RwSignal::new(BTreeSet::<u8>::new());

    // Modals & popovers
    let editor_open = RwSignal::new(false);
    let editor_draft = RwSignal::new(EventDraft::new_at(initial_date, 10, 0));
    let resolver_open = RwSignal::new(false);
    let ics_menu_open = RwSignal::new(false);

    let ics_input_ref = NodeRef::<html::Input>::new();

    // Mutate and persist CalendarWorkspace lazily (creates clean "Calendar" in VirtualDrive on first write)
    let update_calendar = move |mutator: Box<dyn FnOnce(&mut CalendarWorkspace)>| {
        let active_id = ctx.active_file_id.get_untracked();
        let fallback_date = format_date(selected_date.get_untracked());
        let mut created_id: Option<String> = None;
        ctx.update_drive(|d| {
            if let Some(existing_id) = resolve_calendar_file_id(d, active_id.as_deref()) {
                let mut ws: CalendarWorkspace = d.load_json_file(&existing_id).unwrap_or_default();
                if ws.selected_date.trim().is_empty() {
                    ws.selected_date = fallback_date.clone();
                }
                mutator(&mut ws);
                let _ = d.save_json_file(&existing_id, &ws, None);
            } else {
                let mut ws = CalendarWorkspace {
                    events: Vec::new(),
                    selected_date: fallback_date.clone(),
                };
                mutator(&mut ws);
                if let Ok(json) = serde_json::to_string_pretty(&ws) {
                    let name = d.unique_name_in_folder(
                        AppId::Overbook.blank_file_title(),
                        AppId::Overbook.default_folder(),
                    );
                    let rec = d.create_file(
                        name,
                        AppId::Overbook.default_folder(),
                        AppId::Overbook,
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

    let set_date_and_sync = move |d: NaiveDate| {
        selected_date.set(d);
        mini_month.set((d.year(), d.month()));
    };

    // If the user explicitly loads the sample calendar via header overflow or menu, jump to today's week
    let last_seen_sample = RwSignal::new(false);
    Effect::new(move |_| {
        let is_sample = ctx.active_file_id.get().as_deref() == Some(SAMPLE_CALENDAR_FILE_ID);
        if is_sample && !last_seen_sample.get_untracked() {
            last_seen_sample.set(true);
            set_date_and_sync(today_date());
        } else if !is_sample {
            last_seen_sample.set(false);
        }
    });

    // Consume CrossAppEvent::ScheduleFromEmail handoff from ReplyAll
    let handled_handoff_seq = RwSignal::new(0u64);
    Effect::new(move |_| {
        if let Some(handoff) = ctx.last_handoff.get() {
            if handoff.seq > handled_handoff_seq.get_untracked() {
                if let CrossAppEvent::ScheduleFromEmail {
                    subject,
                    attendees,
                    notes,
                } = handoff.event
                {
                    handled_handoff_seq.set(handoff.seq);
                    let target_day = selected_date.get_untracked();
                    let all_evts = workspace.with_untracked(|ws| ws.events.clone());
                    let slot = find_next_free_slot(&all_evts, "", 30, target_day, 10 * 60);
                    let end_mins = (slot.start_hour as u16) * 60 + (slot.start_min as u16) + 30;
                    let clean_title = subject
                        .strip_prefix("Re:")
                        .or_else(|| subject.strip_prefix("RE:"))
                        .or_else(|| subject.strip_prefix("Fwd:"))
                        .unwrap_or(&subject)
                        .trim()
                        .to_string();

                    set_date_and_sync(slot.date);
                    editor_draft.set(EventDraft {
                        editing_id: None,
                        title: clean_title,
                        date: format_date(slot.date),
                        all_day: false,
                        start_time: format_time_hm(slot.start_hour, slot.start_min),
                        end_time: format_time_hm((end_mins / 60) as u8, (end_mins % 60) as u8),
                        location: "Boredroom Meet".into(),
                        attendees_csv: attendees.join(", "),
                        category: EventCategory::Meeting,
                        recurring: String::new(),
                        notes,
                    });
                    editor_open.set(true);
                    ctx.toast_info(
                        "Scheduled from ReplyAll",
                        format!(
                            "Pre-filled meeting details and picked a free slot ({}).",
                            slot.display_label()
                        ),
                    );
                }
            }
        }
    });

    // Escape closes local Overbook modals & popovers (cleaned up properly on unmount)
    let key_handle = window_event_listener(leptos::ev::keydown, move |ev| {
        if ev.key() == "Escape" {
            if editor_open.get_untracked() {
                editor_open.set(false);
            } else if resolver_open.get_untracked() {
                resolver_open.set(false);
            } else if ics_menu_open.get_untracked() {
                ics_menu_open.set(false);
            }
        }
    });
    on_cleanup(move || key_handle.remove());

    // Visible events filtered by toggled categories
    let visible_base_events = Memo::new(move |_| {
        let hidden = hidden_categories.get();
        workspace.with(|ws| {
            ws.events
                .iter()
                .filter(|e| !hidden.contains(&cat_key(e.category)))
                .cloned()
                .collect::<Vec<_>>()
        })
    });

    // Active range for main grid
    let visible_range = Memo::new(move |_| {
        let d = selected_date.get();
        match view_mode.get() {
            CalendarViewMode::Day => (d, d),
            CalendarViewMode::Week => {
                let mon = week_monday(d);
                (mon, mon + Duration::days(6))
            }
            CalendarViewMode::Month => {
                let grid = month_grid_days(d.year(), d.month());
                (*grid.first().unwrap_or(&d), *grid.last().unwrap_or(&d))
            }
        }
    });

    // Expanded occurrences in visible view
    let visible_occurrences = Memo::new(move |_| {
        let (start, end) = visible_range.get();
        let events = visible_base_events.get();
        expand_events_in_range(&events, start, end)
    });

    // Conflicts in visible view
    let visible_conflicts = Memo::new(move |_| {
        let occs = visible_occurrences.get();
        detect_conflicts(&occs)
    });

    // Mini-month expanded occurrences (for indicator dots)
    let mini_month_occurrences = Memo::new(move |_| {
        let (y, m) = mini_month.get();
        let grid = month_grid_days(y, m);
        let start = *grid.first().unwrap_or(&today);
        let end = *grid.last().unwrap_or(&today);
        let events = visible_base_events.get();
        expand_events_in_range(&events, start, end)
    });

    // Selected-day agenda occurrences
    let selected_day_occs = Memo::new(move |_| {
        let d = selected_date.get();
        let events = visible_base_events.get();
        expand_events_in_range(&events, d, d)
    });

    let total_event_count = Memo::new(move |_| workspace.with(|ws| ws.events.len()));

    // Navigation actions
    let go_today = move |_| {
        set_date_and_sync(today_date());
    };

    let go_prev = move |_| {
        let cur = selected_date.get_untracked();
        let next = match view_mode.get_untracked() {
            CalendarViewMode::Day => cur - Duration::days(1),
            CalendarViewMode::Week => cur - Duration::days(7),
            CalendarViewMode::Month => shift_month(cur, -1),
        };
        set_date_and_sync(next);
    };

    let go_next = move |_| {
        let cur = selected_date.get_untracked();
        let next = match view_mode.get_untracked() {
            CalendarViewMode::Day => cur + Duration::days(1),
            CalendarViewMode::Week => cur + Duration::days(7),
            CalendarViewMode::Month => shift_month(cur, 1),
        };
        set_date_and_sync(next);
    };

    let open_create_at = move |date: NaiveDate, hour: u8| {
        ics_menu_open.set(false);
        editor_draft.set(EventDraft::new_at(date, hour, 0));
        editor_open.set(true);
    };

    let open_edit_event = move |ev: CalendarEvent| {
        ics_menu_open.set(false);
        editor_draft.set(EventDraft::from_event(&ev));
        editor_open.set(true);
    };

    let load_sample_schedule = move || {
        ics_menu_open.set(false);
        ctx.load_sample_for_app(AppId::Overbook);
        set_date_and_sync(today_date());
    };

    // Export .ics handler
    let on_export_ics = move |_| {
        ics_menu_open.set(false);
        let events = workspace.with_untracked(|ws| ws.events.clone());
        let ics = export_ics(&events, "Boredroom Overbook");
        match trigger_download_bytes(
            "overbook-calendar.ics",
            "text/calendar;charset=utf-8",
            ics.as_bytes(),
        ) {
            Ok(()) => ctx.toast_success(
                "Exported .ics calendar",
                format!(
                    "Downloaded {} event(s) to overbook-calendar.ics.",
                    events.len()
                ),
                "Portable across every calendar app.",
            ),
            Err(e) => ctx.toast_error(&e),
        }
    };

    // Import .ics handler (creates "Calendar" cleanly if workspace is blank)
    let on_ics_file_selected = move |ev: web_sys::Event| {
        let Some(input) = ev
            .target()
            .and_then(|t| t.dyn_into::<web_sys::HtmlInputElement>().ok())
        else {
            return;
        };
        let Some(files) = input.files() else { return };
        let Some(file) = files.get(0) else { return };
        let fname = file.name();
        input.set_value("");

        let Ok(reader) = web_sys::FileReader::new() else {
            return;
        };
        let reader_clone = reader.clone();
        let onload = Closure::once_into_js(move || {
            if let Ok(result) = reader_clone.result() {
                if let Some(text) = result.as_string() {
                    match parse_ics(&text) {
                        Ok(imported) => {
                            let count = imported.len();
                            let first_date = imported.first().and_then(|e| parse_date(&e.date));
                            update_calendar(Box::new(move |ws| {
                                for mut ev_item in imported {
                                    if ws.events.iter().any(|ex| ex.id == ev_item.id) {
                                        ev_item.id = new_id("ics");
                                    }
                                    ws.events.push(ev_item);
                                }
                            }));
                            if let Some(fd) = first_date {
                                set_date_and_sync(fd);
                            }
                            ctx.toast_success(
                                "Imported .ics calendar",
                                format!("Added {count} event(s) from {fname}."),
                                "Fresh opportunities to organize your week.",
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

    // Period header display text
    let period_title = Memo::new(move |_| {
        let d = selected_date.get();
        match view_mode.get() {
            CalendarViewMode::Day => format!(
                "{}, {} {}, {}",
                weekday_short(d),
                month_short(d.month()),
                d.day(),
                d.year()
            ),
            CalendarViewMode::Week => {
                let mon = week_monday(d);
                let sun = mon + Duration::days(6);
                if mon.month() == sun.month() {
                    format!(
                        "{} {} – {}, {}",
                        month_short(mon.month()),
                        mon.day(),
                        sun.day(),
                        sun.year()
                    )
                } else {
                    format!(
                        "{} {} – {} {}, {}",
                        month_short(mon.month()),
                        mon.day(),
                        month_short(sun.month()),
                        sun.day(),
                        sun.year()
                    )
                }
            }
            CalendarViewMode::Month => format!("{} {}", month_name(d.month()), d.year()),
        }
    });

    // Hour range for Day/Week grids (07:00–20:00 by default, expanded automatically if events fall outside)
    let hour_bounds = Memo::new(move |_| {
        let mut min_h: u8 = 7;
        let mut max_h: u8 = 20;
        for occ in visible_occurrences.get() {
            if !is_all_day(&occ.event) {
                min_h = min_h.min(occ.event.start_hour);
                let end_h = ((event_end_mins(&occ.event) + 59) / 60).min(24) as u8;
                if end_h > 0 {
                    max_h = max_h.max(end_h.saturating_sub(1).min(23));
                }
            }
        }
        (min_h, max_h)
    });

    view! {
        <style>{OVERBOOK_CSS}</style>
        <div class="ob-shell">
            <input
                node_ref=ics_input_ref
                type="file"
                accept=".ics,text/calendar"
                class="ob-hidden-file"
                on:change=on_ics_file_selected
            />

            // ================================================================
            // Unified Apple Calendar Translucent Titlebar
            // ================================================================
            <IndependentAppHeader app=AppId::Overbook>
                <HeaderCenter slot>
                    <div class="ob-header-center">
                        <div class="ob-nav-group">
                            <button
                                class="br-tool-btn ob-nav-arrow"
                                title="Previous"
                                aria-label="Previous period"
                                on:click=go_prev
                            >
                                {icon_chevron_left()}
                            </button>
                            <button
                                class="br-tool-btn ob-today-btn"
                                title="Jump to today"
                                on:click=go_today
                            >
                                "Today"
                            </button>
                            <button
                                class="br-tool-btn ob-nav-arrow"
                                title="Next"
                                aria-label="Next period"
                                on:click=go_next
                            >
                                {icon_chevron_right()}
                            </button>
                        </div>

                        <span class="ob-header-period">{move || period_title.get()}</span>

                        <div class="br-segmented" role="tablist" aria-label="Calendar view">
                            {([
                                (CalendarViewMode::Day, "Day"),
                                (CalendarViewMode::Week, "Week"),
                                (CalendarViewMode::Month, "Month"),
                            ]).into_iter().map(|(mode, lbl)| view! {
                                <button
                                    class=move || {
                                        if view_mode.get() == mode {
                                            "br-segmented-btn active"
                                        } else {
                                            "br-segmented-btn"
                                        }
                                    }
                                    on:click=move |_| view_mode.set(mode)
                                >
                                    {lbl}
                                </button>
                            }).collect_view()}
                        </div>
                    </div>
                </HeaderCenter>

                <HeaderActions slot>
                    <button
                        class="br-btn br-btn-primary br-btn-sm"
                        title="Create new event"
                        on:click=move |_| open_create_at(selected_date.get_untracked(), 10)
                    >
                        <span class="ob-icon-inline">{icon_plus()}</span>
                        <span>"Event"</span>
                    </button>

                    <div class="br-popover-anchor">
                        <button
                            class=move || if ics_menu_open.get() { "br-tool-btn active" } else { "br-tool-btn" }
                            title="Import / Export .ics & Sample Schedule"
                            aria-label="Calendar import and export menu"
                            on:click=move |ev: ev::MouseEvent| {
                                ev.stop_propagation();
                                ctx.launcher_open.set(false);
                                ics_menu_open.update(|v| *v = !*v);
                            }
                        >
                            {icon_download()}
                            <span>".ics"</span>
                            {icon_chevron_down()}
                        </button>

                        <Show when=move || ics_menu_open.get()>
                            <div
                                class="br-popover-backdrop"
                                on:click=move |_| ics_menu_open.set(false)
                            />
                            <div
                                class="br-popover br-menu br-menu-right"
                                on:click=move |ev: ev::MouseEvent| ev.stop_propagation()
                            >
                                <div class="br-menu-label">"iCalendar (.ics)"</div>
                                <button
                                    class="br-menu-item"
                                    on:click=move |_| {
                                        ics_menu_open.set(false);
                                        if let Some(el) = ics_input_ref.get() {
                                            el.click();
                                        }
                                    }
                                >
                                    <span class="br-menu-item-left">
                                        {icon_upload()}
                                        <span>"Import .ics…"</span>
                                    </span>
                                </button>
                                <button
                                    class="br-menu-item"
                                    on:click=on_export_ics
                                >
                                    <span class="br-menu-item-left">
                                        {icon_download()}
                                        <span>"Export .ics"</span>
                                    </span>
                                </button>

                                <div class="br-menu-sep"></div>

                                <button
                                    class="br-menu-item"
                                    on:click=move |_| load_sample_schedule()
                                >
                                    <span class="br-menu-item-left">
                                        {icon_calendar()}
                                        <span>"Load Sample Schedule"</span>
                                    </span>
                                </button>
                            </div>
                        </Show>
                    </div>
                </HeaderActions>
            </IndependentAppHeader>

            // ================================================================
            // 2-Pane Apple Calendar Workspace
            // ================================================================
            <div class="ob-root">
                // Left Sidebar: Mini-Month, Calendars & Selected Day Agenda
                <aside class="ob-sidebar">
                    <div class="ob-mini-card">
                        <div class="ob-mini-head">
                            <span class="ob-mini-title">
                                {move || {
                                    let (y, m) = mini_month.get();
                                    format!("{} {y}", month_name(m))
                                }}
                            </span>
                            <div class="ob-mini-nav">
                                <button
                                    class="ob-mini-nav-btn"
                                    title="Previous month"
                                    aria-label="Previous month"
                                    on:click=move |_| {
                                        let (y, m) = mini_month.get_untracked();
                                        let d = NaiveDate::from_ymd_opt(y, m, 1).unwrap_or(today);
                                        let prev = shift_month(d, -1);
                                        mini_month.set((prev.year(), prev.month()));
                                    }
                                >
                                    {icon_chevron_left()}
                                </button>
                                <button
                                    class="ob-mini-nav-btn"
                                    title="Next month"
                                    aria-label="Next month"
                                    on:click=move |_| {
                                        let (y, m) = mini_month.get_untracked();
                                        let d = NaiveDate::from_ymd_opt(y, m, 1).unwrap_or(today);
                                        let next = shift_month(d, 1);
                                        mini_month.set((next.year(), next.month()));
                                    }
                                >
                                    {icon_chevron_right()}
                                </button>
                            </div>
                        </div>

                        <div class="ob-mini-grid">
                            {["M", "T", "W", "T", "F", "S", "S"].into_iter().map(|d| view! {
                                <div class="ob-mini-dow">{d}</div>
                            }).collect_view()}

                            {move || {
                                let (y, m) = mini_month.get();
                                let sel = selected_date.get();
                                let grid = month_grid_days(y, m);
                                let occs = mini_month_occurrences.get();
                                let conflicts = detect_conflicts(&occs);

                                grid.into_iter().map(|day| {
                                    let is_other = day.month() != m;
                                    let is_today = day == today;
                                    let is_sel = day == sel;
                                    let has_event = occs.iter().any(|o| o.occurrence_date == day);
                                    let has_conflict = conflicts.iter().any(|c| c.date == day);

                                    let mut cls = String::from("ob-mini-day");
                                    if is_other { cls.push_str(" other-month"); }
                                    if is_today { cls.push_str(" today"); }
                                    if is_sel { cls.push_str(" selected"); }

                                    view! {
                                        <button
                                            class=cls
                                            on:click=move |_| set_date_and_sync(day)
                                        >
                                            <span>{day.day()}</span>
                                            {has_event.then(|| view! {
                                                <span class=if has_conflict { "ob-mini-dot conflict" } else { "ob-mini-dot" }></span>
                                            })}
                                        </button>
                                    }
                                }).collect_view()
                            }}
                        </div>
                    </div>

                    // Color-coded Calendars / Categories Filter
                    <div>
                        <div class="ob-section-label">
                            <span>"Calendars"</span>
                        </div>
                        <div class="ob-cat-list">
                            {ALL_CATEGORIES.into_iter().map(|cat| {
                                let key = cat_key(cat);
                                let color = cat.color();
                                let label = category_display_name(cat);
                                view! {
                                    <button
                                        class=move || {
                                            if hidden_categories.with(|h| h.contains(&key)) {
                                                "ob-cat-row muted"
                                            } else {
                                                "ob-cat-row"
                                            }
                                        }
                                        on:click=move |_| {
                                            hidden_categories.update(|h| {
                                                if !h.remove(&key) {
                                                    h.insert(key);
                                                }
                                            });
                                        }
                                    >
                                        <span style="display:flex;align-items:center;gap:8px;min-width:0;">
                                            <span
                                                class="ob-cat-check"
                                                style=move || {
                                                    if hidden_categories.with(|h| h.contains(&key)) {
                                                        format!("border:1.5px solid {color};background:transparent;color:transparent;")
                                                    } else {
                                                        format!("background:{color};")
                                                    }
                                                }
                                            >
                                                {icon_check()}
                                            </span>
                                            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">{label}</span>
                                        </span>
                                        {move || {
                                            let count = workspace.with(|ws| {
                                                ws.events.iter().filter(|e| e.category == cat).count()
                                            });
                                            (count > 0).then(|| view! { <span class="ob-cat-count">{count}</span> })
                                        }}
                                    </button>
                                }
                            }).collect_view()}
                        </div>
                    </div>

                    // Selected Day Agenda
                    <div style="display:flex;flex-direction:column;gap:6px;">
                        <div class="ob-section-label">
                            <span>
                                {move || {
                                    let d = selected_date.get();
                                    format!("{} {} {}", weekday_short(d), month_short(d.month()), d.day())
                                }}
                            </span>
                            <button
                                class="ob-mini-nav-btn"
                                title="Add event on selected day"
                                aria-label="Add event on selected day"
                                on:click=move |_| open_create_at(selected_date.get_untracked(), 10)
                            >
                                {icon_plus()}
                            </button>
                        </div>

                        <div class="ob-agenda-list">
                            {move || {
                                let occs = selected_day_occs.get();
                                if occs.is_empty() {
                                    let is_blank_cal = total_event_count.get() == 0;
                                    view! {
                                        <div class="ob-agenda-empty">
                                            <div class="ob-agenda-empty-title">"No events"</div>
                                            <div>"Click any time slot to schedule."</div>
                                            {is_blank_cal.then(|| view! {
                                                <button
                                                    class="br-inline-link"
                                                    style="margin-top:6px;font-size:11.5px;"
                                                    on:click=move |_| load_sample_schedule()
                                                >
                                                    "Load sample schedule"
                                                </button>
                                            })}
                                        </div>
                                    }.into_any()
                                } else {
                                    let positioned = layout_day_occurrences(&occs);
                                    occs.into_iter().map(|occ| {
                                        let ev_click = occ.event.clone();
                                        let color = if occ.event.color.is_empty() {
                                            occ.event.category.color().to_string()
                                        } else {
                                            occ.event.color.clone()
                                        };
                                        let overlap = positioned
                                            .iter()
                                            .find(|p| p.occ.event.id == occ.event.id)
                                            .map(|p| p.overlap_count)
                                            .unwrap_or(1);
                                        let style = format!("border-left-color:{color};");
                                        view! {
                                            <button
                                                class="ob-agenda-card"
                                                style=style
                                                on:click=move |_| open_edit_event(ev_click.clone())
                                            >
                                                <div class="ob-agenda-title">{occ.event.title.clone()}</div>
                                                <div class="ob-agenda-meta">
                                                    <span>{format_time_range(&occ.event)}</span>
                                                    {(overlap >= 2).then(|| view! {
                                                        <span class="ob-event-conflict-badge">{format!("{overlap}×")}</span>
                                                    })}
                                                </div>
                                            </button>
                                        }
                                    }).collect_view().into_any()
                                }
                            }}
                        </div>
                    </div>
                </aside>

                // Main Calendar Column: Optional Conflict Banner + Day/Week/Month Grid
                <section class="ob-main">
                    {move || {
                        let clusters = visible_conflicts.get();
                        if clusters.is_empty() {
                            None
                        } else {
                            let humor = ctx.settings.with(|s| s.humor);
                            let top = &clusters[0];
                            let headline = conflict_banner_text(top, humor);
                            let extra = clusters.len().saturating_sub(1);
                            let badge = format!("{}× OVERBOOKED", top.peak_concurrency);
                            Some(view! {
                                <div class="ob-conflict-banner">
                                    <div class="ob-conflict-text">
                                        <span class="ob-conflict-pill">
                                            {icon_alert(11)}
                                            <span>{badge}</span>
                                        </span>
                                        <span>
                                            {headline}
                                            {(extra > 0).then(|| format!(" (+{extra} more conflict slot{})", if extra == 1 { "" } else { "s" }))}
                                        </span>
                                    </div>
                                    <button
                                        class="br-btn br-btn-sm ob-conflict-btn"
                                        on:click=move |_| resolver_open.set(true)
                                    >
                                        "Resolve / Find Free Slot"
                                    </button>
                                </div>
                            })
                        }
                    }}

                    {move || match view_mode.get() {
                        CalendarViewMode::Day => {
                            let d = selected_date.get();
                            render_time_grid(
                                vec![d],
                                false,
                                today,
                                selected_date,
                                visible_occurrences.get(),
                                visible_conflicts.get(),
                                hour_bounds.get(),
                                set_date_and_sync,
                                open_create_at,
                                open_edit_event,
                            ).into_any()
                        }
                        CalendarViewMode::Week => {
                            let days = week_days(selected_date.get()).to_vec();
                            render_time_grid(
                                days,
                                true,
                                today,
                                selected_date,
                                visible_occurrences.get(),
                                visible_conflicts.get(),
                                hour_bounds.get(),
                                set_date_and_sync,
                                open_create_at,
                                open_edit_event,
                            ).into_any()
                        }
                        CalendarViewMode::Month => {
                            let sel = selected_date.get();
                            let grid = month_grid_days(sel.year(), sel.month());
                            let occs = visible_occurrences.get();
                            let conflicts = visible_conflicts.get();

                            view! {
                                <div class="ob-month-wrap">
                                    <div class="ob-month-dow-row">
                                        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].into_iter().map(|lbl| view! {
                                            <div class="ob-month-dow-cell">{lbl}</div>
                                        }).collect_view()}
                                    </div>
                                    <div class="ob-month-grid">
                                        {grid.into_iter().map(|day| {
                                            let day_occs: Vec<_> = occs
                                                .iter()
                                                .filter(|o| o.occurrence_date == day)
                                                .cloned()
                                                .collect();
                                            let day_conflict_peak = conflicts
                                                .iter()
                                                .filter(|c| c.date == day)
                                                .map(|c| c.peak_concurrency)
                                                .max()
                                                .unwrap_or(0);
                                            let is_other = day.month() != sel.month();
                                            let is_today = day == today;
                                            let is_sel = day == sel;
                                            let mut cls = String::from("ob-month-cell");
                                            if is_other { cls.push_str(" other-month"); }
                                            if is_today { cls.push_str(" today"); }
                                            if is_sel { cls.push_str(" selected"); }
                                            let overflow = day_occs.len().saturating_sub(3);

                                            view! {
                                                <div
                                                    class=cls
                                                    on:click=move |_| {
                                                        set_date_and_sync(day);
                                                        open_create_at(day, 10);
                                                    }
                                                >
                                                    <div class="ob-month-cell-top">
                                                        <span class="ob-month-day-num">{day.day()}</span>
                                                        {(day_conflict_peak >= 2).then(|| view! {
                                                            <span class="ob-day-conflict-tag">
                                                                {icon_alert(10)}
                                                                <span>{format!("{day_conflict_peak}×")}</span>
                                                            </span>
                                                        })}
                                                    </div>

                                                    {day_occs.into_iter().take(3).map(|occ| {
                                                        let ev_c = occ.event.clone();
                                                        let color = if occ.event.color.is_empty() {
                                                            occ.event.category.color().to_string()
                                                        } else {
                                                            occ.event.color.clone()
                                                        };
                                                        let style = format!(
                                                            "background:color-mix(in srgb, {color} 14%, var(--bg-surface));border-left-color:{color};"
                                                        );
                                                        let prefix = if is_all_day(&occ.event) {
                                                            "All day".to_string()
                                                        } else {
                                                            format_time_hm(occ.event.start_hour, occ.event.start_min)
                                                        };
                                                        view! {
                                                            <button
                                                                class="ob-month-pill"
                                                                style=style
                                                                on:click=move |ev| {
                                                                    ev.stop_propagation();
                                                                    open_edit_event(ev_c.clone());
                                                                }
                                                            >
                                                                <span style="opacity:0.75;margin-right:4px;">{prefix}</span>
                                                                <span>{occ.event.title.clone()}</span>
                                                            </button>
                                                        }
                                                    }).collect_view()}

                                                    {(overflow > 0).then(|| view! {
                                                        <button
                                                            class="ob-month-more"
                                                            on:click=move |ev| {
                                                                ev.stop_propagation();
                                                                set_date_and_sync(day);
                                                                view_mode.set(CalendarViewMode::Day);
                                                            }
                                                        >
                                                            {format!("+{overflow} more")}
                                                        </button>
                                                    })}
                                                </div>
                                            }
                                        }).collect_view()}
                                    </div>
                                </div>
                            }.into_any()
                        }
                    }}
                </section>
            </div>

            // ================================================================
            // Conflict Resolver & "Find Next Free Slot" Modal
            // ================================================================
            {move || resolver_open.get().then(|| {
                let clusters = visible_conflicts.get();
                let all_events = workspace.with(|ws| ws.events.clone());

                view! {
                    <div
                        class="br-modal-backdrop"
                        on:click=move |_| resolver_open.set(false)
                    >
                        <div
                            class="br-modal ob-editor-modal"
                            on:click=move |ev| ev.stop_propagation()
                        >
                            <div class="br-modal-header">
                                <div>
                                    <h2 class="br-modal-title">"Conflict Resolver"</h2>
                                    <div class="br-muted" style="font-size:12px;">
                                        "Move overlapping meetings to the next clean working slot or politely decline them."
                                    </div>
                                </div>
                                <button
                                    class="br-icon-btn"
                                    aria-label="Close"
                                    on:click=move |_| resolver_open.set(false)
                                >
                                    {icon_close()}
                                </button>
                            </div>

                            <div class="br-modal-body">
                                {if clusters.is_empty() {
                                    view! {
                                        <div class="br-empty-state" style="padding:28px 16px;">
                                            <div style="color:var(--success);">{icon_check_circle()}</div>
                                            <div style="font-weight:600;color:var(--text-primary);">"Zero conflicts remaining"</div>
                                            <div style="font-size:12.5px;">"Your calendar is now mathematically peaceful."</div>
                                        </div>
                                    }.into_any()
                                } else {
                                    clusters.into_iter().map(|cluster| {
                                        let humor = ctx.settings.with(|s| s.humor);
                                        let banner = conflict_banner_text(&cluster, humor);
                                        let evts = cluster.events.clone();
                                        let cluster_date = cluster.date;
                                        let all_evts_copy = all_events.clone();
                                        view! {
                                            <div style="display:flex;flex-direction:column;gap:8px;">
                                                <div style="font-size:12.5px;font-weight:600;color:var(--danger);">
                                                    {banner}
                                                </div>
                                                {evts.into_iter().map(|ev_item| {
                                                    let next_slot = find_next_free_slot(
                                                        &all_evts_copy,
                                                        &ev_item.id,
                                                        ev_item.duration_mins,
                                                        cluster_date,
                                                        event_start_mins(&ev_item),
                                                    );
                                                    let slot_lbl = next_slot.display_label();
                                                    let move_id = ev_item.id.clone();
                                                    let move_title = ev_item.title.clone();
                                                    let del_id = ev_item.id.clone();
                                                    let del_title = ev_item.title.clone();
                                                    let edit_copy = ev_item.clone();
                                                    let border_style = format!(
                                                        "border-left-color:{};",
                                                        if ev_item.color.is_empty() {
                                                            ev_item.category.color()
                                                        } else {
                                                            &ev_item.color
                                                        }
                                                    );
                                                    let loc_suffix = if ev_item.location.trim().is_empty() {
                                                        String::new()
                                                    } else {
                                                        format!(" · {}", ev_item.location)
                                                    };
                                                    view! {
                                                        <div class="ob-resolver-item" style=border_style>
                                                            <div style="min-width:0;flex:1;">
                                                                <div style="font-weight:600;font-size:13px;">{ev_item.title.clone()}</div>
                                                                <div class="br-muted" style="font-size:11.5px;">
                                                                    {format!("{}{}", format_time_range(&ev_item), loc_suffix)}
                                                                </div>
                                                            </div>
                                                            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                                                <button
                                                                    class="br-btn br-btn-primary br-btn-sm"
                                                                    on:click=move |_| {
                                                                        let id_c = move_id.clone();
                                                                        let new_d = format_date(next_slot.date);
                                                                        update_calendar(Box::new(move |ws| {
                                                                            if let Some(e) = ws.events.iter_mut().find(|e| e.id == id_c) {
                                                                                e.date = new_d;
                                                                                e.start_hour = next_slot.start_hour;
                                                                                e.start_min = next_slot.start_min;
                                                                            }
                                                                        }));
                                                                        ctx.toast_success(
                                                                            "Rescheduled cleanly",
                                                                            format!("Moved \"{move_title}\" to {}.", next_slot.display_label()),
                                                                            "Astral projection cancelled.",
                                                                        );
                                                                    }
                                                                >
                                                                    {format!("→ {slot_lbl}")}
                                                                </button>
                                                                <button
                                                                    class="br-btn br-btn-sm"
                                                                    on:click=move |_| {
                                                                        resolver_open.set(false);
                                                                        open_edit_event(edit_copy.clone());
                                                                    }
                                                                >
                                                                    "Edit"
                                                                </button>
                                                                <button
                                                                    class="br-btn br-btn-sm br-btn-danger"
                                                                    on:click=move |_| {
                                                                        let id_c = del_id.clone();
                                                                        update_calendar(Box::new(move |ws| {
                                                                            ws.events.retain(|e| e.id != id_c);
                                                                        }));
                                                                        ctx.toast_success(
                                                                            "Declined meeting",
                                                                            format!("Removed \"{del_title}\" from your schedule."),
                                                                            "Reclaimed focus time.",
                                                                        );
                                                                    }
                                                                >
                                                                    "Decline"
                                                                </button>
                                                            </div>
                                                        </div>
                                                    }
                                                }).collect_view()}
                                            </div>
                                        }
                                    }).collect_view().into_any()
                                }}
                            </div>
                        </div>
                    </div>
                }
            })}

            // ================================================================
            // Event Editor Modal (Create / Edit / Delete / Live Clash Check)
            // ================================================================
            {move || editor_open.get().then(|| {
                let is_editing = editor_draft.with(|d| d.editing_id.is_some());

                let save_event = move |_| {
                    let draft = editor_draft.get_untracked();
                    if draft.title.trim().is_empty() {
                        ctx.toast_error(&BoredError::invalid_input(
                            "Please enter an event title.",
                        ));
                        return;
                    }
                    let Some(parsed_date) = parse_date(&draft.date) else {
                        ctx.toast_error(&BoredError::invalid_input(
                            "Please pick a valid YYYY-MM-DD date.",
                        ));
                        return;
                    };

                    let ev_obj = draft.to_calendar_event();
                    let ev_title = ev_obj.title.clone();
                    let editing = draft.editing_id.is_some();
                    let date_iso = format_date(parsed_date);

                    update_calendar(Box::new(move |ws| {
                        ws.selected_date = date_iso;
                        if let Some(existing) = ws.events.iter_mut().find(|e| e.id == ev_obj.id) {
                            *existing = ev_obj;
                        } else {
                            ws.events.push(ev_obj);
                        }
                    }));

                    set_date_and_sync(parsed_date);
                    editor_open.set(false);
                    ctx.toast_success(
                        if editing { "Event updated" } else { "Event scheduled" },
                        format!("Saved \"{ev_title}\" on {}.", format_date(parsed_date)),
                        "",
                    );
                };

                let delete_event = move |_| {
                    if let Some(id) = editor_draft.with_untracked(|d| d.editing_id.clone()) {
                        let title = editor_draft.with_untracked(|d| d.title.clone());
                        update_calendar(Box::new(move |ws| {
                            ws.events.retain(|e| e.id != id);
                        }));
                        editor_open.set(false);
                        ctx.toast_success(
                            "Event deleted",
                            format!("Removed \"{title}\"."),
                            "",
                        );
                    }
                };

                let email_attendees = move |_| {
                    let ev_obj = editor_draft.get_untracked().to_calendar_event();
                    let range_str = format_time_range(&ev_obj);
                    editor_open.set(false);
                    ctx.dispatch(CrossAppEvent::ComposeEmail {
                        to: ev_obj.attendees,
                        subject: format!("Re: {} ({})", ev_obj.title, ev_obj.date),
                        body: format!(
                            "Hi all,\n\nQuick note ahead of \"{}\" ({}, {}):\n\n{}\n",
                            ev_obj.title,
                            ev_obj.date,
                            range_str,
                            ev_obj.notes
                        ),
                    });
                };

                let live_clashes = move || {
                    let cand = editor_draft.get().to_calendar_event();
                    let all = workspace.with(|ws| ws.events.clone());
                    find_direct_overlaps(&all, &cand)
                };

                view! {
                    <div
                        class="br-modal-backdrop"
                        on:click=move |_| editor_open.set(false)
                    >
                        <div
                            class="br-modal ob-editor-modal"
                            on:click=move |ev| ev.stop_propagation()
                        >
                            <div class="br-modal-header">
                                <h2 class="br-modal-title">
                                    {if is_editing { "Edit Event" } else { "New Event" }}
                                </h2>
                                <button
                                    class="br-icon-btn"
                                    aria-label="Close"
                                    on:click=move |_| editor_open.set(false)
                                >
                                    {icon_close()}
                                </button>
                            </div>

                            <div class="br-modal-body" style="gap:12px;">
                                {move || {
                                    let clashes = live_clashes();
                                    (!clashes.is_empty()).then(|| {
                                        let names: Vec<String> = clashes.iter().take(2).map(|c| c.title.clone()).collect();
                                        view! {
                                            <div class="ob-live-clash">
                                                <span style="display:inline-flex;align-items:center;gap:6px;">
                                                    <span class="ob-icon-inline" style="color:var(--warning);">{icon_alert(14)}</span>
                                                    <span>
                                                        <strong>"Conflict: "</strong>
                                                        {format!("overlaps with {}", names.join(" & "))}
                                                    </span>
                                                </span>
                                                <button
                                                    class="br-btn br-btn-sm"
                                                    on:click=move |_| {
                                                        let cand = editor_draft.get_untracked().to_calendar_event();
                                                        let start_d = parse_date(&cand.date).unwrap_or(today);
                                                        let all = workspace.with_untracked(|ws| ws.events.clone());
                                                        let slot = find_next_free_slot(
                                                            &all,
                                                            &cand.id,
                                                            cand.duration_mins,
                                                            start_d,
                                                            event_start_mins(&cand),
                                                        );
                                                        let end_m = ((slot.start_hour as u16) * 60
                                                            + (slot.start_min as u16)
                                                            + cand.duration_mins)
                                                            .min(23 * 60 + 55);
                                                        editor_draft.update(|d| {
                                                            d.date = format_date(slot.date);
                                                            d.all_day = false;
                                                            d.start_time = format_time_hm(slot.start_hour, slot.start_min);
                                                            d.end_time = format_time_hm((end_m / 60) as u8, (end_m % 60) as u8);
                                                        });
                                                    }
                                                >
                                                    "Find Next Free Slot"
                                                </button>
                                            </div>
                                        }
                                    })
                                }}

                                <div class="ob-field">
                                    <label class="ob-label">"Title"</label>
                                    <input
                                        class="br-input"
                                        type="text"
                                        placeholder="Event title"
                                        prop:value=move || editor_draft.with(|d| d.title.clone())
                                        on:input=move |ev| {
                                            let v = event_target_value(&ev);
                                            editor_draft.update(|d| d.title = v);
                                        }
                                    />
                                </div>

                                <div class="ob-form-grid-3">
                                    <div class="ob-field">
                                        <label class="ob-label">"Date"</label>
                                        <input
                                            class="br-input"
                                            type="date"
                                            prop:value=move || editor_draft.with(|d| d.date.clone())
                                            on:input=move |ev| {
                                                let v = event_target_value(&ev);
                                                editor_draft.update(|d| d.date = v);
                                            }
                                        />
                                    </div>
                                    <div class="ob-field">
                                        <label class="ob-label">"Start"</label>
                                        <input
                                            class="br-input"
                                            type="time"
                                            prop:disabled=move || editor_draft.with(|d| d.all_day)
                                            prop:value=move || editor_draft.with(|d| d.start_time.clone())
                                            on:input=move |ev| {
                                                let v = event_target_value(&ev);
                                                editor_draft.update(|d| d.start_time = v);
                                            }
                                        />
                                    </div>
                                    <div class="ob-field">
                                        <label class="ob-label">"End"</label>
                                        <input
                                            class="br-input"
                                            type="time"
                                            prop:disabled=move || editor_draft.with(|d| d.all_day)
                                            prop:value=move || editor_draft.with(|d| d.end_time.clone())
                                            on:input=move |ev| {
                                                let v = event_target_value(&ev);
                                                editor_draft.update(|d| d.end_time = v);
                                            }
                                        />
                                    </div>
                                </div>

                                <label style="display:inline-flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;">
                                    <input
                                        type="checkbox"
                                        prop:checked=move || editor_draft.with(|d| d.all_day)
                                        on:change=move |ev| {
                                            let checked = event_target_checked(&ev);
                                            editor_draft.update(|d| d.all_day = checked);
                                        }
                                    />
                                    <span>"All-day event"</span>
                                </label>

                                <div class="ob-form-grid-2">
                                    <div class="ob-field">
                                        <label class="ob-label">"Calendar"</label>
                                        <select
                                            class="br-select"
                                            prop:value=move || editor_draft.with(|d| cat_key(d.category).to_string())
                                            on:change=move |ev| {
                                                let val = event_target_value(&ev);
                                                if let Ok(idx) = val.parse::<u8>() {
                                                    editor_draft.update(|d| d.category = key_to_cat(idx));
                                                }
                                            }
                                        >
                                            {ALL_CATEGORIES.into_iter().map(|cat| view! {
                                                <option value=cat_key(cat).to_string()>{category_display_name(cat)}</option>
                                            }).collect_view()}
                                        </select>
                                    </div>

                                    <div class="ob-field">
                                        <label class="ob-label">"Repeat"</label>
                                        <select
                                            class="br-select"
                                            prop:value=move || editor_draft.with(|d| d.recurring.clone())
                                            on:change=move |ev| {
                                                let v = event_target_value(&ev);
                                                editor_draft.update(|d| d.recurring = v);
                                            }
                                        >
                                            <option value="">"Does not repeat"</option>
                                            <option value="Daily">"Daily"</option>
                                            <option value="Weekly">"Weekly"</option>
                                            <option value="Monthly">"Monthly"</option>
                                        </select>
                                    </div>
                                </div>

                                <div class="ob-form-grid-2">
                                    <div class="ob-field">
                                        <label class="ob-label">"Location"</label>
                                        <input
                                            class="br-input"
                                            type="text"
                                            placeholder="Room or video link"
                                            prop:value=move || editor_draft.with(|d| d.location.clone())
                                            on:input=move |ev| {
                                                let v = event_target_value(&ev);
                                                editor_draft.update(|d| d.location = v);
                                            }
                                        />
                                    </div>
                                    <div class="ob-field">
                                        <label class="ob-label">"Attendees"</label>
                                        <input
                                            class="br-input"
                                            type="text"
                                            placeholder="name@company.com, …"
                                            prop:value=move || editor_draft.with(|d| d.attendees_csv.clone())
                                            on:input=move |ev| {
                                                let v = event_target_value(&ev);
                                                editor_draft.update(|d| d.attendees_csv = v);
                                            }
                                        />
                                    </div>
                                </div>

                                <div class="ob-field">
                                    <label class="ob-label">"Notes"</label>
                                    <textarea
                                        class="br-textarea"
                                        style="min-height:88px;resize:vertical;"
                                        placeholder="Agenda or notes…"
                                        prop:value=move || editor_draft.with(|d| d.notes.clone())
                                        on:input=move |ev| {
                                            let v = event_target_value(&ev);
                                            editor_draft.update(|d| d.notes = v);
                                        }
                                    ></textarea>
                                </div>
                            </div>

                            <div class="ob-modal-footer">
                                <div style="display:flex;align-items:center;gap:6px;">
                                    {is_editing.then(|| view! {
                                        <button class="br-btn br-btn-danger br-btn-sm" on:click=delete_event>
                                            "Delete"
                                        </button>
                                    })}
                                    <button
                                        class="br-btn br-btn-ghost br-btn-sm"
                                        title="Compose email to attendees in ReplyAll"
                                        on:click=email_attendees
                                    >
                                        <span class="ob-icon-inline">{icon_mail()}</span>
                                        <span>"Email Attendees"</span>
                                    </button>
                                </div>

                                <div style="display:flex;align-items:center;gap:8px;">
                                    <button class="br-btn br-btn-sm" on:click=move |_| editor_open.set(false)>
                                        "Cancel"
                                    </button>
                                    <button class="br-btn br-btn-primary br-btn-sm" on:click=save_event>
                                        {if is_editing { "Save Changes" } else { "Create Event" }}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                }
            })}
        </div>
    }
}

#[allow(clippy::too_many_arguments)]
fn render_time_grid(
    days: Vec<NaiveDate>,
    is_week: bool,
    today: NaiveDate,
    selected_date: RwSignal<NaiveDate>,
    occurrences: Vec<crate::calendar::EventOccurrence>,
    conflicts: Vec<crate::conflicts::ConflictCluster>,
    (min_hour, max_hour): (u8, u8),
    on_select_day: impl Fn(NaiveDate) + Copy + 'static,
    on_create_at: impl Fn(NaiveDate, u8) + Copy + 'static,
    on_edit_event: impl Fn(CalendarEvent) + Copy + 'static,
) -> impl IntoView {
    let mode_cls = if is_week { "week" } else { "day" };
    let hours: Vec<u8> = (min_hour..=max_hour).collect();
    let grid_start_mins = (min_hour as i32) * 60;
    let total_height_px = (hours.len() as i32) * 60;

    let any_all_day = occurrences.iter().any(|o| is_all_day(&o.event));

    let now_local = chrono::Local::now();
    let now_mins = (now_local.hour() as i32) * 60 + (now_local.minute() as i32);
    let now_top_opt = if now_mins >= grid_start_mins && now_mins <= grid_start_mins + total_height_px {
        Some(now_mins - grid_start_mins)
    } else {
        None
    };

    let days_for_allday = days.clone();
    let occs_for_allday = occurrences.clone();
    let days_for_body = days.clone();
    let hours_for_gutter = hours.clone();

    view! {
        <div class="ob-grid-wrap">
            // Day Column Headers
            <div class=format!("ob-day-headers {mode_cls}")>
                <div class="ob-gutter-head">"LOCAL"</div>
                {days.into_iter().map(|day| {
                    let peak = conflicts
                        .iter()
                        .filter(|c| c.date == day)
                        .map(|c| c.peak_concurrency)
                        .max()
                        .unwrap_or(0);
                    let is_today = day == today;
                    let is_sel = selected_date.get_untracked() == day;
                    let mut cls = String::from("ob-day-col-head");
                    if is_today { cls.push_str(" today"); }
                    if is_sel { cls.push_str(" selected"); }
                    view! {
                        <div class=cls on:click=move |_| on_select_day(day)>
                            <span class="ob-day-dow">{weekday_short(day)}</span>
                            <span class="ob-day-num">{day.day()}</span>
                            {(peak >= 2).then(|| view! {
                                <span class="ob-day-conflict-tag">
                                    {icon_alert(10)}
                                    <span>{format!("{peak}×")}</span>
                                </span>
                            })}
                        </div>
                    }
                }).collect_view()}
            </div>

            // All-Day Event Strip (shown when any day in range has an all-day event)
            {any_all_day.then(|| view! {
                <div class=format!("ob-allday-row {mode_cls}")>
                    <div class="ob-allday-gutter">"All day"</div>
                    {days_for_allday.into_iter().map(|day| {
                        let day_all: Vec<_> = occs_for_allday
                            .iter()
                            .filter(|o| o.occurrence_date == day && is_all_day(&o.event))
                            .cloned()
                            .collect();
                        view! {
                            <div class="ob-allday-cell">
                                {day_all.into_iter().map(|occ| {
                                    let ev_c = occ.event.clone();
                                    let bg = if occ.event.color.is_empty() {
                                        occ.event.category.color().to_string()
                                    } else {
                                        occ.event.color.clone()
                                    };
                                    view! {
                                        <button
                                            class="ob-allday-pill"
                                            style=format!("background:{bg};")
                                            on:click=move |_| on_edit_event(ev_c.clone())
                                        >
                                            {occ.event.title.clone()}
                                        </button>
                                    }
                                }).collect_view()}
                            </div>
                        }
                    }).collect_view()}
                </div>
            })}

            // Scrollable Hourly Time Grid
            <div class="ob-time-scroll">
                <div class=format!("ob-time-grid {mode_cls}") style=format!("min-height:{total_height_px}px;")>
                    <div class="ob-time-gutter">
                        {hours_for_gutter.into_iter().map(|h| view! {
                            <div class="ob-hour-label">{format!("{h:02}:00")}</div>
                        }).collect_view()}
                    </div>

                    {days_for_body.into_iter().map(|day| {
                        let day_occs: Vec<_> = occurrences
                            .iter()
                            .filter(|o| o.occurrence_date == day)
                            .cloned()
                            .collect();
                        let positioned = layout_day_occurrences(&day_occs);
                        let is_today = day == today;
                        let col_cls = if is_today { "ob-day-column today-col" } else { "ob-day-column" };
                        let hours_col = hours.clone();

                        view! {
                            <div class=col_cls>
                                {hours_col.into_iter().map(|h| view! {
                                    <div
                                        class="ob-hour-slot"
                                        title=format!("Click to schedule on {} at {:02}:00", format_date(day), h)
                                        on:click=move |_| on_create_at(day, h)
                                    ></div>
                                }).collect_view()}

                                {(is_today).then(|| now_top_opt.map(|top| view! {
                                    <div class="ob-now-line" style=format!("top:{top}px;")>
                                        <div class="ob-now-dot"></div>
                                    </div>
                                })).flatten()}

                                {positioned.into_iter().map(|pos| {
                                    let ev_item = pos.occ.event.clone();
                                    let ev_click = ev_item.clone();
                                    let start_m = event_start_mins(&ev_item) as i32;
                                    let end_m = event_end_mins(&ev_item) as i32;
                                    let top_px = (start_m - grid_start_mins).max(0);
                                    let height_px = (end_m - start_m).max(26);
                                    let col_w = 100.0 / (pos.col_count.max(1) as f64);
                                    let left_pct = col_w * (pos.col_index as f64);
                                    let color = if ev_item.color.is_empty() {
                                        ev_item.category.color().to_string()
                                    } else {
                                        ev_item.color.clone()
                                    };
                                    let style = format!(
                                        "top:{top_px}px;height:{height_px}px;left:calc({left_pct:.3}% + 2px);width:calc({col_w:.3}% - 4px);border-color:color-mix(in srgb, {color} 22%, var(--border-subtle));border-left-color:{color};background:color-mix(in srgb, {color} 14%, var(--bg-surface));"
                                    );
                                    let is_narrow = is_week && pos.col_count >= 2;
                                    let is_short = height_px < 42;
                                    let is_tall = height_px >= 72 && !is_narrow;
                                    let mut card_cls = String::from("ob-event-card");
                                    if pos.overlap_count >= 2 {
                                        card_cls.push_str(" has-conflict");
                                    }
                                    if is_short {
                                        card_cls.push_str(" compact-short");
                                    } else if is_tall {
                                        card_cls.push_str(" tall-card");
                                    }
                                    if is_narrow {
                                        card_cls.push_str(" narrow-col");
                                    }
                                    let show_time = height_px >= 42;
                                    let show_loc = height_px >= 68 && !is_narrow && !ev_item.location.trim().is_empty();
                                    let show_notes = !is_week && height_px >= 76 && !ev_item.notes.trim().is_empty();
                                    let time_lbl = format_time_range(&ev_item);
                                    let display_time = if is_narrow {
                                        format_time_hm(ev_item.start_hour, ev_item.start_min)
                                    } else {
                                        time_lbl.clone()
                                    };
                                    let tooltip_title = if pos.overlap_count >= 2 {
                                        format!("{} ({}) — {}× conflict", ev_item.title, time_lbl, pos.overlap_count)
                                    } else {
                                        format!("{} ({})", ev_item.title, time_lbl)
                                    };
                                    let is_recurring = ev_item.recurring.is_some();

                                    view! {
                                        <button
                                            class=card_cls
                                            style=style
                                            title=tooltip_title
                                            on:click=move |ev| {
                                                ev.stop_propagation();
                                                on_edit_event(ev_click.clone());
                                            }
                                        >
                                            {(pos.overlap_count >= 2 && is_narrow).then(|| view! {
                                                <span class="ob-conflict-dot" title=format!("{}× conflict", pos.overlap_count)></span>
                                            })}
                                            <div class="ob-event-top">
                                                <span class="ob-event-title">
                                                    <span>{ev_item.title.clone()}</span>
                                                    {(is_recurring && !is_narrow).then(|| view! {
                                                        <span class="ob-icon-inline" style="opacity:0.65;">{icon_repeat()}</span>
                                                    })}
                                                </span>
                                                {(pos.overlap_count >= 2 && !is_narrow).then(|| view! {
                                                    <span class="ob-event-conflict-badge">{format!("{}×", pos.overlap_count)}</span>
                                                })}
                                            </div>
                                            {show_time.then(|| view! {
                                                <div class="ob-event-time">{display_time}</div>
                                            })}
                                            {show_loc.then(|| view! {
                                                <div class="ob-event-loc">{ev_item.location.clone()}</div>
                                            })}
                                            {show_notes.then(|| view! {
                                                <div class="ob-event-loc" style="margin-top:2px;opacity:0.85;">
                                                    {ev_item.notes.clone()}
                                                </div>
                                            })}
                                        </button>
                                    }
                                }).collect_view()}
                            </div>
                        }
                    }).collect_view()}
                </div>
            </div>
        </div>
    }
}

fn cat_key(cat: EventCategory) -> u8 {
    match cat {
        EventCategory::Meeting => 0,
        EventCategory::Focus => 1,
        EventCategory::MandatoryFun => 2,
        EventCategory::Personal => 3,
        EventCategory::Deadline => 4,
        EventCategory::Social => 5,
    }
}

fn key_to_cat(k: u8) -> EventCategory {
    match k {
        0 => EventCategory::Meeting,
        1 => EventCategory::Focus,
        2 => EventCategory::MandatoryFun,
        3 => EventCategory::Personal,
        4 => EventCategory::Deadline,
        _ => EventCategory::Social,
    }
}
