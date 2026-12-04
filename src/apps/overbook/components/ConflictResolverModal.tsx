import { ArrowRight, CheckCircle2, Mail, Pencil, Trash2 } from 'lucide-react';
import { Modal } from '@/components';
import {
  formatTimeMinutes,
  overbookConflictHeadline,
  type CalendarEvent,
  type HumorDial,
} from '@/core';
import {
  findNextFreeSlot,
  formatShortDayLabel,
  formatTimeRange,
  type ConflictCluster,
} from '../helpers';

export interface ConflictResolverModalProps {
  open: boolean;
  onClose: () => void;
  conflicts: ConflictCluster[];
  allEvents: CalendarEvent[];
  timeFormat: '12h' | '24h';
  humor: HumorDial;
  onMoveEvent: (eventId: string, nextDate: string, nextStartMinutes: number, slotLabel: string) => void;
  onDeclineEvent: (eventId: string) => void;
  onConvertToEmail: (event: CalendarEvent) => void;
  onInspectEvent: (event: CalendarEvent) => void;
}

export function ConflictResolverModal({
  open,
  onClose,
  conflicts,
  allEvents,
  timeFormat,
  humor,
  onMoveEvent,
  onDeclineEvent,
  onConvertToEmail,
  onInspectEvent,
}: ConflictResolverModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Conflict Resolver"
      subtitle={
        humor === 'full'
          ? 'Automatic free-slot finder so you can retire your astral projection license.'
          : 'Resolve overlapping events by rescheduling to open working-hour slots or declining.'
      }
      size="lg"
      footer={
        <button type="button" className="br-btn br-btn-primary ob-primary-btn" onClick={onClose}>
          Done
        </button>
      }
    >
      {conflicts.length === 0 ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 10,
            padding: '28px 16px',
            textAlign: 'center',
          }}
        >
          <CheckCircle2 size={34} style={{ color: 'var(--success)' }} />
          <div style={{ fontSize: 16, fontWeight: 600 }}>Zero conflicts remaining</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {humor === 'full'
              ? 'Your calendar is now mathematically peaceful.'
              : 'All visible events are scheduled without overlap.'}
          </div>
        </div>
      ) : (
        conflicts.map((cluster) => {
          const timeLabel = formatTimeMinutes(cluster.startMinutes, timeFormat);
          const dateLabel = formatShortDayLabel(cluster.dateKey);
          const headline = overbookConflictHeadline(
            cluster.peakConcurrency,
            timeLabel,
            dateLabel,
            humor,
          );

          return (
            <div key={cluster.id} className="ob-conflict-cluster-card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="ob-conflict-badge">{cluster.peakConcurrency}× OVERBOOKED</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {headline}
                </span>
              </div>

              {cluster.occurrences.map((occ) => {
                const ev = occ.event;
                const slot = findNextFreeSlot(
                  allEvents,
                  ev.id,
                  ev.durationMinutes,
                  cluster.dateKey,
                  timeFormat,
                );

                return (
                  <div
                    key={occ.key}
                    className="ob-conflict-event-row"
                    style={{ ['--ev-color' as string]: ev.color }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600 }}>{ev.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {formatTimeRange(occ.startMinutes, ev.durationMinutes, timeFormat)}
                        {ev.location ? ` · ${ev.location}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      {slot && (
                        <button
                          type="button"
                          className="br-btn br-btn-primary br-btn-xs ob-primary-btn"
                          onClick={() =>
                            onMoveEvent(ev.id, slot.date, slot.startMinutes, slot.label)
                          }
                        >
                          <ArrowRight size={11} /> Move to {slot.label}
                        </button>
                      )}
                      <button
                        type="button"
                        className="br-btn br-btn-subtle br-btn-xs"
                        title="Convert to ReplyAll email & decline"
                        onClick={() => {
                          onClose();
                          onConvertToEmail(ev);
                        }}
                      >
                        <Mail size={11} /> Email Instead
                      </button>
                      <button
                        type="button"
                        className="br-icon-btn br-icon-btn-sm"
                        title="Inspect event"
                        onClick={() => {
                          onClose();
                          onInspectEvent(ev);
                        }}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-danger br-btn-xs"
                        onClick={() => onDeclineEvent(ev.id)}
                      >
                        <Trash2 size={11} /> Decline
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })
      )}
    </Modal>
  );
}
