import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import {
  BarChart3,
  CalendarDays,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  ListChecks,
  MessageSquareQuote,
  Minus,
  Table as TableIcon,
} from 'lucide-react';

export interface SlashCommandMenuProps {
  editor: Editor | null;
  onOpenHoardImagePicker: () => void;
  onOpenEmbedChartModal: () => void;
  onInsertOverbookAgenda: () => void;
}

interface SlashState {
  from: number;
  to: number;
  query: string;
  top: number;
  left: number;
}

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  category: 'Basic Blocks' | 'Rich Media & Suite';
  keywords: string[];
  icon: React.ReactNode;
  run: (editor: Editor) => void;
}

export function SlashCommandMenu({
  editor,
  onOpenHoardImagePicker,
  onOpenEmbedChartModal,
  onInsertOverbookAgenda,
}: SlashCommandMenuProps) {
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const dismissedPosRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo<SlashCommandItem[]>(
    () => [
      {
        id: 'h1',
        label: 'Heading 1',
        description: 'Large section title',
        category: 'Basic Blocks',
        keywords: ['h1', 'title', 'heading', 'large'],
        icon: <Heading1 size={15} />,
        run: (ed) => ed.chain().focus().setHeading({ level: 1 }).run(),
      },
      {
        id: 'h2',
        label: 'Heading 2',
        description: 'Medium subsection heading',
        category: 'Basic Blocks',
        keywords: ['h2', 'subtitle', 'heading', 'medium'],
        icon: <Heading2 size={15} />,
        run: (ed) => ed.chain().focus().setHeading({ level: 2 }).run(),
      },
      {
        id: 'h3',
        label: 'Heading 3',
        description: 'Small topic heading',
        category: 'Basic Blocks',
        keywords: ['h3', 'heading', 'small'],
        icon: <Heading3 size={15} />,
        run: (ed) => ed.chain().focus().setHeading({ level: 3 }).run(),
      },
      {
        id: 'checklist',
        label: 'Checklist',
        description: 'Interactive to-do items with progress tracking',
        category: 'Basic Blocks',
        keywords: ['todo', 'task', 'check', 'checklist', 'checkbox'],
        icon: <ListChecks size={15} />,
        run: (ed) => ed.chain().focus().toggleTaskList().run(),
      },
      {
        id: 'callout',
        label: 'Callout',
        description: 'Highlighted info, note, warning, or tip box',
        category: 'Basic Blocks',
        keywords: ['callout', 'note', 'info', 'warning', 'tip', 'box'],
        icon: <MessageSquareQuote size={15} />,
        run: (ed) => ed.chain().focus().toggleCallout({ variant: 'info', icon: '💡' }).run(),
      },
      {
        id: 'code',
        label: 'Code Block',
        description: 'Monospace fenced snippet',
        category: 'Basic Blocks',
        keywords: ['code', 'snippet', 'pre', 'mono'],
        icon: <Code2 size={15} />,
        run: (ed) => ed.chain().focus().toggleCodeBlock().run(),
      },
      {
        id: 'table',
        label: 'Table',
        description: 'Insert a 3×3 editable table with header row',
        category: 'Basic Blocks',
        keywords: ['table', 'grid', 'rows', 'columns'],
        icon: <TableIcon size={15} />,
        run: (ed) =>
          ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      },
      {
        id: 'divider',
        label: 'Divider',
        description: 'Clean horizontal section rule',
        category: 'Basic Blocks',
        keywords: ['hr', 'divider', 'line', 'rule', 'separator'],
        icon: <Minus size={15} />,
        run: (ed) => ed.chain().focus().setHorizontalRule().run(),
      },
      {
        id: 'image',
        label: 'Image from Hoard',
        description: 'Pick an image from Hoard or upload from computer',
        category: 'Rich Media & Suite',
        keywords: ['image', 'photo', 'picture', 'hoard', 'upload'],
        icon: <ImageIcon size={15} />,
        run: () => onOpenHoardImagePicker(),
      },
      {
        id: 'chart',
        label: 'Embed Cellmate Chart',
        description: 'Insert a live-linked SVG chart & KPI card from Cellmate',
        category: 'Rich Media & Suite',
        keywords: ['chart', 'cellmate', 'graph', 'kpi', 'sheet', 'embed'],
        icon: <BarChart3 size={15} />,
        run: () => onOpenEmbedChartModal(),
      },
      {
        id: 'overbook-agenda',
        label: "Insert Today's Overbook Agenda",
        description: 'Pull scheduled meetings from Overbook into a checklist',
        category: 'Rich Media & Suite',
        keywords: ['overbook', 'agenda', 'calendar', 'meeting', 'today', 'schedule'],
        icon: <CalendarDays size={15} />,
        run: () => onInsertOverbookAgenda(),
      },
    ],
    [onInsertOverbookAgenda, onOpenEmbedChartModal, onOpenHoardImagePicker],
  );

  const filtered = useMemo(() => {
    if (!slash) return [];
    const q = slash.query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.includes(q)),
    );
  }, [items, slash]);

  useEffect(() => {
    setActiveIdx(0);
  }, [slash?.query]);

  useEffect(() => {
    if (!slash) return;
    const activeEl = listRef.current?.querySelector(`[data-slash-idx="${activeIdx}"]`);
    if (activeEl instanceof HTMLElement) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIdx, slash]);

  const executeItem = useCallback(
    (item: SlashCommandItem) => {
      if (!editor || !slash) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: slash.from, to: slash.to })
        .run();
      setSlash(null);
      dismissedPosRef.current = null;
      item.run(editor);
    },
    [editor, slash],
  );

  useEffect(() => {
    if (!editor) return;

    const inspectSelection = () => {
      if (editor.isDestroyed || !editor.isFocused) {
        setSlash(null);
        return;
      }
      const { selection } = editor.state;
      if (!selection.empty || editor.isActive('codeBlock')) {
        setSlash(null);
        return;
      }

      const $from = selection.$from;
      const parent = $from.parent;
      if (!parent.isTextblock) {
        setSlash(null);
        return;
      }

      const textBefore = parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC');
      // Match `/` at line start or preceded by whitespace, followed by 0..24 non-space chars
      const match = /(?:^|\s)\/([^\s/]{0,24})$/.exec(textBefore);
      if (!match) {
        dismissedPosRef.current = null;
        setSlash(null);
        return;
      }

      const slashOffsetInMatch = match[0].lastIndexOf('/');
      const matchStartInParent = match.index + slashOffsetInMatch;
      const from = $from.start() + matchStartInParent;
      const to = selection.from;

      if (dismissedPosRef.current === from) {
        setSlash(null);
        return;
      }

      try {
        const coords = editor.view.coordsAtPos(to);
        const menuH = 310;
        const spaceBelow = window.innerHeight - coords.bottom;
        const top = spaceBelow > menuH ? coords.bottom + 8 : Math.max(58, coords.top - menuH - 8);
        const left = Math.min(Math.max(12, coords.left), window.innerWidth - 310);
        setSlash({
          from,
          to,
          query: match[1] ?? '',
          top,
          left,
        });
      } catch {
        setSlash(null);
      }
    };

    const onBlur = () => {
      setTimeout(() => {
        if (!editor.isDestroyed && !editor.isFocused) {
          setSlash(null);
        }
      }, 150);
    };

    editor.on('selectionUpdate', inspectSelection);
    editor.on('update', inspectSelection);
    editor.on('blur', onBlur);
    return () => {
      editor.off('selectionUpdate', inspectSelection);
      editor.off('update', inspectSelection);
      editor.off('blur', onBlur);
    };
  }, [editor]);

  // Capture ArrowUp / ArrowDown / Enter / Escape before ProseMirror handles them
  useEffect(() => {
    if (!editor || !slash) return;
    const dom = editor.view.dom;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismissedPosRef.current = slash.from;
        setSlash(null);
        return;
      }
      if (filtered.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx((i) => (i + 1) % filtered.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        const target = filtered[activeIdx];
        if (target) {
          e.preventDefault();
          e.stopPropagation();
          executeItem(target);
        }
      }
    };

    dom.addEventListener('keydown', onKeyDown, true);
    return () => dom.removeEventListener('keydown', onKeyDown, true);
  }, [activeIdx, editor, executeItem, filtered, slash]);

  if (!editor || !slash) return null;

  return (
    <div
      ref={listRef}
      className="tp-slash-menu br-no-print"
      style={{ top: slash.top, left: slash.left }}
      role="listbox"
      aria-label="Insert block"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="tp-slash-header">
        <span>Insert Block</span>
        <span className="tp-slash-hint">↑↓ · ↵ · Esc</span>
      </div>

      {filtered.length === 0 ? (
        <div className="tp-slash-empty">No matching blocks for “/{slash.query}”</div>
      ) : (
        <div className="tp-slash-list">
          {filtered.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={idx === activeIdx}
              data-slash-idx={idx}
              data-active={idx === activeIdx}
              className="tp-slash-item"
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => executeItem(item)}
            >
              <span className="tp-slash-icon">{item.icon}</span>
              <span className="tp-slash-text">
                <span className="tp-slash-label">{item.label}</span>
                <span className="tp-slash-desc">{item.description}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
