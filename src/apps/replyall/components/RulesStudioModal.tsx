import { useMemo, useState } from 'react';
import { Copy, Pencil, Play, Plus, Trash2, Wand2, X } from 'lucide-react';
import { Modal } from '@/components';
import { uid, type EmailThread, type MailRule } from '@/core';
import { doesThreadMatchRule } from '@/engines/macros';
import { DEFAULT_MAIL_LABELS } from '../helpers';

export interface RulesStudioModalProps {
  open: boolean;
  onClose: () => void;
  rules: MailRule[];
  threads: EmailThread[];
  onChangeRules: (nextRules: MailRule[]) => void;
  onRunRulesNow: () => void;
}

type RuleCondition = MailRule['conditions'][number];
type RuleAction = MailRule['actions'][number];

function buildBlankRule(): MailRule {
  return {
    id: uid('rule'),
    name: '',
    enabled: true,
    matchMode: 'all',
    conditions: [{ field: 'subject', operator: 'contains', value: '' }],
    actions: [{ kind: 'addLabel', value: 'Urgent' }],
    stopProcessing: false,
  };
}

export function RulesStudioModal({
  open,
  onClose,
  rules,
  threads,
  onChangeRules,
  onRunRulesNow,
}: RulesStudioModalProps) {
  const [editingRule, setEditingRule] = useState<MailRule | null>(null);
  const [isNew, setIsNew] = useState(false);

  const nonTrashThreads = useMemo(
    () => threads.filter((t) => t.folder !== 'trash'),
    [threads],
  );

  const matchCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const rule of rules) {
      const checkRule = { ...rule, enabled: true };
      counts[rule.id] = nonTrashThreads.filter((t) => doesThreadMatchRule(t, checkRule)).length;
    }
    return counts;
  }, [nonTrashThreads, rules]);

  const draftMatches = useMemo(() => {
    if (!editingRule) return [];
    const previewRule = { ...editingRule, enabled: true };
    return nonTrashThreads.filter((t) => doesThreadMatchRule(t, previewRule));
  }, [editingRule, nonTrashThreads]);

  const startNewRule = () => {
    setIsNew(true);
    setEditingRule(buildBlankRule());
  };

  const startEditRule = (rule: MailRule) => {
    setIsNew(false);
    setEditingRule({
      ...rule,
      conditions: rule.conditions.map((c) => ({ ...c })),
      actions: rule.actions.map((a) => ({ ...a })),
    });
  };

  const saveEditingRule = () => {
    if (!editingRule) return;
    const cleanedName = editingRule.name.trim() || 'Untitled Inbox Rule';
    const cleaned: MailRule = {
      ...editingRule,
      name: cleanedName,
      conditions: editingRule.conditions.filter(
        (c) => c.field === 'hasAttachment' || c.operator === 'isTrue' || c.value.trim().length > 0,
      ),
      actions: editingRule.actions.filter(
        (a) => a.kind !== 'addLabel' || (a.value ?? '').trim().length > 0,
      ),
    };
    if (cleaned.conditions.length === 0) {
      cleaned.conditions = [{ field: 'any', operator: 'contains', value: 'urgent' }];
    }
    if (cleaned.actions.length === 0) {
      cleaned.actions = [{ kind: 'star' }];
    }

    if (isNew) {
      onChangeRules([...rules, cleaned]);
    } else {
      onChangeRules(rules.map((r) => (r.id === cleaned.id ? cleaned : r)));
    }
    setEditingRule(null);
    setIsNew(false);
  };

  const toggleRule = (id: string) => {
    onChangeRules(rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)));
  };

  const duplicateRule = (rule: MailRule) => {
    const copy: MailRule = {
      ...rule,
      id: uid('rule'),
      name: `${rule.name} (Copy)`,
      conditions: rule.conditions.map((c) => ({ ...c })),
      actions: rule.actions.map((a) => ({ ...a })),
    };
    onChangeRules([...rules, copy]);
  };

  const deleteRule = (id: string) => {
    onChangeRules(rules.filter((r) => r.id !== id));
    if (editingRule?.id === id) {
      setEditingRule(null);
    }
  };

  const updateCondition = (idx: number, patch: Partial<RuleCondition>) => {
    setEditingRule((prev) => {
      if (!prev) return prev;
      const next = prev.conditions.map((c, i) => (i === idx ? { ...c, ...patch } : c));
      return { ...prev, conditions: next };
    });
  };

  const updateAction = (idx: number, patch: Partial<RuleAction>) => {
    setEditingRule((prev) => {
      if (!prev) return prev;
      const next = prev.actions.map((a, i) => (i === idx ? { ...a, ...patch } : a));
      return { ...prev, actions: next };
    });
  };

  const formatActionSummary = (act: RuleAction): string => {
    switch (act.kind) {
      case 'addLabel':
        return `Label "${act.value || 'Tag'}"`;
      case 'star':
        return 'Star';
      case 'archive':
        return 'Archive';
      case 'markRead':
        return 'Mark Read';
      case 'snooze':
        return 'Snooze 24h';
      case 'mute':
        return 'Mute';
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Inbox Rules Studio"
      subtitle="Multi-condition automatic triage rules that evaluate incoming mail and existing threads."
      size="lg"
      footer={
        <>
          <button
            type="button"
            className="br-btn br-btn-subtle"
            style={{ marginRight: 'auto' }}
            onClick={startNewRule}
          >
            <Plus size={14} /> New Rule
          </button>
          <button type="button" className="br-btn br-btn-ghost" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="br-btn br-btn-primary ra-compose-primary"
            onClick={onRunRulesNow}
          >
            <Play size={14} /> Run Rules Now
          </button>
        </>
      }
    >
      {editingRule && (
        <div className="ra-rule-editor" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 13.5 }}>
              <Wand2 size={15} style={{ color: 'var(--app-replyall)' }} />
              <span>{isNew ? 'Create Inbox Rule' : 'Edit Inbox Rule'}</span>
            </div>
            <span className="br-pill br-pill-accent br-tabular">
              Matches {draftMatches.length} {draftMatches.length === 1 ? 'thread' : 'threads'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 170px', gap: 8 }}>
            <input
              type="text"
              className="br-input br-input-sm"
              placeholder="Rule name (e.g. Flag Passive-Aggressive Phrases)"
              value={editingRule.name}
              onChange={(e) => setEditingRule({ ...editingRule, name: e.target.value })}
              autoFocus
            />
            <select
              className="br-select"
              style={{ height: 28, padding: '0 8px', fontSize: 12.5 }}
              value={editingRule.matchMode}
              onChange={(e) =>
                setEditingRule({ ...editingRule, matchMode: e.target.value as 'all' | 'any' })
              }
            >
              <option value="all">Match ALL conditions</option>
              <option value="any">Match ANY condition</option>
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Conditions
            </div>
            {editingRule.conditions.map((cond, idx) => (
              <div key={idx} className="ra-rule-row">
                <select
                  className="br-select"
                  style={{ height: 28, padding: '0 7px', fontSize: 12 }}
                  value={cond.field}
                  onChange={(e) => {
                    const field = e.target.value as RuleCondition['field'];
                    updateCondition(idx, {
                      field,
                      operator: field === 'hasAttachment' ? 'isTrue' : cond.operator === 'isTrue' ? 'contains' : cond.operator,
                      value: field === 'hasAttachment' ? 'true' : cond.value,
                    });
                  }}
                >
                  <option value="subject">Subject</option>
                  <option value="sender">Sender</option>
                  <option value="body">Body</option>
                  <option value="any">Any Text</option>
                  <option value="hasAttachment">Has Attachment</option>
                </select>

                <select
                  className="br-select"
                  style={{ height: 28, padding: '0 7px', fontSize: 12 }}
                  value={cond.operator}
                  onChange={(e) =>
                    updateCondition(idx, { operator: e.target.value as RuleCondition['operator'] })
                  }
                >
                  {cond.field === 'hasAttachment' ? (
                    <option value="isTrue">is true</option>
                  ) : (
                    <>
                      <option value="contains">contains</option>
                      <option value="notContains">does not contain</option>
                      <option value="equals">equals</option>
                      <option value="startsWith">starts with</option>
                    </>
                  )}
                </select>

                {cond.field === 'hasAttachment' ? (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', paddingLeft: 6 }}>
                    Thread has 1+ attachment
                  </span>
                ) : (
                  <input
                    type="text"
                    className="br-input br-input-sm"
                    placeholder="keyword or address…"
                    value={cond.value}
                    onChange={(e) => updateCondition(idx, { value: e.target.value })}
                  />
                )}

                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  disabled={editingRule.conditions.length <= 1}
                  onClick={() =>
                    setEditingRule({
                      ...editingRule,
                      conditions: editingRule.conditions.filter((_, i) => i !== idx),
                    })
                  }
                  aria-label="Remove condition"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            <div>
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-xs"
                onClick={() =>
                  setEditingRule({
                    ...editingRule,
                    conditions: [
                      ...editingRule.conditions,
                      { field: 'body', operator: 'contains', value: '' },
                    ],
                  })
                }
              >
                <Plus size={12} /> Add Condition
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
              Actions
            </div>
            {editingRule.actions.map((act, idx) => (
              <div key={idx} className="ra-rule-action-row">
                <select
                  className="br-select"
                  style={{ height: 28, padding: '0 7px', fontSize: 12 }}
                  value={act.kind}
                  onChange={(e) => {
                    const kind = e.target.value as RuleAction['kind'];
                    updateAction(idx, {
                      kind,
                      value: kind === 'addLabel' ? act.value || 'Urgent' : undefined,
                    });
                  }}
                >
                  <option value="addLabel">Add Label</option>
                  <option value="star">Star Thread</option>
                  <option value="archive">Archive</option>
                  <option value="markRead">Mark as Read</option>
                  <option value="snooze">Snooze 24 Hours</option>
                  <option value="mute">Mute Thread</option>
                </select>

                {act.kind === 'addLabel' ? (
                  <input
                    type="text"
                    className="br-input br-input-sm"
                    list="ra-rule-label-suggestions"
                    placeholder="Label name…"
                    value={act.value ?? ''}
                    onChange={(e) => updateAction(idx, { value: e.target.value })}
                  />
                ) : (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)', paddingLeft: 6 }}>
                    Applied automatically when matched
                  </span>
                )}

                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  disabled={editingRule.actions.length <= 1}
                  onClick={() =>
                    setEditingRule({
                      ...editingRule,
                      actions: editingRule.actions.filter((_, i) => i !== idx),
                    })
                  }
                  aria-label="Remove action"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            <datalist id="ra-rule-label-suggestions">
              {DEFAULT_MAIL_LABELS.map((lbl) => (
                <option key={lbl} value={lbl} />
              ))}
            </datalist>
            <div>
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-xs"
                onClick={() =>
                  setEditingRule({
                    ...editingRule,
                    actions: [...editingRule.actions, { kind: 'star' }],
                  })
                }
              >
                <Plus size={12} /> Add Action
              </button>
            </div>
          </div>

          {draftMatches.length > 0 && (
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', padding: '6px 9px', borderRadius: 'var(--radius-xs)', background: 'var(--bg-surface-subtle)' }}>
              <strong>Live preview:</strong>{' '}
              {draftMatches
                .slice(0, 3)
                .map((t) => `"${t.subject}"`)
                .join(' · ')}
              {draftMatches.length > 3 ? ` +${draftMatches.length - 3} more` : ''}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 4 }}>
            <label className="ra-checkbox-label" style={{ fontSize: 12 }}>
              <input
                type="checkbox"
                checked={Boolean(editingRule.stopProcessing)}
                onChange={(e) =>
                  setEditingRule({ ...editingRule, stopProcessing: e.target.checked })
                }
              />
              <span>Stop evaluating further rules on match</span>
            </label>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="br-btn br-btn-ghost br-btn-sm"
                onClick={() => setEditingRule(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="br-btn br-btn-primary br-btn-sm ra-compose-primary"
                onClick={saveEditingRule}
              >
                Save Rule
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="ra-rules-list">
        {rules.length === 0 ? (
          <div className="br-recent-empty">
            No inbox rules yet. Click <strong>New Rule</strong> to automate your triage.
          </div>
        ) : (
          rules.map((rule) => {
            const count = matchCounts[rule.id] ?? 0;
            return (
              <div key={rule.id} className="ra-rule-card" data-disabled={!rule.enabled}>
                <div className="ra-rule-card-top">
                  <label className="ra-checkbox-label" style={{ fontWeight: 600, fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={() => toggleRule(rule.id)}
                    />
                    <span>{rule.name}</span>
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span className="br-pill br-tabular">
                      Matches {count} {count === 1 ? 'thread' : 'threads'}
                    </span>
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      title="Edit rule"
                      onClick={() => startEditRule(rule)}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      title="Duplicate rule"
                      onClick={() => duplicateRule(rule)}
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      title="Delete rule"
                      onClick={() => deleteRule(rule.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  <strong>When {rule.matchMode.toUpperCase()}:</strong>{' '}
                  {rule.conditions
                    .map((c) =>
                      c.field === 'hasAttachment'
                        ? 'has attachment'
                        : `${c.field} ${c.operator} "${c.value}"`,
                    )
                    .join(rule.matchMode === 'all' ? ' AND ' : ' OR ')}
                  {' → '}
                  <strong>{rule.actions.map(formatActionSummary).join(', ')}</strong>
                  {rule.stopProcessing ? ' · stops' : ''}
                </div>
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
}
