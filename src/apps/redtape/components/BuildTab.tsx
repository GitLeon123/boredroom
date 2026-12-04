import React, { memo, useCallback, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  GitBranch,
  GripVertical,
  LayoutTemplate,
  MessageSquareText,
  PartyPopper,
  PenTool,
  Plus,
  ScrollText,
  SeparatorHorizontal,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ColorSwatchPicker, Popover, SegmentedControl } from '@/components';
import type { FormQuestion, FormQuestionKind, RedTapeForm } from '@/core';
import {
  FORM_ACCENT_SWATCHES,
  LOGIC_OPERATOR_OPTIONS,
  convertQuestionKind,
  createQuestion,
  duplicateQuestion,
  getFieldMeta,
  getSuggestedValuesForQuestion,
  isChoiceKind,
  type LogicOperator,
} from '../utils';
import { FieldKindIcon, FieldTypePickerMenu } from './FieldTypePicker';

export interface BuildTabProps {
  form: RedTapeForm;
  onUpdateForm: (updater: (prev: RedTapeForm) => RedTapeForm) => void;
  onOpenTemplates: () => void;
  onLoadSampleSurvey: () => void;
}

interface QuestionBuilderCardProps {
  question: FormQuestion;
  index: number;
  displayNumber: number;
  totalCount: number;
  earlierQuestions: readonly FormQuestion[];
  formTitle: string;
  isDragging: boolean;
  dropPosition: 'above' | 'below' | null;
  onChangeQuestion: (id: string, updater: (prev: FormQuestion) => FormQuestion) => void;
  onMoveQuestion: (id: string, dir: -1 | 1) => void;
  onDuplicateQuestion: (id: string) => void;
  onDeleteQuestion: (id: string) => void;
  onDragStartCard: (id: string) => void;
  onDragOverCard: (e: React.DragEvent<HTMLDivElement>, targetId: string) => void;
  onDropOnCard: (targetId: string) => void;
  onDragEndCard: () => void;
}

const QuestionBuilderCard = memo(function QuestionBuilderCard({
  question,
  index,
  displayNumber,
  totalCount,
  earlierQuestions,
  formTitle,
  isDragging,
  dropPosition,
  onChangeQuestion,
  onMoveQuestion,
  onDuplicateQuestion,
  onDeleteQuestion,
  onDragStartCard,
  onDragOverCard,
  onDropOnCard,
  onDragEndCard,
}: QuestionBuilderCardProps) {
  const [logicOpen, setLogicOpen] = useState(Boolean(question.conditions && question.conditions.length > 0));
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const [dragOptIdx, setDragOptIdx] = useState<number | null>(null);
  const [dragColIdx, setDragColIdx] = useState<number | null>(null);

  const meta = getFieldMeta(question.kind);
  const activeConditions = question.conditions ?? [];
  const hasLogic = activeConditions.length > 0;
  const answerableEarlier = earlierQuestions.filter((q) => q.kind !== 'section_break');
  const canHaveLogic = answerableEarlier.length > 0;

  const update = useCallback(
    (patch: Partial<FormQuestion>) => {
      onChangeQuestion(question.id, (prev) => ({ ...prev, ...patch }));
    },
    [onChangeQuestion, question.id],
  );

  const handleToggleLogicPanel = () => {
    if (!logicOpen && activeConditions.length === 0 && answerableEarlier.length > 0) {
      const firstSrc = answerableEarlier[answerableEarlier.length - 1];
      const suggested = getSuggestedValuesForQuestion(firstSrc);
      onChangeQuestion(question.id, (prev) => ({
        ...prev,
        logicMode: prev.logicMode ?? 'all',
        conditions: [
          {
            sourceQuestionId: firstSrc.id,
            operator: 'equals',
            value: suggested?.[0] ?? '',
          },
        ],
      }));
      setLogicOpen(true);
    } else {
      setLogicOpen((v) => !v);
    }
  };

  const handleAddCondition = () => {
    if (answerableEarlier.length === 0) return;
    const src = answerableEarlier[answerableEarlier.length - 1];
    const suggested = getSuggestedValuesForQuestion(src);
    onChangeQuestion(question.id, (prev) => ({
      ...prev,
      logicMode: prev.logicMode ?? 'all',
      conditions: [
        ...(prev.conditions ?? []),
        {
          sourceQuestionId: src.id,
          operator: 'equals',
          value: suggested?.[0] ?? '',
        },
      ],
    }));
  };

  const handleUpdateCondition = (
    condIdx: number,
    patch: Partial<NonNullable<FormQuestion['conditions']>[number]>,
  ) => {
    onChangeQuestion(question.id, (prev) => {
      const next = [...(prev.conditions ?? [])];
      if (!next[condIdx]) return prev;
      const updated = { ...next[condIdx], ...patch };
      if (patch.sourceQuestionId && patch.sourceQuestionId !== next[condIdx].sourceQuestionId) {
        const srcQ = answerableEarlier.find((q) => q.id === patch.sourceQuestionId);
        const suggested = getSuggestedValuesForQuestion(srcQ);
        updated.value = suggested?.[0] ?? '';
      }
      next[condIdx] = updated;
      return { ...prev, conditions: next };
    });
  };

  const handleRemoveCondition = (condIdx: number) => {
    onChangeQuestion(question.id, (prev) => {
      const next = (prev.conditions ?? []).filter((_, i) => i !== condIdx);
      if (next.length === 0) setLogicOpen(false);
      return { ...prev, conditions: next.length > 0 ? next : undefined };
    });
  };

  const handleOptionChange = (optIdx: number, val: string) => {
    onChangeQuestion(question.id, (prev) => {
      const next = [...prev.options];
      next[optIdx] = val;
      return { ...prev, options: next };
    });
  };

  const handleOptionRemove = (optIdx: number) => {
    onChangeQuestion(question.id, (prev) => {
      if (prev.options.length <= 1) return prev;
      return { ...prev, options: prev.options.filter((_, i) => i !== optIdx) };
    });
  };

  const handleOptionAdd = (label?: string) => {
    onChangeQuestion(question.id, (prev) => ({
      ...prev,
      options: [...prev.options, label ?? `Option ${prev.options.length + 1}`],
    }));
  };

  const handleOptionReorder = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    onChangeQuestion(question.id, (prev) => {
      const next = [...prev.options];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, options: next };
    });
  };

  const handleMatrixColChange = (colIdx: number, val: string) => {
    onChangeQuestion(question.id, (prev) => {
      const cols = [...(prev.matrixColumns ?? ['Poor', 'Fair', 'Good', 'Great'])];
      cols[colIdx] = val;
      return { ...prev, matrixColumns: cols };
    });
  };

  const handleMatrixColRemove = (colIdx: number) => {
    onChangeQuestion(question.id, (prev) => {
      const cols = prev.matrixColumns ?? ['Poor', 'Fair', 'Good', 'Great'];
      if (cols.length <= 2) return prev;
      return { ...prev, matrixColumns: cols.filter((_, i) => i !== colIdx) };
    });
  };

  const handleMatrixColAdd = () => {
    onChangeQuestion(question.id, (prev) => {
      const cols = prev.matrixColumns ?? ['Poor', 'Fair', 'Good', 'Great'];
      return { ...prev, matrixColumns: [...cols, `Scale ${cols.length + 1}`] };
    });
  };

  const handleMatrixColReorder = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    onChangeQuestion(question.id, (prev) => {
      const cols = [...(prev.matrixColumns ?? ['Poor', 'Fair', 'Good', 'Great'])];
      const [moved] = cols.splice(fromIdx, 1);
      cols.splice(toIdx, 0, moved);
      return { ...prev, matrixColumns: cols };
    });
  };

  // Build concise visual logic summary for header pill
  const logicSummary = (() => {
    if (!hasLogic) return null;
    const first = activeConditions[0];
    const srcIdx = answerableEarlier.findIndex((q) => q.id === first.sourceQuestionId);
    const srcLabel = srcIdx >= 0 ? `Q${srcIdx + 1}` : 'earlier Q';
    const opLabel =
      LOGIC_OPERATOR_OPTIONS.find((o) => o.value === first.operator)?.label ?? first.operator;
    const valPart = first.operator === 'is_answered' ? '' : ` "${first.value || '…'}"`;
    const extra = activeConditions.length > 1 ? ` (+${activeConditions.length - 1})` : '';
    return `If ${srcLabel} ${opLabel}${valPart}${extra}`;
  })();

  const isSectionBreak = question.kind === 'section_break';
  const matrixCols = question.matrixColumns ?? ['Poor', 'Fair', 'Good', 'Great'];

  return (
    <div
      className="rt-q-card"
      data-kind={question.kind}
      data-dragging={isDragging}
      data-drop={dropPosition ?? undefined}
      onDragOver={(e) => onDragOverCard(e, question.id)}
      onDrop={(e) => {
        e.preventDefault();
        onDropOnCard(question.id);
      }}
    >
      <div className="rt-q-header">
        <div className="rt-q-header-left">
          <button
            type="button"
            className="rt-drag-handle"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', question.id);
              onDragStartCard(question.id);
            }}
            onDragEnd={onDragEndCard}
            title="Drag to reorder question"
            aria-label="Drag to reorder question"
          >
            <GripVertical size={15} />
          </button>

          {isSectionBreak ? (
            <span className="rt-section-pill">
              <SeparatorHorizontal size={12} /> PAGE BREAK
            </span>
          ) : (
            <span className="rt-q-num br-tabular">{displayNumber}.</span>
          )}

          <Popover
            align="left"
            width={520}
            open={typeMenuOpen}
            onOpenChange={setTypeMenuOpen}
            className="rt-type-popover"
            trigger={
              <button
                type="button"
                className="rt-kind-trigger"
                aria-label="Change field type"
                title="Change field type"
              >
                <FieldKindIcon kind={question.kind} size={13} />
                <span>{meta.label}</span>
                <ChevronDown size={12} className="rt-muted-chevron" />
              </button>
            }
          >
            <FieldTypePickerMenu
              selectedKind={question.kind}
              onSelect={(nextKind) => {
                onChangeQuestion(question.id, (prev) => convertQuestionKind(prev, nextKind));
                setTypeMenuOpen(false);
              }}
            />
          </Popover>

          {logicSummary && (
            <button
              type="button"
              className="rt-logic-indicator"
              onClick={() => setLogicOpen((v) => !v)}
              title="Conditional branching active — click to edit"
            >
              <GitBranch size={11} />
              <span>{logicSummary}</span>
            </button>
          )}
        </div>

        <div className="rt-q-header-actions">
          {!isSectionBreak && (
            <label className="rt-req-toggle" title="Require an answer before submitting">
              <input
                type="checkbox"
                checked={question.required}
                onChange={(e) => update({ required: e.target.checked })}
              />
              <span>Required</span>
            </label>
          )}

          {canHaveLogic && (
            <button
              type="button"
              className="br-btn br-btn-xs br-btn-ghost rt-logic-btn"
              data-active={hasLogic || logicOpen}
              onClick={handleToggleLogicPanel}
              title="Conditional visibility rules"
            >
              <GitBranch size={12} />
              <span>Logic{hasLogic ? ` (${activeConditions.length})` : ''}</span>
            </button>
          )}

          <div className="rt-q-icon-group">
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={index === 0}
              onClick={() => onMoveQuestion(question.id, -1)}
              title="Move up"
              aria-label="Move question up"
            >
              <ArrowUp size={13} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              disabled={index === totalCount - 1}
              onClick={() => onMoveQuestion(question.id, 1)}
              title="Move down"
              aria-label="Move question down"
            >
              <ArrowDown size={13} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm"
              onClick={() => onDuplicateQuestion(question.id)}
              title="Duplicate question"
              aria-label="Duplicate question"
            >
              <Copy size={13} />
            </button>
            <button
              type="button"
              className="br-icon-btn br-icon-btn-sm rt-icon-danger"
              disabled={totalCount <= 1}
              onClick={() => onDeleteQuestion(question.id)}
              title={totalCount <= 1 ? 'Form needs at least one field' : 'Delete question'}
              aria-label="Delete question"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      </div>

      <div className="rt-q-body">
        <input
          type="text"
          className="rt-prompt-input"
          value={question.prompt}
          placeholder={isSectionBreak ? 'Section heading (e.g., Team Feedback)…' : 'Write your question…'}
          aria-label="Question prompt"
          onChange={(e) => update({ prompt: e.target.value })}
        />
        <input
          type="text"
          className="rt-helper-input"
          value={question.helperText}
          placeholder={
            isSectionBreak
              ? 'Optional section intro shown at the top of this page…'
              : 'Optional helper text or instructions…'
          }
          aria-label="Helper text"
          onChange={(e) => update({ helperText: e.target.value })}
        />

        {/* Field-specific interactive editor / preview */}
        {isChoiceKind(question.kind) && (
          <div className="rt-options-editor">
            {question.options.map((opt, optIdx) => (
              <div
                key={optIdx}
                className="rt-option-row"
                draggable
                onDragStart={(e) => {
                  e.stopPropagation();
                  setDragOptIdx(optIdx);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (dragOptIdx === null) return;
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDrop={(e) => {
                  if (dragOptIdx === null) return;
                  e.preventDefault();
                  e.stopPropagation();
                  handleOptionReorder(dragOptIdx, optIdx);
                  setDragOptIdx(null);
                }}
                onDragEnd={() => setDragOptIdx(null)}
              >
                <span className="rt-opt-grip" title="Drag to reorder option">
                  <GripVertical size={13} />
                </span>
                <span className="rt-opt-glyph" aria-hidden="true">
                  {question.kind === 'single_choice'
                    ? '○'
                    : question.kind === 'multi_choice'
                      ? '☐'
                      : `${optIdx + 1}.`}
                </span>
                <input
                  type="text"
                  className="br-input br-input-sm rt-opt-input"
                  value={opt}
                  placeholder={`Option ${optIdx + 1}`}
                  onChange={(e) => handleOptionChange(optIdx, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleOptionAdd();
                    }
                  }}
                />
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  disabled={question.options.length <= 1}
                  onClick={() => handleOptionRemove(optIdx)}
                  title="Remove option"
                  aria-label="Remove option"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
            <div className="rt-options-footer">
              <button
                type="button"
                className="br-btn br-btn-xs br-btn-subtle"
                onClick={() => handleOptionAdd()}
              >
                <Plus size={12} /> Add option
              </button>
              {!question.options.some((o) => o.trim().toLowerCase() === 'other') && (
                <button
                  type="button"
                  className="br-btn br-btn-xs br-btn-ghost"
                  onClick={() => handleOptionAdd('Other')}
                >
                  + Add “Other”
                </button>
              )}
            </div>
          </div>
        )}

        {question.kind === 'matrix' && (
          <div className="rt-matrix-builder">
            <div className="rt-matrix-builder-cols">
              <div className="rt-matrix-col-editor">
                <div className="rt-matrix-subhead">Rows (Statements)</div>
                {question.options.map((rowLabel, rIdx) => (
                  <div
                    key={rIdx}
                    className="rt-option-row"
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation();
                      setDragOptIdx(rIdx);
                    }}
                    onDragOver={(e) => {
                      if (dragOptIdx === null) return;
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      if (dragOptIdx === null) return;
                      e.preventDefault();
                      e.stopPropagation();
                      handleOptionReorder(dragOptIdx, rIdx);
                      setDragOptIdx(null);
                    }}
                    onDragEnd={() => setDragOptIdx(null)}
                  >
                    <span className="rt-opt-grip">
                      <GripVertical size={12} />
                    </span>
                    <input
                      type="text"
                      className="br-input br-input-sm"
                      value={rowLabel}
                      placeholder={`Row ${rIdx + 1}`}
                      onChange={(e) => handleOptionChange(rIdx, e.target.value)}
                    />
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      disabled={question.options.length <= 1}
                      onClick={() => handleOptionRemove(rIdx)}
                      aria-label="Remove row"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="br-btn br-btn-xs br-btn-subtle"
                  onClick={() => handleOptionAdd(`Item ${question.options.length + 1}`)}
                >
                  <Plus size={12} /> Add row
                </button>
              </div>

              <div className="rt-matrix-col-editor">
                <div className="rt-matrix-subhead">Columns (Scale)</div>
                {matrixCols.map((colLabel, cIdx) => (
                  <div
                    key={cIdx}
                    className="rt-option-row"
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation();
                      setDragColIdx(cIdx);
                    }}
                    onDragOver={(e) => {
                      if (dragColIdx === null) return;
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      if (dragColIdx === null) return;
                      e.preventDefault();
                      e.stopPropagation();
                      handleMatrixColReorder(dragColIdx, cIdx);
                      setDragColIdx(null);
                    }}
                    onDragEnd={() => setDragColIdx(null)}
                  >
                    <span className="rt-opt-grip">
                      <GripVertical size={12} />
                    </span>
                    <input
                      type="text"
                      className="br-input br-input-sm"
                      value={colLabel}
                      placeholder={`Column ${cIdx + 1}`}
                      onChange={(e) => handleMatrixColChange(cIdx, e.target.value)}
                    />
                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      disabled={matrixCols.length <= 2}
                      onClick={() => handleMatrixColRemove(cIdx)}
                      aria-label="Remove column"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="br-btn br-btn-xs br-btn-subtle"
                  onClick={handleMatrixColAdd}
                >
                  <Plus size={12} /> Add column
                </button>
              </div>
            </div>
          </div>
        )}

        {question.kind === 'rating' && (
          <div className="rt-preview-strip" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((s) => (
              <Star key={s} size={18} className="rt-preview-star" />
            ))}
            <span className="rt-preview-note">1 to 5 stars</span>
          </div>
        )}

        {question.kind === 'nps' && (
          <div className="rt-preview-nps" aria-hidden="true">
            <div className="rt-preview-nps-cells">
              {Array.from({ length: 11 }, (_, i) => (
                <span key={i} className="rt-preview-nps-cell br-tabular">
                  {i}
                </span>
              ))}
            </div>
            <div className="rt-preview-nps-labels">
              <span>Not at all likely</span>
              <span>Extremely likely</span>
            </div>
          </div>
        )}

        {question.kind === 'yes_no' && (
          <div className="rt-preview-yesno" aria-hidden="true">
            <span className="rt-preview-pill">Yes</span>
            <span className="rt-preview-pill">No</span>
          </div>
        )}

        {question.kind === 'file_upload' && (
          <div className="rt-preview-upload" aria-hidden="true">
            <Upload size={15} />
            <span>
              Respondents can upload from disk (saves to Hoard <code>/Forms/{formTitle || 'Untitled form'}</code>) or pick from Hoard
            </span>
          </div>
        )}

        {question.kind === 'signature' && (
          <div className="rt-preview-signature" aria-hidden="true">
            <PenTool size={14} />
            <span>Interactive canvas signature pad</span>
          </div>
        )}

        {question.kind === 'section_break' && (
          <div className="rt-preview-section-note">
            Splits Classic Fill mode into a multi-page wizard with Back / Next Page controls.
          </div>
        )}

        {(question.kind === 'short_text' ||
          question.kind === 'long_text' ||
          question.kind === 'email' ||
          question.kind === 'url' ||
          question.kind === 'number' ||
          question.kind === 'date') && (
          <div className="rt-preview-line" aria-hidden="true">
            <FieldKindIcon kind={question.kind} size={13} />
            <span>
              {question.kind === 'short_text' && 'Short answer text'}
              {question.kind === 'long_text' && 'Long answer paragraph…'}
              {question.kind === 'email' && 'name@example.com'}
              {question.kind === 'url' && 'https://example.com'}
              {question.kind === 'number' && '0, 42, 3.14…'}
              {question.kind === 'date' && 'YYYY-MM-DD'}
            </span>
          </div>
        )}

        {/* Smart Multi-Rule Conditional Logic Builder */}
        {logicOpen && canHaveLogic && (
          <div className="rt-logic-box">
            <div className="rt-logic-box-header">
              <div className="rt-logic-title">
                <GitBranch size={13} />
                <span>Conditional Visibility</span>
              </div>
              <div className="rt-logic-mode-wrap">
                <span className="rt-logic-mode-label">Show when</span>
                <select
                  className="br-select rt-logic-mode-select"
                  value={question.logicMode ?? 'all'}
                  onChange={(e) =>
                    update({ logicMode: e.target.value === 'any' ? 'any' : 'all' })
                  }
                  aria-label="Logic match mode"
                >
                  <option value="all">ALL rules match (AND)</option>
                  <option value="any">ANY rule matches (OR)</option>
                </select>
              </div>
            </div>

            <div className="rt-logic-rules">
              {activeConditions.map((cond, condIdx) => {
                const srcQ = answerableEarlier.find((q) => q.id === cond.sourceQuestionId);
                const suggestedValues = getSuggestedValuesForQuestion(srcQ);
                const showValueInput = cond.operator !== 'is_answered';
                const useDropdown =
                  showValueInput &&
                  suggestedValues !== null &&
                  (cond.operator === 'equals' || cond.operator === 'not_equals');

                return (
                  <div key={condIdx} className="rt-logic-rule-row">
                    <select
                      className="br-select rt-logic-select"
                      value={cond.sourceQuestionId}
                      onChange={(e) =>
                        handleUpdateCondition(condIdx, { sourceQuestionId: e.target.value })
                      }
                      aria-label="Source question"
                    >
                      {answerableEarlier.map((eq, eqIdx) => (
                        <option key={eq.id} value={eq.id}>
                          Q{eqIdx + 1}: {(eq.prompt.trim() || 'Untitled').slice(0, 38)}
                        </option>
                      ))}
                    </select>

                    <select
                      className="br-select rt-logic-op-select"
                      value={cond.operator}
                      onChange={(e) =>
                        handleUpdateCondition(condIdx, {
                          operator: e.target.value as LogicOperator,
                        })
                      }
                      aria-label="Logic operator"
                    >
                      {LOGIC_OPERATOR_OPTIONS.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </select>

                    {showValueInput &&
                      (useDropdown ? (
                        <select
                          className="br-select rt-logic-val-select"
                          value={cond.value}
                          onChange={(e) =>
                            handleUpdateCondition(condIdx, { value: e.target.value })
                          }
                          aria-label="Expected answer value"
                        >
                          {!suggestedValues.includes(cond.value) && cond.value && (
                            <option value={cond.value}>{cond.value}</option>
                          )}
                          {suggestedValues.map((val) => (
                            <option key={val} value={val}>
                              {val}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={cond.operator === 'gt' || cond.operator === 'lt' ? 'number' : 'text'}
                          className="br-input br-input-sm rt-logic-val-input"
                          value={cond.value}
                          placeholder={
                            cond.operator === 'gt' || cond.operator === 'lt'
                              ? 'Number…'
                              : 'Value…'
                          }
                          onChange={(e) =>
                            handleUpdateCondition(condIdx, { value: e.target.value })
                          }
                          aria-label="Condition value"
                        />
                      ))}

                    <button
                      type="button"
                      className="br-icon-btn br-icon-btn-sm"
                      onClick={() => handleRemoveCondition(condIdx)}
                      title="Remove rule"
                      aria-label="Remove condition"
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="rt-logic-footer">
              <button
                type="button"
                className="br-btn br-btn-xs br-btn-subtle"
                onClick={handleAddCondition}
              >
                <Plus size={12} /> Add rule
              </button>
              {hasLogic && (
                <button
                  type="button"
                  className="br-btn br-btn-xs br-btn-ghost"
                  onClick={() => {
                    update({ conditions: undefined });
                    setLogicOpen(false);
                  }}
                >
                  Clear all rules
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});

export function BuildTab({
  form,
  onUpdateForm,
  onOpenTemplates,
  onLoadSampleSurvey,
}: BuildTabProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; pos: 'above' | 'below' } | null>(null);
  const [addPickerOpen, setAddPickerOpen] = useState(false);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const handleChangeQuestion = useCallback(
    (qId: string, updater: (prev: FormQuestion) => FormQuestion) => {
      onUpdateForm((prev) => ({
        ...prev,
        questions: prev.questions.map((q) => (q.id === qId ? updater(q) : q)),
      }));
    },
    [onUpdateForm],
  );

  const handleMoveQuestion = useCallback(
    (qId: string, dir: -1 | 1) => {
      onUpdateForm((prev) => {
        const idx = prev.questions.findIndex((q) => q.id === qId);
        const nextIdx = idx + dir;
        if (idx < 0 || nextIdx < 0 || nextIdx >= prev.questions.length) return prev;
        const copy = [...prev.questions];
        const [item] = copy.splice(idx, 1);
        copy.splice(nextIdx, 0, item);
        return { ...prev, questions: copy };
      });
    },
    [onUpdateForm],
  );

  const handleDuplicateQuestion = useCallback(
    (qId: string) => {
      onUpdateForm((prev) => {
        const idx = prev.questions.findIndex((q) => q.id === qId);
        if (idx < 0) return prev;
        const copy = [...prev.questions];
        copy.splice(idx + 1, 0, duplicateQuestion(prev.questions[idx]));
        return { ...prev, questions: copy };
      });
    },
    [onUpdateForm],
  );

  const handleDeleteQuestion = useCallback(
    (qId: string) => {
      onUpdateForm((prev) => {
        if (prev.questions.length <= 1) return prev;
        const remaining = prev.questions
          .filter((q) => q.id !== qId)
          .map((q) => {
            if (!q.conditions) return q;
            const cleaned = q.conditions.filter((c) => c.sourceQuestionId !== qId);
            return { ...q, conditions: cleaned.length > 0 ? cleaned : undefined };
          });
        return { ...prev, questions: remaining };
      });
    },
    [onUpdateForm],
  );

  const handleDragStartCard = useCallback((id: string) => {
    setDraggingId(id);
  }, []);

  const handleDragOverCard = useCallback(
    (e: React.DragEvent<HTMLDivElement>, targetId: string) => {
      if (!draggingId || draggingId === targetId) return;
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const pos: 'above' | 'below' = e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
      setDropTarget((prev) =>
        prev && prev.id === targetId && prev.pos === pos ? prev : { id: targetId, pos },
      );
    },
    [draggingId],
  );

  const handleDropOnCard = useCallback(
    (targetId: string) => {
      if (!draggingId || draggingId === targetId) {
        setDraggingId(null);
        setDropTarget(null);
        return;
      }
      const pos = dropTarget?.id === targetId ? dropTarget.pos : 'below';
      onUpdateForm((prev) => {
        const fromIdx = prev.questions.findIndex((q) => q.id === draggingId);
        const targetIdx = prev.questions.findIndex((q) => q.id === targetId);
        if (fromIdx < 0 || targetIdx < 0) return prev;
        const copy = [...prev.questions];
        const [moved] = copy.splice(fromIdx, 1);
        const adjustedTarget = copy.findIndex((q) => q.id === targetId);
        const insertAt = pos === 'above' ? adjustedTarget : adjustedTarget + 1;
        copy.splice(insertAt, 0, moved);
        return { ...prev, questions: copy };
      });
      setDraggingId(null);
      setDropTarget(null);
    },
    [draggingId, dropTarget, onUpdateForm],
  );

  const handleDragEndCard = useCallback(() => {
    setDraggingId(null);
    setDropTarget(null);
  }, []);

  const handleAddQuestion = (kind: FormQuestionKind = 'short_text') => {
    onUpdateForm((prev) => ({
      ...prev,
      questions: [...prev.questions, createQuestion(kind)],
    }));
    setAddPickerOpen(false);
    requestAnimationFrame(() => {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const isBlankStarter =
    form.questions.length === 1 &&
    !form.questions[0].prompt.trim() &&
    !form.description.trim() &&
    form.submissions.length === 0;

  let displayCounter = 0;

  return (
    <div className="rt-tab-scroll">
      <div className="rt-build-container">
        {/* Form Banner Card */}
        <section className="rt-banner-card" aria-label="Form settings">
          <div className="rt-banner-stripe" />
          <div className="rt-banner-body">
            <input
              type="text"
              className="rt-banner-title"
              value={form.title}
              placeholder="Untitled form"
              aria-label="Form title"
              onChange={(e) => onUpdateForm((prev) => ({ ...prev, title: e.target.value }))}
            />
            <textarea
              className="rt-banner-desc"
              rows={2}
              value={form.description}
              placeholder="Add a short description so respondents know why they're filling this out…"
              aria-label="Form description"
              onChange={(e) => onUpdateForm((prev) => ({ ...prev, description: e.target.value }))}
            />

            <div className="rt-banner-controls">
              <div className="rt-banner-control-group">
                <ColorSwatchPicker
                  options={FORM_ACCENT_SWATCHES}
                  value={form.accentColor}
                  ariaLabel="Form accent color"
                  onChange={(accentColor) => onUpdateForm((prev) => ({ ...prev, accentColor }))}
                />

                <button
                  type="button"
                  className="rt-status-pill"
                  data-live={form.published}
                  onClick={() => onUpdateForm((prev) => ({ ...prev, published: !prev.published }))}
                  title="Click to toggle Live / Draft status"
                >
                  <span className="rt-status-dot" />
                  <span>{form.published ? 'Live' : 'Draft'}</span>
                </button>
              </div>

              <div className="rt-banner-control-group">
                <SegmentedControl
                  ariaLabel="Fill presentation mode"
                  value={form.presentationMode}
                  onChange={(presentationMode) =>
                    onUpdateForm((prev) => ({ ...prev, presentationMode }))
                  }
                  options={[
                    { value: 'classic', label: 'Classic', icon: <ScrollText size={13} /> },
                    {
                      value: 'conversational',
                      label: 'Conversational',
                      icon: <MessageSquareText size={13} />,
                    },
                  ]}
                />

                <button
                  type="button"
                  className="br-btn br-btn-sm br-btn-subtle"
                  onClick={onOpenTemplates}
                >
                  <LayoutTemplate size={13} /> Templates
                </button>
              </div>
            </div>

            {/* Welcome, Thank-You & Celebration Settings */}
            <div className="rt-banner-experience">
              <div className="rt-exp-field">
                <label className="rt-exp-label" htmlFor="rt-welcome-msg">
                  Welcome Message
                </label>
                <input
                  id="rt-welcome-msg"
                  type="text"
                  className="br-input br-input-sm"
                  value={form.welcomeMessage ?? ''}
                  placeholder="Optional intro note or Conversational cover line…"
                  onChange={(e) =>
                    onUpdateForm((prev) => ({ ...prev, welcomeMessage: e.target.value }))
                  }
                />
              </div>

              <div className="rt-exp-field">
                <label className="rt-exp-label" htmlFor="rt-thankyou-msg">
                  Thank-You Message
                </label>
                <input
                  id="rt-thankyou-msg"
                  type="text"
                  className="br-input br-input-sm"
                  value={form.thankYouMessage ?? ''}
                  placeholder="Shown after submitting (e.g., Thanks for voting!)…"
                  onChange={(e) =>
                    onUpdateForm((prev) => ({ ...prev, thankYouMessage: e.target.value }))
                  }
                />
              </div>

              <label className="rt-confetti-toggle">
                <input
                  type="checkbox"
                  checked={form.celebrateOnSubmit}
                  onChange={(e) =>
                    onUpdateForm((prev) => ({ ...prev, celebrateOnSubmit: e.target.checked }))
                  }
                />
                <PartyPopper size={14} />
                <span>Celebrate with Confetti on submit</span>
              </label>
            </div>
          </div>
        </section>

        {isBlankStarter && (
          <div className="rt-blank-hint">
            <span>Start typing your first question below, pick a template, or load a sample survey.</span>
            <div className="rt-blank-hint-actions">
              <button type="button" className="br-btn br-btn-xs br-btn-subtle" onClick={onOpenTemplates}>
                <LayoutTemplate size={12} /> Template Gallery
              </button>
              <button type="button" className="br-btn br-btn-xs br-btn-ghost" onClick={onLoadSampleSurvey}>
                <Sparkles size={12} /> Load Sample Survey
              </button>
            </div>
          </div>
        )}

        {/* Keyed Question Cards */}
        <div className="rt-q-list">
          {form.questions.map((q, idx) => {
            if (q.kind !== 'section_break') displayCounter += 1;
            return (
              <QuestionBuilderCard
                key={q.id}
                question={q}
                index={idx}
                displayNumber={displayCounter}
                totalCount={form.questions.length}
                earlierQuestions={form.questions.slice(0, idx)}
                formTitle={form.title}
                isDragging={draggingId === q.id}
                dropPosition={dropTarget?.id === q.id ? dropTarget.pos : null}
                onChangeQuestion={handleChangeQuestion}
                onMoveQuestion={handleMoveQuestion}
                onDuplicateQuestion={handleDuplicateQuestion}
                onDeleteQuestion={handleDeleteQuestion}
                onDragStartCard={handleDragStartCard}
                onDragOverCard={handleDragOverCard}
                onDropOnCard={handleDropOnCard}
                onDragEndCard={handleDragEndCard}
              />
            );
          })}
        </div>

        {/* Bottom Add Question Bar */}
        <div className="rt-add-bar" ref={scrollEndRef}>
          <button
            type="button"
            className="br-btn br-btn-primary rt-accent-btn"
            onClick={() => handleAddQuestion('short_text')}
          >
            <Plus size={15} /> Add Question
          </button>

          <Popover
            align="left"
            width={540}
            open={addPickerOpen}
            onOpenChange={setAddPickerOpen}
            className="rt-type-popover rt-type-popover-up"
            trigger={
              <button type="button" className="br-btn">
                <span>All 16 Field Types</span>
                <ChevronDown size={14} />
              </button>
            }
          >
            <FieldTypePickerMenu onSelect={(kind) => handleAddQuestion(kind)} />
          </Popover>

          <div className="rt-quick-add-chips">
            <button
              type="button"
              className="rt-quick-chip"
              onClick={() => handleAddQuestion('single_choice')}
            >
              + Choice
            </button>
            <button
              type="button"
              className="rt-quick-chip"
              onClick={() => handleAddQuestion('rating')}
            >
              + Rating
            </button>
            <button
              type="button"
              className="rt-quick-chip"
              onClick={() => handleAddQuestion('nps')}
            >
              + NPS
            </button>
            <button
              type="button"
              className="rt-quick-chip"
              onClick={() => handleAddQuestion('matrix')}
            >
              + Matrix
            </button>
            <button
              type="button"
              className="rt-quick-chip"
              onClick={() => handleAddQuestion('section_break')}
            >
              + Page Break
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
