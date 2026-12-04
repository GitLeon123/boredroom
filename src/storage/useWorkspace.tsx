import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_REGISTRY,
  applySettingsToDom,
  formatHashRoute,
  getIntentTargetApp,
  intentBus,
  loadSettings,
  parseHashRoute,
  saveSettings,
  triggerDownloadBytes,
  uid,
  type AppId,
  type CrossAppIntent,
  type FileMeta,
  type FolderRecord,
  type ToastLevel,
  type ToastPayload,
  type UserSettings,
  type WorkspaceRoute,
} from '@/core';
import { driveService, type DriveService, type StorageStats } from './drive';
import { buildBackupFilename, exportWorkspaceZip, importWorkspaceZip } from './backup';
import { buildBlankDocumentForApp, createSampleForApp, loadDemoWorkspace } from './seed';
import { workspaceSync } from './sync';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface ToastOptions {
  quip?: string;
  level?: ToastLevel;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export interface WorkspaceContextValue {
  drive: DriveService;
  ready: boolean;
  files: FileMeta[];
  folders: FolderRecord[];
  stats: StorageStats;
  route: WorkspaceRoute;
  settings: UserSettings;
  toast: ToastPayload | null;
  confettiTick: number;
  panicMode: boolean;
  installPrompt: BeforeInstallPromptEvent | null;
  isStandalonePwa: boolean;
  // Shell overlay state
  launcherOpen: boolean;
  setLauncherOpen: React.Dispatch<React.SetStateAction<boolean>>;
  paletteOpen: boolean;
  setPaletteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  settingsOpen: boolean;
  setSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  shortcutsOpen: boolean;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  quickCaptureOpen: boolean;
  setQuickCaptureOpen: React.Dispatch<React.SetStateAction<boolean>>;
  automationOpen: boolean;
  setAutomationOpen: React.Dispatch<React.SetStateAction<boolean>>;
  desktopModalOpen: boolean;
  setDesktopModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  // Actions
  refreshIndex: () => Promise<void>;
  navigate: (next: WorkspaceRoute) => void;
  goHome: () => void;
  openApp: (app: AppId, fileId?: string) => void;
  createBlankFile: (app: AppId, title?: string) => Promise<FileMeta>;
  updateSettings: (patch: Partial<UserSettings>) => void;
  showToast: (title: string, opts?: ToastOptions) => void;
  dismissToast: () => void;
  triggerConfetti: () => void;
  togglePanicMode: (force?: boolean) => void;
  dispatchIntent: (intent: CrossAppIntent, navigateToTarget?: boolean) => void;
  loadDemo: () => Promise<void>;
  loadSampleForApp: (app: AppId) => Promise<FileMeta | null>;
  clearWorkspace: () => Promise<void>;
  exportBackup: (fileIds?: string[]) => Promise<void>;
  importBackup: (bytes: Uint8Array | ArrayBuffer, mode?: 'replace' | 'merge') => Promise<number>;
  promptPwaInstall: () => Promise<boolean>;
}

const EMPTY_STATS: StorageStats = {
  totalBytes: 0,
  fileCount: 0,
  byApp: {
    typo: { bytes: 0, count: 0 },
    cellmate: { bytes: 0, count: 0 },
    slideways: { bytes: 0, count: 0 },
    replyall: { bytes: 0, count: 0 },
    overbook: { bytes: 0, count: 0 },
    napkin: { bytes: 0, count: 0 },
    redtape: { bytes: 0, count: 0 },
    hoard: { bytes: 0, count: 0 },
    squint: { bytes: 0, count: 0 },
  },
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [files, setFiles] = useState<FileMeta[]>([]);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [stats, setStats] = useState<StorageStats>(EMPTY_STATS);
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [route, setRoute] = useState<WorkspaceRoute>(() =>
    typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : { kind: 'home' },
  );

  const [toast, setToast] = useState<ToastPayload | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confettiTick, setConfettiTick] = useState(0);
  const [panicMode, setPanicMode] = useState(false);

  const [launcherOpen, setLauncherOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState(false);
  const [automationOpen, setAutomationOpen] = useState(false);
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalonePwa, setIsStandalonePwa] = useState(false);

  // Sync settings to DOM on boot and on every change
  useEffect(() => {
    applySettingsToDom(settings);
  }, [settings]);

  const refreshIndex = useCallback(async () => {
    const [nextFiles, nextFolders, nextStats] = await Promise.all([
      driveService.listFiles({ includeTrashed: true, includeHidden: true }),
      driveService.listFolders(),
      driveService.getStorageStats(),
    ]);
    setFiles(nextFiles);
    setFolders(nextFolders);
    setStats(nextStats);
  }, []);

  // Initialize IndexedDB & cross-tab sync
  useEffect(() => {
    let mounted = true;
    void driveService.init().then(async () => {
      if (!mounted) return;
      await refreshIndex();
      if (mounted) setReady(true);
    });

    const unsubSync = workspaceSync.subscribe((msg) => {
      if (msg.kind === 'settings-updated') {
        const next = loadSettings();
        setSettings(next);
        applySettingsToDom(next);
      } else {
        void refreshIndex();
      }
    });

    return () => {
      mounted = false;
      unsubSync();
    };
  }, [refreshIndex]);

  // Listen for hash changes & #redtape= deep links
  useEffect(() => {
    const handleHashChange = () => {
      const parsed = parseHashRoute(window.location.hash);
      setRoute(parsed);
      setLauncherOpen(false);
      if (parsed.kind === 'app' && parsed.app === 'redtape' && parsed.subParam) {
        intentBus.dispatch({ type: 'load-redtape-hash', encodedPayload: parsed.subParam }, 'redtape');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    // Check initial deep link on mount
    const initial = parseHashRoute(window.location.hash);
    if (initial.kind === 'app' && initial.app === 'redtape' && initial.subParam) {
      intentBus.dispatch({ type: 'load-redtape-hash', encodedPayload: initial.subParam }, 'redtape');
    }
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Capture PWA beforeinstallprompt & standalone display mode
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((navigator as { standalone?: boolean }).standalone);
    setIsStandalonePwa(standalone);

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setIsStandalonePwa(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Document title reflects current app
  useEffect(() => {
    if (route.kind === 'home') {
      document.title = 'Boredroom';
    } else {
      const meta = APP_REGISTRY[route.app];
      document.title = `${meta.name} — Boredroom`;
    }
  }, [route]);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (title: string, opts?: ToastOptions) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      const next: ToastPayload = {
        id: uid('toast'),
        title,
        quip: settings.humor === 'full' ? opts?.quip : undefined,
        level: opts?.level ?? 'info',
        actionLabel: opts?.actionLabel,
        onAction: opts?.onAction,
        durationMs: opts?.durationMs ?? (opts?.actionLabel ? 5200 : 3000),
      };
      setToast(next);
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, next.durationMs);
    },
    [settings.humor],
  );

  const navigate = useCallback((next: WorkspaceRoute) => {
    const hash = formatHashRoute(next);
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    }
    setRoute(next);
    setLauncherOpen(false);
  }, []);

  const goHome = useCallback(() => {
    navigate({ kind: 'home' });
  }, [navigate]);

  const openApp = useCallback(
    (app: AppId, fileId?: string) => {
      navigate({ kind: 'app', app, fileId });
    },
    [navigate],
  );

  const createBlankFile = useCallback(
    async (app: AppId, title?: string): Promise<FileMeta> => {
      const blankTitle = title ?? APP_REGISTRY[app].blankTitle;
      const doc = buildBlankDocumentForApp(app, blankTitle);
      const meta = await driveService.createDocumentFile(app, blankTitle, doc);
      await refreshIndex();
      navigate({ kind: 'app', app, fileId: meta.id });
      showToast(`Created ${blankTitle}`, { level: 'success' });
      return meta;
    },
    [navigate, refreshIndex, showToast],
  );

  const updateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      applySettingsToDom(next);
      workspaceSync.broadcast('settings-updated');
      return next;
    });
  }, []);

  const triggerConfetti = useCallback(() => {
    setConfettiTick((t) => t + 1);
  }, []);

  const togglePanicMode = useCallback((force?: boolean) => {
    setPanicMode((prev) => (typeof force === 'boolean' ? force : !prev));
  }, []);

  const dispatchIntent = useCallback(
    (intent: CrossAppIntent, navigateToTarget = true) => {
      const target = getIntentTargetApp(intent);
      if (intent.type === 'open-file') {
        const meta = files.find((f) => f.id === intent.fileId);
        const resolvedApp = intent.targetApp ?? meta?.app;
        if (resolvedApp) {
          intentBus.dispatch(intent, resolvedApp);
          if (navigateToTarget) {
            navigate({ kind: 'app', app: resolvedApp, fileId: intent.fileId });
          }
        }
        return;
      }

      if (intent.type === 'open-in-squint') {
        intentBus.dispatch(intent, 'squint');
        if (navigateToTarget) {
          navigate({ kind: 'app', app: 'squint', fileId: intent.fileId });
        }
        return;
      }

      if (target) {
        intentBus.dispatch(intent, target);
        if (navigateToTarget) {
          navigate({ kind: 'app', app: target });
        }
      } else {
        intentBus.dispatch(intent);
      }
    },
    [files, navigate],
  );

  const loadDemo = useCallback(async () => {
    const created = await loadDemoWorkspace(driveService);
    await refreshIndex();
    showToast(`Loaded ${created.length} sample files across Boredroom`, {
      level: 'success',
      quip: 'Tuesday at 2:00 PM has been thoughtfully triple-booked for you.',
    });
  }, [refreshIndex, showToast]);

  const loadSampleForApp = useCallback(
    async (app: AppId): Promise<FileMeta | null> => {
      const meta = await createSampleForApp(driveService, app);
      await refreshIndex();
      if (meta) {
        navigate({ kind: 'app', app, fileId: meta.id });
        showToast(`Loaded ${APP_REGISTRY[app].name} sample`, {
          level: 'success',
          quip: 'Pre-populated with Q4 corporate authenticity.',
        });
      }
      return meta;
    },
    [navigate, refreshIndex, showToast],
  );

  const clearWorkspace = useCallback(async () => {
    await driveService.clearAll();
    await refreshIndex();
    goHome();
    showToast('Workspace reset to blank', {
      level: 'info',
      quip: 'A pristine void of limitless synergy.',
    });
  }, [goHome, refreshIndex, showToast]);

  const exportBackup = useCallback(
    async (fileIds?: string[]) => {
      const bytes = await exportWorkspaceZip(driveService, fileIds);
      triggerDownloadBytes(bytes, buildBackupFilename(), 'application/zip');
      showToast('Workspace backup exported (.zip)', {
        level: 'success',
        quip: 'Safe from coffee spills and rogue browser clears.',
      });
    },
    [showToast],
  );

  const importBackup = useCallback(
    async (bytes: Uint8Array | ArrayBuffer, mode: 'replace' | 'merge' = 'replace'): Promise<number> => {
      const summary = await importWorkspaceZip(driveService, bytes, mode);
      await refreshIndex();
      showToast(`Imported ${summary.importedCount} file(s)`, {
        level: 'success',
        quip: 'Unpacked locally with zero cloud waiting rooms.',
      });
      return summary.importedCount;
    },
    [refreshIndex, showToast],
  );

  const promptPwaInstall = useCallback(async (): Promise<boolean> => {
    if (!installPrompt) return false;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setInstallPrompt(null);
      showToast('Boredroom installed for offline use', { level: 'success' });
      return true;
    }
    return false;
  }, [installPrompt, showToast]);

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      drive: driveService,
      ready,
      files,
      folders,
      stats,
      route,
      settings,
      toast,
      confettiTick,
      panicMode,
      installPrompt,
      isStandalonePwa,
      launcherOpen,
      setLauncherOpen,
      paletteOpen,
      setPaletteOpen,
      settingsOpen,
      setSettingsOpen,
      shortcutsOpen,
      setShortcutsOpen,
      quickCaptureOpen,
      setQuickCaptureOpen,
      automationOpen,
      setAutomationOpen,
      desktopModalOpen,
      setDesktopModalOpen,
      refreshIndex,
      navigate,
      goHome,
      openApp,
      createBlankFile,
      updateSettings,
      showToast,
      dismissToast,
      triggerConfetti,
      togglePanicMode,
      dispatchIntent,
      loadDemo,
      loadSampleForApp,
      clearWorkspace,
      exportBackup,
      importBackup,
      promptPwaInstall,
    }),
    [
      ready,
      files,
      folders,
      stats,
      route,
      settings,
      toast,
      confettiTick,
      panicMode,
      installPrompt,
      isStandalonePwa,
      launcherOpen,
      paletteOpen,
      settingsOpen,
      shortcutsOpen,
      quickCaptureOpen,
      automationOpen,
      desktopModalOpen,
      refreshIndex,
      navigate,
      goHome,
      openApp,
      createBlankFile,
      updateSettings,
      showToast,
      dismissToast,
      triggerConfetti,
      togglePanicMode,
      dispatchIntent,
      loadDemo,
      loadSampleForApp,
      clearWorkspace,
      exportBackup,
      importBackup,
      promptPwaInstall,
    ],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a <WorkspaceProvider>');
  }
  return ctx;
}

export function useSettings() {
  const { settings, updateSettings } = useWorkspace();
  return { settings, updateSettings };
}

export function useIntentConsumer(app: AppId, handler: (intent: CrossAppIntent) => void): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    return intentBus.subscribe(app, (intent) => {
      handlerRef.current(intent);
    });
  }, [app]);
}

export interface UseAppDocumentResult<T> {
  data: T | null;
  loading: boolean;
  saving: boolean;
  lastSavedAt: string | null;
  setData: (next: T | ((prev: T) => T)) => void;
  flush: () => void;
  reload: () => Promise<void>;
}

export function useAppDocument<T>(fileId: string | null | undefined, debounceMs = 350): UseAppDocumentResult<T> {
  const { drive, refreshIndex, settings } = useWorkspace();
  const normalizedFileId = fileId ?? null;

  const [docState, setDocState] = useState<{ fileId: string | null; data: T | null }>({
    fileId: null,
    data: null,
  });
  const [loading, setLoading] = useState<boolean>(Boolean(normalizedFileId));
  const [savingState, setSavingState] = useState<{ fileId: string | null; saving: boolean }>({
    fileId: null,
    saving: false,
  });
  const [lastSaved, setLastSaved] = useState<{ fileId: string | null; at: string | null }>({
    fileId: null,
    at: null,
  });

  const activeFileIdRef = useRef<string | null>(normalizedFileId);
  activeFileIdRef.current = normalizedFileId;

  const debounceMsRef = useRef<number>(debounceMs);
  debounceMsRef.current = debounceMs;

  const autosaveEnabledRef = useRef<boolean>(settings.autosaveEnabled);
  autosaveEnabledRef.current = settings.autosaveEnabled;

  // Synchronous mirror of loaded document state so rapid setData(fn) updates compose cleanly
  // and writes against a mismatched/unloaded fileId are rejected before touching storage.
  const docStateRef = useRef<{ fileId: string | null; data: T | null }>({
    fileId: null,
    data: null,
  });

  // Monotonically increasing request token to ignore stale async getDocument resolutions.
  const loadRequestSeqRef = useRef(0);

  // Explicitly bind pending debounced saves and in-flight writes to their target fileId.
  const pendingSaveRef = useRef<{
    fileId: string;
    payload: T;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const inFlightCountsRef = useRef<Map<string, number>>(new Map());
  const inFlightPromisesRef = useRef<Map<string, Promise<void>>>(new Map());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const syncSavingState = useCallback(() => {
    if (!mountedRef.current) return;
    const activeId = activeFileIdRef.current;
    if (!activeId) {
      setSavingState((prev) => (prev.fileId === null && !prev.saving ? prev : { fileId: null, saving: false }));
      return;
    }
    const isSaving =
      pendingSaveRef.current?.fileId === activeId || (inFlightCountsRef.current.get(activeId) ?? 0) > 0;
    setSavingState((prev) =>
      prev.fileId === activeId && prev.saving === isSaving ? prev : { fileId: activeId, saving: isSaving },
    );
  }, []);

  const persistNow = useCallback(
    (targetId: string, payload: T): Promise<void> => {
      const prevCount = inFlightCountsRef.current.get(targetId) ?? 0;
      inFlightCountsRef.current.set(targetId, prevCount + 1);
      syncSavingState();

      const prevChain = inFlightPromisesRef.current.get(targetId) ?? Promise.resolve();
      const run = async () => {
        try {
          const updated = await drive.saveDocument(targetId, payload);
          if (updated) {
            if (mountedRef.current && activeFileIdRef.current === targetId) {
              setLastSaved({ fileId: targetId, at: updated.updatedAt });
            }
            await refreshIndex();
          }
        } catch (err) {
          console.error('[useAppDocument] Failed to save document:', targetId, err);
        } finally {
          const nextCount = (inFlightCountsRef.current.get(targetId) ?? 1) - 1;
          if (nextCount <= 0) {
            inFlightCountsRef.current.delete(targetId);
          } else {
            inFlightCountsRef.current.set(targetId, nextCount);
          }
          if (inFlightPromisesRef.current.get(targetId) === task) {
            inFlightPromisesRef.current.delete(targetId);
          }
          syncSavingState();
        }
      };

      const task = prevChain.then(run);
      inFlightPromisesRef.current.set(targetId, task);
      return task;
    },
    [drive, refreshIndex, syncSavingState],
  );

  const flushPendingSave = useCallback(
    (onlyFileId?: string) => {
      const pending = pendingSaveRef.current;
      if (!pending) return;
      if (onlyFileId !== undefined && pending.fileId !== onlyFileId) return;
      clearTimeout(pending.timer);
      pendingSaveRef.current = null;
      void persistNow(pending.fileId, pending.payload);
    },
    [persistNow],
  );

  const scheduleSave = useCallback(
    (targetId: string, payload: T) => {
      if (pendingSaveRef.current) {
        if (pendingSaveRef.current.fileId !== targetId) {
          // Flush the previous file's pending write to its own fileId before replacing.
          flushPendingSave(pendingSaveRef.current.fileId);
        } else {
          clearTimeout(pendingSaveRef.current.timer);
          pendingSaveRef.current = null;
        }
      }

      const timer = setTimeout(() => {
        if (pendingSaveRef.current?.timer === timer) {
          const toFlush = pendingSaveRef.current;
          pendingSaveRef.current = null;
          void persistNow(toFlush.fileId, toFlush.payload);
        }
      }, debounceMsRef.current);

      pendingSaveRef.current = { fileId: targetId, payload, timer };
      syncSavingState();
    },
    [flushPendingSave, persistNow, syncSavingState],
  );

  const loadDocument = useCallback(
    async (targetId: string | null, isCancelled?: () => boolean) => {
      const reqSeq = ++loadRequestSeqRef.current;

      if (!targetId) {
        docStateRef.current = { fileId: null, data: null };
        setDocState({ fileId: null, data: null });
        setLoading(false);
        syncSavingState();
        return;
      }

      setLoading(true);
      syncSavingState();

      try {
        // Ensure any in-flight flush for this exact fileId finishes before reading it back.
        const pendingWrite = inFlightPromisesRef.current.get(targetId);
        if (pendingWrite) {
          await pendingWrite;
        }

        if (
          !mountedRef.current ||
          isCancelled?.() ||
          loadRequestSeqRef.current !== reqSeq ||
          activeFileIdRef.current !== targetId
        ) {
          return;
        }

        const doc = await drive.getDocument<T>(targetId);

        if (
          !mountedRef.current ||
          isCancelled?.() ||
          loadRequestSeqRef.current !== reqSeq ||
          activeFileIdRef.current !== targetId
        ) {
          return;
        }

        docStateRef.current = { fileId: targetId, data: doc };
        setDocState({ fileId: targetId, data: doc });
      } catch (err) {
        console.error('[useAppDocument] Failed to load document:', targetId, err);
        if (
          mountedRef.current &&
          !isCancelled?.() &&
          loadRequestSeqRef.current === reqSeq &&
          activeFileIdRef.current === targetId
        ) {
          docStateRef.current = { fileId: targetId, data: null };
          setDocState({ fileId: targetId, data: null });
        }
      } finally {
        if (
          mountedRef.current &&
          !isCancelled?.() &&
          loadRequestSeqRef.current === reqSeq &&
          activeFileIdRef.current === targetId
        ) {
          setLoading(false);
          syncSavingState();
        }
      }
    },
    [drive, syncSavingState],
  );

  useEffect(() => {
    let cancelled = false;
    // Flush any pending save left over from a previous fileId before loading the next file.
    if (pendingSaveRef.current && pendingSaveRef.current.fileId !== normalizedFileId) {
      flushPendingSave(pendingSaveRef.current.fileId);
    }
    void loadDocument(normalizedFileId, () => cancelled);

    return () => {
      cancelled = true;
      // Flush pending debounced writes for this fileId on file switch or unmount.
      if (normalizedFileId) {
        flushPendingSave(normalizedFileId);
      }
    };
  }, [normalizedFileId, loadDocument, flushPendingSave]);

  const reload = useCallback(async () => {
    const targetId = activeFileIdRef.current;
    // Discard obsolete debounced edits for the same file before pulling authoritative storage state
    // (e.g. version restore or cross-tab sync), while flushing any unrelated file's pending write.
    if (pendingSaveRef.current) {
      if (pendingSaveRef.current.fileId === targetId) {
        clearTimeout(pendingSaveRef.current.timer);
        pendingSaveRef.current = null;
        syncSavingState();
      } else {
        flushPendingSave(pendingSaveRef.current.fileId);
      }
    }
    await loadDocument(targetId);
  }, [flushPendingSave, loadDocument, syncSavingState]);

  // Flush pending autosave on page hide / tab switch
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSave();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [flushPendingSave]);

  // Reload if another tab edited this exact fileId
  useEffect(() => {
    if (!normalizedFileId) return;
    return workspaceSync.subscribe((msg) => {
      if (msg.kind === 'doc-updated' && msg.fileId === normalizedFileId) {
        void reload();
      }
    });
  }, [normalizedFileId, reload]);

  const setData = useCallback(
    (next: T | ((prev: T) => T)) => {
      const targetFileId = activeFileIdRef.current;
      if (!targetFileId) return;

      // Guard against writing previous file's state under a newly selected fileId before it loads.
      if (docStateRef.current.fileId !== targetFileId) {
        return;
      }

      const prevData = docStateRef.current.data;
      const resolved =
        typeof next === 'function'
          ? prevData !== null
            ? (next as (p: T) => T)(prevData)
            : null
          : next;

      if (resolved === null) {
        return;
      }

      docStateRef.current = { fileId: targetFileId, data: resolved };
      setDocState({ fileId: targetFileId, data: resolved });

      if (autosaveEnabledRef.current) {
        scheduleSave(targetFileId, resolved);
      }
    },
    [scheduleSave],
  );

  const flush = useCallback(() => {
    flushPendingSave();
  }, [flushPendingSave]);

  const isCurrentDoc = normalizedFileId !== null && docState.fileId === normalizedFileId;
  const exposedData = isCurrentDoc ? docState.data : null;
  const exposedLoading = Boolean(normalizedFileId) && (loading || docState.fileId !== normalizedFileId);
  const exposedSaving =
    normalizedFileId !== null && savingState.fileId === normalizedFileId && savingState.saving;
  const exposedLastSavedAt =
    normalizedFileId !== null && lastSaved.fileId === normalizedFileId ? lastSaved.at : null;

  return {
    data: exposedData,
    loading: exposedLoading,
    saving: exposedSaving,
    lastSavedAt: exposedLastSavedAt,
    setData,
    flush,
    reload,
  };
}
