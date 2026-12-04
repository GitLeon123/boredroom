import type { EmailThread, MailRule } from '@/core/models';
import type { InboxRuleEvaluationResult, MacroAction } from './types';

export const DEFAULT_INBOX_RULES: readonly MailRule[] = [
  {
    id: 'rule-urgent-star',
    name: 'Star & Tag Urgent Emails',
    enabled: true,
    matchMode: 'any',
    conditions: [
      { field: 'subject', operator: 'contains', value: 'urgent' },
      { field: 'subject', operator: 'contains', value: 'asap' },
    ],
    actions: [
      { kind: 'addLabel', value: 'Urgent' },
      { kind: 'star' },
    ],
  },
  {
    id: 'rule-per-my-last-email',
    name: "Flag 'Per My Last Email'",
    enabled: true,
    matchMode: 'any',
    conditions: [
      { field: 'body', operator: 'contains', value: 'per my last email' },
      { field: 'body', operator: 'contains', value: 'as previously stated' },
    ],
    actions: [
      { kind: 'addLabel', value: 'Spicy' },
      { kind: 'star' },
    ],
  },
  {
    id: 'rule-finance-attachments',
    name: 'Tag Finance Attachments',
    enabled: true,
    matchMode: 'all',
    conditions: [
      { field: 'any', operator: 'contains', value: 'budget' },
      { field: 'hasAttachment', operator: 'isTrue', value: 'true' },
    ],
    actions: [{ kind: 'addLabel', value: 'Finance' }],
  },
  {
    id: 'rule-auto-archive-newsletters',
    name: 'Auto-Archive Newsletters',
    enabled: true,
    matchMode: 'any',
    conditions: [
      { field: 'sender', operator: 'contains', value: 'newsletter' },
      { field: 'body', operator: 'contains', value: 'unsubscribe' },
    ],
    actions: [
      { kind: 'markRead' },
      { kind: 'archive' },
    ],
    stopProcessing: true,
  },
];

function extractThreadText(thread: EmailThread, field: MailRule['conditions'][number]['field']): string {
  switch (field) {
    case 'sender':
      return thread.messages
        .map((m) => `${m.fromName} ${m.fromEmail}`)
        .join(' ')
        .toLowerCase();
    case 'subject':
      return thread.subject.toLowerCase();
    case 'body':
      return `${thread.snippet} ${thread.messages.map((m) => m.bodyText).join(' ')}`.toLowerCase();
    case 'any':
      return [
        thread.subject,
        thread.snippet,
        ...thread.messages.map((m) => `${m.fromName} ${m.fromEmail} ${m.bodyText}`),
      ]
        .join(' ')
        .toLowerCase();
    case 'hasAttachment':
      return thread.attachments.length > 0 ? 'true' : 'false';
  }
}

export function matchesMailCondition(
  thread: EmailThread,
  cond: MailRule['conditions'][number],
): boolean {
  if (cond.field === 'hasAttachment') {
    const has = thread.attachments.length > 0;
    if (cond.operator === 'isTrue') return has;
    const expected = cond.value.trim().toLowerCase() !== 'false';
    return cond.operator === 'notContains' ? has !== expected : has === expected;
  }

  const haystack = extractThreadText(thread, cond.field);
  const needle = cond.value.trim().toLowerCase();

  switch (cond.operator) {
    case 'contains':
      return needle.length > 0 && haystack.includes(needle);
    case 'notContains':
      return needle.length === 0 || !haystack.includes(needle);
    case 'equals':
      return haystack.trim() === needle;
    case 'startsWith':
      return needle.length > 0 && haystack.trimStart().startsWith(needle);
    case 'isTrue':
      return haystack.trim().length > 0;
  }
}

export function doesThreadMatchRule(thread: EmailThread, rule: MailRule): boolean {
  if (!rule.enabled || rule.conditions.length === 0) return false;
  if (rule.matchMode === 'all') {
    return rule.conditions.every((c) => matchesMailCondition(thread, c));
  }
  return rule.conditions.some((c) => matchesMailCondition(thread, c));
}

/**
 * Evaluates all enabled MailRules against `threads`, returning immutably updated threads,
 * emitted MacroActions for trace/audit, and per-rule match counts.
 */
export function evaluateInboxRules(
  threads: EmailThread[],
  rules: readonly MailRule[],
): InboxRuleEvaluationResult {
  const actions: MacroAction[] = [];
  const matchedSet = new Set<string>();
  const ruleMatchCounts: Record<string, number> = {};

  for (const r of rules) {
    ruleMatchCounts[r.id] = 0;
  }

  const updatedThreads = threads.map((orig) => {
    // Only skip trash threads unless explicitly targeted; still preserve immutable copy
    if (orig.folder === 'trash') return orig;

    let current: EmailThread = {
      ...orig,
      labels: [...orig.labels],
    };

    for (const rule of rules) {
      if (!doesThreadMatchRule(current, rule)) continue;

      matchedSet.add(current.id);
      ruleMatchCounts[rule.id] = (ruleMatchCounts[rule.id] ?? 0) + 1;

      for (const act of rule.actions) {
        switch (act.kind) {
          case 'addLabel': {
            const label = (act.value ?? '').trim();
            if (label && !current.labels.includes(label)) {
              current = { ...current, labels: [...current.labels, label] };
              actions.push({
                type: 'replyall.addLabel',
                app: 'replyall',
                threadId: current.id,
                label,
                ruleId: rule.id,
                payload: { threadId: current.id, label, ruleId: rule.id },
              });
            }
            break;
          }
          case 'star': {
            if (!current.starred) {
              current = { ...current, starred: true };
            }
            actions.push({
              type: 'replyall.star',
              app: 'replyall',
              threadId: current.id,
              starred: true,
              ruleId: rule.id,
              payload: { threadId: current.id, starred: true, ruleId: rule.id },
            });
            break;
          }
          case 'archive': {
            if (current.folder !== 'archive') {
              current = { ...current, folder: 'archive' };
            }
            actions.push({
              type: 'replyall.archive',
              app: 'replyall',
              threadId: current.id,
              ruleId: rule.id,
              payload: { threadId: current.id, ruleId: rule.id },
            });
            break;
          }
          case 'markRead': {
            if (current.unread) {
              current = { ...current, unread: false };
            }
            actions.push({
              type: 'replyall.markRead',
              app: 'replyall',
              threadId: current.id,
              read: true,
              ruleId: rule.id,
              payload: { threadId: current.id, read: true, ruleId: rule.id },
            });
            break;
          }
          case 'snooze': {
            const until =
              act.value && !Number.isNaN(Date.parse(act.value))
                ? act.value
                : new Date(Date.now() + 24 * 3600_000).toISOString();
            current = { ...current, folder: 'snoozed', snoozedUntilIso: until };
            actions.push({
              type: 'replyall.snooze',
              app: 'replyall',
              threadId: current.id,
              until,
              ruleId: rule.id,
              payload: { threadId: current.id, until, ruleId: rule.id },
            });
            break;
          }
          case 'mute': {
            if (!current.muted) {
              current = { ...current, muted: true };
            }
            actions.push({
              type: 'replyall.mute',
              app: 'replyall',
              threadId: current.id,
              muted: true,
              ruleId: rule.id,
              payload: { threadId: current.id, muted: true, ruleId: rule.id },
            });
            break;
          }
        }
      }

      if (rule.stopProcessing) break;
    }

    return current;
  });

  const matchedThreadIds = Array.from(matchedSet);
  return {
    updatedThreads,
    actions,
    matchedThreadIds,
    matchedCount: matchedThreadIds.length,
    ruleMatchCounts,
  };
}
