import type { CalendarEvent, EventCategory, RecurrenceRule } from '@/core/models';
import { addDays, toDateKey, uid } from '@/core/utils';

const CATEGORY_COLORS: Record<EventCategory, string> = {
  meeting: '#0284C7',
  focus: '#1D9A6C',
  deadline: '#D93025',
  social: '#D97706',
  personal: '#7C3AED',
  mandatory_fun: '#BE185D',
};

// ---------------------------------------------------------------------------
// RFC 5545 .ics Serializer
// ---------------------------------------------------------------------------

export function serializeEventsToIcs(
  events: readonly CalendarEvent[],
  calendarName = 'Boredroom Overbook',
): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Boredroom//Overbook 2.0//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(calendarName)}`,
  ];

  const dtStamp = formatUtcStamp(new Date());

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.id}@boredroom.local`);
    lines.push(`DTSTAMP:${dtStamp}`);

    const compactDate = ev.date.replace(/-/g, '');
    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate}`);
      const baseDate = parseLocalDateKey(ev.date);
      const daysSpan = Math.max(1, Math.ceil((ev.durationMinutes || 1440) / 1440));
      const endDate = addDays(baseDate, daysSpan);
      lines.push(`DTEND;VALUE=DATE:${toDateKey(endDate).replace(/-/g, '')}`);
    } else {
      const startDt = dateMinutesToLocalDate(ev.date, ev.startMinutes);
      const endDt = new Date(startDt.getTime() + Math.max(15, ev.durationMinutes) * 60_000);
      lines.push(`DTSTART:${formatUtcStamp(startDt)}`);
      lines.push(`DTEND:${formatUtcStamp(endDt)}`);
    }

    lines.push(`SUMMARY:${icsEscape(ev.title)}`);
    if (ev.location) lines.push(`LOCATION:${icsEscape(ev.location)}`);
    if (ev.notes) lines.push(`DESCRIPTION:${icsEscape(ev.notes)}`);
    if (ev.conferenceUrl) lines.push(`URL:${ev.conferenceUrl}`);
    lines.push(`CATEGORIES:${ev.category.toUpperCase()}`);
    if (ev.color) lines.push(`X-BOREDROOM-COLOR:${ev.color}`);

    if (ev.recurrence) {
      lines.push(`RRULE:${buildRRule(ev.recurrence)}`);
      if (ev.recurrence.exdates && ev.recurrence.exdates.length > 0) {
        const ex = ev.recurrence.exdates
          .map((d) => d.replace(/-/g, ''))
          .filter((d) => /^\d{8}$/.test(d));
        if (ex.length > 0) {
          lines.push(`EXDATE;VALUE=DATE:${ex.join(',')}`);
        }
      }
    }

    for (const att of ev.attendees) {
      const partstat =
        att.rsvp === 'accepted'
          ? 'ACCEPTED'
          : att.rsvp === 'tentative'
            ? 'TENTATIVE'
            : att.rsvp === 'declined'
              ? 'DECLINED'
              : 'NEEDS-ACTION';
      const cnPart = att.name ? `;CN=${icsEscapeParam(att.name)}` : '';
      lines.push(`ATTENDEE${cnPart};PARTSTAT=${partstat}:mailto:${att.email}`);
    }

    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

function buildRRule(rec: NonNullable<CalendarEvent['recurrence']>): string {
  const parts: string[] = [];
  switch (rec.rule) {
    case 'daily':
      parts.push('FREQ=DAILY');
      break;
    case 'weekdays':
      parts.push('FREQ=WEEKLY', 'BYDAY=MO,TU,WE,TH,FR');
      break;
    case 'weekly':
      parts.push('FREQ=WEEKLY');
      break;
    case 'biweekly':
      parts.push('FREQ=WEEKLY', 'INTERVAL=2');
      break;
    case 'monthly':
      parts.push('FREQ=MONTHLY');
      break;
    case 'yearly':
      parts.push('FREQ=YEARLY');
      break;
  }
  if (rec.until) {
    const compact = rec.until.replace(/-/g, '');
    if (/^\d{8}$/.test(compact)) parts.push(`UNTIL=${compact}T235959Z`);
  } else if (rec.count && rec.count > 0) {
    parts.push(`COUNT=${Math.trunc(rec.count)}`);
  }
  return parts.join(';');
}

// ---------------------------------------------------------------------------
// RFC 5545 .ics Parser
// ---------------------------------------------------------------------------

export function parseIcsToEvents(rawIcs: string): CalendarEvent[] {
  // Unfold RFC 5545 continuation lines (CRLF/LF followed by space or tab)
  const unfolded = rawIcs.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const lines = unfolded.split('\n');

  const events: CalendarEvent[] = [];
  let inEvent = false;
  let props: { name: string; params: Record<string, string>; value: string }[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VEVENT') {
      inEvent = true;
      props = [];
      continue;
    }
    if (upper === 'END:VEVENT') {
      if (inEvent) {
        const parsed = buildEventFromProps(props);
        if (parsed) events.push(parsed);
      }
      inEvent = false;
      props = [];
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = findUnquotedColon(line);
    if (colonIdx === -1) continue;
    const head = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);
    const [rawName, ...paramParts] = head.split(';');
    const params: Record<string, string> = {};
    for (const part of paramParts) {
      const eq = part.indexOf('=');
      if (eq !== -1) {
        const pk = part.slice(0, eq).trim().toUpperCase();
        const pv = part.slice(eq + 1).trim().replace(/^"|"$/g, '');
        params[pk] = pv;
      }
    }
    props.push({ name: rawName.trim().toUpperCase(), params, value });
  }

  return events;
}

function buildEventFromProps(
  props: { name: string; params: Record<string, string>; value: string }[],
): CalendarEvent | null {
  const get = (name: string) => props.find((p) => p.name === name);
  const dtStartProp = get('DTSTART');
  if (!dtStartProp) return null;

  const startInfo = parseIcsDateTime(dtStartProp.value, dtStartProp.params);
  if (!startInfo) return null;

  const dtEndProp = get('DTEND');
  const endInfo = dtEndProp ? parseIcsDateTime(dtEndProp.value, dtEndProp.params) : null;

  let durationMinutes = startInfo.allDay ? 1440 : 60;
  if (endInfo) {
    if (startInfo.allDay && endInfo.allDay) {
      const diffDays = Math.max(
        1,
        Math.round((endInfo.dateObj.getTime() - startInfo.dateObj.getTime()) / 86_400_000),
      );
      durationMinutes = diffDays * 1440;
    } else {
      const diffMins = Math.round((endInfo.dateObj.getTime() - startInfo.dateObj.getTime()) / 60_000);
      if (diffMins > 0) durationMinutes = Math.min(1440, Math.max(15, diffMins));
    }
  }

  const uidRaw = get('UID')?.value?.replace(/@boredroom\.local$/i, '') || uid('ev');
  const title = icsUnescape(get('SUMMARY')?.value ?? 'Untitled Event');
  const location = icsUnescape(get('LOCATION')?.value ?? '');
  const notes = icsUnescape(get('DESCRIPTION')?.value ?? '');
  const conferenceUrl = get('URL')?.value?.trim() || undefined;
  const category = parseCategory(get('CATEGORIES')?.value);
  const color = get('X-BOREDROOM-COLOR')?.value?.trim() || CATEGORY_COLORS[category];

  // Attendees
  const attendees: CalendarEvent['attendees'] = [];
  for (const p of props) {
    if (p.name !== 'ATTENDEE') continue;
    const email = p.value.replace(/^mailto:/i, '').trim();
    if (!email) continue;
    const partstat = (p.params.PARTSTAT ?? '').toUpperCase();
    const rsvp: CalendarEvent['attendees'][number]['rsvp'] =
      partstat === 'ACCEPTED'
        ? 'accepted'
        : partstat === 'TENTATIVE'
          ? 'tentative'
          : partstat === 'DECLINED'
            ? 'declined'
            : 'pending';
    attendees.push({
      email,
      ...(p.params.CN ? { name: p.params.CN } : {}),
      rsvp,
    });
  }

  // Recurrence & EXDATEs
  let recurrence: CalendarEvent['recurrence'];
  const rruleProp = get('RRULE');
  if (rruleProp) {
    recurrence = parseRRule(rruleProp.value);
    const exdates: string[] = [];
    for (const p of props) {
      if (p.name !== 'EXDATE') continue;
      for (const token of p.value.split(',')) {
        const parsedEx = parseIcsDateTime(token.trim(), p.params);
        if (parsedEx) exdates.push(parsedEx.dateKey);
      }
    }
    if (recurrence && exdates.length > 0) {
      recurrence.exdates = exdates;
    }
  }

  return {
    id: uidRaw,
    title,
    date: startInfo.dateKey,
    startMinutes: startInfo.allDay ? 0 : startInfo.minutes,
    durationMinutes,
    allDay: startInfo.allDay,
    location,
    ...(conferenceUrl ? { conferenceUrl } : {}),
    attendees,
    notes,
    category,
    color,
    ...(recurrence ? { recurrence } : {}),
  };
}

function parseIcsDateTime(
  raw: string,
  params: Record<string, string>,
): { dateKey: string; minutes: number; allDay: boolean; dateObj: Date } | null {
  const s = raw.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (dateOnly || params.VALUE?.toUpperCase() === 'DATE') {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(s);
    if (!m) return null;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const dt = new Date(y, mo - 1, d, 0, 0, 0);
    return { dateKey: toDateKey(dt), minutes: 0, allDay: true, dateObj: dt };
  }

  const dtMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/i.exec(s);
  if (!dtMatch) return null;
  const y = Number(dtMatch[1]);
  const mo = Number(dtMatch[2]);
  const d = Number(dtMatch[3]);
  const hh = Number(dtMatch[4]);
  const mm = Number(dtMatch[5]);
  const ss = Number(dtMatch[6] ?? '0');
  const isUtc = Boolean(dtMatch[7]);

  const dt = isUtc
    ? new Date(Date.UTC(y, mo - 1, d, hh, mm, ss))
    : new Date(y, mo - 1, d, hh, mm, ss);

  return {
    dateKey: toDateKey(dt),
    minutes: dt.getHours() * 60 + dt.getMinutes(),
    allDay: false,
    dateObj: dt,
  };
}

function parseRRule(raw: string): CalendarEvent['recurrence'] | undefined {
  const map = new Map<string, string>();
  for (const part of raw.split(';')) {
    const [k, v] = part.split('=');
    if (k && v) map.set(k.trim().toUpperCase(), v.trim().toUpperCase());
  }

  const freq = map.get('FREQ');
  const interval = Number(map.get('INTERVAL') ?? '1');
  const byday = map.get('BYDAY') ?? '';

  let rule: RecurrenceRule | undefined;
  if (freq === 'DAILY') rule = 'daily';
  else if (freq === 'WEEKLY') {
    if (byday === 'MO,TU,WE,TH,FR') rule = 'weekdays';
    else if (interval === 2) rule = 'biweekly';
    else rule = 'weekly';
  } else if (freq === 'MONTHLY') rule = 'monthly';
  else if (freq === 'YEARLY') rule = 'yearly';

  if (!rule) return undefined;

  const untilRaw = map.get('UNTIL');
  let until: string | undefined;
  if (untilRaw) {
    const um = /^(\d{4})(\d{2})(\d{2})/.exec(untilRaw);
    if (um) until = `${um[1]}-${um[2]}-${um[3]}`;
  }
  const countNum = Number(map.get('COUNT'));
  const count = Number.isFinite(countNum) && countNum > 0 ? Math.trunc(countNum) : undefined;

  return {
    rule,
    ...(until ? { until } : {}),
    ...(count ? { count } : {}),
  };
}

function parseCategory(raw?: string): EventCategory {
  const low = (raw ?? '').split(',')[0].trim().toLowerCase();
  if (
    low === 'meeting' ||
    low === 'focus' ||
    low === 'deadline' ||
    low === 'social' ||
    low === 'personal' ||
    low === 'mandatory_fun'
  ) {
    return low;
  }
  return 'meeting';
}

function parseLocalDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1, 0, 0, 0);
}

function dateMinutesToLocalDate(dateKey: string, minutes: number): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const hh = Math.floor(minutes / 60);
  const mm = minutes % 60;
  return new Date(y || 2026, (m || 1) - 1, d || 1, hh, mm, 0);
}

function formatUtcStamp(dt: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return (
    `${dt.getUTCFullYear()}${p(dt.getUTCMonth() + 1)}${p(dt.getUTCDate())}` +
    `T${p(dt.getUTCHours())}${p(dt.getUTCMinutes())}${p(dt.getUTCSeconds())}Z`
  );
}

function icsEscape(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function icsEscapeParam(s: string): string {
  return /[",;:]/.test(s) ? `"${s.replace(/"/g, '')}"` : s;
}

function icsUnescape(s: string): string {
  return s
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function foldIcsLine(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [line.slice(0, 75)];
  let pos = 75;
  while (pos < line.length) {
    parts.push(' ' + line.slice(pos, pos + 74));
    pos += 74;
  }
  return parts.join('\r\n');
}

function findUnquotedColon(line: string): number {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') inQuotes = !inQuotes;
    else if (line[i] === ':' && !inQuotes) return i;
  }
  return -1;
}
