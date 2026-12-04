import {
  CheckSquare,
  FileText,
  Link2,
  PenTool,
  Pin,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatShortDate, type NapkinNote } from '@/core';
import { extractSnippet } from '../markdown';
import { NOTE_TINTS } from '../templates';

export type NapkinSortBy = 'updated' | 'created' | 'title';

export interface NotesListPaneProps {
  label: string;
  notes: readonly NapkinNote[];
  backlinkCounts: ReadonlyMap<string, number>;
  activeNoteId: string | null;
  sortBy: NapkinSortBy;
  isTrashView: boolean;
  onChangeSort: (sort: NapkinSortBy) => void;
  onSelectNote: (noteId: string) => void;
  onTogglePin: (noteId: string) => void;
  onRestoreNote: (noteId: string) => void;
  onDeleteForever: (noteId: string) => void;
  onEmptyTrash: () => void;
  onCreateNote: () => void;
}

export function NotesListPane({
  label,
  notes,
  backlinkCounts,
  activeNoteId,
  sortBy,
  isTrashView,
  onChangeSort,
  onSelectNote,
  onTogglePin,
  onRestoreNote,
  onDeleteForever,
  onEmptyTrash,
  onCreateNote,
}: NotesListPaneProps) {
  return (
    <section className="nk-list-pane" aria-label="Notes list">
      <div className="nk-list-head">
        <div className="nk-list-head-left">
          <span className="nk-list-title nk-truncate">{label}</span>
          <span className="nk-list-count br-tabular">
            {notes.length} {notes.length === 1 ? 'note' : 'notes'}
          </span>
        </div>

        {isTrashView ? (
          notes.length > 0 && (
            <button
              type="button"
              className="br-btn br-btn-xs br-btn-danger"
              onClick={onEmptyTrash}
            >
              Empty Trash
            </button>
          )
        ) : (
          <select
            className="nk-sort-select"
            aria-label="Sort notes"
            value={sortBy}
            onChange={(e) => onChangeSort(e.target.value as NapkinSortBy)}
          >
            <option value="updated">Modified</option>
            <option value="created">Created</option>
            <option value="title">Title</option>
          </select>
        )}
      </div>

      <div className="nk-list-scroll">
        {notes.length === 0 ? (
          <div className="nk-list-empty">
            <p>{isTrashView ? 'Recently Deleted is empty.' : 'No matching notes.'}</p>
            {!isTrashView && (
              <button
                type="button"
                className="br-btn br-btn-sm br-btn-subtle"
                onClick={onCreateNote}
              >
                <Plus size={13} /> Create a new note
              </button>
            )}
          </div>
        ) : (
          notes.map((note) => {
            const selected = note.id === activeNoteId;
            const tintMeta = NOTE_TINTS.find((t) => t.id === note.tint) ?? NOTE_TINTS[0];
            const snippet = extractSnippet(note.markdown, 88);
            const totalChecks = note.checklist.length;
            const doneChecks = note.checklist.filter((c) => c.done).length;
            const backlinks = backlinkCounts.get(note.id) ?? 0;
            const sketchCount = note.sketches.length;
            const citationCount = note.pdfCitations?.length ?? 0;

            const fallbackSnippet =
              snippet ||
              (totalChecks > 0
                ? `${doneChecks} of ${totalChecks} tasks completed`
                : sketchCount > 0
                  ? `${sketchCount} sketch ${sketchCount === 1 ? 'pad' : 'pads'} attached`
                  : 'No additional text');

            return (
              <div
                key={note.id}
                role="button"
                tabIndex={0}
                draggable={!isTrashView}
                className="nk-note-card"
                data-selected={selected}
                data-tint={note.tint}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/x-napkin-note-id', note.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onClick={() => onSelectNote(note.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNote(note.id);
                  }
                }}
              >
                <div className="nk-note-card-top">
                  <div className="nk-note-card-title-row">
                    <span
                      className="nk-tint-dot"
                      style={{ background: tintMeta.dot }}
                      title={`Tint: ${tintMeta.label}`}
                    />
                    <span
                      className={`nk-note-card-title nk-truncate ${
                        note.title.trim() ? '' : 'nk-muted'
                      }`}
                    >
                      {note.title.trim() || 'Untitled note'}
                    </span>
                  </div>

                  {!isTrashView && (
                    <button
                      type="button"
                      className="nk-card-pin-btn"
                      data-pinned={note.pinned}
                      title={note.pinned ? 'Unpin' : 'Pin'}
                      aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePin(note.id);
                      }}
                    >
                      <Pin size={12} />
                    </button>
                  )}
                </div>

                <div className="nk-note-card-snippet">{fallbackSnippet}</div>

                <div className="nk-note-card-meta">
                  <span className="nk-note-card-date br-tabular">
                    {formatShortDate(note.updatedAt)}
                  </span>
                  <span className="nk-note-card-nb nk-truncate">{note.notebook}</span>

                  <div className="nk-note-card-badges">
                    {totalChecks > 0 && (
                      <span
                        className="nk-card-badge br-tabular"
                        data-complete={doneChecks === totalChecks}
                        title={`${doneChecks} of ${totalChecks} tasks done`}
                      >
                        <CheckSquare size={10} /> {doneChecks}/{totalChecks}
                      </span>
                    )}
                    {sketchCount > 0 && (
                      <span className="nk-card-badge br-tabular" title={`${sketchCount} sketch pad(s)`}>
                        <PenTool size={10} /> {sketchCount}
                      </span>
                    )}
                    {backlinks > 0 && (
                      <span className="nk-card-badge br-tabular" title={`${backlinks} backlink(s)`}>
                        <Link2 size={10} /> {backlinks}
                      </span>
                    )}
                    {citationCount > 0 && (
                      <span className="nk-card-badge" title={`${citationCount} PDF citation(s)`}>
                        <FileText size={10} />
                      </span>
                    )}
                  </div>
                </div>

                {isTrashView && (
                  <div className="nk-trash-card-actions">
                    <button
                      type="button"
                      className="br-btn br-btn-xs br-btn-subtle"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRestoreNote(note.id);
                      }}
                    >
                      <RotateCcw size={11} /> Restore
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-xs br-btn-danger"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteForever(note.id);
                      }}
                    >
                      <Trash2 size={11} /> Delete Forever
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
