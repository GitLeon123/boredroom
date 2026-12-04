import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BellOff,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileEdit,
  FileText,
  Forward,
  Inbox,
  Mail,
  MailOpen,
  Paperclip,
  Plus,
  Reply,
  ReplyAll as ReplyAllIcon,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  StickyNote,
  Tag,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { AppHeader, EmptyState, Popover } from '@/components';
import {
  APP_REGISTRY,
  REPLYALL_TOASTS,
  formatBytes,
  formatShortDate,
  isEditableElement,
  nowIso,
  triggerDownloadText,
  uid,
  type EmailAttachment,
  type EmailMessage,
  type EmailThread,
  type MailFolder,
  type MailRule,
  type MailWorkspace,
  type SplitInboxTab,
} from '@/core';
import {
  evaluateInboxRules,
  getStarterMacroById,
  runMacroScript,
} from '@/engines/macros';
import { parseEmlToThread, serializeThreadToEml } from '@/engines/ooxml';
import {
  ensureActiveFileForApp,
  useAppDocument,
  useIntentConsumer,
  useWorkspace,
} from '@/storage';
import { ComposeModal, type ComposeDraft } from './components/ComposeModal';
import { RulesStudioModal } from './components/RulesStudioModal';
import { SafeguardModal } from './components/SafeguardModal';
import {
  DEFAULT_MAIL_LABELS,
  assessRecipientsRisk,
  assessThreadRisk,
  buildSimulatedIncomingThread,
  buildWittyAutoReplyMessage,
  collectContacts,
  extractScheduleFromThread,
  formatSnoozeLabel,
  getAvatarHue,
  getInitials,
  getLabelColor,
  getSnoozePresets,
  getThreadReplyAllRecipients,
  htmlToPlainText,
  sanitizeEmailHtml,
  threadMatchesFolder,
  threadMatchesQuery,
  threadToMarkdown,
  type ReplyAllRisk,
} from './helpers';
import './replyall.css';

interface PendingSendState {
  id: string;
  draft: ComposeDraft;
  wasBoldReplyAll: boolean;
  expiresAt: number;
  timerId: ReturnType<typeof setTimeout>;
}

interface SafeguardRequest {
  source: 'compose' | 'reading-pane';
  draft: ComposeDraft;
  risk: ReplyAllRisk;
  senderEmail: string;
  senderName: string;
}

const FOLDER_ITEMS: readonly { id: MailFolder; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
  { id: 'inbox', label: 'Inbox', icon: Inbox },
  { id: 'starred', label: 'Starred', icon: Star },
  { id: 'snoozed', label: 'Snoozed', icon: Clock },
  { id: 'sent', label: 'Sent', icon: Send },
  { id: 'drafts', label: 'Drafts', icon: FileEdit },
  { id: 'archive', label: 'Archive', icon: Archive },
  { id: 'trash', label: 'Trash', icon: Trash2 },
];

const SPLIT_TABS: readonly { id: SplitInboxTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'important', label: 'Important' },
  { id: 'team', label: 'Team' },
  { id: 'chaos', label: 'Chaos' },
];

export default function ReplyAllApp() {
  const {
    drive,
    files,
    route,
    settings,
    refreshIndex,
    showToast,
    dispatchIntent,
    loadSampleForApp,
  } = useWorkspace();

  // Resolve or auto-create the active ReplyAll workspace file
  const [ensuredFileId, setEnsuredFileId] = useState<string | null>(null);
  const ensuringRef = useRef(false);

  const mailFiles = useMemo(
    () => files.filter((f) => f.app === 'replyall' && !f.trashed && !f.hidden),
    [files],
  );

  const routeFileId = route.kind === 'app' && route.app === 'replyall' ? route.fileId : undefined;
  const activeFileId = useMemo(() => {
    if (routeFileId && mailFiles.some((f) => f.id === routeFileId)) {
      return routeFileId;
    }
    if (mailFiles.length > 0) return mailFiles[0].id;
    return ensuredFileId;
  }, [ensuredFileId, mailFiles, routeFileId]);

  useEffect(() => {
    if (mailFiles.length > 0 || ensuredFileId || ensuringRef.current) return;
    ensuringRef.current = true;
    void ensureActiveFileForApp(drive, 'replyall')
      .then(async (meta) => {
        if (meta) {
          setEnsuredFileId(meta.id);
          await refreshIndex();
        }
      })
      .finally(() => {
        ensuringRef.current = false;
      });
  }, [drive, ensuredFileId, mailFiles.length, refreshIndex]);

  const { data: workspace, loading, saving, lastSavedAt, setData, reload } =
    useAppDocument<MailWorkspace>(activeFileId, 300);

  // Reload if sample was loaded into same activeFileId externally (e.g. AppHeader menu)
  const activeFileMeta = useMemo(
    () => mailFiles.find((f) => f.id === activeFileId) ?? null,
    [activeFileId, mailFiles],
  );
  const lastSeenMetaUpdatedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeFileMeta) return;
    if (
      lastSeenMetaUpdatedRef.current &&
      activeFileMeta.updatedAt !== lastSeenMetaUpdatedRef.current &&
      !saving &&
      activeFileMeta.updatedAt !== lastSavedAt
    ) {
      void reload();
    }
    lastSeenMetaUpdatedRef.current = activeFileMeta.updatedAt;
  }, [activeFileMeta, lastSavedAt, reload, saving]);

  // UI Navigation & Filter state
  const [activeFolder, setActiveFolder] = useState<MailFolder>('inbox');
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const [splitTab, setSplitTab] = useState<SplitInboxTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterUnread, setFilterUnread] = useState(false);
  const [filterHasAttachments, setFilterHasAttachments] = useState(false);

  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => new Set());
  const [expandedMsgIds, setExpandedMsgIds] = useState<Set<string>>(() => new Set());

  // Custom labels
  const [customLabels, setCustomLabels] = useState<string[]>([]);
  const [creatingLabel, setCreatingLabel] = useState(false);
  const [newLabelName, setNewLabelName] = useState('');

  // Modals & Popovers
  const [composeDraft, setComposeDraft] = useState<ComposeDraft | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [safeguardReq, setSafeguardReq] = useState<SafeguardRequest | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [snoozePopoverOpen, setSnoozePopoverOpen] = useState(false);
  const [labelPopoverOpen, setLabelPopoverOpen] = useState(false);
  const [customSnoozeValue, setCustomSnoozeValue] = useState('');

  // Undo stack for triage actions (`z`)
  const [undoStack, setUndoStack] = useState<{ label: string; threads: EmailThread[] }[]>([]);

  // 5-second Undo Send state
  const [pendingSend, setPendingSend] = useState<PendingSendState | null>(null);
  const [undoSendRemainingMs, setUndoSendRemainingMs] = useState(0);
  const pendingSendRef = useRef<PendingSendState | null>(null);
  pendingSendRef.current = pendingSend;

  // Simulation counter & auto-reply timers
  const simCounterRef = useRef(0);
  const autoReplyTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const emlInputRef = useRef<HTMLInputElement | null>(null);
  const threadRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Clean up any timers on unmount
  useEffect(() => {
    const timers = autoReplyTimersRef.current;
    return () => {
      if (pendingSendRef.current) {
        clearTimeout(pendingSendRef.current.timerId);
      }
      for (const t of timers) clearTimeout(t);
      timers.clear();
    };
  }, []);

  // Animate 5-second Undo Send countdown smoothly
  useEffect(() => {
    if (!pendingSend) {
      setUndoSendRemainingMs(0);
      return;
    }
    const tick = () => {
      setUndoSendRemainingMs(Math.max(0, pendingSend.expiresAt - Date.now()));
    };
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [pendingSend]);

  const threads = useMemo(() => workspace?.threads ?? [], [workspace?.threads]);
  const rules = useMemo(() => workspace?.rules ?? [], [workspace?.rules]);
  const snippets = useMemo(() => workspace?.snippets ?? [], [workspace?.snippets]);
  const signature = workspace?.signature ?? `Best,\n${settings.userName || 'You'}`;

  // Background Snooze Wake-Up Timer (ticks every 1s when any thread is snoozed)
  const hasSnoozedThreads = useMemo(
    () => threads.some((t) => t.folder === 'snoozed' && t.snoozedUntilIso),
    [threads],
  );
  const [snoozeTick, setSnoozeTick] = useState(0);

  useEffect(() => {
    if (!hasSnoozedThreads) return;
    const interval = setInterval(() => {
      setSnoozeTick((n) => n + 1);
      const nowMs = Date.now();
      let wokeCount = 0;
      let wokeSubject = '';

      setData((prev) => {
        const due = prev.threads.filter(
          (t) =>
            t.folder === 'snoozed' &&
            t.snoozedUntilIso &&
            Date.parse(t.snoozedUntilIso) <= nowMs,
        );
        if (due.length === 0) return prev;
        wokeCount = due.length;
        wokeSubject = due[0].subject;
        const wokeIds = new Set(due.map((d) => d.id));
        const now = nowIso();
        return {
          ...prev,
          updatedAt: now,
          threads: prev.threads.map((t) =>
            wokeIds.has(t.id)
              ? {
                  ...t,
                  folder: 'inbox',
                  unread: true,
                  snoozedUntilIso: undefined,
                  updatedAt: now,
                }
              : t,
          ),
        };
      });

      if (wokeCount > 0) {
        showToast(
          wokeCount === 1
            ? `Snoozed email woke up: "${wokeSubject}"`
            : `${wokeCount} snoozed emails returned to Inbox`,
          {
            level: 'info',
            quip: 'Future You has officially become Present You.',
          },
        );
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [hasSnoozedThreads, setData, showToast]);

  // Helper to mutate threads with Undo snapshot support
  const updateThreads = useCallback(
    (
      updater: (prevThreads: EmailThread[]) => EmailThread[],
      undoLabel?: string,
    ) => {
      setData((prev) => {
        if (undoLabel) {
          setUndoStack((stack) => [...stack.slice(-24), { label: undoLabel, threads: prev.threads }]);
        }
        return {
          ...prev,
          threads: updater(prev.threads),
          updatedAt: nowIso(),
        };
      });
    },
    [setData],
  );

  // Derived labels (defaults + thread labels + rule labels + custom labels)
  const allLabels = useMemo(() => {
    const set = new Set<string>(DEFAULT_MAIL_LABELS);
    for (const l of customLabels) set.add(l);
    for (const t of threads) {
      for (const l of t.labels) set.add(l);
    }
    for (const r of rules) {
      for (const a of r.actions) {
        if (a.kind === 'addLabel' && a.value?.trim()) set.add(a.value.trim());
      }
    }
    return Array.from(set);
  }, [customLabels, rules, threads]);

  const contacts = useMemo(() => collectContacts(threads), [threads]);

  // Folder counts
  const folderCounts = useMemo(() => {
    const counts: Record<MailFolder, { total: number; unread: number }> = {
      inbox: { total: 0, unread: 0 },
      starred: { total: 0, unread: 0 },
      snoozed: { total: 0, unread: 0 },
      sent: { total: 0, unread: 0 },
      drafts: { total: 0, unread: 0 },
      archive: { total: 0, unread: 0 },
      trash: { total: 0, unread: 0 },
    };
    for (const t of threads) {
      counts[t.folder].total += 1;
      if (t.unread) counts[t.folder].unread += 1;
      if (t.starred && t.folder !== 'trash') {
        counts.starred.total += 1;
        if (t.unread) counts.starred.unread += 1;
      }
    }
    return counts;
  }, [threads]);

  const splitTabCounts = useMemo(() => {
    const inboxThreads = threads.filter((t) => t.folder === 'inbox');
    return {
      all: inboxThreads.length,
      important: inboxThreads.filter((t) => t.category === 'important').length,
      team: inboxThreads.filter((t) => t.category === 'team').length,
      chaos: inboxThreads.filter((t) => t.category === 'chaos').length,
    };
  }, [threads]);

  const labelCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of threads) {
      if (t.folder === 'trash') continue;
      for (const l of t.labels) {
        counts[l] = (counts[l] ?? 0) + 1;
      }
    }
    return counts;
  }, [threads]);

  // Visible filtered threads sorted newest-first
  const visibleThreads = useMemo(() => {
    return threads
      .filter((t) => threadMatchesFolder(t, activeFolder, activeLabel))
      .filter((t) => {
        if (activeFolder === 'inbox' && !activeLabel && splitTab !== 'all') {
          return t.category === splitTab;
        }
        return true;
      })
      .filter((t) => (filterUnread ? t.unread : true))
      .filter((t) => (filterHasAttachments ? t.attachments.length > 0 : true))
      .filter((t) => threadMatchesQuery(t, searchQuery))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [
    activeFolder,
    activeLabel,
    filterHasAttachments,
    filterUnread,
    searchQuery,
    splitTab,
    threads,
  ]);

  // Keep selectedThreadId valid
  const selectedThread = useMemo(
    () => visibleThreads.find((t) => t.id === selectedThreadId) ?? visibleThreads[0] ?? null,
    [selectedThreadId, visibleThreads],
  );

  useEffect(() => {
    if (selectedThread && selectedThread.id !== selectedThreadId) {
      setSelectedThreadId(selectedThread.id);
    } else if (!selectedThread && selectedThreadId !== null) {
      setSelectedThreadId(null);
    }
  }, [selectedThread, selectedThreadId]);

  // Auto-expand latest message whenever active thread changes
  useEffect(() => {
    if (!selectedThread) return;
    const last = selectedThread.messages[selectedThread.messages.length - 1];
    if (last) {
      setExpandedMsgIds(new Set([last.id]));
    }
  }, [selectedThread?.id, selectedThread?.messages.length]);

  const selectThread = useCallback(
    (thread: EmailThread, markRead = true) => {
      setSelectedThreadId(thread.id);
      if (markRead && thread.unread) {
        updateThreads((prev) =>
          prev.map((t) => (t.id === thread.id ? { ...t, unread: false } : t)),
        );
      }
    },
    [updateThreads],
  );

  // ---------------------------------------------------------------------------
  // Thread Triage Actions
  // ---------------------------------------------------------------------------

  const archiveThreads = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      updateThreads(
        (prev) =>
          prev.map((t) =>
            idSet.has(t.id)
              ? { ...t, folder: 'archive', unread: false, snoozedUntilIso: undefined }
              : t,
          ),
        'Archive',
      );
      setCheckedIds(new Set());
      showToast(
        ids.length === 1 ? 'Archived thread' : `Archived ${ids.length} threads`,
        { level: 'info', quip: REPLYALL_TOASTS.archived },
      );
    },
    [showToast, updateThreads],
  );

  const moveThreadsToInbox = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      updateThreads(
        (prev) =>
          prev.map((t) =>
            idSet.has(t.id)
              ? { ...t, folder: 'inbox', snoozedUntilIso: undefined, updatedAt: nowIso() }
              : t,
          ),
        'Move to Inbox',
      );
      setCheckedIds(new Set());
      showToast(ids.length === 1 ? 'Moved to Inbox' : `Moved ${ids.length} threads to Inbox`, {
        level: 'success',
      });
    },
    [showToast, updateThreads],
  );

  const trashThreads = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const allAlreadyInTrash = ids.every(
        (id) => threads.find((t) => t.id === id)?.folder === 'trash',
      );
      if (allAlreadyInTrash) {
        updateThreads((prev) => prev.filter((t) => !idSet.has(t.id)), 'Delete permanently');
        setCheckedIds(new Set());
        showToast(
          ids.length === 1 ? 'Permanently deleted' : `Deleted ${ids.length} threads permanently`,
          { level: 'warning', quip: REPLYALL_TOASTS.trashed },
        );
      } else {
        updateThreads(
          (prev) =>
            prev.map((t) =>
              idSet.has(t.id)
                ? { ...t, folder: 'trash', snoozedUntilIso: undefined }
                : t,
            ),
          'Move to Trash',
        );
        setCheckedIds(new Set());
        showToast(
          ids.length === 1 ? 'Moved to Trash' : `Moved ${ids.length} threads to Trash`,
          { level: 'info', quip: REPLYALL_TOASTS.trashed },
        );
      }
    },
    [showToast, threads, updateThreads],
  );

  const toggleStar = useCallback(
    (id: string) => {
      updateThreads(
        (prev) => prev.map((t) => (t.id === id ? { ...t, starred: !t.starred } : t)),
        'Star',
      );
    },
    [updateThreads],
  );

  const toggleUnread = useCallback(
    (ids: string[], forceUnread?: boolean) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      updateThreads(
        (prev) =>
          prev.map((t) =>
            idSet.has(t.id)
              ? { ...t, unread: typeof forceUnread === 'boolean' ? forceUnread : !t.unread }
              : t,
          ),
        'Mark Read/Unread',
      );
      setCheckedIds(new Set());
    },
    [updateThreads],
  );

  const toggleMute = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const first = threads.find((t) => idSet.has(t.id));
      const nextMuted = !(first?.muted ?? false);
      updateThreads(
        (prev) =>
          prev.map((t) =>
            idSet.has(t.id)
              ? {
                  ...t,
                  muted: nextMuted,
                  folder: nextMuted && t.folder === 'inbox' ? 'archive' : t.folder,
                }
              : t,
          ),
        nextMuted ? 'Mute thread' : 'Unmute thread',
      );
      setCheckedIds(new Set());
      showToast(
        nextMuted
          ? ids.length === 1
            ? 'Thread muted & archived'
            : `Muted ${ids.length} threads`
          : 'Thread unmuted',
        {
          level: 'info',
          quip: nextMuted
            ? 'Future Reply-All storms will quietly skip your Inbox.'
            : undefined,
        },
      );
    },
    [showToast, threads, updateThreads],
  );

  const snoozeThreads = useCallback(
    (ids: string[], untilIso: string, label: string) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      updateThreads(
        (prev) =>
          prev.map((t) =>
            idSet.has(t.id)
              ? { ...t, folder: 'snoozed', unread: false, snoozedUntilIso: untilIso }
              : t,
          ),
        'Snooze',
      );
      setSnoozePopoverOpen(false);
      setCheckedIds(new Set());
      showToast(`Snoozed until ${label}`, {
        level: 'info',
        quip: REPLYALL_TOASTS.snoozed,
      });
    },
    [showToast, updateThreads],
  );

  const wakeSnoozedThread = useCallback(
    (id: string) => {
      const now = nowIso();
      updateThreads(
        (prev) =>
          prev.map((t) =>
            t.id === id
              ? { ...t, folder: 'inbox', unread: true, snoozedUntilIso: undefined, updatedAt: now }
              : t,
          ),
        'Wake snoozed thread',
      );
      showToast('Returned thread to Inbox', { level: 'success' });
    },
    [showToast, updateThreads],
  );

  const toggleLabelOnThreads = useCallback(
    (ids: string[], label: string) => {
      if (ids.length === 0 || !label.trim()) return;
      const idSet = new Set(ids);
      const first = threads.find((t) => idSet.has(t.id));
      const shouldRemove = ids.length === 1 && first?.labels.includes(label);
      updateThreads(
        (prev) =>
          prev.map((t) => {
            if (!idSet.has(t.id)) return t;
            const nextLabels = shouldRemove
              ? t.labels.filter((l) => l !== label)
              : t.labels.includes(label)
                ? t.labels
                : [...t.labels, label];
            return { ...t, labels: nextLabels };
          }),
        'Label',
      );
    },
    [threads, updateThreads],
  );

  // ---------------------------------------------------------------------------
  // Compose, Safeguard & 5-Second Undo Send
  // ---------------------------------------------------------------------------

  const openNewCompose = useCallback((prefill?: Partial<ComposeDraft>) => {
    setComposeDraft({
      mode: 'new',
      to: prefill?.to ?? [],
      cc: prefill?.cc ?? [],
      bcc: prefill?.bcc ?? [],
      subject: prefill?.subject ?? '',
      bodyHtml: prefill?.bodyHtml ?? '',
      bodyText: prefill?.bodyText ?? '',
      attachments: prefill?.attachments ?? [],
      simulateAutoReply: prefill?.simulateAutoReply ?? true,
      threadId: prefill?.threadId,
      originalSenderEmail: prefill?.originalSenderEmail,
      originalSenderName: prefill?.originalSenderName,
    });
    setComposeOpen(true);
  }, []);

  const openDraftForEditing = useCallback((thread: EmailThread) => {
    const latest = thread.messages[thread.messages.length - 1];
    setComposeDraft({
      mode: 'draft',
      threadId: thread.id,
      to: latest?.to ?? [],
      cc: latest?.cc ?? [],
      bcc: latest?.bcc ?? [],
      subject: thread.subject === '(No Subject)' ? '' : thread.subject,
      bodyHtml: latest?.bodyHtml ?? '',
      bodyText: latest?.bodyText ?? '',
      attachments: [...thread.attachments],
      simulateAutoReply: true,
    });
    setComposeOpen(true);
  }, []);

  const startReply = useCallback(
    (thread: EmailThread, mode: 'reply' | 'replyAll' | 'forward') => {
      const latest = thread.messages[thread.messages.length - 1];
      if (!latest) return;
      const recips = getThreadReplyAllRecipients(thread, settings.userEmail);
      const cleanSubj = thread.subject.replace(/^(re|fwd|fw):\s*/i, '');

      if (mode === 'forward') {
        const quoted = `\n\n---------- Forwarded message ----------\nFrom: ${latest.fromName} <${latest.fromEmail}>\nSubject: ${thread.subject}\n\n${latest.bodyText}`;
        setComposeDraft({
          mode: 'forward',
          threadId: thread.id,
          to: [],
          cc: [],
          bcc: [],
          subject: `Fwd: ${cleanSubj}`,
          bodyHtml: '',
          bodyText: quoted,
          attachments: [...thread.attachments],
          simulateAutoReply: true,
        });
        setComposeOpen(true);
        return;
      }

      if (mode === 'reply') {
        const target = latest.isOutgoing ? latest.to : [latest.fromEmail];
        setComposeDraft({
          mode: 'reply',
          threadId: thread.id,
          originalSenderEmail: recips.senderEmail,
          originalSenderName: recips.senderName,
          to: target.filter(Boolean),
          cc: [],
          bcc: [],
          subject: `Re: ${cleanSubj}`,
          bodyHtml: '',
          bodyText: '',
          attachments: [],
          simulateAutoReply: true,
        });
        setComposeOpen(true);
        return;
      }

      // Reply All -> check Safeguard immediately!
      const replyAllDraft: ComposeDraft = {
        mode: 'replyAll',
        threadId: thread.id,
        originalSenderEmail: recips.senderEmail,
        originalSenderName: recips.senderName,
        to: recips.to,
        cc: recips.cc,
        bcc: [],
        subject: `Re: ${cleanSubj}`,
        bodyHtml: '',
        bodyText: '',
        attachments: [],
        simulateAutoReply: true,
      };
      const risk = assessRecipientsRisk([...recips.to, ...recips.cc], settings.humor);
      if (risk.requiresSafeguard) {
        setSafeguardReq({
          source: 'reading-pane',
          draft: replyAllDraft,
          risk,
          senderEmail: recips.senderEmail,
          senderName: recips.senderName,
        });
      } else {
        setComposeDraft(replyAllDraft);
        setComposeOpen(true);
      }
    },
    [settings.humor, settings.userEmail],
  );

  const commitSendNow = useCallback(
    (draft: ComposeDraft, wasBoldReplyAll: boolean) => {
      const now = nowIso();
      const plain = (draft.bodyText || htmlToPlainText(draft.bodyHtml)).trim();
      const msg: EmailMessage = {
        id: uid('msg'),
        fromName: settings.userName || 'You',
        fromEmail: settings.userEmail || 'you@local.workspace',
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc.length > 0 ? draft.bcc : undefined,
        timestampIso: now,
        bodyText: plain,
        bodyHtml: draft.bodyHtml || undefined,
        isOutgoing: true,
      };

      const targetThreadId =
        draft.threadId && (draft.mode === 'reply' || draft.mode === 'replyAll' || draft.mode === 'draft')
          ? draft.threadId
          : uid('thread');

      setData((prev) => {
        const exists = prev.threads.find((t) => t.id === targetThreadId);
        let nextThreads: EmailThread[];
        if (exists) {
          nextThreads = prev.threads.map((t) =>
            t.id === targetThreadId
              ? {
                  ...t,
                  subject: draft.subject,
                  snippet: plain.replace(/\s+/g, ' ').slice(0, 140) || '(Empty message)',
                  folder: t.folder === 'drafts' ? 'sent' : t.folder,
                  unread: false,
                  attachments:
                    draft.attachments.length > 0
                      ? [...t.attachments, ...draft.attachments.filter((a) => !t.attachments.some((e) => e.name === a.name))]
                      : t.attachments,
                  messages: t.folder === 'drafts' ? [msg] : [...t.messages, msg],
                  updatedAt: now,
                }
              : t,
          );
        } else {
          const created: EmailThread = {
            id: targetThreadId,
            subject: draft.subject,
            snippet: plain.replace(/\s+/g, ' ').slice(0, 140) || '(Empty message)',
            folder: 'sent',
            category: 'team',
            labels: [],
            unread: false,
            starred: false,
            muted: false,
            attachments: draft.attachments,
            messages: [msg],
            updatedAt: now,
          };
          nextThreads = [created, ...prev.threads];
        }
        return { ...prev, threads: nextThreads, updatedAt: now };
      });

      showToast(
        wasBoldReplyAll ? 'Reply All sent' : `Message sent to ${draft.to[0] || 'recipients'}`,
        {
          level: 'success',
          quip: wasBoldReplyAll
            ? REPLYALL_TOASTS.boldReplyAll
            : 'Delivered instantaneously with zero SMTP drama.',
        },
      );

      // Optional witty auto-reply simulation (respects muted threads!)
      if (draft.simulateAutoReply) {
        const seed = Date.now();
        const timer = setTimeout(() => {
          autoReplyTimersRef.current.delete(timer);
          const replyMsg = buildWittyAutoReplyMessage(
            draft.subject,
            draft.to,
            settings.userEmail || 'you@local.workspace',
            seed,
          );
          let deliveredToInbox = false;
          setData((prev) => {
            const target = prev.threads.find((t) => t.id === targetThreadId);
            if (!target) return prev;
            const updatedTarget: EmailThread = {
              ...target,
              snippet: replyMsg.bodyText.replace(/\s+/g, ' ').slice(0, 140),
              folder: target.muted ? 'archive' : 'inbox',
              unread: !target.muted,
              messages: [...target.messages, replyMsg],
              updatedAt: replyMsg.timestampIso,
            };
            deliveredToInbox = !target.muted;
            const evaluated = evaluateInboxRules([updatedTarget], prev.rules);
            const finalTarget = evaluated.updatedThreads[0] ?? updatedTarget;
            return {
              ...prev,
              updatedAt: nowIso(),
              threads: prev.threads.map((t) => (t.id === targetThreadId ? finalTarget : t)),
            };
          });
          if (deliveredToInbox) {
            showToast(`New reply from ${replyMsg.fromName}`, {
              level: 'info',
              quip: 'Inbox Zero remains an aspirational lifestyle.',
            });
          }
        }, 1250);
        autoReplyTimersRef.current.add(timer);
      }
    },
    [setData, settings.userEmail, settings.userName, showToast],
  );

  const cancelPendingSend = useCallback(() => {
    const active = pendingSendRef.current;
    if (!active) return;
    clearTimeout(active.timerId);
    setPendingSend(null);
    setComposeDraft(active.draft);
    setComposeOpen(true);
    showToast('Send undone — draft reopened', {
      level: 'info',
      quip: REPLYALL_TOASTS.undoneSend,
    });
  }, [showToast]);

  const queueUndoableSend = useCallback(
    (draft: ComposeDraft, wasBoldReplyAll: boolean) => {
      // If another send was somehow still queued, flush it first
      if (pendingSendRef.current) {
        clearTimeout(pendingSendRef.current.timerId);
        commitSendNow(pendingSendRef.current.draft, pendingSendRef.current.wasBoldReplyAll);
      }

      setComposeOpen(false);
      const sendId = uid('send');
      const delayMs = 5000;
      const timerId = setTimeout(() => {
        setPendingSend((curr) => (curr?.id === sendId ? null : curr));
        commitSendNow(draft, wasBoldReplyAll);
      }, delayMs);

      setPendingSend({
        id: sendId,
        draft,
        wasBoldReplyAll,
        expiresAt: Date.now() + delayMs,
        timerId,
      });

      showToast(`Sending "${draft.subject}" in 5s…`, {
        level: 'info',
        quip: wasBoldReplyAll
          ? 'Last 5 seconds to reconsider alerting 1,412 coworkers.'
          : 'Press Undo (or Z) to recall cleanly.',
        actionLabel: 'Undo',
        durationMs: 5100,
        onAction: () => {
          cancelPendingSend();
        },
      });
    },
    [cancelPendingSend, commitSendNow, showToast],
  );

  const handleAttemptSendFromCompose = useCallback(
    (draft: ComposeDraft) => {
      const allRecips = [...draft.to, ...draft.cc, ...draft.bcc];
      const risk = assessRecipientsRisk(allRecips, settings.humor);
      if (risk.requiresSafeguard && !draft.safeguardConfirmed) {
        setSafeguardReq({
          source: 'compose',
          draft,
          risk,
          senderEmail: draft.originalSenderEmail || draft.to[0] || '',
          senderName: draft.originalSenderName || draft.to[0] || '',
        });
        return;
      }
      queueUndoableSend(draft, Boolean(draft.safeguardConfirmed && risk.requiresSafeguard));
    },
    [queueUndoableSend, settings.humor],
  );

  const handleSaveDraft = useCallback(
    (draft: ComposeDraft) => {
      const now = nowIso();
      const plain = (draft.bodyText || htmlToPlainText(draft.bodyHtml)).trim();
      const msg: EmailMessage = {
        id: uid('msg'),
        fromName: settings.userName || 'You',
        fromEmail: settings.userEmail || 'you@local.workspace',
        to: draft.to,
        cc: draft.cc,
        bcc: draft.bcc.length > 0 ? draft.bcc : undefined,
        timestampIso: now,
        bodyText: plain,
        bodyHtml: draft.bodyHtml || undefined,
        isOutgoing: true,
      };
      const id = draft.mode === 'draft' && draft.threadId ? draft.threadId : uid('draft');
      setData((prev) => {
        const exists = prev.threads.some((t) => t.id === id);
        const draftThread: EmailThread = {
          id,
          subject: draft.subject || '(No Subject)',
          snippet: plain.replace(/\s+/g, ' ').slice(0, 140) || '(Empty draft)',
          folder: 'drafts',
          category: 'team',
          labels: [],
          unread: false,
          starred: false,
          muted: false,
          attachments: draft.attachments,
          messages: [msg],
          updatedAt: now,
        };
        return {
          ...prev,
          updatedAt: now,
          threads: exists
            ? prev.threads.map((t) => (t.id === id ? draftThread : t))
            : [draftThread, ...prev.threads],
        };
      });
      setComposeOpen(false);
      showToast('Saved to Drafts', {
        level: 'info',
        quip: REPLYALL_TOASTS.draftSaved,
      });
    },
    [setData, settings.userEmail, settings.userName, showToast],
  );

  // ---------------------------------------------------------------------------
  // Simulate Mail, Inbox Rules, .eml Import/Export, Cross-App Actions
  // ---------------------------------------------------------------------------

  const handleSimulateIncoming = useCallback(() => {
    const idx = simCounterRef.current++;
    const rawThread = buildSimulatedIncomingThread(
      idx,
      settings.userEmail || 'you@local.workspace',
      files,
    );
    let finalThread = rawThread;
    setData((prev) => {
      const evaluated = evaluateInboxRules([rawThread], prev.rules);
      finalThread = evaluated.updatedThreads[0] ?? rawThread;
      return {
        ...prev,
        updatedAt: nowIso(),
        threads: [finalThread, ...prev.threads],
      };
    });
    setActiveFolder('inbox');
    setActiveLabel(null);
    setSplitTab('all');
    setSelectedThreadId(finalThread.id);
    showToast(`Incoming: ${rawThread.subject}`, {
      level: 'info',
      quip: REPLYALL_TOASTS.simulatedMail,
    });
  }, [files, setData, settings.userEmail, showToast]);

  const handleRunRulesNow = useCallback(() => {
    let matchedCount = 0;
    let actionCount = 0;
    setData((prev) => {
      const result = evaluateInboxRules(prev.threads, prev.rules);
      matchedCount = result.matchedCount;
      actionCount = result.actions.length;
      return {
        ...prev,
        threads: result.updatedThreads,
        updatedAt: nowIso(),
      };
    });
    showToast(
      `Rules evaluated: ${matchedCount} thread(s) matched (${actionCount} action(s))`,
      {
        level: 'success',
        quip: 'Automated triage completed with zero passive-aggressive Slack pings.',
      },
    );
  }, [setData, showToast]);

  const handleExportEml = useCallback(
    (thread: EmailThread) => {
      const eml = serializeThreadToEml(thread);
      const safeName =
        thread.subject
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 48) || 'message';
      triggerDownloadText(eml, `${safeName}.eml`, 'message/rfc822;charset=utf-8');
      showToast(`Exported ${safeName}.eml`, { level: 'success' });
    },
    [showToast],
  );

  const handleImportEmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = parseEmlToThread(raw);
      setData((prev) => {
        const evaluated = evaluateInboxRules([parsed], prev.rules);
        const finalThread = evaluated.updatedThreads[0] ?? parsed;
        return {
          ...prev,
          threads: [finalThread, ...prev.threads],
          updatedAt: nowIso(),
        };
      });
      setActiveFolder('inbox');
      setActiveLabel(null);
      setSelectedThreadId(parsed.id);
      showToast(`Imported "${parsed.subject}" (.eml)`, { level: 'success' });
    } catch {
      showToast('Could not parse .eml file', { level: 'error' });
    }
  };

  const handleScheduleInOverbook = useCallback(
    (thread: EmailThread) => {
      const extracted = extractScheduleFromThread(thread, settings.userEmail);
      dispatchIntent({
        type: 'schedule-in-overbook',
        title: extracted.title,
        date: extracted.date,
        startMinutes: extracted.startMinutes,
        durationMinutes: extracted.durationMinutes,
        attendees: extracted.attendees,
        notes: extracted.notes,
      });
      showToast('Handed off to Overbook with extracted date & time', {
        level: 'success',
        quip: 'Hopefully Tuesday at 2 PM still has room for a fourth meeting.',
      });
    },
    [dispatchIntent, settings.userEmail, showToast],
  );

  const handleClipToNapkin = useCallback(
    (thread: EmailThread) => {
      dispatchIntent({
        type: 'clip-to-napkin',
        title: thread.subject,
        markdown: threadToMarkdown(thread),
        notebook: 'Meetings',
        tags: ['email', ...thread.labels.map((l) => l.toLowerCase().replace(/\s+/g, '-'))],
      });
      showToast('Clipped thread to Napkin', { level: 'success' });
    },
    [dispatchIntent, showToast],
  );

  const handleTurnIntoTypo = useCallback(
    (thread: EmailThread) => {
      dispatchIntent({
        type: 'open-in-typo',
        title: thread.subject,
        markdown: threadToMarkdown(thread),
      });
      showToast('Converted thread to Typo document', { level: 'success' });
    },
    [dispatchIntent, showToast],
  );

  const handleOpenAttachment = useCallback(
    (att: EmailAttachment) => {
      if (!att.fileId) {
        showToast(`Attachment "${att.name}" is metadata-only`, { level: 'info' });
        return;
      }
      const meta = files.find((f) => f.id === att.fileId);
      if (att.mimeType === 'application/pdf' || meta?.app === 'squint') {
        dispatchIntent({ type: 'open-in-squint', fileId: att.fileId });
      } else {
        dispatchIntent({
          type: 'open-file',
          fileId: att.fileId,
          targetApp: meta?.app,
        });
      }
    },
    [dispatchIntent, files, showToast],
  );

  const handleUndoLast = useCallback(() => {
    if (pendingSendRef.current) {
      cancelPendingSend();
      return;
    }
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const last = stack[stack.length - 1];
      setData((prev) => ({
        ...prev,
        threads: last.threads,
        updatedAt: nowIso(),
      }));
      showToast(`Undid "${last.label}"`, { level: 'info' });
      return stack.slice(0, -1);
    });
  }, [cancelPendingSend, setData, showToast]);

  const handleLoadSampleInbox = useCallback(async () => {
    await loadSampleForApp('replyall');
    await reload();
    setActiveFolder('inbox');
    setActiveLabel(null);
    setSplitTab('all');
  }, [loadSampleForApp, reload]);

  // ---------------------------------------------------------------------------
  // Cross-App Intents (`compose-email`, `run-macro`)
  // ---------------------------------------------------------------------------

  // Queue run-macro intents if workspace is still loading on cold mount
  const [pendingMacroScripts, setPendingMacroScripts] = useState<string[]>([]);

  const executeReplyAllMacro = useCallback(
    (script: string) => {
      const res = runMacroScript(script, { app: 'replyall' });
      if (!res.ok) return;

      for (const act of res.actions) {
        const payload = (act.payload ?? act) as Record<string, unknown>;
        if (act.type === 'replyall.runInboxRules') {
          handleRunRulesNow();
        } else if (act.type === 'replyall.compose') {
          openNewCompose({
            to: Array.isArray(payload.to) ? payload.to.map(String) : [],
            subject: typeof payload.subject === 'string' ? payload.subject : '',
            bodyText: typeof payload.body === 'string' ? payload.body : '',
          });
        } else if (act.type === 'replyall.addLabel' && typeof payload.label === 'string') {
          const targetId = typeof payload.threadId === 'string' ? payload.threadId : selectedThread?.id;
          if (targetId) toggleLabelOnThreads([targetId], payload.label);
        } else if (act.type === 'replyall.star') {
          const targetId = typeof payload.threadId === 'string' ? payload.threadId : selectedThread?.id;
          if (targetId) toggleStar(targetId);
        } else if (act.type === 'replyall.archive') {
          const targetId = typeof payload.threadId === 'string' ? payload.threadId : selectedThread?.id;
          if (targetId) archiveThreads([targetId]);
        } else if (act.type === 'replyall.markRead') {
          const targetId = typeof payload.threadId === 'string' ? payload.threadId : selectedThread?.id;
          if (targetId) toggleUnread([targetId], payload.read === false);
        } else if (act.type === 'replyall.mute') {
          const targetId = typeof payload.threadId === 'string' ? payload.threadId : selectedThread?.id;
          if (targetId) toggleMute([targetId]);
        }
      }
    },
    [
      archiveThreads,
      handleRunRulesNow,
      openNewCompose,
      selectedThread?.id,
      toggleLabelOnThreads,
      toggleMute,
      toggleStar,
      toggleUnread,
    ],
  );

  useEffect(() => {
    if (!workspace || pendingMacroScripts.length === 0) return;
    const batch = [...pendingMacroScripts];
    setPendingMacroScripts([]);
    for (const s of batch) executeReplyAllMacro(s);
  }, [executeReplyAllMacro, pendingMacroScripts, workspace]);

  useIntentConsumer('replyall', (intent) => {
    if (intent.type === 'compose-email') {
      const resolvedAttachments: EmailAttachment[] = [];
      for (const fileId of intent.attachmentFileIds ?? []) {
        const meta = files.find((f) => f.id === fileId);
        if (meta) {
          resolvedAttachments.push({
            name: meta.name,
            sizeBytes: meta.sizeBytes,
            mimeType: meta.mimeType,
            fileId: meta.id,
          });
        }
      }
      openNewCompose({
        to: intent.to ?? [],
        cc: intent.cc ?? [],
        subject: intent.subject ?? '',
        bodyHtml: intent.bodyHtml ?? '',
        bodyText: intent.bodyText ?? '',
        attachments: resolvedAttachments,
      });
      return;
    }

    if (intent.type === 'run-macro') {
      const script =
        intent.script ?? (intent.macroId ? getStarterMacroById(intent.macroId)?.script : undefined);
      if (!script) return;
      if (!workspace) {
        setPendingMacroScripts((prev) => [...prev, script]);
      } else {
        executeReplyAllMacro(script);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // Full Superhuman Keyboard Map (guarded with isEditableElement)
  // ---------------------------------------------------------------------------

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (composeOpen || safeguardReq || rulesOpen) return;

      if (e.key === 'Escape') {
        if (snoozePopoverOpen) {
          setSnoozePopoverOpen(false);
          return;
        }
        if (labelPopoverOpen) {
          setLabelPopoverOpen(false);
          return;
        }
        if (checkedIds.size > 0) {
          setCheckedIds(new Set());
          return;
        }
        if (searchQuery) {
          setSearchQuery('');
          return;
        }
        return;
      }

      if (isEditableElement(e.target)) return;

      const key = e.key;
      const lower = key.toLowerCase();

      if (key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (lower === 'c') {
        e.preventDefault();
        openNewCompose();
        return;
      }

      if (lower === 'z') {
        e.preventDefault();
        handleUndoLast();
        return;
      }

      if (lower === 'j' || lower === 'k') {
        if (visibleThreads.length === 0) return;
        e.preventDefault();
        const currIdx = visibleThreads.findIndex((t) => t.id === selectedThread?.id);
        const nextIdx =
          lower === 'j'
            ? Math.min(visibleThreads.length - 1, currIdx + 1)
            : Math.max(0, currIdx <= 0 ? 0 : currIdx - 1);
        const target = visibleThreads[nextIdx];
        if (target) {
          selectThread(target, true);
          threadRowRefs.current.get(target.id)?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }

      if (!selectedThread) return;

      const targetIds = checkedIds.size > 0 ? Array.from(checkedIds) : [selectedThread.id];

      if (key === 'Enter') {
        e.preventDefault();
        if (selectedThread.folder === 'drafts') {
          openDraftForEditing(selectedThread);
        } else {
          setExpandedMsgIds(new Set(selectedThread.messages.map((m) => m.id)));
        }
        return;
      }

      if (lower === 'x') {
        e.preventDefault();
        setCheckedIds((prev) => {
          const next = new Set(prev);
          if (next.has(selectedThread.id)) next.delete(selectedThread.id);
          else next.add(selectedThread.id);
          return next;
        });
        return;
      }

      if (lower === 'e') {
        e.preventDefault();
        archiveThreads(targetIds);
        return;
      }

      if (lower === 'h') {
        e.preventDefault();
        setSnoozePopoverOpen((v) => !v);
        return;
      }

      if (lower === 's') {
        e.preventDefault();
        toggleStar(selectedThread.id);
        return;
      }

      if (lower === 'u') {
        e.preventDefault();
        toggleUnread(targetIds);
        return;
      }

      if (lower === 'r') {
        e.preventDefault();
        startReply(selectedThread, 'reply');
        return;
      }

      if (lower === 'a') {
        e.preventDefault();
        startReply(selectedThread, 'replyAll');
        return;
      }

      if (lower === 'f') {
        e.preventDefault();
        startReply(selectedThread, 'forward');
        return;
      }

      if (lower === 'l') {
        e.preventDefault();
        setLabelPopoverOpen((v) => !v);
        return;
      }

      if (lower === 'm') {
        e.preventDefault();
        toggleMute(targetIds);
        return;
      }

      if (key === '#') {
        e.preventDefault();
        trashThreads(targetIds);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    archiveThreads,
    checkedIds,
    composeOpen,
    handleUndoLast,
    labelPopoverOpen,
    openDraftForEditing,
    openNewCompose,
    rulesOpen,
    safeguardReq,
    searchQuery,
    selectThread,
    selectedThread,
    snoozePopoverOpen,
    startReply,
    toggleMute,
    toggleStar,
    toggleUnread,
    trashThreads,
    visibleThreads,
  ]);

  // Derived reading-pane metadata
  const selectedRisk = useMemo(
    () =>
      selectedThread
        ? assessThreadRisk(selectedThread, settings.userEmail, settings.humor)
        : null,
    [selectedThread, settings.humor, settings.userEmail],
  );

  const activeRuleCount = rules.filter((r) => r.enabled).length;
  const inboxUnread = folderCounts.inbox.unread;
  const headerStatus =
    inboxUnread > 0 ? `${inboxUnread} unread` : threads.length > 0 ? 'Inbox Zero' : 'Blank Mailbox';

  const snoozePresets = useMemo(() => getSnoozePresets(), [snoozePopoverOpen]);

  const handleAddCustomLabel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLabelName.trim();
    if (!cleaned) return;
    if (!allLabels.some((l) => l.toLowerCase() === cleaned.toLowerCase())) {
      setCustomLabels((prev) => [...prev, cleaned]);
    }
    setActiveLabel(cleaned);
    setNewLabelName('');
    setCreatingLabel(false);
  };

  return (
    <div className="ra-app">
      <input
        ref={emlInputRef}
        type="file"
        accept=".eml,message/rfc822"
        style={{ display: 'none' }}
        onChange={(e) => void handleImportEmlFile(e)}
      />

      <AppHeader
        app="replyall"
        title="Mailbox"
        status={headerStatus}
        center={
          <div className="ra-header-search">
            <Search size={14} className="ra-header-search-icon" />
            <input
              ref={searchInputRef}
              type="text"
              className="ra-header-search-input"
              placeholder="Search mail, people, labels…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search mail"
            />
            {searchQuery ? (
              <button
                type="button"
                className="ra-header-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
              >
                <X size={13} />
              </button>
            ) : (
              <span className="br-kbd ra-header-search-kbd">/</span>
            )}
          </div>
        }
        actions={
          <>
            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-sm"
              onClick={() => setRulesOpen(true)}
              title="Inbox Rules Studio"
            >
              <Wand2 size={13} /> Rules
              {activeRuleCount > 0 && (
                <span className="br-tabular" style={{ opacity: 0.75 }}>
                  ({activeRuleCount})
                </span>
              )}
            </button>

            <button
              type="button"
              className="br-icon-btn"
              onClick={handleSimulateIncoming}
              title="Simulate Incoming Mail"
              aria-label="Simulate Incoming Mail"
            >
              <Zap size={15} />
            </button>

            <Popover
              align="right"
              width={220}
              trigger={
                <button type="button" className="br-btn br-btn-ghost br-btn-sm">
                  .eml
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
                      emlInputRef.current?.click();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Upload size={14} /> Import .eml…
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    disabled={!selectedThread}
                    onClick={() => {
                      close();
                      if (selectedThread) handleExportEml(selectedThread);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Download size={14} /> Export Thread (.eml)
                    </span>
                  </button>
                  <div className="br-menu-sep" />
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      handleSimulateIncoming();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Zap size={14} /> Simulate Incoming Mail
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void handleLoadSampleInbox();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Sparkles size={14} /> Load Sample Inbox
                    </span>
                  </button>
                </>
              )}
            </Popover>
          </>
        }
      />

      {loading && !workspace ? (
        <div className="br-loading-screen">
          <div className="br-spinner" />
          <span style={{ fontSize: 13 }}>Opening mailbox…</span>
        </div>
      ) : (
        <div className="ra-shell">
          {/* PANE 1: Left Mailboxes & Labels Rail */}
          <aside className="ra-rail" aria-label="Mailboxes and labels">
            <button
              type="button"
              className="br-btn br-btn-primary ra-compose-primary ra-rail-compose"
              onClick={() => openNewCompose()}
              title="Compose new message (c)"
            >
              <Plus size={15} /> Compose
            </button>

            <nav className="ra-rail-section" aria-label="Folders">
              {FOLDER_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = !activeLabel && activeFolder === item.id;
                const countInfo = folderCounts[item.id];
                const badgeNum =
                  item.id === 'inbox'
                    ? countInfo.unread || countInfo.total
                    : countInfo.total;
                const highlight = item.id === 'inbox' && countInfo.unread > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="ra-nav-item"
                    data-active={isActive}
                    onClick={() => {
                      setActiveLabel(null);
                      setActiveFolder(item.id);
                      setCheckedIds(new Set());
                    }}
                  >
                    <span className="ra-nav-item-left">
                      <Icon size={15} />
                      <span className="ra-nav-item-label">{item.label}</span>
                    </span>
                    {badgeNum > 0 && (
                      <span className="ra-nav-count" data-highlight={highlight}>
                        {badgeNum}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="ra-rail-section">
              <div className="ra-rail-heading">
                <span>Labels</span>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  style={{ width: 20, height: 20 }}
                  onClick={() => setCreatingLabel((v) => !v)}
                  title="Create custom label"
                  aria-label="Create custom label"
                >
                  <Plus size={12} />
                </button>
              </div>

              {creatingLabel && (
                <form className="ra-new-label-form" onSubmit={handleAddCustomLabel}>
                  <input
                    type="text"
                    className="br-input br-input-sm"
                    placeholder="New label…"
                    value={newLabelName}
                    onChange={(e) => setNewLabelName(e.target.value)}
                    autoFocus
                  />
                  <button type="submit" className="br-btn br-btn-primary br-btn-xs ra-compose-primary">
                    Add
                  </button>
                </form>
              )}

              {allLabels.map((lbl) => {
                const count = labelCounts[lbl] ?? 0;
                return (
                  <button
                    key={lbl}
                    type="button"
                    className="ra-nav-item"
                    data-active={activeLabel === lbl}
                    onClick={() => {
                      setActiveLabel(lbl);
                      setCheckedIds(new Set());
                    }}
                  >
                    <span className="ra-nav-item-left">
                      <span
                        className="ra-label-dot"
                        style={{ background: getLabelColor(lbl) }}
                      />
                      <span className="ra-nav-item-label">{lbl}</span>
                    </span>
                    {count > 0 && <span className="ra-nav-count">{count}</span>}
                  </button>
                );
              })}
            </div>

            <div className="ra-rail-footer">
              <button
                type="button"
                className="ra-nav-item"
                onClick={() => setRulesOpen(true)}
              >
                <span className="ra-nav-item-left">
                  <Wand2 size={14} />
                  <span>Inbox Rules</span>
                </span>
                <span className="ra-nav-count">{activeRuleCount}</span>
              </button>

              <button
                type="button"
                className="ra-nav-item"
                onClick={handleSimulateIncoming}
              >
                <span className="ra-nav-item-left">
                  <Zap size={14} />
                  <span>Simulate Incoming</span>
                </span>
              </button>

              <div style={{ display: 'flex', gap: 4, paddingTop: 2 }}>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  style={{ flex: 1 }}
                  onClick={() => emlInputRef.current?.click()}
                >
                  <Upload size={11} /> Import .eml
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-subtle br-btn-xs"
                  style={{ flex: 1 }}
                  disabled={!selectedThread}
                  onClick={() => selectedThread && handleExportEml(selectedThread)}
                >
                  <Download size={11} /> Export
                </button>
              </div>
            </div>
          </aside>

          {/* PANE 2: Center Thread List */}
          <section className="ra-list-pane" aria-label="Message threads">
            <div className="ra-list-header">
              <div className="ra-list-title-row">
                <div className="ra-list-title">
                  {activeLabel && (
                    <span
                      className="ra-label-dot"
                      style={{ background: getLabelColor(activeLabel) }}
                    />
                  )}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {activeLabel ?? FOLDER_ITEMS.find((f) => f.id === activeFolder)?.label}
                  </span>
                  <span className="ra-list-count">{visibleThreads.length}</span>
                </div>

                {undoStack.length > 0 && (
                  <button
                    type="button"
                    className="br-btn br-btn-ghost br-btn-xs"
                    onClick={handleUndoLast}
                    title="Undo last action (z)"
                  >
                    <RotateCcw size={12} /> Undo
                  </button>
                )}
              </div>

              {activeFolder === 'inbox' && !activeLabel && (
                <div className="ra-split-tabs" role="tablist" aria-label="Split Inbox">
                  {SPLIT_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={splitTab === tab.id}
                      className="ra-split-tab"
                      data-active={splitTab === tab.id}
                      onClick={() => setSplitTab(tab.id)}
                    >
                      <span>{tab.label}</span>
                      {splitTabCounts[tab.id] > 0 && (
                        <span className="ra-split-badge">{splitTabCounts[tab.id]}</span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              <div className="ra-filter-row">
                <div className="ra-filter-pills">
                  <button
                    type="button"
                    className="ra-filter-pill"
                    data-active={filterUnread}
                    onClick={() => setFilterUnread((v) => !v)}
                  >
                    Unread
                  </button>
                  <button
                    type="button"
                    className="ra-filter-pill"
                    data-active={filterHasAttachments}
                    onClick={() => setFilterHasAttachments((v) => !v)}
                  >
                    <Paperclip size={11} /> Attachments
                  </button>
                </div>

                {visibleThreads.length > 0 && (
                  <button
                    type="button"
                    className="br-btn br-btn-ghost br-btn-xs"
                    onClick={() => {
                      if (checkedIds.size === visibleThreads.length) {
                        setCheckedIds(new Set());
                      } else {
                        setCheckedIds(new Set(visibleThreads.map((t) => t.id)));
                      }
                    }}
                  >
                    {checkedIds.size === visibleThreads.length ? 'Clear' : 'Select all'}
                  </button>
                )}
              </div>
            </div>

            <div className="ra-thread-scroll" data-snooze-tick={snoozeTick}>
              {visibleThreads.length === 0 ? (
                <EmptyState
                  app="replyall"
                  title={
                    searchQuery
                      ? 'No matching messages'
                      : activeLabel
                        ? `No threads labeled "${activeLabel}"`
                        : activeFolder === 'inbox'
                          ? undefined
                          : `No messages in ${FOLDER_ITEMS.find((f) => f.id === activeFolder)?.label}`
                  }
                  subtitle={
                    searchQuery
                      ? `Nothing matched "${searchQuery}". Try another term or clear filters.`
                      : threads.length === 0
                        ? undefined
                        : settings.humor === 'full'
                          ? 'Enjoy these 14 seconds of calm before the next company-wide thread.'
                          : 'This folder is currently empty.'
                  }
                  actions={
                    <>
                      {searchQuery ? (
                        <button
                          type="button"
                          className="br-btn br-btn-subtle br-btn-sm"
                          onClick={() => {
                            setSearchQuery('');
                            setFilterUnread(false);
                            setFilterHasAttachments(false);
                          }}
                        >
                          Clear Filters
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="br-btn br-btn-primary br-btn-sm ra-compose-primary"
                            onClick={() => void handleLoadSampleInbox()}
                          >
                            <Sparkles size={13} /> Load Sample Inbox
                          </button>
                          <button
                            type="button"
                            className="br-btn br-btn-subtle br-btn-sm"
                            onClick={handleSimulateIncoming}
                          >
                            <Zap size={13} /> Simulate Mail
                          </button>
                        </>
                      )}
                    </>
                  }
                />
              ) : (
                visibleThreads.map((thread) => {
                  const latest = thread.messages[thread.messages.length - 1];
                  const firstSender = latest?.fromName || 'Unknown';
                  const isSelected = selectedThread?.id === thread.id;
                  const isChecked = checkedIds.has(thread.id);
                  const risk = assessThreadRisk(thread, settings.userEmail, settings.humor);

                  return (
                    <div
                      key={thread.id}
                      ref={(el) => {
                        if (el) threadRowRefs.current.set(thread.id, el);
                        else threadRowRefs.current.delete(thread.id);
                      }}
                      className="ra-thread-row"
                      data-selected={isSelected}
                      data-checked={isChecked}
                      data-unread={thread.unread}
                      onClick={() => {
                        if (thread.folder === 'drafts') {
                          selectThread(thread, false);
                        } else {
                          selectThread(thread, true);
                        }
                      }}
                      onDoubleClick={() => {
                        if (thread.folder === 'drafts') openDraftForEditing(thread);
                      }}
                    >
                      <div className="ra-thread-left-col">
                        <input
                          type="checkbox"
                          className="ra-row-checkbox"
                          checked={isChecked}
                          aria-label={`Select "${thread.subject}"`}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => {
                            setCheckedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(thread.id)) next.delete(thread.id);
                              else next.add(thread.id);
                              return next;
                            });
                          }}
                        />
                        {thread.unread && <span className="ra-unread-dot" aria-label="Unread" />}
                      </div>

                      <div className="ra-thread-main">
                        <div className="ra-thread-top">
                          <div className="ra-thread-sender-wrap">
                            <span className="ra-thread-sender">
                              {thread.folder === 'drafts' ? 'Draft' : firstSender}
                            </span>
                            {thread.messages.length > 1 && (
                              <span className="ra-msg-count">{thread.messages.length}</span>
                            )}
                          </div>
                          <div className="ra-thread-time-wrap">
                            <span className="ra-thread-time">
                              {formatShortDate(thread.updatedAt)}
                            </span>
                            <button
                              type="button"
                              className="ra-star-btn"
                              data-starred={thread.starred}
                              aria-label={thread.starred ? 'Unstar' : 'Star'}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleStar(thread.id);
                              }}
                            >
                              <Star
                                size={13}
                                fill={thread.starred ? 'currentColor' : 'none'}
                              />
                            </button>
                          </div>
                        </div>

                        <div className="ra-thread-subject">{thread.subject}</div>
                        <div className="ra-thread-snippet">{thread.snippet}</div>

                        <div className="ra-thread-tags">
                          {risk.requiresSafeguard && (
                            <span
                              className="ra-tag ra-tag-blast"
                              data-level={risk.level}
                              title={`Reply-All blast radius: ~${risk.estimatedRecipients.toLocaleString()} recipients (${risk.hrRiskPercent}% HR risk)`}
                            >
                              <AlertTriangle size={10} />
                              {risk.estimatedRecipients.toLocaleString()}
                            </span>
                          )}
                          {thread.folder === 'snoozed' && thread.snoozedUntilIso && (
                            <span className="ra-tag ra-tag-snooze">
                              <Clock size={10} />
                              {formatSnoozeLabel(thread.snoozedUntilIso)}
                            </span>
                          )}
                          {thread.muted && (
                            <span className="ra-tag ra-tag-muted">
                              <BellOff size={10} /> Muted
                            </span>
                          )}
                          {thread.attachments.length > 0 && (
                            <span className="ra-tag ra-tag-muted">
                              <Paperclip size={10} /> {thread.attachments.length}
                            </span>
                          )}
                          {thread.labels.slice(0, 2).map((lbl) => (
                            <span
                              key={lbl}
                              className="ra-tag ra-tag-label"
                              style={{ ['--tag-color' as string]: getLabelColor(lbl) }}
                            >
                              {lbl}
                            </span>
                          ))}
                          {thread.labels.length > 2 && (
                            <span className="ra-tag ra-tag-muted">
                              +{thread.labels.length - 2}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Floating Bulk Action Bar */}
            {checkedIds.size > 0 && (
              <div className="ra-bulk-bar" role="toolbar" aria-label="Bulk actions">
                <span className="ra-bulk-count">{checkedIds.size} selected</span>
                <button
                  type="button"
                  className="ra-bulk-btn"
                  onClick={() => archiveThreads(Array.from(checkedIds))}
                >
                  <Archive size={12} /> Archive
                </button>
                <button
                  type="button"
                  className="ra-bulk-btn"
                  onClick={() => toggleUnread(Array.from(checkedIds), false)}
                >
                  <MailOpen size={12} /> Read
                </button>
                <Popover
                  align="center"
                  width={200}
                  trigger={
                    <button type="button" className="ra-bulk-btn">
                      <Tag size={12} /> Label
                    </button>
                  }
                >
                  {(close) => (
                    <>
                      <div className="br-menu-label">Apply Label</div>
                      {allLabels.map((lbl) => (
                        <button
                          key={lbl}
                          type="button"
                          className="br-menu-item"
                          onClick={() => {
                            toggleLabelOnThreads(Array.from(checkedIds), lbl);
                            close();
                          }}
                        >
                          <span className="br-menu-item-left">
                            <span
                              className="ra-label-dot"
                              style={{ background: getLabelColor(lbl) }}
                            />
                            <span>{lbl}</span>
                          </span>
                        </button>
                      ))}
                    </>
                  )}
                </Popover>
                <button
                  type="button"
                  className="ra-bulk-btn"
                  onClick={() => toggleMute(Array.from(checkedIds))}
                >
                  <BellOff size={12} /> Mute
                </button>
                <button
                  type="button"
                  className="ra-bulk-btn ra-bulk-btn-danger"
                  onClick={() => trashThreads(Array.from(checkedIds))}
                >
                  <Trash2 size={12} /> Trash
                </button>
                <button
                  type="button"
                  className="ra-bulk-btn"
                  onClick={() => setCheckedIds(new Set())}
                  aria-label="Clear selection"
                >
                  <X size={12} />
                </button>
              </div>
            )}

            <div className="ra-list-kbd-footer">
              j/k move · x select · e archive · h snooze · s star · r reply · a all · c compose
            </div>
          </section>

          {/* PANE 3: Calm Reading Pane */}
          <main className="ra-reading-pane" aria-label="Message reading pane">
            {!selectedThread ? (
              <EmptyState
                app="replyall"
                title={threads.length === 0 ? undefined : 'Select a conversation'}
                subtitle={
                  threads.length === 0
                    ? undefined
                    : 'Choose a thread on the left or press C to compose a new message.'
                }
                actions={
                  <button
                    type="button"
                    className="br-btn br-btn-primary br-btn-sm ra-compose-primary"
                    onClick={() => openNewCompose()}
                  >
                    <Plus size={14} /> Compose Message
                  </button>
                }
              />
            ) : (
              <>
                <div className="ra-reading-toolbar">
                  <div className="ra-reading-toolbar-group">
                    {selectedThread.folder === 'drafts' ? (
                      <button
                        type="button"
                        className="br-btn br-btn-primary br-btn-sm ra-compose-primary"
                        onClick={() => openDraftForEditing(selectedThread)}
                      >
                        <FileEdit size={13} /> Resume Draft
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="br-btn br-btn-sm"
                          onClick={() => startReply(selectedThread, 'reply')}
                          title="Reply to sender (r)"
                        >
                          <Reply size={13} /> Reply
                        </button>
                        <button
                          type="button"
                          className={`br-btn br-btn-sm ${selectedRisk?.requiresSafeguard ? 'ra-reply-all-btn-warn' : ''}`}
                          onClick={() => startReply(selectedThread, 'replyAll')}
                          title="Reply All (a)"
                        >
                          <ReplyAllIcon size={13} /> Reply All
                          {selectedRisk?.requiresSafeguard && (
                            <span className="br-tabular" style={{ fontSize: 11, fontWeight: 700 }}>
                              · {selectedRisk.estimatedRecipients.toLocaleString()}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          className="br-btn br-btn-ghost br-btn-sm"
                          onClick={() => startReply(selectedThread, 'forward')}
                          title="Forward (f)"
                        >
                          <Forward size={13} /> Forward
                        </button>
                      </>
                    )}
                  </div>

                  <div className="ra-reading-toolbar-group">
                    <button
                      type="button"
                      className="br-btn br-btn-subtle br-btn-sm"
                      onClick={() => handleScheduleInOverbook(selectedThread)}
                      title="Extract date/time and schedule in Overbook"
                    >
                      <CalendarPlus size={13} /> Schedule
                    </button>

                    <button
                      type="button"
                      className="br-icon-btn"
                      onClick={() => handleClipToNapkin(selectedThread)}
                      title="Clip to Napkin"
                      aria-label="Clip to Napkin"
                    >
                      <StickyNote size={15} />
                    </button>

                    <button
                      type="button"
                      className="br-icon-btn"
                      onClick={() => handleTurnIntoTypo(selectedThread)}
                      title="Turn into Typo Document"
                      aria-label="Turn into Typo Document"
                    >
                      <FileText size={15} />
                    </button>

                    <span className="br-tool-sep" />

                    {/* Snooze Popover */}
                    <Popover
                      align="right"
                      width={246}
                      open={snoozePopoverOpen}
                      onOpenChange={setSnoozePopoverOpen}
                      trigger={
                        <button
                          type="button"
                          className="br-icon-btn"
                          data-active={selectedThread.folder === 'snoozed'}
                          title="Snooze (h)"
                          aria-label="Snooze thread"
                        >
                          <Clock size={15} />
                        </button>
                      }
                    >
                      {(close) => (
                        <>
                          <div className="br-menu-label">Snooze Until</div>
                          {snoozePresets.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              className="br-menu-item"
                              onClick={() => {
                                snoozeThreads(
                                  [selectedThread.id],
                                  preset.computeIso(),
                                  preset.label,
                                );
                                close();
                              }}
                            >
                              <span className="br-menu-item-left">
                                <Clock size={13} />
                                <span>{preset.label}</span>
                              </span>
                              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                {preset.hint}
                              </span>
                            </button>
                          ))}
                          <div className="br-menu-sep" />
                          <div className="ra-snooze-custom">
                            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                              CUSTOM DATE & TIME
                            </span>
                            <input
                              type="datetime-local"
                              className="br-input br-input-sm"
                              value={customSnoozeValue}
                              onChange={(e) => setCustomSnoozeValue(e.target.value)}
                            />
                            <button
                              type="button"
                              className="br-btn br-btn-primary br-btn-xs ra-compose-primary"
                              disabled={!customSnoozeValue}
                              onClick={() => {
                                const dt = new Date(customSnoozeValue);
                                if (!Number.isNaN(dt.getTime())) {
                                  snoozeThreads(
                                    [selectedThread.id],
                                    dt.toISOString(),
                                    dt.toLocaleString(),
                                  );
                                  close();
                                }
                              }}
                            >
                              Snooze Custom
                            </button>
                          </div>
                        </>
                      )}
                    </Popover>

                    <button
                      type="button"
                      className="br-icon-btn"
                      data-active={selectedThread.muted}
                      onClick={() => toggleMute([selectedThread.id])}
                      title={selectedThread.muted ? 'Unmute thread (m)' : 'Mute thread (m)'}
                      aria-label="Mute thread"
                    >
                      <BellOff size={15} />
                    </button>

                    <button
                      type="button"
                      className="br-icon-btn"
                      onClick={() => toggleUnread([selectedThread.id])}
                      title={selectedThread.unread ? 'Mark read (u)' : 'Mark unread (u)'}
                      aria-label="Toggle unread"
                    >
                      {selectedThread.unread ? <MailOpen size={15} /> : <Mail size={15} />}
                    </button>

                    {selectedThread.folder === 'archive' || selectedThread.folder === 'trash' ? (
                      <button
                        type="button"
                        className="br-icon-btn"
                        onClick={() => moveThreadsToInbox([selectedThread.id])}
                        title="Move to Inbox"
                        aria-label="Move to Inbox"
                      >
                        <Inbox size={15} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="br-icon-btn"
                        onClick={() => archiveThreads([selectedThread.id])}
                        title="Archive (e)"
                        aria-label="Archive"
                      >
                        <Archive size={15} />
                      </button>
                    )}

                    <button
                      type="button"
                      className="br-icon-btn"
                      onClick={() => handleExportEml(selectedThread)}
                      title="Export .eml"
                      aria-label="Export .eml"
                    >
                      <Download size={15} />
                    </button>

                    <button
                      type="button"
                      className="br-icon-btn"
                      onClick={() => trashThreads([selectedThread.id])}
                      title={
                        selectedThread.folder === 'trash'
                          ? 'Delete permanently (#)'
                          : 'Move to Trash (#)'
                      }
                      aria-label="Trash"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="ra-reading-scroll">
                  {/* Thread Title + Label Chips */}
                  <div className="ra-thread-head">
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                      <h1 className="ra-thread-head-subject">{selectedThread.subject}</h1>
                      <button
                        type="button"
                        className="ra-star-btn"
                        style={{ width: 28, height: 28 }}
                        data-starred={selectedThread.starred}
                        onClick={() => toggleStar(selectedThread.id)}
                        title="Star thread (s)"
                      >
                        <Star
                          size={16}
                          fill={selectedThread.starred ? 'currentColor' : 'none'}
                        />
                      </button>
                    </div>

                    <div className="ra-thread-head-labels">
                      {selectedThread.labels.map((lbl) => (
                        <span
                          key={lbl}
                          className="ra-tag ra-tag-label"
                          style={{
                            ['--tag-color' as string]: getLabelColor(lbl),
                            height: 22,
                            fontSize: 11.5,
                            padding: '0 6px 0 8px',
                          }}
                        >
                          <span>{lbl}</span>
                          <button
                            type="button"
                            className="ra-label-chip-remove"
                            onClick={() => toggleLabelOnThreads([selectedThread.id], lbl)}
                            aria-label={`Remove ${lbl}`}
                          >
                            <X size={11} />
                          </button>
                        </span>
                      ))}

                      <Popover
                        align="left"
                        width={210}
                        open={labelPopoverOpen}
                        onOpenChange={setLabelPopoverOpen}
                        trigger={
                          <button
                            type="button"
                            className="br-btn br-btn-ghost br-btn-xs"
                            title="Add or remove labels (l)"
                          >
                            <Tag size={12} /> + Label
                          </button>
                        }
                      >
                        {() => (
                          <>
                            <div className="br-menu-label">Toggle Labels</div>
                            {allLabels.map((lbl) => {
                              const has = selectedThread.labels.includes(lbl);
                              return (
                                <button
                                  key={lbl}
                                  type="button"
                                  className="br-menu-item"
                                  onClick={() => toggleLabelOnThreads([selectedThread.id], lbl)}
                                >
                                  <span className="br-menu-item-left">
                                    <span
                                      className="ra-label-dot"
                                      style={{ background: getLabelColor(lbl) }}
                                    />
                                    <span>{lbl}</span>
                                  </span>
                                  {has && <Check size={13} style={{ color: 'var(--app-replyall)' }} />}
                                </button>
                              );
                            })}
                          </>
                        )}
                      </Popover>
                    </div>
                  </div>

                  {/* Snoozed Banner with Wake Now */}
                  {selectedThread.folder === 'snoozed' && selectedThread.snoozedUntilIso && (
                    <div className="ra-banner ra-banner-warning">
                      <div className="ra-banner-left">
                        <Clock size={16} style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 1 }} />
                        <div>
                          <div className="ra-banner-title">
                            Snoozed · {formatSnoozeLabel(selectedThread.snoozedUntilIso)}
                          </div>
                          <div className="ra-banner-sub">
                            Will automatically return to your Inbox when due.
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="br-btn br-btn-sm"
                        onClick={() => wakeSnoozedThread(selectedThread.id)}
                      >
                        Wake Now
                      </button>
                    </div>
                  )}

                  {/* Inline Reply-All Caution Banner */}
                  {selectedRisk?.requiresSafeguard && (
                    <div
                      className={`ra-banner ${
                        selectedRisk.level === 'critical' || selectedRisk.level === 'high'
                          ? 'ra-banner-danger'
                          : 'ra-banner-warning'
                      }`}
                    >
                      <div className="ra-banner-left">
                        <ShieldAlert
                          size={17}
                          style={{
                            color:
                              selectedRisk.level === 'critical' || selectedRisk.level === 'high'
                                ? 'var(--danger)'
                                : 'var(--warning)',
                            flexShrink: 0,
                            marginTop: 1,
                          }}
                        />
                        <div>
                          <div className="ra-banner-title">
                            {settings.humor === 'full'
                              ? `Reply-All Safeguard Armed · ~${selectedRisk.estimatedRecipients.toLocaleString()} recipients · HR Risk ${selectedRisk.hrRiskPercent}%`
                              : `Large Thread · ~${selectedRisk.estimatedRecipients.toLocaleString()} recipients`}
                          </div>
                          <div className="ra-banner-sub">{selectedRisk.subline}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="br-btn br-btn-sm"
                        onClick={() => startReply(selectedThread, 'reply')}
                      >
                        Reply Privately
                      </button>
                    </div>
                  )}

                  {/* Chronological Collapsible Thread Messages */}
                  {selectedThread.messages.map((msg, idx) => {
                    const isLatest = idx === selectedThread.messages.length - 1;
                    const isExpanded = expandedMsgIds.has(msg.id) || selectedThread.messages.length === 1;
                    const dt = new Date(msg.timestampIso);
                    const timeStr = Number.isNaN(dt.getTime())
                      ? msg.timestampIso
                      : dt.toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                        });

                    return (
                      <article key={msg.id} className="ra-message-card">
                        <button
                          type="button"
                          className="ra-message-head"
                          onClick={() => {
                            if (selectedThread.messages.length === 1) return;
                            setExpandedMsgIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(msg.id)) next.delete(msg.id);
                              else next.add(msg.id);
                              return next;
                            });
                          }}
                        >
                          <div className="ra-message-sender-row">
                            <span
                              className="ra-avatar"
                              style={{ background: getAvatarHue(msg.fromEmail || msg.fromName) }}
                            >
                              {getInitials(msg.fromName, msg.fromEmail)}
                            </span>
                            <div className="ra-message-sender-meta">
                              <div className="ra-message-from">
                                <span className="ra-message-from-name">{msg.fromName}</span>
                                <span className="ra-message-from-email">&lt;{msg.fromEmail}&gt;</span>
                                {msg.isOutgoing && (
                                  <span className="br-pill br-pill-accent" style={{ height: 18, fontSize: 10.5 }}>
                                    Sent
                                  </span>
                                )}
                              </div>
                              {isExpanded ? (
                                <div className="ra-message-recipients">
                                  To: {msg.to.join(', ') || 'undisclosed'}
                                  {msg.cc.length > 0 ? ` · Cc: ${msg.cc.join(', ')}` : ''}
                                </div>
                              ) : (
                                <div className="ra-message-collapsed-preview">
                                  {msg.bodyText.replace(/\s+/g, ' ').trim()}
                                </div>
                              )}
                            </div>
                          </div>

                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                            <span className="ra-thread-time">{timeStr}</span>
                            {selectedThread.messages.length > 1 &&
                              (isExpanded ? (
                                <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                              ) : (
                                <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                              ))}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="ra-message-body" data-latest={isLatest}>
                            {msg.bodyHtml ? (
                              <div
                                className="ra-message-html"
                                dangerouslySetInnerHTML={{
                                  __html: sanitizeEmailHtml(msg.bodyHtml),
                                }}
                              />
                            ) : (
                              <div className="ra-message-plain">{msg.bodyText}</div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}

                  {/* Attachments Section (Live Hoard Links!) */}
                  {selectedThread.attachments.length > 0 && (
                    <div className="ra-attachments-section">
                      <div className="ra-attachments-title">
                        Attachments ({selectedThread.attachments.length})
                      </div>
                      <div className="ra-attachment-grid">
                        {selectedThread.attachments.map((att, idx) => {
                          const hoardMeta = att.fileId
                            ? files.find((f) => f.id === att.fileId)
                            : undefined;
                          const targetAppName = hoardMeta
                            ? APP_REGISTRY[hoardMeta.app].name
                            : att.mimeType === 'application/pdf'
                              ? 'Squint'
                              : null;

                          return (
                            <button
                              key={`${att.name}-${idx}`}
                              type="button"
                              className="ra-attachment-chip"
                              onClick={() => handleOpenAttachment(att)}
                              title={
                                targetAppName
                                  ? `Open in ${targetAppName}`
                                  : 'Attachment details'
                              }
                            >
                              <Paperclip size={13} style={{ color: 'var(--app-replyall)' }} />
                              <span style={{ fontWeight: 500 }}>{att.name}</span>
                              <span className="ra-attachment-size">
                                {formatBytes(att.sizeBytes)}
                              </span>
                              {att.fileId && (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    fontSize: 11,
                                    fontWeight: 600,
                                    color: 'var(--app-replyall)',
                                  }}
                                >
                                  {targetAppName ?? 'Open'} <ExternalLink size={11} />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Sticky Bottom Quick Reply Footer */}
                <div className="ra-reading-footer">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="br-btn br-btn-sm"
                      onClick={() => startReply(selectedThread, 'reply')}
                    >
                      <Reply size={13} /> Reply
                    </button>
                    <button
                      type="button"
                      className={`br-btn br-btn-sm ${selectedRisk?.requiresSafeguard ? 'ra-reply-all-btn-warn' : ''}`}
                      onClick={() => startReply(selectedThread, 'replyAll')}
                    >
                      <ReplyAllIcon size={13} /> Reply All
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-ghost br-btn-sm"
                      onClick={() => startReply(selectedThread, 'forward')}
                    >
                      <Forward size={13} /> Forward
                    </button>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="br-btn br-btn-ghost br-btn-xs"
                      onClick={() => handleClipToNapkin(selectedThread)}
                    >
                      <StickyNote size={12} /> Clip to Napkin
                    </button>
                    <button
                      type="button"
                      className="br-btn br-btn-ghost br-btn-xs"
                      onClick={() => handleTurnIntoTypo(selectedThread)}
                    >
                      <FileText size={12} /> Turn into Typo Doc
                    </button>
                  </div>
                </div>
              </>
            )}
          </main>
        </div>
      )}

      {/* 5-Second Undo Send Live Progress Pill */}
      {pendingSend && (
        <div className="ra-undo-send-bar" role="status" aria-live="polite">
          <div className="ra-undo-send-top">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                Sending in {Math.max(1, Math.ceil(undoSendRemainingMs / 1000))}s…
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--toast-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {pendingSend.draft.subject}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="ra-bulk-btn"
                onClick={cancelPendingSend}
              >
                <RotateCcw size={12} /> Undo
              </button>
              <button
                type="button"
                className="ra-bulk-btn"
                onClick={() => {
                  const active = pendingSendRef.current;
                  if (!active) return;
                  clearTimeout(active.timerId);
                  setPendingSend(null);
                  commitSendNow(active.draft, active.wasBoldReplyAll);
                }}
              >
                Send Now
              </button>
            </div>
          </div>
          <div className="ra-undo-send-progress">
            <div
              className="ra-undo-send-progress-fill"
              style={{ width: `${Math.min(100, Math.max(0, (undoSendRemainingMs / 5000) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {/* Rich Compose Studio */}
      <ComposeModal
        open={composeOpen}
        draft={composeDraft}
        contacts={contacts}
        snippets={snippets}
        signature={signature}
        humor={settings.humor}
        onClose={() => setComposeOpen(false)}
        onSaveDraft={handleSaveDraft}
        onAttemptSend={handleAttemptSendFromCompose}
      />

      {/* Dramatic Reply-All Safeguard Modal */}
      {safeguardReq && (
        <SafeguardModal
          open={Boolean(safeguardReq)}
          risk={safeguardReq.risk}
          senderEmail={safeguardReq.senderEmail}
          senderName={safeguardReq.senderName}
          allRecipients={[
            ...safeguardReq.draft.to,
            ...safeguardReq.draft.cc,
            ...safeguardReq.draft.bcc,
          ]}
          humor={settings.humor}
          onCancel={() => setSafeguardReq(null)}
          onReplySenderOnly={() => {
            const req = safeguardReq;
            setSafeguardReq(null);
            const wiseDraft: ComposeDraft = {
              ...req.draft,
              mode: 'reply',
              to: req.senderEmail ? [req.senderEmail] : req.draft.to.slice(0, 1),
              cc: [],
              bcc: [],
            };
            if (req.source === 'compose') {
              queueUndoableSend(wiseDraft, false);
              showToast('Switched to private reply', {
                level: 'success',
                quip: REPLYALL_TOASTS.wiseReply,
              });
            } else {
              setComposeDraft(wiseDraft);
              setComposeOpen(true);
              showToast('Switched to Reply Only to Sender', {
                level: 'success',
                quip: REPLYALL_TOASTS.wiseReply,
              });
            }
          }}
          onSendAnyway={() => {
            const req = safeguardReq;
            setSafeguardReq(null);
            if (req.source === 'compose') {
              queueUndoableSend({ ...req.draft, safeguardConfirmed: true }, true);
            } else {
              setComposeDraft({ ...req.draft, safeguardConfirmed: true });
              setComposeOpen(true);
            }
          }}
        />
      )}

      {/* Multi-Condition Inbox Rules Studio */}
      <RulesStudioModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        rules={rules}
        threads={threads}
        onChangeRules={(nextRules: MailRule[]) =>
          setData((prev) => ({ ...prev, rules: nextRules, updatedAt: nowIso() }))
        }
        onRunRulesNow={handleRunRulesNow}
      />
    </div>
  );
}
