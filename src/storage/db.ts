import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { AppId, FileMeta, FileVersionSnapshot, FolderRecord } from '@/core';

export const DB_NAME = 'boredroom_v2';
export const DB_VERSION = 1;

export interface DocumentRow {
  fileId: string;
  data: unknown;
}

export interface BlobRow {
  fileId: string;
  bytes?: Uint8Array;
  blob?: Blob;
  mimeType: string;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export interface BoredroomDBSchema extends DBSchema {
  files: {
    key: string;
    value: FileMeta;
    indexes: {
      'by-app': AppId;
      'by-folder': string;
      'by-updated': string;
    };
  };
  documents: {
    key: string;
    value: DocumentRow;
  };
  blobs: {
    key: string;
    value: BlobRow;
  };
  versions: {
    key: string;
    value: FileVersionSnapshot;
    indexes: {
      'by-fileId': string;
    };
  };
  folders: {
    key: string;
    value: FolderRecord;
  };
  meta: {
    key: string;
    value: MetaRow;
  };
}

let dbPromise: Promise<IDBPDatabase<BoredroomDBSchema>> | null = null;

export function getDb(): Promise<IDBPDatabase<BoredroomDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<BoredroomDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('files')) {
          const files = db.createObjectStore('files', { keyPath: 'id' });
          files.createIndex('by-app', 'app');
          files.createIndex('by-folder', 'folderPath');
          files.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('documents')) {
          db.createObjectStore('documents', { keyPath: 'fileId' });
        }
        if (!db.objectStoreNames.contains('blobs')) {
          db.createObjectStore('blobs', { keyPath: 'fileId' });
        }
        if (!db.objectStoreNames.contains('versions')) {
          const versions = db.createObjectStore('versions', { keyPath: 'id' });
          versions.createIndex('by-fileId', 'fileId');
        }
        if (!db.objectStoreNames.contains('folders')) {
          db.createObjectStore('folders', { keyPath: 'path' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function closeDb(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
}
