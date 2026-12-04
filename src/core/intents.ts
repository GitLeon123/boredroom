import type { AppId } from './apps';
import type { CellmateWorkbook, SlideDeck, SlideElement } from './models';

export type CrossAppIntent =
  | { type: 'open-file'; fileId: string; targetApp?: AppId; page?: number }
  | {
      type: 'open-in-typo';
      title: string;
      markdown?: string;
      tipTapJson?: Record<string, unknown>;
      linkedEventId?: string;
    }
  | {
      type: 'open-in-cellmate';
      title: string;
      csv?: string;
      workbook?: CellmateWorkbook;
    }
  | {
      type: 'open-in-slideways';
      title: string;
      deck?: SlideDeck;
      appendChart?: SlideElement['chartConfig'];
    }
  | { type: 'open-in-squint'; fileId: string; page?: number }
  | {
      type: 'clip-to-napkin';
      title: string;
      markdown: string;
      notebook?: string;
      tags?: string[];
      pdfCitation?: { fileId: string; fileName: string; page: number; excerpt: string };
    }
  | {
      type: 'compose-email';
      to?: string[];
      cc?: string[];
      subject?: string;
      bodyHtml?: string;
      bodyText?: string;
      attachmentFileIds?: string[];
    }
  | {
      type: 'schedule-in-overbook';
      title: string;
      date?: string;
      startMinutes?: number;
      durationMinutes?: number;
      attendees?: string[];
      notes?: string;
      linkedDocId?: string;
    }
  | { type: 'run-macro'; macroId?: string; script?: string; targetApp?: AppId }
  | {
      type: 'embed-chart-in-typo';
      fileId: string;
      sheetName: string;
      chartId: string;
      title: string;
      data: { label: string; value: number }[];
      kind: string;
    }
  | { type: 'load-redtape-hash'; encodedPayload: string };

export function getIntentTargetApp(intent: CrossAppIntent): AppId | null {
  switch (intent.type) {
    case 'open-file':
      return intent.targetApp ?? null;
    case 'open-in-typo':
    case 'embed-chart-in-typo':
      return 'typo';
    case 'open-in-cellmate':
      return 'cellmate';
    case 'open-in-slideways':
      return 'slideways';
    case 'open-in-squint':
      return 'squint';
    case 'clip-to-napkin':
      return 'napkin';
    case 'compose-email':
      return 'replyall';
    case 'schedule-in-overbook':
      return 'overbook';
    case 'load-redtape-hash':
      return 'redtape';
    case 'run-macro':
      return intent.targetApp ?? null;
  }
}

export type IntentListener = (intent: CrossAppIntent) => void;

export class IntentBus {
  private queues = new Map<AppId, CrossAppIntent[]>();
  private listeners = new Map<AppId, Set<IntentListener>>();
  private globalListeners = new Set<IntentListener>();

  dispatch(intent: CrossAppIntent, explicitTarget?: AppId): void {
    const target = explicitTarget ?? getIntentTargetApp(intent);

    // Notify global listeners (e.g., AppShell navigation hooks)
    for (const listener of this.globalListeners) {
      listener(intent);
    }

    if (!target) return;

    const appListeners = this.listeners.get(target);
    if (appListeners && appListeners.size > 0) {
      for (const listener of appListeners) {
        listener(intent);
      }
      return;
    }

    // Target app is not mounted yet (lazy-loaded route); queue until it subscribes!
    const existing = this.queues.get(target) ?? [];
    existing.push(intent);
    this.queues.set(target, existing);
  }

  subscribe(app: AppId, listener: IntentListener): () => void {
    let set = this.listeners.get(app);
    if (!set) {
      set = new Set();
      this.listeners.set(app, set);
    }
    set.add(listener);

    // Flush any queued intents immediately to the newly mounted consumer
    const pending = this.queues.get(app);
    if (pending && pending.length > 0) {
      this.queues.delete(app);
      for (const intent of pending) {
        listener(intent);
      }
    }

    return () => {
      const current = this.listeners.get(app);
      if (current) {
        current.delete(listener);
        if (current.size === 0) {
          this.listeners.delete(app);
        }
      }
    };
  }

  subscribeAll(listener: IntentListener): () => void {
    this.globalListeners.add(listener);
    return () => {
      this.globalListeners.delete(listener);
    };
  }

  pendingCount(app: AppId): number {
    return this.queues.get(app)?.length ?? 0;
  }

  clear(): void {
    this.queues.clear();
  }
}

export function createIntentBus(): IntentBus {
  return new IntentBus();
}

export const intentBus = new IntentBus();
