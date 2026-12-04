import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  CornerDownLeft,
  FileText,
  FolderOpen,
  MessageSquareText,
  PartyPopper,
  RotateCcw,
  ScrollText,
  Star,
  Upload,
  X,
} from 'lucide-react';
import { HoardFilePickerModal, SegmentedControl } from '@/components';
import {
  inferMimeFromFilename,
  isEditableElement,
  nowIso,
  uid,
  type FileMeta,
  type FormQuestion,
  type FormSubmission,
  type RedTapeForm,
} from '@/core';
import { useWorkspace } from '@/storage';
import {
  encodeHoardFileRef,
  encodeMatrixCell,
  getVisibleQuestionIds,
  parseHoardFileRef,
  parseMatrixAnswers,
  sanitizeFolderSegment,
  splitQuestionsIntoPages,
  validateQuestionAnswer,
  validateQuestions,
  type FieldValidationError,
} from '../utils';
import { SignaturePad } from './SignaturePad';

export interface FillTabProps {
  form: RedTapeForm;
  onSubmitResponse: (submission: FormSubmission) => void;
  onSwitchToResponses: () => void;
}

export function FillTab({ form, onSubmitResponse, onSwitchToResponses }: FillTabProps) {
  const { drive, refreshIndex, settings, showToast, triggerConfetti } = useWorkspace();

  const defaultRespondent = useMemo(() => {
    const u = settings.userName.trim();
    return u && u.toLowerCase() !== 'you' ? u : '';
  }, [settings.userName]);

  const [mode, setMode] = useState<'classic' | 'conversational'>(form.presentationMode);
  const [respondent, setRespondent] = useState(defaultRespondent);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [errors, setErrors] = useState<Record<string, FieldValidationError>>({});
  const [celebrate, setCelebrate] = useState(form.celebrateOnSubmit);
  const [submitted, setSubmitted] = useState(false);

  // Classic multi-page wizard state
  const [pageIdx, setPageIdx] = useState(0);

  // Conversational mode state
  const hasWelcomeCover = Boolean(form.welcomeMessage?.trim() || form.description.trim());
  const [convStarted, setConvStarted] = useState(!hasWelcomeCover);
  const [convStepIdx, setConvStepIdx] = useState(0);
  const [convDir, setConvDir] = useState<'next' | 'prev'>('next');

  // Hover preview for star ratings
  const [hoverRating, setHoverRating] = useState<Record<string, number>>({});

  // File Upload -> Hoard picker modal state
  const [hoardPickerQuestionId, setHoardPickerQuestionId] = useState<string | null>(null);
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Reset form fill state whenever active form changes
  useEffect(() => {
    setMode(form.presentationMode);
    setCelebrate(form.celebrateOnSubmit);
    setAnswers({});
    setErrors({});
    setSubmitted(false);
    setPageIdx(0);
    setConvStepIdx(0);
    setConvStarted(!Boolean(form.welcomeMessage?.trim() || form.description.trim()));
  }, [form.id, form.presentationMode, form.celebrateOnSubmit]);

  const visibleIds = useMemo(
    () => getVisibleQuestionIds(form.questions, answers),
    [answers, form.questions],
  );

  const visibleQuestions = useMemo(
    () => form.questions.filter((q) => visibleIds.has(q.id)),
    [form.questions, visibleIds],
  );

  const visibleAnswerable = useMemo(
    () => visibleQuestions.filter((q) => q.kind !== 'section_break'),
    [visibleQuestions],
  );

  // Track section label for each question (useful in Conversational mode!)
  const questionSectionMap = useMemo(() => {
    const map = new Map<string, string>();
    let currentSection = '';
    for (const q of visibleQuestions) {
      if (q.kind === 'section_break') {
        currentSection = q.prompt.trim();
      } else if (currentSection) {
        map.set(q.id, currentSection);
      }
    }
    return map;
  }, [visibleQuestions]);

  const pages = useMemo(() => splitQuestionsIntoPages(visibleQuestions), [visibleQuestions]);
  const safePageIdx = Math.min(pageIdx, Math.max(0, pages.length - 1));
  const currentPage = pages[safePageIdx] ?? pages[0];
  const safeConvIdx = Math.min(convStepIdx, Math.max(0, visibleAnswerable.length - 1));
  const activeConvQuestion = visibleAnswerable[safeConvIdx] ?? null;

  const answeredCount = useMemo(() => {
    return visibleAnswerable.filter((q) =>
      (answers[q.id] ?? []).some((v) => v.trim().length > 0),
    ).length;
  }, [answers, visibleAnswerable]);

  const progressPct =
    visibleAnswerable.length > 0 ? Math.round((answeredCount / visibleAnswerable.length) * 100) : 0;

  const setAnswerValue = useCallback((qId: string, nextVals: string[]) => {
    setAnswers((prev) => ({ ...prev, [qId]: nextVals }));
    setErrors((prev) => {
      if (!prev[qId]) return prev;
      const copy = { ...prev };
      delete copy[qId];
      return copy;
    });
  }, []);

  const toggleMultiChoice = useCallback((qId: string, option: string) => {
    setAnswers((prev) => {
      const curr = prev[qId] ?? [];
      const exists = curr.includes(option);
      const next = exists ? curr.filter((x) => x !== option) : [...curr, option];
      return { ...prev, [qId]: next };
    });
    setErrors((prev) => {
      if (!prev[qId]) return prev;
      const copy = { ...prev };
      delete copy[qId];
      return copy;
    });
  }, []);

  const setMatrixCell = useCallback((qId: string, rowLabel: string, colLabel: string) => {
    setAnswers((prev) => {
      const parsed = parseMatrixAnswers(prev[qId]);
      parsed[rowLabel] = colLabel;
      const serialized = Object.entries(parsed).map(([r, c]) => encodeMatrixCell(r, c));
      return { ...prev, [qId]: serialized };
    });
    setErrors((prev) => {
      if (!prev[qId]) return prev;
      const copy = { ...prev };
      delete copy[qId];
      return copy;
    });
  }, []);

  const handleLocalFileUpload = async (qId: string, file: File | undefined) => {
    if (!file) return;
    try {
      const mime = file.type || inferMimeFromFilename(file.name);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const folderPath = `/Forms/${sanitizeFolderSegment(form.title)}`;
      const meta = await drive.createBlobFile('hoard', file.name, bytes, mime, {
        folderPath,
        tags: ['redtape-upload'],
      });
      await refreshIndex();
      setAnswerValue(qId, [encodeHoardFileRef(meta.id, meta.name)]);
      showToast(`Saved ${meta.name} to Hoard`, {
        level: 'success',
        quip: `Filed safely inside ${folderPath}.`,
      });
    } catch {
      showToast('Could not upload file to Hoard', { level: 'error' });
    }
  };

  const handlePickFromHoard = (file: FileMeta) => {
    if (!hoardPickerQuestionId) return;
    setAnswerValue(hoardPickerQuestionId, [encodeHoardFileRef(file.id, file.name)]);
    setHoardPickerQuestionId(null);
  };

  const finalizeSubmit = useCallback(() => {
    const nextErrors = validateQuestions(visibleAnswerable, answers, settings.humor);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      // Jump to first page/step with an error
      const firstErrId = Object.keys(nextErrors)[0];
      if (mode === 'classic' && pages.length > 1) {
        const errPageIdx = pages.findIndex((p) => p.questions.some((q) => q.id === firstErrId));
        if (errPageIdx >= 0) setPageIdx(errPageIdx);
      } else if (mode === 'conversational') {
        const errStepIdx = visibleAnswerable.findIndex((q) => q.id === firstErrId);
        if (errStepIdx >= 0) {
          setConvStarted(true);
          setConvStepIdx(errStepIdx);
        }
      }
      showToast('Please check the highlighted field(s)', {
        level: 'warning',
        quip: 'Compliance is squinting at a missing answer.',
      });
      return;
    }

    // Only retain answers for currently visible questions
    const cleanAnswers: Record<string, string[]> = {};
    for (const q of visibleAnswerable) {
      const vals = (answers[q.id] ?? []).map((v) => v.trim()).filter(Boolean);
      if (vals.length > 0) {
        cleanAnswers[q.id] = vals;
      }
    }

    const sub: FormSubmission = {
      id: uid('sub'),
      submittedAt: nowIso(),
      respondent: respondent.trim() || 'Anonymous',
      answers: cleanAnswers,
    };

    onSubmitResponse(sub);
    if (celebrate) {
      triggerConfetti();
    }
    setSubmitted(true);
  }, [
    answers,
    celebrate,
    mode,
    onSubmitResponse,
    pages,
    respondent,
    settings.humor,
    showToast,
    triggerConfetti,
    visibleAnswerable,
  ]);

  const handleClassicNextPage = () => {
    if (!currentPage) return;
    const pageErrors = validateQuestions(currentPage.questions, answers, settings.humor);
    if (Object.keys(pageErrors).length > 0) {
      setErrors((prev) => ({ ...prev, ...pageErrors }));
      return;
    }
    setPageIdx((p) => Math.min(pages.length - 1, p + 1));
  };

  const handleConvAdvance = useCallback(() => {
    if (!convStarted) {
      setConvStarted(true);
      return;
    }
    if (!activeConvQuestion) {
      finalizeSubmit();
      return;
    }
    const err = validateQuestionAnswer(
      activeConvQuestion,
      answers[activeConvQuestion.id],
      settings.humor,
    );
    if (err) {
      setErrors((prev) => ({ ...prev, [activeConvQuestion.id]: err }));
      return;
    }
    if (safeConvIdx >= visibleAnswerable.length - 1) {
      finalizeSubmit();
    } else {
      setConvDir('next');
      setConvStepIdx((i) => Math.min(visibleAnswerable.length - 1, i + 1));
    }
  }, [
    activeConvQuestion,
    answers,
    convStarted,
    finalizeSubmit,
    safeConvIdx,
    settings.humor,
    visibleAnswerable.length,
  ]);

  const handleConvPrev = useCallback(() => {
    if (!convStarted) return;
    if (safeConvIdx > 0) {
      setConvDir('prev');
      setConvStepIdx((i) => Math.max(0, i - 1));
    } else if (hasWelcomeCover) {
      setConvStarted(false);
    }
  }, [convStarted, hasWelcomeCover, safeConvIdx]);

  // Typeform-style Conversational Keyboard Engine
  useEffect(() => {
    if (mode !== 'conversational' || submitted) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey) {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleConvAdvance();
        }
        return;
      }
      if (e.altKey) return;

      const editable = isEditableElement(e.target);

      // Welcome cover: Enter starts!
      if (!convStarted) {
        if (e.key === 'Enter' && !editable) {
          e.preventDefault();
          setConvStarted(true);
        } else if (e.key === 'Enter' && editable) {
          e.preventDefault();
          setConvStarted(true);
        }
        return;
      }

      if (!activeConvQuestion) return;

      // Enter advances (except in textarea where Cmd/Ctrl+Enter advances)
      if (e.key === 'Enter') {
        if (activeConvQuestion.kind === 'long_text' && editable) return;
        e.preventDefault();
        handleConvAdvance();
        return;
      }

      if (editable) return;

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleConvPrev();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleConvAdvance();
        return;
      }

      const lower = e.key.toLowerCase();

      // A-Z hotkeys for choice & dropdown options
      if (
        (activeConvQuestion.kind === 'single_choice' ||
          activeConvQuestion.kind === 'multi_choice' ||
          activeConvQuestion.kind === 'dropdown') &&
        /^[a-z]$/.test(lower)
      ) {
        const idx = lower.charCodeAt(0) - 97;
        const opt = activeConvQuestion.options[idx];
        if (opt !== undefined) {
          e.preventDefault();
          if (activeConvQuestion.kind === 'multi_choice') {
            toggleMultiChoice(activeConvQuestion.id, opt);
          } else {
            setAnswerValue(activeConvQuestion.id, [opt]);
          }
        }
        return;
      }

      // Y / N hotkeys for Yes/No
      if (activeConvQuestion.kind === 'yes_no') {
        if (lower === 'y') {
          e.preventDefault();
          setAnswerValue(activeConvQuestion.id, ['Yes']);
          return;
        }
        if (lower === 'n') {
          e.preventDefault();
          setAnswerValue(activeConvQuestion.id, ['No']);
          return;
        }
      }

      // 1-5 hotkeys for Rating
      if (activeConvQuestion.kind === 'rating' && /^[1-5]$/.test(e.key)) {
        e.preventDefault();
        setAnswerValue(activeConvQuestion.id, [e.key]);
        return;
      }

      // 0-9 (and T for 10) hotkeys for NPS
      if (activeConvQuestion.kind === 'nps') {
        if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          setAnswerValue(activeConvQuestion.id, [e.key]);
          return;
        }
        if (lower === 't') {
          e.preventDefault();
          setAnswerValue(activeConvQuestion.id, ['10']);
          return;
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeConvQuestion,
    convStarted,
    handleConvAdvance,
    handleConvPrev,
    mode,
    setAnswerValue,
    submitted,
    toggleMultiChoice,
  ]);

  const handleReset = () => {
    setAnswers({});
    setErrors({});
    setPageIdx(0);
    setConvStepIdx(0);
    setSubmitted(false);
    setConvStarted(!hasWelcomeCover);
  };

  // Shared interactive field renderer used by BOTH Classic & Conversational modes
  const renderFieldControl = (q: FormQuestion, isConv: boolean) => {
    const vals = answers[q.id] ?? [];
    const firstVal = vals[0] ?? '';

    switch (q.kind) {
      case 'short_text':
        return (
          <input
            type="text"
            className={`br-input ${isConv ? 'rt-conv-input' : ''}`}
            value={firstVal}
            autoFocus={isConv}
            placeholder="Type your answer…"
            onChange={(e) => setAnswerValue(q.id, e.target.value ? [e.target.value] : [])}
          />
        );

      case 'long_text':
        return (
          <div>
            <textarea
              className={`br-textarea ${isConv ? 'rt-conv-textarea' : ''}`}
              rows={isConv ? 5 : 4}
              value={firstVal}
              autoFocus={isConv}
              placeholder="Write your response…"
              onChange={(e) => setAnswerValue(q.id, e.target.value ? [e.target.value] : [])}
            />
            {isConv && (
              <div className="rt-conv-shortcut-note">
                Press <span className="br-kbd">⌘/Ctrl</span> + <span className="br-kbd">Enter</span> to continue
              </div>
            )}
          </div>
        );

      case 'email':
        return (
          <input
            type="email"
            className={`br-input ${isConv ? 'rt-conv-input' : ''}`}
            value={firstVal}
            autoFocus={isConv}
            placeholder="name@company.com"
            onChange={(e) => setAnswerValue(q.id, e.target.value ? [e.target.value] : [])}
          />
        );

      case 'url':
        return (
          <input
            type="url"
            className={`br-input ${isConv ? 'rt-conv-input' : ''}`}
            value={firstVal}
            autoFocus={isConv}
            placeholder="https://example.com"
            onChange={(e) => setAnswerValue(q.id, e.target.value ? [e.target.value] : [])}
          />
        );

      case 'number':
        return (
          <input
            type="number"
            className={`br-input ${isConv ? 'rt-conv-input' : ''}`}
            value={firstVal}
            autoFocus={isConv}
            placeholder="Enter a number…"
            onChange={(e) => setAnswerValue(q.id, e.target.value ? [e.target.value] : [])}
          />
        );

      case 'date':
        return (
          <input
            type="date"
            className={`br-input ${isConv ? 'rt-conv-input' : ''}`}
            value={firstVal}
            autoFocus={isConv}
            onChange={(e) => setAnswerValue(q.id, e.target.value ? [e.target.value] : [])}
          />
        );

      case 'single_choice':
        return (
          <div className="rt-choice-stack" role="radiogroup" aria-label={q.prompt || 'Choice'}>
            {q.options.map((opt, idx) => {
              const selected = firstVal === opt;
              const letter = String.fromCharCode(65 + idx);
              return (
                <button
                  key={`${opt}-${idx}`}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className="rt-choice-card"
                  data-selected={selected}
                  onClick={() => setAnswerValue(q.id, [opt])}
                >
                  {isConv ? (
                    <span className="rt-keycap" data-selected={selected}>
                      {letter}
                    </span>
                  ) : (
                    <span className="rt-radio-dot" data-selected={selected} />
                  )}
                  <span className="rt-choice-label">{opt}</span>
                  {selected && <Check size={15} className="rt-choice-check" />}
                </button>
              );
            })}
          </div>
        );

      case 'multi_choice':
        return (
          <div className="rt-choice-stack" role="group" aria-label={q.prompt || 'Checkboxes'}>
            {q.options.map((opt, idx) => {
              const selected = vals.includes(opt);
              const letter = String.fromCharCode(65 + idx);
              return (
                <button
                  key={`${opt}-${idx}`}
                  type="button"
                  role="checkbox"
                  aria-checked={selected}
                  className="rt-choice-card"
                  data-selected={selected}
                  onClick={() => toggleMultiChoice(q.id, opt)}
                >
                  {isConv ? (
                    <span className="rt-keycap" data-selected={selected}>
                      {letter}
                    </span>
                  ) : (
                    <span className="rt-check-box" data-selected={selected}>
                      {selected && <Check size={11} strokeWidth={3} />}
                    </span>
                  )}
                  <span className="rt-choice-label">{opt}</span>
                  {selected && <Check size={15} className="rt-choice-check" />}
                </button>
              );
            })}
          </div>
        );

      case 'dropdown':
        if (isConv && q.options.length <= 8) {
          return (
            <div className="rt-choice-stack" role="listbox" aria-label={q.prompt || 'Dropdown'}>
              {q.options.map((opt, idx) => {
                const selected = firstVal === opt;
                const letter = String.fromCharCode(65 + idx);
                return (
                  <button
                    key={`${opt}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className="rt-choice-card"
                    data-selected={selected}
                    onClick={() => setAnswerValue(q.id, [opt])}
                  >
                    <span className="rt-keycap" data-selected={selected}>
                      {letter}
                    </span>
                    <span className="rt-choice-label">{opt}</span>
                    {selected && <Check size={15} className="rt-choice-check" />}
                  </button>
                );
              })}
            </div>
          );
        }
        return (
          <select
            className={`br-select ${isConv ? 'rt-conv-input' : ''}`}
            value={firstVal}
            onChange={(e) => setAnswerValue(q.id, e.target.value ? [e.target.value] : [])}
          >
            <option value="">Select an option…</option>
            {q.options.map((opt, idx) => (
              <option key={`${opt}-${idx}`} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        );

      case 'yes_no':
        return (
          <div className="rt-yesno-grid" role="radiogroup" aria-label={q.prompt || 'Yes or No'}>
            {(['Yes', 'No'] as const).map((opt) => {
              const selected = firstVal === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className="rt-yesno-card"
                  data-selected={selected}
                  onClick={() => setAnswerValue(q.id, [opt])}
                >
                  {isConv && (
                    <span className="rt-keycap" data-selected={selected}>
                      {opt[0]}
                    </span>
                  )}
                  <span>{opt}</span>
                  {selected && <Check size={15} className="rt-choice-check" />}
                </button>
              );
            })}
          </div>
        );

      case 'rating': {
        const current = Number(firstVal) || 0;
        const preview = hoverRating[q.id] ?? 0;
        const lit = preview || current;
        return (
          <div className="rt-rating-wrap">
            <div
              className="rt-star-row"
              role="radiogroup"
              aria-label={q.prompt || 'Star rating'}
              onMouseLeave={() => setHoverRating((prev) => ({ ...prev, [q.id]: 0 }))}
            >
              {[1, 2, 3, 4, 5].map((star) => {
                const active = star <= lit;
                return (
                  <button
                    key={star}
                    type="button"
                    role="radio"
                    aria-checked={current === star}
                    aria-label={`${star} star${star > 1 ? 's' : ''}`}
                    className="rt-star-btn"
                    data-lit={active}
                    onMouseEnter={() => setHoverRating((prev) => ({ ...prev, [q.id]: star }))}
                    onClick={() => setAnswerValue(q.id, [String(star)])}
                  >
                    <Star
                      size={isConv ? 34 : 28}
                      fill={active ? '#F59E0B' : 'none'}
                      stroke={active ? '#F59E0B' : 'var(--text-muted)'}
                      strokeWidth={1.7}
                    />
                    <span className="rt-star-num br-tabular">{star}</span>
                  </button>
                );
              })}
            </div>
            {current > 0 && (
              <span className="rt-rating-readout br-tabular">{current} / 5 selected</span>
            )}
          </div>
        );
      }

      case 'nps': {
        const current = firstVal !== '' ? Number(firstVal) : -1;
        return (
          <div className="rt-nps-wrap" role="radiogroup" aria-label={q.prompt || 'NPS score 0 to 10'}>
            <div className="rt-nps-row">
              {Array.from({ length: 11 }, (_, score) => {
                const selected = current === score;
                const tone = score >= 9 ? 'promoter' : score >= 7 ? 'passive' : 'detractor';
                return (
                  <button
                    key={score}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className="rt-nps-btn br-tabular"
                    data-selected={selected}
                    data-tone={tone}
                    onClick={() => setAnswerValue(q.id, [String(score)])}
                  >
                    {score}
                  </button>
                );
              })}
            </div>
            <div className="rt-nps-legend">
              <span>0–6 · Detractor</span>
              <span>7–8 · Passive</span>
              <span>9–10 · Promoter</span>
            </div>
            {isConv && (
              <div className="rt-conv-shortcut-note">
                Press <span className="br-kbd">0</span>–<span className="br-kbd">9</span> (or <span className="br-kbd">T</span> for 10)
              </div>
            )}
          </div>
        );
      }

      case 'matrix': {
        const rows = q.options.filter((r) => r.trim().length > 0);
        const cols =
          q.matrixColumns && q.matrixColumns.length > 0
            ? q.matrixColumns.filter((c) => c.trim().length > 0)
            : ['Poor', 'Fair', 'Good', 'Great'];
        const selectedMap = parseMatrixAnswers(vals);
        return (
          <div className="rt-matrix-scroll">
            <table className="rt-matrix-table">
              <thead>
                <tr>
                  <th className="rt-matrix-corner" />
                  {cols.map((col, cIdx) => (
                    <th key={`${col}-${cIdx}`}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rIdx) => (
                  <tr key={`${row}-${rIdx}`}>
                    <td className="rt-matrix-row-label">{row}</td>
                    {cols.map((col, cIdx) => {
                      const checked = selectedMap[row] === col;
                      return (
                        <td key={`${col}-${cIdx}`} className="rt-matrix-cell">
                          <button
                            type="button"
                            role="radio"
                            aria-checked={checked}
                            aria-label={`${row}: ${col}`}
                            className="rt-matrix-radio"
                            data-selected={checked}
                            onClick={() => setMatrixCell(q.id, row, col)}
                          >
                            <span className="rt-matrix-radio-dot" />
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }

      case 'file_upload': {
        const hoardRef = firstVal ? parseHoardFileRef(firstVal) : null;
        return (
          <div className="rt-upload-field">
            <input
              ref={(el) => {
                fileInputRefs.current[q.id] = el;
              }}
              type="file"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                void handleLocalFileUpload(q.id, f);
                e.target.value = '';
              }}
            />

            {hoardRef ? (
              <div className="rt-uploaded-chip-row">
                <div className="rt-uploaded-chip">
                  <FileText size={15} />
                  <span className="rt-uploaded-name">{hoardRef.fileName}</span>
                  <span className="rt-uploaded-tag">Saved in Hoard</span>
                </div>
                <button
                  type="button"
                  className="br-icon-btn br-icon-btn-sm"
                  onClick={() => setAnswerValue(q.id, [])}
                  title="Remove attachment"
                  aria-label="Remove attachment"
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <div className="rt-upload-dropzone">
                <div className="rt-upload-actions">
                  <button
                    type="button"
                    className="br-btn br-btn-sm br-btn-primary rt-accent-btn"
                    onClick={() => fileInputRefs.current[q.id]?.click()}
                  >
                    <Upload size={14} /> Upload File
                  </button>
                  <button
                    type="button"
                    className="br-btn br-btn-sm"
                    onClick={() => setHoardPickerQuestionId(q.id)}
                  >
                    <FolderOpen size={14} /> Pick from Hoard
                  </button>
                </div>
                <span className="rt-upload-sub">
                  Local uploads save directly into Hoard under <code>/Forms/{sanitizeFolderSegment(form.title)}</code>
                </span>
              </div>
            )}
          </div>
        );
      }

      case 'signature':
        return (
          <SignaturePad
            value={firstVal}
            accentColor={form.accentColor}
            onChange={(png) => setAnswerValue(q.id, png ? [png] : [])}
          />
        );

      case 'section_break':
        return null;
    }
  };

  // Rich Thank-You Screen
  if (submitted) {
    return (
      <div className="rt-tab-scroll">
        <div className="rt-thankyou-card">
          <div className="rt-thankyou-icon">
            <CheckCircle2 size={36} strokeWidth={1.8} />
          </div>
          <h2 className="rt-thankyou-title">Response submitted</h2>
          <p className="rt-thankyou-msg">
            {form.thankYouMessage?.trim() ||
              `Thank you, ${respondent.trim() || 'Anonymous'}. Your response to "${form.title || 'Untitled form'}" has been recorded locally.`}
          </p>
          <div className="rt-thankyou-actions">
            <button type="button" className="br-btn" onClick={handleReset}>
              <RotateCcw size={14} /> Submit another
            </button>
            <button
              type="button"
              className="br-btn br-btn-primary rt-accent-btn"
              onClick={onSwitchToResponses}
            >
              View responses ({form.submissions.length})
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rt-fill-root">
      {/* Subtle Mode Switcher Strip */}
      <div className="rt-fill-mode-bar">
        <span className="rt-fill-mode-hint">
          {mode === 'conversational'
            ? 'Conversational Focus — use A–Z, 1–5, Y/N, ↑/↓, and Enter'
            : pages.length > 1
              ? `Multi-page Classic Form (${pages.length} pages)`
              : 'Classic Page Form'}
        </span>
        <SegmentedControl
          ariaLabel="Fill view presentation"
          value={mode}
          onChange={(nextMode) => setMode(nextMode)}
          options={[
            { value: 'classic', label: 'Classic', icon: <ScrollText size={12} /> },
            { value: 'conversational', label: 'Conversational', icon: <MessageSquareText size={12} /> },
          ]}
        />
      </div>

      {/* MODE A: Classic Page Mode */}
      {mode === 'classic' && (
        <div className="rt-tab-scroll">
          <div className="rt-fill-container">
            <section className="rt-fill-banner">
              <div className="rt-banner-stripe" />
              <div className="rt-fill-banner-body">
                <h1 className="rt-fill-title">{form.title.trim() || 'Untitled form'}</h1>
                {form.description.trim() && (
                  <p className="rt-fill-desc">{form.description}</p>
                )}
                {form.welcomeMessage?.trim() && (
                  <div className="rt-fill-welcome">{form.welcomeMessage}</div>
                )}

                <div className="rt-progress-wrap">
                  <div className="rt-progress-meta br-tabular">
                    <span>
                      {answeredCount} of {visibleAnswerable.length} answered
                    </span>
                    <span>{progressPct}%</span>
                  </div>
                  <div className="rt-progress-track">
                    <div className="rt-progress-bar" style={{ width: `${progressPct}%` }} />
                  </div>
                </div>
              </div>
            </section>

            {/* Optional Respondent Name on Page 1 */}
            {safePageIdx === 0 && (
              <div className="rt-fill-card rt-respondent-card">
                <label className="rt-fill-q-prompt" htmlFor="rt-respondent-name">
                  Your name <span className="rt-optional-tag">(optional)</span>
                </label>
                <input
                  id="rt-respondent-name"
                  type="text"
                  className="br-input"
                  value={respondent}
                  placeholder="Anonymous"
                  onChange={(e) => setRespondent(e.target.value)}
                />
              </div>
            )}

            {/* Multi-Page Section Stepper */}
            {pages.length > 1 && currentPage && (
              <div className="rt-stepper-bar">
                <div className="rt-stepper-top">
                  <span className="rt-stepper-badge br-tabular">
                    Page {safePageIdx + 1} of {pages.length}
                  </span>
                  <span className="rt-stepper-title">{currentPage.title}</span>
                </div>
                {currentPage.description && (
                  <p className="rt-stepper-desc">{currentPage.description}</p>
                )}
                <div className="rt-stepper-dots">
                  {pages.map((p) => (
                    <button
                      key={p.index}
                      type="button"
                      className="rt-stepper-dot"
                      data-active={p.index === safePageIdx}
                      data-done={p.index < safePageIdx}
                      onClick={() => {
                        if (p.index <= safePageIdx) setPageIdx(p.index);
                      }}
                      title={p.title}
                      aria-label={`Page ${p.index + 1}: ${p.title}`}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Active Page Question Cards */}
            <div className="rt-fill-cards">
              {(currentPage?.questions ?? []).map((q) => {
                const qNumber = visibleAnswerable.findIndex((item) => item.id === q.id) + 1;
                const err = errors[q.id];
                return (
                  <div key={q.id} className="rt-fill-card" data-invalid={Boolean(err)}>
                    <div className="rt-fill-q-head">
                      <span className="rt-fill-q-num br-tabular">{qNumber}.</span>
                      <div className="rt-fill-q-titles">
                        <div className="rt-fill-q-prompt">
                          {q.prompt.trim() || 'Untitled question'}
                          {q.required && <span className="rt-req-star" aria-label="required">*</span>}
                        </div>
                        {q.helperText.trim() && (
                          <div className="rt-fill-q-helper">{q.helperText}</div>
                        )}
                      </div>
                    </div>

                    <div className="rt-fill-q-control">{renderFieldControl(q, false)}</div>

                    {err && (
                      <div className="rt-err-box" role="alert">
                        <AlertCircle size={14} className="rt-err-icon" />
                        <div>
                          <div className="rt-err-clear">{err.clear}</div>
                          {err.quip && <div className="rt-err-quip">{err.quip}</div>}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Footer Controls */}
            <div className="rt-fill-footer">
              <label className="rt-confetti-toggle">
                <input
                  type="checkbox"
                  checked={celebrate}
                  onChange={(e) => setCelebrate(e.target.checked)}
                />
                <PartyPopper size={14} />
                <span>Celebrate on submit</span>
              </label>

              <div className="rt-fill-footer-btns">
                {safePageIdx > 0 ? (
                  <button
                    type="button"
                    className="br-btn"
                    onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                  >
                    <ArrowLeft size={14} /> Back
                  </button>
                ) : (
                  <button type="button" className="br-btn br-btn-ghost" onClick={handleReset}>
                    Clear
                  </button>
                )}

                {safePageIdx < pages.length - 1 ? (
                  <button
                    type="button"
                    className="br-btn br-btn-primary rt-accent-btn"
                    onClick={handleClassicNextPage}
                  >
                    Next Page <ArrowRight size={14} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="br-btn br-btn-primary rt-accent-btn"
                    onClick={finalizeSubmit}
                  >
                    Submit Response
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODE B: Typeform-Style Conversational Mode */}
      {mode === 'conversational' && (
        <div className="rt-conv-viewport">
          <div className="rt-conv-stage">
            {!convStarted ? (
              <div className="rt-conv-slide" key="welcome-cover">
                <div className="rt-conv-eyebrow">
                  {form.published ? 'Live Survey' : 'Draft Preview'} · {visibleAnswerable.length} Questions
                </div>
                <h1 className="rt-conv-cover-title">{form.title.trim() || 'Untitled form'}</h1>
                {(form.welcomeMessage?.trim() || form.description.trim()) && (
                  <p className="rt-conv-cover-desc">
                    {form.welcomeMessage?.trim() || form.description.trim()}
                  </p>
                )}
                {form.welcomeMessage?.trim() && form.description.trim() && (
                  <p className="rt-conv-cover-sub">{form.description.trim()}</p>
                )}

                <div className="rt-conv-name-wrap">
                  <label className="rt-exp-label" htmlFor="rt-conv-respondent">
                    Your name (optional)
                  </label>
                  <input
                    id="rt-conv-respondent"
                    type="text"
                    className="br-input rt-conv-name-input"
                    value={respondent}
                    placeholder="Anonymous"
                    onChange={(e) => setRespondent(e.target.value)}
                  />
                </div>

                <div className="rt-conv-cta-row">
                  <button
                    type="button"
                    className="br-btn br-btn-primary rt-accent-btn rt-conv-primary-btn"
                    onClick={() => setConvStarted(true)}
                  >
                    Start <ArrowRight size={16} />
                  </button>
                  <span className="rt-conv-enter-hint">
                    press <span className="br-kbd">Enter ↵</span>
                  </span>
                </div>
              </div>
            ) : activeConvQuestion ? (
              <div
                className="rt-conv-slide"
                data-dir={convDir}
                key={activeConvQuestion.id}
              >
                {questionSectionMap.get(activeConvQuestion.id) && (
                  <div className="rt-conv-section-crumb">
                    {questionSectionMap.get(activeConvQuestion.id)}
                  </div>
                )}

                <div className="rt-conv-q-header">
                  <span className="rt-conv-q-index br-tabular">
                    {safeConvIdx + 1} <ArrowRight size={13} />
                  </span>
                  <h2 className="rt-conv-q-prompt">
                    {activeConvQuestion.prompt.trim() || 'Untitled question'}
                    {activeConvQuestion.required && (
                      <span className="rt-req-star" aria-label="required">*</span>
                    )}
                  </h2>
                </div>

                {activeConvQuestion.helperText.trim() && (
                  <p className="rt-conv-q-helper">{activeConvQuestion.helperText}</p>
                )}

                <div className="rt-conv-control">{renderFieldControl(activeConvQuestion, true)}</div>

                {errors[activeConvQuestion.id] && (
                  <div className="rt-err-box rt-conv-err" role="alert">
                    <AlertCircle size={14} className="rt-err-icon" />
                    <div>
                      <div className="rt-err-clear">{errors[activeConvQuestion.id].clear}</div>
                      {errors[activeConvQuestion.id].quip && (
                        <div className="rt-err-quip">{errors[activeConvQuestion.id].quip}</div>
                      )}
                    </div>
                  </div>
                )}

                <div className="rt-conv-cta-row">
                  <button
                    type="button"
                    className="br-btn br-btn-primary rt-accent-btn rt-conv-primary-btn"
                    onClick={handleConvAdvance}
                  >
                    {safeConvIdx >= visibleAnswerable.length - 1 ? (
                      <>
                        Submit <Check size={16} />
                      </>
                    ) : (
                      <>
                        OK <CornerDownLeft size={14} />
                      </>
                    )}
                  </button>
                  <span className="rt-conv-enter-hint">
                    {activeConvQuestion.kind === 'long_text' ? (
                      <>
                        press <span className="br-kbd">⌘/Ctrl+Enter</span>
                      </>
                    ) : (
                      <>
                        press <span className="br-kbd">Enter ↵</span>
                      </>
                    )}
                  </span>
                </div>
              </div>
            ) : (
              <div className="rt-conv-slide">
                <p className="rt-conv-cover-desc">This form has no visible questions yet.</p>
              </div>
            )}
          </div>

          {/* Sticky Conversational Bottom Progress & Navigation Bar */}
          <div className="rt-conv-footer">
            <div className="rt-conv-progress">
              <div className="rt-conv-progress-track">
                <div
                  className="rt-conv-progress-fill"
                  style={{
                    width: `${
                      !convStarted
                        ? 0
                        : visibleAnswerable.length > 0
                          ? Math.round(((safeConvIdx + 1) / visibleAnswerable.length) * 100)
                          : 100
                    }%`,
                  }}
                />
              </div>
              <span className="rt-conv-progress-label br-tabular">
                {convStarted
                  ? `${safeConvIdx + 1} of ${visibleAnswerable.length} · ${progressPct}% answered`
                  : `${visibleAnswerable.length} questions`}
              </span>
            </div>

            <div className="rt-conv-nav-btns">
              <button
                type="button"
                className="br-btn br-btn-sm"
                disabled={!convStarted || (safeConvIdx === 0 && !hasWelcomeCover)}
                onClick={handleConvPrev}
                title="Previous question (↑)"
                aria-label="Previous question"
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                className="br-btn br-btn-sm"
                disabled={convStarted && safeConvIdx >= visibleAnswerable.length - 1}
                onClick={handleConvAdvance}
                title="Next question (↓)"
                aria-label="Next question"
              >
                <ArrowDown size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Universal Hoard File Picker for File Upload fields */}
      <HoardFilePickerModal
        open={hoardPickerQuestionId !== null}
        onClose={() => setHoardPickerQuestionId(null)}
        onSelect={handlePickFromHoard}
        title="Attach file from Hoard"
        allowUpload
      />
    </div>
  );
}
