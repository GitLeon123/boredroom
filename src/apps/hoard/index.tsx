import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Download,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  List,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  APP_REGISTRY,
  QUICK_CREATE_APPS,
  cleanDisplayName,
  formatHashRoute,
  humanKindLabel,
  isEditableElement,
  normalizeFolderPath,
  openHashInNewTab,
  pickTone,
  type AppId,
  type FileMeta,
} from '@/core';
import {
  AppHeader,
  AppIcon,
  EmptyState,
  Modal,
  Popover,
  SegmentedControl,
  VersionHistoryDrawer,
} from '@/components';
import { useWorkspace } from '@/storage';
import { FolderSidebar } from './components/FolderSidebar';
import { FileBrowserViews } from './components/FileBrowserViews';
import { ContextMenu, type ContextMenuState } from './components/ContextMenu';
import { FileInspector } from './components/FileInspector';
import { QuickLookModal } from './components/QuickLookModal';
import {
  HOARD_TYPE_FILTERS,
  buildFolderTree,
  downloadSingleFile,
  flattenFolderTree,
  getBreadcrumbSegments,
  getLocationTitle,
  ingestUploadedFile,
  matchesTypeFilter,
  type HoardLocation,
  type HoardSortDir,
  type HoardSortKey,
  type HoardTypeFilter,
  type HoardViewMode,
} from './utils';
import './hoard.css';

interface PendingZipPrompt {
  fileName: string;
  bytes: Uint8Array;
}

export default function HoardApp() {
  const {
    drive,
    files,
    folders,
    stats,
    settings,
    refreshIndex,
    openApp,
    createBlankFile,
    showToast,
    loadDemo,
    exportBackup,
    importBackup,
  } = useWorkspace();

  // Navigation & view controls
  const [location, setLocation] = useState<HoardLocation>({ kind: 'all' });
  const [typeFilter, setTypeFilter] = useState<HoardTypeFilter>('all');
  const [sortKey, setSortKey] = useState<HoardSortKey>('updatedAt');
  const [sortDir, setSortDir] = useState<HoardSortDir>('desc');
  const [viewMode, setViewMode] = useState<HoardViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [contentMatchIds, setContentMatchIds] = useState<Set<string> | null>(null);

  // Selection, Inspector, Quick Look, Context Menu, Versions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const lastClickedIdRef = useRef<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [focusRenameTick, setFocusRenameTick] = useState(0);
  const [quickLookFileId, setQuickLookFileId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [versionsFileId, setVersionsFileId] = useState<string | null>(null);

  // Modals & Popovers
  const [moveModalIds, setMoveModalIds] = useState<string[] | null>(null);
  const [moveDestination, setMoveDestination] = useState('/');
  const [bulkTagOpen, setBulkTagOpen] = useState(false);
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [pendingZip, setPendingZip] = useState<PendingZipPrompt | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [creatingFolderSignal, setCreatingFolderSignal] = useState(0);
  const [crumbDropPath, setCrumbDropPath] = useState<string | null>(null);

  // Drag & Drop upload overlay
  const dragDepthRef = useRef(0);
  const [dragUploadActive, setDragUploadActive] = useState(false);

  // Hidden inputs & refs
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const visibleFiles = useMemo(
    () => files.filter((f) => !f.hidden && !f.trashed),
    [files],
  );
  const trashedFiles = useMemo(
    () => files.filter((f) => !f.hidden && f.trashed),
    [files],
  );

  // Full-text search across document contents via DriveService when typing search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setContentMatchIds(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void drive.searchFiles(q).then((matches) => {
        if (!cancelled) {
          setContentMatchIds(new Set(matches.map((m) => m.id)));
        }
      });
    }, 140);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [drive, searchQuery]);

  const folderTree = useMemo(
    () => buildFolderTree(folders, visibleFiles),
    [folders, visibleFiles],
  );
  const flatFolders = useMemo(() => flattenFolderTree(folderTree), [folderTree]);

  const sidebarCounts = useMemo(
    () => ({
      recents: Math.min(20, visibleFiles.length),
      all: visibleFiles.length,
      starred: visibleFiles.filter((f) => f.starred).length,
      trash: trashedFiles.length,
    }),
    [trashedFiles.length, visibleFiles],
  );

  // Filtered + sorted file list for current view
  const displayedFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let base: FileMeta[];

    if (location.kind === 'trash') {
      base = trashedFiles;
    } else if (q) {
      // Search across all non-trashed files
      base = visibleFiles.filter((f) => {
        if (contentMatchIds && contentMatchIds.has(f.id)) return true;
        const haystack = `${cleanDisplayName(f.name)} ${f.name} ${f.folderPath} ${humanKindLabel(f)} ${APP_REGISTRY[f.app].name} ${f.tags.join(' ')}`.toLowerCase();
        return haystack.includes(q);
      });
    } else {
      switch (location.kind) {
        case 'all':
          base = visibleFiles;
          break;
        case 'recents':
          base = [...visibleFiles]
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
            .slice(0, 20);
          break;
        case 'starred':
          base = visibleFiles.filter((f) => f.starred);
          break;
        case 'folder': {
          const target = normalizeFolderPath(location.path);
          base =
            target === '/'
              ? visibleFiles
              : visibleFiles.filter((f) => normalizeFolderPath(f.folderPath) === target);
          break;
        }
      }
    }

    if (location.kind === 'trash' && q) {
      base = base.filter((f) =>
        `${cleanDisplayName(f.name)} ${f.folderPath} ${f.tags.join(' ')}`.toLowerCase().includes(q),
      );
    }

    const typed = base.filter((f) => matchesTypeFilter(f, typeFilter));

    const sorted = [...typed].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case 'name':
          cmp = cleanDisplayName(a.name).localeCompare(cleanDisplayName(b.name));
          break;
        case 'kind':
          cmp = humanKindLabel(a).localeCompare(humanKindLabel(b));
          break;
        case 'size':
          cmp = a.sizeBytes - b.sizeBytes;
          break;
        case 'updatedAt':
          cmp = a.updatedAt.localeCompare(b.updatedAt);
          break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return sorted;
  }, [contentMatchIds, location, searchQuery, sortDir, sortKey, trashedFiles, typeFilter, visibleFiles]);

  const inspectedFile = useMemo(() => {
    const id = focusedId ?? (selectedIds.size === 1 ? Array.from(selectedIds)[0] : null);
    if (!id) return null;
    return files.find((f) => f.id === id) ?? null;
  }, [files, focusedId, selectedIds]);

  const quickLookFile = useMemo(
    () => (quickLookFileId ? files.find((f) => f.id === quickLookFileId) ?? null : null),
    [files, quickLookFileId],
  );

  // Clear selection when location changes
  const handleSelectLocation = useCallback((next: HoardLocation) => {
    setLocation(next);
    setSelectedIds(new Set());
    setFocusedId(null);
    lastClickedIdRef.current = null;
  }, []);

  // File actions
  const handleOpenFile = useCallback(
    (file: FileMeta) => {
      if (file.trashed || file.app === 'hoard') {
        setQuickLookFileId(file.id);
        return;
      }
      openApp(file.app, file.id);
    },
    [openApp],
  );

  const handleOpenNewTab = useCallback((file: FileMeta) => {
    if (file.app === 'hoard') return;
    openHashInNewTab(formatHashRoute({ kind: 'app', app: file.app, fileId: file.id }));
  }, []);

  const handleSelectFile = useCallback(
    (file: FileMeta, e: React.MouseEvent) => {
      setContextMenu(null);
      const isMeta = e.metaKey || e.ctrlKey;
      const isShift = e.shiftKey;

      if (isShift && lastClickedIdRef.current) {
        const startIdx = displayedFiles.findIndex((f) => f.id === lastClickedIdRef.current);
        const endIdx = displayedFiles.findIndex((f) => f.id === file.id);
        if (startIdx !== -1 && endIdx !== -1) {
          const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
          const rangeIds = displayedFiles.slice(lo, hi + 1).map((f) => f.id);
          setSelectedIds((prev) => {
            const next = isMeta ? new Set(prev) : new Set<string>();
            for (const id of rangeIds) next.add(id);
            return next;
          });
          setFocusedId(file.id);
          return;
        }
      }

      if (isMeta) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(file.id)) next.delete(file.id);
          else next.add(file.id);
          return next;
        });
        setFocusedId(file.id);
        lastClickedIdRef.current = file.id;
        return;
      }

      setSelectedIds(new Set([file.id]));
      setFocusedId(file.id);
      lastClickedIdRef.current = file.id;
    },
    [displayedFiles],
  );

  const handleToggleCheckbox = useCallback((fileId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
    setFocusedId(fileId);
    lastClickedIdRef.current = fileId;
  }, []);

  const handleSelectAllToggle = useCallback(() => {
    const allSelected =
      displayedFiles.length > 0 && displayedFiles.every((f) => selectedIds.has(f.id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(displayedFiles.map((f) => f.id)));
    }
  }, [displayedFiles, selectedIds]);

  const handleToggleStar = useCallback(
    async (file: FileMeta) => {
      await drive.toggleStar(file.id);
      await refreshIndex();
    },
    [drive, refreshIndex],
  );

  const handleRenameFile = useCallback(
    async (fileId: string, nextName: string) => {
      await drive.renameFile(fileId, nextName);
      await refreshIndex();
      showToast(`Renamed to ${nextName}`, { level: 'success' });
    },
    [drive, refreshIndex, showToast],
  );

  const handleMoveFiles = useCallback(
    async (fileIds: string[], targetFolder: string) => {
      const norm = normalizeFolderPath(targetFolder);
      for (const id of fileIds) {
        await drive.moveFile(id, norm);
      }
      await refreshIndex();
      showToast(
        `Moved ${fileIds.length} item${fileIds.length === 1 ? '' : 's'} to ${norm}`,
        { level: 'success' },
      );
    },
    [drive, refreshIndex, showToast],
  );

  const handleDuplicateFile = useCallback(
    async (file: FileMeta) => {
      const copy = await drive.duplicateFile(file.id);
      await refreshIndex();
      if (copy) {
        setSelectedIds(new Set([copy.id]));
        setFocusedId(copy.id);
        showToast(`Duplicated "${cleanDisplayName(file.name)}"`, { level: 'success' });
      }
    },
    [drive, refreshIndex, showToast],
  );

  const handleSaveSnapshot = useCallback(
    async (file: FileMeta) => {
      const snap = await drive.createSnapshot(file.id, 'Manual snapshot');
      await refreshIndex();
      if (snap) {
        showToast(`Saved snapshot for "${cleanDisplayName(file.name)}"`, {
          level: 'success',
          quip: 'Version history quietly judging every _FINAL_v3 folder on Earth.',
        });
      }
    },
    [drive, refreshIndex, showToast],
  );

  const handleSetTags = useCallback(
    async (fileId: string, tags: string[]) => {
      await drive.setTags(fileId, tags);
      await refreshIndex();
    },
    [drive, refreshIndex],
  );

  const handleTrashOrDelete = useCallback(
    async (file: FileMeta) => {
      if (file.trashed) {
        await drive.deletePermanently(file.id);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(file.id);
          return next;
        });
        if (focusedId === file.id) setFocusedId(null);
        await refreshIndex();
        showToast(`Permanently deleted "${cleanDisplayName(file.name)}"`, { level: 'info' });
        return;
      }
      await drive.setTrashed(file.id, true);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(file.id);
        return next;
      });
      await refreshIndex();
      showToast(`Moved "${cleanDisplayName(file.name)}" to Trash`, {
        level: 'info',
        actionLabel: 'Undo',
        onAction: () => {
          void drive.setTrashed(file.id, false).then(refreshIndex);
        },
      });
    },
    [drive, focusedId, refreshIndex, showToast],
  );

  const handleRestoreFile = useCallback(
    async (file: FileMeta) => {
      await drive.setTrashed(file.id, false);
      await refreshIndex();
      showToast(`Restored "${cleanDisplayName(file.name)}"`, { level: 'success' });
    },
    [drive, refreshIndex, showToast],
  );

  const handleDropFilesToTrash = useCallback(
    async (fileIds: string[]) => {
      for (const id of fileIds) {
        await drive.setTrashed(id, true);
      }
      setSelectedIds(new Set());
      await refreshIndex();
      showToast(`Moved ${fileIds.length} item${fileIds.length === 1 ? '' : 's'} to Trash`, {
        level: 'info',
        actionLabel: 'Undo',
        onAction: () => {
          void Promise.all(fileIds.map((id) => drive.setTrashed(id, false))).then(refreshIndex);
        },
      });
    },
    [drive, refreshIndex, showToast],
  );

  const handleEmptyTrash = useCallback(async () => {
    const count = await drive.emptyTrash();
    setSelectedIds(new Set());
    setFocusedId(null);
    await refreshIndex();
    showToast(`Emptied Trash (${count} item${count === 1 ? '' : 's'})`, {
      level: 'info',
      quip: 'Gone forever. Even Legal cannot subpoena it now.',
    });
  }, [drive, refreshIndex, showToast]);

  // Folder mutations
  const handleCreateFolder = useCallback(
    async (parentPath: string, name: string) => {
      const full = parentPath === '/' ? `/${name}` : `${parentPath}/${name}`;
      const rec = await drive.createFolder(full);
      await refreshIndex();
      setLocation({ kind: 'folder', path: rec.path });
      showToast(`Created folder ${rec.path}`, { level: 'success' });
    },
    [drive, refreshIndex, showToast],
  );

  const handleRenameFolder = useCallback(
    async (oldPath: string, newName: string) => {
      const idx = oldPath.lastIndexOf('/');
      const parent = idx <= 0 ? '' : oldPath.slice(0, idx);
      const nextPath = `${parent}/${newName}`;
      await drive.renameFolder(oldPath, nextPath);
      await refreshIndex();
      if (location.kind === 'folder' && location.path === oldPath) {
        setLocation({ kind: 'folder', path: normalizeFolderPath(nextPath) });
      }
      showToast(`Renamed folder to ${newName}`, { level: 'success' });
    },
    [drive, location, refreshIndex, showToast],
  );

  const handleDeleteFolder = useCallback(
    async (path: string) => {
      await drive.deleteFolder(path, true);
      await refreshIndex();
      if (
        location.kind === 'folder' &&
        (location.path === path || location.path.startsWith(`${path}/`))
      ) {
        setLocation({ kind: 'all' });
      }
      showToast(`Removed folder ${path} (files kept in parent)`, { level: 'info' });
    },
    [drive, location, refreshIndex, showToast],
  );

  // Smart Upload Pipeline
  const handleIngestFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const arr = Array.from(fileList);
      if (arr.length === 0) return;

      const explicitFolder = location.kind === 'folder' ? location.path : undefined;
      let createdCount = 0;
      let lastCreated: FileMeta | undefined;
      let lastApp: AppId | undefined;
      let zipQueued: PendingZipPrompt | null = null;

      for (const file of arr) {
        try {
          const res = await ingestUploadedFile(file, drive, explicitFolder);
          if (res.kind === 'zip' && res.zipBytes && res.zipFileName) {
            zipQueued = { fileName: res.zipFileName, bytes: res.zipBytes };
            continue;
          }
          createdCount += 1;
          if (res.meta) lastCreated = res.meta;
          if (res.targetApp) lastApp = res.targetApp;
        } catch (err) {
          showToast(`Failed to import ${file.name}`, {
            level: 'error',
            quip: err instanceof Error ? err.message : undefined,
          });
        }
      }

      if (createdCount > 0) {
        await refreshIndex();
        if (lastCreated) {
          setSelectedIds(new Set([lastCreated.id]));
          setFocusedId(lastCreated.id);
        }
        const canOpen = lastCreated && lastApp && lastApp !== 'hoard';
        showToast(
          createdCount === 1 && lastCreated
            ? `Imported "${cleanDisplayName(lastCreated.name)}"`
            : `Imported ${createdCount} files into Hoard`,
          {
            level: 'success',
            quip: 'Stored locally in IndexedDB with zero cloud waiting rooms.',
            actionLabel: canOpen ? `Open in ${APP_REGISTRY[lastApp!].name}` : undefined,
            onAction: canOpen ? () => openApp(lastApp!, lastCreated!.id) : undefined,
          },
        );
      }

      if (zipQueued) {
        setPendingZip(zipQueued);
      }
    },
    [drive, location, openApp, refreshIndex, showToast],
  );

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    const bytes = new Uint8Array(await picked.arrayBuffer());
    setPendingZip({ fileName: picked.name, bytes });
  };

  const handleConfirmZipImport = async (mode: 'merge' | 'replace') => {
    if (!pendingZip) return;
    setZipBusy(true);
    try {
      await importBackup(pendingZip.bytes, mode);
      setPendingZip(null);
      setSelectedIds(new Set());
    } catch (err) {
      showToast('Could not import ZIP archive', {
        level: 'error',
        quip: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setZipBusy(false);
    }
  };

  // Bulk Actions
  const selectedFileObjs = useMemo(
    () => displayedFiles.filter((f) => selectedIds.has(f.id)),
    [displayedFiles, selectedIds],
  );

  const handleBulkStar = async () => {
    const shouldStar = selectedFileObjs.some((f) => !f.starred);
    for (const f of selectedFileObjs) {
      if (f.starred !== shouldStar) {
        await drive.toggleStar(f.id);
      }
    }
    await refreshIndex();
    showToast(`${shouldStar ? 'Starred' : 'Unstarred'} ${selectedFileObjs.length} item(s)`, {
      level: 'success',
    });
  };

  const handleBulkDownloadZip = async () => {
    const ids = selectedFileObjs.map((f) => f.id);
    if (ids.length === 0) return;
    if (ids.length === 1) {
      await downloadSingleFile(selectedFileObjs[0], drive);
      return;
    }
    await exportBackup(ids);
  };

  const handleBulkTagApply = async () => {
    const newTags = bulkTagInput
      .split(',')
      .map((t) => t.replace(/^#+/, '').trim().toLowerCase())
      .filter(Boolean);
    setBulkTagOpen(false);
    setBulkTagInput('');
    if (newTags.length === 0) return;
    for (const f of selectedFileObjs) {
      await drive.setTags(f.id, [...f.tags, ...newTags]);
    }
    await refreshIndex();
    showToast(`Tagged ${selectedFileObjs.length} item(s)`, { level: 'success' });
  };

  const handleBulkTrashOrDelete = async () => {
    const ids = selectedFileObjs.map((f) => f.id);
    if (location.kind === 'trash') {
      for (const id of ids) {
        await drive.deletePermanently(id);
      }
      setSelectedIds(new Set());
      setFocusedId(null);
      await refreshIndex();
      showToast(`Permanently deleted ${ids.length} item(s)`, { level: 'info' });
    } else {
      await handleDropFilesToTrash(ids);
    }
  };

  const handleBulkRestore = async () => {
    const ids = selectedFileObjs.map((f) => f.id);
    for (const id of ids) {
      await drive.setTrashed(id, false);
    }
    setSelectedIds(new Set());
    await refreshIndex();
    showToast(`Restored ${ids.length} item(s)`, { level: 'success' });
  };

  // Sort handler
  const handleSortColumn = useCallback(
    (key: HoardSortKey) => {
      if (sortKey === key) {
        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortKey(key);
        setSortDir(key === 'name' || key === 'kind' ? 'asc' : 'desc');
      }
    },
    [sortKey],
  );

  // Full-window drag & drop handlers
  const handleWindowDragEnter = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragUploadActive(true);
  };

  const handleWindowDragOver = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleWindowDragLeave = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragUploadActive(false);
    }
  };

  const handleWindowDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragUploadActive(false);
    if (e.dataTransfer.files.length > 0) {
      void handleIngestFiles(e.dataTransfer.files);
    }
  };

  // Breadcrumb drop handler (move dragged files to ancestor folder)
  const handleCrumbDrop = async (e: React.DragEvent, targetPath: string) => {
    const raw = e.dataTransfer.getData('application/x-hoard-file-ids');
    setCrumbDropPath(null);
    if (!raw) return;
    e.preventDefault();
    try {
      const ids = JSON.parse(raw) as string[];
      if (Array.isArray(ids) && ids.length > 0) {
        await handleMoveFiles(ids, targetPath);
      }
    } catch {
      // ignore invalid drag payload
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (quickLookFileId || versionsFileId || moveModalIds || bulkTagOpen || pendingZip) return;

      const editable = isEditableElement(e.target);

      // `/` focuses Search
      if (!editable && !e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (editable) return;

      // Space -> Quick Look on focused/selected file
      if (e.key === ' ' && !e.metaKey && !e.ctrlKey) {
        const targetId =
          focusedId ?? (selectedIds.size > 0 ? Array.from(selectedIds)[0] : null);
        if (targetId) {
          e.preventDefault();
          setQuickLookFileId(targetId);
        }
        return;
      }

      // Cmd/Ctrl+A -> Select all
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(new Set(displayedFiles.map((f) => f.id)));
        return;
      }

      // Enter -> Open focused file
      if (e.key === 'Enter' && focusedId) {
        const file = displayedFiles.find((f) => f.id === focusedId);
        if (file) {
          e.preventDefault();
          handleOpenFile(file);
        }
        return;
      }

      // Arrow keys navigate displayed files
      if (
        (e.key === 'ArrowDown' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowLeft') &&
        displayedFiles.length > 0
      ) {
        e.preventDefault();
        const idx = focusedId ? displayedFiles.findIndex((f) => f.id === focusedId) : -1;
        const delta = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
        const nextIdx =
          idx === -1
            ? 0
            : Math.max(0, Math.min(displayedFiles.length - 1, idx + delta));
        const nextFile = displayedFiles[nextIdx];
        if (nextFile) {
          setFocusedId(nextFile.id);
          setSelectedIds(new Set([nextFile.id]));
          lastClickedIdRef.current = nextFile.id;
        }
        return;
      }

      // Delete / Backspace -> Trash selected
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.size > 0) {
        e.preventDefault();
        void handleBulkTrashOrDelete();
        return;
      }

      // Escape -> dismiss selection / inspector / search
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
        } else if (selectedIds.size > 0) {
          setSelectedIds(new Set());
        } else if (inspectorOpen) {
          setInspectorOpen(false);
        } else if (searchQuery) {
          setSearchQuery('');
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    bulkTagOpen,
    contextMenu,
    displayedFiles,
    focusedId,
    handleBulkTrashOrDelete,
    handleOpenFile,
    inspectorOpen,
    moveModalIds,
    pendingZip,
    quickLookFileId,
    searchQuery,
    selectedIds,
    versionsFileId,
  ]);

  const title = searchQuery.trim()
    ? `Search: "${searchQuery.trim()}"`
    : getLocationTitle(location);
  const statusText =
    displayedFiles.length > 0
      ? `${displayedFiles.length} item${displayedFiles.length === 1 ? '' : 's'}`
      : 'Local Drive';

  const breadcrumbs =
    location.kind === 'folder' ? getBreadcrumbSegments(location.path) : null;

  return (
    <div
      className="hrd-shell"
      onDragEnter={handleWindowDragEnter}
      onDragOver={handleWindowDragOver}
      onDragLeave={handleWindowDragLeave}
      onDrop={handleWindowDrop}
    >
      {/* Hidden File Inputs */}
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files) void handleIngestFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={restoreInputRef}
        type="file"
        accept=".zip,application/zip"
        style={{ display: 'none' }}
        onChange={(e) => void handleRestoreBackupFile(e)}
      />

      {/* Unified 48px Header */}
      <AppHeader
        app="hoard"
        title={title}
        status={statusText}
        center={
          <div className="hrd-header-center">
            <div className="hrd-search-box">
              <Search size={13} className="hrd-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="hrd-search-input"
                placeholder="Search drive…"
                value={searchQuery}
                aria-label="Search files"
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setSearchQuery('');
                    (e.target as HTMLInputElement).blur();
                  }
                }}
              />
              {searchQuery ? (
                <button
                  type="button"
                  className="hrd-search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              ) : (
                <span className="hrd-search-kbd">/</span>
              )}
            </div>

            <SegmentedControl<HoardViewMode>
              ariaLabel="View mode"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: 'grid', label: 'Grid', icon: <LayoutGrid size={13} /> },
                { value: 'list', label: 'List', icon: <List size={13} /> },
              ]}
            />
          </div>
        }
        actions={
          <>
            <button
              type="button"
              className="br-btn br-btn-subtle br-btn-sm"
              onClick={() => uploadInputRef.current?.click()}
            >
              <Upload size={13} /> Upload
            </button>

            <Popover
              align="right"
              width={216}
              trigger={
                <button type="button" className="br-btn br-btn-primary br-btn-sm">
                  <Plus size={13} /> New
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">New Blank File</div>
                  {QUICK_CREATE_APPS.map((appMeta) => (
                    <button
                      key={appMeta.id}
                      type="button"
                      className="br-menu-item"
                      onClick={() => {
                        close();
                        void createBlankFile(appMeta.id);
                      }}
                    >
                      <span className="br-menu-item-left">
                        <AppIcon app={appMeta.id} size="xs" />
                        <span>{appMeta.role.replace(/s$/, '')} ({appMeta.name})</span>
                      </span>
                    </button>
                  ))}
                  <div className="br-menu-sep" />
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      setCreatingFolderSignal((n) => n + 1);
                    }}
                  >
                    <span className="br-menu-item-left">
                      <FolderPlus size={14} /> New Folder
                    </span>
                  </button>
                </>
              )}
            </Popover>

            <Popover
              align="right"
              width={228}
              trigger={
                <button type="button" className="br-btn br-btn-subtle br-btn-sm">
                  <Archive size={13} /> Backup
                </button>
              }
            >
              {(close) => (
                <>
                  <div className="br-menu-label">Workspace Archive</div>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void exportBackup();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Download size={14} /> Export Backup (.zip)
                    </span>
                  </button>
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      restoreInputRef.current?.click();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Upload size={14} /> Restore from ZIP…
                    </span>
                  </button>
                  <div className="br-menu-sep" />
                  <button
                    type="button"
                    className="br-menu-item"
                    onClick={() => {
                      close();
                      void loadDemo();
                    }}
                  >
                    <span className="br-menu-item-left">
                      <Sparkles size={14} /> Load Sample Workspace
                    </span>
                  </button>
                </>
              )}
            </Popover>
          </>
        }
      />

      {/* 3-Pane Finder Workspace */}
      <div className="hrd-body">
        <FolderSidebar
          location={location}
          onSelectLocation={handleSelectLocation}
          folderTree={folderTree}
          counts={sidebarCounts}
          stats={stats}
          onCreateFolder={handleCreateFolder}
          onRenameFolder={handleRenameFolder}
          onDeleteFolder={handleDeleteFolder}
          onDropFilesToFolder={handleMoveFiles}
          onDropFilesToTrash={handleDropFilesToTrash}
          onBackupWorkspace={() => exportBackup()}
          onRestoreBackupClick={() => restoreInputRef.current?.click()}
          creatingFolderSignal={creatingFolderSignal}
        />

        <main
          className="hrd-main"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSelectedIds(new Set());
            }
          }}
        >
          {/* Sub-Toolbar: Breadcrumbs + Sort + Empty Trash + Inspector */}
          <div className="hrd-subbar">
            <div className="hrd-subbar-left">
              {breadcrumbs ? (
                <nav className="hrd-breadcrumbs" aria-label="Folder path">
                  {breadcrumbs.map((seg, idx) => {
                    const isLast = idx === breadcrumbs.length - 1;
                    return (
                      <React.Fragment key={seg.path}>
                        {idx > 0 && (
                          <span className="hrd-crumb-sep" aria-hidden="true">
                            <ChevronRight size={13} />
                          </span>
                        )}
                        <button
                          type="button"
                          className="hrd-crumb-btn"
                          data-current={isLast}
                          data-drop-target={crumbDropPath === seg.path}
                          onClick={() =>
                            seg.path === '/'
                              ? handleSelectLocation({ kind: 'all' })
                              : handleSelectLocation({ kind: 'folder', path: seg.path })
                          }
                          onDragOver={(e) => {
                            if (!e.dataTransfer.types.includes('application/x-hoard-file-ids')) {
                              return;
                            }
                            e.preventDefault();
                            setCrumbDropPath(seg.path);
                          }}
                          onDragLeave={() => {
                            if (crumbDropPath === seg.path) setCrumbDropPath(null);
                          }}
                          onDrop={(e) => void handleCrumbDrop(e, seg.path)}
                        >
                          {seg.label}
                        </button>
                      </React.Fragment>
                    );
                  })}
                </nav>
              ) : (
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                  {searchQuery.trim()
                    ? `Search results for "${searchQuery.trim()}"`
                    : location.kind === 'recents'
                      ? 'Recently Modified'
                      : location.kind === 'starred'
                        ? 'Starred Items'
                        : location.kind === 'trash'
                          ? 'Deleted Items'
                          : 'Local Drive'}
                </span>
              )}

              {searchQuery.trim() && (
                <button
                  type="button"
                  className="br-btn br-btn-ghost br-btn-xs"
                  onClick={() => setSearchQuery('')}
                >
                  Clear search
                </button>
              )}

              {location.kind === 'trash' && trashedFiles.length > 0 && (
                <button
                  type="button"
                  className="br-btn br-btn-danger br-btn-xs"
                  onClick={() => void handleEmptyTrash()}
                >
                  <Trash2 size={12} /> Empty Trash
                </button>
              )}
            </div>

            <div className="hrd-subbar-right">
              <select
                className="br-select hrd-sort-select"
                aria-label="Sort files by"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as HoardSortKey)}
              >
                <option value="updatedAt">Date Modified</option>
                <option value="name">Name</option>
                <option value="kind">Kind</option>
                <option value="size">Size</option>
              </select>

              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                title={`Sort ${sortDir === 'asc' ? 'ascending' : 'descending'}`}
                aria-label="Toggle sort direction"
                onClick={() => setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
              >
                {sortDir === 'asc' ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
              </button>

              <button
                type="button"
                className="br-icon-btn br-icon-btn-sm"
                data-active={inspectorOpen && Boolean(inspectedFile)}
                title="Toggle Inspector"
                aria-label="Toggle Inspector"
                onClick={() => {
                  if (!inspectorOpen && !inspectedFile && displayedFiles.length > 0) {
                    setFocusedId(displayedFiles[0].id);
                    setSelectedIds(new Set([displayedFiles[0].id]));
                  }
                  setInspectorOpen((v) => !v);
                }}
              >
                <PanelRight size={15} />
              </button>
            </div>
          </div>

          {/* Quick Type Filter Pills */}
          <div className="hrd-filter-bar" role="tablist" aria-label="Filter by file type">
            {HOARD_TYPE_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={typeFilter === f.id}
                className="hrd-filter-pill"
                data-active={typeFilter === f.id}
                onClick={() => setTypeFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Main Grid / List or Empty State */}
          <div
            className="hrd-content-scroll"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedIds(new Set());
              }
            }}
          >
            {displayedFiles.length === 0 ? (
              <EmptyState
                app="hoard"
                title={
                  searchQuery.trim()
                    ? 'No matching files'
                    : location.kind === 'trash'
                      ? 'Trash is empty'
                      : location.kind === 'starred'
                        ? 'No starred files'
                        : location.kind === 'folder'
                          ? `${getLocationTitle(location)} is empty`
                          : typeFilter !== 'all'
                            ? `No ${HOARD_TYPE_FILTERS.find((x) => x.id === typeFilter)?.label} here`
                            : 'Your drive is empty'
                }
                subtitle={
                  searchQuery.trim()
                    ? 'Try a different keyword or clear the active filter.'
                    : location.kind === 'trash'
                      ? 'Deleted files stay safely here until you empty the trash.'
                      : location.kind === 'starred'
                        ? 'Star important documents, sheets, or PDFs to pin them here.'
                        : pickTone(
                            settings.humor,
                            "Drop files anywhere — PDFs open in Squint, DOCX/MD in Typo, XLSX/CSV in Cellmate. We promise not to judge your final_v3 filenames.",
                            'Drop files anywhere to upload, or create a blank document, spreadsheet, or folder.',
                          )
                }
                actions={
                  location.kind === 'trash' ? undefined : (
                    <>
                      <button
                        type="button"
                        className="br-btn br-btn-primary"
                        onClick={() => uploadInputRef.current?.click()}
                      >
                        <Upload size={14} /> Upload Files
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-subtle"
                        onClick={() => void createBlankFile('typo')}
                      >
                        New Document
                      </button>
                      {visibleFiles.length === 0 && (
                        <button
                          type="button"
                          className="br-btn br-btn-ghost"
                          onClick={() => void loadDemo()}
                        >
                          <Sparkles size={14} /> Load Sample Workspace
                        </button>
                      )}
                    </>
                  )
                }
              />
            ) : (
              <FileBrowserViews
                files={displayedFiles}
                viewMode={viewMode}
                selectedIds={selectedIds}
                focusedId={focusedId}
                sortKey={sortKey}
                sortDir={sortDir}
                inTrash={location.kind === 'trash'}
                onSortColumn={handleSortColumn}
                onSelectFile={handleSelectFile}
                onToggleCheckbox={handleToggleCheckbox}
                onOpenFile={handleOpenFile}
                onQuickLook={(file) => setQuickLookFileId(file.id)}
                onContextMenu={(file, e) => {
                  e.preventDefault();
                  if (!selectedIds.has(file.id)) {
                    setSelectedIds(new Set([file.id]));
                    setFocusedId(file.id);
                  }
                  setContextMenu({ file, x: e.clientX, y: e.clientY });
                }}
                onToggleStar={(file) => void handleToggleStar(file)}
                onDownload={(file) => void downloadSingleFile(file, drive)}
                onTrashOrDelete={(file) => void handleTrashOrDelete(file)}
                onRestore={(file) => void handleRestoreFile(file)}
                onSelectAllToggle={handleSelectAllToggle}
              />
            )}
          </div>

          {/* Floating Bottom Bulk Action Bar */}
          {selectedFileObjs.length > 0 && (
            <div className="hrd-bulk-bar" role="toolbar" aria-label="Bulk file actions">
              <span className="hrd-bulk-count">
                {selectedFileObjs.length} selected
              </span>

              {location.kind !== 'trash' ? (
                <>
                  <button
                    type="button"
                    className="hrd-bulk-btn"
                    onClick={() => {
                      setMoveDestination(selectedFileObjs[0]?.folderPath ?? '/');
                      setMoveModalIds(selectedFileObjs.map((f) => f.id));
                    }}
                  >
                    <FolderInput size={13} /> Move
                  </button>
                  <button
                    type="button"
                    className="hrd-bulk-btn"
                    onClick={() => setBulkTagOpen(true)}
                  >
                    <Tag size={13} /> Tag
                  </button>
                  <button
                    type="button"
                    className="hrd-bulk-btn"
                    onClick={() => void handleBulkStar()}
                  >
                    <Star size={13} /> Star
                  </button>
                  <button
                    type="button"
                    className="hrd-bulk-btn"
                    onClick={() => void handleBulkDownloadZip()}
                  >
                    <Download size={13} />
                    {selectedFileObjs.length === 1 ? 'Download' : 'Download ZIP'}
                  </button>
                  <button
                    type="button"
                    className="hrd-bulk-btn"
                    data-danger="true"
                    onClick={() => void handleBulkTrashOrDelete()}
                  >
                    <Trash2 size={13} /> Trash
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="hrd-bulk-btn"
                    onClick={() => void handleBulkRestore()}
                  >
                    <RotateCcw size={13} /> Restore
                  </button>
                  <button
                    type="button"
                    className="hrd-bulk-btn"
                    data-danger="true"
                    onClick={() => void handleBulkTrashOrDelete()}
                  >
                    <Trash2 size={13} /> Delete Forever
                  </button>
                </>
              )}

              <button
                type="button"
                className="hrd-bulk-btn"
                title="Clear selection"
                onClick={() => setSelectedIds(new Set())}
              >
                <X size={13} />
              </button>
            </div>
          )}
        </main>

        {/* Right Finder Inspector */}
        {inspectorOpen && inspectedFile && (
          <FileInspector
            file={inspectedFile}
            flatFolders={flatFolders}
            focusRenameTick={focusRenameTick}
            onClose={() => setInspectorOpen(false)}
            onOpen={handleOpenFile}
            onOpenNewTab={handleOpenNewTab}
            onQuickLook={(file) => setQuickLookFileId(file.id)}
            onOpenVersions={(file) => setVersionsFileId(file.id)}
            onSaveSnapshot={handleSaveSnapshot}
            onRename={handleRenameFile}
            onMove={(id, path) => handleMoveFiles([id], path)}
            onToggleStar={handleToggleStar}
            onSetTags={handleSetTags}
            onDownload={(file) => downloadSingleFile(file, drive)}
            onTrashOrDelete={handleTrashOrDelete}
            onRestore={handleRestoreFile}
          />
        )}
      </div>

      {/* Full-Window Drag-and-Drop Overlay */}
      {dragUploadActive && (
        <div className="hrd-drop-overlay" aria-live="polite">
          <div className="hrd-drop-icon">
            <Upload size={26} />
          </div>
          <div className="hrd-drop-title">Drop files to upload to Hoard</div>
          <div className="hrd-drop-sub">
            PDFs route to Squint, DOCX/MD/TXT to Typo, XLSX/CSV to Cellmate, EML to ReplyAll, ICS
            to Overbook, media to Uploads, and ZIPs prompt Workspace Restore.
          </div>
        </div>
      )}

      {/* Right-Click Finder Context Menu */}
      <ContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onOpen={handleOpenFile}
        onQuickLook={(file) => setQuickLookFileId(file.id)}
        onOpenNewTab={handleOpenNewTab}
        onRename={(file) => {
          setFocusedId(file.id);
          setSelectedIds(new Set([file.id]));
          setInspectorOpen(true);
          setFocusRenameTick((t) => t + 1);
        }}
        onDuplicate={(file) => void handleDuplicateFile(file)}
        onMoveTo={(file) => {
          setMoveDestination(file.folderPath);
          setMoveModalIds([file.id]);
        }}
        onToggleStar={(file) => void handleToggleStar(file)}
        onSaveSnapshot={(file) => void handleSaveSnapshot(file)}
        onDownload={(file) => void downloadSingleFile(file, drive)}
        onTrashOrDelete={(file) => void handleTrashOrDelete(file)}
        onRestore={(file) => void handleRestoreFile(file)}
      />

      {/* Spacebar Quick Look Lightbox */}
      <QuickLookModal
        file={quickLookFile}
        filesList={displayedFiles}
        onSelectFile={(next) => {
          setQuickLookFileId(next.id);
          setFocusedId(next.id);
          setSelectedIds(new Set([next.id]));
        }}
        onClose={() => setQuickLookFileId(null)}
        onOpenInApp={handleOpenFile}
        onDownload={(file) => downloadSingleFile(file, drive)}
      />

      {/* Version History & Diff Drawer */}
      <VersionHistoryDrawer
        open={Boolean(versionsFileId)}
        fileId={versionsFileId}
        onClose={() => setVersionsFileId(null)}
        onRestored={() => void refreshIndex()}
      />

      {/* Move To Folder Modal */}
      <Modal
        open={Boolean(moveModalIds)}
        onClose={() => setMoveModalIds(null)}
        title="Move to Folder"
        subtitle={
          moveModalIds
            ? `Choose a destination folder for ${moveModalIds.length} item${moveModalIds.length === 1 ? '' : 's'}.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="br-btn br-btn-ghost"
              onClick={() => setMoveModalIds(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="br-btn br-btn-primary"
              onClick={() => {
                if (!moveModalIds) return;
                const ids = moveModalIds;
                setMoveModalIds(null);
                void handleMoveFiles(ids, moveDestination);
              }}
            >
              Move Here
            </button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label className="hrd-inspector-label" htmlFor="hrd-move-dest">
            Destination Folder
          </label>
          <select
            id="hrd-move-dest"
            className="br-select"
            value={moveDestination}
            onChange={(e) => setMoveDestination(e.target.value)}
          >
            <option value="/">/ (Drive Root)</option>
            {flatFolders.map((f) => (
              <option key={f.path} value={f.path}>
                {'  '.repeat(f.depth)}
                {f.path}
              </option>
            ))}
          </select>
        </div>
      </Modal>

      {/* Bulk Tag Modal */}
      <Modal
        open={bulkTagOpen}
        onClose={() => setBulkTagOpen(false)}
        title="Add Tags to Selected Files"
        subtitle={`Apply comma-separated tags to ${selectedFileObjs.length} item${selectedFileObjs.length === 1 ? '' : 's'}.`}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="br-btn br-btn-ghost"
              onClick={() => setBulkTagOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="br-btn br-btn-primary"
              disabled={!bulkTagInput.trim()}
              onClick={() => void handleBulkTagApply()}
            >
              Apply Tags
            </button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleBulkTagApply();
          }}
        >
          <input
            type="text"
            className="br-input"
            placeholder="e.g., q4, finance, review"
            value={bulkTagInput}
            onChange={(e) => setBulkTagInput(e.target.value)}
            autoFocus
          />
        </form>
      </Modal>

      {/* ZIP Restore vs Merge Prompt Modal */}
      <Modal
        open={Boolean(pendingZip)}
        onClose={() => !zipBusy && setPendingZip(null)}
        title="Import ZIP Archive"
        subtitle={
          pendingZip
            ? `Choose how to unpack "${pendingZip.fileName}" into your local workspace.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="br-btn br-btn-ghost"
              disabled={zipBusy}
              onClick={() => setPendingZip(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="br-btn br-btn-subtle"
              disabled={zipBusy}
              onClick={() => void handleConfirmZipImport('merge')}
            >
              Merge into Workspace
            </button>
            <button
              type="button"
              className="br-btn br-btn-danger"
              disabled={zipBusy}
              onClick={() => void handleConfirmZipImport('replace')}
            >
              Replace Workspace
            </button>
          </>
        }
      >
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          <p style={{ marginBottom: 8 }}>
            <strong>Merge</strong> keeps all of your existing local files and adds everything from
            this archive.
          </p>
          <p>
            <strong>Replace</strong> clears your current local IndexedDB workspace first and
            restores the backup cleanly.
          </p>
        </div>
      </Modal>
    </div>
  );
}
