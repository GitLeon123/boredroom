import { describe, expect, it } from 'vitest';
import { buildSampleCalendarWorkspace } from '@/storage/seed';
import {
  computeProtectFocusSlots,
  computeWeeklyLoad,
  detectConflictsInRange,
  expandOccurrencesForRange,
  findNextFreeSlot,
  getWeekDateKeys,
  layoutDayOccurrences,
  parseNaturalLanguageEvent,
} from './helpers';

describe('Overbook calendar engine', () => {
  it('detects the Tuesday 2:00 PM triple-booking and lays out 3 non-colliding columns', () => {
    const sample = buildSampleCalendarWorkspace();
    const week = getWeekDateKeys(sample.selectedDate, 'mon');
    const occs = expandOccurrencesForRange(sample.events, week[0], week[6]);
    const conflicts = detectConflictsInRange(occs);

    expect(conflicts.length).toBeGreaterThanOrEqual(1);
    expect(conflicts[0].peakConcurrency).toBe(3);
    expect(conflicts[0].startMinutes).toBe(14 * 60);

    const tueOccs = occs.filter((o) => o.occurrenceDate === sample.selectedDate);
    const { positioned } = layoutDayOccurrences(tueOccs);
    const cols = new Set(positioned.map((p) => p.colIndex));
    expect(cols.size).toBe(3);
    expect(positioned.every((p) => p.colCount === 3 && p.peakConcurrency === 3)).toBe(true);
  });

  it('expands recurrence rules and respects exdates & until', () => {
    const occs = expandOccurrencesForRange(
      [
        {
          id: 'rec_1',
          title: 'Daily Standup',
          date: '2026-12-07', // Mon
          startMinutes: 9 * 60,
          durationMinutes: 15,
          allDay: false,
          location: '',
          attendees: [],
          notes: '',
          category: 'meeting',
          color: '#3b82f6',
          recurrence: { rule: 'weekdays', until: '2026-12-11', exdates: ['2026-12-09'] },
        },
      ],
      '2026-12-07',
      '2026-12-13',
    );
    expect(occs.map((o) => o.occurrenceDate)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-10',
      '2026-12-11',
    ]);
  });

  it('finds conflict-free next slots and protects focus gaps', () => {
    const sample = buildSampleCalendarWorkspace();
    const week = getWeekDateKeys(sample.selectedDate, 'mon');
    const slot = findNextFreeSlot(sample.events, 'ev_tue_sync', 60, sample.selectedDate, '12h');
    expect(slot).not.toBeNull();
    expect(slot!.startMinutes).toBeGreaterThanOrEqual(9 * 60);

    const occs = expandOccurrencesForRange(sample.events, week[0], week[6]);
    const load = computeWeeklyLoad(occs);
    expect(load.meetingHours).toBeGreaterThan(0);
    expect(load.focusHours).toBeGreaterThan(0);

    const focusSlots = computeProtectFocusSlots(sample.events, week, 2);
    expect(focusSlots.length).toBeGreaterThan(0);
    expect(focusSlots[0].durationMinutes).toBeGreaterThanOrEqual(60);
  });

  it('parses natural language quick-create input', () => {
    const parsed = parseNaturalLanguageEvent(
      'Coffee sync with Morgan Thu 2pm 45m',
      '2026-12-07',
      10 * 60,
      30,
      '12h',
    );
    expect(parsed.startMinutes).toBe(14 * 60);
    expect(parsed.durationMinutes).toBe(45);
    expect(parsed.attendees[0]?.email).toBe('morgan.chen@boredroom.local');
    expect(parsed.date).toBe('2026-12-10'); // Thu of that week
  });
});
