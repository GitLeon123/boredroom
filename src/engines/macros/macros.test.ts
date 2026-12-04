import { describe, expect, it } from 'vitest';
import type { EmailThread } from '@/core/models';
import {
  DEFAULT_INBOX_RULES,
  evaluateInboxRules,
  MacroRecorder,
  runMacroScript,
  STARTER_MACROS,
} from './index';

describe('Macro Engine — Runner, Sandbox, Recorder & Starter Library', () => {
  it('executes every built-in starter macro cleanly with zero errors and pure local-first copy', () => {
    expect(STARTER_MACROS.length).toBeGreaterThanOrEqual(6);
    const forbiddenLegacy = [
      ['r', 'u', 's', 't'].join(''),
      ['w', 'a', 's', 'm'].join(''),
      ['w', 'e', 'b', 'a', 's', 's', 'e', 'm', 'b', 'l', 'y'].join(''),
    ];
    for (const macro of STARTER_MACROS) {
      const combined = `${macro.name} ${macro.description} ${macro.humorNote} ${macro.toastQuip} ${macro.script}`.toLowerCase();
      for (const word of forbiddenLegacy) {
        expect(combined).not.toContain(word);
      }

      const res = runMacroScript(macro.script, {
        app: macro.targetApp === 'any' ? undefined : macro.targetApp,
      });
      expect(res.ok).toBe(true);
      expect(res.actions.length).toBeGreaterThan(0);
      expect(res.trace.length).toBeGreaterThan(0);
      expect(res.stepsExecuted).toBeGreaterThan(0);
    }
  });

  it('enforces sandbox security and 10k step budget against infinite loops', () => {
    const loopRes = runMacroScript('while (true) { let x = 1; }', { maxSteps: 200 });
    expect(loopRes.ok).toBe(false);
    expect(loopRes.error?.kind).toBe('stepBudget');
    expect(loopRes.error?.quip).toContain('fan');

    const secRes = runMacroScript('window.alert("hack");');
    expect(secRes.ok).toBe(false);
    expect(secRes.error?.kind).toBe('security');

    const fetchRes = runMacroScript('fetch("https://example.com");');
    expect(fetchRes.ok).toBe(false);
    expect(fetchRes.error?.kind).toBe('security');

    const syntaxRes = runMacroScript('if (true { sheet.setCell("A1", 1); }');
    expect(syntaxRes.ok).toBe(false);
    expect(syntaxRes.error?.kind).toBe('syntax');
  });

  it('supports JSON action arrays, cross-app hooks, and Jargon Detox', () => {
    const jsonRes = runMacroScript(
      JSON.stringify([
        { type: 'cellmate.setCell', payload: { cell: 'A1', value: 'Coffee' } },
        { type: 'global.confetti', payload: {} },
      ]),
    );
    expect(jsonRes.ok).toBe(true);
    expect(jsonRes.actions).toHaveLength(2);

    const detoxRes = runMacroScript('doc.jargonDetox();');
    expect(detoxRes.ok).toBe(true);
    expect(detoxRes.actions.length).toBeGreaterThanOrEqual(8);
    expect(detoxRes.actions.some((a) => a.find === 'circle back' && a.replace === 'follow up')).toBe(
      true,
    );
  });

  it('records actions and round-trips to runnable JS macro script', () => {
    const rec = new MacroRecorder();
    expect(rec.record({ type: 'global.confetti' })).toBe(false); // Not started yet

    rec.start();
    rec.record({ type: 'cellmate.setCell', payload: { cell: 'A1', value: 'Budget' } });
    rec.record({ type: 'cellmate.setFormula', payload: { cell: 'B1', formula: '=SUM(B2:B5)' } });
    rec.record({ type: 'cellmate.formatRange', payload: { range: 'A1:B1', bold: true } });
    rec.record({ type: 'global.confetti' });
    rec.undoLast();
    rec.record({ type: 'global.toast', payload: { title: 'Done', level: 'success' } });
    rec.stop();

    const script = rec.toScript();
    const rerun = runMacroScript(script);
    expect(rerun.ok).toBe(true);
    expect(rerun.actions.map((a) => a.type)).toEqual([
      'cellmate.setCell',
      'cellmate.setFormula',
      'cellmate.formatRange',
      'global.toast',
    ]);
  });
});

describe('Inbox Rules Engine', () => {
  const sampleThreads: EmailThread[] = [
    {
      id: 't1',
      subject: 'Q4 Timeline Question',
      snippet: 'Per my last email, the deadline was Friday.',
      folder: 'inbox',
      category: 'important',
      labels: [],
      unread: true,
      starred: false,
      muted: false,
      attachments: [],
      messages: [
        {
          id: 'm1',
          fromName: 'Jordan',
          fromEmail: 'jordan@acme.local',
          to: ['you@local.workspace'],
          cc: [],
          timestampIso: '2026-12-04T09:00:00Z',
          bodyText: 'Hi team, per my last email please confirm the launch signoff.',
          isOutgoing: false,
        },
      ],
      updatedAt: '2026-12-04T09:00:00Z',
    },
    {
      id: 't2',
      subject: 'URGENT: Q4 Budget Approval',
      snippet: 'Attached revised spreadsheet',
      folder: 'inbox',
      category: 'team',
      labels: [],
      unread: true,
      starred: false,
      muted: false,
      attachments: [{ name: 'Q4_Budget.xlsx', sizeBytes: 12000, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }],
      messages: [
        {
          id: 'm2',
          fromName: 'Priya',
          fromEmail: 'priya@acme.local',
          to: ['you@local.workspace'],
          cc: [],
          timestampIso: '2026-12-04T09:15:00Z',
          bodyText: 'Please review the attached Q4 budget deck.',
          isOutgoing: false,
        },
      ],
      updatedAt: '2026-12-04T09:15:00Z',
    },
    {
      id: 't3',
      subject: 'Weekly Snack Digest',
      snippet: 'Click to unsubscribe anytime',
      folder: 'inbox',
      category: 'chaos',
      labels: [],
      unread: true,
      starred: false,
      muted: false,
      attachments: [],
      messages: [
        {
          id: 'm3',
          fromName: 'Snack Newsletter',
          fromEmail: 'newsletter@snacks.local',
          to: ['you@local.workspace'],
          cc: [],
          timestampIso: '2026-12-04T08:00:00Z',
          bodyText: 'New oat milk arrived. Unsubscribe here.',
          isOutgoing: false,
        },
      ],
      updatedAt: '2026-12-04T08:00:00Z',
    },
  ];

  it("evaluates multi-condition ALL/ANY rules including Flag 'Per My Last Email' -> Spicy + Star", () => {
    const res = evaluateInboxRules(sampleThreads, DEFAULT_INBOX_RULES);
    expect(res.matchedCount).toBe(3);

    const t1 = res.updatedThreads.find((t) => t.id === 't1')!;
    expect(t1.labels).toContain('Spicy');
    expect(t1.starred).toBe(true);

    const t2 = res.updatedThreads.find((t) => t.id === 't2')!;
    expect(t2.labels).toContain('Urgent');
    expect(t2.labels).toContain('Finance');
    expect(t2.starred).toBe(true);

    const t3 = res.updatedThreads.find((t) => t.id === 't3')!;
    expect(t3.unread).toBe(false);
    expect(t3.folder).toBe('archive');
  });
});
