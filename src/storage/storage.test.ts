import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DriveService, driveService } from './drive';
import { exportWorkspaceZip, importWorkspaceZip } from './backup';
import { closeDb } from './db';
import { loadDemoWorkspace, SAMPLE_PDF_HANDBOOK_ID } from './seed';
import { WorkspaceProvider, useAppDocument, type UseAppDocumentResult } from './useWorkspace';

describe('DriveService & JSZip Backup/Restore (boredroom_v2)', () => {
  let drive: DriveService;

  beforeEach(async () => {
    await closeDb();
    drive = new DriveService();
    await drive.clearAll();
  });

  it('initializes with default folders and zero files (blank-by-default)', async () => {
    const folders = await drive.listFolders();
    const files = await drive.listFiles();
    expect(folders.map((f) => f.path)).toContain('/Documents');
    expect(folders.map((f) => f.path)).toContain('/PDFs');
    expect(files).toHaveLength(0);
  });

  it('supports nested folder creation, renaming, and deletion', async () => {
    await drive.createFolder('/Documents/Q4/Drafts');
    const doc = await drive.createDocumentFile('typo', 'Quarterly Plan', { title: 'Quarterly Plan' }, {
      folderPath: '/Documents/Q4/Drafts',
    });

    await drive.renameFolder('/Documents/Q4', '/Documents/FY26-Q4');
    const updatedMeta = await drive.getFileMeta(doc.id);
    expect(updatedMeta?.folderPath).toBe('/Documents/FY26-Q4/Drafts');

    const folders = await drive.listFolders();
    expect(folders.some((f) => f.path === '/Documents/FY26-Q4/Drafts')).toBe(true);
    expect(folders.some((f) => f.path === '/Documents/Q4')).toBe(false);

    await drive.deleteFolder('/Documents/FY26-Q4/Drafts', true);
    const movedMeta = await drive.getFileMeta(doc.id);
    expect(movedMeta?.folderPath).toBe('/Documents/FY26-Q4');
  });

  it('persists JSON documents and native binary blobs without base64 bloat', async () => {
    const docMeta = await drive.createDocumentFile('typo', 'Hello World', { title: 'Hello World', body: 'Calm' });
    const loadedDoc = await drive.getDocument<{ title: string; body: string }>(docMeta.id);
    expect(loadedDoc?.body).toBe('Calm');

    const rawPdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const blobMeta = await drive.createBlobFile('squint', 'demo.pdf', rawPdf, 'application/pdf');
    expect(blobMeta.storageKind).toBe('blob');
    expect(blobMeta.sizeBytes).toBe(rawPdf.byteLength);

    const loadedBytes = await drive.getBlobBytes(blobMeta.id);
    expect(loadedBytes).not.toBeNull();
    expect(new TextDecoder().decode(loadedBytes!)).toContain('%PDF-1.7');
  });

  it('tracks version snapshots and safely auto-backs up before restore', async () => {
    const meta = await drive.createDocumentFile('typo', 'Spec', { text: 'v1' });
    const snap1 = await drive.createSnapshot(meta.id, 'Initial v1');
    expect(snap1).not.toBeNull();

    await drive.saveDocument(meta.id, { text: 'v2' });
    expect((await drive.getDocument<{ text: string }>(meta.id))?.text).toBe('v2');

    const restored = await drive.restoreVersion(meta.id, snap1!.id);
    expect(restored).toBe(true);
    expect((await drive.getDocument<{ text: string }>(meta.id))?.text).toBe('v1');

    const versions = await drive.listVersions(meta.id);
    expect(versions.length).toBe(2);
    expect(versions.some((v) => v.label === 'Auto-backup before restore')).toBe(true);
  });

  it('roundtrips documents and binary blobs cleanly through JSZip backup & restore', async () => {
    await drive.createDocumentFile('typo', 'Launch Plan', { title: 'Launch Plan', score: 99 }, {
      starred: true,
      tags: ['launch', 'q4'],
    });
    const imgBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3]);
    await drive.createBlobFile('hoard', 'badge.png', imgBytes, 'image/png', { folderPath: '/Uploads' });

    const zipBytes = await exportWorkspaceZip(drive);
    expect(zipBytes.byteLength).toBeGreaterThan(100);

    await drive.clearAll();
    expect(await drive.listFiles()).toHaveLength(0);

    const summary = await importWorkspaceZip(drive, zipBytes, 'replace');
    expect(summary.mode).toBe('v2-manifest');
    expect(summary.importedCount).toBe(2);

    const files = await drive.listFiles();
    expect(files).toHaveLength(2);
    const pngFile = files.find((f) => f.name === 'badge.png');
    expect(pngFile).toBeDefined();
    const restoredPng = await drive.getBlobBytes(pngFile!.id);
    expect(Array.from(restoredPng!)).toEqual(Array.from(imgBytes));
  });

  it('loads the complete demo workspace including real 3-page Handbook PDF blob', async () => {
    const created = await loadDemoWorkspace(drive);
    expect(created.length).toBeGreaterThanOrEqual(8);

    const pdfBytes = await drive.getBlobBytes(SAMPLE_PDF_HANDBOOK_ID);
    expect(pdfBytes).not.toBeNull();
    expect(new TextDecoder().decode(pdfBytes!.slice(0, 5))).toBe('%PDF-');
  });
});

interface SampleDoc {
  title: string;
  body: string;
}

describe('useAppDocument file-switch race protection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await closeDb();
    await driveService.clearAll();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  async function flushMicrotasks(rounds = 8) {
    for (let i = 0; i < rounds; i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
    }
  }

  it('never exposes previous file data or loading=false when switching fileId A -> B', async () => {
    const fileA = await driveService.createDocumentFile('typo', 'Charter', {
      title: 'Charter',
      body: 'Charter Articles',
    });
    const fileB = await driveService.createDocumentFile('typo', 'Q4 Plan', {
      title: 'Q4 Plan',
      body: 'Q4 Master Plan',
    });

    const snapshots: Array<{ fileId: string | null; data: SampleDoc | null; loading: boolean }> = [];
    const state: {
      hook: UseAppDocumentResult<SampleDoc> | null;
      switchFileId: ((id: string | null) => void) | null;
    } = { hook: null, switchFileId: null };

    function Harness() {
      const [fileId, setFileId] = React.useState<string | null>(fileA.id);
      state.switchFileId = setFileId;
      const hook = useAppDocument<SampleDoc>(fileId, 500);
      state.hook = hook;
      snapshots.push({ fileId, data: hook.data, loading: hook.loading });
      return null;
    }

    await act(async () => {
      root.render(React.createElement(WorkspaceProvider, null, React.createElement(Harness)));
    });
    await flushMicrotasks();

    expect(state.hook?.loading).toBe(false);
    expect(state.hook?.data?.body).toBe('Charter Articles');

    snapshots.length = 0;

    await act(async () => {
      state.switchFileId?.(fileB.id);
    });
    await flushMicrotasks();

    const fileBSnapshots = snapshots.filter((s) => s.fileId === fileB.id);
    expect(fileBSnapshots.length).toBeGreaterThanOrEqual(2);

    // Every single render after switching to fileB must either be loading with null data
    // OR loaded with fileB's real document — NEVER fileA's stale document!
    for (const snap of fileBSnapshots) {
      expect(snap.data?.body).not.toBe('Charter Articles');
      if (snap.data === null) {
        expect(snap.loading).toBe(true);
      } else {
        expect(snap.data.body).toBe('Q4 Master Plan');
      }
    }

    expect(state.hook?.loading).toBe(false);
    expect(state.hook?.data?.body).toBe('Q4 Master Plan');
  });

  it('flushes pending debounced save for file A to file A (never file B) and rejects transition writes', async () => {
    const fileA = await driveService.createDocumentFile('typo', 'Doc A', {
      title: 'Doc A',
      body: 'Initial A',
    });
    const fileB = await driveService.createDocumentFile('typo', 'Doc B', {
      title: 'Doc B',
      body: 'Initial B',
    });

    // Gate fileB's load so we can attempt a stale setData while fileB is still loading
    let resolveB!: (value: SampleDoc | null) => void;
    const origGetDocument = driveService.getDocument.bind(driveService);
    vi.spyOn(driveService, 'getDocument').mockImplementation((id: string) => {
      if (id === fileB.id) {
        return new Promise<SampleDoc | null>((resolve) => {
          resolveB = resolve;
        }) as ReturnType<typeof driveService.getDocument>;
      }
      return origGetDocument(id);
    });

    const state: {
      hook: UseAppDocumentResult<SampleDoc> | null;
      switchFileId: ((id: string | null) => void) | null;
    } = { hook: null, switchFileId: null };

    function Harness() {
      const [fileId, setFileId] = React.useState<string | null>(fileA.id);
      state.switchFileId = setFileId;
      state.hook = useAppDocument<SampleDoc>(fileId, 1000);
      return null;
    }

    await act(async () => {
      root.render(React.createElement(WorkspaceProvider, null, React.createElement(Harness)));
    });
    await flushMicrotasks();

    expect(state.hook?.data?.body).toBe('Initial A');

    // Queue a debounced edit on file A (not flushed yet because debounceMs=1000)
    await act(async () => {
      state.hook?.setData((prev) => ({ ...prev, body: 'Edited A' }));
    });
    expect(state.hook?.saving).toBe(true);

    // Switch immediately to file B while A's debounced save is still pending
    await act(async () => {
      state.switchFileId?.(fileB.id);
    });

    // Immediately after switching, B is still loading (data=null, loading=true)
    expect(state.hook?.data).toBeNull();
    expect(state.hook?.loading).toBe(true);

    // Attempting setData during the transition MUST NOT overwrite B with A's data or a stale payload
    await act(async () => {
      state.hook?.setData((prev) => ({ ...prev, body: 'Corrupted B' }));
      state.hook?.setData({ title: 'Stale A', body: 'Should Not Land In B' });
    });

    // Now finish loading B
    await act(async () => {
      resolveB({ title: 'Doc B', body: 'Initial B' });
    });
    await flushMicrotasks();

    expect(state.hook?.loading).toBe(false);
    expect(state.hook?.data?.body).toBe('Initial B');

    // Check IndexedDB directly: A received its flushed edit, B is completely intact!
    const storedA = await origGetDocument<SampleDoc>(fileA.id);
    const storedB = await origGetDocument<SampleDoc>(fileB.id);
    expect(storedA?.body).toBe('Edited A');
    expect(storedB?.body).toBe('Initial B');
  });

  it('ignores out-of-order stale async getDocument resolutions on rapid file switches', async () => {
    const fileA = await driveService.createDocumentFile('typo', 'Slow A', {
      title: 'Slow A',
      body: 'Body A',
    });
    const fileB = await driveService.createDocumentFile('typo', 'Fast B', {
      title: 'Fast B',
      body: 'Body B',
    });

    let resolveA!: (value: SampleDoc | null) => void;
    let resolveB!: (value: SampleDoc | null) => void;
    vi.spyOn(driveService, 'getDocument').mockImplementation((id: string) => {
      if (id === fileA.id) {
        return new Promise<SampleDoc | null>((resolve) => {
          resolveA = resolve;
        }) as ReturnType<typeof driveService.getDocument>;
      }
      return new Promise<SampleDoc | null>((resolve) => {
        resolveB = resolve;
      }) as ReturnType<typeof driveService.getDocument>;
    });

    const state: {
      hook: UseAppDocumentResult<SampleDoc> | null;
      switchFileId: ((id: string | null) => void) | null;
    } = { hook: null, switchFileId: null };

    function Harness() {
      const [fileId, setFileId] = React.useState<string | null>(fileA.id);
      state.switchFileId = setFileId;
      state.hook = useAppDocument<SampleDoc>(fileId, 300);
      return null;
    }

    await act(async () => {
      root.render(React.createElement(WorkspaceProvider, null, React.createElement(Harness)));
    });

    // Switch to B before A resolves
    await act(async () => {
      state.switchFileId?.(fileB.id);
    });

    // B resolves first
    await act(async () => {
      resolveB({ title: 'Fast B', body: 'Body B' });
    });
    await flushMicrotasks(4);

    expect(state.hook?.loading).toBe(false);
    expect(state.hook?.data?.body).toBe('Body B');

    // Now stale A resolves late — must be completely ignored!
    await act(async () => {
      resolveA({ title: 'Slow A', body: 'Body A' });
    });
    await flushMicrotasks(4);

    expect(state.hook?.loading).toBe(false);
    expect(state.hook?.data?.body).toBe('Body B');
  });

  it('preserves flushed edits across rapid A -> B -> A switches', async () => {
    const fileA = await driveService.createDocumentFile('typo', 'Rapid A', {
      title: 'Rapid A',
      body: 'Original A',
    });
    const fileB = await driveService.createDocumentFile('typo', 'Rapid B', {
      title: 'Rapid B',
      body: 'Original B',
    });

    const state: {
      hook: UseAppDocumentResult<SampleDoc> | null;
      switchFileId: ((id: string | null) => void) | null;
    } = { hook: null, switchFileId: null };

    function Harness() {
      const [fileId, setFileId] = React.useState<string | null>(fileA.id);
      state.switchFileId = setFileId;
      state.hook = useAppDocument<SampleDoc>(fileId, 1000);
      return null;
    }

    await act(async () => {
      root.render(React.createElement(WorkspaceProvider, null, React.createElement(Harness)));
    });
    await flushMicrotasks();

    // Edit A (debounced), switch A -> B -> A immediately
    await act(async () => {
      state.hook?.setData((prev) => ({ ...prev, body: 'Edited Before Rapid Switch' }));
    });
    await act(async () => {
      state.switchFileId?.(fileB.id);
    });
    await act(async () => {
      state.switchFileId?.(fileA.id);
    });
    await flushMicrotasks();

    expect(state.hook?.loading).toBe(false);
    expect(state.hook?.data?.body).toBe('Edited Before Rapid Switch');
  });
});
