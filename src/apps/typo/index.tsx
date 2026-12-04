import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { generateJSON, type Extensions } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Typography from '@tiptap/extension-typography';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import {
  Calendar,
  Copy,
  Download,
  FileCode2,
  FileDown,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FileUp,
  History,
  ListTree,
  Mail,
  Maximize2,
  MessageSquare,
  Minimize2,
  Presentation,
  Printer,
  Save,
  Search,
  Share2,
  Sparkles,
} from 'lucide-react';
import {
  cleanDisplayName,
  copyToClipboard,
  ensureExtension,
  formatRelativeDate,
  inferMimeFromFilename,
  nowIso,
  productivityQuip,
  toDateKey,
  triggerDownloadBytes,
  triggerDownloadText,
  uid,
  type CalendarWorkspace,
  type CrossAppIntent,
  type FileMeta,
  type TypoComment,
  type TypoDoc,
} from '@/core';
import {
  AppHeader,
  EmptyState,
  HoardFilePickerModal,
  Popover,
  VersionHistoryDrawer,
} from '@/components';
import { exportTypoToDocx, importDocxToTypo } from '@/engines/ooxml';
import { generateTypoPdf } from '@/engines/pdf';
import { getStarterMacroById, runMacroScript, type MacroAction } from '@/engines/macros';
import { useAppDocument, useIntentConsumer, useWorkspace } from '@/storage';
import {
  CalloutNode,
  CommentHighlightMark,
  EmbeddedChartNode,
  SearchHighlightExtension,
  TypoImageExtension,
  updateEditorDecorations,
} from './components/extensions';
import { TypoToolbar } from './components/TypoToolbar';
import { SelectionBubbleMenu } from './components/SelectionBubbleMenu';
import { SlashCommandMenu } from './components/SlashCommandMenu';
import {
  CommentsDrawer,
  EmbedChartModal,
  FindReplaceBar,
  JargonDetoxDrawer,
  LinkModal,
  OutlineSidebar,
} from './components/TypoSidePanels';
import {
  TYPO_TEMPLATES,
  buildMeetingTemplateNodes,
  buildOverbookAgendaNodes,
  computeDocStats,
  createTypoDocFromTemplate,
  extractFirstTableAsCsv,
  extractOutlineFromPmDoc,
  findMatchesInPmDoc,
  isTypoContentBlank,
  markdownToSanitizedHtml,
  plainTextToTipTapJson,
  preserveCaseReplacement,
  sanitizeHtmlForTypo,
  scanJargonInPmDoc,
  tipTapToMarkdown,
  tipTapToStyledHtml,
  typoDocToSlideDeck,
  type FindMatch,
  type JargonMatch,
  type OutlineHeading,
  type TypoTemplateId,
} from './typoUtils';
import './typo.css';

// ---------------------------------------------------------------------------
// TipTap v3 Shared Extensions Factory
// ---------------------------------------------------------------------------

function createTypoExtensions(): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          rel: 'noopener noreferrer',
          target: '_blank',
        },
      },
    }),
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    TextStyle,
    Color,
    TypoImageExtension.configure({ allowBase64: true }),
    Typography,
    Subscript,
    Superscript,
    Placeholder.configure({
      placeholder: 'Start writing, or type / for blocks…',
    }),
    CharacterCount,
    CalloutNode,
    EmbeddedChartNode,
    CommentHighlightMark,
    SearchHighlightExtension,
  ];
}

// ---------------------------------------------------------------------------
// Main Typo Document Studio Component
// ---------------------------------------------------------------------------

export default function TypoApp() {
  const {
    drive,
    files,
    route,
    settings,
    openApp,
    createBlankFile,
    loadSampleForApp,
    refreshIndex,
    showToast,
    triggerConfetti,
    dispatchIntent,
  } = useWorkspace();

  const typoFiles = useMemo(
    () => files.filter((f) => f.app === 'typo' && !f.trashed && !f.hidden),
    [files],
  );

  // Resolve active fileId from route or fallback to most recently updated Typo doc
  const routeFileId = route.kind === 'app' && route.app === 'typo' ? route.fileId : undefined;
  const activeFileId = useMemo(() => {
    if (routeFileId && typoFiles.some((f) => f.id === routeFileId)) {
      return routeFileId;
    }
    if (routeFileId) return routeFileId;
    return typoFiles[0]?.id ?? null;
  }, [routeFileId, typoFiles]);

  const { data: doc, loading, saving, lastSavedAt, setData, flush, reload } =
    useAppDocument<TypoDoc>(activeFileId, 350);

  // Panels, Drawers & Modals
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [jargonOpen, setJargonOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [hoardImageOpen, setHoardImageOpen] = useState(false);
  const [embedChartOpen, setEmbedChartOpen] = useState(false);
  const [linkModalOpen, setLinkModalOpen] = useState(false);

  // Comment interaction state
  const [pendingCommentAnchor, setPendingCommentAnchor] = useState<string | null>(null);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);

  // Find & Replace state
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findMatchCase, setFindMatchCase] = useState(false);
  const [findMatches, setFindMatches] = useState<FindMatch[]>([]);
  const [activeFindIdx, setActiveFindIdx] = useState(0);

  // Live editor derived state (refreshed on editor transactions)
  const [editorTick, setEditorTick] = useState(0);
  const [headings, setHeadings] = useState<OutlineHeading[]>([]);
  const [jargonMatches, setJargonMatches] = useState<JargonMatch[]>([]);
  const [cursorPos, setCursorPos] = useState(0);

  // Sync & Reload guards
  const [docReloadSeq, setDocReloadSeq] = useState(0);
  const loadedKeyRef = useRef<string | null>(null);
  const lastEmittedContentRef = useRef<unknown>(null);
  const lastSyncedContentRef = useRef<unknown>(null);
  const isSyncingRef = useRef(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const subtitleRef = useRef<HTMLTextAreaElement | null>(null);
  const renameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Queued actions waiting for a newly created document/editor to mount
  const pendingEmbedRef = useRef<Extract<CrossAppIntent, { type: 'embed-chart-in-typo' }> | null>(null);
  const pendingMacroRef = useRef<Extract<CrossAppIntent, { type: 'run-macro' }> | null>(null);

  const extensions = useMemo(() => createTypoExtensions(), []);

  const editor = useEditor({
    extensions,
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: {
        class: 'tp-prosemirror',
        spellcheck: 'true',
      },
      handleClick: (_view, _pos, event) => {
        const target = event.target as HTMLElement | null;
        if (!target) return false;

        // Ctrl/Cmd + Click opens hyperlinks safely
        const anchor = target.closest('a');
        if (anchor && (event.metaKey || event.ctrlKey)) {
          const href = anchor.getAttribute('href');
          if (href) {
            window.open(href, '_blank', 'noopener,noreferrer');
            return true;
          }
        }

        // Clicking an inline comment highlight focuses that comment thread
        const commentMark = target.closest('mark[data-comment-id]');
        if (commentMark) {
          const cid = commentMark.getAttribute('data-comment-id');
          if (cid) {
            setActiveCommentId(cid);
            setCommentsOpen(true);
            setJargonOpen(false);
          }
        }

        return false;
      },
    },
    onUpdate: ({ editor: ed }) => {
      setEditorTick((t) => t + 1);
      if (isSyncingRef.current) return;
      const json = ed.getJSON() as Record<string, unknown>;
      lastEmittedContentRef.current = json;
      lastSyncedContentRef.current = json;
      setData((prev) => ({
        ...prev,
        content: json,
        updatedAt: nowIso(),
      }));
    },
    onSelectionUpdate: ({ editor: ed }) => {
      setCursorPos(ed.state.selection.from);
      setEditorTick((t) => t + 1);
    },
  });

  // Load doc content into TipTap when switching file, reloading cross-tab, or restoring a version
  useEffect(() => {
    if (!activeFileId || !doc || loading) {
      loadedKeyRef.current = null;
      return;
    }
    if (!editor || editor.isDestroyed) return;

    const syncKey = `${activeFileId}:${docReloadSeq}`;
    const contentChangedExternally =
      doc.content !== lastEmittedContentRef.current &&
      doc.content !== lastSyncedContentRef.current;

    if (loadedKeyRef.current === syncKey && !contentChangedExternally) return;

    loadedKeyRef.current = syncKey;
    lastSyncedContentRef.current = doc.content;
    isSyncingRef.current = true;
    try {
      const nextContent =
        doc.content && typeof doc.content === 'object' && 'type' in doc.content
          ? doc.content
          : { type: 'doc', content: [{ type: 'paragraph' }] };
      editor.commands.setContent(nextContent, { emitUpdate: false });
      // Place initial caret cleanly at first top-level paragraph (or doc start) without stealing focus,
      // so the Block Style dropdown never shows a trailing blockquote/codeBlock on open.
      let initialPos: number | null = null;
      editor.state.doc.forEach((node, offset) => {
        if (initialPos !== null) return;
        if (node.type.name === 'paragraph') {
          initialPos = offset + 1;
        }
      });
      const safePos = Math.min(
        Math.max(1, initialPos ?? 1),
        Math.max(1, editor.state.doc.content.size),
      );
      editor.commands.setTextSelection(safePos);
      setCursorPos(safePos);
      setEditorTick((t) => t + 1);
    } finally {
      isSyncingRef.current = false;
    }
  }, [activeFileId, doc, docReloadSeq, editor, loading]);

  // Recompute Outline, Jargon Detox, and Find & Replace matches whenever doc or query changes
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const pmDoc = editor.state.doc;
    setHeadings(extractOutlineFromPmDoc(pmDoc));
    const jargon = scanJargonInPmDoc(pmDoc);
    setJargonMatches(jargon);

    const found = findOpen && findQuery ? findMatchesInPmDoc(pmDoc, findQuery, findMatchCase) : [];
    setFindMatches(found);
    setActiveFindIdx((prev) => (found.length === 0 ? 0 : Math.min(prev, found.length - 1)));
  }, [editor, editorTick, findMatchCase, findOpen, findQuery]);

  // Auto-resize wrapping subtitle textarea so long subtitles never clip horizontally
  useEffect(() => {
    const el = subtitleRef.current;
    if (!el) return;
    const resize = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    resize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [activeFileId, doc?.fontFamily, doc?.pageMode, doc?.subtitle, focusMode]);

  // Reset transient selection/comment UI state when switching documents
  useEffect(() => {
    setPendingCommentAnchor(null);
    setActiveCommentId(null);
  }, [activeFileId]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    updateEditorDecorations(editor.view, {
      findMatches: findOpen ? findMatches : [],
      activeFindIndex: findOpen && findMatches.length > 0 ? activeFindIdx : -1,
      jargonMatches,
      showJargon: jargonOpen,
    });
  }, [activeFindIdx, editor, findMatches, findOpen, jargonMatches, jargonOpen]);

  // Compute live footer stats
  const docStats = useMemo(() => {
    if (!editor || !doc) {
      return computeDocStats('', undefined);
    }
    const text = editor.getText({ blockSeparator: ' ' });
    return computeDocStats(text, doc.content);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, editor, editorTick]);

  const isBlankDoc = useMemo(() => {
    if (!doc) return false;
    return isTypoContentBlank(doc.content) && !doc.subtitle?.trim();
  }, [doc]);

  const openCommentsCount = useMemo(
    () => (doc?.comments ?? []).filter((c) => !c.resolved).length,
    [doc?.comments],
  );

  // -------------------------------------------------------------------------
  // Title & Metadata Sync
  // -------------------------------------------------------------------------

  const handleTitleChange = useCallback(
    (nextTitle: string) => {
      if (!activeFileId) return;
      setData((prev) => ({
        ...prev,
        title: nextTitle,
        updatedAt: nowIso(),
      }));
      if (renameTimerRef.current) clearTimeout(renameTimerRef.current);
      renameTimerRef.current = setTimeout(() => {
        if (nextTitle.trim()) {
          void drive.renameFile(activeFileId, nextTitle.trim()).then(() => refreshIndex());
        }
      }, 400);
    },
    [activeFileId, drive, refreshIndex, setData],
  );

  useEffect(() => {
    return () => {
      if (renameTimerRef.current) clearTimeout(renameTimerRef.current);
    };
  }, []);

  // -------------------------------------------------------------------------
  // Document Creation, Templates & Imports
  // -------------------------------------------------------------------------

  const createFromTemplate = useCallback(
    async (templateId: TypoTemplateId) => {
      const tplDoc = createTypoDocFromTemplate(templateId);
      const meta = await drive.createDocumentFile('typo', tplDoc.title, tplDoc);
      await refreshIndex();
      openApp('typo', meta.id);
      showToast(`Created from ${TYPO_TEMPLATES.find((t) => t.id === templateId)?.name ?? 'template'}`, {
        level: 'success',
        quip: 'Instant executive polish — no formatting tears required.',
      });
    },
    [drive, openApp, refreshIndex, showToast],
  );

  const applyTemplateToCurrent = useCallback(
    (templateId: TypoTemplateId) => {
      if (!activeFileId || !editor) return;
      const tplDoc = createTypoDocFromTemplate(templateId);
      isSyncingRef.current = true;
      try {
        editor.commands.setContent(tplDoc.content, { emitUpdate: false });
      } finally {
        isSyncingRef.current = false;
      }
      const nextJson = editor.getJSON() as Record<string, unknown>;
      lastEmittedContentRef.current = nextJson;
      lastSyncedContentRef.current = nextJson;
      setData((prev) => ({
        ...prev,
        title: prev.title === 'Untitled document' ? tplDoc.title : prev.title,
        subtitle: tplDoc.subtitle,
        icon: tplDoc.icon,
        fontFamily: tplDoc.fontFamily,
        content: nextJson,
        updatedAt: nowIso(),
      }));
      if (doc?.title === 'Untitled document') {
        void drive.renameFile(activeFileId, tplDoc.title).then(() => refreshIndex());
      }
      setEditorTick((t) => t + 1);
    },
    [activeFileId, doc?.title, drive, editor, refreshIndex, setData],
  );

  const handleImportFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      const baseTitle = file.name.replace(/\.(docx|md|markdown|html|htm|txt)$/i, '').trim() || 'Imported Document';
      try {
        let imported: TypoDoc;
        if (lower.endsWith('.docx')) {
          const buf = await file.arrayBuffer();
          imported = await importDocxToTypo(buf, baseTitle);
        } else if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
          const text = await file.text();
          const html = markdownToSanitizedHtml(text);
          const json = generateJSON(html, extensions) as Record<string, unknown>;
          imported = {
            schemaVersion: 2,
            title: baseTitle,
            subtitle: '',
            icon: '📄',
            content: json,
            comments: [],
            pageMode: true,
            fontFamily: 'sans',
            updatedAt: nowIso(),
          };
        } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          const raw = await file.text();
          const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(raw);
          const sanitized = sanitizeHtmlForTypo(bodyMatch ? bodyMatch[1] : raw);
          const json = generateJSON(sanitized, extensions) as Record<string, unknown>;
          imported = {
            schemaVersion: 2,
            title: baseTitle,
            subtitle: '',
            icon: '🌐',
            content: json,
            comments: [],
            pageMode: true,
            fontFamily: 'sans',
            updatedAt: nowIso(),
          };
        } else {
          const text = await file.text();
          imported = {
            schemaVersion: 2,
            title: baseTitle,
            subtitle: '',
            icon: '📝',
            content: plainTextToTipTapJson(text) as Record<string, unknown>,
            comments: [],
            pageMode: true,
            fontFamily: 'sans',
            updatedAt: nowIso(),
          };
        }

        const meta = await drive.createDocumentFile('typo', imported.title, imported);
        await refreshIndex();
        openApp('typo', meta.id);
        showToast(`Imported "${file.name}"`, {
          level: 'success',
          quip: 'Converted locally with zero cloud waiting rooms.',
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : `Could not import ${file.name}`, {
          level: 'error',
        });
      }
    },
    [drive, extensions, openApp, refreshIndex, showToast],
  );

  // -------------------------------------------------------------------------
  // Save Snapshot, Exports & Cross-App Send Actions
  // -------------------------------------------------------------------------

  const handleSaveSnapshot = useCallback(async () => {
    if (!activeFileId) return;
    flush();
    if (doc) {
      await drive.saveDocument(activeFileId, doc);
    }
    const snap = await drive.createSnapshot(
      activeFileId,
      `Checkpoint · ${new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`,
    );
    if (snap) {
      await refreshIndex();
      showToast('Version snapshot saved', {
        level: 'success',
        quip: 'One step closer to retiring _FINAL_v3_ACTUALLY_FINAL.',
      });
    }
  }, [activeFileId, doc, drive, flush, refreshIndex, showToast]);

  const handleExportPdf = useCallback(
    async (openInSquint: boolean) => {
      if (!doc) return;
      try {
        const bytes = await generateTypoPdf(doc);
        const filename = ensureExtension(doc.title || 'Untitled document', '.pdf');
        if (openInSquint) {
          const pdfMeta = await drive.createBlobFile('squint', filename, bytes, 'application/pdf', {
            folderPath: '/PDFs',
          });
          await refreshIndex();
          showToast(`Exported "${filename}" to Squint`, {
            level: 'success',
            quip: 'Ready for 400% zooming and ceremonial sign-off.',
          });
          dispatchIntent({ type: 'open-in-squint', fileId: pdfMeta.id });
        } else {
          triggerDownloadBytes(bytes, filename, 'application/pdf');
          showToast(`Downloaded "${filename}"`, { level: 'success' });
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'PDF export failed', { level: 'error' });
      }
    },
    [dispatchIntent, doc, drive, refreshIndex, showToast],
  );

  const handleExportDocx = useCallback(async () => {
    if (!doc) return;
    try {
      const bytes = await exportTypoToDocx(doc);
      const filename = ensureExtension(doc.title || 'Untitled document', '.docx');
      triggerDownloadBytes(
        bytes,
        filename,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      showToast(`Exported "${filename}"`, {
        level: 'success',
        quip: '100% pure TypeScript OOXML — no office subscription required.',
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'DOCX export failed', { level: 'error' });
    }
  }, [doc, showToast]);

  const handleExportMarkdown = useCallback(() => {
    if (!doc) return;
    const md = tipTapToMarkdown(doc);
    const filename = ensureExtension(doc.title || 'Untitled document', '.md');
    triggerDownloadText(md, filename, 'text/markdown;charset=utf-8');
    showToast(`Exported "${filename}"`, { level: 'success' });
  }, [doc, showToast]);

  const handleCopyMarkdown = useCallback(async () => {
    if (!doc) return;
    const ok = await copyToClipboard(tipTapToMarkdown(doc));
    showToast(ok ? 'Copied Markdown to clipboard' : 'Clipboard copy failed', {
      level: ok ? 'success' : 'error',
    });
  }, [doc, showToast]);

  const handleExportHtml = useCallback(() => {
    if (!doc || !editor) return;
    const html = tipTapToStyledHtml(doc, editor.getHTML());
    const filename = ensureExtension(doc.title || 'Untitled document', '.html');
    triggerDownloadText(html, filename, 'text/html;charset=utf-8');
    showToast(`Exported "${filename}"`, { level: 'success' });
  }, [doc, editor, showToast]);

  const handleGenerateSlidewaysDeck = useCallback(() => {
    if (!doc) return;
    const deck = typoDocToSlideDeck(doc);
    showToast(`Generated ${deck.slides.length}-slide Slideways deck`, {
      level: 'success',
      quip: 'Turning clean prose into a 45-minute epic.',
    });
    dispatchIntent({
      type: 'open-in-slideways',
      title: deck.title,
      deck,
    });
  }, [dispatchIntent, doc, showToast]);

  const handleOpenTableInCellmate = useCallback(() => {
    if (!doc) return;
    const extracted = extractFirstTableAsCsv(doc.content);
    if (!extracted) {
      showToast('No table found in this document', {
        level: 'warning',
        quip: 'Insert a table first, then let Cellmate do the heavy math.',
      });
      return;
    }
    showToast(`Sent ${extracted.rows.length}-row table to Cellmate`, { level: 'success' });
    dispatchIntent({
      type: 'open-in-cellmate',
      title: `${doc.title || 'Document'} — Table`,
      csv: extracted.csv,
    });
  }, [dispatchIntent, doc, showToast]);

  const handleSendViaReplyAll = useCallback(() => {
    if (!doc || !editor) return;
    const bodyHtml = editor.getHTML();
    const bodyText = tipTapToMarkdown(doc);
    dispatchIntent({
      type: 'compose-email',
      subject: doc.title || 'Document Draft',
      bodyHtml,
      bodyText,
      attachmentFileIds: activeFileId ? [activeFileId] : undefined,
    });
  }, [activeFileId, dispatchIntent, doc, editor]);

  // -------------------------------------------------------------------------
  // Images, Overbook Agenda & Charts
  // -------------------------------------------------------------------------

  const handleUploadImageFile = useCallback(
    async (file: File) => {
      if (!editor) return;
      const mime = file.type || inferMimeFromFilename(file.name);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const meta = await drive.createBlobFile('hoard', file.name, bytes, mime, {
        folderPath: '/Uploads',
      });
      await refreshIndex();
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'image',
          attrs: {
            src: '',
            hoardFileId: meta.id,
            alt: cleanDisplayName(file.name),
            caption: '',
            width: '100%',
            align: 'center',
          },
        })
        .run();
      showToast(`Inserted "${file.name}" (saved to Hoard)`, { level: 'success' });
    },
    [drive, editor, refreshIndex, showToast],
  );

  const handleSelectHoardImage = useCallback(
    (file: FileMeta) => {
      if (!editor) return;
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'image',
          attrs: {
            src: '',
            hoardFileId: file.id,
            alt: cleanDisplayName(file.name),
            caption: '',
            width: '100%',
            align: 'center',
          },
        })
        .run();
    },
    [editor],
  );

  const handleInsertImageUrl = useCallback(
    (url: string, caption?: string) => {
      if (!editor) return;
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'image',
          attrs: {
            src: url,
            hoardFileId: null,
            alt: caption || 'Image',
            caption: caption || '',
            width: '100%',
            align: 'center',
          },
        })
        .run();
    },
    [editor],
  );

  const handleInsertOverbookAgenda = useCallback(async () => {
    if (!editor) return;
    const calFile = files.find((f) => f.app === 'overbook' && !f.trashed && !f.hidden);
    const calDoc = calFile ? await drive.getDocument<CalendarWorkspace>(calFile.id) : null;
    const todayKey = toDateKey(new Date());
    const nodes = buildOverbookAgendaNodes(calDoc?.events ?? [], todayKey, settings.timeFormat);
    editor.chain().focus().insertContent(nodes).run();
    showToast("Inserted today's Overbook agenda", {
      level: 'success',
      quip: 'Now every meeting officially has an agenda.',
    });
  }, [drive, editor, files, settings.timeFormat, showToast]);

  // -------------------------------------------------------------------------
  // Find & Replace Actions
  // -------------------------------------------------------------------------

  const focusRange = useCallback(
    (from: number, to: number) => {
      if (!editor) return;
      editor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run();
    },
    [editor],
  );

  const handleFindNext = useCallback(() => {
    if (findMatches.length === 0) return;
    const nextIdx = (activeFindIdx + 1) % findMatches.length;
    setActiveFindIdx(nextIdx);
    const m = findMatches[nextIdx];
    focusRange(m.from, m.to);
  }, [activeFindIdx, findMatches, focusRange]);

  const handleFindPrev = useCallback(() => {
    if (findMatches.length === 0) return;
    const prevIdx = (activeFindIdx - 1 + findMatches.length) % findMatches.length;
    setActiveFindIdx(prevIdx);
    const m = findMatches[prevIdx];
    focusRange(m.from, m.to);
  }, [activeFindIdx, findMatches, focusRange]);

  const handleReplaceCurrent = useCallback(() => {
    if (!editor || findMatches.length === 0) return;
    const target = findMatches[activeFindIdx] ?? findMatches[0];
    if (!target) return;
    const tr = editor.state.tr.insertText(replaceQuery, target.from, target.to);
    editor.view.dispatch(tr);
    setEditorTick((t) => t + 1);
  }, [activeFindIdx, editor, findMatches, replaceQuery]);

  const handleReplaceAll = useCallback(() => {
    if (!editor || findMatches.length === 0) return;
    const count = findMatches.length;
    let tr = editor.state.tr;
    // Apply from end to start so earlier positions remain valid
    for (let i = findMatches.length - 1; i >= 0; i--) {
      const m = findMatches[i];
      tr = tr.insertText(replaceQuery, m.from, m.to);
    }
    editor.view.dispatch(tr);
    setEditorTick((t) => t + 1);
    showToast(`Replaced ${count} occurrence${count === 1 ? '' : 's'}`, { level: 'success' });
  }, [editor, findMatches, replaceQuery, showToast]);

  // -------------------------------------------------------------------------
  // Jargon Detox Actions
  // -------------------------------------------------------------------------

  const handleFixOneJargon = useCallback(
    (match: JargonMatch) => {
      if (!editor) return;
      const tr = editor.state.tr.insertText(match.replacement, match.from, match.to);
      editor.view.dispatch(tr);
      setEditorTick((t) => t + 1);
      showToast(`Replaced "${match.matched}" → "${match.replacement}"`, {
        level: 'success',
        quip: match.quip,
      });
    },
    [editor, showToast],
  );

  const handleFixAllJargon = useCallback(() => {
    if (!editor) return;
    const current = scanJargonInPmDoc(editor.state.doc);
    if (current.length === 0) {
      showToast('Zero corporate jargon detected', { level: 'info' });
      return;
    }
    let tr = editor.state.tr;
    for (let i = current.length - 1; i >= 0; i--) {
      const m = current[i];
      tr = tr.insertText(m.replacement, m.from, m.to);
    }
    editor.view.dispatch(tr);
    setEditorTick((t) => t + 1);
    showToast(`Detoxed ${current.length} corporate cliché${current.length === 1 ? '' : 's'}`, {
      level: 'success',
      quip: "Your readers' blood pressure just dropped 15 points.",
    });
  }, [editor, showToast]);

  // -------------------------------------------------------------------------
  // Comments Actions
  // -------------------------------------------------------------------------

  const handleAddCommentFromSelection = useCallback((selectedText: string) => {
    setPendingCommentAnchor(selectedText);
    setCommentsOpen(true);
    setJargonOpen(false);
  }, []);

  const handleCreateComment = useCallback(
    (body: string, anchorText: string) => {
      const commentId = uid('cmt');
      let resolvedAnchor = anchorText.trim();

      if (editor) {
        const { selection } = editor.state;
        if (!selection.empty) {
          resolvedAnchor =
            resolvedAnchor ||
            editor.state.doc.textBetween(selection.from, selection.to, ' ').trim();
          editor.chain().focus().setCommentHighlight(commentId).run();
        } else if (!resolvedAnchor) {
          resolvedAnchor = selection.$from.parent.textContent.trim().slice(0, 120);
        }
      }

      const newComment: TypoComment = {
        id: commentId,
        anchorText: resolvedAnchor,
        commentMarkId: commentId,
        author: settings.userName || 'You',
        body,
        createdAt: nowIso(),
        resolved: false,
        replies: [],
      };

      setData((prev) => ({
        ...prev,
        comments: [newComment, ...(prev.comments ?? [])],
        updatedAt: nowIso(),
      }));
      setActiveCommentId(commentId);
    },
    [editor, setData, settings.userName],
  );

  const handleAddReply = useCallback(
    (commentId: string, body: string) => {
      setData((prev) => ({
        ...prev,
        comments: (prev.comments ?? []).map((c) =>
          c.id === commentId
            ? {
                ...c,
                replies: [
                  ...(c.replies ?? []),
                  {
                    id: uid('rep'),
                    author: settings.userName || 'You',
                    body,
                    createdAt: nowIso(),
                  },
                ],
              }
            : c,
        ),
        updatedAt: nowIso(),
      }));
    },
    [setData, settings.userName],
  );

  const handleToggleResolveComment = useCallback(
    (commentId: string) => {
      setData((prev) => ({
        ...prev,
        comments: (prev.comments ?? []).map((c) =>
          c.id === commentId ? { ...c, resolved: !c.resolved } : c,
        ),
        updatedAt: nowIso(),
      }));
    },
    [setData],
  );

  const handleDeleteComment = useCallback(
    (commentId: string) => {
      setData((prev) => ({
        ...prev,
        comments: (prev.comments ?? []).filter((c) => c.id !== commentId),
        updatedAt: nowIso(),
      }));
      if (activeCommentId === commentId) setActiveCommentId(null);
    },
    [activeCommentId, setData],
  );

  const handleJumpToCommentAnchor = useCallback(
    (comment: TypoComment) => {
      if (!editor || !comment.anchorText) return;
      setActiveCommentId(comment.id);
      const matches = findMatchesInPmDoc(editor.state.doc, comment.anchorText, false);
      if (matches.length > 0) {
        focusRange(matches[0].from, matches[0].to);
      }
    },
    [editor, focusRange],
  );

  // -------------------------------------------------------------------------
  // Macro Execution Engine for Typo
  // -------------------------------------------------------------------------

  const executeMacroActionsInEditor = useCallback(
    async (actions: readonly MacroAction[], macroId?: string) => {
      if (!editor) return;

      // Support Executive Summary macro action if requested by macroId
      if (macroId && /exec|summary/i.test(macroId) && actions.length === 0) {
        const outlineList = extractOutlineFromPmDoc(editor.state.doc);
        const summaryLine =
          outlineList.length > 0
            ? `Executive Summary: Covers ${outlineList.map((h) => h.text).slice(0, 5).join(', ')} (${docStats.words} words).`
            : `Executive Summary: Key points and decisions for "${doc?.title || 'this document'}" (${docStats.words} words).`;
        editor
          .chain()
          .focus('start')
          .insertContentAt(0, {
            type: 'callout',
            attrs: { variant: 'note', icon: '📊' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: summaryLine }] }],
          })
          .run();
        showToast('Inserted Executive Summary callout', { level: 'success' });
        return;
      }

      for (const action of actions) {
        const payload = (action.payload ?? action) as Record<string, unknown>;
        switch (action.type) {
          case 'typo.insertHeading': {
            const level = Math.min(3, Math.max(1, Number(payload.level ?? 2))) as 1 | 2 | 3;
            const text = String(payload.text ?? '');
            editor
              .chain()
              .focus('end')
              .insertContent({
                type: 'heading',
                attrs: { level },
                content: text ? [{ type: 'text', text }] : [],
              })
              .run();
            break;
          }
          case 'typo.insertParagraph': {
            const text = String(payload.text ?? '');
            editor
              .chain()
              .focus('end')
              .insertContent({
                type: 'paragraph',
                content: text ? [{ type: 'text', text }] : [],
              })
              .run();
            break;
          }
          case 'typo.insertChecklist': {
            const items = Array.isArray(payload.items) ? payload.items.map(String) : [];
            if (items.length > 0) {
              editor
                .chain()
                .focus('end')
                .insertContent({
                  type: 'taskList',
                  content: items.map((text) => ({
                    type: 'taskItem',
                    attrs: { checked: false },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
                  })),
                })
                .run();
            }
            break;
          }
          case 'typo.insertMeetingTemplate': {
            const title = String(payload.title ?? 'Meeting Notes');
            const attendees = Array.isArray(payload.attendees) ? payload.attendees.map(String) : [];
            editor.chain().focus('end').insertContent(buildMeetingTemplateNodes(title, attendees)).run();
            break;
          }
          case 'typo.replaceText': {
            const find = String(payload.find ?? '');
            const replace = String(payload.replace ?? '');
            const caseSensitive = Boolean(payload.caseSensitive);
            if (find) {
              const matches = findMatchesInPmDoc(editor.state.doc, find, caseSensitive);
              if (matches.length > 0) {
                let tr = editor.state.tr;
                for (let i = matches.length - 1; i >= 0; i--) {
                  const m = matches[i];
                  const orig = editor.state.doc.textBetween(m.from, m.to);
                  tr = tr.insertText(preserveCaseReplacement(orig, replace), m.from, m.to);
                }
                editor.view.dispatch(tr);
              }
            }
            break;
          }
          case 'typo.cleanWhitespace': {
            const matches = findMatchesInPmDoc(editor.state.doc, '  ', false);
            if (matches.length > 0) {
              let tr = editor.state.tr;
              for (let i = matches.length - 1; i >= 0; i--) {
                tr = tr.insertText(' ', matches[i].from, matches[i].to);
              }
              editor.view.dispatch(tr);
            }
            break;
          }
          case 'typo.appendWordCount': {
            const words = editor
              .getText({ blockSeparator: ' ' })
              .trim()
              .split(/\s+/)
              .filter(Boolean).length;
            const mins = Math.max(1, Math.ceil(words / 220));
            editor
              .chain()
              .focus('end')
              .insertContent({
                type: 'callout',
                attrs: { variant: 'info', icon: '📈' },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      {
                        type: 'text',
                        text: `Document Summary: ${words} words · ~${mins} min read · Updated ${new Date().toLocaleDateString()}.`,
                      },
                    ],
                  },
                ],
              })
              .run();
            break;
          }
          case 'global.createDoc': {
            const title = String(payload.title ?? 'Generated Document');
            const text = String(payload.text ?? '');
            const html = markdownToSanitizedHtml(text);
            const json = generateJSON(html, extensions) as Record<string, unknown>;
            const nextDoc: TypoDoc = {
              schemaVersion: 2,
              title,
              subtitle: '',
              icon: '✨',
              content: json,
              comments: [],
              pageMode: true,
              fontFamily: 'sans',
              updatedAt: nowIso(),
            };
            const meta = await drive.createDocumentFile('typo', title, nextDoc);
            await refreshIndex();
            openApp('typo', meta.id);
            break;
          }
          case 'global.confetti':
            triggerConfetti();
            break;
          default:
            break;
        }
      }
      setEditorTick((t) => t + 1);
    },
    [doc?.title, docStats.words, drive, editor, extensions, openApp, refreshIndex, showToast, triggerConfetti],
  );

  // Flush queued embed-chart or macro once doc & editor are ready
  useEffect(() => {
    if (!editor || !doc || !activeFileId) return;

    if (pendingEmbedRef.current) {
      const intent = pendingEmbedRef.current;
      pendingEmbedRef.current = null;
      editor
        .chain()
        .focus('end')
        .insertEmbeddedChart({
          fileId: intent.fileId,
          sheetName: intent.sheetName,
          chartId: intent.chartId,
          title: intent.title,
          kind: intent.kind,
          data: intent.data,
        })
        .run();
      showToast(`Embedded "${intent.title}" from Cellmate`, { level: 'success' });
    }

    if (pendingMacroRef.current) {
      const intent = pendingMacroRef.current;
      pendingMacroRef.current = null;
      const starter = intent.macroId ? getStarterMacroById(intent.macroId) : undefined;
      const src = intent.script || starter?.script || '';
      if (src) {
        const res = runMacroScript(src, { app: 'typo' });
        if (res.ok) {
          void executeMacroActionsInEditor(res.actions, intent.macroId);
        }
      } else if (intent.macroId === 'jargon-detox' || intent.macroId === 'jargon-detox-cleanup') {
        handleFixAllJargon();
      } else {
        void executeMacroActionsInEditor([], intent.macroId);
      }
    }
  }, [activeFileId, doc, editor, executeMacroActionsInEditor, handleFixAllJargon, showToast]);

  // -------------------------------------------------------------------------
  // Cross-App Intents Consumer (`open-in-typo`, `embed-chart-in-typo`, `run-macro`)
  // -------------------------------------------------------------------------

  useIntentConsumer('typo', (intent) => {
    if (intent.type === 'open-in-typo') {
      void (async () => {
        // Re-open existing linked meeting doc if linkedEventId already exists
        if (intent.linkedEventId) {
          for (const meta of typoFiles) {
            const candidate = await drive.getDocument<TypoDoc>(meta.id);
            if (candidate?.linkedEventId === intent.linkedEventId) {
              openApp('typo', meta.id);
              showToast(`Opened linked notes "${candidate.title}"`, { level: 'info' });
              return;
            }
          }
        }

        let content: Record<string, unknown>;
        if (intent.tipTapJson) {
          content = intent.tipTapJson;
        } else if (intent.markdown) {
          const html = markdownToSanitizedHtml(intent.markdown);
          content = generateJSON(html, extensions) as Record<string, unknown>;
        } else {
          content = { type: 'doc', content: [{ type: 'paragraph' }] };
        }

        const newDoc: TypoDoc = {
          schemaVersion: 2,
          title: intent.title || 'Untitled document',
          subtitle: intent.linkedEventId ? 'Meeting notes linked with Overbook' : '',
          icon: intent.linkedEventId ? '📅' : '📄',
          content,
          comments: [],
          pageMode: true,
          fontFamily: 'sans',
          linkedEventId: intent.linkedEventId,
          updatedAt: nowIso(),
        };

        const meta = await drive.createDocumentFile('typo', newDoc.title, newDoc);

        // Link back onto the Overbook event when linkedEventId is present
        if (intent.linkedEventId) {
          const calMeta = files.find((f) => f.app === 'overbook' && !f.trashed && !f.hidden);
          if (calMeta) {
            const cal = await drive.getDocument<CalendarWorkspace>(calMeta.id);
            if (cal) {
              const updatedEvents = cal.events.map((ev) =>
                ev.id === intent.linkedEventId ? { ...ev, linkedDocId: meta.id } : ev,
              );
              await drive.saveDocument(calMeta.id, {
                ...cal,
                events: updatedEvents,
                updatedAt: nowIso(),
              });
            }
          }
        }

        await refreshIndex();
        openApp('typo', meta.id);
        showToast(`Opened "${newDoc.title}" in Typo`, { level: 'success' });
      })();
      return;
    }

    if (intent.type === 'embed-chart-in-typo') {
      if (editor && doc && activeFileId) {
        editor
          .chain()
          .focus('end')
          .insertEmbeddedChart({
            fileId: intent.fileId,
            sheetName: intent.sheetName,
            chartId: intent.chartId,
            title: intent.title,
            kind: intent.kind,
            data: intent.data,
          })
          .run();
        showToast(`Embedded "${intent.title}" from Cellmate`, { level: 'success' });
      } else {
        pendingEmbedRef.current = intent;
        void createBlankFile('typo', `${intent.title} — Report`);
      }
      return;
    }

    if (intent.type === 'run-macro') {
      if (editor && doc && activeFileId) {
        const starter = intent.macroId ? getStarterMacroById(intent.macroId) : undefined;
        const src = intent.script || starter?.script || '';
        if (src) {
          const res = runMacroScript(src, { app: 'typo' });
          if (res.ok) {
            void executeMacroActionsInEditor(res.actions, intent.macroId);
          }
        } else if (intent.macroId === 'jargon-detox' || intent.macroId === 'jargon-detox-cleanup') {
          handleFixAllJargon();
        } else {
          void executeMacroActionsInEditor([], intent.macroId);
        }
      } else {
        pendingMacroRef.current = intent;
        void createBlankFile('typo');
      }
    }
  });

  // -------------------------------------------------------------------------
  // Local Keyboard Shortcuts (⌘S, ⌘P, ⌘F, Esc)
  // -------------------------------------------------------------------------

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const lower = e.key.toLowerCase();

      if (mod && !e.shiftKey && lower === 's' && activeFileId) {
        e.preventDefault();
        void handleSaveSnapshot();
        return;
      }
      if (mod && !e.shiftKey && lower === 'p' && activeFileId) {
        e.preventDefault();
        window.print();
        return;
      }
      if (mod && !e.shiftKey && lower === 'f' && activeFileId) {
        e.preventDefault();
        setFindOpen(true);
        return;
      }
      if (e.key === 'Escape') {
        if (findOpen) {
          setFindOpen(false);
        } else if (focusMode) {
          setFocusMode(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFileId, findOpen, focusMode, handleSaveSnapshot]);

  // Link modal helpers
  const currentLinkHref = (editor?.getAttributes('link').href as string | undefined) ?? '';
  const currentSelectedText = editor
    ? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ')
    : '';

  const handleApplyLink = (url: string, label?: string) => {
    if (!editor) return;
    if (editor.state.selection.empty && label) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: label,
          marks: [{ type: 'link', attrs: { href: url } }],
        })
        .run();
    } else if (editor.state.selection.empty) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: 'text',
          text: url,
          marks: [{ type: 'link', attrs: { href: url } }],
        })
        .run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    }
  };

  const handleRemoveLink = () => {
    editor?.chain().focus().extendMarkRange('link').unsetLink().run();
  };

  const saveStatusText = useMemo(() => {
    if (!activeFileId) return 'Ready';
    if (saving) return 'Saving…';
    if (lastSavedAt) return `Saved ${formatRelativeDate(lastSavedAt)}`;
    return 'Saved locally';
  }, [activeFileId, lastSavedAt, saving]);

  const quipText = useMemo(
    () => productivityQuip(docStats.words, settings.humor),
    [docStats.words, settings.humor],
  );

  // -------------------------------------------------------------------------
  // Header Center & Right Actions
  // -------------------------------------------------------------------------

  const headerActions = doc && activeFileId ? (
    <div className="tp-header-group">
      {/* File Menu Popover */}
      <Popover
        align="right"
        width={256}
        trigger={
          <button type="button" className="br-btn br-btn-ghost br-btn-sm">
            <FileText size={14} /> File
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
                void createBlankFile('typo');
              }}
            >
              <span className="br-menu-item-left">
                <FilePlus2 size={14} /> New Blank Document
              </span>
            </button>

            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                importInputRef.current?.click();
              }}
            >
              <span className="br-menu-item-left">
                <FileUp size={14} /> Import .docx / .md / .html / .txt
              </span>
            </button>

            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                void loadSampleForApp('typo');
              }}
            >
              <span className="br-menu-item-left">
                <Sparkles size={14} /> Load Sample Document
              </span>
            </button>

            <div className="br-menu-sep" />
            <div className="br-menu-label">Templates</div>
            {TYPO_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="br-menu-item"
                onClick={() => {
                  close();
                  void createFromTemplate(tpl.id);
                }}
              >
                <span className="br-menu-item-left">
                  <span>{tpl.icon}</span>
                  <span>{tpl.name}</span>
                </span>
              </button>
            ))}

            {typoFiles.length > 1 && (
              <>
                <div className="br-menu-sep" />
                <div className="br-menu-label">Recent Documents</div>
                {typoFiles.slice(0, 5).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      flush();
                      openApp('typo', f.id);
                    }}
                  >
                    <span className="br-menu-item-left" style={{ overflow: 'hidden' }}>
                      <FileText size={13} style={{ flexShrink: 0, color: f.id === activeFileId ? 'var(--accent)' : undefined }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {cleanDisplayName(f.name)}
                      </span>
                    </span>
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
              <span className="br-menu-item-left">
                <Save size={14} /> Save Snapshot
              </span>
              <span className="br-kbd">⌘S</span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                window.print();
              }}
            >
              <span className="br-menu-item-left">
                <Printer size={14} /> Print
              </span>
              <span className="br-kbd">⌘P</span>
            </button>
          </>
        )}
      </Popover>

      {/* Export / Send Popover */}
      <Popover
        align="right"
        width={266}
        trigger={
          <button type="button" className="br-btn br-btn-ghost br-btn-sm">
            <Share2 size={14} /> Export
          </button>
        }
      >
        {(close) => (
          <>
            <div className="br-menu-label">PDF & Document Formats</div>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                void handleExportPdf(true);
              }}
            >
              <span className="br-menu-item-left">
                <FileDown size={14} /> Export PDF → Open in Squint
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                void handleExportPdf(false);
              }}
            >
              <span className="br-menu-item-left">
                <Download size={14} /> Download PDF (.pdf)
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                void handleExportDocx();
              }}
            >
              <span className="br-menu-item-left">
                <FileText size={14} /> Export Word (.docx)
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                handleExportMarkdown();
              }}
            >
              <span className="br-menu-item-left">
                <FileCode2 size={14} /> Export Markdown (.md)
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                handleExportHtml();
              }}
            >
              <span className="br-menu-item-left">
                <FileCode2 size={14} /> Export Styled HTML (.html)
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                void handleCopyMarkdown();
              }}
            >
              <span className="br-menu-item-left">
                <Copy size={14} /> Copy Markdown
              </span>
            </button>

            <div className="br-menu-sep" />
            <div className="br-menu-label">Send to Boredroom Suite</div>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                handleGenerateSlidewaysDeck();
              }}
            >
              <span className="br-menu-item-left">
                <Presentation size={14} /> Generate Slideways Deck
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                handleOpenTableInCellmate();
              }}
            >
              <span className="br-menu-item-left">
                <FileSpreadsheet size={14} /> Open Table in Cellmate
              </span>
            </button>
            <button
              type="button"
              className="br-menu-item"
              onClick={() => {
                close();
                handleSendViaReplyAll();
              }}
            >
              <span className="br-menu-item-left">
                <Mail size={14} /> Send via ReplyAll
              </span>
            </button>
          </>
        )}
      </Popover>

      <button
        type="button"
        className="br-icon-btn"
        data-active={versionsOpen}
        onClick={() => setVersionsOpen(true)}
        title="Version History"
        aria-label="Version History"
      >
        <History size={15} />
      </button>

      <button
        type="button"
        className="br-icon-btn"
        data-active={findOpen}
        onClick={() => setFindOpen((v) => !v)}
        title="Find & Replace (⌘F)"
        aria-label="Find and Replace"
      >
        <Search size={15} />
      </button>

      <button
        type="button"
        className="br-btn br-btn-ghost br-btn-xs"
        data-active={jargonOpen}
        onClick={() => {
          setJargonOpen((v) => {
            if (!v) setCommentsOpen(false);
            return !v;
          });
        }}
        title="Jargon Detox Linter"
        aria-label="Jargon Detox"
      >
        <Sparkles size={14} />
        {jargonMatches.length > 0 && (
          <span className="tp-header-badge br-tabular" data-tone="warning">
            {jargonMatches.length}
          </span>
        )}
      </button>

      <button
        type="button"
        className="br-icon-btn"
        data-active={outlineOpen}
        onClick={() => setOutlineOpen((v) => !v)}
        title="Document Outline"
        aria-label="Toggle Document Outline"
      >
        <ListTree size={15} />
      </button>

      <button
        type="button"
        className="br-btn br-btn-ghost br-btn-xs"
        data-active={commentsOpen}
        onClick={() => {
          setCommentsOpen((v) => {
            if (!v) setJargonOpen(false);
            return !v;
          });
        }}
        title="Comments"
        aria-label="Toggle Comments"
      >
        <MessageSquare size={14} />
        {openCommentsCount > 0 && (
          <span className="tp-header-badge br-tabular">{openCommentsCount}</span>
        )}
      </button>

      <button
        type="button"
        className="br-icon-btn"
        data-active={focusMode}
        onClick={() => setFocusMode((v) => !v)}
        title={focusMode ? 'Exit Focus Mode (Esc)' : 'Focus Mode'}
        aria-label="Toggle Focus Mode"
      >
        {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
    </div>
  ) : undefined;

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  return (
    <div className="tp-app" data-focus={focusMode}>
      {/* Hidden import file input (.docx, .md, .html, .txt) */}
      <input
        ref={importInputRef}
        type="file"
        accept=".docx,.md,.markdown,.html,.htm,.txt"
        style={{ display: 'none' }}
        onChange={(e) => {
          const picked = e.target.files?.[0];
          if (picked) void handleImportFile(picked);
          e.target.value = '';
        }}
      />

      {/* Unified AppHeader (hidden during Focus Mode for distraction-free writing) */}
      {!focusMode ? (
        <AppHeader
          app="typo"
          title={doc ? doc.title : undefined}
          onTitleChange={doc ? handleTitleChange : undefined}
          titlePlaceholder="Untitled document"
          status={doc ? saveStatusText : undefined}
          actions={headerActions}
        />
      ) : (
        <div className="tp-focus-exit-bar br-no-print">
          <span className="br-tabular">{docStats.words} words</span>
          <button
            type="button"
            className="br-btn br-btn-subtle br-btn-xs"
            onClick={() => setFocusMode(false)}
          >
            <Minimize2 size={12} /> Exit Focus
          </button>
        </div>
      )}

      {/* Empty State when no Typo documents exist yet */}
      {!activeFileId && !loading ? (
        <main className="tp-empty-shell">
          <EmptyState
            app="typo"
            actions={
              <>
                <button
                  type="button"
                  className="br-btn br-btn-primary"
                  onClick={() => void createBlankFile('typo')}
                >
                  <FilePlus2 size={14} /> New Blank Document
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-subtle"
                  onClick={() => void loadSampleForApp('typo')}
                >
                  <Sparkles size={14} /> Load Sample Document
                </button>
                <button
                  type="button"
                  className="br-btn"
                  onClick={() => importInputRef.current?.click()}
                >
                  <FileUp size={14} /> Import .docx / .md
                </button>
              </>
            }
          />

          <section className="tp-template-strip" aria-label="Starter templates">
            <div className="tp-template-strip-label">Or start from a flagship template</div>
            <div className="tp-template-grid">
              {TYPO_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="tp-template-card"
                  onClick={() => void createFromTemplate(tpl.id)}
                >
                  <span className="tp-template-card-icon">{tpl.icon}</span>
                  <span className="tp-template-card-name">{tpl.name}</span>
                  <span className="tp-template-card-desc">{tpl.description}</span>
                </button>
              ))}
            </div>
          </section>
        </main>
      ) : !doc ? (
        <main className="tp-empty-shell">
          <div className="tp-side-empty">Loading document…</div>
        </main>
      ) : (
        <>
          {/* 38px Formatting Ribbon */}
          {!focusMode && (
            <TypoToolbar
              editor={editor}
              fontFamily={doc.fontFamily || 'sans'}
              onFontFamilyChange={(fontFamily) =>
                setData((prev) => ({ ...prev, fontFamily, updatedAt: nowIso() }))
              }
              pageMode={doc.pageMode ?? true}
              onPageModeChange={(pageMode) =>
                setData((prev) => ({ ...prev, pageMode, updatedAt: nowIso() }))
              }
              onOpenLinkModal={() => setLinkModalOpen(true)}
              onOpenHoardImagePicker={() => setHoardImageOpen(true)}
              onUploadImageFile={(f) => void handleUploadImageFile(f)}
              onInsertImageUrl={handleInsertImageUrl}
              onSendTableToCellmate={handleOpenTableInCellmate}
            />
          )}

          {/* Find & Replace Sub-Bar */}
          <FindReplaceBar
            open={findOpen}
            query={findQuery}
            onQueryChange={setFindQuery}
            replaceText={replaceQuery}
            onReplaceTextChange={setReplaceQuery}
            matchCase={findMatchCase}
            onToggleMatchCase={() => setFindMatchCase((c) => !c)}
            matchCount={findMatches.length}
            activeIndex={activeFindIdx}
            onPrev={handleFindPrev}
            onNext={handleFindNext}
            onReplaceCurrent={handleReplaceCurrent}
            onReplaceAll={handleReplaceAll}
            onClose={() => setFindOpen(false)}
          />

          {/* Main 3-Pane Studio Workspace */}
          <div className="tp-workspace">
            {/* Left Outline Sidebar */}
            {!focusMode && (
              <OutlineSidebar
                open={outlineOpen}
                headings={headings}
                activePos={cursorPos}
                checklistDone={docStats.checklistDone}
                checklistTotal={docStats.checklistTotal}
                onJumpToHeading={(pos) => {
                  editor?.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
                }}
                onClose={() => setOutlineOpen(false)}
              />
            )}

            {/* Document Canvas */}
            <main
              className="tp-canvas-scroll"
              data-pageless={!doc.pageMode}
              onClick={(e) => {
                if (e.target === e.currentTarget && editor) {
                  editor.chain().focus('end').run();
                }
              }}
            >
              <article
                className="tp-sheet"
                data-pageless={!doc.pageMode}
                data-font={doc.fontFamily || 'sans'}
              >
                <div className="tp-doc-head">
                  {doc.linkedEventId && (
                    <button
                      type="button"
                      className="tp-linked-event-pill br-no-print"
                      onClick={() => openApp('overbook')}
                      title="Open linked meeting in Overbook"
                    >
                      <Calendar size={12} /> Linked to Overbook Event ↗
                    </button>
                  )}

                  <input
                    type="text"
                    className="tp-doc-heading-input"
                    value={doc.title}
                    placeholder="Untitled document"
                    aria-label="Document heading title"
                    onChange={(e) => handleTitleChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        editor?.chain().focus('start').run();
                      }
                    }}
                  />

                  <textarea
                    ref={subtitleRef}
                    rows={1}
                    className="tp-doc-subtitle-input"
                    value={doc.subtitle || ''}
                    placeholder="Add a subtitle or brief summary…"
                    aria-label="Document subtitle"
                    onChange={(e) =>
                      setData((prev) => ({
                        ...prev,
                        subtitle: e.target.value,
                        updatedAt: nowIso(),
                      }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        editor?.chain().focus('start').run();
                      }
                    }}
                  />
                </div>

                {/* Whisper-quiet template hint bar — vanishes immediately on first character */}
                {isBlankDoc && (
                  <div className="tp-blank-hint br-no-print">
                    <span>Start with:</span>
                    {TYPO_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        className="tp-blank-hint-btn"
                        onClick={() => applyTemplateToCurrent(tpl.id)}
                      >
                        {tpl.icon} {tpl.name}
                      </button>
                    ))}
                    <span style={{ marginLeft: 'auto' }}>Type / for blocks</span>
                  </div>
                )}

                {/* Single ProseMirror Rich-Text Canvas */}
                <div className="tp-editor-host">
                  <EditorContent editor={editor} />
                </div>
              </article>
            </main>

            {/* Right Drawer: Comments */}
            {!focusMode && (
              <CommentsDrawer
                open={commentsOpen}
                comments={doc.comments ?? []}
                pendingAnchor={pendingCommentAnchor}
                activeCommentId={activeCommentId}
                currentAuthor={settings.userName || 'You'}
                onAddComment={handleCreateComment}
                onAddReply={handleAddReply}
                onToggleResolve={handleToggleResolveComment}
                onDeleteComment={handleDeleteComment}
                onJumpToAnchor={handleJumpToCommentAnchor}
                onClearPendingAnchor={() => setPendingCommentAnchor(null)}
                onClose={() => setCommentsOpen(false)}
              />
            )}

            {/* Right Drawer: Jargon Detox */}
            {!focusMode && (
              <JargonDetoxDrawer
                open={jargonOpen}
                matches={jargonMatches}
                humor={settings.humor}
                onFocusMatch={(m) => focusRange(m.from, m.to)}
                onFixOne={handleFixOneJargon}
                onFixAll={handleFixAllJargon}
                onClose={() => setJargonOpen(false)}
              />
            )}
          </div>

          {/* Floating Selection Bubble Menu & Slash Command Menu */}
          <SelectionBubbleMenu
            editor={editor}
            onOpenLinkModal={() => setLinkModalOpen(true)}
            onAddCommentFromSelection={handleAddCommentFromSelection}
          />
          <SlashCommandMenu
            editor={editor}
            onOpenHoardImagePicker={() => setHoardImageOpen(true)}
            onOpenEmbedChartModal={() => setEmbedChartOpen(true)}
            onInsertOverbookAgenda={() => void handleInsertOverbookAgenda()}
          />

          {/* Footer Status Strip */}
          {!focusMode && (
            <footer className="tp-footer br-no-print">
              <div className="tp-footer-left br-tabular">
                <span className="tp-footer-stat">
                  {docStats.words.toLocaleString()} {docStats.words === 1 ? 'word' : 'words'}
                </span>
                <span className="tp-footer-dot">·</span>
                <span className="tp-footer-stat">
                  {docStats.chars.toLocaleString()} chars
                </span>
                <span className="tp-footer-dot">·</span>
                <span className="tp-footer-stat">
                  {docStats.readingMinutes > 0 ? `${docStats.readingMinutes} min read` : '< 1 min read'}
                </span>
                <span className="tp-footer-dot">·</span>
                <span className="tp-footer-stat">
                  ~{docStats.estimatedPages} {docStats.estimatedPages === 1 ? 'page' : 'pages'}
                </span>
                {docStats.checklistTotal > 0 && (
                  <>
                    <span className="tp-footer-dot">·</span>
                    <span className="tp-footer-stat">
                      ✓ {docStats.checklistDone}/{docStats.checklistTotal} tasks
                    </span>
                  </>
                )}
              </div>

              <div className="tp-footer-right">
                <span className="tp-quip-badge" title={quipText}>
                  {settings.humor === 'full' && <Sparkles size={11} style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                  <span>{quipText}</span>
                </span>
              </div>
            </footer>
          )}
        </>
      )}

      {/* Shared Version History Drawer */}
      <VersionHistoryDrawer
        open={versionsOpen}
        fileId={activeFileId}
        onClose={() => setVersionsOpen(false)}
        onRestored={() => {
          void reload().then(() => setDocReloadSeq((s) => s + 1));
        }}
      />

      {/* Shared Hoard Image Picker Modal */}
      <HoardFilePickerModal
        open={hoardImageOpen}
        onClose={() => setHoardImageOpen(false)}
        onSelect={handleSelectHoardImage}
        title="Insert Image from Hoard"
        mimePrefix="image/"
        accept="image/*"
        allowUpload
      />

      {/* Embed Cellmate Chart Modal */}
      <EmbedChartModal
        open={embedChartOpen}
        onClose={() => setEmbedChartOpen(false)}
        onSelectChart={(chart) => {
          editor
            ?.chain()
            .focus()
            .insertEmbeddedChart(chart)
            .run();
          showToast(`Embedded "${chart.title}"`, {
            level: 'success',
            quip: 'Click Refresh anytime when Finance revises the numbers.',
          });
        }}
      />

      {/* Link Modal */}
      <LinkModal
        open={linkModalOpen}
        initialUrl={currentLinkHref}
        initialText={currentSelectedText}
        hasExistingLink={Boolean(currentLinkHref)}
        onClose={() => setLinkModalOpen(false)}
        onApply={handleApplyLink}
        onRemove={handleRemoveLink}
      />
    </div>
  );
}
