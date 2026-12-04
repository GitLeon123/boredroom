import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileDown,
  FileText,
  FolderOpen,
  Highlighter,
  Lock,
  Mail,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Moon,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenTool,
  Plus,
  Redo2,
  RotateCw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Stamp,
  StickyNote,
  Strikethrough,
  Sun,
  Underline,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  cleanDisplayName,
  clamp,
  copyToClipboard,
  debounce,
  formatBytes,
  isEditableElement,
  nowIso,
  pickTone,
  triggerDownloadBytes,
  uid,
  type FileMeta,
  type PdfAnnotation,
  type SquintWorkspace,
} from '@/core';
import {
  AppHeader,
  EmptyState,
  HoardFilePickerModal,
  Popover,
  SegmentedControl,
} from '@/components';
import { buildBlankSquintWorkspace, useIntentConsumer, useWorkspace } from '@/storage';
import {
  PdfLoadError,
  burnAnnotationsIntoPdf,
  extractAllPdfText,
  extractPdfPages,
  generateHandbookPdfBytes,
  loadPdfDocument,
  mergePdfs,
  organizePdfPages,
  readPdfOutline,
  renderPdfThumbnailDataUrl,
  searchPdfText,
  type PdfJsDocument,
  type PdfOutlineItem,
  type PdfPageText,
} from '@/engines/pdf';
import { FindBar } from './components/FindBar';
import { LeftSidebar } from './components/LeftSidebar';
import {
  PdfPageView,
  type ArmedStamp,
  type SavedSignature,
  type TextSelectionPayload,
} from './components/PdfPageView';
import { RightStudioDrawer } from './components/RightStudioDrawer';
import {
  SQUINT_MAX_ZOOM,
  SQUINT_MIN_ZOOM,
  SQUINT_MODE_ZOOM,
  SQUINT_ZOOM_PRESETS,
  formatExtractedTextForTypo,
  loadSquintSidecar,
  remapAnnotationsAfterPageOps,
  saveSquintSidecar,
  type SquintLeftTab,
  type SquintRightTab,
  type SquintTool,
  type SquintViewMode,
} from './utils';
import './squint.css';

interface PageDim {
  width: number;
  height: number;
}

export default function SquintApp() {
  const {
    drive,
    files,
    route,
    settings,
    refreshIndex,
    openApp,
    dispatchIntent,
    showToast,
  } = useWorkspace();

  // All visible PDFs in Hoard
  const pdfFiles = useMemo(
    () =>
      files.filter(
        (f) =>
          !f.hidden &&
          !f.trashed &&
          f.storageKind === 'blob' &&
          (f.mimeType.toLowerCase() === 'application/pdf' ||
            f.name.toLowerCase().endsWith('.pdf')),
      ),
    [files],
  );

  // Active PDF & Sidecar Workspace state
  const [activeFileId, setActiveFileId] = useState<string | null>(() =>
    route.kind === 'app' && route.app === 'squint' && route.fileId ? route.fileId : null,
  );
  const [sidecarLoaded, setSidecarLoaded] = useState(false);
  const sidecarFileIdRef = useRef<string | null>(null);
  const [workspace, setWorkspace] = useState<SquintWorkspace>(() => buildBlankSquintWorkspace());

  // Undo / Redo history for annotations
  const [undoStack, setUndoStack] = useState<PdfAnnotation[][]>([]);
  const [redoStack, setRedoStack] = useState<PdfAnnotation[][]>([]);

  // Loaded PDF document state
  const [pdfDoc, setPdfDoc] = useState<PdfJsDocument | null>(null);
  const pdfDocRef = useRef<PdfJsDocument | null>(null);
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const [pdfReloadTick, setPdfReloadTick] = useState(0);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadError, setLoadError] = useState<{ message: string; quip?: string } | null>(null);
  const [passwordRequired, setPasswordRequired] = useState<null | 'required' | 'incorrect'>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [pageDims, setPageDims] = useState<PageDim[]>([]);
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [extractedPages, setExtractedPages] = useState<PdfPageText[]>([]);
  const [thumbnails, setThumbnails] = useState<Map<number, string>>(() => new Map());

  // Reading & view controls
  const [viewMode, setViewMode] = useState<SquintViewMode>('continuous');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInputText, setPageInputText] = useState('1');
  const [zoom, setZoom] = useState(1.15);
  const preSquintZoomRef = useRef(1.15);
  const [rotation, setRotation] = useState(0);
  const [darkReading, setDarkReading] = useState(() => settings.theme === 'dark');
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Panels & Find
  const [leftOpen, setLeftOpen] = useState(true);
  const [leftTab, setLeftTab] = useState<SquintLeftTab>('thumbnails');
  const [rightOpen, setRightOpen] = useState(true);
  const [rightTab, setRightTab] = useState<SquintRightTab>('annotate');
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findFocusTick, setFindFocusTick] = useState(0);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  // Studio Tools
  const [activeTool, setActiveTool] = useState<SquintTool>('select');
  const [activeColor, setActiveColor] = useState('#FDE047');
  const [inkSize, setInkSize] = useState(3.5);
  const [showAnnotations, setShowAnnotations] = useState(true);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [armedStamp, setArmedStamp] = useState<ArmedStamp | null>(null);
  const [armedSignature, setArmedSignature] = useState<SavedSignature | null>(null);
  const [selectionPopup, setSelectionPopup] = useState<TextSelectionPayload | null>(null);

  // Modals / busy states
  const [hoardPickerMode, setHoardPickerMode] = useState<null | 'open' | 'merge'>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [organizeBusy, setOrganizeBusy] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const dragDepthRef = useRef(0);

  // Refs
  const shellRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const pageElMapRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const visibleRatioMapRef = useRef<Map<number, number>>(new Map());
  const pendingJumpPageRef = useRef<number | null>(null);

  const activeFile: FileMeta | null = useMemo(
    () => (activeFileId ? pdfFiles.find((f) => f.id === activeFileId) ?? null : null),
    [activeFileId, pdfFiles],
  );

  // Sync Smart Dark Reading Mode when global theme changes
  useEffect(() => {
    setDarkReading(settings.theme === 'dark');
  }, [settings.theme]);

  // Debounced sidecar saver
  const debouncedSaveSidecar = useMemo(
    () =>
      debounce<[SquintWorkspace]>((nextWs) => {
        void saveSquintSidecar(drive, sidecarFileIdRef.current, nextWs).then((id) => {
          sidecarFileIdRef.current = id;
        });
      }, 300),
    [drive],
  );

  useEffect(() => {
    return () => {
      debouncedSaveSidecar.flush();
    };
  }, [debouncedSaveSidecar]);

  // Load sidecar workspace on mount
  useEffect(() => {
    let cancelled = false;
    void loadSquintSidecar(drive).then(({ fileId, workspace: loaded }) => {
      if (cancelled) return;
      sidecarFileIdRef.current = fileId;
      setWorkspace(loaded);
      setSidecarLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [drive]);

  // Resolve initial / route fileId
  useEffect(() => {
    if (route.kind === 'app' && route.app === 'squint' && route.fileId) {
      setActiveFileId(route.fileId);
      return;
    }
    if (!sidecarLoaded) return;
    if (activeFileId && pdfFiles.some((f) => f.id === activeFileId)) return;

    if (workspace.recentFileId && pdfFiles.some((f) => f.id === workspace.recentFileId)) {
      setActiveFileId(workspace.recentFileId);
    } else if (pdfFiles.length > 0) {
      setActiveFileId(pdfFiles[0].id);
    } else {
      setActiveFileId(null);
    }
  }, [activeFileId, pdfFiles, route, sidecarLoaded, workspace.recentFileId]);

  // Persist workspace helper
  const updateWorkspace = useCallback(
    (updater: (prev: SquintWorkspace) => SquintWorkspace) => {
      setWorkspace((prev) => {
        const next = updater(prev);
        debouncedSaveSidecar(next);
        return next;
      });
    },
    [debouncedSaveSidecar],
  );

  // Jump to page helper
  const jumpToPage = useCallback(
    (rawPage: number) => {
      const total = pdfDocRef.current?.numPages ?? pageDims.length;
      if (total <= 0) return;
      const target = clamp(Math.round(rawPage), 1, total);
      setCurrentPage(target);
      setPageInputText(String(target));
      if (viewMode === 'continuous') {
        const el = pageElMapRef.current.get(target);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    },
    [pageDims.length, viewMode],
  );

  // Cross-App Intent Consumer (`open-in-squint`, `open-file`)
  useIntentConsumer('squint', (intent) => {
    if (intent.type === 'open-in-squint' || intent.type === 'open-file') {
      const targetId = intent.fileId;
      const targetPage = intent.page;
      if (targetId === activeFileId) {
        if (targetPage && targetPage >= 1) {
          jumpToPage(targetPage);
        }
      } else {
        pendingJumpPageRef.current = targetPage ?? 1;
        setActiveFileId(targetId);
      }
    }
  });

  // Load PDF bytes and parse with pdfjs-dist whenever activeFileId or pdfReloadTick changes
  const loadActivePdf = useCallback(
    async (fileId: string, password?: string) => {
      setLoadingPdf(true);
      setLoadError(null);
      setPasswordRequired(null);
      setSelectionPopup(null);
      setSelectedAnnotationId(null);

      try {
        const bytes = await drive.getBlobBytes(fileId);
        if (!bytes) {
          setLoadError({
            message: 'PDF binary data could not be found in Hoard.',
          });
          setLoadingPdf(false);
          return;
        }
        pdfBytesRef.current = bytes;

        const doc = await loadPdfDocument(bytes, password);
        if (pdfDocRef.current && pdfDocRef.current !== doc) {
          void pdfDocRef.current.loadingTask.destroy().catch(() => {});
        }
        pdfDocRef.current = doc;
        setPdfDoc(doc);

        // Read intrinsic page dimensions
        const dims: PageDim[] = [];
        for (let p = 1; p <= doc.numPages; p++) {
          const page = await doc.getPage(p);
          const vp = page.getViewport({ scale: 1 });
          dims.push({ width: vp.width, height: vp.height });
        }
        setPageDims(dims);

        const initialPage = clamp(pendingJumpPageRef.current ?? 1, 1, doc.numPages);
        pendingJumpPageRef.current = null;
        setCurrentPage(initialPage);
        setPageInputText(String(initialPage));
        setRotation(0);
        setThumbnails(new Map());
        setExtractedPages([]);
        setOutline([]);
        setLoadingPdf(false);

        // Remember recentFileId if sidecar exists
        if (sidecarFileIdRef.current) {
          updateWorkspace((prev) => ({ ...prev, recentFileId: fileId }));
        }

        // Background: read outline, extract text for search/selection, and render thumbnails
        void readPdfOutline(doc).then((items) => {
          if (pdfDocRef.current === doc) setOutline(items);
        });

        void extractAllPdfText(doc).then((pages) => {
          if (pdfDocRef.current === doc) setExtractedPages(pages);
        });

        void (async () => {
          for (let p = 1; p <= doc.numPages; p++) {
            if (pdfDocRef.current !== doc) return;
            try {
              const dataUrl = await renderPdfThumbnailDataUrl(doc, p, 156);
              if (pdfDocRef.current !== doc) return;
              if (dataUrl) {
                setThumbnails((prev) => {
                  const next = new Map(prev);
                  next.set(p, dataUrl);
                  return next;
                });
                // Cache page-1 thumbnail on Hoard FileMeta too
                if (p === 1) {
                  const meta = await drive.getFileMeta(fileId);
                  if (meta && !meta.thumbnailDataUrl) {
                    await drive.setThumbnail(fileId, dataUrl);
                  }
                }
              }
            } catch {
              // skip thumbnail error
            }
          }
        })();

        // Scroll to requested page once DOM lays out
        if (initialPage > 1) {
          setTimeout(() => {
            const el = pageElMapRef.current.get(initialPage);
            el?.scrollIntoView({ behavior: 'auto', block: 'start' });
          }, 120);
        }
      } catch (err) {
        setLoadingPdf(false);
        if (err instanceof PdfLoadError) {
          if (err.code === 'passwordRequired') {
            setPasswordRequired('required');
            return;
          }
          if (err.code === 'incorrectPassword') {
            setPasswordRequired('incorrect');
            return;
          }
          setLoadError({
            message: err.message,
            quip: settings.humor === 'full' ? err.quip : undefined,
          });
          return;
        }
        setLoadError({
          message: err instanceof Error ? err.message : 'Unable to open PDF.',
        });
      }
    },
    [drive, settings.humor, updateWorkspace],
  );

  useEffect(() => {
    if (!activeFileId) {
      if (pdfDocRef.current) {
        void pdfDocRef.current.loadingTask.destroy().catch(() => {});
        pdfDocRef.current = null;
      }
      pdfBytesRef.current = null;
      setPdfDoc(null);
      setPageDims([]);
      setOutline([]);
      setExtractedPages([]);
      setThumbnails(new Map());
      setLoadError(null);
      setPasswordRequired(null);
      return;
    }
    setUndoStack([]);
    setRedoStack([]);
    void loadActivePdf(activeFileId);
  }, [activeFileId, loadActivePdf, pdfReloadTick]);

  // Destroy PDF.js doc on unmount
  useEffect(() => {
    return () => {
      if (pdfDocRef.current) {
        void pdfDocRef.current.loadingTask.destroy().catch(() => {});
        pdfDocRef.current = null;
      }
    };
  }, []);

  // Sync page input string when currentPage changes
  useEffect(() => {
    setPageInputText(String(currentPage));
  }, [currentPage]);

  // Active document annotations
  const fileAnnotations = useMemo(
    () => (activeFileId ? workspace.annotations.filter((a) => a.fileId === activeFileId) : []),
    [activeFileId, workspace.annotations],
  );

  const fileBookmarks = useMemo(
    () =>
      fileAnnotations
        .filter((a) => a.kind === 'bookmark')
        .sort((a, b) => a.page - b.page),
    [fileAnnotations],
  );

  const annotationCountByPage = useMemo(() => {
    const map = new Map<number, number>();
    for (const a of fileAnnotations) {
      if (a.kind === 'bookmark') continue;
      map.set(a.page, (map.get(a.page) ?? 0) + 1);
    }
    return map;
  }, [fileAnnotations]);

  // Full-document text search
  const searchMatches = useMemo(() => {
    if (!findOpen || !findQuery.trim()) return [];
    return searchPdfText(extractedPages, findQuery);
  }, [extractedPages, findOpen, findQuery]);

  const matchCountByPage = useMemo(() => {
    const map = new Map<number, number>();
    for (const m of searchMatches) {
      map.set(m.page, (map.get(m.page) ?? 0) + 1);
    }
    return map;
  }, [searchMatches]);

  useEffect(() => {
    setActiveMatchIndex(0);
    if (searchMatches.length > 0) {
      jumpToPage(searchMatches[0].page);
    }
  }, [findQuery, searchMatches.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleNextMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    const next = (activeMatchIndex + 1) % searchMatches.length;
    setActiveMatchIndex(next);
    jumpToPage(searchMatches[next].page);
  }, [activeMatchIndex, jumpToPage, searchMatches]);

  const handlePrevMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    const next = (activeMatchIndex - 1 + searchMatches.length) % searchMatches.length;
    setActiveMatchIndex(next);
    jumpToPage(searchMatches[next].page);
  }, [activeMatchIndex, jumpToPage, searchMatches]);

  // Annotation mutations with Undo/Redo
  const mutateFileAnnotations = useCallback(
    (mutator: (prevFileAnns: PdfAnnotation[]) => PdfAnnotation[], recordUndo = true) => {
      if (!activeFileId) return;
      updateWorkspace((prev) => {
        const others = prev.annotations.filter((a) => a.fileId !== activeFileId);
        const current = prev.annotations.filter((a) => a.fileId === activeFileId);
        if (recordUndo) {
          setUndoStack((u) => [...u.slice(-39), current]);
          setRedoStack([]);
        }
        const nextFileAnns = mutator(current);
        return {
          ...prev,
          annotations: [...others, ...nextFileAnns],
        };
      });
    },
    [activeFileId, updateWorkspace],
  );

  const handleAddAnnotation = useCallback(
    (ann: PdfAnnotation) => {
      mutateFileAnnotations((list) => [...list, ann], true);
    },
    [mutateFileAnnotations],
  );

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<PdfAnnotation>) => {
      mutateFileAnnotations(
        (list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)),
        false,
      );
    },
    [mutateFileAnnotations],
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      mutateFileAnnotations((list) => list.filter((a) => a.id !== id), true);
      if (selectedAnnotationId === id) setSelectedAnnotationId(null);
    },
    [mutateFileAnnotations, selectedAnnotationId],
  );

  const handleUndo = useCallback(() => {
    if (!activeFileId || undoStack.length === 0) return;
    const snapshot = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    updateWorkspace((prev) => {
      const current = prev.annotations.filter((a) => a.fileId === activeFileId);
      setRedoStack((r) => [...r, current]);
      const others = prev.annotations.filter((a) => a.fileId !== activeFileId);
      return { ...prev, annotations: [...others, ...snapshot] };
    });
  }, [activeFileId, undoStack, updateWorkspace]);

  const handleRedo = useCallback(() => {
    if (!activeFileId || redoStack.length === 0) return;
    const snapshot = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    updateWorkspace((prev) => {
      const current = prev.annotations.filter((a) => a.fileId === activeFileId);
      setUndoStack((u) => [...u, current]);
      const others = prev.annotations.filter((a) => a.fileId !== activeFileId);
      return { ...prev, annotations: [...others, ...snapshot] };
    });
  }, [activeFileId, redoStack, updateWorkspace]);

  // Bookmarks
  const handleAddBookmark = useCallback(
    (page: number, label: string) => {
      if (!activeFileId) return;
      handleAddAnnotation({
        id: uid('bm'),
        fileId: activeFileId,
        page,
        kind: 'bookmark',
        x: 0.05,
        y: 0.05,
        w: 0.05,
        h: 0.05,
        color: '#DC2626',
        text: label,
        createdAt: nowIso(),
      });
      showToast(`Bookmarked Page ${page}`, { level: 'success' });
    },
    [activeFileId, handleAddAnnotation, showToast],
  );

  // Signatures & Stamps
  const handleSaveSignature = useCallback(
    (sig: SavedSignature) => {
      updateWorkspace((prev) => ({
        ...prev,
        savedSignatures: [sig, ...prev.savedSignatures],
      }));
      setArmedSignature(sig);
      setActiveTool('signature');
      showToast(`Saved signature "${sig.label}"`, {
        level: 'success',
        quip: 'Click anywhere on a page to sign locally.',
      });
    },
    [showToast, updateWorkspace],
  );

  const handleDeleteSignature = useCallback(
    (id: string) => {
      updateWorkspace((prev) => ({
        ...prev,
        savedSignatures: prev.savedSignatures.filter((s) => s.id !== id),
      }));
      if (armedSignature?.id === id) {
        setArmedSignature(null);
        setActiveTool('select');
      }
    },
    [armedSignature, updateWorkspace],
  );

  const handlePlaceSignatureNow = useCallback(
    (sig: SavedSignature) => {
      if (!activeFileId) return;
      const id = uid('ann');
      handleAddAnnotation({
        id,
        fileId: activeFileId,
        page: currentPage,
        kind: 'signature',
        x: 0.54,
        y: 0.78,
        w: 0.25,
        h: 0.08,
        color: '#1E3A8A',
        text: sig.kind === 'typed' ? sig.text : sig.label,
        strokes: sig.kind === 'drawn' ? sig.strokes : undefined,
        createdAt: nowIso(),
      });
      setSelectedAnnotationId(id);
      setActiveTool('select');
      showToast(`Placed signature on Page ${currentPage}`, { level: 'success' });
    },
    [activeFileId, currentPage, handleAddAnnotation, showToast],
  );

  const handlePlaceStampNow = useCallback(
    (stamp: ArmedStamp) => {
      if (!activeFileId) return;
      const id = uid('ann');
      const w = stamp.label.length > 16 ? 0.34 : 0.24;
      handleAddAnnotation({
        id,
        fileId: activeFileId,
        page: currentPage,
        kind: 'stamp',
        x: 0.58 - w / 2,
        y: 0.14,
        w,
        h: 0.062,
        color: stamp.color,
        stampLabel: stamp.label,
        createdAt: nowIso(),
      });
      setSelectedAnnotationId(id);
      setActiveTool('select');
      showToast(`Stamped "${stamp.label}" on Page ${currentPage}`, { level: 'success' });
    },
    [activeFileId, currentPage, handleAddAnnotation, showToast],
  );

  // Open local PDF file or generate Handbook
  const handleOpenLocalPdfFile = useCallback(
    async (file: File) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const meta = await drive.createBlobFile('squint', file.name, bytes, 'application/pdf', {
        folderPath: '/PDFs',
      });
      await refreshIndex();
      pendingJumpPageRef.current = 1;
      setActiveFileId(meta.id);
      openApp('squint', meta.id);
      showToast(`Opened "${cleanDisplayName(meta.name)}"`, {
        level: 'success',
        quip: 'Rendered locally in your browser — zero uploads.',
      });
    },
    [drive, openApp, refreshIndex, showToast],
  );

  const handleGenerateHandbook = useCallback(async () => {
    try {
      const bytes = await generateHandbookPdfBytes();
      const meta = await drive.createBlobFile(
        'squint',
        'Boredroom_Employee_Handbook_Q4.pdf',
        bytes,
        'application/pdf',
        {
          folderPath: '/PDFs',
          starred: true,
          tags: ['handbook', 'q4'],
        },
      );
      await refreshIndex();
      pendingJumpPageRef.current = 1;
      setActiveFileId(meta.id);
      openApp('squint', meta.id);
      showToast('Generated Boredroom Employee Handbook', {
        level: 'success',
        quip: 'Page 3 includes your official Certificate of Completely Thorough Reading.',
      });
    } catch (err) {
      showToast('Failed to generate Employee Handbook', {
        level: 'error',
        quip: err instanceof Error ? err.message : undefined,
      });
    }
  }, [drive, openApp, refreshIndex, showToast]);

  // Burn-In Export & Save to Hoard
  const buildBurnedPdfBytes = useCallback(
    async (burnAnns: boolean): Promise<Uint8Array | null> => {
      const srcBytes = pdfBytesRef.current;
      if (!srcBytes) return null;
      let out = srcBytes;
      if (burnAnns && fileAnnotations.length > 0) {
        out = await burnAnnotationsIntoPdf(out, fileAnnotations);
      }
      if (rotation !== 0 && pdfDocRef.current) {
        const ops = Array.from({ length: pdfDocRef.current.numPages }, (_, i) => ({
          pageIndex: i,
          rotateDelta: rotation,
        }));
        out = await organizePdfPages(out, ops);
      }
      return out;
    },
    [fileAnnotations, rotation],
  );

  const handleDownloadAnnotatedPdf = useCallback(
    async (burnAnns: boolean) => {
      if (!activeFile) return;
      setExportBusy(true);
      try {
        const bytes = await buildBurnedPdfBytes(burnAnns);
        if (!bytes) return;
        const base = activeFile.name.replace(/\.pdf$/i, '');
        const filename = burnAnns ? `${base}_annotated.pdf` : activeFile.name;
        triggerDownloadBytes(bytes, filename, 'application/pdf');
        showToast(
          burnAnns ? `Downloaded "${filename}"` : `Downloaded original PDF`,
          {
            level: 'success',
            quip: burnAnns
              ? 'All highlights, ink, stamps, signatures, and redactions burned in.'
              : undefined,
          },
        );
      } catch (err) {
        showToast('PDF export failed', {
          level: 'error',
          quip: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setExportBusy(false);
      }
    },
    [activeFile, buildBurnedPdfBytes, showToast],
  );

  const handleSaveNewVersionToHoard = useCallback(async () => {
    if (!activeFile) return;
    setExportBusy(true);
    try {
      const burned = await buildBurnedPdfBytes(true);
      if (!burned) return;
      await drive.createSnapshot(activeFile.id, 'Before Squint burn-in');
      await drive.saveBlob(activeFile.id, burned, 'application/pdf');
      // Clear burned visual annotations (keep navigational bookmarks)
      mutateFileAnnotations((list) => list.filter((a) => a.kind === 'bookmark'), false);
      setRotation(0);
      await refreshIndex();
      setPdfReloadTick((t) => t + 1);
      showToast('Saved new PDF version to Hoard', {
        level: 'success',
        quip: 'Previous version safely archived in Hoard Version History.',
      });
    } catch (err) {
      showToast('Could not save version to Hoard', {
        level: 'error',
        quip: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportBusy(false);
    }
  }, [activeFile, buildBurnedPdfBytes, drive, mutateFileAnnotations, refreshIndex, showToast]);

  const handleSaveAnnotatedCopyToHoard = useCallback(async () => {
    if (!activeFile) return;
    setExportBusy(true);
    try {
      const burned = await buildBurnedPdfBytes(true);
      if (!burned) return;
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const copyMeta = await drive.createBlobFile(
        'squint',
        `${base} (Annotated).pdf`,
        burned,
        'application/pdf',
        { folderPath: activeFile.folderPath || '/PDFs', tags: [...activeFile.tags] },
      );
      await refreshIndex();
      showToast(`Saved "${copyMeta.name}" to Hoard`, {
        level: 'success',
        actionLabel: 'Open Copy',
        onAction: () => {
          pendingJumpPageRef.current = 1;
          setActiveFileId(copyMeta.id);
        },
      });
    } catch (err) {
      showToast('Could not save annotated copy', {
        level: 'error',
        quip: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setExportBusy(false);
    }
  }, [activeFile, buildBurnedPdfBytes, drive, refreshIndex, showToast]);

  const handleEmailPdf = useCallback(() => {
    if (!activeFile) return;
    dispatchIntent(
      {
        type: 'compose-email',
        subject: cleanDisplayName(activeFile.name),
        bodyText: `Hi team,\n\nSharing "${cleanDisplayName(activeFile.name)}" from Squint.\n\nBest,\n${settings.userName}`,
        attachmentFileIds: [activeFile.id],
      },
      true,
    );
  }, [activeFile, dispatchIntent, settings.userName]);

  // Page Organizer Operations (live updates active PDF!)
  const applyPageOps = useCallback(
    async (
      ops: { pageIndex: number; rotateDelta?: number }[],
      snapshotLabel: string,
      toastTitle: string,
    ) => {
      if (!activeFile || !pdfBytesRef.current) return;
      setOrganizeBusy(true);
      try {
        await drive.createSnapshot(activeFile.id, snapshotLabel);
        const updated = await organizePdfPages(pdfBytesRef.current, ops);
        await drive.saveBlob(activeFile.id, updated, 'application/pdf');
        updateWorkspace((prev) => ({
          ...prev,
          annotations: remapAnnotationsAfterPageOps(prev.annotations, activeFile.id, ops),
        }));
        await refreshIndex();
        pendingJumpPageRef.current = clamp(currentPage, 1, ops.length);
        setPdfReloadTick((t) => t + 1);
        showToast(toastTitle, { level: 'success' });
      } catch (err) {
        showToast('Page operation failed', {
          level: 'error',
          quip: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setOrganizeBusy(false);
      }
    },
    [activeFile, currentPage, drive, refreshIndex, showToast, updateWorkspace],
  );

  const handleReorderPages = useCallback(
    async (fromIdx: number, toIdx: number) => {
      const total = pdfDocRef.current?.numPages ?? 0;
      if (total <= 1 || fromIdx === toIdx) return;
      const order = Array.from({ length: total }, (_, i) => ({ pageIndex: i }));
      const [moved] = order.splice(fromIdx, 1);
      order.splice(toIdx, 0, moved);
      await applyPageOps(
        order,
        `Before moving page ${fromIdx + 1}`,
        `Moved page ${fromIdx + 1} to position ${toIdx + 1}`,
      );
    },
    [applyPageOps],
  );

  const handleRotateSinglePage = useCallback(
    async (pageIdx: number) => {
      const total = pdfDocRef.current?.numPages ?? 0;
      if (total === 0) return;
      const ops = Array.from({ length: total }, (_, i) => ({
        pageIndex: i,
        rotateDelta: i === pageIdx ? 90 : 0,
      }));
      await applyPageOps(ops, `Before rotating page ${pageIdx + 1}`, `Rotated Page ${pageIdx + 1} by 90°`);
    },
    [applyPageOps],
  );

  const handleDeleteSinglePage = useCallback(
    async (pageIdx: number) => {
      const total = pdfDocRef.current?.numPages ?? 0;
      if (total <= 1) return;
      const ops = Array.from({ length: total }, (_, i) => ({ pageIndex: i })).filter(
        (o) => o.pageIndex !== pageIdx,
      );
      await applyPageOps(ops, `Before deleting page ${pageIdx + 1}`, `Removed Page ${pageIdx + 1}`);
    },
    [applyPageOps],
  );

  const handleExtractSelectedPages = useCallback(
    async (pageIndices: number[]) => {
      if (!activeFile || !pdfBytesRef.current || pageIndices.length === 0) return;
      setOrganizeBusy(true);
      try {
        const extractedBytes = await extractPdfPages(pdfBytesRef.current, pageIndices);
        const base = activeFile.name.replace(/\.pdf$/i, '');
        const label = pageIndices.map((i) => i + 1).join(',');
        const newMeta = await drive.createBlobFile(
          'squint',
          `${base} (Pages ${label}).pdf`,
          extractedBytes,
          'application/pdf',
          { folderPath: activeFile.folderPath || '/PDFs' },
        );
        await refreshIndex();
        showToast(`Extracted ${pageIndices.length} page(s) to Hoard`, {
          level: 'success',
          actionLabel: 'Open PDF',
          onAction: () => {
            pendingJumpPageRef.current = 1;
            setActiveFileId(newMeta.id);
          },
        });
      } catch (err) {
        showToast('Failed to extract pages', {
          level: 'error',
          quip: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setOrganizeBusy(false);
      }
    },
    [activeFile, drive, refreshIndex, showToast],
  );

  const handleMergeOtherPdf = useCallback(
    async (otherFile: FileMeta) => {
      if (!activeFile || !pdfBytesRef.current) return;
      setOrganizeBusy(true);
      try {
        const otherBytes = await drive.getBlobBytes(otherFile.id);
        if (!otherBytes) return;
        await drive.createSnapshot(activeFile.id, `Before merging ${cleanDisplayName(otherFile.name)}`);
        const merged = await mergePdfs([pdfBytesRef.current, otherBytes]);
        await drive.saveBlob(activeFile.id, merged, 'application/pdf');
        await refreshIndex();
        pendingJumpPageRef.current = currentPage;
        setPdfReloadTick((t) => t + 1);
        showToast(`Merged "${cleanDisplayName(otherFile.name)}" into active PDF`, {
          level: 'success',
          quip: 'Now with twice the executive synergy per scroll.',
        });
      } catch (err) {
        showToast('Merge PDF failed', {
          level: 'error',
          quip: err instanceof Error ? err.message : undefined,
        });
      } finally {
        setOrganizeBusy(false);
      }
    },
    [activeFile, currentPage, drive, refreshIndex, showToast],
  );

  // Zoom controls & 400% Squint Mode
  const zoomIn = useCallback(() => {
    setZoom((z) => clamp(Number((z + (z >= 2 ? 0.5 : 0.2)).toFixed(2)), SQUINT_MIN_ZOOM, SQUINT_MAX_ZOOM));
  }, []);

  const zoomOut = useCallback(() => {
    setZoom((z) => clamp(Number((z - (z > 2 ? 0.5 : 0.2)).toFixed(2)), SQUINT_MIN_ZOOM, SQUINT_MAX_ZOOM));
  }, []);

  const toggleSquint400 = useCallback(() => {
    setZoom((z) => {
      if (z >= 3.9) {
        return preSquintZoomRef.current || 1.15;
      }
      preSquintZoomRef.current = z;
      showToast('400% Squint Mode engaged', {
        level: 'info',
        quip: 'Inspecting kerning with executive precision.',
      });
      return SQUINT_MODE_ZOOM;
    });
  }, [showToast]);

  const applyFitZoom = useCallback(
    (mode: 'fit-width' | 'fit-page') => {
      const stage = stageRef.current;
      const dim = pageDims[currentPage - 1] ?? pageDims[0];
      if (!stage || !dim) return;
      const effW = rotation === 90 || rotation === 270 ? dim.height : dim.width;
      const effH = rotation === 90 || rotation === 270 ? dim.width : dim.height;
      const availW = Math.max(240, stage.clientWidth - (viewMode === 'spread' ? 96 : 64));
      const availH = Math.max(240, stage.clientHeight - 56);
      const scaleW = (viewMode === 'spread' ? availW / 2 : availW) / Math.max(1, effW);
      const scaleH = availH / Math.max(1, effH);
      const next = mode === 'fit-width' ? scaleW : Math.min(scaleW, scaleH);
      setZoom(clamp(Number(next.toFixed(2)), SQUINT_MIN_ZOOM, SQUINT_MAX_ZOOM));
    },
    [currentPage, pageDims, rotation, viewMode],
  );

  // Fullscreen toggle
  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void shellRef.current?.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      void document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // On-Page Text Selection Mini-Toolbar actions
  const handleSelectionMarkup = (kind: 'highlight' | 'underline' | 'strikethrough') => {
    if (!selectionPopup || !activeFileId) return;
    const { rects, page, text } = selectionPopup;
    if (rects.length === 0) return;
    const first = rects[0];
    handleAddAnnotation({
      id: uid('ann'),
      fileId: activeFileId,
      page,
      kind,
      x: first.x,
      y: first.y,
      w: first.w,
      h: first.h,
      rects,
      color: kind === 'highlight' ? activeColor : kind === 'strikethrough' ? '#DC2626' : '#0071E3',
      opacity: kind === 'highlight' ? 0.38 : 0.94,
      text: text.slice(0, 160),
      createdAt: nowIso(),
    });
    window.getSelection()?.removeAllRanges();
    setSelectionPopup(null);
  };

  const handleClipSelectionToNapkin = () => {
    if (!selectionPopup || !activeFile) return;
    const displayName = cleanDisplayName(activeFile.name);
    dispatchIntent(
      {
        type: 'clip-to-napkin',
        title: `${displayName} (p.${selectionPopup.page})`,
        markdown: `> ${selectionPopup.text}\n\n— Clipped from **${displayName}**, Page ${selectionPopup.page}`,
        tags: ['pdf', 'clip'],
        pdfCitation: {
          fileId: activeFile.id,
          fileName: displayName,
          page: selectionPopup.page,
          excerpt: selectionPopup.text.slice(0, 200),
        },
      },
      true,
    );
    window.getSelection()?.removeAllRanges();
    setSelectionPopup(null);
  };

  const handleSendSelectionToTypo = () => {
    if (!selectionPopup || !activeFile) return;
    const displayName = cleanDisplayName(activeFile.name);
    dispatchIntent(
      {
        type: 'open-in-typo',
        title: `${displayName} — Excerpt (p.${selectionPopup.page})`,
        markdown: `# ${displayName} (Page ${selectionPopup.page})\n\n> ${selectionPopup.text}\n`,
      },
      true,
    );
    window.getSelection()?.removeAllRanges();
    setSelectionPopup(null);
  };

  // Extract Text Drawer cross-app exports
  const handleSendExtractedToTypo = (scope: 'page' | 'all') => {
    if (!activeFile) return;
    const displayName = cleanDisplayName(activeFile.name);
    const md = formatExtractedTextForTypo(displayName, extractedPages, scope, currentPage);
    dispatchIntent(
      {
        type: 'open-in-typo',
        title:
          scope === 'page'
            ? `${displayName} (Page ${currentPage})`
            : `${displayName} — Extracted Text`,
        markdown: md,
      },
      true,
    );
  };

  const handleClipExtractedToNapkin = (scope: 'page' | 'all') => {
    if (!activeFile) return;
    const displayName = cleanDisplayName(activeFile.name);
    const md = formatExtractedTextForTypo(displayName, extractedPages, scope, currentPage);
    const excerpt =
      extractedPages.find((p) => p.page === currentPage)?.fullText.slice(0, 180) ?? '';
    dispatchIntent(
      {
        type: 'clip-to-napkin',
        title: `${displayName} Notes (p.${currentPage})`,
        markdown: md,
        tags: ['pdf'],
        pdfCitation: {
          fileId: activeFile.id,
          fileName: displayName,
          page: currentPage,
          excerpt,
        },
      },
      true,
    );
  };

  // Track visible page in Continuous Scroll mode
  const handlePageVisible = useCallback((pageNum: number, ratio: number) => {
    visibleRatioMapRef.current.set(pageNum, ratio);
    let bestPage = pageNum;
    let bestRatio = -1;
    for (const [p, r] of visibleRatioMapRef.current.entries()) {
      if (r > bestRatio) {
        bestRatio = r;
        bestPage = p;
      }
    }
    if (bestRatio > 0.15) {
      setCurrentPage(bestPage);
    }
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();
      const editable = isEditableElement(e.target);

      // Ctrl/Cmd+F -> Find bar
      if (mod && !e.shiftKey && lower === 'f' && pdfDoc) {
        e.preventDefault();
        setFindOpen(true);
        setFindFocusTick((t) => t + 1);
        return;
      }

      // Ctrl/Cmd+Z / Shift+Z -> Undo/Redo annotations
      if (mod && lower === 'z' && !editable && pdfDoc) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (editable) return;

      // 4 -> Toggle 400% Squint Mode
      if (!mod && !e.altKey && e.key === '4' && pdfDoc) {
        e.preventDefault();
        toggleSquint400();
        return;
      }

      // R -> Rotate 90° CW
      if (!mod && !e.altKey && lower === 'r' && pdfDoc) {
        e.preventDefault();
        setRotation((r) => (r + 90) % 360);
        return;
      }

      // Zoom shortcuts
      if (!mod && !e.altKey && (e.key === '+' || e.key === '=') && pdfDoc) {
        e.preventDefault();
        zoomIn();
        return;
      }
      if (!mod && !e.altKey && e.key === '-' && pdfDoc) {
        e.preventDefault();
        zoomOut();
        return;
      }
      if (!mod && !e.altKey && e.key === '0' && pdfDoc) {
        e.preventDefault();
        setZoom(1.0);
        return;
      }

      // Page navigation
      if ((e.key === 'ArrowLeft' || e.key === 'PageUp') && pdfDoc) {
        if (viewMode !== 'continuous' || e.key === 'PageUp') {
          e.preventDefault();
          jumpToPage(currentPage - (viewMode === 'spread' ? 2 : 1));
        }
        return;
      }
      if ((e.key === 'ArrowRight' || e.key === 'PageDown') && pdfDoc) {
        if (viewMode !== 'continuous' || e.key === 'PageDown') {
          e.preventDefault();
          jumpToPage(currentPage + (viewMode === 'spread' ? 2 : 1));
        }
        return;
      }

      // Delete selected annotation
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedAnnotationId) {
        e.preventDefault();
        handleDeleteAnnotation(selectedAnnotationId);
        return;
      }

      // Tiered Escape dismiss
      if (e.key === 'Escape') {
        if (selectionPopup) {
          setSelectionPopup(null);
          window.getSelection()?.removeAllRanges();
        } else if (activeTool !== 'select') {
          setActiveTool('select');
          setArmedStamp(null);
          setArmedSignature(null);
        } else if (findOpen) {
          setFindOpen(false);
          setFindQuery('');
        } else if (selectedAnnotationId) {
          setSelectedAnnotationId(null);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTool,
    currentPage,
    findOpen,
    handleDeleteAnnotation,
    handleRedo,
    handleUndo,
    jumpToPage,
    pdfDoc,
    selectedAnnotationId,
    selectionPopup,
    toggleSquint400,
    viewMode,
    zoomIn,
    zoomOut,
  ]);

  // Drag & drop PDF anywhere onto Squint
  const handleDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragActive(true);
  };
  const handleDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragActive(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    const pdf = Array.from(e.dataTransfer.files).find(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (pdf) {
      void handleOpenLocalPdfFile(pdf);
    } else {
      showToast('Drop a .pdf file to open in Squint', { level: 'warning' });
    }
  };

  // Pages visible in current Reading View Mode
  const numPages = pdfDoc?.numPages ?? 0;
  const visiblePageNumbers = useMemo(() => {
    if (numPages === 0) return [];
    if (viewMode === 'continuous') {
      return Array.from({ length: numPages }, (_, i) => i + 1);
    }
    if (viewMode === 'single') {
      return [clamp(currentPage, 1, numPages)];
    }
    // Two-page spread: pair (1,2), (3,4), ...
    const leftPage = currentPage % 2 === 0 ? Math.max(1, currentPage - 1) : currentPage;
    return leftPage + 1 <= numPages ? [leftPage, leftPage + 1] : [leftPage];
  }, [currentPage, numPages, viewMode]);

  const visibleAnnotationCount = fileAnnotations.filter((a) => a.kind !== 'bookmark').length;
  const isSquint400 = zoom >= 3.9;
  const headerTitle = activeFile ? cleanDisplayName(activeFile.name) : 'PDF Studio';
  const headerStatus = activeFile
    ? isSquint400
      ? `400% Squint · ${numPages || '—'} page${numPages === 1 ? '' : 's'}`
      : `${numPages || '—'} page${numPages === 1 ? '' : 's'} · ${formatBytes(activeFile.sizeBytes)}`
    : 'Ready';

  return (
    <div
      ref={shellRef}
      className="sq-shell"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={localFileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleOpenLocalPdfFile(f);
        }}
      />

      {/* Unified 48px Translucent Header */}
      <AppHeader
        app="squint"
        title={headerTitle}
        status={headerStatus}
        center={
          <div className="sq-header-center">
            {/* File Switcher Popover */}
            <Popover
              align="center"
              width={276}
              trigger={
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-sm sq-doc-switcher-btn"
                  title="Switch PDF, open local file, or generate Employee Handbook"
                >
                  <BookOpen size={13} />
                  <span>{pdfFiles.length > 0 ? `PDFs (${pdfFiles.length})` : 'Library'}</span>
                  <ChevronDown size={13} />
                </button>
              }
            >
              {(close) => (
                <>
                  {pdfFiles.length > 0 && (
                    <>
                      <div className="br-menu-label">PDFs in Hoard ({pdfFiles.length})</div>
                      <div style={{ maxHeight: 220, overflowY: 'auto' }}>
                        {pdfFiles.map((pf) => (
                          <button
                            key={pf.id}
                            type="button"
                            className="br-menu-item"
                            onClick={() => {
                              close();
                              pendingJumpPageRef.current = 1;
                              setActiveFileId(pf.id);
                            }}
                          >
                            <span className="br-menu-item-left" style={{ overflow: 'hidden' }}>
                              {pf.id === activeFileId ? (
                                <Check size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                              ) : (
                                <FileText size={13} style={{ opacity: 0.65, flexShrink: 0 }} />
                              )}
                              <span
                                style={{
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {cleanDisplayName(pf.name)}
                              </span>
                            </span>
                            <span className="br-tabular" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              {formatBytes(pf.sizeBytes)}
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="br-menu-sep" />
                    </>
                  )}

                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      localFileInputRef.current?.click();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Upload size={14} /> Open Local PDF…
                    </span>
                  </button>

                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      setHoardPickerMode('open');
                    }}
                  >
                    <span className="br-menu-item-left">
                      <FolderOpen size={14} /> Browse Hoard PDFs…
                    </span>
                  </button>

                  <div className="br-menu-sep" />

                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleGenerateHandbook();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Sparkles size={14} style={{ color: 'var(--app-squint)' }} />
                      Generate Employee Handbook
                    </span>
                  </button>
                </>
              )}
            </Popover>

            {pdfDoc && (
              <SegmentedControl<SquintViewMode>
                ariaLabel="Reading mode"
                value={viewMode}
                onChange={setViewMode}
                options={[
                  { value: 'continuous', label: 'Continuous' },
                  { value: 'single', label: 'Single' },
                  { value: 'spread', label: 'Spread' },
                ]}
              />
            )}
          </div>
        }
        actions={
          <>
            {pdfDoc && (
              <>
                <button
                  type="button"
                  className="br-icon-btn"
                  data-active={findOpen}
                  onClick={() => {
                    setFindOpen((o) => !o);
                    setFindFocusTick((t) => t + 1);
                  }}
                  title="Find in PDF (Ctrl/Cmd+F)"
                  aria-label="Find in PDF"
                >
                  <Search size={15} />
                </button>

                <button
                  type="button"
                  className="br-icon-btn"
                  data-active={darkReading}
                  onClick={() => setDarkReading((d) => !d)}
                  title={
                    darkReading
                      ? 'Disable Smart Dark Reading Mode'
                      : 'Enable Smart Dark Reading Mode'
                  }
                  aria-label="Toggle Dark Reading Mode"
                >
                  {darkReading ? <Sun size={15} /> : <Moon size={15} />}
                </button>

                <button
                  type="button"
                  className="br-icon-btn"
                  data-active={leftOpen}
                  onClick={() => setLeftOpen((v) => !v)}
                  title="Toggle Navigation Sidebar"
                  aria-label="Toggle Navigation Sidebar"
                >
                  <PanelLeft size={15} />
                </button>

                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-sm"
                  data-active={rightOpen}
                  onClick={() => setRightOpen((v) => !v)}
                  title="Toggle Studio Drawer"
                >
                  <PanelRight size={14} />
                  <span>Studio</span>
                  {visibleAnnotationCount > 0 && (
                    <span className="sq-badge-count">{visibleAnnotationCount}</span>
                  )}
                </button>

                <Popover
                  align="right"
                  width={254}
                  trigger={
                    <button
                      type="button"
                      className="br-btn br-btn-primary br-btn-sm"
                      disabled={exportBusy}
                    >
                      <FileDown size={13} /> Save / Export
                    </button>
                  }
                >
                  {(close) => (
                    <>
                      <div className="br-menu-label">Burn-In PDF Export</div>
                      <button
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          close();
                          void handleDownloadAnnotatedPdf(true);
                        }}
                      >
                        <span className="br-menu-item-left">
                          <Download size={14} /> Download Annotated PDF
                        </span>
                      </button>

                      <button
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          close();
                          void handleSaveNewVersionToHoard();
                        }}
                      >
                        <span className="br-menu-item-left">
                          <Save size={14} /> Save New Version to Hoard
                        </span>
                      </button>

                      <button
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          close();
                          void handleSaveAnnotatedCopyToHoard();
                        }}
                      >
                        <span className="br-menu-item-left">
                          <Copy size={14} /> Save Annotated Copy to Hoard
                        </span>
                      </button>

                      <div className="br-menu-sep" />

                      <button
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          close();
                          handleEmailPdf();
                        }}
                      >
                        <span className="br-menu-item-left">
                          <Mail size={14} /> Email PDF via ReplyAll
                        </span>
                      </button>

                      <button
                        type="button"
                        className="br-menu-item"
                        onClick={() => {
                          close();
                          void handleDownloadAnnotatedPdf(false);
                        }}
                      >
                        <span className="br-menu-item-left">
                          <Download size={14} /> Download Original Bytes
                        </span>
                      </button>
                    </>
                  )}
                </Popover>
              </>
            )}
          </>
        }
      />

      {/* 38px Reading & Quick Tools Toolbar */}
      {pdfDoc && (
        <div className="br-tool-bar sq-toolbar" role="toolbar" aria-label="PDF reading controls">
          {/* Page Navigation */}
          <div className="sq-toolbar-group sq-page-nav">
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={currentPage <= 1}
              onClick={() => jumpToPage(currentPage - (viewMode === 'spread' ? 2 : 1))}
              title="Previous page"
              aria-label="Previous page"
            >
              <ChevronLeft size={15} />
            </button>
            <input
              type="text"
              inputMode="numeric"
              className="sq-page-input"
              aria-label="Current page"
              value={pageInputText}
              onChange={(e) => setPageInputText(e.target.value)}
              onBlur={() => {
                const parsed = Number.parseInt(pageInputText, 10);
                if (Number.isFinite(parsed)) jumpToPage(parsed);
                else setPageInputText(String(currentPage));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const parsed = Number.parseInt(pageInputText, 10);
                  if (Number.isFinite(parsed)) jumpToPage(parsed);
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
            <span className="sq-page-total">/ {numPages}</span>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={currentPage >= numPages}
              onClick={() => jumpToPage(currentPage + (viewMode === 'spread' ? 2 : 1))}
              title="Next page"
              aria-label="Next page"
            >
              <ChevronRight size={15} />
            </button>

            <div className="br-tool-sep" />

            {/* Zoom Controls + Iconic 400% Squint Mode */}
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={zoom <= SQUINT_MIN_ZOOM}
              onClick={zoomOut}
              title="Zoom out (-)"
              aria-label="Zoom out"
            >
              <Minus size={14} />
            </button>

            <select
              className="br-select sq-zoom-select"
              aria-label="Zoom level"
              value={
                SQUINT_ZOOM_PRESETS.some((p) => Math.abs(p - zoom) < 0.01)
                  ? String(SQUINT_ZOOM_PRESETS.find((p) => Math.abs(p - zoom) < 0.01))
                  : 'custom'
              }
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'fit-width' || v === 'fit-page') {
                  applyFitZoom(v);
                } else if (v !== 'custom') {
                  setZoom(Number(v));
                }
              }}
            >
              {!SQUINT_ZOOM_PRESETS.some((p) => Math.abs(p - zoom) < 0.01) && (
                <option value="custom">{Math.round(zoom * 100)}%</option>
              )}
              <option value="fit-width">Fit Width</option>
              <option value="fit-page">Fit Page</option>
              {SQUINT_ZOOM_PRESETS.map((preset) => (
                <option key={preset} value={String(preset)}>
                  {Math.round(preset * 100)}%
                </option>
              ))}
            </select>

            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={zoom >= SQUINT_MAX_ZOOM}
              onClick={zoomIn}
              title="Zoom in (+)"
              aria-label="Zoom in"
            >
              <Plus size={14} />
            </button>

            <button
              type="button"
              className="sq-squint400-btn"
              data-active={isSquint400}
              onClick={toggleSquint400}
              title={pickTone(
                settings.humor,
                'Toggle 400% Squint Mode (Shortcut: 4) — Pretend you read page 47',
                'Toggle 400% magnification (Shortcut: 4)',
              )}
            >
              <Eye size={12} /> 400% Squint
            </button>

            <div className="br-tool-sep" />

            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              data-active={rotation !== 0}
              onClick={() => setRotation((r) => (r + 90) % 360)}
              title={`Rotate 90° CW (R) — currently ${rotation}°`}
              aria-label="Rotate 90 degrees"
            >
              <RotateCw size={14} />
            </button>
          </div>

          {/* Quick Studio Markup Tools */}
          <div className="sq-toolbar-group">
            {(
              [
                { id: 'select', icon: <MousePointer2 size={14} />, title: 'Select Text' },
                { id: 'highlight', icon: <Highlighter size={14} />, title: 'Highlight' },
                { id: 'sticky_note', icon: <MessageSquare size={14} />, title: 'Sticky Note' },
                { id: 'ink', icon: <PenTool size={14} />, title: 'Freehand Ink' },
                { id: 'redaction', icon: <ShieldAlert size={14} />, title: 'Black-Bar Redaction' },
              ] as const
            ).map((tool) => (
              <button
                key={tool.id}
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={activeTool === tool.id}
                onClick={() => {
                  setActiveTool(tool.id);
                  if (tool.id !== 'select') {
                    setArmedStamp(null);
                    setArmedSignature(null);
                  }
                }}
                title={tool.title}
                aria-label={tool.title}
              >
                {tool.icon}
              </button>
            ))}

            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              data-active={activeTool === 'stamp' || activeTool === 'signature'}
              onClick={() => {
                setRightOpen(true);
                setRightTab('signatures');
              }}
              title="Signatures & Corporate Stamps"
              aria-label="Signatures and Stamps"
            >
              <Stamp size={14} />
            </button>

            <div className="br-tool-sep" />

            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo annotation (Ctrl/Cmd+Z)"
              aria-label="Undo"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo annotation (Ctrl/Cmd+Shift+Z)"
              aria-label="Redo"
            >
              <Redo2 size={14} />
            </button>

            <div className="br-tool-sep" />

            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Reading'}
              aria-label="Toggle Fullscreen"
            >
              {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </div>
        </div>
      )}

      {/* Inline Find Bar (Ctrl/Cmd+F) */}
      {findOpen && pdfDoc && (
        <FindBar
          query={findQuery}
          onQueryChange={setFindQuery}
          matches={searchMatches}
          activeMatchIndex={activeMatchIndex}
          onNext={handleNextMatch}
          onPrev={handlePrevMatch}
          onClose={() => {
            setFindOpen(false);
            setFindQuery('');
          }}
          focusTick={findFocusTick}
        />
      )}

      {/* Main 3-Pane Studio Body */}
      <div className="sq-body">
        {pdfDoc && leftOpen && (
          <LeftSidebar
            activeTab={leftTab}
            onTabChange={setLeftTab}
            numPages={numPages}
            currentPage={currentPage}
            thumbnails={thumbnails}
            outline={outline}
            bookmarks={fileBookmarks}
            matchCountByPage={matchCountByPage}
            annotationCountByPage={annotationCountByPage}
            darkReading={darkReading}
            onJumpToPage={jumpToPage}
            onAddBookmark={handleAddBookmark}
            onDeleteBookmark={handleDeleteAnnotation}
          />
        )}

        {/* Center Reading Stage */}
        <main
          ref={stageRef}
          className="sq-stage"
          onScroll={() => {
            if (selectionPopup) setSelectionPopup(null);
          }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setSelectionPopup(null);
              setSelectedAnnotationId(null);
            }
          }}
        >
          {/* Active Armed Tool Banner */}
          {pdfDoc && activeTool !== 'select' && (
            <div className="sq-armed-pill">
              <span>
                {activeTool === 'stamp' && armedStamp
                  ? `Click on any page to stamp "${armedStamp.label}"`
                  : activeTool === 'signature' && armedSignature
                    ? `Click on any page to place signature "${armedSignature.label}"`
                    : activeTool === 'ink'
                      ? 'Freehand Ink active — draw directly on any page'
                      : activeTool === 'redaction'
                        ? 'Drag over sensitive text to place an opaque black redaction bar'
                        : `Active tool: ${activeTool.replace('_', ' ')} — click or drag on a page`}
              </span>
              <button
                type="button"
                className="br-btn br-btn-xs"
                style={{ background: 'rgba(255,255,255,0.14)', color: '#fff', borderColor: 'transparent' }}
                onClick={() => {
                  setActiveTool('select');
                  setArmedStamp(null);
                  setArmedSignature(null);
                }}
              >
                Done (Esc)
              </button>
            </div>
          )}

          {/* Encrypted PDF Password Prompt */}
          {passwordRequired && activeFileId && (
            <div className="sq-center-card">
              <span className="br-app-icon-tile" data-size="lg">
                <Lock size={20} />
              </span>
              <h2 style={{ fontSize: 16 }}>Password-Protected PDF</h2>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                {passwordRequired === 'incorrect'
                  ? 'Incorrect password. Try again to unlock this document locally.'
                  : 'Enter the password to decrypt and read this PDF locally in your browser.'}
              </p>
              <form
                style={{ width: '100%', display: 'flex', gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadActivePdf(activeFileId, passwordInput);
                }}
              >
                <input
                  type="password"
                  className="br-input"
                  placeholder="Document password…"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  autoFocus
                />
                <button type="submit" className="br-btn br-btn-primary">
                  Unlock
                </button>
              </form>
            </div>
          )}

          {/* Parse / Load Error Card */}
          {loadError && !passwordRequired && (
            <div className="sq-center-card">
              <h2 style={{ fontSize: 16 }}>Could not render PDF</h2>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{loadError.message}</p>
              {loadError.quip && (
                <p style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  {loadError.quip}
                </p>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="br-btn br-btn-primary br-btn-sm"
                  onClick={() => localFileInputRef.current?.click()}
                >
                  Open Another PDF
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-sm"
                  onClick={() => void handleGenerateHandbook()}
                >
                  Generate Sample Handbook
                </button>
              </div>
            </div>
          )}

          {/* Loading Spinner */}
          {loadingPdf && !pdfDoc && (
            <div className="br-loading-screen" style={{ background: 'transparent' }}>
              <div className="br-spinner" />
              <span style={{ fontSize: 13 }}>Decoding PDF locally…</span>
            </div>
          )}

          {/* Empty State */}
          {!activeFile && !loadingPdf && !loadError && !passwordRequired && (
            <EmptyState
              app="squint"
              actions={
                <>
                  <button
                    type="button"
                    className="br-btn br-btn-primary"
                    onClick={() => void handleGenerateHandbook()}
                  >
                    <Sparkles size={14} /> Generate Boredroom Employee Handbook
                  </button>
                  <button
                    type="button"
                    className="br-btn br-btn-subtle"
                    onClick={() => localFileInputRef.current?.click()}
                  >
                    <Upload size={14} /> Open Local PDF
                  </button>
                  {pdfFiles.length > 0 && (
                    <button
                      type="button"
                      className="br-btn br-btn-ghost"
                      onClick={() => setHoardPickerMode('open')}
                    >
                      <FolderOpen size={14} /> Browse Hoard
                    </button>
                  )}
                </>
              }
            />
          )}

          {/* Rendered PDF Pages */}
          {pdfDoc && activeFile && !passwordRequired && !loadError && (
            <div
              className={
                viewMode === 'spread' ? 'sq-pages-spread' : 'sq-pages-container'
              }
            >
              {visiblePageNumbers.map((pageNum) => {
                const dim = pageDims[pageNum - 1] ?? { width: 612, height: 792 };
                const pageMatches = searchMatches.filter((m) => m.page === pageNum);
                const pageAnns = fileAnnotations.filter((a) => a.page === pageNum);
                const pageText = extractedPages.find((p) => p.page === pageNum);

                return (
                  <PdfPageView
                    key={`${activeFile.id}-${pdfReloadTick}-${pageNum}`}
                    doc={pdfDoc}
                    fileId={activeFile.id}
                    pageNumber={pageNum}
                    scale={zoom}
                    rotation={rotation}
                    baseWidth={dim.width}
                    baseHeight={dim.height}
                    darkReading={darkReading}
                    lazy={viewMode === 'continuous' && numPages > 4}
                    pageText={pageText}
                    searchMatches={pageMatches}
                    activeSearchMatchIndex={activeMatchIndex}
                    annotations={pageAnns}
                    showAnnotations={showAnnotations}
                    activeTool={activeTool}
                    activeColor={activeColor}
                    inkSize={inkSize}
                    armedStamp={armedStamp}
                    armedSignature={armedSignature}
                    selectedAnnotationId={selectedAnnotationId}
                    onSelectAnnotation={setSelectedAnnotationId}
                    onAddAnnotation={handleAddAnnotation}
                    onUpdateAnnotation={handleUpdateAnnotation}
                    onDeleteAnnotation={handleDeleteAnnotation}
                    onTextSelected={setSelectionPopup}
                    onPageVisible={viewMode === 'continuous' ? handlePageVisible : undefined}
                    pageRef={(el) => {
                      if (el) pageElMapRef.current.set(pageNum, el);
                      else pageElMapRef.current.delete(pageNum);
                    }}
                  />
                );
              })}
            </div>
          )}
        </main>

        {/* Right 4-Tab Studio Drawer */}
        {pdfDoc && rightOpen && (
          <RightStudioDrawer
            activeTab={rightTab}
            onTabChange={setRightTab}
            numPages={numPages}
            currentPage={currentPage}
            activeTool={activeTool}
            onSelectTool={(t) => {
              setActiveTool(t);
              if (t !== 'stamp') setArmedStamp(null);
              if (t !== 'signature') setArmedSignature(null);
            }}
            activeColor={activeColor}
            onColorChange={setActiveColor}
            inkSize={inkSize}
            onInkSizeChange={setInkSize}
            showAnnotations={showAnnotations}
            onToggleShowAnnotations={() => setShowAnnotations((v) => !v)}
            annotations={fileAnnotations}
            onJumpToAnnotation={(ann) => {
              jumpToPage(ann.page);
              setSelectedAnnotationId(ann.id);
            }}
            onDeleteAnnotation={handleDeleteAnnotation}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            savedSignatures={workspace.savedSignatures}
            armedSignature={armedSignature}
            onArmSignature={(sig) => {
              setArmedSignature(sig);
              setArmedStamp(null);
              setActiveTool(sig ? 'signature' : 'select');
            }}
            onPlaceSignatureNow={handlePlaceSignatureNow}
            onSaveSignature={handleSaveSignature}
            onDeleteSignature={handleDeleteSignature}
            armedStamp={armedStamp}
            onArmStamp={(st) => {
              setArmedStamp(st);
              setArmedSignature(null);
              setActiveTool(st ? 'stamp' : 'select');
            }}
            onPlaceStampNow={handlePlaceStampNow}
            thumbnails={thumbnails}
            darkReading={darkReading}
            organizeBusy={organizeBusy}
            onReorderPages={handleReorderPages}
            onRotateSinglePage={handleRotateSinglePage}
            onDeleteSinglePage={handleDeleteSinglePage}
            onExtractSelectedPages={handleExtractSelectedPages}
            onOpenMergePicker={() => setHoardPickerMode('merge')}
            extractedPages={extractedPages}
            onCopyExtracted={async (text) => {
              const ok = await copyToClipboard(text);
              showToast(ok ? 'Copied extracted text' : 'Could not access clipboard', {
                level: ok ? 'success' : 'warning',
              });
            }}
            onSendExtractedToTypo={handleSendExtractedToTypo}
            onClipExtractedToNapkin={handleClipExtractedToNapkin}
          />
        )}
      </div>

      {/* On-Page Text Selection Floating Mini-Toolbar */}
      {selectionPopup && (
        <div
          className="sq-selection-toolbar"
          style={{
            left: clamp(selectionPopup.anchorX, 180, window.innerWidth - 180),
            top: selectionPopup.anchorY,
          }}
          role="toolbar"
          aria-label="Text selection actions"
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="sq-sel-btn"
            onClick={() => handleSelectionMarkup('highlight')}
            title="Highlight selection"
          >
            <Highlighter size={13} /> Highlight
          </button>
          <button
            type="button"
            className="sq-sel-btn"
            onClick={() => handleSelectionMarkup('underline')}
            title="Underline selection"
          >
            <Underline size={13} />
          </button>
          <button
            type="button"
            className="sq-sel-btn"
            onClick={() => handleSelectionMarkup('strikethrough')}
            title="Strikethrough selection"
          >
            <Strikethrough size={13} />
          </button>
          <div className="sq-sel-sep" />
          <button
            type="button"
            className="sq-sel-btn"
            onClick={() => {
              void copyToClipboard(selectionPopup.text).then((ok) => {
                showToast(ok ? 'Copied selected text' : 'Copy failed', {
                  level: ok ? 'success' : 'warning',
                });
              });
              setSelectionPopup(null);
            }}
            title="Copy selected text"
          >
            <Copy size={13} /> Copy
          </button>
          <button
            type="button"
            className="sq-sel-btn"
            onClick={handleClipSelectionToNapkin}
            title="Clip quote with page citation to Napkin"
          >
            <StickyNote size={13} /> Clip to Napkin
          </button>
          <button
            type="button"
            className="sq-sel-btn"
            onClick={handleSendSelectionToTypo}
            title="Send quote to Typo"
          >
            <FileText size={13} /> To Typo
          </button>
          <button
            type="button"
            className="sq-sel-btn"
            onClick={() => {
              setSelectionPopup(null);
              window.getSelection()?.removeAllRanges();
            }}
            aria-label="Dismiss selection toolbar"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Drag & Drop PDF Overlay */}
      {dragActive && (
        <div className="sq-drop-overlay" aria-live="polite">
          <div className="sq-drop-icon">
            <Upload size={26} />
          </div>
          <div style={{ fontSize: 18, fontWeight: 600 }}>Drop PDF to open in Squint</div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Rendered locally in your browser with text search, markup, signatures, and burn-in
            export.
          </div>
        </div>
      )}

      {/* Hoard File Picker (Open PDF or Merge PDF) */}
      <HoardFilePickerModal
        open={hoardPickerMode !== null}
        onClose={() => setHoardPickerMode(null)}
        title={
          hoardPickerMode === 'merge'
            ? 'Choose PDF to Merge After Active Document'
            : 'Open PDF from Hoard'
        }
        apps={['squint']}
        mimePrefix="application/pdf"
        allowUpload
        accept=".pdf,application/pdf"
        onSelect={(file) => {
          if (hoardPickerMode === 'merge') {
            void handleMergeOtherPdf(file);
          } else {
            pendingJumpPageRef.current = 1;
            setActiveFileId(file.id);
          }
        }}
      />
    </div>
  );
}
