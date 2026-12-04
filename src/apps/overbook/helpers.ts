import {
  addDays,
  formatTimeMinutes,
  toDateKey,
  type CalendarEvent,
  type EventCategory,
  type RecurrenceRule,
} from '@/core';

// ---------------------------------------------------------------------------
// Categories & Timezones
// ---------------------------------------------------------------------------

export interface CategoryMeta {
  id: EventCategory;
  label: string;
  color: string;
  shortcut: string;
}

export const EVENT_CATEGORIES: readonly CategoryMeta[] = [
  { id: 'meeting', label: 'Work Meetings', color: '#3b82f6', shortcut: '1' },
  { id: 'focus', label: 'Deep Focus', color: '#10b981', shortcut: '2' },
  { id: 'deadline', label: 'Deadlines', color: '#ef4444', shortcut: '3' },
  { id: 'social', label: 'Social', color: '#f59e0b', shortcut: '4' },
  { id: 'personal', label: 'Personal', color: '#8b5cf6', shortcut: '5' },
  { id: 'mandatory_fun', label: 'Mandatory Fun', color: '#ec4899', shortcut: '6' },
];

export const CATEGORY_MAP: Readonly<Record<EventCategory, CategoryMeta>> = {
  meeting: EVENT_CATEGORIES[0],
  focus: EVENT_CATEGORIES[1],
  deadline: EVENT_CATEGORIES[2],
  social: EVENT_CATEGORIES[3],
  personal: EVENT_CATEGORIES[4],
  mandatory_fun: EVENT_CATEGORIES[5],
};

export interface TimezoneOption {
  iana: string;
  short: string;
  label: string;
}

export const TIMEZONE_OPTIONS: readonly TimezoneOption[] = [
  { iana: 'America/Los_Angeles', short: 'SFO', label: 'San Francisco (PT)' },
  { iana: 'America/New_York', short: 'NYC', label: 'New York (ET)' },
  { iana: 'America/Chicago', short: 'CHI', label: 'Chicago (CT)' },
  { iana: 'Europe/London', short: 'LON', label: 'London (GMT/BST)' },
  { iana: 'Europe/Berlin', short: 'BER', label: 'Berlin (CET)' },
  { iana: 'Asia/Tokyo', short: 'TYO', label: 'Tokyo (JST)' },
  { iana: 'Asia/Singapore', short: 'SIN', label: 'Singapore (SGT)' },
  { iana: 'Australia/Sydney', short: 'SYD', label: 'Sydney (AET)' },
  { iana: 'UTC', short: 'UTC', label: 'UTC' },
];

export function getTimezoneShort(iana: string): string {
  const known = TIMEZONE_OPTIONS.find((t) => t.iana === iana);
  if (known) return known.short;
  const parts = iana.split('/');
  return (parts[parts.length - 1] || iana).slice(0, 3).toUpperCase();
}

export function formatHourInTimezone(
  localHour: number,
  referenceDateKey: string,
  iana: string,
  timeFormat: '12h' | '24h',
): string {
  try {
    const dt = parseDateKey(referenceDateKey);
    dt.setHours(localHour, 0, 0, 0);
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: iana,
      hour: 'numeric',
      hour12: timeFormat === '12h',
    });
    const parts = fmt.formatToParts(dt);
    const hr = parts.find((p) => p.type === 'hour')?.value ?? '';
    const dp = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
    if (timeFormat === '24h') {
      return `${hr.padStart(2, '0')}:00`;
    }
    return `${hr}${dp.toLowerCase().slice(0, 1)}`;
  } catch {
    return `${localHour}`;
  }
}

export function getLocalTimezoneShort(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(
      new Date(),
    );
    return parts.find((p) => p.type === 'timeZoneName')?.value ?? 'LOCAL';
  } catch {
    return 'LOCAL';
  }
}

// ---------------------------------------------------------------------------
// Date Key Utilities (Local Timezone, Zero UTC Shift Bugs)
// ---------------------------------------------------------------------------

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function addDaysToKey(dateKey: string, delta: number): string {
  return toDateKey(addDays(parseDateKey(dateKey), delta));
}

export function startOfWeekKey(dateKey: string, weekStart: 'mon' | 'sun'): string {
  const dt = parseDateKey(dateKey);
  const dow = dt.getDay(); // 0 = Sun, 1 = Mon ... 6 = Sat
  const offset = weekStart === 'mon' ? (dow === 0 ? -6 : 1 - dow) : -dow;
  return toDateKey(addDays(dt, offset));
}

export function getWeekDateKeys(dateKey: string, weekStart: 'mon' | 'sun'): string[] {
  const start = startOfWeekKey(dateKey, weekStart);
  return Array.from({ length: 7 }, (_, i) => addDaysToKey(start, i));
}

export function getMonthGridDateKeys(year: number, monthIndex: number, weekStart: 'mon' | 'sun'): string[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const startKey = startOfWeekKey(toDateKey(firstOfMonth), weekStart);
  return Array.from({ length: 42 }, (_, i) => addDaysToKey(startKey, i));
}

export function formatShortDayLabel(dateKey: string): string {
  const dt = parseDateKey(dateKey);
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatPeriodTitle(
  view: 'day' | 'week' | 'month' | 'agenda',
  selectedDate: string,
  weekStart: 'mon' | 'sun',
): string {
  const dt = parseDateKey(selectedDate);
  if (view === 'day') {
    return dt.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  if (view === 'month') {
    return dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }
  if (view === 'agenda') {
    const end = addDays(dt, 13);
    return `${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  }
  const week = getWeekDateKeys(selectedDate, weekStart);
  const first = parseDateKey(week[0]);
  const last = parseDateKey(week[6]);
  const sameMonth = first.getMonth() === last.getMonth();
  if (sameMonth) {
    return `${first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${last.getDate()}, ${last.getFullYear()}`;
  }
  return `${first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${last.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

export function formatDurationCompact(minutes: number): string {
  const m = Math.max(15, Math.round(minutes));
  const hrs = Math.floor(m / 60);
  const rem = m % 60;
  if (hrs === 0) return `${rem}m`;
  if (rem === 0) return `${hrs}h`;
  return `${hrs}h ${rem}m`;
}

export function formatTimeRange(
  startMinutes: number,
  durationMinutes: number,
  timeFormat: '12h' | '24h',
): string {
  const start = formatTimeMinutes(startMinutes, timeFormat);
  const end = formatTimeMinutes(Math.min(1439, startMinutes + durationMinutes), timeFormat);
  return `${start} – ${end}`;
}

export function minutesToTimeInput(minutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.floor(minutes)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function timeInputToMinutes(val: string, fallback = 540): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(val.trim());
  if (!m) return fallback;
  const hh = Math.min(23, Math.max(0, Number(m[1])));
  const mm = Math.min(59, Math.max(0, Number(m[2])));
  return hh * 60 + mm;
}

// ---------------------------------------------------------------------------
// Full Recurrence Expansion (daily, weekdays, weekly, biweekly, monthly, yearly + until/count/exdates)
// ---------------------------------------------------------------------------

export interface EventOccurrence {
  key: string;
  event: CalendarEvent;
  occurrenceDate: string;
  startMinutes: number;
  endMinutes: number;
  isRecurringInstance: boolean;
}

function advanceRecurrenceDate(anchor: Date, current: Date, rule: RecurrenceRule): Date {
  switch (rule) {
    case 'daily':
      return addDays(current, 1);
    case 'weekdays': {
      let next = addDays(current, 1);
      while (next.getDay() === 0 || next.getDay() === 6) {
        next = addDays(next, 1);
      }
      return next;
    }
    case 'weekly':
      return addDays(current, 7);
    case 'biweekly':
      return addDays(current, 14);
    case 'monthly': {
      const targetDay = anchor.getDate();
      const nextMonth = new Date(current.getFullYear(), current.getMonth() + 1, 1);
      const lastDayOfMonth = new Date(nextMonth.getFullYear(), nextMonth.getMonth() + 1, 0).getDate();
      return new Date(nextMonth.getFullYear(), nextMonth.getMonth(), Math.min(targetDay, lastDayOfMonth));
    }
    case 'yearly': {
      const targetDay = anchor.getDate();
      const targetMonth = anchor.getMonth();
      const nextYear = current.getFullYear() + 1;
      const lastDay = new Date(nextYear, targetMonth + 1, 0).getDate();
      return new Date(nextYear, targetMonth, Math.min(targetDay, lastDay));
    }
  }
}

export function expandOccurrencesForRange(
  events: readonly CalendarEvent[],
  rangeStartKey: string,
  rangeEndKey: string,
): EventOccurrence[] {
  const out: EventOccurrence[] = [];

  for (const ev of events) {
    const startMins = ev.allDay ? 0 : Math.max(0, Math.min(1425, ev.startMinutes));
    const endMins = ev.allDay ? 1440 : Math.min(1440, startMins + Math.max(15, ev.durationMinutes));

    if (!ev.recurrence) {
      if (ev.date >= rangeStartKey && ev.date <= rangeEndKey) {
        out.push({
          key: `${ev.id}::${ev.date}`,
          event: ev,
          occurrenceDate: ev.date,
          startMinutes: startMins,
          endMinutes: endMins,
          isRecurringInstance: false,
        });
      }
      continue;
    }

    const { rule, until, count, exdates } = ev.recurrence;
    const exSet = new Set(exdates ?? []);
    const anchor = parseDateKey(ev.date);
    const effectiveEndKey = until && until < rangeEndKey ? until : rangeEndKey;
    if (ev.date > effectiveEndKey) continue;

    let cursor = new Date(anchor.getTime());
    // If rule is weekdays and anchor is on a weekend, start on next Monday
    if (rule === 'weekdays' && (cursor.getDay() === 0 || cursor.getDay() === 6)) {
      cursor = advanceRecurrenceDate(anchor, cursor, 'weekdays');
    }

    let produced = 0;
    const MAX_GUARD = 730;
    let guard = 0;

    while (guard++ < MAX_GUARD) {
      const key = toDateKey(cursor);
      if (key > effectiveEndKey) break;
      if (count && produced >= count) break;

      produced++;
      if (key >= rangeStartKey && !exSet.has(key)) {
        out.push({
          key: `${ev.id}::${key}`,
          event: ev,
          occurrenceDate: key,
          startMinutes: startMins,
          endMinutes: endMins,
          isRecurringInstance: key !== ev.date,
        });
      }

      cursor = advanceRecurrenceDate(anchor, cursor, rule);
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Sweep-Line Overlap Layout Engine & Conflict Clusters
// ---------------------------------------------------------------------------

export interface PositionedOccurrence extends EventOccurrence {
  colIndex: number;
  colCount: number;
  peakConcurrency: number;
}

export interface ConflictCluster {
  id: string;
  dateKey: string;
  peakConcurrency: number;
  startMinutes: number;
  endMinutes: number;
  occurrences: EventOccurrence[];
}

function computePeakConcurrency(group: readonly EventOccurrence[]): number {
  const points: { t: number; delta: number }[] = [];
  for (const occ of group) {
    points.push({ t: occ.startMinutes, delta: 1 });
    points.push({ t: occ.endMinutes, delta: -1 });
  }
  points.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.delta - b.delta));
  let cur = 0;
  let peak = 0;
  for (const p of points) {
    cur += p.delta;
    if (cur > peak) peak = cur;
  }
  return peak;
}

export function layoutDayOccurrences(occurrences: readonly EventOccurrence[]): {
  allDay: EventOccurrence[];
  positioned: PositionedOccurrence[];
  conflicts: ConflictCluster[];
} {
  const allDay = occurrences.filter((o) => o.event.allDay);
  const timed = occurrences
    .filter((o) => !o.event.allDay)
    .sort((a, b) => {
      if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
      const durDiff = (b.endMinutes - b.startMinutes) - (a.endMinutes - a.startMinutes);
      if (durDiff !== 0) return durDiff;
      return a.event.title.localeCompare(b.event.title);
    });

  // Partition into connected overlap clusters
  const clusters: EventOccurrence[][] = [];
  let activeCluster: EventOccurrence[] = [];
  let clusterEnd = -1;

  for (const occ of timed) {
    if (activeCluster.length === 0) {
      activeCluster = [occ];
      clusterEnd = occ.endMinutes;
    } else if (occ.startMinutes < clusterEnd) {
      activeCluster.push(occ);
      clusterEnd = Math.max(clusterEnd, occ.endMinutes);
    } else {
      clusters.push(activeCluster);
      activeCluster = [occ];
      clusterEnd = occ.endMinutes;
    }
  }
  if (activeCluster.length > 0) clusters.push(activeCluster);

  const positioned: PositionedOccurrence[] = [];
  const conflicts: ConflictCluster[] = [];

  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const assignments: { occ: EventOccurrence; colIndex: number }[] = [];

    for (const occ of cluster) {
      let placed = -1;
      for (let c = 0; c < colEnds.length; c++) {
        if (colEnds[c] <= occ.startMinutes) {
          placed = c;
          colEnds[c] = occ.endMinutes;
          break;
        }
      }
      if (placed === -1) {
        placed = colEnds.length;
        colEnds.push(occ.endMinutes);
      }
      assignments.push({ occ, colIndex: placed });
    }

    const colCount = Math.max(1, colEnds.length);
    const peak = computePeakConcurrency(cluster);

    for (const { occ, colIndex } of assignments) {
      positioned.push({
        ...occ,
        colIndex,
        colCount,
        peakConcurrency: peak,
      });
    }

    if (peak >= 2) {
      const minStart = Math.min(...cluster.map((c) => c.startMinutes));
      const maxEnd = Math.max(...cluster.map((c) => c.endMinutes));
      conflicts.push({
        id: `${cluster[0].occurrenceDate}_${minStart}`,
        dateKey: cluster[0].occurrenceDate,
        peakConcurrency: peak,
        startMinutes: minStart,
        endMinutes: maxEnd,
        occurrences: cluster,
      });
    }
  }

  return { allDay, positioned, conflicts };
}

export function detectConflictsInRange(occurrences: readonly EventOccurrence[]): ConflictCluster[] {
  const byDay = new Map<string, EventOccurrence[]>();
  for (const occ of occurrences) {
    const arr = byDay.get(occ.occurrenceDate) ?? [];
    arr.push(occ);
    byDay.set(occ.occurrenceDate, arr);
  }

  const all: ConflictCluster[] = [];
  for (const dayOccs of byDay.values()) {
    const { conflicts } = layoutDayOccurrences(dayOccs);
    all.push(...conflicts);
  }

  return all.sort((a, b) => {
    if (b.peakConcurrency !== a.peakConcurrency) return b.peakConcurrency - a.peakConcurrency;
    if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
    return a.startMinutes - b.startMinutes;
  });
}

// ---------------------------------------------------------------------------
// Smart Free Slot Finder & Protect Focus Time
// ---------------------------------------------------------------------------

export interface SuggestedSlot {
  date: string;
  startMinutes: number;
  label: string;
}

export function findNextFreeSlot(
  allEvents: readonly CalendarEvent[],
  excludeEventId: string | null,
  durationMinutes: number,
  fromDateKey: string,
  timeFormat: '12h' | '24h' = '12h',
): SuggestedSlot | null {
  const dur = Math.max(15, Math.round(durationMinutes / 15) * 15);
  const horizonEnd = addDaysToKey(fromDateKey, 14);
  const filtered = excludeEventId
    ? allEvents.filter((e) => e.id !== excludeEventId)
    : allEvents;
  const occs = expandOccurrencesForRange(filtered, fromDateKey, horizonEnd).filter(
    (o) => !o.event.allDay,
  );

  const byDay = new Map<string, EventOccurrence[]>();
  for (const o of occs) {
    const list = byDay.get(o.occurrenceDate) ?? [];
    list.push(o);
    byDay.set(o.occurrenceDate, list);
  }

  for (let d = 0; d <= 14; d++) {
    const key = addDaysToKey(fromDateKey, d);
    const dt = parseDateKey(key);
    const dow = dt.getDay();
    if (d > 0 && (dow === 0 || dow === 6)) continue; // prefer weekdays

    const dayOccs = byDay.get(key) ?? [];
    for (let start = 9 * 60; start + dur <= 18 * 60; start += 15) {
      const end = start + dur;
      const collides = dayOccs.some((o) => o.startMinutes < end && o.endMinutes > start);
      if (!collides) {
        return {
          date: key,
          startMinutes: start,
          label: `${formatShortDayLabel(key)} · ${formatTimeMinutes(start, timeFormat)}`,
        };
      }
    }
  }

  return null;
}

export interface WeeklyLoadMetrics {
  meetingHours: number;
  focusHours: number;
  otherHours: number;
  meetingDensityPct: number;
  conflictCount: number;
}

export function computeWeeklyLoad(occurrences: readonly EventOccurrence[]): WeeklyLoadMetrics {
  let meetingMins = 0;
  let focusMins = 0;
  let otherMins = 0;

  for (const occ of occurrences) {
    if (occ.event.allDay) continue;
    const mins = occ.endMinutes - occ.startMinutes;
    if (occ.event.category === 'focus') {
      focusMins += mins;
    } else if (
      occ.event.category === 'meeting' ||
      occ.event.category === 'mandatory_fun' ||
      occ.event.category === 'deadline'
    ) {
      meetingMins += mins;
    } else {
      otherMins += mins;
    }
  }

  const meetingHours = Math.round((meetingMins / 60) * 10) / 10;
  const focusHours = Math.round((focusMins / 60) * 10) / 10;
  const otherHours = Math.round((otherMins / 60) * 10) / 10;
  const meetingDensityPct = Math.min(100, Math.round((meetingMins / (40 * 60)) * 100));
  const conflictCount = detectConflictsInRange(occurrences).length;

  return { meetingHours, focusHours, otherHours, meetingDensityPct, conflictCount };
}

export function computeProtectFocusSlots(
  allEvents: readonly CalendarEvent[],
  weekDateKeys: readonly string[],
  maxBlocks = 2,
  preferredDurationMins = 90,
): { date: string; startMinutes: number; durationMinutes: number }[] {
  if (weekDateKeys.length === 0) return [];
  const startKey = weekDateKeys[0];
  const endKey = weekDateKeys[weekDateKeys.length - 1];
  const occs = expandOccurrencesForRange(allEvents, startKey, endKey).filter((o) => !o.event.allDay);

  const candidates: { date: string; startMinutes: number; durationMinutes: number; gapSize: number }[] = [];

  for (const key of weekDateKeys) {
    const dow = parseDateKey(key).getDay();
    if (dow === 0 || dow === 6) continue;

    // Skip days that already have >= 90m of deep focus
    const dayOccs = occs
      .filter((o) => o.occurrenceDate === key)
      .sort((a, b) => a.startMinutes - b.startMinutes);
    const existingFocus = dayOccs
      .filter((o) => o.event.category === 'focus')
      .reduce((sum, o) => sum + (o.endMinutes - o.startMinutes), 0);
    if (existingFocus >= 90) continue;

    // Merge busy intervals within 09:00..17:30
    const WORK_START = 9 * 60;
    const WORK_END = 17 * 60 + 30;
    const busy: [number, number][] = [];
    for (const o of dayOccs) {
      const s = Math.max(WORK_START, o.startMinutes);
      const e = Math.min(WORK_END, o.endMinutes);
      if (e <= s) continue;
      if (busy.length > 0 && s <= busy[busy.length - 1][1]) {
        busy[busy.length - 1][1] = Math.max(busy[busy.length - 1][1], e);
      } else {
        busy.push([s, e]);
      }
    }

    let cursor = WORK_START;
    let bestGap: { start: number; size: number } | null = null;
    for (const [bs, be] of busy) {
      if (bs - cursor >= 60 && (!bestGap || bs - cursor > bestGap.size)) {
        bestGap = { start: cursor, size: bs - cursor };
      }
      cursor = Math.max(cursor, be);
    }
    if (WORK_END - cursor >= 60 && (!bestGap || WORK_END - cursor > bestGap.size)) {
      bestGap = { start: cursor, size: WORK_END - cursor };
    }

    if (bestGap) {
      const dur = Math.min(preferredDurationMins, Math.floor(bestGap.size / 15) * 15);
      if (dur >= 60) {
        candidates.push({
          date: key,
          startMinutes: bestGap.start,
          durationMinutes: dur,
          gapSize: bestGap.size,
        });
      }
    }
  }

  return candidates
    .sort((a, b) => b.gapSize - a.gapSize)
    .slice(0, maxBlocks)
    .map(({ date, startMinutes, durationMinutes }) => ({
      date,
      startMinutes,
      durationMinutes,
    }));
}

// ---------------------------------------------------------------------------
// Availability Snippet Generator
// ---------------------------------------------------------------------------

export function buildAvailabilitySnippet(
  allEvents: readonly CalendarEvent[],
  weekDateKeys: readonly string[],
  timeFormat: '12h' | '24h',
): string {
  if (weekDateKeys.length === 0) return '';
  const occs = expandOccurrencesForRange(
    allEvents,
    weekDateKeys[0],
    weekDateKeys[weekDateKeys.length - 1],
  ).filter((o) => !o.event.allDay);

  const lines: string[] = [`Availability (${getLocalTimezoneShort()}):`];

  for (const key of weekDateKeys) {
    const dt = parseDateKey(key);
    const dow = dt.getDay();
    if (dow === 0 || dow === 6) continue;

    const WORK_START = 9 * 60;
    const WORK_END = 17 * 60;
    const dayOccs = occs
      .filter((o) => o.occurrenceDate === key)
      .sort((a, b) => a.startMinutes - b.startMinutes);

    const busy: [number, number][] = [];
    for (const o of dayOccs) {
      const s = Math.max(WORK_START, o.startMinutes);
      const e = Math.min(WORK_END, o.endMinutes);
      if (e <= s) continue;
      if (busy.length > 0 && s <= busy[busy.length - 1][1]) {
        busy[busy.length - 1][1] = Math.max(busy[busy.length - 1][1], e);
      } else {
        busy.push([s, e]);
      }
    }

    const freeSlots: string[] = [];
    let cursor = WORK_START;
    for (const [bs, be] of busy) {
      if (bs - cursor >= 30) {
        freeSlots.push(
          `${formatTimeMinutes(cursor, timeFormat)}–${formatTimeMinutes(bs, timeFormat)}`,
        );
      }
      cursor = Math.max(cursor, be);
    }
    if (WORK_END - cursor >= 30) {
      freeSlots.push(
        `${formatTimeMinutes(cursor, timeFormat)}–${formatTimeMinutes(WORK_END, timeFormat)}`,
      );
    }

    if (freeSlots.length > 0) {
      lines.push(`• ${formatShortDayLabel(key)}: ${freeSlots.join(', ')}`);
    }
  }

  return lines.length === 1 ? 'No open weekday slots found in this range.' : lines.join('\n');
}

// ---------------------------------------------------------------------------
// Natural Language Quick-Create Event Parser
// ---------------------------------------------------------------------------

export interface ParsedNaturalEvent {
  title: string;
  date: string;
  startMinutes: number;
  durationMinutes: number;
  category: EventCategory;
  attendees: { email: string; name?: string; rsvp: 'pending' }[];
  matchedChips: string[];
}

const KNOWN_DIRECTORY: readonly { name: string; email: string }[] = [
  { name: 'Morgan Chen', email: 'morgan.chen@boredroom.local' },
  { name: 'Priya Kapoor', email: 'priya.kapoor@boredroom.local' },
  { name: 'Alex Mercer', email: 'alex.mercer@boredroom.local' },
  { name: 'Samira Patel', email: 'samira.patel@boredroom.local' },
  { name: 'Chadwick Sterling', email: 'chadwick.sterling@boredroom.local' },
  { name: 'Jordan Rivera', email: 'jordan.rivera@boredroom.local' },
  { name: 'Derek Vance', email: 'derek.vance@boredroom.local' },
];

const NLP_DAYS: [RegExp, number][] = [
  [/\b(?:sun(?:day)?)\b/i, 0],
  [/\b(?:mon(?:day)?)\b/i, 1],
  [/\b(?:tue(?:s(?:day)?)?)\b/i, 2],
  [/\b(?:wed(?:nesday)?)\b/i, 3],
  [/\b(?:thu(?:rs(?:day)?)?)\b/i, 4],
  [/\b(?:fri(?:day)?)\b/i, 5],
  [/\b(?:sat(?:urday)?)\b/i, 6],
];

export function parseNaturalLanguageEvent(
  rawInput: string,
  fallbackDate: string,
  fallbackStartMinutes: number,
  fallbackDuration: number,
  timeFormat: '12h' | '24h' = '12h',
): ParsedNaturalEvent {
  let working = rawInput.trim();
  let date = fallbackDate;
  let startMinutes = fallbackStartMinutes;
  let durationMinutes = fallbackDuration;
  const matchedChips: string[] = [];

  // 1. Duration (e.g., "45m", "1.5h", "1h 30m", "30 min")
  const hrMinMatch = /\b(\d+)\s*h(?:ours?|rs?)?\s*(\d{1,2})\s*m(?:in(?:ute)?s?)?\b/i.exec(working);
  const minMatch = /\b(\d{2,3})\s*(?:min(?:ute)?s?|m)\b/i.exec(working);
  const hrMatch = /\b(\d(?:\.\d)?)\s*(?:hours?|hrs?|h)\b/i.exec(working);

  if (hrMinMatch) {
    durationMinutes = Math.min(480, Math.max(15, Number(hrMinMatch[1]) * 60 + Number(hrMinMatch[2])));
    working = working.replace(hrMinMatch[0], ' ');
    matchedChips.push(formatDurationCompact(durationMinutes));
  } else if (minMatch) {
    const mins = Number(minMatch[1]);
    if (mins >= 15 && mins <= 480) {
      durationMinutes = Math.round(mins / 15) * 15;
      working = working.replace(minMatch[0], ' ');
      matchedChips.push(formatDurationCompact(durationMinutes));
    }
  } else if (hrMatch) {
    const mins = Math.round(Number(hrMatch[1]) * 60);
    if (mins >= 15 && mins <= 480) {
      durationMinutes = Math.round(mins / 15) * 15;
      working = working.replace(hrMatch[0], ' ');
      matchedChips.push(formatDurationCompact(durationMinutes));
    }
  }

  // 2. Time ("2pm", "2:30 pm", "14:15", "at 10am", "noon")
  const time12 = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(working);
  const time24 = /\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/i.exec(working);
  if (time12) {
    let h = Number(time12[1]);
    const m = Number(time12[2] ?? '0');
    const mer = time12[3].toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    startMinutes = Math.min(23 * 60 + 45, h * 60 + Math.round(m / 15) * 15);
    working = working.replace(time12[0], ' ');
    matchedChips.push(formatTimeMinutes(startMinutes, timeFormat));
  } else if (time24) {
    const h = Number(time24[1]);
    const m = Number(time24[2]);
    startMinutes = Math.min(23 * 60 + 45, h * 60 + Math.round(m / 15) * 15);
    working = working.replace(time24[0], ' ');
    matchedChips.push(formatTimeMinutes(startMinutes, timeFormat));
  } else if (/\bnoon\b/i.test(working)) {
    startMinutes = 12 * 60;
    working = working.replace(/\b(?:at\s+)?noon\b/i, ' ');
    matchedChips.push(formatTimeMinutes(startMinutes, timeFormat));
  }

  // 3. Date ("today", "tomorrow", "Thu", "Friday")
  const todayKey = toDateKey(new Date());
  if (/\btoday\b/i.test(working)) {
    date = todayKey;
    working = working.replace(/\btoday\b/i, ' ');
    matchedChips.push('Today');
  } else if (/\btomorrow\b/i.test(working)) {
    date = addDaysToKey(todayKey, 1);
    working = working.replace(/\btomorrow\b/i, ' ');
    matchedChips.push('Tomorrow');
  } else {
    for (const [re, dow] of NLP_DAYS) {
      const m = re.exec(working);
      if (m) {
        const ref = parseDateKey(fallbackDate);
        const refDow = ref.getDay();
        // Anchor within same week if possible, else next occurrence
        let delta = dow - refDow;
        if (delta < 0) delta += 7;
        date = toDateKey(addDays(ref, delta));
        working = working.replace(m[0], ' ');
        matchedChips.push(formatShortDayLabel(date));
        break;
      }
    }
  }

  // 4. Attendee extraction ("with Morgan") — run against `working` after date/time tokens are stripped
  const attendees: { email: string; name?: string; rsvp: 'pending' }[] = [];
  const withMatch = /\bwith\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i.exec(working);
  if (withMatch) {
    const query = withMatch[1].trim().toLowerCase();
    const known = KNOWN_DIRECTORY.find(
      (c) => c.name.toLowerCase().includes(query) || c.email.toLowerCase().startsWith(query),
    );
    if (known) {
      attendees.push({ email: known.email, name: known.name, rsvp: 'pending' });
      matchedChips.push(known.name);
    } else if (query.length >= 2) {
      const cap = withMatch[1].trim();
      attendees.push({
        email: `${query.replace(/\s+/g, '.')}@boredroom.local`,
        name: cap,
        rsvp: 'pending',
      });
      matchedChips.push(cap);
    }
  }

  // 5. Category inference
  const lowAll = rawInput.toLowerCase();
  let category: EventCategory = 'meeting';
  if (/\b(focus|deep work|heads down|coding|writing)\b/.test(lowAll)) category = 'focus';
  else if (/\b(deadline|launch|due|ship|audit)\b/.test(lowAll)) category = 'deadline';
  else if (/\b(lunch|coffee|dinner|drinks|happy hour|social|bagels)\b/.test(lowAll)) category = 'social';
  else if (/\b(mandatory|morale|icebreaker|fun committee)\b/.test(lowAll)) category = 'mandatory_fun';
  else if (/\b(dentist|gym|personal|errand|walk)\b/.test(lowAll)) category = 'personal';

  const cleanTitle = working.replace(/\s+/g, ' ').replace(/\s+at\s*$/i, '').trim() || rawInput.trim();

  return {
    title: cleanTitle,
    date,
    startMinutes,
    durationMinutes,
    category,
    attendees,
    matchedChips,
  };
}

// ---------------------------------------------------------------------------
// Signature "Could This Be an Email?" Heuristic
// ---------------------------------------------------------------------------

export function isCouldBeEmailCandidate(ev: CalendarEvent): boolean {
  if (ev.category !== 'meeting' && ev.category !== 'mandatory_fun') return false;
  return !ev.notes.trim() || ev.durationMinutes <= 15;
}
