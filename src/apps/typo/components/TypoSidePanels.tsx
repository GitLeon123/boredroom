import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  CornerDownRight,
  Link2,
  ListTree,
  MessageSquare,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  cleanDisplayName,
  formatRelativeDate,
  type CellmateWorkbook,
  type HumorDial,
  type TypoComment,
} from '@/core';
import { Modal, SegmentedControl } from '@/components';
import { useWorkspace } from '@/storage';
import {
  extractChartsFromWorkbook,
  type AvailableCellmateChart,
  type JargonMatch,
  type OutlineHeading,
} from '../typoUtils';

// ---------------------------------------------------------------------------
// 1. Find & Replace Bar (⌘F)
// ---------------------------------------------------------------------------

export interface FindReplaceBarProps {
  open: boolean;
  query: string;
  onQueryChange: (q: string) => void;
  replaceText: string;
  onReplaceTextChange: (r: string) => void;
  matchCase: boolean;
  onToggleMatchCase: () => void;
  matchCount: number;
  activeIndex: number;
  onPrev: () => void;
  onNext: () => void;
  onReplaceCurrent: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export function FindReplaceBar({
  open,
  query,
  onQueryChange,
  replaceText,
  onReplaceTextChange,
  matchCase,
  onToggleMatchCase,
  matchCount,
  activeIndex,
  onPrev,
  onNext,
  onReplaceCurrent,
  onReplaceAll,
  onClose,
}: FindReplaceBarProps) {
  const findInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => {
        findInputRef.current?.focus();
        findInputRef.current?.select();
      }, 0);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="tp-find-bar br-no-print"
      role="region"
      aria-label="Find and Replace"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="tp-find-group">
        <Search size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        <input
          ref={findInputRef}
          type="text"
          className="br-input br-input-sm tp-find-input"
          placeholder="Find in document…"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) onPrev();
              else onNext();
            }
          }}
        />
        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-xs"
          data-active={matchCase}
          onClick={onToggleMatchCase}
          title="Match case"
          aria-label="Match case"
        >
          Aa
        </button>
        <span className="tp-find-count br-tabular">
          {matchCount > 0 ? `${activeIndex + 1} / ${matchCount}` : query ? '0 / 0' : ''}
        </span>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          disabled={matchCount === 0}
          onClick={onPrev}
          title="Previous match (Shift+Enter)"
          aria-label="Previous match"
        >
          <ArrowUp size={13} />
        </button>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          disabled={matchCount === 0}
          onClick={onNext}
          title="Next match (Enter)"
          aria-label="Next match"
        >
          <ArrowDown size={13} />
        </button>
      </div>

      <div className="tp-find-group">
        <input
          type="text"
          className="br-input br-input-sm tp-find-input"
          placeholder="Replace with…"
          value={replaceText}
          onChange={(e) => onReplaceTextChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && matchCount > 0) {
              e.preventDefault();
              onReplaceCurrent();
            }
          }}
        />
        <button
          type="button"
          className="br-btn br-btn-subtle br-btn-xs"
          disabled={matchCount === 0}
          onClick={onReplaceCurrent}
        >
          Replace
        </button>
        <button
          type="button"
          className="br-btn br-btn-subtle br-btn-xs"
          disabled={matchCount === 0}
          onClick={onReplaceAll}
        >
          Replace All
        </button>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          onClick={onClose}
          aria-label="Close Find and Replace"
          title="Close (Esc)"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Outline Sidebar (Left TOC + Checklist Progress)
// ---------------------------------------------------------------------------

export interface OutlineSidebarProps {
  open: boolean;
  headings: OutlineHeading[];
  activePos: number;
  checklistDone: number;
  checklistTotal: number;
  onJumpToHeading: (pos: number) => void;
  onClose: () => void;
}

export function OutlineSidebar({
  open,
  headings,
  activePos,
  checklistDone,
  checklistTotal,
  onJumpToHeading,
  onClose,
}: OutlineSidebarProps) {
  if (!open) return null;

  const pct = checklistTotal > 0 ? Math.round((checklistDone / checklistTotal) * 100) : 0;

  // Determine active heading (last heading at or before cursor)
  let activeHeadingId: string | null = null;
  for (const h of headings) {
    if (h.pos <= activePos + 2) {
      activeHeadingId = h.id;
    }
  }

  return (
    <aside className="tp-side-panel tp-side-left br-no-print" aria-label="Document Outline">
      <div className="tp-side-header">
        <div className="tp-side-title">
          <ListTree size={14} style={{ color: 'var(--accent)' }} />
          <span>Outline</span>
        </div>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          onClick={onClose}
          aria-label="Close Outline"
        >
          <X size={14} />
        </button>
      </div>

      <div className="tp-side-body">
        {checklistTotal > 0 && (
          <div className="tp-checklist-card">
            <div className="tp-checklist-card-top">
              <span>Checklist Progress</span>
              <span className="br-tabular">
                {checklistDone}/{checklistTotal} ({pct}%)
              </span>
            </div>
            <div className="tp-progress-track">
              <div className="tp-progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        {headings.length === 0 ? (
          <div className="tp-side-empty">
            Add <strong>Heading 1–3</strong> blocks to build a live clickable table of contents.
          </div>
        ) : (
          <nav className="tp-outline-list" aria-label="Headings">
            {headings.map((h) => (
              <button
                key={h.id}
                type="button"
                className="tp-outline-item"
                data-level={h.level}
                data-active={h.id === activeHeadingId}
                onClick={() => onJumpToHeading(h.pos)}
              >
                {h.text}
              </button>
            ))}
          </nav>
        )}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// 3. Comments Drawer (Open | Resolved | All + Threaded Replies)
// ---------------------------------------------------------------------------

export interface CommentsDrawerProps {
  open: boolean;
  comments: TypoComment[];
  pendingAnchor: string | null;
  activeCommentId: string | null;
  currentAuthor: string;
  onAddComment: (body: string, anchorText: string) => void;
  onAddReply: (commentId: string, body: string) => void;
  onToggleResolve: (commentId: string) => void;
  onDeleteComment: (commentId: string) => void;
  onJumpToAnchor: (comment: TypoComment) => void;
  onClearPendingAnchor: () => void;
  onClose: () => void;
}

function authorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Y';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function CommentsDrawer({
  open,
  comments,
  pendingAnchor,
  activeCommentId,
  currentAuthor,
  onAddComment,
  onAddReply,
  onToggleResolve,
  onDeleteComment,
  onJumpToAnchor,
  onClearPendingAnchor,
  onClose,
}: CommentsDrawerProps) {
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [draftBody, setDraftBody] = useState('');
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open && pendingAnchor) {
      setTimeout(() => composerRef.current?.focus(), 20);
    }
  }, [open, pendingAnchor]);

  if (!open) return null;

  const openCount = comments.filter((c) => !c.resolved).length;
  const resolvedCount = comments.length - openCount;
  const filtered = comments.filter((c) => {
    if (filter === 'open') return !c.resolved;
    if (filter === 'resolved') return c.resolved;
    return true;
  });

  const submitNewComment = () => {
    const trimmed = draftBody.trim();
    if (!trimmed) return;
    onAddComment(trimmed, pendingAnchor ?? '');
    setDraftBody('');
    onClearPendingAnchor();
  };

  return (
    <aside className="tp-side-panel tp-side-right br-no-print" aria-label="Comments">
      <div className="tp-side-header">
        <div className="tp-side-title">
          <MessageSquare size={14} style={{ color: 'var(--accent)' }} />
          <span>Comments</span>
          <span className="br-pill br-tabular">{openCount}</span>
        </div>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          onClick={onClose}
          aria-label="Close Comments"
        >
          <X size={14} />
        </button>
      </div>

      <div className="tp-side-subhead">
        <SegmentedControl<'open' | 'resolved' | 'all'>
          ariaLabel="Filter comments"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: 'Open', badge: openCount },
            { value: 'resolved', label: 'Resolved', badge: resolvedCount },
            { value: 'all', label: 'All', badge: comments.length },
          ]}
        />
      </div>

      <div className="tp-side-body">
        {/* Composer */}
        <div className="tp-comment-composer">
          {pendingAnchor && (
            <div className="tp-comment-anchor-preview">
              <span>“{pendingAnchor.slice(0, 90)}{pendingAnchor.length > 90 ? '…' : ''}”</span>
              <button
                type="button"
                className="tp-mini-btn"
                onClick={onClearPendingAnchor}
                title="Clear selection anchor"
              >
                <X size={11} />
              </button>
            </div>
          )}
          <textarea
            ref={composerRef}
            className="br-textarea tp-comment-textarea"
            placeholder={
              pendingAnchor
                ? 'Comment on selected text… (⌘Enter to post)'
                : `Add a comment as ${currentAuthor}… (⌘Enter to post)`
            }
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                submitNewComment();
              }
            }}
          />
          <div className="tp-comment-composer-foot">
            <span className="tp-muted-hint">Select text to anchor inline</span>
            <button
              type="button"
              className="br-btn br-btn-primary br-btn-xs"
              disabled={!draftBody.trim()}
              onClick={submitNewComment}
            >
              <Send size={11} /> Post
            </button>
          </div>
        </div>

        {/* Thread list */}
        {filtered.length === 0 ? (
          <div className="tp-side-empty">
            {filter === 'open'
              ? 'No open comments. Select any phrase in the document to start a thread.'
              : 'No comments in this view.'}
          </div>
        ) : (
          <div className="tp-comment-list">
            {filtered.map((cmt) => (
              <div
                key={cmt.id}
                className="tp-comment-card"
                data-resolved={cmt.resolved}
                data-active={cmt.id === activeCommentId}
              >
                <div className="tp-comment-card-head">
                  <div className="tp-comment-author">
                    <span className="tp-avatar">{authorInitials(cmt.author)}</span>
                    <div>
                      <div className="tp-comment-author-name">{cmt.author}</div>
                      <div className="tp-comment-time">{formatRelativeDate(cmt.createdAt)}</div>
                    </div>
                  </div>
                  <div className="tp-comment-card-actions">
                    <button
                      type="button"
                      className="tp-mini-btn"
                      title={cmt.resolved ? 'Reopen thread' : 'Resolve thread'}
                      onClick={() => onToggleResolve(cmt.id)}
                    >
                      {cmt.resolved ? <RotateCcw size={12} /> : <Check size={12} />}
                    </button>
                    <button
                      type="button"
                      className="tp-mini-btn tp-mini-btn-danger"
                      title="Delete comment"
                      onClick={() => onDeleteComment(cmt.id)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {cmt.anchorText && (
                  <button
                    type="button"
                    className="tp-comment-quote"
                    onClick={() => onJumpToAnchor(cmt)}
                    title="Jump to anchored text"
                  >
                    <CornerDownRight size={11} />
                    <span>{cmt.anchorText}</span>
                  </button>
                )}

                <div className="tp-comment-body">{cmt.body}</div>

                {/* Threaded Replies */}
                {cmt.replies.length > 0 && (
                  <div className="tp-comment-replies">
                    {cmt.replies.map((rep) => (
                      <div key={rep.id} className="tp-comment-reply">
                        <div className="tp-comment-reply-head">
                          <strong>{rep.author}</strong>
                          <span>{formatRelativeDate(rep.createdAt)}</span>
                        </div>
                        <div className="tp-comment-reply-body">{rep.body}</div>
                      </div>
                    ))}
                  </div>
                )}

                {replyOpenId === cmt.id ? (
                  <div className="tp-reply-box">
                    <input
                      type="text"
                      className="br-input br-input-sm"
                      placeholder="Write a reply…"
                      value={replyDraft}
                      autoFocus
                      onChange={(e) => setReplyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && replyDraft.trim()) {
                          e.preventDefault();
                          onAddReply(cmt.id, replyDraft.trim());
                          setReplyDraft('');
                          setReplyOpenId(null);
                        } else if (e.key === 'Escape') {
                          setReplyOpenId(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="br-btn br-btn-primary br-btn-xs"
                      disabled={!replyDraft.trim()}
                      onClick={() => {
                        if (!replyDraft.trim()) return;
                        onAddReply(cmt.id, replyDraft.trim());
                        setReplyDraft('');
                        setReplyOpenId(null);
                      }}
                    >
                      Reply
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="tp-reply-trigger"
                    onClick={() => {
                      setReplyOpenId(cmt.id);
                      setReplyDraft('');
                    }}
                  >
                    Reply…
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// 4. Jargon Detox Linter Drawer
// ---------------------------------------------------------------------------

export interface JargonDetoxDrawerProps {
  open: boolean;
  matches: JargonMatch[];
  humor: HumorDial;
  onFocusMatch: (match: JargonMatch) => void;
  onFixOne: (match: JargonMatch) => void;
  onFixAll: () => void;
  onClose: () => void;
}

export function JargonDetoxDrawer({
  open,
  matches,
  humor,
  onFocusMatch,
  onFixOne,
  onFixAll,
  onClose,
}: JargonDetoxDrawerProps) {
  if (!open) return null;

  return (
    <aside className="tp-side-panel tp-side-right br-no-print" aria-label="Jargon Detox Linter">
      <div className="tp-side-header">
        <div className="tp-side-title">
          <Sparkles size={14} style={{ color: 'var(--warning)' }} />
          <span>Jargon Detox</span>
          <span className="br-pill br-tabular">{matches.length}</span>
        </div>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          onClick={onClose}
          aria-label="Close Jargon Detox"
        >
          <X size={14} />
        </button>
      </div>

      <div className="tp-side-body">
        {matches.length === 0 ? (
          <div className="tp-jargon-clean">
            <CheckCircle2 size={28} style={{ color: 'var(--success)' }} />
            <div className="tp-jargon-clean-title">Zero corporate jargon detected</div>
            <p className="tp-jargon-clean-sub">
              {humor === 'full'
                ? 'Refreshingly human prose. Not a single "synergize" or "circle back" in sight.'
                : 'No buzzword matches found in the active document.'}
            </p>
          </div>
        ) : (
          <>
            <div className="tp-jargon-banner">
              <div>
                <div className="tp-jargon-banner-title">
                  {matches.length} buzzword{matches.length === 1 ? '' : 's'} spotted
                </div>
                <div className="tp-jargon-banner-sub">
                  {humor === 'full'
                    ? 'Translate boardroom fog back into human English.'
                    : 'Replace idioms with clear, direct wording.'}
                </div>
              </div>
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-xs"
                onClick={onFixAll}
              >
                <Wand2 size={12} /> Fix All
              </button>
            </div>

            <div className="tp-jargon-list">
              {matches.map((m) => (
                <div key={m.id} className="tp-jargon-card">
                  <div className="tp-jargon-card-top">
                    <button
                      type="button"
                      className="tp-jargon-diff"
                      onClick={() => onFocusMatch(m)}
                      title="Highlight in document"
                    >
                      <span className="tp-jargon-bad">{m.matched}</span>
                      <span className="tp-jargon-arrow">→</span>
                      <span className="tp-jargon-good">{m.replacement}</span>
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-subtle br-btn-xs"
                      onClick={() => onFixOne(m)}
                    >
                      Fix
                    </button>
                  </div>
                  <div className="tp-jargon-context">{m.context}</div>
                  {humor === 'full' && <div className="tp-jargon-quip">{m.quip}</div>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// 5. Embed Cellmate Chart Modal
// ---------------------------------------------------------------------------

export interface EmbedChartModalProps {
  open: boolean;
  onClose: () => void;
  onSelectChart: (chart: {
    fileId: string;
    sheetName: string;
    chartId: string;
    title: string;
    kind: string;
    data: { label: string; value: number; color?: string }[];
  }) => void;
}

export function EmbedChartModal({ open, onClose, onSelectChart }: EmbedChartModalProps) {
  const { files, drive } = useWorkspace();
  const [charts, setCharts] = useState<AvailableCellmateChart[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    const load = async () => {
      const cellFiles = files.filter((f) => f.app === 'cellmate' && !f.trashed && !f.hidden);
      const found: AvailableCellmateChart[] = [];
      for (const meta of cellFiles) {
        const wb = await drive.getDocument<CellmateWorkbook>(meta.id);
        if (wb) {
          found.push(...extractChartsFromWorkbook(meta.id, cleanDisplayName(meta.name), wb));
        }
      }
      if (active) {
        setCharts(found);
        setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [drive, files, open]);

  const insertSampleKpiChart = () => {
    onSelectChart({
      fileId: '',
      sheetName: 'Q4 Snapshot',
      chartId: 'sample_kpi',
      title: 'Q4 Spend Snapshot ($)',
      kind: 'bar',
      data: [
        { label: 'Coffee & Oat', value: 1480, color: '#1D9A6C' },
        { label: 'Edge Compute', value: 4120, color: '#0071E3' },
        { label: 'Standing Desks', value: 2950, color: '#6366F1' },
        { label: 'Bagels', value: 1040, color: '#D97706' },
      ],
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Embed Live Cellmate Chart"
      subtitle="Link a live SVG chart card directly from any Cellmate workbook in Hoard."
      size="md"
      footer={
        <>
          <button
            type="button"
            className="br-btn br-btn-subtle"
            style={{ marginRight: 'auto' }}
            onClick={insertSampleKpiChart}
          >
            Insert Sample KPI Card
          </button>
          <button type="button" className="br-btn br-btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </>
      }
    >
      {loading ? (
        <div className="tp-side-empty">Evaluating Cellmate workbooks…</div>
      ) : charts.length === 0 ? (
        <div className="tp-side-empty">
          No Cellmate workbooks with charts found in Hoard yet. Create a spreadsheet in{' '}
          <strong>Cellmate</strong> or click <em>Insert Sample KPI Card</em> below.
        </div>
      ) : (
        <div className="br-picker-list">
          {charts.map((c) => (
            <button
              key={`${c.fileId}_${c.chartId}`}
              type="button"
              className="br-picker-row"
              onClick={() => {
                onSelectChart({
                  fileId: c.fileId,
                  sheetName: c.sheetName,
                  chartId: c.chartId,
                  title: c.title,
                  kind: c.kind,
                  data: c.data,
                });
                onClose();
              }}
            >
              <div className="br-picker-row-main">
                <span className="tp-slash-icon">
                  <BarChart3 size={15} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="br-picker-row-title">{c.title}</div>
                  <div className="br-picker-row-meta">
                    {c.fileName} · {c.sheetName} · {c.data.length} points
                  </div>
                </div>
              </div>
              <span className="br-pill">{c.kind}</span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// 6. Link Modal
// ---------------------------------------------------------------------------

export interface LinkModalProps {
  open: boolean;
  initialUrl: string;
  initialText: string;
  hasExistingLink: boolean;
  onClose: () => void;
  onApply: (url: string, text?: string) => void;
  onRemove: () => void;
}

export function LinkModal({
  open,
  initialUrl,
  initialText,
  hasExistingLink,
  onClose,
  onApply,
  onRemove,
}: LinkModalProps) {
  const [url, setUrl] = useState(initialUrl);
  const [text, setText] = useState(initialText);

  useEffect(() => {
    if (open) {
      setUrl(initialUrl);
      setText(initialText);
    }
  }, [initialText, initialUrl, open]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = url.trim();
    if (!cleaned) return;
    const safeUrl =
      /^https?:\/\//i.test(cleaned) || /^mailto:/i.test(cleaned) || cleaned.startsWith('#')
        ? cleaned
        : `https://${cleaned}`;
    onApply(safeUrl, text.trim() || undefined);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={hasExistingLink ? 'Edit Hyperlink' : 'Insert Hyperlink'}
      size="sm"
      footer={
        <>
          {hasExistingLink && (
            <button
              type="button"
              className="br-btn br-btn-danger"
              style={{ marginRight: 'auto' }}
              onClick={() => {
                onRemove();
                onClose();
              }}
            >
              Remove Link
            </button>
          )}
          <button type="button" className="br-btn br-btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="tp-link-form"
            className="br-btn br-btn-primary"
            disabled={!url.trim()}
          >
            <Link2 size={14} /> Apply
          </button>
        </>
      }
    >
      <form id="tp-link-form" className="tp-link-form" onSubmit={handleSubmit}>
        <label className="tp-field-label">
          <span>URL</span>
          <input
            type="text"
            className="br-input"
            placeholder="https://example.com"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            autoFocus
          />
        </label>
        <label className="tp-field-label">
          <span>Display text (optional)</span>
          <input
            type="text"
            className="br-input"
            placeholder="Link label…"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
      </form>
    </Modal>
  );
}
