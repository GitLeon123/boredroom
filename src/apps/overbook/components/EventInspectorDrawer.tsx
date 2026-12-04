import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  ExternalLink,
  FileText,
  Link2,
  Mail,
  MapPin,
  Plus,
  Presentation,
  Repeat,
  StickyNote,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { HoardFilePickerModal } from '@/components';
import {
  cleanDisplayName,
  formatTimeMinutes,
  nowIso,
  type CalendarEvent,
  type EventCategory,
  type FileMeta,
  type HumorDial,
  type RecurrenceRule,
  type TypoDoc,
} from '@/core';
import { useWorkspace } from '@/storage';
import {
  CATEGORY_MAP,
  EVENT_CATEGORIES,
  expandOccurrencesForRange,
  findNextFreeSlot,
  formatShortDayLabel,
  formatTimeRange,
  isCouldBeEmailCandidate,
  minutesToTimeInput,
  timeInputToMinutes,
} from '../helpers';

export interface EventInspectorDrawerProps {
  event: CalendarEvent | null;
  occurrenceDate?: string;
  isNewDraft?: boolean;
  allEvents: CalendarEvent[];
  timeFormat: '12h' | '24h';
  humor: HumorDial;
  onClose: () => void;
  onUpdateDraft?: (updated: CalendarEvent) => void;
  onSave: (updated: CalendarEvent, isNew: boolean) => void;
  onDeleteSeries: (eventId: string) => void;
  onSkipOccurrence: (eventId: string, occurrenceDate: string) => void;
  onConvertToEmail: (event: CalendarEvent) => void;
}

const RSVP_CYCLE: CalendarEvent['attendees'][number]['rsvp'][] = [
  'accepted',
  'tentative',
  'declined',
  'pending',
];

export function EventInspectorDrawer({
  event,
  occurrenceDate,
  isNewDraft = false,
  allEvents,
  timeFormat,
  humor,
  onClose,
  onUpdateDraft,
  onSave,
  onDeleteSeries,
  onSkipOccurrence,
  onConvertToEmail,
}: EventInspectorDrawerProps) {
  const { drive, files, refreshIndex, showToast, dispatchIntent } = useWorkspace();
  const [newAttendee, setNewAttendee] = useState('');
  const [deckPickerOpen, setDeckPickerOpen] = useState(false);

  const activeDate = occurrenceDate || event?.date || '';

  // Detect live clash with other events on the same day
  const overlappingOthers = useMemo(() => {
    if (!event || event.allDay) return [];
    const others = allEvents.filter((e) => e.id !== event.id);
    const dayOccs = expandOccurrencesForRange(others, event.date, event.date).filter(
      (o) => !o.event.allDay,
    );
    const evEnd = event.startMinutes + Math.max(15, event.durationMinutes);
    return dayOccs.filter((o) => o.startMinutes < evEnd && o.endMinutes > event.startMinutes);
  }, [allEvents, event]);

  const suggestedSlot = useMemo(() => {
    if (!event || overlappingOthers.length === 0) return null;
    return findNextFreeSlot(
      allEvents,
      event.id,
      event.durationMinutes,
      event.date,
      timeFormat,
    );
  }, [allEvents, event, overlappingOthers.length, timeFormat]);

  if (!event) return null;

  const patch = (partial: Partial<CalendarEvent>) => {
    const next = { ...event, ...partial };
    if (isNewDraft && onUpdateDraft) {
      onUpdateDraft(next);
    } else {
      onSave(next, isNewDraft);
    }
  };

  const endMinutes = Math.min(1439, event.startMinutes + Math.max(15, event.durationMinutes));
  const emailCandidate = isCouldBeEmailCandidate(event);
  const linkedDocMeta = event.linkedDocId
    ? files.find((f) => f.id === event.linkedDocId && !f.trashed)
    : undefined;
  const linkedDeckMeta = event.linkedDeckId
    ? files.find((f) => f.id === event.linkedDeckId && !f.trashed)
    : undefined;

  const handleAddAttendee = () => {
    const raw = newAttendee.trim();
    if (!raw) return;
    const email = raw.includes('@')
      ? raw
      : `${raw.toLowerCase().replace(/\s+/g, '.')}@boredroom.local`;
    if (event.attendees.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
      setNewAttendee('');
      return;
    }
    const name = raw.includes('@') ? undefined : raw;
    patch({
      attendees: [...event.attendees, { email, name, rsvp: 'pending' }],
    });
    setNewAttendee('');
  };

  const cycleAttendeeRsvp = (email: string) => {
    patch({
      attendees: event.attendees.map((a) => {
        if (a.email !== email) return a;
        const idx = RSVP_CYCLE.indexOf(a.rsvp);
        return { ...a, rsvp: RSVP_CYCLE[(idx + 1) % RSVP_CYCLE.length] };
      }),
    });
  };

  const handleEmailAttendees = () => {
    const to = event.attendees.map((a) => a.email);
    const when = `${formatShortDayLabel(event.date)} · ${
      event.allDay ? 'All day' : formatTimeRange(event.startMinutes, event.durationMinutes, timeFormat)
    }`;
    dispatchIntent({
      type: 'compose-email',
      to,
      subject: `Re: ${event.title}`,
      bodyText: `Hi team,\n\nSharing notes ahead of "${event.title}" (${when}${event.location ? ` @ ${event.location}` : ''}).\n\n${event.notes || 'Agenda:\n• '}`,
    });
  };

  const handleOpenOrCreateMeetingNotes = async () => {
    if (linkedDocMeta) {
      dispatchIntent({ type: 'open-file', fileId: linkedDocMeta.id, targetApp: 'typo' });
      return;
    }

    const when = `${formatShortDayLabel(event.date)} · ${
      event.allDay ? 'All day' : formatTimeRange(event.startMinutes, event.durationMinutes, timeFormat)
    }`;
    const attendeeNames =
      event.attendees.length > 0
        ? event.attendees.map((a) => a.name || a.email).join(', ')
        : 'Just you';

    const docTitle = `Meeting Notes — ${event.title}`;
    const typoDoc: TypoDoc = {
      schemaVersion: 2,
      title: docTitle,
      subtitle: `${when}${event.location ? ` · ${event.location}` : ''}`,
      icon: '📝',
      pageMode: true,
      fontFamily: 'sans',
      linkedEventId: event.id,
      comments: [],
      updatedAt: nowIso(),
      content: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1 },
            content: [{ type: 'text', text: event.title }],
          },
          {
            type: 'paragraph',
            content: [
              { type: 'text', marks: [{ type: 'bold' }], text: 'When: ' },
              { type: 'text', text: when },
              { type: 'text', text: '   ·   ' },
              { type: 'text', marks: [{ type: 'bold' }], text: 'Attendees: ' },
              { type: 'text', text: attendeeNames },
            ],
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Agenda & Context' }],
          },
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: event.notes.trim() || 'Add concrete discussion goals here.',
              },
            ],
          },
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Decisions & Action Items' }],
          },
          {
            type: 'taskList',
            content: [
              {
                type: 'taskItem',
                attrs: { checked: false },
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Capture key decision and next owner' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const created = await drive.createDocumentFile('typo', docTitle, typoDoc, {
      tags: ['meeting-notes', 'overbook'],
    });
    await refreshIndex();
    patch({ linkedDocId: created.id });
    showToast('Created linked Typo Meeting Notes', {
      level: 'success',
      quip: 'Officially upgraded this meeting from podcast to agenda.',
    });
    dispatchIntent({ type: 'open-file', fileId: created.id, targetApp: 'typo' });
  };

  const handleAttachDeck = (file: FileMeta) => {
    patch({ linkedDeckId: file.id });
    showToast(`Linked "${cleanDisplayName(file.name)}" to event`, { level: 'success' });
  };

  const handleClipToNapkin = () => {
    const when = `${formatShortDayLabel(event.date)} · ${
      event.allDay ? 'All day' : formatTimeRange(event.startMinutes, event.durationMinutes, timeFormat)
    }`;
    dispatchIntent({
      type: 'clip-to-napkin',
      title: `Prep: ${event.title}`,
      notebook: 'Meetings',
      tags: ['calendar', event.category],
      markdown: `## ${event.title}\n\n- **When:** ${when}\n${event.location ? `- **Location:** ${event.location}\n` : ''}${event.attendees.length > 0 ? `- **Attendees:** ${event.attendees.map((a) => a.name || a.email).join(', ')}\n` : ''}\n### Pre-Meeting Notes\n${event.notes || '- Key questions to ask:\n- '} `,
    });
    showToast('Opened prep note in Napkin', { level: 'success' });
  };

  return (
    <>
      <aside className="ob-inspector" aria-label="Event inspector">
        <div className="ob-inspector-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: '50%',
                background: event.color,
              }}
            />
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              {isNewDraft ? 'New Event' : CATEGORY_MAP[event.category].label}
            </span>
          </div>
          <button
            type="button"
            className="br-icon-btn br-icon-btn-sm"
            onClick={onClose}
            aria-label="Close inspector"
          >
            <X size={15} />
          </button>
        </div>

        <div className="ob-inspector-body">
          {/* Live Clash Warning + 1-Click Auto-Reschedule */}
          {overlappingOthers.length > 0 && (
            <div
              style={{
                padding: '9px 11px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--danger-soft)',
                border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, color: 'var(--danger)' }}>
                <AlertTriangle size={14} />
                <span>
                  Clashes with {overlappingOthers.length}{' '}
                  {overlappingOthers.length === 1 ? 'event' : 'events'} (
                  {overlappingOthers.map((o) => o.event.title).join(', ')})
                </span>
              </div>
              {suggestedSlot && (
                <button
                  type="button"
                  className="br-btn br-btn-xs"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => {
                    patch({ date: suggestedSlot.date, startMinutes: suggestedSlot.startMinutes });
                    showToast(`Moved to ${suggestedSlot.label}`, {
                      level: 'success',
                      quip: 'Astral projection cancelled.',
                    });
                  }}
                >
                  <CalendarClock size={12} /> Move to Free Slot ({suggestedSlot.label})
                </button>
              )}
            </div>
          )}

          {/* Editable Event Title */}
          <input
            type="text"
            className="ob-title-edit"
            value={event.title}
            placeholder="Event title…"
            onChange={(e) => patch({ title: e.target.value })}
          />

          {/* Date, Time & All-Day */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'center' }}>
              <input
                type="date"
                className="br-input br-input-sm"
                value={event.date}
                onChange={(e) => e.target.value && patch({ date: e.target.value })}
              />
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={event.allDay}
                  onChange={(e) =>
                    patch({
                      allDay: e.target.checked,
                      durationMinutes: e.target.checked ? 1440 : 45,
                    })
                  }
                />
                <span>All day</span>
              </label>
            </div>

            {!event.allDay && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <label className="br-field-label">
                  <span>Start</span>
                  <input
                    type="time"
                    className="br-input br-input-sm"
                    value={minutesToTimeInput(event.startMinutes)}
                    onChange={(e) => {
                      const nextStart = timeInputToMinutes(e.target.value, event.startMinutes);
                      patch({ startMinutes: nextStart });
                    }}
                  />
                </label>
                <label className="br-field-label">
                  <span>End</span>
                  <input
                    type="time"
                    className="br-input br-input-sm"
                    value={minutesToTimeInput(endMinutes)}
                    onChange={(e) => {
                      const nextEnd = timeInputToMinutes(e.target.value, endMinutes);
                      const nextDur = Math.max(15, nextEnd - event.startMinutes);
                      patch({ durationMinutes: nextDur });
                    }}
                  />
                </label>
              </div>
            )}
          </div>

          {/* Category & Recurrence */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <label className="br-field-label">
              <span>Calendar</span>
              <select
                className="br-select"
                style={{ height: 28, padding: '0 7px', fontSize: 12 }}
                value={event.category}
                onChange={(e) => {
                  const cat = e.target.value as EventCategory;
                  patch({ category: cat, color: CATEGORY_MAP[cat].color });
                }}
              >
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="br-field-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Repeat size={11} /> Repeat
              </span>
              <select
                className="br-select"
                style={{ height: 28, padding: '0 7px', fontSize: 12 }}
                value={event.recurrence?.rule ?? 'none'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'none') {
                    patch({ recurrence: undefined });
                  } else {
                    patch({
                      recurrence: {
                        ...event.recurrence,
                        rule: val as RecurrenceRule,
                      },
                    });
                  }
                }}
              >
                <option value="none">Does not repeat</option>
                <option value="daily">Daily</option>
                <option value="weekdays">Weekdays (Mon–Fri)</option>
                <option value="weekly">Weekly</option>
                <option value="biweekly">Biweekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </label>
          </div>

          {event.recurrence && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <label className="br-field-label" style={{ flex: 1 }}>
                <span>Repeat Until (optional)</span>
                <input
                  type="date"
                  className="br-input br-input-sm"
                  value={event.recurrence.until ?? ''}
                  onChange={(e) =>
                    patch({
                      recurrence: {
                        ...event.recurrence!,
                        until: e.target.value || undefined,
                      },
                    })
                  }
                />
              </label>
              {!isNewDraft && activeDate && (
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  style={{ marginTop: 18 }}
                  onClick={() => onSkipOccurrence(event.id, activeDate)}
                  title={`Skip only ${formatShortDayLabel(activeDate)} via exdates`}
                >
                  Skip This Day
                </button>
              )}
            </div>
          )}

          {/* Location & Conference Link */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <label className="br-field-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <MapPin size={11} /> Location
              </span>
              <input
                type="text"
                className="br-input br-input-sm"
                placeholder="Room 4B, Coffee shop, or Noise-Canceling Headphones"
                value={event.location}
                onChange={(e) => patch({ location: e.target.value })}
              />
            </label>

            <label className="br-field-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Video size={11} /> Video / Conference URL
              </span>
              <div style={{ display: 'flex', gap: 5 }}>
                <input
                  type="url"
                  className="br-input br-input-sm"
                  placeholder="https://meet.example.com/..."
                  value={event.conferenceUrl ?? ''}
                  onChange={(e) => patch({ conferenceUrl: e.target.value || undefined })}
                />
                {event.conferenceUrl && (
                  <a
                    href={event.conferenceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="br-btn br-btn-subtle br-btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    Join <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </label>
          </div>

          {/* Attendees with Interactive RSVP Pills */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)' }}>
              <Users size={12} /> Attendees ({event.attendees.length})
            </span>

            {event.attendees.map((att) => (
              <div key={att.email} className="ob-attendee-row">
                <div style={{ minWidth: 0, overflow: 'hidden' }}>
                  <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {att.name || att.email}
                  </div>
                  {att.name && (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {att.email}
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="ob-rsvp-pill"
                    data-rsvp={att.rsvp}
                    onClick={() => cycleAttendeeRsvp(att.email)}
                    title="Click to cycle RSVP status"
                  >
                    {att.rsvp}
                  </button>
                  <button
                    type="button"
                    className="br-icon-btn br-icon-btn-sm"
                    style={{ width: 20, height: 20 }}
                    onClick={() =>
                      patch({
                        attendees: event.attendees.filter((a) => a.email !== att.email),
                      })
                    }
                    aria-label={`Remove ${att.email}`}
                  >
                    <X size={11} />
                  </button>
                </div>
              </div>
            ))}

            <div style={{ display: 'flex', gap: 5 }}>
              <input
                type="text"
                className="br-input br-input-sm"
                placeholder="Add attendee email or name…"
                value={newAttendee}
                onChange={(e) => setNewAttendee(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddAttendee();
                  }
                }}
              />
              <button
                type="button"
                className="br-btn br-btn-subtle br-btn-sm"
                onClick={handleAddAttendee}
              >
                <Plus size={13} />
              </button>
            </div>
          </div>

          {/* Notes / Agenda */}
          <label className="br-field-label">
            <span>Agenda & Notes</span>
            <textarea
              className="br-textarea"
              rows={3}
              placeholder={
                humor === 'full'
                  ? 'Add an agenda — otherwise this meeting is legally a podcast…'
                  : 'Add meeting agenda or notes…'
              }
              value={event.notes}
              onChange={(e) => patch({ notes: e.target.value })}
            />
          </label>

          {/* Signature 1-Click Cross-App Actions */}
          <div className="ob-cross-app-box">
            <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
              Boredroom Suite Actions
            </div>

            {/* "Could This Be an Email?" */}
            <button
              type="button"
              className={`br-btn br-btn-sm ${emailCandidate ? 'ob-could-be-email-btn' : 'br-btn-subtle'}`}
              style={{ justifyContent: 'space-between' }}
              onClick={() => onConvertToEmail(event)}
              title="Convert this meeting into a ReplyAll email draft and decline the calendar slot"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Mail size={13} />
                <span>Could This Be an Email?</span>
              </span>
              {emailCandidate && (
                <span className="br-pill br-pill-accent" style={{ height: 18, fontSize: 10 }}>
                  {!event.notes.trim() ? 'No Agenda' : '≤ 15m'}
                </span>
              )}
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <button
                type="button"
                className="br-btn br-btn-sm"
                onClick={handleEmailAttendees}
              >
                <Mail size={13} /> Email Attendees
              </button>

              <button
                type="button"
                className="br-btn br-btn-sm"
                onClick={() => void handleOpenOrCreateMeetingNotes()}
              >
                <FileText size={13} /> {linkedDocMeta ? 'Open Notes ↗' : 'Meeting Notes'}
              </button>
            </div>

            {/* Attach / Present Slideways Deck */}
            {linkedDeckMeta ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <button
                  type="button"
                  className="br-btn br-btn-sm"
                  style={{ flex: 1, justifyContent: 'space-between' }}
                  onClick={() =>
                    dispatchIntent({
                      type: 'open-file',
                      fileId: linkedDeckMeta.id,
                      targetApp: 'slideways',
                    })
                  }
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <Presentation size={13} style={{ color: 'var(--app-slideways)', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {cleanDisplayName(linkedDeckMeta.name)}
                    </span>
                  </span>
                  <ExternalLink size={12} />
                </button>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  title="Unlink deck"
                  onClick={() => patch({ linkedDeckId: undefined })}
                >
                  <X size={13} />
                </button>
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6 }}>
                <button
                  type="button"
                  className="br-btn br-btn-sm"
                  onClick={() => setDeckPickerOpen(true)}
                >
                  <Link2 size={13} /> Attach Slideways Deck
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-ghost br-btn-sm"
                  onClick={handleClipToNapkin}
                  title="Jot pre-meeting note in Napkin"
                >
                  <StickyNote size={13} />
                </button>
              </div>
            )}

            {linkedDocMeta && (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>Linked doc: {cleanDisplayName(linkedDocMeta.name)}</span>
                <button
                  type="button"
                  className="br-btn br-btn-ghost br-btn-xs"
                  onClick={() => patch({ linkedDocId: undefined })}
                >
                  Unlink
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="ob-inspector-footer">
          {!isNewDraft ? (
            <>
              <button
                type="button"
                className="br-btn br-btn-danger br-btn-sm"
                onClick={() => onDeleteSeries(event.id)}
              >
                <Trash2 size={13} /> {event.recurrence ? 'Delete Series' : 'Delete'}
              </button>
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-sm ob-primary-btn"
                onClick={onClose}
              >
                Done
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-sm"
                onClick={onClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-sm ob-primary-btn"
                onClick={() => {
                  onSave(
                    { ...event, title: event.title.trim() || 'Untitled Event' },
                    true,
                  );
                }}
              >
                Create Event ({formatTimeMinutes(event.startMinutes, timeFormat)})
              </button>
            </>
          )}
        </div>
      </aside>

      <HoardFilePickerModal
        open={deckPickerOpen}
        onClose={() => setDeckPickerOpen(false)}
        onSelect={handleAttachDeck}
        title="Attach Slideways Presentation"
        apps={['slideways']}
        allowUpload={false}
      />
    </>
  );
}
