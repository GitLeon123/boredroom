import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Download,
  Globe,
  Plus,
  Redo2,
  Search,
  Shield,
  Sparkles,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { AppHeader, EmptyState, Popover, SegmentedControl } from '@/components';
import {
  copyToClipboard,
  formatTimeMinutes,
  isEditableElement,
  nowIso,
  overbookConflictHeadline,
  toDateKey,
  triggerDownloadText,
  uid,
  type CalendarEvent,
  type CalendarWorkspace,
  type EventCategory,
} from '@/core';
import { getStarterMacroById, runMacroScript } from '@/engines/macros';
import { parseIcsToEvents, serializeEventsToIcs } from '@/engines/ooxml';
import {
  ensureActiveFileForApp,
  useAppDocument,
  useIntentConsumer,
  useWorkspace,
} from '@/storage';
import { ConflictResolverModal } from './components/ConflictResolverModal';
import { EventInspectorDrawer } from './components/EventInspectorDrawer';
import {
  QuickCreatePopover,
  type QuickCreateRequest,
} from './components/QuickCreatePopover';
import { TimeGrid, type PaintCreateResult } from './components/TimeGrid';
import {
  CATEGORY_MAP,
  EVENT_CATEGORIES,
  TIMEZONE_OPTIONS,
  addDaysToKey,
  buildAvailabilitySnippet,
  computeProtectFocusSlots,
  computeWeeklyLoad,
  detectConflictsInRange,
  expandOccurrencesForRange,
  formatPeriodTitle,
  formatShortDayLabel,
  formatTimeRange,
  getMonthGridDateKeys,
  getWeekDateKeys,
  isCouldBeEmailCandidate,
  parseDateKey,
  type EventOccurrence,
} from './helpers';
import './overbook.css';

type CalendarView = 'day' | 'week' | 'month' | 'agenda';

const MAX_UNDO_STEPS = 50;

export default function OverbookApp() {
  const {
    drive,
    files,
    route,
    settings,
    refreshIndex,
    showToast,
    dispatchIntent,
    loadSampleForApp,
  } = useWorkspace();

  // Resolve or auto-create active Overbook workspace file
  const [ensuredFileId, setEnsuredFileId] = useState<string | null>(null);
  const ensuringRef = useRef(false);

  const calFiles = useMemo(
    () => files.filter((f) => f.app === 'overbook' && !f.trashed && !f.hidden),
    [files],
  );

  const routeFileId = route.kind === 'app' && route.app === 'overbook' ? route.fileId : undefined;
  const activeFileId = useMemo(() => {
    if (routeFileId && calFiles.some((f) => f.id === routeFileId)) {
      return routeFileId;
    }
    if (calFiles.length > 0) return calFiles[0].id;
    return ensuredFileId;
  }, [calFiles, ensuredFileId, routeFileId]);

  useEffect(() => {
    if (calFiles.length > 0 || ensuredFileId || ensuringRef.current) return;
    ensuringRef.current = true;
    void ensureActiveFileForApp(drive, 'overbook')
      .then(async (meta) => {
        if (meta) {
          setEnsuredFileId(meta.id);
          await refreshIndex();
        }
      })
      .finally(() => {
        ensuringRef.current = false;
      });
  }, [calFiles.length, drive, ensuredFileId, refreshIndex]);

  const { data: workspace, loading, saving, lastSavedAt, setData, reload } =
    useAppDocument<CalendarWorkspace>(activeFileId, 300);

  // Reload if sample was loaded into same activeFileId externally (e.g. AppHeader menu)
  const activeFileMeta = useMemo(
    () => calFiles.find((f) => f.id === activeFileId) ?? null,
    [activeFileId, calFiles],
  );
  const lastSeenMetaUpdatedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeFileMeta) return;
    if (
      lastSeenMetaUpdatedRef.current &&
      activeFileMeta.updatedAt !== lastSeenMetaUpdatedRef.current &&
      !saving &&
      activeFileMeta.updatedAt !== lastSavedAt
    ) {
      void reload();
    }
    lastSeenMetaUpdatedRef.current = activeFileMeta.updatedAt;
  }, [activeFileMeta, lastSavedAt, reload, saving]);

  // Calendar view & UI state
  const [view, setView] = useState<CalendarView>('week');
  const [searchQuery, setSearchQuery] = useState('');
  const [hiddenCategories, setHiddenCategories] = useState<Set<EventCategory>>(() => new Set());
  const [miniMonthCursor, setMiniMonthCursor] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  // Inspector, Quick-Create & Conflict Resolver state
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedOccDate, setSelectedOccDate] = useState<string | undefined>(undefined);
  const [draftEvent, setDraftEvent] = useState<CalendarEvent | null>(null);
  const [quickCreate, setQuickCreate] = useState<QuickCreateRequest | null>(null);
  const [resolverOpen, setResolverOpen] = useState(false);

  // 50-Step Undo / Redo Stacks
  const [undoStack, setUndoStack] = useState<CalendarEvent[][]>([]);
  const [redoStack, setRedoStack] = useState<CalendarEvent[][]>([]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const icsInputRef = useRef<HTMLInputElement | null>(null);

  const events = useMemo(() => workspace?.events ?? [], [workspace?.events]);
  const selectedDate = workspace?.selectedDate || toDateKey(new Date());
  const secondaryTimezones = useMemo(
    () => workspace?.secondaryTimezones ?? [],
    [workspace?.secondaryTimezones],
  );

  // Sync mini-month calendar when selectedDate jumps across months
  useEffect(() => {
    const dt = parseDateKey(selectedDate);
    setMiniMonthCursor({ year: dt.getFullYear(), month: dt.getMonth() });
  }, [selectedDate]);

  const setSelectedDate = useCallback(
    (nextDate: string) => {
      setData((prev) => ({
        ...prev,
        selectedDate: nextDate,
        updatedAt: nowIso(),
      }));
    },
    [setData],
  );

  // Mutate events while pushing to 50-step Undo/Redo history
  const mutateEvents = useCallback(
    (updater: (prev: CalendarEvent[]) => CalendarEvent[], recordHistory = true) => {
      setData((prev) => {
        if (recordHistory) {
          setUndoStack((stack) => [...stack.slice(-(MAX_UNDO_STEPS - 1)), prev.events]);
          setRedoStack([]);
        }
        return {
          ...prev,
          events: updater(prev.events),
          updatedAt: nowIso(),
        };
      });
    },
    [setData],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      setData((curr) => {
        setRedoStack((r) => [...r.slice(-(MAX_UNDO_STEPS - 1)), curr.events]);
        return { ...curr, events: previous, updatedAt: nowIso() };
      });
      showToast('Undid calendar change', { level: 'info' });
      return stack.slice(0, -1);
    });
  }, [setData, showToast]);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1];
      setData((curr) => {
        setUndoStack((u) => [...u.slice(-(MAX_UNDO_STEPS - 1)), curr.events]);
        return { ...curr, events: next, updatedAt: nowIso() };
      });
      showToast('Redid calendar change', { level: 'info' });
      return stack.slice(0, -1);
    });
  }, [setData, showToast]);

  // ---------------------------------------------------------------------------
  // Visible Ranges, Filtered Occurrences & Analytics
  // ---------------------------------------------------------------------------

  const weekDates = useMemo(
    () => getWeekDateKeys(selectedDate, settings.weekStart),
    [selectedDate, settings.weekStart],
  );

  const monthDates = useMemo(() => {
    const dt = parseDateKey(selectedDate);
    return getMonthGridDateKeys(dt.getFullYear(), dt.getMonth(), settings.weekStart);
  }, [selectedDate, settings.weekStart]);

  const miniMonthDates = useMemo(
    () => getMonthGridDateKeys(miniMonthCursor.year, miniMonthCursor.month, settings.weekStart),
    [miniMonthCursor.month, miniMonthCursor.year, settings.weekStart],
  );

  const visibleRange = useMemo((): [string, string] => {
    if (view === 'day') return [selectedDate, selectedDate];
    if (view === 'week') return [weekDates[0], weekDates[6]];
    if (view === 'month') return [monthDates[0], monthDates[monthDates.length - 1]];
    if (searchQuery.trim().length > 0) {
      return [addDaysToKey(selectedDate, -30), addDaysToKey(selectedDate, 90)];
    }
    return [selectedDate, addDaysToKey(selectedDate, 13)];
  }, [monthDates, searchQuery, selectedDate, view, weekDates]);

  const visibleEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events
      .filter((ev) => !hiddenCategories.has(ev.category))
      .filter((ev) => {
        if (!q) return true;
        return (
          ev.title.toLowerCase().includes(q) ||
          ev.location.toLowerCase().includes(q) ||
          ev.notes.toLowerCase().includes(q) ||
          ev.attendees.some(
            (a) =>
              a.email.toLowerCase().includes(q) ||
              (a.name ?? '').toLowerCase().includes(q),
          )
        );
      });
  }, [events, hiddenCategories, searchQuery]);

  const visibleOccurrences = useMemo(
    () => expandOccurrencesForRange(visibleEvents, visibleRange[0], visibleRange[1]),
    [visibleEvents, visibleRange],
  );

  const visibleConflicts = useMemo(
    () => detectConflictsInRange(visibleOccurrences),
    [visibleOccurrences],
  );

  // Weekly Focus & Meeting Load metrics (always reflects the active week!)
  const weekOccurrences = useMemo(
    () => expandOccurrencesForRange(events, weekDates[0], weekDates[6]),
    [events, weekDates],
  );
  const weeklyLoad = useMemo(() => computeWeeklyLoad(weekOccurrences), [weekOccurrences]);

  // Mini-month event dots & conflict markers
  const miniMonthStats = useMemo(() => {
    const occs = expandOccurrencesForRange(
      visibleEvents,
      miniMonthDates[0],
      miniMonthDates[miniMonthDates.length - 1],
    );
    const hasEvent = new Set<string>();
    for (const o of occs) hasEvent.add(o.occurrenceDate);
    const conflictDays = new Set(detectConflictsInRange(occs).map((c) => c.dateKey));
    return { hasEvent, conflictDays };
  }, [miniMonthDates, visibleEvents]);

  const categoryCounts = useMemo(() => {
    const counts: Record<EventCategory, number> = {
      meeting: 0,
      focus: 0,
      deadline: 0,
      social: 0,
      personal: 0,
      mandatory_fun: 0,
    };
    for (const ev of events) {
      counts[ev.category] += 1;
    }
    return counts;
  }, [events]);

  // ---------------------------------------------------------------------------
  // Navigation & Event Actions
  // ---------------------------------------------------------------------------

  const stepPeriod = useCallback(
    (direction: -1 | 1) => {
      if (view === 'day') {
        setSelectedDate(addDaysToKey(selectedDate, direction));
      } else if (view === 'week') {
        setSelectedDate(addDaysToKey(selectedDate, direction * 7));
      } else if (view === 'agenda') {
        setSelectedDate(addDaysToKey(selectedDate, direction * 14));
      } else {
        const dt = parseDateKey(selectedDate);
        const next = new Date(dt.getFullYear(), dt.getMonth() + direction, 1);
        setSelectedDate(toDateKey(next));
      }
    },
    [selectedDate, setSelectedDate, view],
  );

  const goToday = useCallback(() => {
    setSelectedDate(toDateKey(new Date()));
  }, [setSelectedDate]);

  const toggleCategory = useCallback((cat: EventCategory) => {
    setHiddenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  }, []);

  const toggleSecondaryTimezone = useCallback(
    (iana: string) => {
      setData((prev) => {
        const cur = prev.secondaryTimezones ?? [];
        let next: string[];
        if (cur.includes(iana)) {
          next = cur.filter((z) => z !== iana);
        } else if (cur.length >= 2) {
          next = [cur[1], iana];
        } else {
          next = [...cur, iana];
        }
        return { ...prev, secondaryTimezones: next, updatedAt: nowIso() };
      });
    },
    [setData],
  );

  const handleCreateEvent = useCallback(
    (ev: CalendarEvent) => {
      mutateEvents((prev) => [...prev, ev]);
      setSelectedEventId(ev.id);
      setSelectedOccDate(ev.date);
      setDraftEvent(null);
      showToast(`Scheduled "${ev.title}"`, { level: 'success' });
    },
    [mutateEvents, showToast],
  );

  const handleSaveInspector = useCallback(
    (updated: CalendarEvent, isNew: boolean) => {
      if (isNew) {
        setDraftEvent(null);
        mutateEvents((prev) => [...prev, updated]);
        setSelectedEventId(updated.id);
        setSelectedOccDate(updated.date);
      } else {
        mutateEvents((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
      }
    },
    [mutateEvents],
  );

  const handleMoveEvent = useCallback(
    (eventId: string, nextDate: string, nextStartMinutes: number, customLabel?: string) => {
      mutateEvents((prev) =>
        prev.map((e) =>
          e.id === eventId
            ? { ...e, date: nextDate, startMinutes: nextStartMinutes }
            : e,
        ),
      );
      setSelectedOccDate(nextDate);
      if (customLabel) {
        showToast(`Rescheduled to ${customLabel}`, {
          level: 'success',
          quip: 'Astral projection cancelled.',
        });
      } else {
        showToast(
          `Moved to ${formatShortDayLabel(nextDate)} · ${formatTimeMinutes(nextStartMinutes, settings.timeFormat)}`,
          { level: 'info' },
        );
      }
    },
    [mutateEvents, settings.timeFormat, showToast],
  );

  const handleResizeEvent = useCallback(
    (eventId: string, nextDurationMinutes: number) => {
      mutateEvents((prev) =>
        prev.map((e) =>
          e.id === eventId ? { ...e, durationMinutes: nextDurationMinutes } : e,
        ),
      );
    },
    [mutateEvents],
  );

  const handleDeleteEvent = useCallback(
    (eventId: string, quiet = false) => {
      mutateEvents((prev) => prev.filter((e) => e.id !== eventId));
      if (selectedEventId === eventId) {
        setSelectedEventId(null);
        setSelectedOccDate(undefined);
      }
      if (!quiet) {
        showToast('Event removed', {
          level: 'info',
          quip: 'Reclaimed focus time.',
        });
      }
    },
    [mutateEvents, selectedEventId, showToast],
  );

  const handleSkipOccurrence = useCallback(
    (eventId: string, occurrenceDate: string) => {
      mutateEvents((prev) =>
        prev.map((e) => {
          if (e.id !== eventId || !e.recurrence) return e;
          const exdates = Array.from(new Set([...(e.recurrence.exdates ?? []), occurrenceDate]));
          return { ...e, recurrence: { ...e.recurrence, exdates } };
        }),
      );
      setSelectedEventId(null);
      setSelectedOccDate(undefined);
      showToast(`Skipped occurrence on ${formatShortDayLabel(occurrenceDate)}`, {
        level: 'info',
        quip: 'One less recurring sync on the books.',
      });
    },
    [mutateEvents, showToast],
  );

  const handleProtectFocusTime = useCallback(
    (requestedHours?: number) => {
      const blocksNeeded = requestedHours ? Math.max(1, Math.min(4, Math.ceil(requestedHours / 1.5))) : 2;
      const prefMins = requestedHours && requestedHours <= 2 ? Math.round(requestedHours * 60) : 90;
      const slots = computeProtectFocusSlots(events, weekDates, blocksNeeded, prefMins);
      if (slots.length === 0) {
        showToast('No open 60m+ weekday gaps left to protect this week', {
          level: 'warning',
          quip: 'Your calendar has achieved peak Tetris density.',
        });
        return;
      }

      const newBlocks: CalendarEvent[] = slots.map((slot, idx) => ({
        id: uid('ev_focus'),
        title: idx === 0 ? 'Deep Focus: Protected Block' : 'Deep Focus: Heads-Down Work',
        date: slot.date,
        startMinutes: slot.startMinutes,
        durationMinutes: slot.durationMinutes,
        allDay: false,
        location: 'Do Not Disturb',
        attendees: [],
        notes: 'Auto-reserved via Overbook Protect Focus Time.',
        category: 'focus',
        color: CATEGORY_MAP.focus.color,
      }));

      mutateEvents((prev) => [...prev, ...newBlocks]);
      const totalHrs =
        Math.round((slots.reduce((s, x) => s + x.durationMinutes, 0) / 60) * 10) / 10;
      showToast(`Protected ${totalHrs}h of Deep Focus (${slots.length} blocks)`, {
        level: 'success',
        quip: 'Defensively fortified against drive-by sync invites.',
      });
    },
    [events, mutateEvents, showToast, weekDates],
  );

  const handleConvertToEmail = useCallback(
    (ev: CalendarEvent) => {
      const to = ev.attendees.map((a) => a.email);
      const when = `${formatShortDayLabel(ev.date)} at ${formatTimeMinutes(ev.startMinutes, settings.timeFormat)}`;
      handleDeleteEvent(ev.id, true);
      dispatchIntent({
        type: 'compose-email',
        to,
        subject: `Async Update: ${ev.title} (Reclaiming our ${formatTimeMinutes(ev.startMinutes, settings.timeFormat)} slot)`,
        bodyText:
          settings.humor === 'full'
            ? `Hi everyone,\n\nIn the spirit of saving us all a calendar square on ${when}, I've freed up the "${ev.title}" slot so we can handle this asynchronously right here.\n\n${ev.notes ? `Context:\n${ev.notes}\n\n` : ''}Key question / update:\n• \n\nReply here with thoughts — zero screen-sharing required!`
            : `Hi everyone,\n\nI've declined the "${ev.title}" slot (${when}) so we can resolve this asynchronously over email.\n\n${ev.notes ? `Context:\n${ev.notes}\n\n` : ''}Please share any updates directly in this thread.`,
      });
      showToast(`Converted "${ev.title}" into a ReplyAll email & declined slot`, {
        level: 'success',
        quip: 'Another agenda-less podcast defeated.',
      });
    },
    [dispatchIntent, handleDeleteEvent, settings.humor, settings.timeFormat, showToast],
  );

  const handleCopyAvailability = useCallback(async () => {
    const snippet = buildAvailabilitySnippet(events, weekDates, settings.timeFormat);
    const ok = await copyToClipboard(snippet);
    showToast(
      ok ? 'Copied weekly availability to clipboard' : 'Could not copy to clipboard',
      {
        level: ok ? 'success' : 'warning',
        quip: ok ? 'Ready to paste straight into ReplyAll.' : undefined,
      },
    );
  }, [events, settings.timeFormat, showToast, weekDates]);

  const handleExportIcs = useCallback(() => {
    const ics = serializeEventsToIcs(events, 'Boredroom Overbook');
    triggerDownloadText(ics, 'overbook-schedule.ics', 'text/calendar;charset=utf-8');
    showToast(`Exported ${events.length} event(s) to overbook-schedule.ics`, {
      level: 'success',
    });
  }, [events, showToast]);

  const handleImportIcs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseIcsToEvents(text);
      if (parsed.length === 0) {
        showToast('No VEVENT entries found in .ics file', { level: 'warning' });
        return;
      }
      mutateEvents((prev) => {
        const existingIds = new Set(prev.map((x) => x.id));
        const deduped = parsed.map((ev) =>
          existingIds.has(ev.id) ? { ...ev, id: uid('ev') } : ev,
        );
        return [...prev, ...deduped];
      });
      setSelectedDate(parsed[0].date);
      showToast(`Imported ${parsed.length} event(s) from ${file.name}`, {
        level: 'success',
      });
    } catch {
      showToast('Failed to parse .ics calendar file', { level: 'error' });
    }
  };

  const handleLoadSampleSchedule = useCallback(async () => {
    await loadSampleForApp('overbook');
    await reload();
  }, [loadSampleForApp, reload]);

  // ---------------------------------------------------------------------------
  // Cross-App Intents (`schedule-in-overbook`, `run-macro`)
  // ---------------------------------------------------------------------------

  // Queue run-macro intents if workspace is still loading on cold mount
  const [pendingMacroScripts, setPendingMacroScripts] = useState<string[]>([]);

  const executeOverbookMacro = useCallback(
    (script: string) => {
      const res = runMacroScript(script, { app: 'overbook' });
      if (!res.ok) return;

      for (const act of res.actions) {
        const payload = (act.payload ?? act) as Record<string, unknown>;
        if (act.type === 'overbook.protectFocus') {
          const hrs = typeof payload.hours === 'number' ? payload.hours : 2;
          handleProtectFocusTime(hrs);
        } else if (act.type === 'overbook.createEvent') {
          const cat =
            typeof payload.category === 'string' && payload.category in CATEGORY_MAP
              ? (payload.category as EventCategory)
              : 'meeting';
          handleCreateEvent({
            id: uid('ev'),
            title: typeof payload.title === 'string' ? payload.title : 'Macro Event',
            date: typeof payload.date === 'string' ? payload.date : selectedDate,
            startMinutes: typeof payload.startMinutes === 'number' ? payload.startMinutes : 10 * 60,
            durationMinutes:
              typeof payload.durationMinutes === 'number' ? payload.durationMinutes : 60,
            allDay: false,
            location: '',
            attendees: [],
            notes: typeof payload.notes === 'string' ? payload.notes : '',
            category: cat,
            color: CATEGORY_MAP[cat].color,
          });
        } else if (act.type === 'overbook.declineAgendaLess') {
          const candidates = events.filter(isCouldBeEmailCandidate);
          if (candidates.length > 0) {
            const removeIds = new Set(candidates.map((c) => c.id));
            mutateEvents((prev) => prev.filter((e) => !removeIds.has(e.id)));
            showToast(`Declined ${candidates.length} agenda-less meeting(s)`, {
              level: 'success',
              quip: 'Meetings without agendas are legally podcasts.',
            });
          }
        }
      }
    },
    [events, handleCreateEvent, handleProtectFocusTime, mutateEvents, selectedDate, showToast],
  );

  useEffect(() => {
    if (!workspace || pendingMacroScripts.length === 0) return;
    const batch = [...pendingMacroScripts];
    setPendingMacroScripts([]);
    for (const s of batch) executeOverbookMacro(s);
  }, [executeOverbookMacro, pendingMacroScripts, workspace]);

  useIntentConsumer('overbook', (intent) => {
    if (intent.type === 'schedule-in-overbook') {
      const targetDate = intent.date || selectedDate;
      const newEv: CalendarEvent = {
        id: uid('ev'),
        title: intent.title || 'New Meeting',
        date: targetDate,
        startMinutes: intent.startMinutes ?? 10 * 60,
        durationMinutes: intent.durationMinutes ?? 45,
        allDay: false,
        location: '',
        attendees: (intent.attendees ?? []).map((email) => ({
          email,
          rsvp: 'pending',
        })),
        notes: intent.notes ?? '',
        category: 'meeting',
        color: CATEGORY_MAP.meeting.color,
        linkedDocId: intent.linkedDocId,
      };
      if (workspace) setSelectedDate(targetDate);
      setDraftEvent(newEv);
      setSelectedEventId(null);
      setSelectedOccDate(targetDate);
      showToast(`Drafted "${newEv.title}" — click Create Event in inspector to save`, {
        level: 'info',
      });
      return;
    }

    if (intent.type === 'run-macro') {
      const script =
        intent.script ?? (intent.macroId ? getStarterMacroById(intent.macroId)?.script : undefined);
      if (!script) return;
      if (!workspace) {
        setPendingMacroScripts((prev) => [...prev, script]);
      } else {
        executeOverbookMacro(script);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Full Cron / Notion Calendar Keyboard Map (guarded with isEditableElement)
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();

      // Undo / Redo (⌘Z / ⌘⇧Z / ⌘Y)
      if (mod && !e.altKey && !isEditableElement(e.target)) {
        if (lower === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if ((lower === 'z' && e.shiftKey) || lower === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      if (mod || e.altKey) return;

      if (e.key === 'Escape') {
        if (quickCreate) {
          setQuickCreate(null);
          return;
        }
        if (resolverOpen) {
          setResolverOpen(false);
          return;
        }
        if (draftEvent || selectedEventId) {
          setDraftEvent(null);
          setSelectedEventId(null);
          return;
        }
        if (searchQuery) {
          setSearchQuery('');
        }
        return;
      }

      if (isEditableElement(e.target) || quickCreate || resolverOpen) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (lower === 't') {
        e.preventDefault();
        goToday();
        return;
      }
      if (lower === 'd') {
        e.preventDefault();
        setView('day');
        return;
      }
      if (lower === 'w') {
        e.preventDefault();
        setView('week');
        return;
      }
      if (lower === 'm') {
        e.preventDefault();
        setView('month');
        return;
      }
      if (lower === 'a') {
        e.preventDefault();
        setView('agenda');
        return;
      }
      if (lower === 'j' || e.key === 'ArrowRight') {
        e.preventDefault();
        stepPeriod(1);
        return;
      }
      if (lower === 'k' || e.key === 'ArrowLeft') {
        e.preventDefault();
        stepPeriod(-1);
        return;
      }
      if (lower === 'c') {
        e.preventDefault();
        setQuickCreate({
          date: selectedDate,
          startMinutes: 10 * 60,
          durationMinutes: 45,
        });
        return;
      }

      // 1-6: Toggle category visibility
      const digit = Number.parseInt(e.key, 10);
      if (digit >= 1 && digit <= 6) {
        e.preventDefault();
        const cat = EVENT_CATEGORIES[digit - 1];
        if (cat) toggleCategory(cat.id);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedEventId) {
        e.preventDefault();
        handleDeleteEvent(selectedEventId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    draftEvent,
    goToday,
    handleDeleteEvent,
    handleRedo,
    handleUndo,
    quickCreate,
    resolverOpen,
    searchQuery,
    selectedDate,
    selectedEventId,
    stepPeriod,
    toggleCategory,
  ]);

  // Derived active event for inspector
  const inspectedEvent = useMemo(() => {
    if (draftEvent) return draftEvent;
    if (!selectedEventId) return null;
    return events.find((e) => e.id === selectedEventId) ?? null;
  }, [draftEvent, events, selectedEventId]);

  const topConflict = visibleConflicts[0] ?? null;
  const todayKey = toDateKey(new Date());
  const dowHeaders =
    settings.weekStart === 'mon'
      ? ['M', 'T', 'W', 'T', 'F', 'S', 'S']
      : ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const fullDowHeaders =
    settings.weekStart === 'mon'
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const headerStatus =
    visibleConflicts.length > 0
      ? `${visibleConflicts[0].peakConcurrency}× conflict`
      : `${events.length} ${events.length === 1 ? 'event' : 'events'}`;

  // Grouped Agenda days
  const agendaGroups = useMemo(() => {
    if (view !== 'agenda') return [];
    const byDate = new Map<string, EventOccurrence[]>();
    const sorted = [...visibleOccurrences].sort((a, b) => {
      if (a.occurrenceDate !== b.occurrenceDate) return a.occurrenceDate.localeCompare(b.occurrenceDate);
      return a.startMinutes - b.startMinutes;
    });
    for (const occ of sorted) {
      const list = byDate.get(occ.occurrenceDate) ?? [];
      list.push(occ);
      byDate.set(occ.occurrenceDate, list);
    }
    return Array.from(byDate.entries());
  }, [view, visibleOccurrences]);

  const handlePaintCreate = useCallback((res: PaintCreateResult) => {
    setQuickCreate({
      date: res.date,
      startMinutes: res.startMinutes,
      durationMinutes: res.durationMinutes,
      anchorX: res.anchorX,
      anchorY: res.anchorY,
    });
  }, []);

  return (
    <div className="ob-app">
      <input
        ref={icsInputRef}
        type="file"
        accept=".ics,text/calendar"
        style={{ display: 'none' }}
        onChange={(e) => void handleImportIcs(e)}
      />

      <AppHeader
        app="overbook"
        title="Calendar"
        status={headerStatus}
        center={
          <div className="ob-nav-group">
            <div className="ob-nav-pill">
              <button
                type="button"
                className="ob-nav-pill-btn"
                onClick={() => stepPeriod(-1)}
                title="Previous (← / K)"
                aria-label="Previous period"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                className="ob-nav-pill-btn"
                onClick={goToday}
                title="Jump to Today (T)"
              >
                Today
              </button>
              <button
                type="button"
                className="ob-nav-pill-btn"
                onClick={() => stepPeriod(1)}
                title="Next (→ / J)"
                aria-label="Next period"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            <span className="ob-period-title">
              {formatPeriodTitle(view, selectedDate, settings.weekStart)}
            </span>

            <SegmentedControl<CalendarView>
              value={view}
              onChange={setView}
              ariaLabel="Calendar view"
              options={[
                { value: 'day', label: 'Day' },
                { value: 'week', label: 'Week' },
                { value: 'month', label: 'Month' },
                { value: 'agenda', label: 'Agenda' },
              ]}
            />
          </div>
        }
        actions={
          <>
            <div className="ob-search-box">
              <Search
                size={13}
                style={{
                  position: 'absolute',
                  left: 9,
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                ref={searchInputRef}
                type="text"
                className="ob-search-input"
                placeholder="Search (/)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search events"
              />
              {searchQuery && (
                <button
                  type="button"
                  style={{
                    position: 'absolute',
                    right: 6,
                    color: 'var(--text-muted)',
                    display: 'inline-flex',
                  }}
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo (⌘Z)"
              aria-label="Undo"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo (⌘⇧Z)"
              aria-label="Redo"
            >
              <Redo2 size={14} />
            </button>

            <button
              type="button"
              className="br-btn br-btn-primary br-btn-sm ob-primary-btn"
              onClick={() =>
                setQuickCreate({
                  date: selectedDate,
                  startMinutes: 10 * 60,
                  durationMinutes: 45,
                })
              }
              title="Create event (C)"
            >
              <Plus size={14} /> Event
            </button>

            <Popover
              align="right"
              width={230}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm">
                  .ics
                </button>
              }
            >
              {(close) => (
                <>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      icsInputRef.current?.click();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Upload size={14} /> Import .ics…
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleExportIcs();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Download size={14} /> Export .ics
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleCopyAvailability();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <ClipboardCopy size={14} /> Copy Availability Snippet
                    </span>
                  </button>
                  <div className="br-menu-sep" />
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleLoadSampleSchedule();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Sparkles size={14} /> Load Sample Schedule
                    </span>
                  </button>
                </>
              )}
            </Popover>
          </>
        }
      />

      {loading && !workspace ? (
        <div className="br-loading-screen">
          <div className="br-spinner" />
          <span style={{ fontSize: 13 }}>Loading schedule…</span>
        </div>
      ) : (
        <div className="ob-shell">
          {/* LEFT SIDEBAR: Mini-Month, Focus & Load Meter, Categories, Timezones */}
          <aside className="ob-sidebar" aria-label="Calendar controls">
            {/* Interactive Mini-Month */}
            <div className="ob-mini-month">
              <div className="ob-mini-head">
                <span className="ob-mini-title">
                  {new Date(miniMonthCursor.year, miniMonthCursor.month, 1).toLocaleDateString(
                    undefined,
                    { month: 'long', year: 'numeric' },
                  )}
                </span>
                <div style={{ display: 'flex', gap: 2 }}>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    onClick={() =>
                      setMiniMonthCursor((cur) => {
                        const d = new Date(cur.year, cur.month - 1, 1);
                        return { year: d.getFullYear(), month: d.getMonth() };
                      })
                    }
                    aria-label="Previous month"
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    onClick={() =>
                      setMiniMonthCursor((cur) => {
                        const d = new Date(cur.year, cur.month + 1, 1);
                        return { year: d.getFullYear(), month: d.getMonth() };
                      })
                    }
                    aria-label="Next month"
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>

              <div className="ob-mini-grid">
                {dowHeaders.map((d, i) => (
                  <span key={`${d}-${i}`} className="ob-mini-dow">
                    {d}
                  </span>
                ))}
                {miniMonthDates.map((key) => {
                  const dt = parseDateKey(key);
                  const isOutside = dt.getMonth() !== miniMonthCursor.month;
                  const hasEv = miniMonthStats.hasEvent.has(key);
                  const hasConf = miniMonthStats.conflictDays.has(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      className="ob-mini-day"
                      data-outside={isOutside}
                      data-today={key === todayKey}
                      data-selected={key === selectedDate}
                      onClick={() => setSelectedDate(key)}
                    >
                      <span>{dt.getDate()}</span>
                      {hasEv && <span className="ob-mini-dot" data-conflict={hasConf} />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Weekly Focus & Meeting Load Meter */}
            <div className="ob-load-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Weekly Load
                </span>
                <span className="br-pill br-tabular" style={{ height: 19, fontSize: 10.5 }}>
                  {weeklyLoad.meetingDensityPct}% Meetings
                </span>
              </div>

              <div className="ob-load-stats">
                <div className="ob-load-stat">
                  <span className="ob-load-num" style={{ color: '#3b82f6' }}>
                    {weeklyLoad.meetingHours}h
                  </span>
                  <span className="ob-load-sub">Meetings</span>
                </div>
                <div className="ob-load-stat">
                  <span className="ob-load-num" style={{ color: '#10b981' }}>
                    {weeklyLoad.focusHours}h
                  </span>
                  <span className="ob-load-sub">Deep Focus</span>
                </div>
              </div>

              <div className="ob-load-bar" title="Meeting hours (blue) vs Deep Focus hours (green)">
                <div
                  className="ob-load-bar-meetings"
                  style={{ width: `${Math.min(100, (weeklyLoad.meetingHours / 40) * 100)}%` }}
                />
                <div
                  className="ob-load-bar-focus"
                  style={{ width: `${Math.min(100, (weeklyLoad.focusHours / 40) * 100)}%` }}
                />
              </div>

              <button
                type="button"
                className="br-btn br-btn-sm ob-protect-btn"
                onClick={() => handleProtectFocusTime()}
              >
                <Shield size={13} /> Protect Focus Time
              </button>
            </div>

            {/* 6 Category Visibility Toggles */}
            <div>
              <div className="ob-section-label">
                <span>Calendars</span>
                <span style={{ fontWeight: 500, opacity: 0.7 }}>Keys 1–6</span>
              </div>
              <div className="ob-cat-list">
                {EVENT_CATEGORIES.map((cat) => {
                  const isHidden = hiddenCategories.has(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      className="ob-cat-row"
                      data-hidden={isHidden}
                      onClick={() => toggleCategory(cat.id)}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <span
                          className="ob-cat-check"
                          style={{ ['--cat-color' as string]: cat.color }}
                        >
                          <Check size={10} strokeWidth={3} />
                        </span>
                        <span>{cat.label}</span>
                      </span>
                      <span className="br-tabular" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                        {categoryCounts[cat.id]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Secondary Timezones (Pin up to 2) */}
            <div>
              <div className="ob-section-label">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Globe size={11} /> Secondary Timezones
                </span>
                <span className="br-tabular">{secondaryTimezones.length}/2</span>
              </div>
              <div className="ob-tz-chips">
                {TIMEZONE_OPTIONS.map((tz) => {
                  const active = secondaryTimezones.includes(tz.iana);
                  return (
                    <button
                      key={tz.iana}
                      type="button"
                      className="ob-tz-pill"
                      data-active={active}
                      onClick={() => toggleSecondaryTimezone(tz.iana)}
                      title={tz.label}
                    >
                      {tz.short}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Sidebar Utilities */}
            <div style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-sm"
                style={{ width: '100%' }}
                onClick={() => void handleCopyAvailability()}
              >
                <ClipboardCopy size={13} /> Copy Availability
              </button>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  style={{ flex: 1 }}
                  onClick={() => icsInputRef.current?.click()}
                >
                  <Upload size={11} /> Import .ics
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  style={{ flex: 1 }}
                  onClick={handleExportIcs}
                >
                  <Download size={11} /> Export .ics
                </button>
              </div>
              {events.length === 0 && (
                <button
                  type="button"
                  className="br-btn br-btn-primary br-btn-sm ob-primary-btn"
                  style={{ width: '100%' }}
                  onClick={() => void handleLoadSampleSchedule()}
                >
                  <Sparkles size={13} /> Load Sample Schedule
                </button>
              )}
            </div>
          </aside>

          {/* MAIN CALENDAR CANVAS */}
          <main className="ob-main" aria-label="Calendar grid">
            {/* Automatic Conflict Banner */}
            {topConflict && (
              <div className="ob-conflict-banner" role="alert">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span className="ob-conflict-badge">
                    <AlertTriangle size={11} /> {topConflict.peakConcurrency}× OVERBOOKED
                  </span>
                  <span style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--text-primary)' }}>
                    {overbookConflictHeadline(
                      topConflict.peakConcurrency,
                      formatTimeMinutes(topConflict.startMinutes, settings.timeFormat),
                      formatShortDayLabel(topConflict.dateKey),
                      settings.humor,
                    )}
                    {visibleConflicts.length > 1
                      ? ` (+${visibleConflicts.length - 1} more conflict slot${visibleConflicts.length > 2 ? 's' : ''})`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className="br-btn br-btn-sm"
                  onClick={() => setResolverOpen(true)}
                >
                  Resolve / Find Free Slot
                </button>
              </div>
            )}

            {/* Subtle Blank-Schedule Welcome Strip (keeps grid immediately interactive!) */}
            {events.length === 0 && view !== 'agenda' && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 16px',
                  background: 'var(--bg-surface-subtle)',
                  borderBottom: '1px solid var(--border-subtle)',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                }}
              >
                <span>
                  {settings.humor === 'full'
                    ? 'A suspiciously open calendar. Click or drag on any time slot to paint an event, press C, or load our triple-booked demo week.'
                    : 'No events scheduled yet. Drag across any slot to create an event, press C, or load sample data.'}
                </span>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  onClick={() => void handleLoadSampleSchedule()}
                >
                  <Sparkles size={12} /> Load Sample Schedule
                </button>
              </div>
            )}

            {/* DAY & WEEK DIRECT-MANIPULATION TIME GRIDS */}
            {(view === 'day' || view === 'week') && (
              <TimeGrid
                dateKeys={view === 'day' ? [selectedDate] : weekDates}
                selectedDate={selectedDate}
                occurrences={visibleOccurrences}
                selectedEventId={inspectedEvent?.id ?? null}
                secondaryTimezones={secondaryTimezones}
                timeFormat={settings.timeFormat}
                onSelectDay={(key) => setSelectedDate(key)}
                onSelectOccurrence={(occ) => {
                  setDraftEvent(null);
                  setSelectedEventId(occ.event.id);
                  setSelectedOccDate(occ.occurrenceDate);
                }}
                onMoveEvent={(id, nextDate, nextStart) => handleMoveEvent(id, nextDate, nextStart)}
                onResizeEvent={handleResizeEvent}
                onPaintCreate={handlePaintCreate}
              />
            )}

            {/* MONTH VIEW */}
            {view === 'month' && (
              <div className="ob-month-root">
                <div className="ob-month-dow-bar">
                  {fullDowHeaders.map((d) => (
                    <div key={d} className="ob-month-dow-cell">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="ob-month-grid">
                  {monthDates.map((key) => {
                    const dt = parseDateKey(key);
                    const isOutside = dt.getMonth() !== parseDateKey(selectedDate).getMonth();
                    const dayOccs = visibleOccurrences
                      .filter((o) => o.occurrenceDate === key)
                      .sort((a, b) => a.startMinutes - b.startMinutes);
                    const dayConflicts = detectConflictsInRange(dayOccs);
                    const peak =
                      dayConflicts.length > 0
                        ? Math.max(...dayConflicts.map((c) => c.peakConcurrency))
                        : 0;

                    return (
                      <div
                        key={key}
                        className="ob-month-cell"
                        data-outside={isOutside}
                        data-today={key === todayKey}
                        onClick={(e) => {
                          setSelectedDate(key);
                          setQuickCreate({
                            date: key,
                            startMinutes: 10 * 60,
                            durationMinutes: 45,
                            anchorX: e.clientX,
                            anchorY: e.clientY,
                          });
                        }}
                      >
                        <div className="ob-month-cell-top">
                          <span className="ob-month-day-num">{dt.getDate()}</span>
                          {peak >= 2 && <span className="ob-day-conflict-pill">{peak}×</span>}
                        </div>

                        {dayOccs.slice(0, 3).map((occ) => (
                          <button
                            key={occ.key}
                            type="button"
                            className="ob-month-pill"
                            style={{ ['--ev-color' as string]: occ.event.color }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDraftEvent(null);
                              setSelectedEventId(occ.event.id);
                              setSelectedOccDate(occ.occurrenceDate);
                            }}
                          >
                            {!occ.event.allDay && (
                              <span className="br-tabular" style={{ opacity: 0.72, fontSize: 10 }}>
                                {formatTimeMinutes(occ.startMinutes, settings.timeFormat).replace(
                                  /:00\s?/g,
                                  '',
                                )}
                              </span>
                            )}
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {occ.event.title}
                            </span>
                          </button>
                        ))}

                        {dayOccs.length > 3 && (
                          <button
                            type="button"
                            className="br-btn br-btn-ghost br-btn-xs"
                            style={{ alignSelf: 'flex-start', height: 18, fontSize: 10.5 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDate(key);
                              setView('day');
                            }}
                          >
                            +{dayOccs.length - 3} more
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* AGENDA VIEW */}
            {view === 'agenda' && (
              <div className="ob-agenda-scroll">
                {agendaGroups.length === 0 ? (
                  <EmptyState
                    app="overbook"
                    actions={
                      <>
                        <button
                          type="button"
                          className="br-btn br-btn-primary br-btn-sm ob-primary-btn"
                          onClick={() =>
                            setQuickCreate({
                              date: selectedDate,
                              startMinutes: 10 * 60,
                              durationMinutes: 45,
                            })
                          }
                        >
                          <Plus size={14} /> Create Event
                        </button>
                        <button
                          type="button"
                          className="br-btn br-btn-subtle br-btn-sm"
                          onClick={() => void handleLoadSampleSchedule()}
                        >
                          <Sparkles size={13} /> Load Sample Schedule
                        </button>
                      </>
                    }
                  />
                ) : (
                  agendaGroups.map(([dateKey, dayOccs]) => {
                    const dayConflicts = detectConflictsInRange(dayOccs);
                    const peak =
                      dayConflicts.length > 0
                        ? Math.max(...dayConflicts.map((c) => c.peakConcurrency))
                        : 0;
                    return (
                      <section key={dateKey} className="ob-agenda-day-group">
                        <div className="ob-agenda-day-head">
                          <span>
                            {formatShortDayLabel(dateKey)}
                            {dateKey === todayKey ? ' · Today' : ''}
                          </span>
                          {peak >= 2 && <span className="ob-day-conflict-pill">{peak}× overlap</span>}
                        </div>

                        {dayOccs.map((occ) => (
                          <button
                            key={occ.key}
                            type="button"
                            className="ob-agenda-row"
                            style={{ ['--ev-color' as string]: occ.event.color }}
                            onClick={() => {
                              setDraftEvent(null);
                              setSelectedEventId(occ.event.id);
                              setSelectedOccDate(occ.occurrenceDate);
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
                                {occ.event.title}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                                {occ.event.allDay
                                  ? 'All day'
                                  : formatTimeRange(
                                      occ.startMinutes,
                                      occ.event.durationMinutes,
                                      settings.timeFormat,
                                    )}
                                {occ.event.location ? ` · ${occ.event.location}` : ''}
                                {occ.event.attendees.length > 0
                                  ? ` · ${occ.event.attendees.length} attendee${occ.event.attendees.length > 1 ? 's' : ''}`
                                  : ''}
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              {isCouldBeEmailCandidate(occ.event) && (
                                <span className="br-pill" style={{ fontSize: 11 }}>
                                  Could be an email
                                </span>
                              )}
                              <span className="br-pill" style={{ fontSize: 11 }}>
                                <CalendarIcon size={11} /> {CATEGORY_MAP[occ.event.category].label}
                              </span>
                            </div>
                          </button>
                        ))}
                      </section>
                    );
                  })
                )}
              </div>
            )}
          </main>

          {/* CONTEXTUAL RIGHT-SIDE EVENT INSPECTOR DRAWER */}
          {inspectedEvent && (
            <EventInspectorDrawer
              event={inspectedEvent}
              occurrenceDate={selectedOccDate}
              isNewDraft={Boolean(draftEvent)}
              allEvents={events}
              timeFormat={settings.timeFormat}
              humor={settings.humor}
              onClose={() => {
                setDraftEvent(null);
                setSelectedEventId(null);
                setSelectedOccDate(undefined);
              }}
              onUpdateDraft={(next) => setDraftEvent(next)}
              onSave={handleSaveInspector}
              onDeleteSeries={(id) => handleDeleteEvent(id)}
              onSkipOccurrence={handleSkipOccurrence}
              onConvertToEmail={handleConvertToEmail}
            />
          )}
        </div>
      )}

      {/* Inline Natural-Language Quick-Create Popover */}
      <QuickCreatePopover
        request={quickCreate}
        timeFormat={settings.timeFormat}
        onClose={() => setQuickCreate(null)}
        onCreate={handleCreateEvent}
        onOpenFullEditor={(ev) => {
          setSelectedEventId(null);
          setDraftEvent(ev);
          setSelectedOccDate(ev.date);
        }}
      />

      {/* Conflict Resolver & Find Next Free Slot Modal */}
      <ConflictResolverModal
        open={resolverOpen}
        onClose={() => setResolverOpen(false)}
        conflicts={visibleConflicts}
        allEvents={events}
        timeFormat={settings.timeFormat}
        humor={settings.humor}
        onMoveEvent={(id, nextDate, nextStart, label) =>
          handleMoveEvent(id, nextDate, nextStart, label)
        }
        onDeclineEvent={(id) => handleDeleteEvent(id)}
        onConvertToEmail={handleConvertToEmail}
        onInspectEvent={(ev) => {
          setDraftEvent(null);
          setSelectedEventId(ev.id);
          setSelectedOccDate(ev.date);
        }}
      />
    </div>
  );
}
