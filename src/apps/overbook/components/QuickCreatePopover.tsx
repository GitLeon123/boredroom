import React, { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Sparkles, SlidersHorizontal, X } from 'lucide-react';
import { uid, type CalendarEvent, type EventCategory } from '@/core';
import {
  CATEGORY_MAP,
  EVENT_CATEGORIES,
  formatDurationCompact,
  formatShortDayLabel,
  formatTimeRange,
  parseNaturalLanguageEvent,
} from '../helpers';

export interface QuickCreateRequest {
  date: string;
  startMinutes: number;
  durationMinutes: number;
  anchorX?: number;
  anchorY?: number;
}

export interface QuickCreatePopoverProps {
  request: QuickCreateRequest | null;
  timeFormat: '12h' | '24h';
  onClose: () => void;
  onCreate: (event: CalendarEvent) => void;
  onOpenFullEditor: (draft: CalendarEvent) => void;
}

export function QuickCreatePopover({
  request,
  timeFormat,
  onClose,
  onCreate,
  onOpenFullEditor,
}: QuickCreatePopoverProps) {
  const [input, setInput] = useState('');
  const [categoryOverride, setCategoryOverride] = useState<EventCategory | null>(null);

  useEffect(() => {
    if (request) {
      setInput('');
      setCategoryOverride(null);
    }
  }, [request]);

  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, onClose]);

  const parsed = useMemo(() => {
    if (!request) return null;
    return parseNaturalLanguageEvent(
      input,
      request.date,
      request.startMinutes,
      request.durationMinutes,
      timeFormat,
    );
  }, [input, request, timeFormat]);

  if (!request || !parsed) return null;

  const activeCategory = categoryOverride ?? parsed.category;
  const catMeta = CATEGORY_MAP[activeCategory];

  const buildEvent = (): CalendarEvent => ({
    id: uid('ev'),
    title: parsed.title || 'New Event',
    date: parsed.date,
    startMinutes: parsed.startMinutes,
    durationMinutes: parsed.durationMinutes,
    allDay: false,
    location: '',
    attendees: parsed.attendees,
    notes: '',
    category: activeCategory,
    color: catMeta.color,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreate(buildEvent());
    onClose();
  };

  // Compute safe on-screen coordinates near click/paint anchor
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const popW = 344;
  const popH = 250;
  const left = request.anchorX
    ? Math.max(16, Math.min(viewportW - popW - 16, request.anchorX + 14))
    : Math.round((viewportW - popW) / 2);
  const top = request.anchorY
    ? Math.max(64, Math.min(viewportH - popH - 16, request.anchorY - 40))
    : 120;

  return (
    <>
      <div className="ob-quick-create-backdrop" onMouseDown={onClose} />
      <form
        className="ob-quick-create"
        style={{ left, top }}
        onSubmit={handleSubmit}
        aria-label="Quick create event"
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 600 }}>
            <Sparkles size={13} style={{ color: 'var(--app-overbook)' }} />
            Quick Create
          </span>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            onClick={onClose}
            aria-label="Close quick create"
          >
            <X size={14} />
          </button>
        </div>

        <input
          type="text"
          className="br-input"
          placeholder='Try "Coffee sync with Morgan Thu 2pm 45m"…'
          value={input}
          onChange={(e) => setInput(e.target.value)}
          autoFocus
        />

        <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span>
            <strong>{formatShortDayLabel(parsed.date)}</strong> ·{' '}
            {formatTimeRange(parsed.startMinutes, parsed.durationMinutes, timeFormat)}
          </span>
          <span className="br-tabular" style={{ color: 'var(--text-muted)' }}>
            {formatDurationCompact(parsed.durationMinutes)}
          </span>
        </div>

        {parsed.matchedChips.length > 0 && (
          <div className="ob-nlp-chips">
            {parsed.matchedChips.map((chip, idx) => (
              <span key={`${chip}-${idx}`} className="br-pill br-pill-accent" style={{ height: 20, fontSize: 11 }}>
                {chip}
              </span>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {EVENT_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className="ob-tz-pill"
              data-active={activeCategory === cat.id}
              style={{ height: 22, padding: '0 7px', fontSize: 11 }}
              onClick={() => setCategoryOverride(cat.id)}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: '50%',
                  background: cat.color,
                }}
              />
              <span>{cat.label.split(' ')[0]}</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 4 }}>
          <button
            type="button"
            className="br-btn br-btn-ghost br-btn-xs"
            onClick={() => {
              const ev = buildEvent();
              onClose();
              onOpenFullEditor(ev);
            }}
          >
            <SlidersHorizontal size={12} /> More Details…
          </button>
          <button type="submit" className="br-btn br-btn-primary br-btn-sm ob-primary-btn">
            <CalendarPlus size={13} /> Add Event
          </button>
        </div>
      </form>
    </>
  );
}
