import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowRight,
  BarChart3,
  Bold,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Code2,
  Copy,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  FolderOpen,
  Group,
  Heading,
  History,
  Image as ImageIcon,
  Italic,
  LayoutGrid,
  List,
  Minus,
  Palette,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  Printer,
  Redo2,
  RefreshCw,
  Save,
  Shapes,
  Sparkles,
  Square,
  Table2,
  Tag,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Upload,
} from 'lucide-react';
import {
  cleanDisplayName,
  debounce,
  inferMimeFromFilename,
  isEditableElement,
  nowIso,
  triggerDownloadBytes,
  triggerDownloadText,
  uid,
  type FileMeta,
  type Slide,
  type SlideDeck,
  type SlideElement,
  type SlideElementKind,
  type SlideThemeId,
  type SlideTransition,
} from '@/core';
import {
  AppHeader,
  EmptyState,
  HoardFilePickerModal,
  Popover,
  VersionHistoryDrawer,
} from '@/components';
import { generateSlidewaysPdf } from '@/engines/pdf';
import { buildBlankDeck, useAppDocument, useIntentConsumer, useWorkspace } from '@/storage';
import {
  exportDeckToHtml,
  hydrateDeckBlobsForExport,
  refreshLinkedChartFromCellmate,
} from './cellmateSync';
import { alignElements, expandSelectionWithGroups } from './geometry';
import { FormatInspector, type InspectorTab } from './components/FormatInspector';
import { PresenterOverlay } from './components/PresenterOverlay';
import { SlideFilmstrip } from './components/SlideFilmstrip';
import { SlideRenderer } from './components/SlideRenderer';
import { SlideSorterGrid } from './components/SlideSorterGrid';
import { SlideStage } from './components/SlideStage';
import {
  FILL_SWATCHES,
  HISTORY_LIMIT,
  SLIDE_LAYOUTS,
  SLIDE_THEMES,
  SLIDE_THEME_ORDER,
  SLIDE_TRANSITIONS,
  TEXT_SWATCHES,
  createDefaultElement,
  createSlideFromLayout,
  type AlignOp,
  type ZoomMode,
} from './types';
import './slideways.css';

function cloneDeck(deck: SlideDeck): SlideDeck {
  return typeof structuredClone === 'function'
    ? structuredClone(deck)
    : (JSON.parse(JSON.stringify(deck)) as SlideDeck);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export default function SlidewaysApp() {
  const {
    drive,
    files,
    route,
    openApp,
    createBlankFile,
    loadSampleForApp,
    refreshIndex,
    showToast,
    dispatchIntent,
    triggerConfetti,
  } = useWorkspace();

  const slideFiles = useMemo(
    () =>
      files
        .filter((f) => f.app === 'slideways' && !f.trashed && !f.hidden)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [files],
  );

  const activeFileId = useMemo(() => {
    if (route.kind === 'app' && route.app === 'slideways' && route.fileId) {
      return route.fileId;
    }
    return slideFiles[0]?.id ?? null;
  }, [route, slideFiles]);

  const { data: deck, loading, saving, setData, reload } = useAppDocument<SlideDeck>(activeFileId);

  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit');
  const [viewMode, setViewMode] = useState<'stage' | 'sorter'>('stage');
  const [filmstripOpen, setFilmstripOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('format');
  const [notesOpen, setNotesOpen] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [versionDrawerOpen, setVersionDrawerOpen] = useState(false);
  const [refreshingChartId, setRefreshingChartId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Image Picker state: 'new' adds an image element, 'bg' sets slide background, or elementId replaces an existing image
  const [imagePickerTarget, setImagePickerTarget] = useState<string | 'new' | 'bg' | null>(null);
  const headerUploadRef = useRef<HTMLInputElement | null>(null);

  // 60-step Undo / Redo History
  const pastRef = useRef<SlideDeck[]>([]);
  const futureRef = useRef<SlideDeck[]>([]);
  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });
  const clipboardRef = useRef<SlideElement[]>([]);

  // Reset local editor state when switching files
  useEffect(() => {
    pastRef.current = [];
    futureRef.current = [];
    setHistoryCounts({ past: 0, future: 0 });
    setActiveSlideIdx(0);
    setSelectedIds(new Set());
    setEditingId(null);
    setViewMode('stage');
  }, [activeFileId]);

  // Keep activeSlideIdx clamped to valid range
  useEffect(() => {
    if (!deck) return;
    if (deck.slides.length === 0) {
      setActiveSlideIdx(0);
    } else if (activeSlideIdx >= deck.slides.length) {
      setActiveSlideIdx(deck.slides.length - 1);
    }
  }, [activeSlideIdx, deck]);

  const activeSlide = deck?.slides[activeSlideIdx] ?? null;
  const palette = SLIDE_THEMES[deck?.theme ?? 'minimal_light'] ?? SLIDE_THEMES.minimal_light;

  const commitDeck = useCallback(
    (updater: (prev: SlideDeck) => SlideDeck, pushHistory = true) => {
      setData((prev) => {
        if (!prev) return prev;
        if (pushHistory) {
          pastRef.current = [...pastRef.current.slice(-(HISTORY_LIMIT - 1)), cloneDeck(prev)];
          futureRef.current = [];
          setHistoryCounts({ past: pastRef.current.length, future: 0 });
        }
        const next = updater(prev);
        return { ...next, updatedAt: nowIso() };
      });
    },
    [setData],
  );

  const handleUndo = useCallback(() => {
    if (!deck || pastRef.current.length === 0) return;
    const previous = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [...futureRef.current.slice(-(HISTORY_LIMIT - 1)), cloneDeck(deck)];
    setHistoryCounts({ past: pastRef.current.length, future: futureRef.current.length });
    setData(previous);
    setEditingId(null);
    setSelectedIds(new Set());
  }, [deck, setData]);

  const handleRedo = useCallback(() => {
    if (!deck || futureRef.current.length === 0) return;
    const next = futureRef.current[futureRef.current.length - 1];
    futureRef.current = futureRef.current.slice(0, -1);
    pastRef.current = [...pastRef.current.slice(-(HISTORY_LIMIT - 1)), cloneDeck(deck)];
    setHistoryCounts({ past: pastRef.current.length, future: futureRef.current.length });
    setData(next);
    setEditingId(null);
    setSelectedIds(new Set());
  }, [deck, setData]);

  // Debounced Hoard file rename when deck title changes
  const debouncedRename = useMemo(
    () =>
      debounce<[string, string]>((fileId, nextTitle) => {
        void drive.renameFile(fileId, nextTitle).then(() => refreshIndex());
      }, 450),
    [drive, refreshIndex],
  );

  useEffect(() => () => debouncedRename.flush(), [debouncedRename]);

  const handleTitleChange = (nextTitle: string) => {
    if (!activeFileId || !deck) return;
    commitDeck((prev) => ({ ...prev, title: nextTitle }), false);
    if (nextTitle.trim()) {
      debouncedRename(activeFileId, nextTitle.trim());
    }
  };

  // -------------------------------------------------------------------------
  // Cross-App Intents (Typo -> Slideways, RedTape -> Slideways, Napkin -> Slideways, Cellmate -> Slideways)
  // -------------------------------------------------------------------------

  useIntentConsumer('slideways', async (intent) => {
    if (intent.type === 'open-file' && intent.fileId) {
      openApp('slideways', intent.fileId);
      return;
    }

    if (intent.type === 'open-in-slideways') {
      if (intent.deck) {
        const title = intent.title || intent.deck.title || 'Imported Presentation';
        const normalizedDeck: SlideDeck = {
          ...intent.deck,
          schemaVersion: 2,
          title,
          updatedAt: nowIso(),
        };
        const meta = await drive.createDocumentFile('slideways', title, normalizedDeck);
        await refreshIndex();
        openApp('slideways', meta.id);
        showToast(`Created deck "${title}"`, {
          level: 'success',
          quip: 'Ready for a 45-minute executive walkthrough.',
        });
        return;
      }

      if (intent.appendChart) {
        const chartTitle = intent.appendChart.title || intent.title || 'Cellmate Chart';
        const chartElId = uid('el');
        const newSlide: Slide = {
          id: uid('slide'),
          layout: 'chart_metric',
          speakerNotes: intent.appendChart.linkedSheet
            ? `Live chart synced from Cellmate sheet "${intent.appendChart.linkedSheet.sheetName}". Click "Refresh from Cellmate" anytime to pull updated numbers.`
            : 'Chart imported from Cellmate.',
          elements: [
            {
              id: uid('el'),
              kind: 'heading',
              x: 56,
              y: 38,
              w: 848,
              h: 54,
              rotation: 0,
              content: chartTitle,
              fontSize: 32,
              align: 'left',
              bold: true,
              opacity: 100,
            },
            {
              id: chartElId,
              kind: 'chart',
              x: 56,
              y: 108,
              w: 848,
              h: 384,
              rotation: 0,
              content: '',
              borderRadius: 14,
              shadow: 'sm',
              fontSize: 14,
              align: 'left',
              opacity: 100,
              chartConfig: intent.appendChart,
            },
          ],
        };

        if (activeFileId) {
          const current = deck ?? (await drive.getDocument<SlideDeck>(activeFileId));
          if (current) {
            const nextIdx = current.slides.length;
            const updated: SlideDeck = {
              ...current,
              slides: [...current.slides, newSlide],
              updatedAt: nowIso(),
            };
            await drive.saveDocument(activeFileId, updated);
            await refreshIndex();
            await reload();
            setActiveSlideIdx(nextIdx);
            setSelectedIds(new Set([chartElId]));
            setInspectorOpen(true);
            setInspectorTab('format');
            showToast(`Added live chart "${chartTitle}"`, {
              level: 'success',
              quip: 'Still linked to Cellmate — refresh anytime when Finance changes the numbers.',
            });
            return;
          }
        }

        // No active deck yet: create a fresh deck with the chart slide
        const blank = buildBlankDeck(intent.title || chartTitle);
        blank.slides.push(newSlide);
        const meta = await drive.createDocumentFile('slideways', blank.title, blank);
        await refreshIndex();
        openApp('slideways', meta.id);
        setTimeout(() => {
          setActiveSlideIdx(1);
          setSelectedIds(new Set([chartElId]));
          setInspectorOpen(true);
        }, 80);
        showToast(`Created deck with live chart "${chartTitle}"`, { level: 'success' });
      }
    }
  });

  // -------------------------------------------------------------------------
  // Slide & Element Operations
  // -------------------------------------------------------------------------

  const updateActiveSlide = useCallback(
    (updater: (slide: Slide) => Slide, pushHistory = true) => {
      commitDeck((prev) => {
        const slides = prev.slides.map((s, idx) => (idx === activeSlideIdx ? updater(s) : s));
        return { ...prev, slides };
      }, pushHistory);
    },
    [activeSlideIdx, commitDeck],
  );

  const handleAddSlide = useCallback(
    (layout: Slide['layout'] = 'title_body') => {
      if (!deck) {
        void createBlankFile('slideways');
        return;
      }
      const nextSlide = createSlideFromLayout(layout, deck.theme);
      const insertAt = Math.min(deck.slides.length, activeSlideIdx + 1);
      commitDeck((prev) => {
        const slides = [...prev.slides];
        slides.splice(insertAt, 0, nextSlide);
        return { ...prev, slides };
      });
      setActiveSlideIdx(insertAt);
      setSelectedIds(new Set());
      setEditingId(null);
    },
    [activeSlideIdx, commitDeck, createBlankFile, deck],
  );

  const handleDuplicateSlide = useCallback(
    (index: number) => {
      if (!deck || !deck.slides[index]) return;
      const src = deck.slides[index];
      const cloned: Slide = {
        ...cloneDeck({ ...deck, slides: [src] }).slides[0],
        id: uid('slide'),
        elements: src.elements.map((e) => ({ ...e, id: uid('el') })),
      };
      const insertAt = index + 1;
      commitDeck((prev) => {
        const slides = [...prev.slides];
        slides.splice(insertAt, 0, cloned);
        return { ...prev, slides };
      });
      setActiveSlideIdx(insertAt);
      setSelectedIds(new Set());
    },
    [commitDeck, deck],
  );

  const handleDeleteSlide = useCallback(
    (index: number) => {
      if (!deck || deck.slides.length <= 1) return;
      commitDeck((prev) => ({
        ...prev,
        slides: prev.slides.filter((_, i) => i !== index),
      }));
      setActiveSlideIdx((prev) => {
        if (index < prev) return prev - 1;
        if (index === prev) return Math.max(0, prev - 1);
        return prev;
      });
      setSelectedIds(new Set());
      setEditingId(null);
    },
    [commitDeck, deck],
  );

  const handleReorderSlide = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!deck || fromIndex === toIndex) return;
      commitDeck((prev) => {
        const slides = [...prev.slides];
        const [moved] = slides.splice(fromIndex, 1);
        if (!moved) return prev;
        slides.splice(toIndex, 0, moved);
        return { ...prev, slides };
      });
      setActiveSlideIdx((curr) => {
        if (curr === fromIndex) return toIndex;
        if (fromIndex < curr && toIndex >= curr) return curr - 1;
        if (fromIndex > curr && toIndex <= curr) return curr + 1;
        return curr;
      });
    },
    [commitDeck, deck],
  );

  const handleInsertElement = useCallback(
    (kind: SlideElementKind, overrides?: Partial<SlideElement>) => {
      if (!deck || !activeSlide) return;
      const offset = (activeSlide.elements.length % 5) * 14;
      const el = createDefaultElement(kind, palette, overrides);
      el.x = Math.min(820, el.x + offset);
      el.y = Math.min(440, el.y + offset);

      updateActiveSlide((s) => ({ ...s, elements: [...s.elements, el] }));
      setSelectedIds(new Set([el.id]));
      setEditingId(null);
      setViewMode('stage');
      if (kind === 'chart' || kind === 'icon' || kind === 'code') {
        setInspectorOpen(true);
        setInspectorTab('format');
      }
    },
    [activeSlide, deck, palette, updateActiveSlide],
  );

  const handleCommitElementPatches = useCallback(
    (patches: Record<string, Partial<SlideElement>>, pushHistory = true) => {
      updateActiveSlide(
        (s) => ({
          ...s,
          elements: s.elements.map((el) => {
            const p = patches[el.id];
            return p ? { ...el, ...p } : el;
          }),
        }),
        pushHistory,
      );
    },
    [updateActiveSlide],
  );

  const handleDuplicateSelected = useCallback(() => {
    if (!activeSlide) return;
    if (selectedIds.size === 0) {
      handleDuplicateSlide(activeSlideIdx);
      return;
    }
    const groupMap = new Map<string, string>();
    const clones: SlideElement[] = [];
    for (const el of activeSlide.elements) {
      if (!selectedIds.has(el.id)) continue;
      let nextGroupId = el.groupId;
      if (el.groupId) {
        if (!groupMap.has(el.groupId)) groupMap.set(el.groupId, uid('grp'));
        nextGroupId = groupMap.get(el.groupId);
      }
      const copy: SlideElement = {
        ...JSON.parse(JSON.stringify(el)),
        id: uid('el'),
        x: Math.min(900, el.x + 22),
        y: Math.min(480, el.y + 22),
        groupId: nextGroupId,
      };
      clones.push(copy);
    }
    if (clones.length === 0) return;
    updateActiveSlide((s) => ({ ...s, elements: [...s.elements, ...clones] }));
    setSelectedIds(new Set(clones.map((c) => c.id)));
  }, [activeSlide, activeSlideIdx, handleDuplicateSlide, selectedIds, updateActiveSlide]);

  const handleDeleteSelected = useCallback(() => {
    if (!activeSlide || selectedIds.size === 0) return;
    updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.filter((el) => !selectedIds.has(el.id)),
    }));
    setSelectedIds(new Set());
    setEditingId(null);
  }, [activeSlide, selectedIds, updateActiveSlide]);

  const handleGroupSelected = useCallback(() => {
    if (!activeSlide || selectedIds.size < 2) return;
    const groupId = uid('grp');
    updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.map((el) => (selectedIds.has(el.id) ? { ...el, groupId } : el)),
    }));
    showToast(`Grouped ${selectedIds.size} elements`, { level: 'info' });
  }, [activeSlide, selectedIds, showToast, updateActiveSlide]);

  const handleUngroupSelected = useCallback(() => {
    if (!activeSlide || selectedIds.size === 0) return;
    const expanded = expandSelectionWithGroups(activeSlide.elements, selectedIds);
    updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.map((el) =>
        expanded.has(el.id) ? { ...el, groupId: undefined } : el,
      ),
    }));
    showToast('Ungrouped elements', { level: 'info' });
  }, [activeSlide, selectedIds, showToast, updateActiveSlide]);

  const handleAlignSelected = useCallback(
    (op: AlignOp) => {
      if (!activeSlide || selectedIds.size === 0) return;
      updateActiveSlide((s) => ({
        ...s,
        elements: alignElements(s.elements, selectedIds, op),
      }));
    },
    [activeSlide, selectedIds, updateActiveSlide],
  );

  const handleReorderZ = useCallback(
    (op: 'front' | 'back' | 'forward' | 'backward') => {
      if (!activeSlide || selectedIds.size === 0) return;
      updateActiveSlide((s) => {
        const list = [...s.elements];
        const sel = list.filter((e) => selectedIds.has(e.id));
        const rest = list.filter((e) => !selectedIds.has(e.id));
        if (op === 'front') return { ...s, elements: [...rest, ...sel] };
        if (op === 'back') return { ...s, elements: [...sel, ...rest] };
        if (op === 'forward') {
          for (let i = list.length - 2; i >= 0; i--) {
            if (selectedIds.has(list[i].id) && !selectedIds.has(list[i + 1].id)) {
              [list[i], list[i + 1]] = [list[i + 1], list[i]];
            }
          }
          return { ...s, elements: list };
        }
        // backward
        for (let i = 1; i < list.length; i++) {
          if (selectedIds.has(list[i].id) && !selectedIds.has(list[i - 1].id)) {
            [list[i], list[i - 1]] = [list[i - 1], list[i]];
          }
        }
        return { ...s, elements: list };
      });
    },
    [activeSlide, selectedIds, updateActiveSlide],
  );

  const handleMoveLayerIndex = useCallback(
    (fromElIdx: number, toElIdx: number) => {
      updateActiveSlide((s) => {
        const list = [...s.elements];
        const [item] = list.splice(fromElIdx, 1);
        if (!item) return s;
        list.splice(toElIdx, 0, item);
        return { ...s, elements: list };
      });
    },
    [updateActiveSlide],
  );

  // -------------------------------------------------------------------------
  // Image Uploads & Hoard File Picker
  // -------------------------------------------------------------------------

  const uploadImageToHoard = useCallback(
    async (file: File): Promise<FileMeta> => {
      const mime = file.type || inferMimeFromFilename(file.name);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const meta = await drive.createBlobFile('hoard', file.name, bytes, mime, {
        folderPath: '/Uploads',
      });
      await refreshIndex();
      return meta;
    },
    [drive, refreshIndex],
  );

  const handleUploadImageForElement = useCallback(
    async (elementId: string, file: File) => {
      const meta = await uploadImageToHoard(file);
      handleCommitElementPatches({
        [elementId]: { imageBlobId: meta.id, imageUrl: undefined, content: file.name },
      });
      showToast(`Embedded ${file.name}`, { level: 'success' });
    },
    [handleCommitElementPatches, showToast, uploadImageToHoard],
  );

  const handleHeaderImageUpload = async (file: File) => {
    const meta = await uploadImageToHoard(file);
    handleInsertElement('image', {
      imageBlobId: meta.id,
      content: file.name,
    });
    showToast(`Added ${file.name} to slide`, { level: 'success' });
  };

  const handleHoardImagePicked = async (meta: FileMeta) => {
    if (imagePickerTarget === 'new') {
      handleInsertElement('image', {
        imageBlobId: meta.id,
        content: cleanDisplayName(meta.name),
      });
    } else if (imagePickerTarget === 'bg') {
      const blob = await drive.getBlob(meta.id);
      if (blob) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            updateActiveSlide((s) => ({
              ...s,
              background: { type: 'image', value: reader.result as string },
            }));
          }
        };
        reader.readAsDataURL(blob);
      }
    } else if (imagePickerTarget) {
      handleCommitElementPatches({
        [imagePickerTarget]: {
          imageBlobId: meta.id,
          imageUrl: undefined,
          content: cleanDisplayName(meta.name),
        },
      });
    }
    setImagePickerTarget(null);
  };

  // -------------------------------------------------------------------------
  // Live Cellmate Chart Sync
  // -------------------------------------------------------------------------

  const handleRefreshLinkedChart = useCallback(
    async (elementId: string) => {
      if (!activeSlide) return;
      const el = activeSlide.elements.find((e) => e.id === elementId);
      if (!el?.chartConfig?.linkedSheet) return;
      setRefreshingChartId(elementId);
      try {
        const res = await refreshLinkedChartFromCellmate(drive, el.chartConfig);
        if (res.ok) {
          handleCommitElementPatches({ [elementId]: { chartConfig: res.chartConfig } });
          showToast(`Synced ${res.pointCount} points from "${res.workbookTitle}"`, {
            level: 'success',
            quip: 'Live Cellmate math, zero manual copy-paste.',
          });
        } else {
          showToast(res.reason, { level: 'warning' });
        }
      } finally {
        setRefreshingChartId(null);
      }
    },
    [activeSlide, drive, handleCommitElementPatches, showToast],
  );

  // -------------------------------------------------------------------------
  // Real Exports: PDF -> Squint, Download PDF, Interactive HTML Deck, Snapshot
  // -------------------------------------------------------------------------

  const handleSaveSnapshot = useCallback(async () => {
    if (!activeFileId) return;
    const snap = await drive.createSnapshot(activeFileId, `Checkpoint (${deck?.slides.length ?? 0} slides)`);
    if (snap) {
      await refreshIndex();
      showToast('Saved version snapshot', {
        level: 'success',
        quip: 'Safely preserved before the last-minute executive edits.',
      });
    }
  }, [activeFileId, deck?.slides.length, drive, refreshIndex, showToast]);

  const handleExportPdf = async (opts: { openInSquint?: boolean; includeSpeakerNotes?: boolean }) => {
    if (!deck || exporting) return;
    setExporting(true);
    try {
      const hydrated = await hydrateDeckBlobsForExport(deck, drive);
      const bytes = await generateSlidewaysPdf(hydrated, {
        includeSpeakerNotes: opts.includeSpeakerNotes,
      });
      const safeBase = (deck.title || 'Presentation').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Presentation';
      const fileName = `${safeBase}${opts.includeSpeakerNotes ? ' (Notes)' : ''}.pdf`;

      if (opts.openInSquint) {
        const meta = await drive.createBlobFile('squint', fileName, bytes, 'application/pdf', {
          folderPath: '/PDFs',
        });
        await refreshIndex();
        showToast(`Exported ${fileName} to Squint`, {
          level: 'success',
          quip: 'Now with zero 9-second cloud render spinners.',
        });
        dispatchIntent({ type: 'open-in-squint', fileId: meta.id, page: 1 }, true);
      } else {
        triggerDownloadBytes(bytes, fileName, 'application/pdf');
        showToast(`Downloaded ${fileName}`, { level: 'success' });
      }
    } catch (err) {
      showToast(`PDF export failed: ${err instanceof Error ? err.message : 'Unknown error'}`, {
        level: 'error',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleExportHtml = async () => {
    if (!deck || exporting) return;
    setExporting(true);
    try {
      const hydrated = await hydrateDeckBlobsForExport(deck, drive);
      const html = exportDeckToHtml(hydrated);
      const safeBase = (deck.title || 'Presentation').replace(/[\\/:*?"<>|]+/g, '').trim() || 'Presentation';
      triggerDownloadText(html, `${safeBase}.html`, 'text/html;charset=utf-8');
      showToast(`Exported interactive deck ${safeBase}.html`, {
        level: 'success',
        quip: 'Keyboard nav, laser pointer, and speaker notes bundled in a single file.',
      });
    } finally {
      setExporting(false);
    }
  };

  // -------------------------------------------------------------------------
  // Editor Keyboard Shortcuts
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (presenting || !deck) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();
      const editable = isEditableElement(e.target);

      // Present Mode: F5 or Cmd/Ctrl+Enter
      if (e.key === 'F5' || (mod && e.key === 'Enter')) {
        e.preventDefault();
        setEditingId(null);
        setPresenting(true);
        return;
      }

      // Save Snapshot: Cmd/Ctrl+S
      if (mod && !e.shiftKey && lower === 's') {
        e.preventDefault();
        void handleSaveSnapshot();
        return;
      }

      if (editable || editingId) return;

      // Undo / Redo
      if (mod && lower === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && lower === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Duplicate
      if (mod && lower === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }

      // Group / Ungroup
      if (mod && lower === 'g') {
        e.preventDefault();
        if (e.shiftKey) handleUngroupSelected();
        else handleGroupSelected();
        return;
      }

      // Select All on Slide
      if (mod && lower === 'a' && activeSlide) {
        e.preventDefault();
        setSelectedIds(new Set(activeSlide.elements.map((el) => el.id)));
        return;
      }

      // Copy / Paste Elements
      if (mod && lower === 'c' && activeSlide && selectedIds.size > 0) {
        e.preventDefault();
        clipboardRef.current = activeSlide.elements
          .filter((el) => selectedIds.has(el.id))
          .map((el) => JSON.parse(JSON.stringify(el)));
        showToast(`Copied ${clipboardRef.current.length} element(s)`, { level: 'info' });
        return;
      }

      if (mod && lower === 'v' && activeSlide && clipboardRef.current.length > 0) {
        e.preventDefault();
        const clones = clipboardRef.current.map((el) => ({
          ...JSON.parse(JSON.stringify(el)),
          id: uid('el'),
          x: Math.min(900, el.x + 20),
          y: Math.min(480, el.y + 20),
        }));
        updateActiveSlide((s) => ({ ...s, elements: [...s.elements, ...clones] }));
        setSelectedIds(new Set(clones.map((c: SlideElement) => c.id)));
        return;
      }

      // Delete selected elements
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0) {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }

      // Arrow Nudge (2px, Shift = 10px)
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key) &&
        selectedIds.size > 0 &&
        activeSlide
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 2;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const patches: Record<string, Partial<SlideElement>> = {};
        for (const el of activeSlide.elements) {
          if (selectedIds.has(el.id)) {
            patches[el.id] = { x: el.x + dx, y: el.y + dy };
          }
        }
        handleCommitElementPatches(patches, true);
        return;
      }

      // PageUp / PageDown navigate slides
      if (e.key === 'PageDown' && activeSlideIdx < deck.slides.length - 1) {
        e.preventDefault();
        setActiveSlideIdx((i) => i + 1);
        setSelectedIds(new Set());
        return;
      }
      if (e.key === 'PageUp' && activeSlideIdx > 0) {
        e.preventDefault();
        setActiveSlideIdx((i) => i - 1);
        setSelectedIds(new Set());
        return;
      }

      // Esc deselects
      if (e.key === 'Escape' && selectedIds.size > 0) {
        setSelectedIds(new Set());
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeSlide,
    activeSlideIdx,
    deck,
    editingId,
    handleCommitElementPatches,
    handleDeleteSelected,
    handleDuplicateSelected,
    handleGroupSelected,
    handleRedo,
    handleSaveSnapshot,
    handleUndo,
    handleUngroupSelected,
    presenting,
    selectedIds,
    showToast,
    updateActiveSlide,
  ]);

  const selectedElements = useMemo(
    () => (activeSlide ? activeSlide.elements.filter((e) => selectedIds.has(e.id)) : []),
    [activeSlide, selectedIds],
  );
  const singleSelected = selectedElements.length === 1 ? selectedElements[0] : null;
  const hasGroupSelected = selectedElements.some((e) => Boolean(e.groupId));

  const patchSelected = (patch: Partial<SlideElement>) => {
    const patches: Record<string, Partial<SlideElement>> = {};
    for (const el of selectedElements) patches[el.id] = patch;
    handleCommitElementPatches(patches, true);
  };

  const statusText = deck
    ? `Slide ${Math.min(activeSlideIdx + 1, Math.max(1, deck.slides.length))} of ${deck.slides.length} · ${saving ? 'Saving…' : 'Saved'}`
    : 'Ready';

  // -------------------------------------------------------------------------
  // Render Empty State when Workspace has no Slideways Decks yet
  // -------------------------------------------------------------------------

  if (!activeFileId || (!loading && !deck)) {
    return (
      <div className="sw-app">
        <AppHeader
          app="slideways"
          title="Slideways"
          status="No deck open"
          actions={
            <button
              type="button"
              className="br-btn br-btn-primary br-btn-sm"
              onClick={() => void createBlankFile('slideways')}
            >
              <Plus size={14} /> New Deck
            </button>
          }
        />
        <main className="sw-empty-main">
          <EmptyState
            app="slideways"
            actions={
              <>
                <button
                  type="button"
                  className="br-btn br-btn-primary"
                  onClick={() => void createBlankFile('slideways')}
                >
                  <FilePlus2 size={15} /> New Blank Presentation
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-subtle"
                  onClick={() => void loadSampleForApp('slideways')}
                >
                  <Sparkles size={15} /> Load Sample Deck
                </button>
              </>
            }
          />
        </main>
      </div>
    );
  }

  if (loading || !deck || !activeSlide) {
    return (
      <div className="sw-app">
        <AppHeader app="slideways" title="Loading…" />
        <div className="br-loading-screen">
          <div className="br-spinner" />
        </div>
      </div>
    );
  }

  const notesWordCount = countWords(activeSlide.speakerNotes || '');

  return (
    <div className="sw-app">
      {/* Hidden local image upload input */}
      <input
        ref={headerUploadRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleHeaderImageUpload(file);
          e.target.value = '';
        }}
      />

      {/* ======================== UNIFIED KEYNOTE HEADER ======================== */}
      <AppHeader
        app="slideways"
        title={deck.title}
        onTitleChange={handleTitleChange}
        status={statusText}
        center={
          <div className="sw-insert-bar">
            {/* + Slide Popover (8 Layouts) */}
            <Popover
              align="left"
              width={260}
              trigger={
                <button type="button" className="br-btn br-btn-subtle br-btn-sm" title="Insert new slide">
                  <Plus size={14} /> Slide <ChevronDown size={12} />
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">Add Slide Layout</div>
                  <div className="sw-pop-layout-grid">
                    {SLIDE_LAYOUTS.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        className="sw-pop-layout-item"
                        onClick={() => {
                          handleAddSlide(l.id);
                          close();
                        }}
                      >
                        <strong>{l.label}</strong>
                        <small>{l.desc}</small>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </Popover>

            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-sm"
              title="Insert Text Box"
              onClick={() => handleInsertElement('text')}
            >
              <Type size={14} /> Text
            </button>

            {/* Shapes & Rich Elements Popover */}
            <Popover
              align="center"
              width={236}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm" title="Insert Shapes & Blocks">
                  <Shapes size={14} /> Elements <ChevronDown size={11} />
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">Typography & Cards</div>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('heading'); close(); }}>
                    <span className="br-menu-item-left"><Heading size={14} /> Heading</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('bullet_list'); close(); }}>
                    <span className="br-menu-item-left"><List size={14} /> Bullet List</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('rounded_card'); close(); }}>
                    <span className="br-menu-item-left"><Square size={14} /> Rounded Card</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('metric_card'); close(); }}>
                    <span className="br-menu-item-left"><Sparkles size={14} /> Metric KPI Card</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('pill_badge'); close(); }}>
                    <span className="br-menu-item-left"><Tag size={14} /> Pill Badge</span>
                  </button>
                  <div className="br-menu-sep" />
                  <div className="br-menu-label">Vectors & Media</div>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('circle'); close(); }}>
                    <span className="br-menu-item-left"><Circle size={14} /> Circle</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('arrow'); close(); }}>
                    <span className="br-menu-item-left"><ArrowRight size={14} /> Arrow</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('line'); close(); }}>
                    <span className="br-menu-item-left"><Minus size={14} /> Line</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('code'); close(); }}>
                    <span className="br-menu-item-left"><Code2 size={14} /> Code Snippet</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleInsertElement('icon'); close(); }}>
                    <span className="br-menu-item-left"><Sparkles size={14} /> Vector Icon</span>
                  </button>
                </>
              )}
            </Popover>

            {/* Image Popover */}
            <Popover
              align="center"
              width={220}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm" title="Insert Image">
                  <ImageIcon size={14} /> Image
                </button>
              }
            >
              {(close) => (
                <>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      headerUploadRef.current?.click();
                    }}
                  >
                    <span className="br-menu-item-left"><Upload size={14} /> Upload from Computer…</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      setImagePickerTarget('new');
                    }}
                  >
                    <span className="br-menu-item-left"><FolderOpen size={14} /> Choose from Hoard…</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      const url = window.prompt('Paste an image URL (https://…):');
                      if (url?.trim()) {
                        handleInsertElement('image', { imageUrl: url.trim(), content: 'Linked image' });
                      }
                    }}
                  >
                    <span className="br-menu-item-left"><ImageIcon size={14} /> Insert from URL…</span>
                  </button>
                </>
              )}
            </Popover>

            <button
              type="button"
              className="br-btn br-btn-ghost br-btn-sm"
              title="Insert Editable Table"
              onClick={() => handleInsertElement('table')}
            >
              <Table2 size={14} /> Table
            </button>

            {/* Chart Popover */}
            <Popover
              align="center"
              width={196}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm" title="Insert Live Chart">
                  <BarChart3 size={14} /> Chart
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">Insert Chart</div>
                  {(['bar', 'line', 'area', 'pie', 'donut'] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      className="br-menu-item"
                      onClick={() => {
                        handleInsertElement('chart', {
                          chartConfig: {
                            kind,
                            title: `${kind[0].toUpperCase() + kind.slice(1)} Chart`,
                            data: [
                              { label: 'Q1', value: 38, color: '#D97706' },
                              { label: 'Q2', value: 56, color: '#0071E3' },
                              { label: 'Q3', value: 74, color: '#1D9A6C' },
                              { label: 'Q4', value: 96, color: '#4F46E5' },
                            ],
                          },
                        });
                        close();
                      }}
                    >
                      <span className="br-menu-item-left">
                        <BarChart3 size={14} /> {kind[0].toUpperCase() + kind.slice(1)} Chart
                      </span>
                    </button>
                  ))}
                </>
              )}
            </Popover>
          </div>
        }
        actions={
          <>
            {/* File & Export Popover */}
            <Popover
              align="right"
              width={254}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm">
                  File <ChevronDown size={11} />
                </button>
              }
            >
              {(close) => (
                <>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void createBlankFile('slideways');
                    }}
                  >
                    <span className="br-menu-item-left"><FilePlus2 size={14} /> New Blank Deck</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void loadSampleForApp('slideways');
                    }}
                  >
                    <span className="br-menu-item-left"><Sparkles size={14} /> Load Sample Deck</span>
                  </button>

                  {slideFiles.length > 1 && (
                    <>
                      <div className="br-menu-sep" />
                      <div className="br-menu-label">Recent Decks</div>
                      {slideFiles.slice(0, 6).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className="br-menu-item"
                          onClick={() => {
                            close();
                            openApp('slideways', f.id);
                          }}
                        >
                          <span className="br-menu-item-left" style={{ overflow: 'hidden' }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {cleanDisplayName(f.name)}
                            </span>
                          </span>
                          {f.id === activeFileId && <Check size={13} style={{ color: 'var(--app-slideways)' }} />}
                        </button>
                      ))}
                    </>
                  )}

                  <div className="br-menu-sep" />
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleSaveSnapshot();
                    }}
                  >
                    <span className="br-menu-item-left"><Save size={14} /> Save Snapshot</span>
                    <span className="br-kbd">⌘S</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      setVersionDrawerOpen(true);
                    }}
                  >
                    <span className="br-menu-item-left"><History size={14} /> Version History…</span>
                  </button>

                  <div className="br-menu-sep" />
                  <div className="br-menu-label">Export & Share</div>
                  <button
                    type="button"
                    className="br-menu-item"
                    disabled={exporting}
                    onClick={() => {
                      close();
                      void handleExportPdf({ openInSquint: true });
                    }}
                  >
                    <span className="br-menu-item-left"><FileText size={14} /> Export PDF → Open in Squint</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    disabled={exporting}
                    onClick={() => {
                      close();
                      void handleExportPdf({ openInSquint: false });
                    }}
                  >
                    <span className="br-menu-item-left"><Download size={14} /> Download PDF</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    disabled={exporting}
                    onClick={() => {
                      close();
                      void handleExportPdf({ openInSquint: false, includeSpeakerNotes: true });
                    }}
                  >
                    <span className="br-menu-item-left"><Download size={14} /> Download PDF + Notes</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    disabled={exporting}
                    onClick={() => {
                      close();
                      void handleExportHtml();
                    }}
                  >
                    <span className="br-menu-item-left"><FileCode2 size={14} /> Export Interactive HTML</span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      window.print();
                    }}
                  >
                    <span className="br-menu-item-left"><Printer size={14} /> Print Slides</span>
                    <span className="br-kbd">⌘P</span>
                  </button>
                </>
              )}
            </Popover>

            {/* Quick Theme & Transition Popover */}
            <Popover
              align="right"
              width={244}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm" title="Deck theme & transition">
                  <Palette size={14} /> Theme
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">Curated Themes</div>
                  {SLIDE_THEME_ORDER.map((tid) => {
                    const t = SLIDE_THEMES[tid];
                    return (
                      <button
                        key={tid}
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          commitDeck((prev) => ({ ...prev, theme: tid }));
                          close();
                        }}
                      >
                        <span className="br-menu-item-left">
                          <span
                            className="sw-pop-theme-dot"
                            style={{ background: t.bg, borderColor: t.accent }}
                          />
                          <span>{t.name}</span>
                        </span>
                        {deck.theme === tid && <Check size={13} style={{ color: 'var(--app-slideways)' }} />}
                      </button>
                    );
                  })}
                  <div className="br-menu-sep" />
                  <div className="br-menu-label">Slide Transition</div>
                  {SLIDE_TRANSITIONS.map((tr) => (
                    <button
                      key={tr.id}
                      type="button"
                      className="br-menu-item"
                      onClick={() => {
                        commitDeck((prev) => ({ ...prev, transition: tr.id }));
                        close();
                      }}
                    >
                      <span className="br-menu-item-left">{tr.label}</span>
                      {deck.transition === tr.id && <Check size={13} style={{ color: 'var(--app-slideways)' }} />}
                    </button>
                  ))}
                </>
              )}
            </Popover>

            <button
              type="button"
              className="br-icon-btn"
              data-active={inspectorOpen}
              title="Toggle Format Inspector"
              aria-label="Toggle Format Inspector"
              onClick={() => setInspectorOpen((v) => !v)}
            >
              <PanelRight size={15} />
            </button>

            <button
              type="button"
              className="br-btn br-btn-sm sw-play-btn"
              title="Present Slides (F5 / ⌘Enter)"
              onClick={() => {
                setEditingId(null);
                setPresenting(true);
              }}
            >
              <Play size={13} fill="currentColor" /> Play
            </button>
          </>
        }
      />

      {/* ======================== CONTEXTUAL 38PX TOOLBAR ======================== */}
      <div className="br-tool-bar sw-toolbar">
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          disabled={historyCounts.past === 0}
          onClick={handleUndo}
          title="Undo (⌘Z)"
          aria-label="Undo"
        >
          <Undo2 size={14} />
        </button>
        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          disabled={historyCounts.future === 0}
          onClick={handleRedo}
          title="Redo (⌘⇧Z)"
          aria-label="Redo"
        >
          <Redo2 size={14} />
        </button>

        <span className="br-tool-sep" />

        <button
          type="button"
          className="br-icon-btn br-icon-btn-sm"
          data-active={filmstripOpen && viewMode === 'stage'}
          title="Toggle Filmstrip"
          onClick={() => {
            setViewMode('stage');
            setFilmstripOpen((v) => !v);
          }}
        >
          <PanelLeft size={14} />
        </button>
        <button
          type="button"
          className="br-btn br-btn-ghost br-btn-xs"
          data-active={viewMode === 'sorter'}
          title="Toggle Slide Sorter Grid View"
          onClick={() => setViewMode((m) => (m === 'sorter' ? 'stage' : 'sorter'))}
        >
          <LayoutGrid size={13} /> Grid
        </button>

        <span className="br-tool-sep" />

        {/* Contextual Controls when Element(s) Selected */}
        {selectedElements.length > 0 && viewMode === 'stage' ? (
          <>
            {singleSelected && (
              <>
                <div className="sw-stepper">
                  <button
                    type="button"
                    className="sw-stepper-btn"
                    title="Decrease font size"
                    onClick={() =>
                      patchSelected({ fontSize: Math.max(10, (singleSelected.fontSize || 18) - 2) })
                    }
                  >
                    −
                  </button>
                  <span className="sw-stepper-val br-tabular">{singleSelected.fontSize}pt</span>
                  <button
                    type="button"
                    className="sw-stepper-btn"
                    title="Increase font size"
                    onClick={() =>
                      patchSelected({ fontSize: Math.min(120, (singleSelected.fontSize || 18) + 2) })
                    }
                  >
                    +
                  </button>
                </div>

                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  data-active={Boolean(singleSelected.bold)}
                  title="Bold"
                  onClick={() => patchSelected({ bold: !singleSelected.bold })}
                >
                  <Bold size={13} />
                </button>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  data-active={Boolean(singleSelected.italic)}
                  title="Italic"
                  onClick={() => patchSelected({ italic: !singleSelected.italic })}
                >
                  <Italic size={13} />
                </button>

                <span className="br-tool-sep" />

                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  data-active={singleSelected.align === 'left'}
                  title="Align Left"
                  onClick={() => patchSelected({ align: 'left' })}
                >
                  <AlignLeft size={13} />
                </button>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  data-active={singleSelected.align === 'center'}
                  title="Align Center"
                  onClick={() => patchSelected({ align: 'center' })}
                >
                  <AlignCenter size={13} />
                </button>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  data-active={singleSelected.align === 'right'}
                  title="Align Right"
                  onClick={() => patchSelected({ align: 'right' })}
                >
                  <AlignRight size={13} />
                </button>
                <span className="br-tool-sep" />
              </>
            )}

            {/* Quick Text Color & Fill Color Popovers */}
            <Popover
              align="left"
              width={196}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-xs" title="Text color">
                  <span
                    className="sw-tb-swatch"
                    style={{ background: singleSelected?.textColor || palette.ink }}
                  />
                  Text
                </button>
              }
            >
              {(close) => (
                <div style={{ padding: 6 }}>
                  <div className="sw-swatch-row">
                    {TEXT_SWATCHES.map((sw) => (
                      <button
                        key={sw.value}
                        type="button"
                        className="sw-mini-swatch"
                        style={{ background: sw.value }}
                        title={sw.label}
                        onClick={() => {
                          patchSelected({ textColor: sw.value });
                          close();
                        }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="br-btn br-btn-ghost br-btn-xs"
                    style={{ width: '100%', marginTop: 6 }}
                    onClick={() => {
                      patchSelected({ textColor: undefined });
                      close();
                    }}
                  >
                    Auto Theme Color
                  </button>
                </div>
              )}
            </Popover>

            <Popover
              align="left"
              width={204}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-xs" title="Fill color">
                  <span
                    className="sw-tb-swatch"
                    style={{ background: singleSelected?.fillColor || 'transparent' }}
                  />
                  Fill
                </button>
              }
            >
              {(close) => (
                <div style={{ padding: 6 }}>
                  <div className="sw-swatch-row">
                    {FILL_SWATCHES.map((sw) => (
                      <button
                        key={sw.value}
                        type="button"
                        className="sw-mini-swatch"
                        style={{ background: sw.value }}
                        title={sw.label}
                        onClick={() => {
                          patchSelected({ fillColor: sw.value });
                          close();
                        }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    className="br-btn br-btn-ghost br-btn-xs"
                    style={{ width: '100%', marginTop: 6 }}
                    onClick={() => {
                      patchSelected({ fillColor: undefined });
                      close();
                    }}
                  >
                    No Fill (Transparent)
                  </button>
                </div>
              )}
            </Popover>

            <span className="br-tool-sep" />

            {/* Align & Distribute Toolbar Popover */}
            <Popover
              align="left"
              width={216}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-xs" title="Align & Distribute">
                  <AlignCenterVertical size={13} /> Align <ChevronDown size={10} />
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">
                    {selectedElements.length > 1 ? 'Align Selection' : 'Align to Slide'}
                  </div>
                  <button type="button" className="br-menu-item" onClick={() => { handleAlignSelected('left'); close(); }}>
                    <span className="br-menu-item-left"><AlignStartVertical size={13} /> Align Left</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleAlignSelected('center-h'); close(); }}>
                    <span className="br-menu-item-left"><AlignCenterVertical size={13} /> Center Horizontally</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleAlignSelected('right'); close(); }}>
                    <span className="br-menu-item-left"><AlignEndVertical size={13} /> Align Right</span>
                  </button>
                  <div className="br-menu-sep" />
                  <button type="button" className="br-menu-item" onClick={() => { handleAlignSelected('top'); close(); }}>
                    <span className="br-menu-item-left"><AlignStartHorizontal size={13} /> Align Top</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleAlignSelected('middle-v'); close(); }}>
                    <span className="br-menu-item-left"><AlignCenterHorizontal size={13} /> Middle Vertically</span>
                  </button>
                  <button type="button" className="br-menu-item" onClick={() => { handleAlignSelected('bottom'); close(); }}>
                    <span className="br-menu-item-left"><AlignEndHorizontal size={13} /> Align Bottom</span>
                  </button>
                  {selectedElements.length >= 3 && (
                    <>
                      <div className="br-menu-sep" />
                      <button type="button" className="br-menu-item" onClick={() => { handleAlignSelected('distribute-h'); close(); }}>
                        <span className="br-menu-item-left"><AlignHorizontalSpaceAround size={13} /> Distribute Horizontally</span>
                      </button>
                      <button type="button" className="br-menu-item" onClick={() => { handleAlignSelected('distribute-v'); close(); }}>
                        <span className="br-menu-item-left"><AlignVerticalSpaceAround size={13} /> Distribute Vertically</span>
                      </button>
                    </>
                  )}
                </>
              )}
            </Popover>

            {selectedElements.length >= 2 && (
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-xs"
                title="Group (⌘G)"
                onClick={handleGroupSelected}
              >
                <Group size={13} /> Group
              </button>
            )}
            {hasGroupSelected && (
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-xs"
                title="Ungroup (⌘⇧G)"
                onClick={handleUngroupSelected}
              >
                <Ungroup size={13} /> Ungroup
              </button>
            )}

            {/* Live Cellmate Sync quick button when linked chart is selected */}
            {singleSelected?.kind === 'chart' && singleSelected.chartConfig?.linkedSheet && (
              <>
                <span className="br-tool-sep" />
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  disabled={refreshingChartId === singleSelected.id}
                  onClick={() => void handleRefreshLinkedChart(singleSelected.id)}
                >
                  <RefreshCw
                    size={12}
                    className={refreshingChartId === singleSelected.id ? 'sw-spin' : undefined}
                  />
                  Refresh from Cellmate
                </button>
              </>
            )}

            {singleSelected?.kind === 'image' && (
              <>
                <span className="br-tool-sep" />
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  onClick={() => setImagePickerTarget(singleSelected.id)}
                >
                  <FolderOpen size={12} /> Replace Image…
                </button>
              </>
            )}

            <span className="br-tool-sep" />
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              title="Duplicate (⌘D)"
              onClick={handleDuplicateSelected}
            >
              <Copy size={13} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              style={{ color: 'var(--danger)' }}
              title="Delete (Del)"
              onClick={handleDeleteSelected}
            >
              <Trash2 size={13} />
            </button>
          </>
        ) : (
          <div className="sw-toolbar-hint">
            <span>{palette.name}</span>
            <span className="sw-dot-sep">·</span>
            <span>
              {SLIDE_TRANSITIONS.find((t) => t.id === deck.transition)?.label ?? deck.transition}
            </span>
            <span className="sw-dot-sep">·</span>
            <span className="sw-hint-muted">
              Double-click text to edit · Drag empty stage to marquee select · F5 to present
            </span>
          </div>
        )}

        {/* Right Side: Zoom Select & Speaker Notes Toggle */}
        <div className="sw-toolbar-right">
          {viewMode === 'stage' && (
            <select
              className="sw-zoom-select br-tabular"
              aria-label="Canvas zoom"
              value={String(zoomMode)}
              onChange={(e) => {
                const v = e.target.value;
                setZoomMode(v === 'fit' ? 'fit' : (Number(v) as ZoomMode));
              }}
            >
              <option value="fit">Fit</option>
              <option value="0.5">50%</option>
              <option value="0.75">75%</option>
              <option value="1">100%</option>
              <option value="1.5">150%</option>
            </select>
          )}
          <button
            type="button"
            className="br-btn br-btn-ghost br-btn-xs"
            data-active={notesOpen}
            onClick={() => setNotesOpen((v) => !v)}
            title="Toggle Speaker Notes drawer"
          >
            <FileText size={13} /> Notes
          </button>
        </div>
      </div>

      {/* ======================== MAIN 3-PANE WORKSPACE ======================== */}
      <div className="sw-workspace">
        {viewMode === 'sorter' ? (
          <SlideSorterGrid
            slides={deck.slides}
            activeIndex={activeSlideIdx}
            theme={deck.theme}
            onSelect={(idx) => setActiveSlideIdx(idx)}
            onOpenEditor={(idx) => {
              setActiveSlideIdx(idx);
              setViewMode('stage');
            }}
            onPresentFrom={(idx) => {
              setActiveSlideIdx(idx);
              setPresenting(true);
            }}
            onAddSlide={() => handleAddSlide('title_body')}
            onDuplicateSlide={handleDuplicateSlide}
            onDeleteSlide={handleDeleteSlide}
            onReorderSlide={handleReorderSlide}
          />
        ) : (
          <>
            {filmstripOpen && (
              <SlideFilmstrip
                slides={deck.slides}
                activeIndex={activeSlideIdx}
                theme={deck.theme}
                onSelect={(idx) => {
                  setActiveSlideIdx(idx);
                  setSelectedIds(new Set());
                  setEditingId(null);
                }}
                onAddSlide={() => handleAddSlide('title_body')}
                onDuplicateSlide={handleDuplicateSlide}
                onDeleteSlide={handleDeleteSlide}
                onReorderSlide={handleReorderSlide}
                onOpenSorter={() => setViewMode('sorter')}
              />
            )}

            <div className="sw-center-col">
              <SlideStage
                slide={activeSlide}
                slideIndex={activeSlideIdx}
                totalSlides={deck.slides.length}
                theme={deck.theme}
                selectedIds={selectedIds}
                editingId={editingId}
                zoomMode={zoomMode}
                onZoomModeChange={setZoomMode}
                onSelectIds={setSelectedIds}
                onSetEditingId={setEditingId}
                onCommitElementPatches={handleCommitElementPatches}
                onDuplicateSelected={handleDuplicateSelected}
                onDeleteSelected={handleDeleteSelected}
                onGroupSelected={handleGroupSelected}
                onUngroupSelected={handleUngroupSelected}
                onReorderZ={handleReorderZ}
                onRefreshLinkedChart={(id) => void handleRefreshLinkedChart(id)}
                refreshingChartId={refreshingChartId}
                onOpenImagePicker={(id) => setImagePickerTarget(id)}
              />

              {/* Collapsible Bottom Speaker Notes Drawer */}
              <div className={`sw-notes-drawer ${notesOpen ? 'is-open' : ''}`}>
                <button
                  type="button"
                  className="sw-notes-bar"
                  onClick={() => setNotesOpen((v) => !v)}
                >
                  <span className="sw-notes-bar-left">
                    <FileText size={13} />
                    <span>Speaker Notes</span>
                    <span className="sw-notes-count br-tabular">
                      {notesWordCount} {notesWordCount === 1 ? 'word' : 'words'}
                    </span>
                  </span>
                  {notesOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                </button>
                {notesOpen && (
                  <textarea
                    className="sw-notes-textarea"
                    placeholder="Add presenter cues, talking points, or comic timing reminders for this slide…"
                    value={activeSlide.speakerNotes}
                    onChange={(e) =>
                      updateActiveSlide((s) => ({ ...s, speakerNotes: e.target.value }), false)
                    }
                  />
                )}
              </div>
            </div>

            {inspectorOpen && (
              <FormatInspector
                deck={deck}
                slide={activeSlide}
                selectedIds={selectedIds}
                activeTab={inspectorTab}
                onTabChange={setInspectorTab}
                onSelectIds={setSelectedIds}
                onUpdateElements={handleCommitElementPatches}
                onAlignSelected={handleAlignSelected}
                onGroupSelected={handleGroupSelected}
                onUngroupSelected={handleUngroupSelected}
                onDuplicateSelected={handleDuplicateSelected}
                onDeleteSelected={handleDeleteSelected}
                onReorderZ={handleReorderZ}
                onMoveLayerIndex={handleMoveLayerIndex}
                onThemeChange={(nextTheme: SlideThemeId) =>
                  commitDeck((prev) => ({ ...prev, theme: nextTheme }))
                }
                onTransitionChange={(nextTransition: SlideTransition) =>
                  commitDeck((prev) => ({ ...prev, transition: nextTransition }))
                }
                onApplySlideLayout={(layout) => {
                  const fresh = createSlideFromLayout(layout, deck.theme);
                  updateActiveSlide((s) => ({
                    ...s,
                    layout,
                    elements: fresh.elements,
                  }));
                  setSelectedIds(new Set());
                  setEditingId(null);
                }}
                onUpdateSlide={(patch) => updateActiveSlide((s) => ({ ...s, ...patch }))}
                onUploadImageForElement={(id, file) => void handleUploadImageForElement(id, file)}
                onOpenHoardImagePicker={(id) => setImagePickerTarget(id)}
                onOpenHoardBgPicker={() => setImagePickerTarget('bg')}
                onRefreshLinkedChart={(id) => void handleRefreshLinkedChart(id)}
                refreshingChartId={refreshingChartId}
              />
            )}
          </>
        )}
      </div>

      {/* ======================== MODALS, DRAWERS & PRESENTER ======================== */}
      <HoardFilePickerModal
        open={imagePickerTarget !== null}
        onClose={() => setImagePickerTarget(null)}
        onSelect={(file) => void handleHoardImagePicked(file)}
        title={imagePickerTarget === 'bg' ? 'Choose Slide Background Image' : 'Choose Slide Image from Hoard'}
        mimePrefix="image/"
        allowUpload={true}
        accept="image/*"
      />

      <VersionHistoryDrawer
        open={versionDrawerOpen}
        fileId={activeFileId}
        onClose={() => setVersionDrawerOpen(false)}
        onRestored={() => void reload()}
      />

      {presenting && (
        <PresenterOverlay
          deck={deck}
          initialSlideIndex={activeSlideIdx}
          onExit={() => setPresenting(false)}
          onTriggerConfetti={triggerConfetti}
        />
      )}

      {/* Print-Only 16:9 Slide Sheet */}
      <div className="sw-print-deck" aria-hidden="true">
        {deck.slides.map((slide, idx) => (
          <div key={slide.id} className="sw-print-page">
            <SlideRenderer
              slide={slide}
              theme={deck.theme}
              slideIndex={idx}
              totalSlides={deck.slides.length}
              showPageNumber={true}
              interactive={false}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
