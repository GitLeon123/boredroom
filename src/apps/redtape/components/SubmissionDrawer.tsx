import { useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { copyToClipboard, type FormSubmission, type RedTapeForm } from '@/core';
import { useWorkspace } from '@/storage';
import {
  formatAnswerForDisplay,
  getNpsBucket,
  parseHoardFileRef,
  parseMatrixAnswers,
} from '../utils';
import { FieldKindBadge } from './FieldTypePicker';

export interface SubmissionDrawerProps {
  form: RedTapeForm;
  submission: FormSubmission | null;
  index: number;
  total: number;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onDelete: (subId: string) => void;
}

export function SubmissionDrawer({
  form,
  submission,
  index,
  total,
  onClose,
  onNavigate,
  onDelete,
}: SubmissionDrawerProps) {
  const { dispatchIntent, showToast } = useWorkspace();

  useEffect(() => {
    if (!submission) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowLeft' && index > 0) {
        onNavigate(index - 1);
      } else if (e.key === 'ArrowRight' && index < total - 1) {
        onNavigate(index + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [index, onClose, onNavigate, submission, total]);

  if (!submission) return null;

  const answerable = form.questions.filter((q) => q.kind !== 'section_break');
  const submittedDate = new Date(submission.submittedAt);
  const formattedTime = Number.isNaN(submittedDate.getTime())
    ? submission.submittedAt
    : submittedDate.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });

  const handleCopySummary = async () => {
    const lines = [
      `${form.title || 'Untitled form'} — Response`,
      `Respondent: ${submission.respondent || 'Anonymous'}`,
      `Submitted: ${formattedTime}`,
      '',
      ...answerable.map((q, idx) => {
        const display = formatAnswerForDisplay(q, submission.answers[q.id]) || '—';
        return `${idx + 1}. ${q.prompt || 'Untitled question'}\n   ${display}`;
      }),
    ];
    const ok = await copyToClipboard(lines.join('\n'));
    showToast(ok ? 'Copied response summary' : 'Unable to copy to clipboard', {
      level: ok ? 'success' : 'error',
    });
  };

  return (
    <div
      className="br-drawer-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="br-drawer rt-sub-drawer" role="dialog" aria-modal="true" aria-label="Submission details">
        <div className="br-drawer-header">
          <div style={{ minWidth: 0 }}>
            <div className="rt-drawer-title">{submission.respondent || 'Anonymous'}</div>
            <div className="rt-drawer-meta br-tabular">
              {formattedTime} · #{index + 1} of {total}
            </div>
          </div>

          <div className="rt-drawer-actions">
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={index <= 0}
              title="Previous response (←)"
              aria-label="Previous response"
              onClick={() => onNavigate(index - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={index >= total - 1}
              title="Next response (→)"
              aria-label="Next response"
              onClick={() => onNavigate(index + 1)}
            >
              <ChevronRight size={15} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              title="Copy response summary"
              aria-label="Copy response summary"
              onClick={() => void handleCopySummary()}
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm rt-icon-danger"
              title="Delete response"
              aria-label="Delete response"
              onClick={() => {
                onDelete(submission.id);
                onClose();
              }}
            >
              <Trash2 size={14} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              title="Close (Esc)"
              aria-label="Close submission drawer"
              onClick={onClose}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="br-drawer-body rt-drawer-body">
          {answerable.map((q, qIdx) => {
            const vals = (submission.answers[q.id] ?? []).filter((v) => v.trim().length > 0);
            return (
              <div key={q.id} className="rt-drawer-qa">
                <div className="rt-drawer-qa-top">
                  <span className="rt-drawer-qnum br-tabular">Q{qIdx + 1}</span>
                  <FieldKindBadge kind={q.kind} />
                </div>
                <div className="rt-drawer-prompt">{q.prompt.trim() || 'Untitled question'}</div>

                {vals.length === 0 ? (
                  <div className="rt-drawer-empty">Skipped / No response</div>
                ) : q.kind === 'rating' ? (
                  <div className="rt-drawer-stars">
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = star <= Number(vals[0]);
                      return (
                        <Star
                          key={star}
                          size={16}
                          fill={active ? '#F59E0B' : 'none'}
                          stroke={active ? '#F59E0B' : 'var(--text-faint)'}
                        />
                      );
                    })}
                    <span className="rt-drawer-star-val br-tabular">{vals[0]} / 5</span>
                  </div>
                ) : q.kind === 'nps' ? (
                  (() => {
                    const n = Number(vals[0]);
                    const bucket = Number.isFinite(n) ? getNpsBucket(n) : '';
                    const tone = n >= 9 ? 'promoter' : n >= 7 ? 'passive' : 'detractor';
                    return (
                      <div className="rt-drawer-nps">
                        <span className="rt-nps-pill" data-tone={tone}>
                          {vals[0]} / 10
                        </span>
                        <span className="rt-drawer-nps-label">{bucket}</span>
                      </div>
                    );
                  })()
                ) : q.kind === 'signature' && vals[0].startsWith('data:image/') ? (
                  <div className="rt-drawer-sig-frame">
                    <img src={vals[0]} alt="Respondent signature" className="rt-drawer-sig-img" />
                  </div>
                ) : q.kind === 'file_upload' ? (
                  <div className="rt-drawer-chips">
                    {vals.map((raw, i) => {
                      const ref = parseHoardFileRef(raw);
                      if (ref) {
                        return (
                          <button
                            key={`${ref.fileId}-${i}`}
                            type="button"
                            className="rt-hoard-chip"
                            onClick={() => {
                              dispatchIntent({ type: 'open-file', fileId: ref.fileId }, true);
                            }}
                            title="Open file in Boredroom"
                          >
                            <FileText size={13} />
                            <span>{ref.fileName}</span>
                            <ExternalLink size={11} />
                          </button>
                        );
                      }
                      return (
                        <span key={`${raw}-${i}`} className="br-pill">
                          <FileText size={12} /> {raw}
                        </span>
                      );
                    })}
                  </div>
                ) : q.kind === 'matrix' ? (
                  <div className="rt-drawer-matrix">
                    {Object.entries(parseMatrixAnswers(vals)).map(([rowLabel, colLabel]) => (
                      <div key={rowLabel} className="rt-drawer-matrix-row">
                        <span className="rt-drawer-matrix-key">{rowLabel}</span>
                        <span className="br-pill">{colLabel}</span>
                      </div>
                    ))}
                  </div>
                ) : q.kind === 'multi_choice' ? (
                  <div className="rt-drawer-chips">
                    {vals.map((v, i) => (
                      <span key={`${v}-${i}`} className="br-pill br-pill-accent">
                        {v}
                      </span>
                    ))}
                  </div>
                ) : q.kind === 'url' ? (
                  <a
                    href={/^https?:\/\//i.test(vals[0]) ? vals[0] : `https://${vals[0]}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rt-drawer-link"
                  >
                    {vals[0]} <ExternalLink size={12} />
                  </a>
                ) : (
                  <div className="rt-drawer-text">{vals.join(', ')}</div>
                )}
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
