import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckSquare,
  Copy,
  Download,
  FileText,
  GitFork,
  Hash,
  LayoutTemplate,
  Mail,
  PanelLeft,
  PanelRight,
  PenTool,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  cleanDisplayName,
  formatRelativeDate,
  nowIso,
  toDateKey,
  triggerDownloadText,
  uid,
  type CrossAppIntent,
  type FileMeta,
  type NapkinNote,
  type NapkinSketch,
  type NapkinWorkspace,
  type NoteTint,
} from '@/core';
import {
  AppHeader,
  EmptyState,
  HoardFilePickerModal,
  Popover,
  SegmentedControl,
} from '@/components';
import {
  ensureActiveFileForApp,
  useAppDocument,
  useIntentConsumer,
  useWorkspace,
} from '@/storage';
import {
  countWords,
  exportNoteMarkdown,
  extractWikilinks,
  noteToEmailDraft,
  noteToSlideDeck,
} from './markdown';
import {
  NAPKIN_TEMPLATES,
  buildDailyNote,
  isDailyNote,
  type NapkinTemplate,
} from './templates';
import { NapkinSidebar, type NapkinFilter } from './components/NapkinSidebar';
import { NotesListPane, type NapkinSortBy } from './components/NotesListPane';
import { NapkinEditor } from './components/NapkinEditor';
import { SketchPad } from './components/SketchPad';
import { ContextPanel } from './components/ContextPanel';
import { KnowledgeGraph } from './components/KnowledgeGraph';
import './napkin.css';

type NapkinViewMode = 'editor' | 'graph';
type ClipIntent = Extract<CrossAppIntent, { type: 'clip-to-napkin' }>;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image blob'));
    reader.readAsDataURL(blob);
  });
}

function normalizeWorkspace(raw: NapkinWorkspace | null): NapkinWorkspace | null {
  if (!raw) return null;
  const notebooks =
    Array.isArray(raw.notebooks) && raw.notebooks.length > 0 ? raw.notebooks : ['Notes'];
  const notes = Array.isArray(raw.notes)
    ? raw.notes.map((n) => ({
        ...n,
        tags: Array.isArray(n.tags) ? n.tags : [],
        checklist: Array.isArray(n.checklist) ? n.checklist : [],
        sketches: Array.isArray(n.sketches) ? n.sketches : [],
        tint: n.tint ?? 'default',
      }))
    : [];
  const trashedNotes = Array.isArray(raw.trashedNotes)
    ? raw.trashedNotes.map((n) => ({
        ...n,
        tags: Array.isArray(n.tags) ? n.tags : [],
        checklist: Array.isArray(n.checklist) ? n.checklist : [],
        sketches: Array.isArray(n.sketches) ? n.sketches : [],
        tint: n.tint ?? 'default',
      }))
    : [];
  return {
    schemaVersion: 2,
    notebooks,
    notes,
    trashedNotes,
    updatedAt: raw.updatedAt ?? nowIso(),
  };
}

export default function NapkinApp() {
  const {
    drive,
    route,
    settings,
    refreshIndex,
    showToast,
    dispatchIntent,
    loadSampleForApp,
  } = useWorkspace();

  const [fileId, setFileId] = useState<string | null>(
    route.kind === 'app' && route.app === 'napkin' && route.fileId ? route.fileId : null,
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [contextOpen, setContextOpen] = useState(true);
  const [viewMode, setViewMode] = useState<NapkinViewMode>('editor');
  const [filter, setFilter] = useState<NapkinFilter>({ kind: 'all' });
  const [sortBy, setSortBy] = useState<NapkinSortBy>('updated');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const [newCheckDraft, setNewCheckDraft] = useState('');
  const [scrollHeadingSignal, setScrollHeadingSignal] = useState<{
    index: number;
    tick: number;
  } | null>(null);

  // Hoard Image Picker state
  const [imagePickerOpen, setImagePickerOpen] = useState(false);
  const pendingImageInsertRef = useRef<((src: string, alt: string) => void) | null>(null);

  // Checklist auto-focus ref
  const checklistInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const pendingFocusCheckIdRef = useRef<string | null>(null);

  // Buffer clip-to-napkin intents if workspace is still booting
  const [pendingClips, setPendingClips] = useState<ClipIntent[]>([]);

  // Resolve active Napkin file from route or ensureActiveFileForApp
  useEffect(() => {
    let active = true;
    const routeFileId =
      route.kind === 'app' && route.app === 'napkin' && route.fileId ? route.fileId : null;
    if (routeFileId) {
      setFileId(routeFileId);
      return;
    }
    void ensureActiveFileForApp(drive, 'napkin').then(async (meta) => {
      if (!active || !meta) return;
      setFileId(meta.id);
      await refreshIndex();
    });
    return () => {
      active = false;
    };
  }, [drive, refreshIndex, route]);

  const {
    data: rawWorkspace,
    loading,
    saving,
    setData,
  } = useAppDocument<NapkinWorkspace>(fileId, 350);

  const workspace = useMemo(() => normalizeWorkspace(rawWorkspace), [rawWorkspace]);

  // Apply workspace updates safely
  const mutateWorkspace = useCallback(
    (updater: (ws: NapkinWorkspace) => NapkinWorkspace) => {
      setData((prev) => {
        const norm = normalizeWorkspace(prev);
        if (!norm) return prev;
        return { ...updater(norm), updatedAt: nowIso() };
      });
    },
    [setData],
  );

  // Process buffered clip-to-napkin intents once workspace is loaded
  useEffect(() => {
    if (!workspace || pendingClips.length === 0) return;
    const batch = [...pendingClips];
    setPendingClips([]);

    let lastCreatedId: string | null = null;
    mutateWorkspace((ws) => {
      const nextNotebooks = [...ws.notebooks];
      const addedNotes: NapkinNote[] = [];

      for (const clip of batch) {
        const now = nowIso();
        const nb = clip.notebook?.trim() || nextNotebooks[0] || 'Notes';
        if (!nextNotebooks.includes(nb)) nextNotebooks.push(nb);

        const cleanedTags = Array.from(
          new Set(
            [...(clip.tags ?? []), ...(clip.pdfCitation ? ['pdf'] : [])]
              .map((t) => t.replace(/^#+/, '').trim().toLowerCase())
              .filter(Boolean),
          ),
        );

        const note: NapkinNote = {
          id: uid('note'),
          title: clip.title.trim() || 'Clipped note',
          markdown: clip.markdown.trim(),
          notebook: nb,
          tags: cleanedTags,
          pinned: false,
          tint: clip.pdfCitation ? 'sky' : 'default',
          checklist: [],
          sketches: [],
          pdfCitations: clip.pdfCitation ? [clip.pdfCitation] : undefined,
          createdAt: now,
          updatedAt: now,
        };
        addedNotes.push(note);
        lastCreatedId = note.id;
      }

      return {
        ...ws,
        notebooks: nextNotebooks,
        notes: [...addedNotes, ...ws.notes],
      };
    });

    if (lastCreatedId) {
      setFilter({ kind: 'all' });
      setViewMode('editor');
      setSelectedNoteId(lastCreatedId);
      const latest = batch[batch.length - 1];
      showToast(`Clipped "${latest.title || 'Note'}" to Napkin`, {
        level: 'success',
        quip: latest.pdfCitation
          ? `Linked back to ${cleanDisplayName(latest.pdfCitation.fileName)} · p.${latest.pdfCitation.page}.`
          : 'Preserved safely before lunch erases it.',
      });
    }
  }, [mutateWorkspace, pendingClips, showToast, workspace]);

  // Listen to Cross-App Intents
  useIntentConsumer('napkin', (intent) => {
    if (intent.type === 'clip-to-napkin') {
      setPendingClips((prev) => [...prev, intent]);
    } else if (intent.type === 'open-file' && intent.fileId) {
      setFileId(intent.fileId);
    }
  });

  // Ensure a valid note is selected when notes list loads/changes
  useEffect(() => {
    if (!workspace) return;
    if (filter.kind === 'trash') {
      if (
        !selectedNoteId ||
        !workspace.trashedNotes.some((n) => n.id === selectedNoteId)
      ) {
        setSelectedNoteId(workspace.trashedNotes[0]?.id ?? null);
      }
      return;
    }

    if (!selectedNoteId || !workspace.notes.some((n) => n.id === selectedNoteId)) {
      setSelectedNoteId(workspace.notes[0]?.id ?? null);
    }
  }, [filter.kind, selectedNoteId, workspace]);

  // Auto-focus newly added checklist item
  useEffect(() => {
    if (!pendingFocusCheckIdRef.current) return;
    const id = pendingFocusCheckIdRef.current;
    const input = checklistInputRefs.current.get(id);
    if (input) {
      input.focus();
      pendingFocusCheckIdRef.current = null;
    }
  });

  // Compute backlink counts for every active note
  const backlinkCounts = useMemo(() => {
    const map = new Map<string, number>();
    if (!workspace) return map;
    const byTitle = new Map<string, string>();
    for (const n of workspace.notes) {
      const k = n.title.trim().toLowerCase();
      if (k) byTitle.set(k, n.id);
    }
    for (const src of workspace.notes) {
      const links = extractWikilinks(src.markdown);
      for (const target of links) {
        const destId = byTitle.get(target.toLowerCase());
        if (destId && destId !== src.id) {
          map.set(destId, (map.get(destId) ?? 0) + 1);
        }
      }
    }
    return map;
  }, [workspace]);

  // Filtered & sorted notes list for Pane 2
  const visibleNotes = useMemo(() => {
    if (!workspace) return [];
    const pool = filter.kind === 'trash' ? workspace.trashedNotes : workspace.notes;
    const q = searchQuery.trim().toLowerCase();

    const filtered = pool.filter((n) => {
      if (filter.kind === 'pinned' && !n.pinned) return false;
      if (filter.kind === 'daily' && !isDailyNote(n)) return false;
      if (filter.kind === 'notebook' && n.notebook !== filter.notebook) return false;
      if (filter.kind === 'tag' && !n.tags.includes(filter.tag)) return false;

      if (q) {
        const hay = [
          n.title,
          n.markdown,
          n.notebook,
          n.tags.join(' '),
          n.checklist.map((c) => c.text).join(' '),
          (n.pdfCitations ?? []).map((c) => `${c.fileName} ${c.excerpt}`).join(' '),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (filter.kind !== 'trash' && a.pinned !== b.pinned) {
        return a.pinned ? -1 : 1;
      }
      if (sortBy === 'title') {
        return (a.title || 'Untitled').localeCompare(b.title || 'Untitled');
      }
      if (sortBy === 'created') {
        return b.createdAt.localeCompare(a.createdAt);
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [filter, searchQuery, sortBy, workspace]);

  const activeNote = useMemo(() => {
    if (!workspace || !selectedNoteId) return null;
    if (filter.kind === 'trash') {
      return workspace.trashedNotes.find((n) => n.id === selectedNoteId) ?? null;
    }
    return workspace.notes.find((n) => n.id === selectedNoteId) ?? null;
  }, [filter.kind, selectedNoteId, workspace]);

  const isViewingTrashed = filter.kind === 'trash' && Boolean(activeNote);

  const filterLabel = useMemo(() => {
    switch (filter.kind) {
      case 'all':
        return 'All Notes';
      case 'pinned':
        return 'Pinned';
      case 'daily':
        return 'Daily Notes';
      case 'trash':
        return 'Recently Deleted';
      case 'notebook':
        return filter.notebook;
      case 'tag':
        return `#${filter.tag}`;
    }
  }, [filter]);

  // -------------------------------------------------------------------------
  // Note Mutations
  // -------------------------------------------------------------------------

  const updateActiveNote = useCallback(
    (patchFn: (n: NapkinNote) => NapkinNote) => {
      if (!selectedNoteId || filter.kind === 'trash') return;
      const now = nowIso();
      mutateWorkspace((ws) => ({
        ...ws,
        notes: ws.notes.map((n) =>
          n.id === selectedNoteId ? { ...patchFn(n), updatedAt: now } : n,
        ),
      }));
    },
    [filter.kind, mutateWorkspace, selectedNoteId],
  );

  const handleCreateNote = useCallback(
    (overrides?: Partial<NapkinNote>) => {
      if (!workspace) return;
      const now = nowIso();
      const targetNotebook =
        overrides?.notebook ??
        (filter.kind === 'notebook'
          ? filter.notebook
          : filter.kind === 'daily'
            ? 'Daily'
            : workspace.notebooks[0] ?? 'Notes');

      const newNote: NapkinNote = {
        id: uid('note'),
        title: overrides?.title ?? '',
        markdown: overrides?.markdown ?? '',
        notebook: targetNotebook,
        tags:
          overrides?.tags ??
          (filter.kind === 'tag'
            ? [filter.tag]
            : filter.kind === 'daily'
              ? ['daily']
              : []),
        pinned: overrides?.pinned ?? filter.kind === 'pinned',
        tint: overrides?.tint ?? 'default',
        checklist: overrides?.checklist ?? [],
        sketches: overrides?.sketches ?? [],
        createdAt: now,
        updatedAt: now,
      };

      mutateWorkspace((ws) => ({
        ...ws,
        notebooks: ws.notebooks.includes(targetNotebook)
          ? ws.notebooks
          : [...ws.notebooks, targetNotebook],
        notes: [newNote, ...ws.notes],
      }));

      if (filter.kind === 'trash') setFilter({ kind: 'all' });
      setSelectedNoteId(newNote.id);
      setViewMode('editor');
    },
    [filter, mutateWorkspace, workspace],
  );

  const handleOpenDailyNote = useCallback(() => {
    if (!workspace) return;
    const today = toDateKey(new Date());
    const existing = workspace.notes.find(
      (n) => n.title.trim() === today || (n.notebook === 'Daily' && n.title.startsWith(today)),
    );
    if (existing) {
      setFilter({ kind: 'daily' });
      setSelectedNoteId(existing.id);
      setViewMode('editor');
      showToast(`Opened Daily Note (${today})`, { level: 'info' });
      return;
    }

    const daily = buildDailyNote(today);
    mutateWorkspace((ws) => ({
      ...ws,
      notebooks: ws.notebooks.includes('Daily') ? ws.notebooks : ['Daily', ...ws.notebooks],
      notes: [daily, ...ws.notes],
    }));
    setFilter({ kind: 'daily' });
    setSelectedNoteId(daily.id);
    setViewMode('editor');
    showToast(`Created Daily Note (${today})`, {
      level: 'success',
      quip: 'A fresh page before calendar invites colonize the afternoon.',
    });
  }, [mutateWorkspace, showToast, workspace]);

  const handleCreateFromTemplate = useCallback(
    (tpl: NapkinTemplate) => {
      const created = tpl.build();
      mutateWorkspace((ws) => ({
        ...ws,
        notebooks: ws.notebooks.includes(created.notebook)
          ? ws.notebooks
          : [...ws.notebooks, created.notebook],
        notes: [created, ...ws.notes],
      }));
      if (filter.kind === 'trash') setFilter({ kind: 'all' });
      setSelectedNoteId(created.id);
      setViewMode('editor');
      showToast(`Created "${tpl.name}" note`, { level: 'success' });
    },
    [filter.kind, mutateWorkspace, showToast],
  );

  const handleDuplicateNote = useCallback(() => {
    if (!activeNote || isViewingTrashed) return;
    const now = nowIso();
    const copy: NapkinNote = {
      ...activeNote,
      id: uid('note'),
      title: `${activeNote.title.trim() || 'Untitled note'} (Copy)`,
      checklist: activeNote.checklist.map((c) => ({ ...c, id: uid('chk') })),
      sketches: activeNote.sketches.map((s) => ({
        ...s,
        id: uid('sketch'),
        strokes: s.strokes.map((st) => ({ ...st, id: uid('st') })),
      })),
      createdAt: now,
      updatedAt: now,
    };
    mutateWorkspace((ws) => ({ ...ws, notes: [copy, ...ws.notes] }));
    setSelectedNoteId(copy.id);
    showToast(`Duplicated "${copy.title}"`, { level: 'success' });
  }, [activeNote, isViewingTrashed, mutateWorkspace, showToast]);

  const handleRestoreNote = useCallback(
    (noteId: string) => {
      mutateWorkspace((ws) => {
        const found = ws.trashedNotes.find((n) => n.id === noteId);
        if (!found) return ws;
        const nb = ws.notebooks.includes(found.notebook)
          ? ws.notebooks
          : [...ws.notebooks, found.notebook];
        return {
          ...ws,
          notebooks: nb,
          trashedNotes: ws.trashedNotes.filter((n) => n.id !== noteId),
          notes: [{ ...found, updatedAt: nowIso() }, ...ws.notes],
        };
      });
      setFilter({ kind: 'all' });
      setSelectedNoteId(noteId);
      showToast('Note restored', { level: 'success' });
    },
    [mutateWorkspace, showToast],
  );

  const handleSoftDeleteNote = useCallback(
    (noteId: string) => {
      if (!workspace) return;
      const target = workspace.notes.find((n) => n.id === noteId);
      if (!target) return;

      mutateWorkspace((ws) => {
        const remaining = ws.notes.filter((n) => n.id !== noteId);
        // If last note deleted, keep workspace welcoming with one clean blank note
        const nextNotes =
          remaining.length > 0
            ? remaining
            : [
                {
                  id: uid('note'),
                  title: '',
                  markdown: '',
                  notebook: ws.notebooks[0] ?? 'Notes',
                  tags: [],
                  pinned: false,
                  tint: 'default' as NoteTint,
                  checklist: [],
                  sketches: [],
                  createdAt: nowIso(),
                  updatedAt: nowIso(),
                },
              ];
        return {
          ...ws,
          notes: nextNotes,
          trashedNotes: [{ ...target, updatedAt: nowIso() }, ...ws.trashedNotes],
        };
      });

      showToast(`Moved "${target.title.trim() || 'Untitled note'}" to Recently Deleted`, {
        level: 'info',
        actionLabel: 'Undo',
        onAction: () => handleRestoreNote(target.id),
      });
    },
    [handleRestoreNote, mutateWorkspace, showToast, workspace],
  );

  const handleDeleteForever = useCallback(
    (noteId: string) => {
      mutateWorkspace((ws) => ({
        ...ws,
        trashedNotes: ws.trashedNotes.filter((n) => n.id !== noteId),
      }));
      showToast('Deleted permanently', { level: 'info' });
    },
    [mutateWorkspace, showToast],
  );

  const handleEmptyTrash = useCallback(() => {
    mutateWorkspace((ws) => ({ ...ws, trashedNotes: [] }));
    showToast('Emptied Recently Deleted', {
      level: 'info',
      quip: 'Those half-baked ideas have ascended to a better cloud.',
    });
  }, [mutateWorkspace, showToast]);

  const handleTogglePinById = useCallback(
    (noteId: string) => {
      mutateWorkspace((ws) => ({
        ...ws,
        notes: ws.notes.map((n) =>
          n.id === noteId ? { ...n, pinned: !n.pinned, updatedAt: nowIso() } : n,
        ),
      }));
    },
    [mutateWorkspace],
  );

  const handleOpenWikilink = useCallback(
    (targetTitle: string) => {
      if (!workspace) return;
      const cleaned = targetTitle.trim();
      if (!cleaned) return;
      const existing = workspace.notes.find(
        (n) => n.title.trim().toLowerCase() === cleaned.toLowerCase(),
      );
      if (existing) {
        if (filter.kind === 'trash') setFilter({ kind: 'all' });
        setSelectedNoteId(existing.id);
        setViewMode('editor');
        return;
      }

      // Auto-create linked note in current note's notebook
      const now = nowIso();
      const nb = activeNote?.notebook ?? workspace.notebooks[0] ?? 'Notes';
      const created: NapkinNote = {
        id: uid('note'),
        title: cleaned,
        markdown: activeNote?.title.trim() ? `Linked from [[${activeNote.title.trim()}]].\n\n` : '',
        notebook: nb,
        tags: [],
        pinned: false,
        tint: 'default',
        checklist: [],
        sketches: [],
        createdAt: now,
        updatedAt: now,
      };
      mutateWorkspace((ws) => ({
        ...ws,
        notes: [created, ...ws.notes],
      }));
      setFilter({ kind: 'all' });
      setSelectedNoteId(created.id);
      setViewMode('editor');
      showToast(`Created "[[${cleaned}]]"`, {
        level: 'success',
        quip: 'Another node joins the knowledge web.',
      });
    },
    [activeNote, filter.kind, mutateWorkspace, showToast, workspace],
  );

  // -------------------------------------------------------------------------
  // Notebook Mutations
  // -------------------------------------------------------------------------

  const handleCreateNotebook = useCallback(
    (name: string) => {
      const cleaned = name.trim();
      if (!cleaned) return;
      mutateWorkspace((ws) => {
        if (ws.notebooks.some((nb) => nb.toLowerCase() === cleaned.toLowerCase())) {
          return ws;
        }
        return { ...ws, notebooks: [...ws.notebooks, cleaned] };
      });
      setFilter({ kind: 'notebook', notebook: cleaned });
    },
    [mutateWorkspace],
  );

  const handleRenameNotebook = useCallback(
    (oldName: string, newName: string) => {
      const cleaned = newName.trim();
      if (!cleaned || cleaned === oldName) return;
      mutateWorkspace((ws) => {
        const exists = ws.notebooks.some(
          (nb) => nb !== oldName && nb.toLowerCase() === cleaned.toLowerCase(),
        );
        const nextNotebooks = exists
          ? ws.notebooks.filter((nb) => nb !== oldName)
          : ws.notebooks.map((nb) => (nb === oldName ? cleaned : nb));
        return {
          ...ws,
          notebooks: nextNotebooks,
          notes: ws.notes.map((n) => (n.notebook === oldName ? { ...n, notebook: cleaned } : n)),
          trashedNotes: ws.trashedNotes.map((n) =>
            n.notebook === oldName ? { ...n, notebook: cleaned } : n,
          ),
        };
      });
      if (filter.kind === 'notebook' && filter.notebook === oldName) {
        setFilter({ kind: 'notebook', notebook: cleaned });
      }
      showToast(`Renamed notebook to "${cleaned}"`, { level: 'success' });
    },
    [filter, mutateWorkspace, showToast],
  );

  const handleDeleteNotebook = useCallback(
    (name: string) => {
      if (!workspace || workspace.notebooks.length <= 1) return;
      const fallback = workspace.notebooks.find((nb) => nb !== name) ?? 'Notes';
      mutateWorkspace((ws) => ({
        ...ws,
        notebooks: ws.notebooks.filter((nb) => nb !== name),
        notes: ws.notes.map((n) => (n.notebook === name ? { ...n, notebook: fallback } : n)),
      }));
      if (filter.kind === 'notebook' && filter.notebook === name) {
        setFilter({ kind: 'all' });
      }
      showToast(`Deleted "${name}" (notes moved to "${fallback}")`, { level: 'info' });
    },
    [filter, mutateWorkspace, showToast, workspace],
  );

  const handleDropNoteOnNotebook = useCallback(
    (noteId: string, notebook: string) => {
      mutateWorkspace((ws) => ({
        ...ws,
        notes: ws.notes.map((n) =>
          n.id === noteId ? { ...n, notebook, updatedAt: nowIso() } : n,
        ),
      }));
      showToast(`Moved note to "${notebook}"`, { level: 'success' });
    },
    [mutateWorkspace, showToast],
  );

  // -------------------------------------------------------------------------
  // Tags, Checklist & Sketches
  // -------------------------------------------------------------------------

  const handleAddTag = () => {
    const cleaned = tagDraft.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleaned || !activeNote || isViewingTrashed) return;
    if (!activeNote.tags.includes(cleaned)) {
      updateActiveNote((n) => ({ ...n, tags: [...n.tags, cleaned] }));
    }
    setTagDraft('');
  };

  const handleRemoveTag = (tag: string) => {
    if (!activeNote || isViewingTrashed) return;
    updateActiveNote((n) => ({ ...n, tags: n.tags.filter((t) => t !== tag) }));
  };

  const handleAddChecklistItem = (text = '') => {
    if (!activeNote || isViewingTrashed) return;
    const id = uid('chk');
    pendingFocusCheckIdRef.current = id;
    updateActiveNote((n) => ({
      ...n,
      checklist: [...n.checklist, { id, text, done: false }],
    }));
  };

  const handleAddSketch = useCallback(() => {
    if (!activeNote || isViewingTrashed) return;
    const nextSketch: NapkinSketch = {
      id: uid('sketch'),
      title: `Sketch ${activeNote.sketches.length + 1}`,
      paper: 'dots',
      height: 280,
      strokes: [],
    };
    updateActiveNote((n) => ({
      ...n,
      sketches: [...n.sketches, nextSketch],
    }));
  }, [activeNote, isViewingTrashed, updateActiveNote]);

  const handleUpdateSketch = useCallback(
    (sketchId: string, next: NapkinSketch) => {
      updateActiveNote((n) => ({
        ...n,
        sketches: n.sketches.map((s) => (s.id === sketchId ? next : s)),
      }));
    },
    [updateActiveNote],
  );

  const handleRemoveSketch = useCallback(
    (sketchId: string) => {
      updateActiveNote((n) => ({
        ...n,
        sketches: n.sketches.filter((s) => s.id !== sketchId),
      }));
    },
    [updateActiveNote],
  );

  // -------------------------------------------------------------------------
  // Cross-App Actions (Typo, Slideways, ReplyAll, Squint, Hoard Image)
  // -------------------------------------------------------------------------

  const handlePromoteToTypo = () => {
    if (!activeNote) return;
    dispatchIntent({
      type: 'open-in-typo',
      title: activeNote.title.trim() || 'Promoted Napkin Note',
      markdown: exportNoteMarkdown(activeNote),
    });
    showToast('Promoted note to Typo', {
      level: 'success',
      quip: 'Officially upgraded from napkin sketch to formal deliverable.',
    });
  };

  const handleTurnIntoSlideDeck = () => {
    if (!activeNote) return;
    const deck = noteToSlideDeck(activeNote);
    dispatchIntent({
      type: 'open-in-slideways',
      title: deck.title,
      deck,
    });
    showToast(`Generated ${deck.slides.length}-slide deck in Slideways`, {
      level: 'success',
      quip: 'Three bullet points successfully expanded to presentation altitude.',
    });
  };

  const handleSendViaReplyAll = () => {
    if (!activeNote) return;
    const draft = noteToEmailDraft(activeNote);
    dispatchIntent({
      type: 'compose-email',
      subject: draft.subject,
      bodyText: draft.bodyText,
      bodyHtml: draft.bodyHtml,
    });
  };

  const handleExportMd = () => {
    if (!activeNote) return;
    const md = exportNoteMarkdown(activeNote);
    const slug = (activeNote.title.trim() || 'untitled-note')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    triggerDownloadText(md, `${slug || 'note'}.md`, 'text/markdown;charset=utf-8');
    showToast('Exported Markdown (.md)', { level: 'success' });
  };

  const handleSelectHoardImage = async (file: FileMeta) => {
    const blob = await drive.getBlob(file.id);
    if (!blob) {
      showToast('Could not read image blob from Hoard', { level: 'error' });
      return;
    }
    const dataUrl = await blobToDataUrl(blob);
    pendingImageInsertRef.current?.(dataUrl, cleanDisplayName(file.name));
    pendingImageInsertRef.current = null;
  };

  // Global Daily Note keyboard shortcut (Ctrl/Cmd + Shift + D)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleOpenDailyNote();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleOpenDailyNote]);

  const wordCount = activeNote
    ? countWords(activeNote.title, activeNote.markdown, activeNote.checklist)
    : 0;

  const headerStatus = loading
    ? 'Loading…'
    : saving
      ? `${wordCount}w · Saving…`
      : wordCount > 0
        ? `${wordCount}w · Saved`
        : 'Saved';

  const isPristineBlank =
    workspace !== null &&
    workspace.notes.length === 1 &&
    workspace.trashedNotes.length === 0 &&
    !workspace.notes[0].title.trim() &&
    !workspace.notes[0].markdown.trim() &&
    workspace.notes[0].checklist.length === 0 &&
    workspace.notes[0].sketches.length === 0;

  const isDark = settings.theme === 'dark';

  return (
    <div className="nk-app">
      <AppHeader
        app="napkin"
        title={activeNote ? activeNote.title || 'Untitled note' : 'Notes'}
        status={headerStatus}
        center={
          <div className="nk-header-center-group">
            <SegmentedControl<NapkinViewMode>
              ariaLabel="Napkin view mode"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: 'editor', label: 'Editor', icon: <FileText size={13} /> },
                { value: 'graph', label: 'Knowledge Graph', icon: <GitFork size={13} /> },
              ]}
            />

            <div className="nk-search-box">
              <Search size={13} className="nk-search-icon" />
              <input
                type="text"
                className="nk-search-input"
                placeholder="Search notes…"
                aria-label="Search notes"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setSearchQuery('');
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="nk-search-clear"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
        }
        actions={
          <>
            <button
              type="button"
              className="br-icon-btn"
              data-active={sidebarOpen}
              title="Toggle Notebooks Sidebar"
              aria-label="Toggle Notebooks Sidebar"
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <PanelLeft size={15} />
            </button>

            <button
              type="button"
              className="br-icon-btn"
              title="Today's Daily Note (Ctrl/Cmd+Shift+D)"
              aria-label="Today's Daily Note"
              onClick={handleOpenDailyNote}
            >
              <CalendarDays size={15} />
            </button>

            <Popover
              align="right"
              width={268}
              trigger={
                <button
                  type="button"
                  className="br-btn br-btn-sm br-btn-subtle"
                  title="Create note from starter template"
                >
                  <LayoutTemplate size={13} />
                  <span>Templates</span>
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">Starter Templates</div>
                  {NAPKIN_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className="br-menu-item nk-tpl-item"
                      onClick={() => {
                        handleCreateFromTemplate(tpl);
                        close();
                      }}
                    >
                      <div className="nk-tpl-copy">
                        <div className="nk-tpl-name">{tpl.name}</div>
                        <div className="nk-tpl-desc">{tpl.description}</div>
                      </div>
                    </button>
                  ))}
                </>
              )}
            </Popover>

            <button
              type="button"
              className="br-btn br-btn-sm br-btn-primary"
              onClick={() => handleCreateNote()}
            >
              <Plus size={14} />
              <span>New Note</span>
            </button>

            <button
              type="button"
              className="br-icon-btn"
              data-active={contextOpen}
              title="Toggle Context Panel"
              aria-label="Toggle Context Panel"
              onClick={() => setContextOpen((v) => !v)}
            >
              <PanelRight size={15} />
            </button>
          </>
        }
        extraMenuItems={
          activeNote && !isViewingTrashed ? (
            <>
              <div className="br-menu-label">Promote & Share</div>
              <button type="button" className="br-menu-item" onClick={handlePromoteToTypo}>
                <span className="br-menu-item-left">
                  <FileText size={14} /> Promote to Typo Document
                </span>
              </button>
              <button type="button" className="br-menu-item" onClick={handleTurnIntoSlideDeck}>
                <span className="br-menu-item-left">
                  <Presentation size={14} /> Turn Outline into Slideways Deck
                </span>
              </button>
              <button type="button" className="br-menu-item" onClick={handleSendViaReplyAll}>
                <span className="br-menu-item-left">
                  <Mail size={14} /> Send Note via ReplyAll
                </span>
              </button>
              <button type="button" className="br-menu-item" onClick={handleExportMd}>
                <span className="br-menu-item-left">
                  <Download size={14} /> Export Markdown (.md)
                </span>
              </button>
              <div className="br-menu-sep" />
              <button type="button" className="br-menu-item" onClick={handleDuplicateNote}>
                <span className="br-menu-item-left">
                  <Copy size={14} /> Duplicate Note
                </span>
              </button>
              <button
                type="button"
                className="br-menu-item br-menu-item-danger"
                onClick={() => handleSoftDeleteNote(activeNote.id)}
              >
                <span className="br-menu-item-left">
                  <Trash2 size={14} /> Move to Recently Deleted
                </span>
              </button>
            </>
          ) : null
        }
      />

      {/* 3-Pane Studio Body */}
      <div className="nk-body">
        {sidebarOpen && workspace && (
          <NapkinSidebar
            notes={workspace.notes}
            trashedNotes={workspace.trashedNotes}
            notebooks={workspace.notebooks}
            filter={filter}
            onChangeFilter={(next) => {
              setFilter(next);
              if (next.kind === 'trash') setViewMode('editor');
            }}
            onCreateNotebook={handleCreateNotebook}
            onRenameNotebook={handleRenameNotebook}
            onDeleteNotebook={handleDeleteNotebook}
            onDropNoteOnNotebook={handleDropNoteOnNotebook}
            onOpenDailyNote={handleOpenDailyNote}
          />
        )}

        {workspace && (
          <NotesListPane
            label={filterLabel}
            notes={visibleNotes}
            backlinkCounts={backlinkCounts}
            activeNoteId={selectedNoteId}
            sortBy={sortBy}
            isTrashView={filter.kind === 'trash'}
            onChangeSort={setSortBy}
            onSelectNote={(id) => {
              setSelectedNoteId(id);
              if (viewMode === 'graph') setViewMode('editor');
            }}
            onTogglePin={handleTogglePinById}
            onRestoreNote={handleRestoreNote}
            onDeleteForever={handleDeleteForever}
            onEmptyTrash={handleEmptyTrash}
            onCreateNote={() => handleCreateNote()}
          />
        )}

        {/* Main Stage: Editor OR Knowledge Graph */}
        <main className="nk-stage" data-tint={viewMode === 'editor' && activeNote ? activeNote.tint : 'default'}>
          {!workspace ? (
            <div className="br-loading-screen">
              <div className="br-spinner" />
              <span style={{ fontSize: 13 }}>Opening Napkin…</span>
            </div>
          ) : viewMode === 'graph' ? (
            <KnowledgeGraph
              notes={workspace.notes}
              notebooks={workspace.notebooks}
              activeNoteId={selectedNoteId}
              onSelectNote={(noteId) => {
                setFilter({ kind: 'all' });
                setSelectedNoteId(noteId);
                setViewMode('editor');
              }}
            />
          ) : !activeNote ? (
            <EmptyState
              app="napkin"
              title={
                filter.kind === 'trash'
                  ? 'Recently Deleted is empty'
                  : 'Select a note or start a new one'
              }
              subtitle={
                filter.kind === 'trash'
                  ? 'Deleted notes stay here until you restore or empty them.'
                  : undefined
              }
              actions={
                filter.kind !== 'trash' ? (
                  <>
                    <button
                      type="button"
                      className="br-btn br-btn-primary"
                      onClick={() => handleCreateNote()}
                    >
                      <Plus size={14} /> New Note
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-subtle"
                      onClick={() => void loadSampleForApp('napkin')}
                    >
                      <Sparkles size={14} /> Load Sample Notes
                    </button>
                  </>
                ) : undefined
              }
            />
          ) : (
            <div className="nk-editor-layout">
              <div className="nk-editor-scroll">
                {isViewingTrashed && (
                  <div className="nk-trash-banner">
                    <span>This note is in Recently Deleted and is read-only.</span>
                    <div className="nk-trash-banner-actions">
                      <button
                        type="button"
                        className="br-btn br-btn-xs br-btn-primary"
                        onClick={() => handleRestoreNote(activeNote.id)}
                      >
                        <RotateCcw size={12} /> Restore Note
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-xs br-btn-danger"
                        onClick={() => handleDeleteForever(activeNote.id)}
                      >
                        <Trash2 size={12} /> Delete Forever
                      </button>
                    </div>
                  </div>
                )}

                <div className="nk-editor-column">
                  {/* Metadata & Tags Row */}
                  <div className="nk-meta-row">
                    <span className="nk-meta-date br-tabular">
                      Updated {formatRelativeDate(activeNote.updatedAt)}
                    </span>

                    <div className="nk-meta-tags">
                      {activeNote.tags.map((tag) => (
                        <span key={tag} className="nk-tag-pill">
                          <Hash size={10} />
                          <span>{tag}</span>
                          {!isViewingTrashed && (
                            <button
                              type="button"
                              className="nk-tag-pill-rm"
                              aria-label={`Remove tag ${tag}`}
                              onClick={() => handleRemoveTag(tag)}
                            >
                              <X size={10} />
                            </button>
                          )}
                        </span>
                      ))}

                      {!isViewingTrashed && (
                        <input
                          type="text"
                          className="nk-add-tag-input"
                          placeholder="+ Add tag"
                          value={tagDraft}
                          onChange={(e) => setTagDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ',') {
                              e.preventDefault();
                              handleAddTag();
                            }
                          }}
                          onBlur={handleAddTag}
                        />
                      )}
                    </div>
                  </div>

                  {/* Clickable Squint PDF Citation Chips Banner (when present) */}
                  {activeNote.pdfCitations && activeNote.pdfCitations.length > 0 && (
                    <div className="nk-inline-citations">
                      {activeNote.pdfCitations.map((cite, idx) => (
                        <button
                          key={`${cite.fileId}-${cite.page}-${idx}`}
                          type="button"
                          className="nk-citation-chip"
                          onClick={() =>
                            dispatchIntent({
                              type: 'open-in-squint',
                              fileId: cite.fileId,
                              page: cite.page,
                            })
                          }
                          title={`Open ${cite.fileName} at page ${cite.page} in Squint`}
                        >
                          <FileText size={11} />
                          <span>{cleanDisplayName(cite.fileName)}</span>
                          <span className="nk-citation-page br-tabular">p.{cite.page}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Borderless Display Title */}
                  <input
                    type="text"
                    className="nk-note-title-input"
                    placeholder="Untitled note"
                    aria-label="Note title"
                    readOnly={isViewingTrashed}
                    value={activeNote.title}
                    onChange={(e) =>
                      updateActiveNote((n) => ({ ...n, title: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const pm = document.querySelector<HTMLElement>('.nk-prosemirror');
                        pm?.focus();
                      }
                    }}
                  />

                  {/* TipTap v3 Hybrid Markdown + Inline [[Wikilinks]] Editor */}
                  <div className={isViewingTrashed ? 'nk-readonly-wrap' : undefined}>
                    <NapkinEditor
                      note={activeNote}
                      allNotes={workspace.notes}
                      notebooks={workspace.notebooks}
                      contextOpen={contextOpen}
                      onToggleContext={() => setContextOpen((v) => !v)}
                      onChangeMarkdown={(md) =>
                        updateActiveNote((n) => ({ ...n, markdown: md }))
                      }
                      onChangeNotebook={(notebook) =>
                        updateActiveNote((n) => ({ ...n, notebook }))
                      }
                      onChangeTint={(tint) =>
                        updateActiveNote((n) => ({ ...n, tint }))
                      }
                      onTogglePin={() =>
                        updateActiveNote((n) => ({ ...n, pinned: !n.pinned }))
                      }
                      onOpenWikilink={handleOpenWikilink}
                      onAddSketch={handleAddSketch}
                      onRequestImageFromHoard={(insertFn) => {
                        pendingImageInsertRef.current = insertFn;
                        setImagePickerOpen(true);
                      }}
                      scrollHeadingSignal={scrollHeadingSignal}
                    />
                  </div>

                  {/* Structured Interactive Checklist Section */}
                  {(activeNote.checklist.length > 0 || !isViewingTrashed) && (
                    <section className="nk-checklist-section" aria-label="Note checklist">
                      <div className="nk-section-row">
                        <div className="nk-section-label">
                          <CheckSquare size={13} />
                          <span>Checklist</span>
                          {activeNote.checklist.length > 0 && (
                            <span className="nk-checklist-progress br-tabular">
                              {activeNote.checklist.filter((c) => c.done).length} of{' '}
                              {activeNote.checklist.length}
                            </span>
                          )}
                        </div>
                        {activeNote.checklist.length > 0 && (
                          <div className="nk-checklist-bar">
                            <div
                              className="nk-checklist-bar-fill"
                              style={{
                                width: `${Math.round(
                                  (activeNote.checklist.filter((c) => c.done).length /
                                    activeNote.checklist.length) *
                                    100,
                                )}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>

                      {activeNote.checklist.length > 0 && (
                        <div className="nk-checklist-rows">
                          {activeNote.checklist.map((item, idx) => (
                            <div
                              key={item.id}
                              className="nk-check-row"
                              data-done={item.done}
                            >
                              <input
                                type="checkbox"
                                className="nk-check-box"
                                checked={item.done}
                                disabled={isViewingTrashed}
                                onChange={() =>
                                  updateActiveNote((n) => ({
                                    ...n,
                                    checklist: n.checklist.map((c) =>
                                      c.id === item.id ? { ...c, done: !c.done } : c,
                                    ),
                                  }))
                                }
                              />
                              <input
                                ref={(el) => {
                                  if (el) checklistInputRefs.current.set(item.id, el);
                                  else checklistInputRefs.current.delete(item.id);
                                }}
                                type="text"
                                className="nk-check-input"
                                value={item.text}
                                readOnly={isViewingTrashed}
                                placeholder="Task item…"
                                onChange={(e) =>
                                  updateActiveNote((n) => ({
                                    ...n,
                                    checklist: n.checklist.map((c) =>
                                      c.id === item.id ? { ...c, text: e.target.value } : c,
                                    ),
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddChecklistItem('');
                                  } else if (e.key === 'Backspace' && item.text === '') {
                                    e.preventDefault();
                                    const prevItem = activeNote.checklist[idx - 1];
                                    if (prevItem) {
                                      pendingFocusCheckIdRef.current = prevItem.id;
                                    }
                                    updateActiveNote((n) => ({
                                      ...n,
                                      checklist: n.checklist.filter((c) => c.id !== item.id),
                                    }));
                                  }
                                }}
                              />
                              {!isViewingTrashed && (
                                <button
                                  type="button"
                                  className="nk-check-del"
                                  aria-label="Delete task"
                                  onClick={() =>
                                    updateActiveNote((n) => ({
                                      ...n,
                                      checklist: n.checklist.filter((c) => c.id !== item.id),
                                    }))
                                  }
                                >
                                  <X size={12} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {!isViewingTrashed && (
                        <div className="nk-check-add-row">
                          <Plus size={13} style={{ color: 'var(--text-muted)' }} />
                          <input
                            type="text"
                            className="nk-check-add-input"
                            placeholder="Add checklist item…"
                            value={newCheckDraft}
                            onChange={(e) => setNewCheckDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && newCheckDraft.trim()) {
                                e.preventDefault();
                                handleAddChecklistItem(newCheckDraft.trim());
                                setNewCheckDraft('');
                              }
                            }}
                          />
                        </div>
                      )}
                    </section>
                  )}

                  {/* Multi-Block Inline Sketch Studio */}
                  <section className="nk-sketches-section" aria-label="Inline sketches">
                    {activeNote.sketches.map((sketch) => (
                      <SketchPad
                        key={sketch.id}
                        sketch={sketch}
                        isDark={isDark}
                        onChange={(next) => handleUpdateSketch(sketch.id, next)}
                        onRemove={() => handleRemoveSketch(sketch.id)}
                      />
                    ))}

                    {!isViewingTrashed && (
                      <div className="nk-sketch-add-footer">
                        <button
                          type="button"
                          className="br-btn br-btn-xs br-btn-ghost"
                          onClick={handleAddSketch}
                        >
                          <PenTool size={12} />
                          <span>
                            {activeNote.sketches.length > 0
                              ? 'Add Another Sketch Pad'
                              : 'Attach Inline Sketch Pad'}
                          </span>
                        </button>
                      </div>
                    )}
                  </section>

                  {/* Quiet Blank Workspace Starter Nudge */}
                  {isPristineBlank && (
                    <div className="nk-blank-footer">
                      <span>
                        {settings.humor === 'full'
                          ? 'Blank napkin ready — capture half-baked genius before lunch.'
                          : 'Blank note ready.'}
                      </span>
                      <button
                        type="button"
                        className="nk-inline-link-btn"
                        onClick={() => void loadSampleForApp('napkin')}
                      >
                        Load sample notes
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Collapsible Context Panel */}
              {contextOpen && !isViewingTrashed && (
                <ContextPanel
                  note={activeNote}
                  allNotes={workspace.notes}
                  notebooks={workspace.notebooks}
                  onSelectNote={(noteId) => {
                    setFilter({ kind: 'all' });
                    setSelectedNoteId(noteId);
                  }}
                  onOpenWikilink={handleOpenWikilink}
                  onExpandFullGraph={() => setViewMode('graph')}
                  onJumpToHeading={(index) =>
                    setScrollHeadingSignal({ index, tick: Date.now() })
                  }
                  onOpenPdfCitation={(pdfFileId, page) =>
                    dispatchIntent({ type: 'open-in-squint', fileId: pdfFileId, page })
                  }
                  onRemovePdfCitation={(idx) =>
                    updateActiveNote((n) => ({
                      ...n,
                      pdfCitations: (n.pdfCitations ?? []).filter((_, i) => i !== idx),
                    }))
                  }
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Universal Hoard Image Picker */}
      <HoardFilePickerModal
        open={imagePickerOpen}
        onClose={() => {
          setImagePickerOpen(false);
          pendingImageInsertRef.current = null;
        }}
        onSelect={(file) => void handleSelectHoardImage(file)}
        title="Insert Image from Hoard"
        mimePrefix="image/"
        accept="image/*"
      />
    </div>
  );
}
