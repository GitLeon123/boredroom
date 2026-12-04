import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Presentation, Repeat } from 'lucide-react';
import { formatTimeMinutes, toDateKey } from '@/core';
import {
  formatDurationCompact,
  formatHourInTimezone,
  formatTimeRange,
  getLocalTimezoneShort,
  getTimezoneShort,
  layoutDayOccurrences,
  parseDateKey,
  type EventOccurrence,
} from '../helpers';

const HOUR_HEIGHT = 60; // 1px per minute -> buttery exact 15m snapping!
const HOURS = Array.from({ length: 24 }, (_, i) => i);

export interface PaintCreateResult {
  date: string;
  startMinutes: number;
  durationMinutes: number;
  anchorX: number;
  anchorY: number;
}

export interface TimeGridProps {
  dateKeys: string[];
  selectedDate: string;
  occurrences: EventOccurrence[];
  selectedEventId: string | null;
  secondaryTimezones: string[];
  timeFormat: '12h' | '24h';
  onSelectDay: (dateKey: string) => void;
  onSelectOccurrence: (occ: EventOccurrence) => void;
  onMoveEvent: (eventId: string, nextDate: string, nextStartMinutes: number) => void;
  onResizeEvent: (eventId: string, nextDurationMinutes: number) => void;
  onPaintCreate: (result: PaintCreateResult) => void;
}

type ActiveGesture =
  | {
      kind: 'move';
      occ: EventOccurrence;
      startClientX: number;
      startClientY: number;
      grabOffsetMins: number;
      moved: boolean;
      targetDate: string;
      targetStartMinutes: number;
    }
  | {
      kind: 'resize';
      occ: EventOccurrence;
      startClientY: number;
      targetDurationMinutes: number;
    }
  | {
      kind: 'paint';
      dateKey: string;
      anchorMinutes: number;
      currentMinutes: number;
      startClientY: number;
      moved: boolean;
    };

export function TimeGrid({
  dateKeys,
  selectedDate,
  occurrences,
  selectedEventId,
  secondaryTimezones,
  timeFormat,
  onSelectDay,
  onSelectOccurrence,
  onMoveEvent,
  onResizeEvent,
  onPaintCreate,
}: TimeGridProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const columnsRef = useRef<HTMLDivElement | null>(null);
  const hasAutoScrolledRef = useRef(false);

  const [gesture, setGesture] = useState<ActiveGesture | null>(null);
  const gestureRef = useRef<ActiveGesture | null>(null);
  gestureRef.current = gesture;

  // Live ticking Red Now-Line (updates every 30 seconds!)
  const [nowDate, setNowDate] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNowDate(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const todayKey = toDateKey(nowDate);
  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();

  // Smooth auto-scroll to working hours (8:00 AM) on initial mount
  useEffect(() => {
    if (hasAutoScrolledRef.current || !scrollRef.current) return;
    hasAutoScrolledRef.current = true;
    scrollRef.current.scrollTop = 8 * HOUR_HEIGHT - 24;
  }, []);

  // Pre-compute sweep-line column layout per day
  const dayLayouts = useMemo(() => {
    const map = new Map<string, ReturnType<typeof layoutDayOccurrences>>();
    for (const key of dateKeys) {
      const dayOccs = occurrences.filter((o) => o.occurrenceDate === key);
      map.set(key, layoutDayOccurrences(dayOccs));
    }
    return map;
  }, [dateKeys, occurrences]);

  const hasAnyAllDay = useMemo(
    () => dateKeys.some((k) => (dayLayouts.get(k)?.allDay.length ?? 0) > 0),
    [dateKeys, dayLayouts],
  );

  const tzList = secondaryTimezones.slice(0, 2);
  const gutterWidth = 52 + tzList.length * 38;
  const localTzShort = useMemo(() => getLocalTimezoneShort(), []);

  // Global window pointer listeners for silky 60 FPS drag / resize / paint
  useEffect(() => {
    if (!gesture) return;

    const onPointerMove = (e: PointerEvent) => {
      const g = gestureRef.current;
      const colsEl = columnsRef.current;
      if (!g || !colsEl) return;

      const rect = colsEl.getBoundingClientRect();
      const yInGrid = e.clientY - rect.top;

      if (g.kind === 'move') {
        const dx = Math.abs(e.clientX - g.startClientX);
        const dy = Math.abs(e.clientY - g.startClientY);
        const moved = g.moved || dx >= 5 || dy >= 5;
        if (!moved) return;

        const colWidth = rect.width / Math.max(1, dateKeys.length);
        const colIdx = Math.max(
          0,
          Math.min(dateKeys.length - 1, Math.floor((e.clientX - rect.left) / colWidth)),
        );
        const targetDate = dateKeys[colIdx] ?? g.targetDate;
        const duration = g.occ.endMinutes - g.occ.startMinutes;
        const rawStart = yInGrid - g.grabOffsetMins;
        const snapped = Math.round(rawStart / 15) * 15;
        const clamped = Math.max(0, Math.min(1440 - duration, snapped));

        setGesture({
          ...g,
          moved: true,
          targetDate,
          targetStartMinutes: clamped,
        });
      } else if (g.kind === 'resize') {
        const rawEnd = Math.round(yInGrid / 15) * 15;
        const maxDur = 1440 - g.occ.startMinutes;
        const nextDur = Math.max(15, Math.min(maxDur, rawEnd - g.occ.startMinutes));
        setGesture({ ...g, targetDurationMinutes: nextDur });
      } else if (g.kind === 'paint') {
        const moved = g.moved || Math.abs(e.clientY - g.startClientY) >= 5;
        const snapped = Math.max(0, Math.min(1440, Math.round(yInGrid / 15) * 15));
        setGesture({ ...g, moved, currentMinutes: snapped });
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const g = gestureRef.current;
      setGesture(null);
      if (!g) return;

      if (g.kind === 'move') {
        if (!g.moved) {
          onSelectOccurrence(g.occ);
        } else if (
          g.targetDate !== g.occ.occurrenceDate ||
          g.targetStartMinutes !== g.occ.startMinutes
        ) {
          onMoveEvent(g.occ.event.id, g.targetDate, g.targetStartMinutes);
        }
      } else if (g.kind === 'resize') {
        const origDur = g.occ.endMinutes - g.occ.startMinutes;
        if (g.targetDurationMinutes !== origDur) {
          onResizeEvent(g.occ.event.id, g.targetDurationMinutes);
        }
      } else if (g.kind === 'paint') {
        const minM = Math.min(g.anchorMinutes, g.currentMinutes);
        const maxM = Math.max(g.anchorMinutes, g.currentMinutes);
        const startMinutes = Math.max(0, Math.min(23 * 60 + 30, minM));
        const durationMinutes =
          g.moved && maxM - minM >= 15
            ? Math.min(1440 - startMinutes, maxM - minM)
            : 45;
        onPaintCreate({
          date: g.dateKey,
          startMinutes,
          durationMinutes,
          anchorX: e.clientX,
          anchorY: e.clientY,
        });
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [
    dateKeys,
    gesture !== null, // bind/unbind when gesture starts/ends
    onMoveEvent,
    onPaintCreate,
    onResizeEvent,
    onSelectOccurrence,
  ]);

  const handleEmptyColPointerDown = (e: React.PointerEvent<HTMLDivElement>, dateKey: string) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.ob-event-card')) return;
    const colsEl = columnsRef.current;
    if (!colsEl) return;
    const rect = colsEl.getBoundingClientRect();
    const yInGrid = e.clientY - rect.top;
    const snapped = Math.max(0, Math.min(23 * 60 + 45, Math.floor(yInGrid / 15) * 15));
    setGesture({
      kind: 'paint',
      dateKey,
      anchorMinutes: snapped,
      currentMinutes: snapped + 45,
      startClientY: e.clientY,
      moved: false,
    });
  };

  const handleEventPointerDown = (e: React.PointerEvent<HTMLDivElement>, occ: EventOccurrence) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const colsEl = columnsRef.current;
    if (!colsEl) return;
    const rect = colsEl.getBoundingClientRect();
    const yInGrid = e.clientY - rect.top;
    const grabOffsetMins = Math.max(0, yInGrid - occ.startMinutes);
    setGesture({
      kind: 'move',
      occ,
      startClientX: e.clientX,
      startClientY: e.clientY,
      grabOffsetMins,
      moved: false,
      targetDate: occ.occurrenceDate,
      targetStartMinutes: occ.startMinutes,
    });
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>, occ: EventOccurrence) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setGesture({
      kind: 'resize',
      occ,
      startClientY: e.clientY,
      targetDurationMinutes: occ.endMinutes - occ.startMinutes,
    });
  };

  const gridTemplateCols = `repeat(${dateKeys.length}, minmax(0, 1fr))`;

  return (
    <div className="ob-grid-root">
      {/* Sticky Day Column Headers */}
      <div className="ob-grid-header-row">
        <div className="ob-gutter-head" style={{ width: gutterWidth }}>
          {tzList.map((tz) => (
            <span key={tz} className="ob-tz-col-label" title={tz}>
              {getTimezoneShort(tz)}
            </span>
          ))}
          <span className="ob-tz-col-label" title="Local timezone">
            {localTzShort.slice(0, 5)}
          </span>
        </div>

        <div className="ob-day-headers" style={{ gridTemplateColumns: gridTemplateCols }}>
          {dateKeys.map((key) => {
            const dt = parseDateKey(key);
            const dow = dt.toLocaleDateString(undefined, { weekday: 'short' });
            const dayNum = dt.getDate();
            const layout = dayLayouts.get(key);
            const maxConflict =
              layout && layout.conflicts.length > 0
                ? Math.max(...layout.conflicts.map((c) => c.peakConcurrency))
                : 0;

            return (
              <div
                key={key}
                className="ob-day-header-cell"
                data-today={key === todayKey}
                data-selected={key === selectedDate}
                onClick={() => onSelectDay(key)}
              >
                <span className="ob-day-dow">{dow}</span>
                <span className="ob-day-num">{dayNum}</span>
                {maxConflict >= 2 && (
                  <span className="ob-day-conflict-pill" title={`${maxConflict}× overlapping events`}>
                    {maxConflict}×
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Collapsible All-Day Strip */}
      {hasAnyAllDay && (
        <div className="ob-allday-row">
          <div className="ob-allday-label" style={{ width: gutterWidth }}>
            All day
          </div>
          <div className="ob-allday-cols" style={{ gridTemplateColumns: gridTemplateCols }}>
            {dateKeys.map((key) => {
              const allDayOccs = dayLayouts.get(key)?.allDay ?? [];
              return (
                <div key={key} className="ob-allday-cell">
                  {allDayOccs.map((occ) => (
                    <button
                      key={occ.key}
                      type="button"
                      className="ob-allday-pill"
                      style={{ background: occ.event.color }}
                      onClick={() => onSelectOccurrence(occ)}
                    >
                      {occ.event.title}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Scrollable 24-Hour Grid */}
      <div ref={scrollRef} className="ob-grid-scroll">
        <div className="ob-grid-body">
          {/* Multi-Timezone Gutter */}
          <div className="ob-time-gutter" style={{ width: gutterWidth }}>
            {HOURS.map((hr) => (
              <div key={hr} className="ob-hour-gutter-row">
                {tzList.map((tz) => (
                  <span key={tz} className="ob-gutter-time ob-gutter-time-secondary">
                    {hr === 0 ? '' : formatHourInTimezone(hr, selectedDate, tz, timeFormat)}
                  </span>
                ))}
                <span className="ob-gutter-time">
                  {hr === 0
                    ? ''
                    : timeFormat === '24h'
                      ? `${String(hr).padStart(2, '0')}:00`
                      : hr === 12
                        ? '12 PM'
                        : hr > 12
                          ? `${hr - 12} PM`
                          : `${hr} AM`}
                </span>
              </div>
            ))}
          </div>

          {/* Day Columns */}
          <div
            ref={columnsRef}
            className="ob-columns-wrap"
            style={{ gridTemplateColumns: gridTemplateCols }}
          >
            {dateKeys.map((key) => {
              const dt = parseDateKey(key);
              const isWeekend = dt.getDay() === 0 || dt.getDay() === 6;
              const layout = dayLayouts.get(key);
              const positioned = layout?.positioned ?? [];

              return (
                <div
                  key={key}
                  className="ob-day-col"
                  data-weekend={isWeekend}
                  onPointerDown={(e) => handleEmptyColPointerDown(e, key)}
                >
                  {/* Hour + Half-Hour Lines */}
                  {HOURS.map((hr) => (
                    <div
                      key={hr}
                      className="ob-hour-line"
                      style={{ top: hr * HOUR_HEIGHT }}
                    />
                  ))}

                  {/* Live Ticking Red Now-Line */}
                  {key === todayKey && (
                    <div className="ob-now-line" style={{ top: nowMinutes }}>
                      <span className="ob-now-dot" />
                    </div>
                  )}

                  {/* Sweep-Line Positioned Events */}
                  {positioned.map((occ) => {
                    const top = occ.startMinutes;
                    const height = Math.max(22, occ.endMinutes - occ.startMinutes - 2);
                    const widthPct = 100 / occ.colCount;
                    const leftPct = occ.colIndex * widthPct;
                    const isDraggingThis =
                      (gesture?.kind === 'move' && gesture.moved && gesture.occ.key === occ.key) ||
                      (gesture?.kind === 'resize' && gesture.occ.key === occ.key);
                    const isSelected = selectedEventId === occ.event.id;
                    const isCompact = height < 42;
                    const isNarrow = occ.colCount >= 2 && dateKeys.length > 1;
                    const isTriple = occ.colCount >= 3 && dateKeys.length > 1;
                    const insetX = isNarrow ? 1 : 2;

                    return (
                      <div
                        key={occ.key}
                        className="ob-event-card"
                        data-selected={isSelected}
                        data-dragging={isDraggingThis}
                        data-narrow={isNarrow}
                        data-triple={isTriple}
                        data-compact={isCompact}
                        style={{
                          top,
                          height,
                          left: `calc(${leftPct}% + ${insetX}px)`,
                          width: `calc(${widthPct}% - ${insetX * 2}px)`,
                          ['--ev-color' as string]: occ.event.color,
                        }}
                        onPointerDown={(e) => handleEventPointerDown(e, occ)}
                        title={`${occ.event.title} · ${formatTimeRange(occ.startMinutes, occ.endMinutes - occ.startMinutes, timeFormat)}`}
                      >
                        <div className="ob-event-top">
                          <span className="ob-event-title">{occ.event.title}</span>
                          {occ.peakConcurrency >= 2 && !isNarrow && (
                            <span className="ob-event-conflict-badge">
                              {occ.peakConcurrency}×
                            </span>
                          )}
                        </div>

                        {!isCompact && !isNarrow && (
                          <div className="ob-event-meta">
                            {`${formatTimeRange(
                              occ.startMinutes,
                              occ.endMinutes - occ.startMinutes,
                              timeFormat,
                            )}${occ.event.location ? ` · ${occ.event.location}` : ''}`}
                          </div>
                        )}

                        {isNarrow && (occ.peakConcurrency >= 2 || (!isCompact && !isTriple)) && (
                          <div className="ob-event-narrow-footer">
                            {!isCompact && !isTriple && (
                              <span className="ob-event-meta">
                                {formatTimeMinutes(occ.startMinutes, timeFormat)}
                              </span>
                            )}
                            {occ.peakConcurrency >= 2 && (
                              <span className="ob-event-conflict-badge ob-event-conflict-corner">
                                {occ.peakConcurrency}×
                              </span>
                            )}
                          </div>
                        )}

                        {height >= 58 && !isNarrow && (
                          <div className="ob-event-badges">
                            {occ.event.recurrence && <Repeat size={10} />}
                            {occ.event.linkedDocId && <FileText size={10} />}
                            {occ.event.linkedDeckId && <Presentation size={10} />}
                          </div>
                        )}

                        {/* Bottom Edge Drag-to-Resize Handle */}
                        <div
                          className="ob-resize-handle"
                          onPointerDown={(e) => handleResizePointerDown(e, occ)}
                          title="Drag bottom edge to resize duration"
                        />
                      </div>
                    );
                  })}

                  {/* Active Drag-to-Move Ghost Preview */}
                  {gesture?.kind === 'move' && gesture.moved && gesture.targetDate === key && (
                    <div
                      className="ob-ghost-card"
                      style={{
                        top: gesture.targetStartMinutes,
                        height: Math.max(
                          24,
                          gesture.occ.endMinutes - gesture.occ.startMinutes - 2,
                        ),
                        left: 3,
                        right: 3,
                        ['--ev-color' as string]: gesture.occ.event.color,
                      }}
                    >
                      <div className="ob-event-title">{gesture.occ.event.title}</div>
                      <span className="ob-live-time-pill">
                        {formatTimeRange(
                          gesture.targetStartMinutes,
                          gesture.occ.endMinutes - gesture.occ.startMinutes,
                          timeFormat,
                        )}
                      </span>
                    </div>
                  )}

                  {/* Active Bottom-Edge Resize Ghost Preview */}
                  {gesture?.kind === 'resize' && gesture.occ.occurrenceDate === key && (
                    <div
                      className="ob-ghost-card"
                      style={{
                        top: gesture.occ.startMinutes,
                        height: Math.max(20, gesture.targetDurationMinutes - 2),
                        left: 3,
                        right: 3,
                        ['--ev-color' as string]: gesture.occ.event.color,
                      }}
                    >
                      <div className="ob-event-title">{gesture.occ.event.title}</div>
                      <span className="ob-live-time-pill">
                        {formatTimeRange(
                          gesture.occ.startMinutes,
                          gesture.targetDurationMinutes,
                          timeFormat,
                        )}{' '}
                        ({formatDurationCompact(gesture.targetDurationMinutes)})
                      </span>
                    </div>
                  )}

                  {/* Active Paint-to-Create Preview */}
                  {gesture?.kind === 'paint' && gesture.dateKey === key && (
                    (() => {
                      const top = Math.min(gesture.anchorMinutes, gesture.currentMinutes);
                      const dur = Math.max(
                        15,
                        Math.abs(gesture.currentMinutes - gesture.anchorMinutes),
                      );
                      return (
                        <div
                          className="ob-ghost-card"
                          style={{
                            top,
                            height: Math.max(24, dur),
                            left: 3,
                            right: 3,
                          }}
                        >
                          <div className="ob-event-title">New Event</div>
                          <span className="ob-live-time-pill">
                            {formatTimeMinutes(top, timeFormat)} · {formatDurationCompact(dur)}
                          </span>
                        </div>
                      );
                    })()
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
