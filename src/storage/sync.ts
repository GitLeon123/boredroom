import { uid } from '@/core';

export const SYNC_CHANNEL_NAME = 'boredroom-sync-v2';

export type SyncEventKind =
  | 'doc-updated'
  | 'meta-updated'
  | 'folder-updated'
  | 'settings-updated'
  | 'workspace-reset';

export interface SyncMessage {
  tabId: string;
  kind: SyncEventKind;
  fileId?: string;
}

export type SyncListener = (msg: SyncMessage) => void;

class WorkspaceSync {
  private readonly tabId = uid('tab');
  private channel: BroadcastChannel | null = null;
  private listeners = new Set<SyncListener>();

  private ensureChannel(): BroadcastChannel | null {
    if (typeof BroadcastChannel === 'undefined') return null;
    if (!this.channel) {
      this.channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      this.channel.onmessage = (event: MessageEvent<SyncMessage>) => {
        const msg = event.data;
        if (!msg || msg.tabId === this.tabId) return;
        for (const listener of this.listeners) {
          listener(msg);
        }
      };
    }
    return this.channel;
  }

  broadcast(kind: SyncEventKind, fileId?: string): void {
    const ch = this.ensureChannel();
    if (!ch) return;
    try {
      ch.postMessage({ tabId: this.tabId, kind, fileId } satisfies SyncMessage);
    } catch {
      // Ignore closed channel or serialization edge cases
    }
  }

  subscribe(listener: SyncListener): () => void {
    this.ensureChannel();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const workspaceSync = new WorkspaceSync();
