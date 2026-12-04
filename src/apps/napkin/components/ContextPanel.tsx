import { useMemo } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  ListTree,
  Plus,
  X,
} from 'lucide-react';
import { cleanDisplayName, type NapkinNote } from '@/core';
import { extractHeadings, extractWikilinks } from '../markdown';
import { LocalGraphMini } from './KnowledgeGraph';

export interface ContextPanelProps {
  note: NapkinNote;
  allNotes: readonly NapkinNote[];
  notebooks: readonly string[];
  onSelectNote: (noteId: string) => void;
  onOpenWikilink: (target: string) => void;
  onExpandFullGraph: () => void;
  onJumpToHeading: (headingIndex: number) => void;
  onOpenPdfCitation: (fileId: string, page: number) => void;
  onRemovePdfCitation: (index: number) => void;
}

export function ContextPanel({
  note,
  allNotes,
  notebooks,
  onSelectNote,
  onOpenWikilink,
  onExpandFullGraph,
  onJumpToHeading,
  onOpenPdfCitation,
  onRemovePdfCitation,
}: ContextPanelProps) {
  const headings = useMemo(() => extractHeadings(note.markdown), [note.markdown]);

  const outgoingLinks = useMemo(() => {
    const targets = extractWikilinks(note.markdown);
    const titleLookup = new Map<string, NapkinNote>();
    for (const n of allNotes) {
      const k = n.title.trim().toLowerCase();
      if (k) titleLookup.set(k, n);
    }
    return targets.map((target) => ({
      target,
      existing: titleLookup.get(target.toLowerCase()) ?? null,
    }));
  }, [allNotes, note.markdown]);

  const backlinks = useMemo(() => {
    const currentTitle = note.title.trim().toLowerCase();
    if (!currentTitle) return [];

    const results: { source: NapkinNote; snippet: string }[] = [];
    for (const other of allNotes) {
      if (other.id === note.id) continue;
      const links = extractWikilinks(other.markdown);
      if (!links.some((t) => t.toLowerCase() === currentTitle)) continue;

      const lines = other.markdown.split(/\r?\n/);
      const matchingLine =
        lines.find((line) => line.toLowerCase().includes(`[[${currentTitle}`)) ?? lines[0] ?? '';
      const cleanLine = matchingLine
        .replace(/\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]/g, (_, t: string, a?: string) => a || t)
        .replace(/^[-*+#>\s]+/, '')
        .replace(/==([^=]+)==/g, '$1')
        .replace(/[*_`~]/g, '')
        .trim();
      results.push({
        source: other,
        snippet: cleanLine.length > 105 ? `${cleanLine.slice(0, 104)}…` : cleanLine,
      });
    }
    return results;
  }, [allNotes, note.id, note.title]);

  const citations = note.pdfCitations ?? [];

  return (
    <aside className="nk-context-panel" aria-label="Note context and links">
      {/* 1. Local Graph Mini-Map */}
      <LocalGraphMini
        activeNote={note}
        allNotes={allNotes}
        notebooks={notebooks}
        onSelectNote={onSelectNote}
        onExpandFullGraph={onExpandFullGraph}
      />

      {/* 2. Squint PDF Citations */}
      {citations.length > 0 && (
        <div className="nk-ctx-section">
          <div className="nk-ctx-section-head">
            <span className="nk-ctx-title-icon">
              <FileText size={12} /> PDF Citations ({citations.length})
            </span>
          </div>
          <div className="nk-ctx-list">
            {citations.map((cite, idx) => (
              <div key={`${cite.fileId}-${cite.page}-${idx}`} className="nk-citation-card">
                <div className="nk-citation-top">
                  <button
                    type="button"
                    className="nk-citation-chip"
                    onClick={() => onOpenPdfCitation(cite.fileId, cite.page)}
                    title={`Jump to page ${cite.page} in Squint`}
                  >
                    <FileText size={11} />
                    <span className="nk-truncate">{cleanDisplayName(cite.fileName)}</span>
                    <span className="nk-citation-page br-tabular">p.{cite.page}</span>
                  </button>
                  <button
                    type="button"
                    className="nk-citation-rm"
                    aria-label="Remove citation"
                    title="Remove citation"
                    onClick={() => onRemovePdfCitation(idx)}
                  >
                    <X size={11} />
                  </button>
                </div>
                {cite.excerpt && <div className="nk-citation-excerpt">“{cite.excerpt}”</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Incoming Backlinks */}
      <div className="nk-ctx-section">
        <div className="nk-ctx-section-head">
          <span className="nk-ctx-title-icon">
            <ArrowDownLeft size={12} /> Backlinks ({backlinks.length})
          </span>
        </div>
        {backlinks.length === 0 ? (
          <div className="nk-ctx-empty">
            No other notes link to <strong>{note.title.trim() || 'this note'}</strong> yet.
          </div>
        ) : (
          <div className="nk-ctx-list">
            {backlinks.map(({ source, snippet }) => (
              <button
                key={source.id}
                type="button"
                className="nk-backlink-card"
                onClick={() => onSelectNote(source.id)}
              >
                <div className="nk-backlink-head">
                  <span className="nk-backlink-title nk-truncate">
                    {source.title.trim() || 'Untitled note'}
                  </span>
                  <span className="nk-mini-badge">{source.notebook}</span>
                </div>
                {snippet && <div className="nk-backlink-snippet">{snippet}</div>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4. Outgoing Links */}
      <div className="nk-ctx-section">
        <div className="nk-ctx-section-head">
          <span className="nk-ctx-title-icon">
            <ArrowUpRight size={12} /> Outgoing Links ({outgoingLinks.length})
          </span>
        </div>
        {outgoingLinks.length === 0 ? (
          <div className="nk-ctx-empty">
            Type <code>[[Note Title]]</code> to link another page.
          </div>
        ) : (
          <div className="nk-outlink-wrap">
            {outgoingLinks.map(({ target, existing }) => (
              <button
                key={target}
                type="button"
                className="nk-outlink-chip"
                data-exists={Boolean(existing)}
                onClick={() => onOpenWikilink(target)}
                title={existing ? `Open "${target}"` : `Create new note "${target}"`}
              >
                {existing ? <ArrowUpRight size={11} /> : <Plus size={11} />}
                <span className="nk-truncate">{target}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 5. Table of Contents */}
      <div className="nk-ctx-section">
        <div className="nk-ctx-section-head">
          <span className="nk-ctx-title-icon">
            <ListTree size={12} /> Outline
          </span>
        </div>
        {headings.length === 0 ? (
          <div className="nk-ctx-empty">
            Add <code>#</code> headings to build a live outline.
          </div>
        ) : (
          <div className="nk-toc-list">
            {headings.map((h) => (
              <button
                key={h.id}
                type="button"
                className="nk-toc-item"
                data-level={h.level}
                onClick={() => onJumpToHeading(h.index)}
              >
                <span className="nk-truncate">{h.text}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
