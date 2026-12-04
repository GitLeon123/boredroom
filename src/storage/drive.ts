import {
  APP_REGISTRY,
  cleanDisplayName,
  ensureExtension,
  estimateJsonBytes,
  normalizeFolderPath,
  nowIso,
  uid,
  type AppId,
  type FileMeta,
  type FileVersionSnapshot,
  type FolderRecord,
} from '@/core';
import { getDb } from './db';
import { workspaceSync } from './sync';

export const MAX_VERSIONS_PER_FILE = 30;

export const DEFAULT_FOLDERS: readonly string[] = [
  '/',
  '/Documents',
  '/Spreadsheets',
  '/Presentations',
  '/Notes',
  '/Forms',
  '/PDFs',
  '/Uploads',
  '/Workspace',
] as const;

export interface StorageStats {
  totalBytes: number;
  fileCount: number;
  byApp: Record<AppId, { bytes: number; count: number }>;
}

export class DriveService {
  private initialized = false;

  async init(): Promise<void> {
    const db = await getDb();
    const tx = db.transaction('folders', 'readwrite');
    const createdAt = nowIso();
    for (const path of DEFAULT_FOLDERS) {
      const existing = await tx.store.get(path);
      if (!existing) {
        await tx.store.put({ path, createdAt });
      }
    }
    await tx.done;
    this.initialized = true;
  }

  private async ensureInit(): Promise<void> {
    if (!this.initialized) {
      await this.init();
    }
  }

  // -------------------------------------------------------------------------
  // Folders
  // -------------------------------------------------------------------------

  async listFolders(): Promise<FolderRecord[]> {
    await this.ensureInit();
    const db = await getDb();
    const folders = await db.getAll('folders');
    return folders.sort((a, b) => a.path.localeCompare(b.path));
  }

  async createFolder(rawPath: string): Promise<FolderRecord> {
    await this.ensureInit();
    const norm = normalizeFolderPath(rawPath);
    const db = await getDb();
    const tx = db.transaction('folders', 'readwrite');
    const createdAt = nowIso();

    // Create all intermediate nested segments (e.g., /Documents/Q4/Drafts)
    const segments = norm.split('/').filter(Boolean);
    let current = '';
    for (const seg of segments) {
      current = `${current}/${seg}`;
      const exists = await tx.store.get(current);
      if (!exists) {
        await tx.store.put({ path: current, createdAt });
      }
    }
    const record = (await tx.store.get(norm)) ?? { path: norm, createdAt };
    if (norm === '/') {
      await tx.store.put(record);
    }
    await tx.done;
    workspaceSync.broadcast('folder-updated');
    return record;
  }

  async renameFolder(oldRawPath: string, newRawPath: string): Promise<void> {
    await this.ensureInit();
    const oldPath = normalizeFolderPath(oldRawPath);
    const newPath = normalizeFolderPath(newRawPath);
    if (oldPath === '/' || oldPath === newPath) return;
    if (newPath.startsWith(`${oldPath}/`)) return; // Prevent moving folder inside itself

    const db = await getDb();
    const tx = db.transaction(['folders', 'files'], 'readwrite');
    const allFolders = await tx.objectStore('folders').getAll();
    const allFiles = await tx.objectStore('files').getAll();
    const prefix = `${oldPath}/`;
    const now = nowIso();

    for (const folder of allFolders) {
      if (folder.path === oldPath || folder.path.startsWith(prefix)) {
        const suffix = folder.path.slice(oldPath.length);
        const updatedPath = normalizeFolderPath(`${newPath}${suffix}`);
        await tx.objectStore('folders').delete(folder.path);
        await tx.objectStore('folders').put({ path: updatedPath, createdAt: folder.createdAt });
      }
    }

    for (const file of allFiles) {
      if (file.folderPath === oldPath || file.folderPath.startsWith(prefix)) {
        const suffix = file.folderPath.slice(oldPath.length);
        file.folderPath = normalizeFolderPath(`${newPath}${suffix}`);
        file.updatedAt = now;
        await tx.objectStore('files').put(file);
      }
    }

    await tx.done;
    workspaceSync.broadcast('folder-updated');
    workspaceSync.broadcast('meta-updated');
  }

  async deleteFolder(rawPath: string, moveContentsToParent = true): Promise<void> {
    await this.ensureInit();
    const target = normalizeFolderPath(rawPath);
    if (target === '/') return;

    const parentIdx = target.lastIndexOf('/');
    const parent = parentIdx <= 0 ? '/' : target.slice(0, parentIdx);
    const prefix = `${target}/`;

    const db = await getDb();
    const tx = db.transaction(['folders', 'files'], 'readwrite');
    const allFolders = await tx.objectStore('folders').getAll();
    const allFiles = await tx.objectStore('files').getAll();
    const now = nowIso();

    for (const folder of allFolders) {
      if (folder.path === target || folder.path.startsWith(prefix)) {
        await tx.objectStore('folders').delete(folder.path);
      }
    }

    for (const file of allFiles) {
      if (file.folderPath === target || file.folderPath.startsWith(prefix)) {
        if (moveContentsToParent) {
          file.folderPath = parent;
        } else {
          file.trashed = true;
        }
        file.updatedAt = now;
        await tx.objectStore('files').put(file);
      }
    }

    await tx.done;
    workspaceSync.broadcast('folder-updated');
    workspaceSync.broadcast('meta-updated');
  }

  // -------------------------------------------------------------------------
  // File Queries & Helpers
  // -------------------------------------------------------------------------

  async listFiles(opts?: { includeTrashed?: boolean; includeHidden?: boolean }): Promise<FileMeta[]> {
    await this.ensureInit();
    const db = await getDb();
    const all = await db.getAll('files');
    return all
      .filter((f) => {
        if (!opts?.includeTrashed && f.trashed) return false;
        if (!opts?.includeHidden && f.hidden) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getFileMeta(id: string): Promise<FileMeta | undefined> {
    await this.ensureInit();
    const db = await getDb();
    return db.get('files', id);
  }

  async listFilesForApp(app: AppId, opts?: { includeHidden?: boolean }): Promise<FileMeta[]> {
    await this.ensureInit();
    const db = await getDb();
    const matching = await db.getAllFromIndex('files', 'by-app', app);
    return matching
      .filter((f) => !f.trashed && (opts?.includeHidden || !f.hidden))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listFilesInFolder(folderPath: string): Promise<FileMeta[]> {
    await this.ensureInit();
    const norm = normalizeFolderPath(folderPath);
    const db = await getDb();
    const matching = await db.getAllFromIndex('files', 'by-folder', norm);
    return matching
      .filter((f) => !f.trashed && !f.hidden)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listStarredFiles(): Promise<FileMeta[]> {
    const files = await this.listFiles();
    return files.filter((f) => f.starred);
  }

  async listTrashedFiles(): Promise<FileMeta[]> {
    const files = await this.listFiles({ includeTrashed: true });
    return files.filter((f) => f.trashed);
  }

  async listRecentFiles(limit = 8): Promise<FileMeta[]> {
    const files = await this.listFiles();
    return files.slice(0, limit);
  }

  async searchFiles(rawQuery: string): Promise<FileMeta[]> {
    const query = rawQuery.trim().toLowerCase();
    const files = await this.listFiles();
    if (!query) return files;

    const terms = query.split(/\s+/).filter(Boolean);
    const db = await getDb();
    const results: FileMeta[] = [];

    for (const file of files) {
      const appName = APP_REGISTRY[file.app].name.toLowerCase();
      const baseHaystack = `${cleanDisplayName(file.name)} ${file.name} ${file.folderPath} ${appName} ${file.tags.join(' ')}`.toLowerCase();
      if (terms.every((t) => baseHaystack.includes(t))) {
        results.push(file);
        continue;
      }

      if (file.storageKind === 'document') {
        const docRow = await db.get('documents', file.id);
        if (docRow?.data) {
          const textHaystack = JSON.stringify(docRow.data).toLowerCase();
          if (terms.every((t) => baseHaystack.includes(t) || textHaystack.includes(t))) {
            results.push(file);
          }
        }
      }
    }

    return results;
  }

  async getStorageStats(): Promise<StorageStats> {
    const files = await this.listFiles({ includeTrashed: true, includeHidden: true });
    const byApp: StorageStats['byApp'] = {
      typo: { bytes: 0, count: 0 },
      cellmate: { bytes: 0, count: 0 },
      slideways: { bytes: 0, count: 0 },
      replyall: { bytes: 0, count: 0 },
      overbook: { bytes: 0, count: 0 },
      napkin: { bytes: 0, count: 0 },
      redtape: { bytes: 0, count: 0 },
      hoard: { bytes: 0, count: 0 },
      squint: { bytes: 0, count: 0 },
    };

    let totalBytes = 0;
    let fileCount = 0;
    for (const f of files) {
      if (f.hidden) continue;
      totalBytes += f.sizeBytes;
      fileCount += 1;
      byApp[f.app].bytes += f.sizeBytes;
      byApp[f.app].count += 1;
    }

    return { totalBytes, fileCount, byApp };
  }

  async uniqueNameInFolder(folderPath: string, desiredName: string, extension?: string): Promise<string> {
    const normFolder = normalizeFolderPath(folderPath);
    const existing = await this.listFilesInFolder(normFolder);
    const existingLower = new Set(existing.map((f) => f.name.toLowerCase()));

    const candidateFor = (base: string) => (extension ? ensureExtension(base, extension) : base);
    const cleanBase = extension ? cleanDisplayName(desiredName) : desiredName;

    let candidate = candidateFor(cleanBase);
    if (!existingLower.has(candidate.toLowerCase())) {
      return candidate;
    }

    let counter = 2;
    while (counter < 1000) {
      candidate = candidateFor(`${cleanBase} ${counter}`);
      if (!existingLower.has(candidate.toLowerCase())) {
        return candidate;
      }
      counter++;
    }
    return candidateFor(`${cleanBase} ${Date.now()}`);
  }

  // -------------------------------------------------------------------------
  // Document CRUD (JSON apps)
  // -------------------------------------------------------------------------

  async createDocumentFile(
    app: AppId,
    title: string,
    data: unknown,
    opts?: {
      id?: string;
      folderPath?: string;
      starred?: boolean;
      hidden?: boolean;
      tags?: string[];
      dedupeName?: boolean;
    },
  ): Promise<FileMeta> {
    await this.ensureInit();
    const appMeta = APP_REGISTRY[app];
    const folderPath = normalizeFolderPath(opts?.folderPath ?? appMeta.defaultFolder);
    await this.createFolder(folderPath);

    const fileName =
      opts?.dedupeName === false
        ? ensureExtension(title, appMeta.extension)
        : await this.uniqueNameInFolder(folderPath, title, appMeta.extension);

    const now = nowIso();
    const id = opts?.id ?? uid(app);
    const meta: FileMeta = {
      id,
      name: fileName,
      folderPath,
      app,
      mimeType: appMeta.mimeType,
      storageKind: 'document',
      sizeBytes: estimateJsonBytes(data),
      starred: opts?.starred ?? false,
      trashed: false,
      hidden: opts?.hidden ?? false,
      tags: opts?.tags ?? [],
      createdAt: now,
      updatedAt: now,
      versionCount: 0,
    };

    const db = await getDb();
    const tx = db.transaction(['files', 'documents'], 'readwrite');
    await tx.objectStore('files').put(meta);
    await tx.objectStore('documents').put({ fileId: id, data });
    await tx.done;

    workspaceSync.broadcast('meta-updated', id);
    workspaceSync.broadcast('doc-updated', id);
    return meta;
  }

  async saveDocument(
    fileId: string,
    data: unknown,
    opts?: { name?: string; silent?: boolean },
  ): Promise<FileMeta | null> {
    await this.ensureInit();
    const db = await getDb();
    const existing = await db.get('files', fileId);
    if (!existing) return null;

    const updated: FileMeta = {
      ...existing,
      name: opts?.name ?? existing.name,
      sizeBytes: estimateJsonBytes(data),
      updatedAt: nowIso(),
    };

    const tx = db.transaction(['files', 'documents'], 'readwrite');
    await tx.objectStore('files').put(updated);
    await tx.objectStore('documents').put({ fileId, data });
    await tx.done;

    if (!opts?.silent) {
      workspaceSync.broadcast('doc-updated', fileId);
    }
    return updated;
  }

  async getDocument<T = unknown>(fileId: string): Promise<T | null> {
    await this.ensureInit();
    const db = await getDb();
    const row = await db.get('documents', fileId);
    return row ? (row.data as T) : null;
  }

  // -------------------------------------------------------------------------
  // Binary Blob CRUD (PDFs, images, audio/video, uploads — ZERO base64 bloat)
  // -------------------------------------------------------------------------

  async createBlobFile(
    app: AppId,
    name: string,
    blobOrBytes: Blob | Uint8Array | ArrayBuffer,
    mimeType: string,
    opts?: {
      id?: string;
      folderPath?: string;
      starred?: boolean;
      tags?: string[];
      thumbnailDataUrl?: string;
      dedupeName?: boolean;
    },
  ): Promise<FileMeta> {
    await this.ensureInit();
    const appMeta = APP_REGISTRY[app];
    const folderPath = normalizeFolderPath(opts?.folderPath ?? appMeta.defaultFolder);
    await this.createFolder(folderPath);

    const bytes = await toUint8Array(blobOrBytes);
    const finalName =
      opts?.dedupeName === false ? name : await this.uniqueNameInFolder(folderPath, name);

    const now = nowIso();
    const id = opts?.id ?? uid(app);
    const meta: FileMeta = {
      id,
      name: finalName,
      folderPath,
      app,
      mimeType,
      storageKind: 'blob',
      sizeBytes: bytes.byteLength,
      starred: opts?.starred ?? false,
      trashed: false,
      tags: opts?.tags ?? [],
      createdAt: now,
      updatedAt: now,
      versionCount: 0,
      thumbnailDataUrl: opts?.thumbnailDataUrl,
    };

    const db = await getDb();
    const tx = db.transaction(['files', 'blobs'], 'readwrite');
    await tx.objectStore('files').put(meta);
    await tx.objectStore('blobs').put({ fileId: id, bytes, mimeType });
    await tx.done;

    workspaceSync.broadcast('meta-updated', id);
    workspaceSync.broadcast('doc-updated', id);
    return meta;
  }

  async saveBlob(
    fileId: string,
    blobOrBytes: Blob | Uint8Array | ArrayBuffer,
    mimeType?: string,
  ): Promise<FileMeta | null> {
    await this.ensureInit();
    const db = await getDb();
    const existing = await db.get('files', fileId);
    if (!existing) return null;

    const resolvedMime = mimeType ?? existing.mimeType;
    const bytes = await toUint8Array(blobOrBytes);
    const updated: FileMeta = {
      ...existing,
      mimeType: resolvedMime,
      sizeBytes: bytes.byteLength,
      updatedAt: nowIso(),
    };

    const tx = db.transaction(['files', 'blobs'], 'readwrite');
    await tx.objectStore('files').put(updated);
    await tx.objectStore('blobs').put({ fileId, bytes, mimeType: resolvedMime });
    await tx.done;

    workspaceSync.broadcast('doc-updated', fileId);
    return updated;
  }

  async getBlob(fileId: string): Promise<Blob | null> {
    await this.ensureInit();
    const db = await getDb();
    const row = await db.get('blobs', fileId);
    if (!row) return null;
    if (row.bytes) {
      const copy = new Uint8Array(row.bytes.byteLength);
      copy.set(row.bytes);
      return new Blob([copy], { type: row.mimeType });
    }
    return row.blob ?? null;
  }

  async getBlobBytes(fileId: string): Promise<Uint8Array | null> {
    await this.ensureInit();
    const db = await getDb();
    const row = await db.get('blobs', fileId);
    if (!row) return null;
    if (row.bytes) {
      return row.bytes instanceof Uint8Array ? row.bytes : new Uint8Array(row.bytes);
    }
    if (row.blob && typeof row.blob.arrayBuffer === 'function') {
      return new Uint8Array(await row.blob.arrayBuffer());
    }
    return null;
  }

  async setThumbnail(fileId: string, thumbnailDataUrl: string): Promise<void> {
    await this.ensureInit();
    const db = await getDb();
    const existing = await db.get('files', fileId);
    if (!existing) return;
    await db.put('files', { ...existing, thumbnailDataUrl });
    workspaceSync.broadcast('meta-updated', fileId);
  }

  // -------------------------------------------------------------------------
  // File Metadata Mutations
  // -------------------------------------------------------------------------

  async renameFile(fileId: string, newDisplayName: string): Promise<FileMeta | null> {
    await this.ensureInit();
    const db = await getDb();
    const existing = await db.get('files', fileId);
    if (!existing) return null;

    const trimmed = newDisplayName.trim();
    if (!trimmed) return existing;

    const ext = APP_REGISTRY[existing.app].extension;
    const finalName =
      existing.storageKind === 'document' ? ensureExtension(trimmed, ext) : trimmed;

    const updated: FileMeta = {
      ...existing,
      name: finalName,
      updatedAt: nowIso(),
    };
    await db.put('files', updated);
    workspaceSync.broadcast('meta-updated', fileId);
    return updated;
  }

  async moveFile(fileId: string, folderPath: string): Promise<FileMeta | null> {
    await this.ensureInit();
    const norm = normalizeFolderPath(folderPath);
    await this.createFolder(norm);

    const db = await getDb();
    const existing = await db.get('files', fileId);
    if (!existing) return null;

    const updated: FileMeta = {
      ...existing,
      folderPath: norm,
      updatedAt: nowIso(),
    };
    await db.put('files', updated);
    workspaceSync.broadcast('meta-updated', fileId);
    return updated;
  }

  async duplicateFile(fileId: string): Promise<FileMeta | null> {
    await this.ensureInit();
    const meta = await this.getFileMeta(fileId);
    if (!meta) return null;

    const copyBase = `${cleanDisplayName(meta.name)} (Copy)`;
    if (meta.storageKind === 'document') {
      const data = await this.getDocument(fileId);
      const cloned = typeof structuredClone === 'function' ? structuredClone(data) : JSON.parse(JSON.stringify(data));
      return this.createDocumentFile(meta.app, copyBase, cloned, {
        folderPath: meta.folderPath,
        tags: [...meta.tags],
      });
    }

    const bytes = await this.getBlobBytes(fileId);
    if (!bytes) return null;
    const dotIdx = meta.name.lastIndexOf('.');
    const copyName =
      dotIdx > 0
        ? `${meta.name.slice(0, dotIdx)} (Copy)${meta.name.slice(dotIdx)}`
        : `${meta.name} (Copy)`;
    return this.createBlobFile(meta.app, copyName, bytes, meta.mimeType, {
      folderPath: meta.folderPath,
      tags: [...meta.tags],
      thumbnailDataUrl: meta.thumbnailDataUrl,
    });
  }

  async toggleStar(fileId: string): Promise<FileMeta | null> {
    await this.ensureInit();
    const db = await getDb();
    const existing = await db.get('files', fileId);
    if (!existing) return null;
    const updated: FileMeta = { ...existing, starred: !existing.starred };
    await db.put('files', updated);
    workspaceSync.broadcast('meta-updated', fileId);
    return updated;
  }

  async setTags(fileId: string, tags: string[]): Promise<FileMeta | null> {
    await this.ensureInit();
    const db = await getDb();
    const existing = await db.get('files', fileId);
    if (!existing) return null;

    const cleaned = Array.from(
      new Set(
        tags
          .map((t) => t.replace(/^#+/, '').trim().toLowerCase())
          .filter(Boolean),
      ),
    );
    const updated: FileMeta = { ...existing, tags: cleaned, updatedAt: nowIso() };
    await db.put('files', updated);
    workspaceSync.broadcast('meta-updated', fileId);
    return updated;
  }

  async setTrashed(fileId: string, trashed: boolean): Promise<FileMeta | null> {
    await this.ensureInit();
    const db = await getDb();
    const existing = await db.get('files', fileId);
    if (!existing) return null;
    const updated: FileMeta = { ...existing, trashed, updatedAt: nowIso() };
    await db.put('files', updated);
    workspaceSync.broadcast('meta-updated', fileId);
    return updated;
  }

  async deletePermanently(fileId: string): Promise<void> {
    await this.ensureInit();
    const db = await getDb();
    const versions = await db.getAllFromIndex('versions', 'by-fileId', fileId);
    const tx = db.transaction(['files', 'documents', 'blobs', 'versions'], 'readwrite');
    await tx.objectStore('files').delete(fileId);
    await tx.objectStore('documents').delete(fileId);
    await tx.objectStore('blobs').delete(fileId);
    for (const v of versions) {
      await tx.objectStore('versions').delete(v.id);
    }
    await tx.done;
    workspaceSync.broadcast('meta-updated', fileId);
  }

  async emptyTrash(): Promise<number> {
    const trashed = await this.listTrashedFiles();
    for (const f of trashed) {
      await this.deletePermanently(f.id);
    }
    return trashed.length;
  }

  // -------------------------------------------------------------------------
  // Version Snapshots (up to MAX_VERSIONS_PER_FILE per file)
  // -------------------------------------------------------------------------

  async listVersions(fileId: string): Promise<FileVersionSnapshot[]> {
    await this.ensureInit();
    const db = await getDb();
    const rows = await db.getAllFromIndex('versions', 'by-fileId', fileId);
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async createSnapshot(
    fileId: string,
    label = 'Manual snapshot',
    overridePayload?: unknown,
  ): Promise<FileVersionSnapshot | null> {
    await this.ensureInit();
    const meta = await this.getFileMeta(fileId);
    if (!meta) return null;

    let payload: unknown = overridePayload;
    let sizeBytes = meta.sizeBytes;
    if (payload === undefined) {
      if (meta.storageKind === 'document') {
        payload = await this.getDocument(fileId);
        sizeBytes = estimateJsonBytes(payload);
      } else {
        const bytes = await this.getBlobBytes(fileId);
        if (!bytes) return null;
        payload = bytes.slice();
        sizeBytes = bytes.byteLength;
      }
    } else if (payload instanceof Uint8Array) {
      sizeBytes = payload.byteLength;
    } else if (payload instanceof ArrayBuffer) {
      sizeBytes = payload.byteLength;
    } else {
      sizeBytes = estimateJsonBytes(payload);
    }

    const snap: FileVersionSnapshot = {
      id: uid('ver'),
      fileId,
      label: label.trim() || 'Manual snapshot',
      createdAt: nowIso(),
      sizeBytes,
      payload,
    };

    const db = await getDb();
    const existing = await db.getAllFromIndex('versions', 'by-fileId', fileId);
    const sorted = existing.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const toDrop = sorted.slice(MAX_VERSIONS_PER_FILE - 1);

    const tx = db.transaction(['versions', 'files'], 'readwrite');
    await tx.objectStore('versions').put(snap);
    for (const old of toDrop) {
      await tx.objectStore('versions').delete(old.id);
    }
    const finalCount = Math.min(MAX_VERSIONS_PER_FILE, sorted.length + 1);
    await tx.objectStore('files').put({ ...meta, versionCount: finalCount });
    await tx.done;

    workspaceSync.broadcast('meta-updated', fileId);
    return snap;
  }

  async restoreVersion(fileId: string, versionId: string): Promise<boolean> {
    await this.ensureInit();
    const db = await getDb();
    const meta = await db.get('files', fileId);
    const snap = await db.get('versions', versionId);
    if (!meta || !snap || snap.fileId !== fileId) return false;

    // Preserve current state automatically before rolling back
    await this.createSnapshot(fileId, 'Auto-backup before restore');

    if (meta.storageKind === 'document') {
      await this.saveDocument(fileId, snap.payload);
    } else if (snap.payload instanceof ArrayBuffer) {
      await this.saveBlob(fileId, snap.payload, meta.mimeType);
    } else if (snap.payload instanceof Uint8Array) {
      await this.saveBlob(fileId, snap.payload, meta.mimeType);
    } else if (snap.payload instanceof Blob) {
      await this.saveBlob(fileId, snap.payload, meta.mimeType);
    }

    return true;
  }

  // -------------------------------------------------------------------------
  // Generic Workspace Meta Store & Full Clear
  // -------------------------------------------------------------------------

  async getMeta<T = unknown>(key: string): Promise<T | null> {
    await this.ensureInit();
    const db = await getDb();
    const row = await db.get('meta', key);
    return row ? (row.value as T) : null;
  }

  async setMeta<T = unknown>(key: string, value: T): Promise<void> {
    await this.ensureInit();
    const db = await getDb();
    await db.put('meta', { key, value });
  }

  async clearAll(): Promise<void> {
    const db = await getDb();
    const tx = db.transaction(['files', 'documents', 'blobs', 'versions', 'folders'], 'readwrite');
    await tx.objectStore('files').clear();
    await tx.objectStore('documents').clear();
    await tx.objectStore('blobs').clear();
    await tx.objectStore('versions').clear();
    await tx.objectStore('folders').clear();
    await tx.done;

    this.initialized = false;
    await this.init();
    workspaceSync.broadcast('workspace-reset');
  }
}

async function toUint8Array(input: Blob | Uint8Array | ArrayBuffer): Promise<Uint8Array> {
  if (input instanceof Uint8Array) {
    return input.slice();
  }
  if (input instanceof ArrayBuffer) {
    return new Uint8Array(input.slice(0));
  }
  return new Uint8Array(await input.arrayBuffer());
}

export const driveService = new DriveService();
