import {
  cleanDisplayName,
  inferAppFromFilename,
  inferMimeFromFilename,
  normalizeFolderPath,
  nowIso,
  type FileMeta,
  type FolderRecord,
} from '@/core';
import type { DriveService } from './drive';

export interface BackupManifestV2 {
  schemaVersion: 2;
  exportedAt: string;
  folders: FolderRecord[];
  files: (FileMeta & { archivePath: string })[];
}

export interface BackupImportSummary {
  mode: 'v2-manifest' | 'v1-manifest' | 'generic-zip';
  importedCount: number;
}

function makeArchivePath(folderPath: string, fileName: string, used: Set<string>): string {
  const cleanFolder = normalizeFolderPath(folderPath).replace(/^\/+/, '');
  const base = cleanFolder ? `files/${cleanFolder}/${fileName}` : `files/${fileName}`;
  if (!used.has(base.toLowerCase())) {
    used.add(base.toLowerCase());
    return base;
  }
  let n = 2;
  const dot = fileName.lastIndexOf('.');
  while (n < 1000) {
    const altName =
      dot > 0 ? `${fileName.slice(0, dot)}_${n}${fileName.slice(dot)}` : `${fileName}_${n}`;
    const alt = cleanFolder ? `files/${cleanFolder}/${altName}` : `files/${altName}`;
    if (!used.has(alt.toLowerCase())) {
      used.add(alt.toLowerCase());
      return alt;
    }
    n++;
  }
  return `${base}_${Date.now()}`;
}

export async function exportWorkspaceZip(
  drive: DriveService,
  selectedFileIds?: string[],
): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const allFiles = await drive.listFiles({ includeTrashed: false, includeHidden: true });
  const files = selectedFileIds
    ? allFiles.filter((f) => selectedFileIds.includes(f.id))
    : allFiles;
  const folders = await drive.listFolders();

  const usedPaths = new Set<string>();
  const manifestFiles: (FileMeta & { archivePath: string })[] = [];

  for (const meta of files) {
    const archivePath = makeArchivePath(meta.folderPath, meta.name, usedPaths);
    manifestFiles.push({ ...meta, archivePath });

    if (meta.storageKind === 'document') {
      const doc = await drive.getDocument(meta.id);
      zip.file(archivePath, JSON.stringify(doc ?? {}, null, 2));
    } else {
      const bytes = await drive.getBlobBytes(meta.id);
      if (bytes) {
        zip.file(archivePath, bytes);
      }
    }
  }

  const manifest: BackupManifestV2 = {
    schemaVersion: 2,
    exportedAt: nowIso(),
    folders,
    files: manifestFiles,
  };

  zip.file('boredroom_manifest.json', JSON.stringify(manifest, null, 2));

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export async function importWorkspaceZip(
  drive: DriveService,
  bytes: Uint8Array | ArrayBuffer,
  mode: 'replace' | 'merge' = 'replace',
): Promise<BackupImportSummary> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const manifestEntry = zip.file('boredroom_manifest.json');

  if (manifestEntry) {
    const rawText = await manifestEntry.async('string');
    const parsed = JSON.parse(rawText) as Record<string, unknown>;

    if (parsed.schemaVersion === 2 && Array.isArray(parsed.files)) {
      if (mode === 'replace') {
        await drive.clearAll();
      }
      const manifest = parsed as unknown as BackupManifestV2;
      for (const folder of manifest.folders ?? []) {
        await drive.createFolder(folder.path);
      }

      let importedCount = 0;
      for (const entry of manifest.files) {
        const zf = zip.file(entry.archivePath);
        if (!zf) continue;
        if (entry.storageKind === 'document') {
          const docJson = JSON.parse(await zf.async('string')) as unknown;
          await drive.createDocumentFile(entry.app, cleanDisplayName(entry.name), docJson, {
            id: mode === 'replace' ? entry.id : undefined,
            folderPath: entry.folderPath,
            starred: entry.starred,
            hidden: entry.hidden,
            tags: entry.tags,
            dedupeName: mode !== 'replace',
          });
        } else {
          const bin = await zf.async('uint8array');
          await drive.createBlobFile(entry.app, entry.name, bin, entry.mimeType, {
            id: mode === 'replace' ? entry.id : undefined,
            folderPath: entry.folderPath,
            starred: entry.starred,
            tags: entry.tags,
            thumbnailDataUrl: entry.thumbnailDataUrl,
            dedupeName: mode !== 'replace',
          });
        }
        importedCount++;
      }

      return { mode: 'v2-manifest', importedCount };
    }

    // Legacy v1 manifest compatibility (VirtualDrive JSON with files array)
    if (Array.isArray(parsed.files)) {
      if (mode === 'replace') {
        await drive.clearAll();
      }
      let importedCount = 0;
      for (const rawFile of parsed.files as Record<string, unknown>[]) {
        const name = String(rawFile.name ?? 'Imported file');
        const folderPath = normalizeFolderPath(String(rawFile.folder_path ?? '/Imported'));
        const content = String(rawFile.content ?? '');
        const isBase64 = Boolean(rawFile.is_base64);
        const app = inferAppFromFilename(name);
        const mimeType = String(rawFile.mime_type ?? inferMimeFromFilename(name));

        if (isBase64) {
          const bin = base64ToUint8Array(content);
          await drive.createBlobFile(app, name, bin, mimeType, { folderPath });
        } else {
          try {
            const json = JSON.parse(content) as unknown;
            await drive.createDocumentFile(app, cleanDisplayName(name), json, { folderPath });
          } catch {
            const enc = new TextEncoder().encode(content);
            await drive.createBlobFile('hoard', name, enc, mimeType, { folderPath });
          }
        }
        importedCount++;
      }
      return { mode: 'v1-manifest', importedCount };
    }
  }

  // Generic ZIP import into /Imported
  let importedCount = 0;
  const entries = Object.values(zip.files);
  await drive.createFolder('/Imported');

  for (const entry of entries) {
    if (entry.dir) continue;
    const baseName = entry.name.split('/').filter(Boolean).pop();
    if (!baseName || baseName.startsWith('._') || baseName === '.DS_Store') continue;

    const mimeType = inferMimeFromFilename(baseName);
    const app = inferAppFromFilename(baseName, mimeType);
    const lower = baseName.toLowerCase();

    if (
      lower.endsWith('.typo.json') ||
      lower.endsWith('.cell.json') ||
      lower.endsWith('.deck.json') ||
      lower.endsWith('.mail.json') ||
      lower.endsWith('.cal.json') ||
      lower.endsWith('.napkin.json') ||
      lower.endsWith('.form.json')
    ) {
      try {
        const parsed = JSON.parse(await entry.async('string')) as unknown;
        await drive.createDocumentFile(app, cleanDisplayName(baseName), parsed, {
          folderPath: '/Imported',
        });
        importedCount++;
        continue;
      } catch {
        // Fall through to binary blob storage
      }
    }

    const bin = await entry.async('uint8array');
    await drive.createBlobFile(app, baseName, bin, mimeType, { folderPath: '/Imported' });
    importedCount++;
  }

  return { mode: 'generic-zip', importedCount };
}

export function buildBackupFilename(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `boredroom-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.zip`;
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
