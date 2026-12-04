import { useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  Folder,
  Hash,
  Pencil,
  Pin,
  Plus,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { NapkinNote } from '@/core';
import { getNotebookColor, isDailyNote } from '../templates';

export type NapkinFilter =
  | { kind: 'all' }
  | { kind: 'pinned' }
  | { kind: 'daily' }
  | { kind: 'trash' }
  | { kind: 'notebook'; notebook: string }
  | { kind: 'tag'; tag: string };

export interface NapkinSidebarProps {
  notes: readonly NapkinNote[];
  trashedNotes: readonly NapkinNote[];
  notebooks: readonly string[];
  filter: NapkinFilter;
  onChangeFilter: (next: NapkinFilter) => void;
  onCreateNotebook: (name: string) => void;
  onRenameNotebook: (oldName: string, newName: string) => void;
  onDeleteNotebook: (name: string) => void;
  onDropNoteOnNotebook: (noteId: string, notebook: string) => void;
  onOpenDailyNote: () => void;
}

export function NapkinSidebar({
  notes,
  trashedNotes,
  notebooks,
  filter,
  onChangeFilter,
  onCreateNotebook,
  onRenameNotebook,
  onDeleteNotebook,
  onDropNoteOnNotebook,
  onOpenDailyNote,
}: NapkinSidebarProps) {
  const [newNbName, setNewNbName] = useState('');
  const [renamingNb, setRenamingNb] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [dragOverNb, setDragOverNb] = useState<string | null>(null);

  const pinnedCount = useMemo(() => notes.filter((n) => n.pinned).length, [notes]);
  const dailyCount = useMemo(() => notes.filter((n) => isDailyNote(n)).length, [notes]);

  const notebookCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      map.set(n.notebook, (map.get(n.notebook) ?? 0) + 1);
    }
    return map;
  }, [notes]);

  const tagCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      for (const tag of n.tags) {
        map.set(tag, (map.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [notes]);

  const handleCreateSubmit = () => {
    const trimmed = newNbName.trim();
    if (!trimmed) return;
    onCreateNotebook(trimmed);
    setNewNbName('');
  };

  const commitRename = () => {
    if (!renamingNb) return;
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== renamingNb) {
      onRenameNotebook(renamingNb, trimmed);
    }
    setRenamingNb(null);
    setRenameDraft('');
  };

  return (
    <aside className="nk-sidebar" aria-label="Notebooks and Tags">
      <div className="nk-sidebar-scroll">
        {/* Smart Views */}
        <div className="nk-side-group">
          <button
            type="button"
            className="nk-side-row"
            data-active={filter.kind === 'all'}
            onClick={() => onChangeFilter({ kind: 'all' })}
          >
            <span className="nk-side-row-left">
              <StickyNote size={14} />
              <span>All Notes</span>
            </span>
            <span className="nk-side-count br-tabular">{notes.length}</span>
          </button>

          <button
            type="button"
            className="nk-side-row"
            data-active={filter.kind === 'pinned'}
            onClick={() => onChangeFilter({ kind: 'pinned' })}
          >
            <span className="nk-side-row-left">
              <Pin size={14} />
              <span>Pinned</span>
            </span>
            <span className="nk-side-count br-tabular">{pinnedCount}</span>
          </button>

          <button
            type="button"
            className="nk-side-row"
            data-active={filter.kind === 'daily'}
            onClick={() => onChangeFilter({ kind: 'daily' })}
          >
            <span className="nk-side-row-left">
              <CalendarDays size={14} />
              <span>Daily Notes</span>
            </span>
            <span className="nk-side-count br-tabular">{dailyCount}</span>
          </button>

          <button
            type="button"
            className="nk-side-row"
            data-active={filter.kind === 'trash'}
            onClick={() => onChangeFilter({ kind: 'trash' })}
          >
            <span className="nk-side-row-left">
              <Trash2 size={14} />
              <span>Recently Deleted</span>
            </span>
            {trashedNotes.length > 0 && (
              <span className="nk-side-count br-tabular">{trashedNotes.length}</span>
            )}
          </button>
        </div>

        {/* Notebooks */}
        <div className="nk-side-section">
          <div className="nk-side-heading">Notebooks</div>
          <div className="nk-side-group">
            {notebooks.map((nb) => {
              const active = filter.kind === 'notebook' && filter.notebook === nb;
              const isRenaming = renamingNb === nb;
              const color = getNotebookColor(nb, notebooks);
              const count = notebookCounts.get(nb) ?? 0;

              if (isRenaming) {
                return (
                  <div key={nb} className="nk-nb-rename-row">
                    <input
                      type="text"
                      className="br-input br-input-sm"
                      value={renameDraft}
                      autoFocus
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitRename();
                        if (e.key === 'Escape') {
                          setRenamingNb(null);
                          setRenameDraft('');
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      title="Save name"
                      onClick={commitRename}
                    >
                      <Check size={13} />
                    </button>
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      title="Cancel"
                      onClick={() => {
                        setRenamingNb(null);
                        setRenameDraft('');
                      }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              }

              return (
                <div
                  key={nb}
                  className="nk-nb-item-wrap"
                  data-dragover={dragOverNb === nb}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('text/x-napkin-note-id')) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setDragOverNb(nb);
                    }
                  }}
                  onDragLeave={() => setDragOverNb((prev) => (prev === nb ? null : prev))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverNb(null);
                    const noteId = e.dataTransfer.getData('text/x-napkin-note-id');
                    if (noteId) onDropNoteOnNotebook(noteId, nb);
                  }}
                >
                  <button
                    type="button"
                    className="nk-side-row nk-nb-row"
                    data-active={active}
                    onClick={() => onChangeFilter({ kind: 'notebook', notebook: nb })}
                  >
                    <span className="nk-side-row-left">
                      <span className="nk-nb-dot" style={{ background: color }} />
                      <Folder size={13} style={{ flexShrink: 0, opacity: 0.72 }} />
                      <span className="nk-truncate">{nb}</span>
                    </span>
                    <span className="nk-side-count br-tabular">{count}</span>
                  </button>

                  <div className="nk-nb-hover-actions">
                    <button
                      type="button"
                      className="nk-nb-action-btn"
                      title={`Rename "${nb}"`}
                      aria-label={`Rename ${nb}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingNb(nb);
                        setRenameDraft(nb);
                      }}
                    >
                      <Pencil size={11} />
                    </button>
                    {notebooks.length > 1 && (
                      <button
                        type="button"
                        className="nk-nb-action-btn nk-danger-icon"
                        title={`Delete "${nb}" (moves notes to another notebook)`}
                        aria-label={`Delete ${nb}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteNotebook(nb);
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Inline New Notebook */}
          <div className="nk-new-nb-row">
            <Plus size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              type="text"
              className="nk-new-nb-input"
              placeholder="New notebook…"
              value={newNbName}
              onChange={(e) => setNewNbName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleCreateSubmit();
                }
              }}
            />
          </div>
        </div>

        {/* Tags Cloud */}
        {tagCounts.length > 0 && (
          <div className="nk-side-section">
            <div className="nk-side-heading">Tags</div>
            <div className="nk-tag-cloud">
              {tagCounts.map(([tag, count]) => {
                const active = filter.kind === 'tag' && filter.tag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    className="nk-tag-chip"
                    data-active={active}
                    onClick={() =>
                      onChangeFilter(active ? { kind: 'all' } : { kind: 'tag', tag })
                    }
                  >
                    <Hash size={10} />
                    <span>{tag}</span>
                    <span className="nk-tag-chip-count br-tabular">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Footer Daily Note Trigger */}
      <div className="nk-sidebar-foot">
        <button
          type="button"
          className="br-btn br-btn-sm br-btn-subtle nk-daily-foot-btn"
          onClick={onOpenDailyNote}
          title="Open or create today's Daily Note (Ctrl/Cmd+Shift+D)"
        >
          <CalendarDays size={13} />
          <span>Today’s Daily Note</span>
          <span className="br-kbd" style={{ marginLeft: 'auto', fontSize: 10 }}>
            ⌘⇧D
          </span>
        </button>
      </div>
    </aside>
  );
}
