import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Highlight from '@tiptap/extension-highlight';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Image from '@tiptap/extension-image';
import Typography from '@tiptap/extension-typography';
import { Placeholder } from '@tiptap/extensions';
import {
  Bold,
  CheckSquare,
  Code,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Palette,
  PanelRight,
  PenTool,
  Pin,
  Plus,
  Quote,
  Redo2,
  Strikethrough,
  Table as TableIcon,
  Underline as UnderlineIcon,
  Undo2,
} from 'lucide-react';
import { type NapkinNote, type NoteTint } from '@/core';
import { Popover } from '@/components';
import {
  extractSnippet,
  markdownToHtml,
  prosemirrorJsonToMarkdown,
} from '../markdown';
import { NOTE_TINTS } from '../templates';
import { WikiLinkExtension } from './WikiLinkExtension';

interface WikiAutocompleteState {
  query: string;
  from: number;
  to: number;
  x: number;
  y: number;
  selectedIndex: number;
}

interface HoverPreviewState {
  target: string;
  x: number;
  y: number;
  note: NapkinNote | null;
}

export interface NapkinEditorProps {
  note: NapkinNote;
  allNotes: readonly NapkinNote[];
  notebooks: readonly string[];
  contextOpen: boolean;
  onToggleContext: () => void;
  onChangeMarkdown: (nextMarkdown: string) => void;
  onChangeNotebook: (notebook: string) => void;
  onChangeTint: (tint: NoteTint) => void;
  onTogglePin: () => void;
  onOpenWikilink: (target: string) => void;
  onAddSketch: () => void;
  onRequestImageFromHoard: (insertFn: (src: string, alt: string) => void) => void;
  scrollHeadingSignal?: { index: number; tick: number } | null;
}

function fuzzyScore(text: string, query: string): number {
  const hay = text.toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  if (hay === q) return 100;
  if (hay.startsWith(q)) return 80;
  if (hay.includes(q)) return 60;
  // Subsequence match
  let qi = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (hay[i] === q[qi]) qi++;
  }
  return qi === q.length ? 30 : 0;
}

export function NapkinEditor({
  note,
  allNotes,
  notebooks,
  contextOpen,
  onToggleContext,
  onChangeMarkdown,
  onChangeNotebook,
  onChangeTint,
  onTogglePin,
  onOpenWikilink,
  onAddSketch,
  onRequestImageFromHoard,
  scrollHeadingSignal,
}: NapkinEditorProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const lastEmittedMdRef = useRef<string>(note.markdown);
  const loadedNoteIdRef = useRef<string>(note.id);
  const suppressUpdateRef = useRef(false);

  const [wikiMenu, setWikiMenu] = useState<WikiAutocompleteState | null>(null);
  const wikiMenuRef = useRef<WikiAutocompleteState | null>(null);
  wikiMenuRef.current = wikiMenu;

  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);
  const [linkPopoverQuery, setLinkPopoverQuery] = useState('');
  const [, setToolbarTick] = useState(0);
  const editorRef = useRef<Editor | null>(null);

  const allNotesRef = useRef(allNotes);
  allNotesRef.current = allNotes;

  const onChangeMarkdownRef = useRef(onChangeMarkdown);
  onChangeMarkdownRef.current = onChangeMarkdown;

  const noteTitleMap = useMemo(() => {
    const map = new Map<string, NapkinNote>();
    for (const n of allNotes) {
      const t = n.title.trim().toLowerCase();
      if (t) map.set(t, n);
    }
    return map;
  }, [allNotes]);

  const autocompleteItems = useMemo(() => {
    if (!wikiMenu) return [];
    const q = wikiMenu.query.trim();
    const scored = allNotes
      .filter((n) => n.id !== note.id && n.title.trim().length > 0)
      .map((n) => ({ note: n, score: fuzzyScore(n.title, q) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || b.note.updatedAt.localeCompare(a.note.updatedAt))
      .slice(0, 8);

    const exactExists =
      q.length > 0 &&
      allNotes.some((n) => n.title.trim().toLowerCase() === q.toLowerCase());

    const list: { kind: 'existing' | 'create'; title: string; notebook?: string; tint?: NoteTint }[] =
      scored.map((s) => ({
        kind: 'existing',
        title: s.note.title.trim(),
        notebook: s.note.notebook,
        tint: s.note.tint,
      }));

    if (q.length > 0 && !exactExists) {
      list.push({ kind: 'create', title: q });
    }
    return list;
  }, [allNotes, note.id, wikiMenu]);

  const autocompleteItemsRef = useRef(autocompleteItems);
  autocompleteItemsRef.current = autocompleteItems;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: true,
          HTMLAttributes: {
            rel: 'noopener noreferrer',
            target: '_blank',
          },
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight.configure({ multicolor: false }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Image.configure({ allowBase64: true }),
      Typography,
      Placeholder.configure({
        placeholder:
          'Start writing… Type [[ to link any note, or use Markdown (# Heading, - List, - [ ] Task, > Quote)',
      }),
      WikiLinkExtension,
    ],
    content: markdownToHtml(note.markdown),
    editorProps: {
      attributes: {
        class: 'nk-prosemirror',
      },
      handleKeyDown: (_view, event) => {
        const menu = wikiMenuRef.current;
        if (!menu) return false;
        const items = autocompleteItemsRef.current;

        if (event.key === 'Escape') {
          event.preventDefault();
          setWikiMenu(null);
          return true;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          if (items.length > 0) {
            setWikiMenu((prev) =>
              prev ? { ...prev, selectedIndex: (prev.selectedIndex + 1) % items.length } : null,
            );
          }
          return true;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          if (items.length > 0) {
            setWikiMenu((prev) =>
              prev
                ? { ...prev, selectedIndex: (prev.selectedIndex - 1 + items.length) % items.length }
                : null,
            );
          }
          return true;
        }
        if (event.key === 'Enter' || event.key === 'Tab') {
          const picked = items[menu.selectedIndex] ?? items[0];
          const liveEditor = editorRef.current;
          if (picked && liveEditor) {
            event.preventDefault();
            liveEditor
              .chain()
              .focus()
              .deleteRange({ from: menu.from, to: menu.to })
              .insertWikilink(picked.title)
              .run();
            setWikiMenu(null);
            return true;
          }
        }
        return false;
      },
    },
    onCreate: ({ editor: ed }) => {
      editorRef.current = ed;
      setToolbarTick((t) => t + 1);
    },
    onUpdate: ({ editor: ed }) => {
      editorRef.current = ed;
      setToolbarTick((t) => (t + 1) % 10000);
      if (suppressUpdateRef.current) return;
      const md = prosemirrorJsonToMarkdown(ed.getJSON());
      lastEmittedMdRef.current = md;
      onChangeMarkdownRef.current(md);

      // Check for [[ autocomplete trigger before cursor
      const { from, empty } = ed.state.selection;
      if (!empty) {
        setWikiMenu(null);
        return;
      }
      const $pos = ed.state.selection.$from;
      const textBefore = $pos.parent.textBetween(0, $pos.parentOffset, '\uFFFC', '\uFFFC');
      const match = /\[\[([^[\]\n\uFFFC]*)$/.exec(textBefore);
      if (match) {
        const triggerFrom = from - match[0].length;
        try {
          const coords = ed.view.coordsAtPos(from);
          const containerRect = wrapRef.current?.getBoundingClientRect();
          const x = containerRect
            ? Math.max(8, Math.min(containerRect.width - 280, coords.left - containerRect.left))
            : coords.left;
          const y = containerRect ? coords.bottom - containerRect.top + 6 : coords.bottom + 6;
          setWikiMenu((prev) => ({
            query: match[1] ?? '',
            from: triggerFrom,
            to: from,
            x,
            y,
            selectedIndex: prev && prev.query === (match[1] ?? '') ? prev.selectedIndex : 0,
          }));
        } catch {
          setWikiMenu(null);
        }
      } else {
        setWikiMenu(null);
      }
    },
    onSelectionUpdate: ({ editor: ed }) => {
      editorRef.current = ed;
      setToolbarTick((t) => (t + 1) % 10000);
      const { empty } = ed.state.selection;
      if (!empty) {
        setWikiMenu(null);
        return;
      }
      const $pos = ed.state.selection.$from;
      const textBefore = $pos.parent.textBetween(0, $pos.parentOffset, '\uFFFC', '\uFFFC');
      if (!/\[\[([^[\]\n\uFFFC]*)$/.test(textBefore)) {
        setWikiMenu(null);
      }
    },
  });

  editorRef.current = editor;

  // Hydrate TipTap when switching notes or when external markdown changes (e.g. template / sample load)
  useEffect(() => {
    if (!editor) return;
    const noteSwitched = loadedNoteIdRef.current !== note.id;
    const externalChange = note.markdown !== lastEmittedMdRef.current;

    if (noteSwitched || externalChange) {
      loadedNoteIdRef.current = note.id;
      lastEmittedMdRef.current = note.markdown;
      suppressUpdateRef.current = true;
      editor.commands.setContent(markdownToHtml(note.markdown), { emitUpdate: false });
      suppressUpdateRef.current = false;
      setWikiMenu(null);
      setHoverPreview(null);
    }
  }, [editor, note.id, note.markdown]);

  // Mark wikilink chips as existing vs missing visually
  useEffect(() => {
    const root = wrapRef.current;
    if (!root) return;
    const chips = root.querySelectorAll<HTMLElement>('[data-wikilink]');
    chips.forEach((chip) => {
      const target = (chip.getAttribute('data-wikilink') || '').trim().toLowerCase();
      chip.dataset.exists = noteTitleMap.has(target) ? 'true' : 'false';
    });
  }, [editor, noteTitleMap, note.markdown, note.id]);

  // Scroll to heading when clicked from TOC
  useEffect(() => {
    if (!scrollHeadingSignal || !wrapRef.current) return;
    const headings = wrapRef.current.querySelectorAll('.nk-prosemirror h1, .nk-prosemirror h2, .nk-prosemirror h3');
    const target = headings[scrollHeadingSignal.index];
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [scrollHeadingSignal]);

  const handleSelectAutocomplete = useCallback(
    (title: string) => {
      if (!editor || !wikiMenu) return;
      editor
        .chain()
        .focus()
        .deleteRange({ from: wikiMenu.from, to: wikiMenu.to })
        .insertWikilink(title)
        .run();
      setWikiMenu(null);
    },
    [editor, wikiMenu],
  );

  const handleEditorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const targetEl = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-wikilink]');
    if (targetEl) {
      e.preventDefault();
      e.stopPropagation();
      const target = (targetEl.getAttribute('data-wikilink') || targetEl.textContent || '').trim();
      if (target) {
        setHoverPreview(null);
        onOpenWikilink(target);
      }
    }
  };

  const handleEditorMouseOver = (e: React.MouseEvent<HTMLDivElement>) => {
    const targetEl = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-wikilink]');
    if (!targetEl || !wrapRef.current) return;
    const target = (targetEl.getAttribute('data-wikilink') || '').trim();
    if (!target) return;
    const chipRect = targetEl.getBoundingClientRect();
    const wrapRect = wrapRef.current.getBoundingClientRect();
    const found = noteTitleMap.get(target.toLowerCase()) ?? null;
    setHoverPreview({
      target,
      x: Math.max(8, Math.min(wrapRect.width - 280, chipRect.left - wrapRect.left)),
      y: chipRect.bottom - wrapRect.top + 8,
      note: found,
    });
  };

  const handleEditorMouseOut = (e: React.MouseEvent<HTMLDivElement>) => {
    const targetEl = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-wikilink]');
    if (targetEl) {
      setHoverPreview(null);
    }
  };

  const insertImage = useCallback(() => {
    if (!editor) return;
    onRequestImageFromHoard((src, alt) => {
      editor.chain().focus().setImage({ src, alt }).run();
    });
  }, [editor, onRequestImageFromHoard]);

  const linkCandidates = useMemo(() => {
    const q = linkPopoverQuery.trim().toLowerCase();
    return allNotes
      .filter((n) => n.id !== note.id && n.title.trim().length > 0)
      .filter((n) => !q || n.title.toLowerCase().includes(q))
      .slice(0, 8);
  }, [allNotes, linkPopoverQuery, note.id]);

  const activeTintMeta = NOTE_TINTS.find((t) => t.id === note.tint) ?? NOTE_TINTS[0];

  return (
    <div className="nk-editor-shell" ref={wrapRef}>
      {/* Inline Formatting Ribbon (Balanced 2-Row Studio Bar) */}
      <div className="nk-format-bar" role="toolbar" aria-label="Note formatting">
        <div className="nk-format-row">
          <div className="nk-format-group">
          <button
            type="button"
            className="nk-fmt-btn"
            title="Undo (⌘Z)"
            disabled={!editor?.can().undo()}
            onClick={() => editor?.chain().focus().undo().run()}
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            title="Redo (⌘⇧Z)"
            disabled={!editor?.can().redo()}
            onClick={() => editor?.chain().focus().redo().run()}
          >
            <Redo2 size={14} />
          </button>

          <span className="br-tool-sep" />

          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('bold') ?? false}
            title="Bold (⌘B)"
            onClick={() => editor?.chain().focus().toggleBold().run()}
          >
            <Bold size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('italic') ?? false}
            title="Italic (⌘I)"
            onClick={() => editor?.chain().focus().toggleItalic().run()}
          >
            <Italic size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('underline') ?? false}
            title="Underline (⌘U)"
            onClick={() => editor?.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('strike') ?? false}
            title="Strikethrough"
            onClick={() => editor?.chain().focus().toggleStrike().run()}
          >
            <Strikethrough size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('code') ?? false}
            title="Inline code"
            onClick={() => editor?.chain().focus().toggleCode().run()}
          >
            <Code size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('highlight') ?? false}
            title="Highlight (==text==)"
            onClick={() => editor?.chain().focus().toggleHighlight().run()}
          >
            <Highlighter size={14} />
          </button>

          <span className="br-tool-sep" />

          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('heading', { level: 1 }) ?? false}
            title="Heading 1"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 1 }).run()}
          >
            <Heading1 size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('heading', { level: 2 }) ?? false}
            title="Heading 2"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            <Heading2 size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('heading', { level: 3 }) ?? false}
            title="Heading 3"
            onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()}
          >
            <Heading3 size={14} />
          </button>

          <span className="br-tool-sep" />

          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('bulletList') ?? false}
            title="Bullet List"
            onClick={() => editor?.chain().focus().toggleBulletList().run()}
          >
            <List size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('orderedList') ?? false}
            title="Numbered List"
            onClick={() => editor?.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('taskList') ?? false}
            title="Inline Task List (- [ ])"
            onClick={() => editor?.chain().focus().toggleTaskList().run()}
          >
            <CheckSquare size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('blockquote') ?? false}
            title="Quote"
            onClick={() => editor?.chain().focus().toggleBlockquote().run()}
          >
            <Quote size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('codeBlock') ?? false}
            title="Code Block"
            onClick={() => editor?.chain().focus().toggleCodeBlock().run()}
          >
            <Code2 size={14} />
          </button>
          <button
            type="button"
            className="nk-fmt-btn"
            data-active={editor?.isActive('table') ?? false}
            title="Insert 3×3 Table"
            onClick={() =>
              editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
            }
          >
            <TableIcon size={14} />
          </button>
          </div>
        </div>

        <div className="nk-format-row nk-format-row-meta">
          <div className="nk-format-group">
            {/* Insert [[Wikilink]] Popover */}
            <Popover
              align="left"
              width={260}
              trigger={
                <button
                  type="button"
                  className="nk-fmt-pill-btn"
                  title="Insert [[Wikilink]] (or type [[ in editor)"
                >
                  <Link2 size={13} />
                  <span>[[Link]]</span>
                </button>
              }
            >
              {(close) => (
                <div className="nk-link-popover">
                  <div className="nk-link-popover-row">
                    <input
                      type="text"
                      className="br-input br-input-sm"
                      placeholder="Page title to link…"
                      value={linkPopoverQuery}
                      autoFocus
                      onChange={(e) => setLinkPopoverQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && linkPopoverQuery.trim()) {
                          e.preventDefault();
                          editor?.chain().focus().insertWikilink(linkPopoverQuery.trim()).run();
                          setLinkPopoverQuery('');
                          close();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="br-btn br-btn-xs br-btn-primary"
                      disabled={!linkPopoverQuery.trim()}
                      onClick={() => {
                        if (!linkPopoverQuery.trim()) return;
                        editor?.chain().focus().insertWikilink(linkPopoverQuery.trim()).run();
                        setLinkPopoverQuery('');
                        close();
                      }}
                    >
                      Insert
                    </button>
                  </div>
                  {linkCandidates.length > 0 && (
                    <div className="nk-link-popover-list">
                      <div className="br-menu-label">Existing Notes</div>
                      {linkCandidates.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          className="br-menu-item"
                          onClick={() => {
                            editor?.chain().focus().insertWikilink(n.title.trim()).run();
                            setLinkPopoverQuery('');
                            close();
                          }}
                        >
                          <span className="nk-truncate">{n.title}</span>
                          <span className="nk-mini-badge">{n.notebook}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Popover>

            <button
              type="button"
              className="nk-fmt-pill-btn"
              title="Insert Image from Hoard"
              onClick={insertImage}
            >
              <ImageIcon size={13} />
              <span>Image</span>
            </button>
            <button
              type="button"
              className="nk-fmt-pill-btn"
              title="Add Inline Sketch Pad"
              onClick={onAddSketch}
            >
              <PenTool size={13} />
              <span>Sketch</span>
            </button>
          </div>

          <div className="nk-format-right">
          {/* Paper Tint Picker */}
          <Popover
            align="right"
            width={186}
            trigger={
              <button
                type="button"
                className="nk-fmt-pill-btn"
                title={`Paper tint: ${activeTintMeta.label}`}
              >
                <span className="nk-tint-dot" style={{ background: activeTintMeta.dot }} />
                <Palette size={13} />
              </button>
            }
          >
            {(close) => (
              <div className="nk-tint-popover">
                <div className="br-menu-label">Paper Tint</div>
                <div className="nk-tint-grid">
                  {NOTE_TINTS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="nk-tint-choice"
                      data-active={note.tint === t.id}
                      onClick={() => {
                        onChangeTint(t.id);
                        close();
                      }}
                    >
                      <span className="nk-tint-dot" style={{ background: t.dot }} />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Popover>

          <select
            className="nk-notebook-select"
            aria-label="Notebook"
            value={note.notebook}
            onChange={(e) => onChangeNotebook(e.target.value)}
          >
            {notebooks.map((nb) => (
              <option key={nb} value={nb}>
                {nb}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="nk-fmt-btn"
            data-active={note.pinned}
            title={note.pinned ? 'Unpin note' : 'Pin note'}
            aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
            onClick={onTogglePin}
          >
            <Pin size={14} />
          </button>

          <button
            type="button"
            className="nk-fmt-btn"
            data-active={contextOpen}
            title="Toggle Context Panel (Local Graph, Backlinks, TOC)"
            aria-label="Toggle Context Panel"
            onClick={onToggleContext}
          >
            <PanelRight size={14} />
          </button>
          </div>
        </div>
      </div>

      {/* Contextual Table Controls */}
      {editor?.isActive('table') && (
        <div className="nk-table-bar" role="toolbar" aria-label="Table controls">
          <span className="nk-table-bar-label">Table</span>
          <button
            type="button"
            className="br-btn br-btn-xs br-btn-ghost"
            onClick={() => editor.chain().focus().addRowAfter().run()}
          >
            + Row
          </button>
          <button
            type="button"
            className="br-btn br-btn-xs br-btn-ghost"
            onClick={() => editor.chain().focus().addColumnAfter().run()}
          >
            + Column
          </button>
          <button
            type="button"
            className="br-btn br-btn-xs br-btn-ghost"
            onClick={() => editor.chain().focus().deleteRow().run()}
          >
            − Row
          </button>
          <button
            type="button"
            className="br-btn br-btn-xs br-btn-ghost"
            onClick={() => editor.chain().focus().deleteColumn().run()}
          >
            − Column
          </button>
          <button
            type="button"
            className="br-btn br-btn-xs br-btn-danger"
            onClick={() => editor.chain().focus().deleteTable().run()}
          >
            Delete Table
          </button>
        </div>
      )}

      {/* Editor Surface */}
      <div
        className="nk-editor-surface"
        onClick={handleEditorClick}
        onMouseOver={handleEditorMouseOver}
        onMouseOut={handleEditorMouseOut}
      >
        <EditorContent editor={editor} />
      </div>

      {/* Floating [[Wikilink]] Fuzzy Autocomplete Popup */}
      {wikiMenu && autocompleteItems.length > 0 && (
        <div
          className="nk-wiki-autocomplete"
          style={{ left: wikiMenu.x, top: wikiMenu.y }}
          role="listbox"
          aria-label="Link a note"
        >
          <div className="nk-wiki-ac-head">Link note</div>
          {autocompleteItems.map((item, idx) => {
            const active = idx === wikiMenu.selectedIndex;
            const tintDot =
              item.tint ? NOTE_TINTS.find((t) => t.id === item.tint)?.dot : undefined;
            return (
              <button
                key={`${item.kind}-${item.title}`}
                type="button"
                role="option"
                aria-selected={active}
                className="nk-wiki-ac-item"
                data-active={active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectAutocomplete(item.title);
                }}
              >
                {item.kind === 'create' ? (
                  <>
                    <span className="nk-wiki-ac-left">
                      <Plus size={13} style={{ color: 'var(--app-napkin)' }} />
                      <span>
                        Create <strong>[[{item.title}]]</strong>
                      </span>
                    </span>
                    <span className="nk-mini-badge">New</span>
                  </>
                ) : (
                  <>
                    <span className="nk-wiki-ac-left">
                      {tintDot && <span className="nk-tint-dot" style={{ background: tintDot }} />}
                      <span className="nk-truncate">{item.title}</span>
                    </span>
                    {item.notebook && <span className="nk-mini-badge">{item.notebook}</span>}
                  </>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Hover Preview Card for Inline Wikilinks */}
      {hoverPreview && !wikiMenu && (
        <div
          className="nk-wiki-hover-card"
          style={{ left: hoverPreview.x, top: hoverPreview.y }}
          role="tooltip"
        >
          <div className="nk-wiki-hover-title">{hoverPreview.target}</div>
          {hoverPreview.note ? (
            <>
              <div className="nk-wiki-hover-meta">
                <span>{hoverPreview.note.notebook}</span>
                {hoverPreview.note.tags.length > 0 && (
                  <span>· {hoverPreview.note.tags.map((t) => `#${t}`).join(' ')}</span>
                )}
              </div>
              <div className="nk-wiki-hover-body">
                {extractSnippet(hoverPreview.note.markdown, 150) || 'Empty note'}
              </div>
            </>
          ) : (
            <div className="nk-wiki-hover-body nk-muted">
              Note does not exist yet — click to create it in this notebook.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
