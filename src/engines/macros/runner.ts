import { JARGON_DETOX_DICTIONARY, SCRIPT_ERROR_QUIPS } from '@/core/humor';
import { colIndexToLetter, formatA1 } from '@/engines/formulas/types';
import type { MacroAction, MacroRunContext, MacroRunResult } from './types';

const DEFAULT_MAX_STEPS = 10_000;

class StepBudgetError extends Error {
  constructor(limit: number) {
    super(`Macro exceeded step budget of ${limit.toLocaleString()} steps.`);
    this.name = 'StepBudgetError';
  }
}

class SandboxSecurityError extends Error {
  constructor(token: string) {
    super(`Blocked access to restricted identifier '${token}' in macro sandbox.`);
    this.name = 'SandboxSecurityError';
  }
}

const FORBIDDEN_IDENTIFIERS = new Set([
  'window',
  'document',
  'globalThis',
  'self',
  'global',
  'process',
  'require',
  'module',
  'exports',
  'eval',
  'Function',
  'AsyncFunction',
  'GeneratorFunction',
  'constructor',
  '__proto__',
  'prototype',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'navigator',
  'location',
  'history',
  'importScripts',
  'Worker',
  'SharedWorker',
  'BroadcastChannel',
  'Proxy',
  'Reflect',
]);

/**
 * Strips strings and comments from JS source so static identifier checks
 * and loop-guard instrumentation never corrupt string literals.
 */
function scanAndValidateSource(source: string): string {
  const len = source.length;
  let i = 0;
  let instrumented = '';

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // Single-line comment
    if (ch === '/' && next === '/') {
      const start = i;
      i += 2;
      while (i < len && source[i] !== '\n') i++;
      instrumented += source.slice(start, i);
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i = Math.min(len, i + 2);
      instrumented += source.slice(start, i);
      continue;
    }

    // String literals ('...', "...", `...`)
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      const start = i;
      i++;
      while (i < len) {
        if (source[i] === '\\') {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      instrumented += source.slice(start, i);
      continue;
    }

    // Identifier check
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      while (i < len && /[A-Za-z0-9_$]/.test(source[i])) i++;
      const word = source.slice(start, i);

      if (FORBIDDEN_IDENTIFIERS.has(word)) {
        throw new SandboxSecurityError(word);
      }

      // Instrument loop headers `for (...) {`, `while (...) {`, `do {`
      if (word === 'for' || word === 'while') {
        instrumented += word;
        // Copy whitespace + balanced (...)
        let j = i;
        while (j < len && /\s/.test(source[j])) j++;
        if (source[j] === '(') {
          let depth = 0;
          const parenStart = i;
          j++;
          depth = 1;
          while (j < len && depth > 0) {
            const c = source[j];
            if (c === "'" || c === '"' || c === '`') {
              const q = c;
              j++;
              while (j < len) {
                if (source[j] === '\\') {
                  j += 2;
                  continue;
                }
                if (source[j] === q) {
                  j++;
                  break;
                }
                j++;
              }
              continue;
            }
            if (c === '(') depth++;
            else if (c === ')') depth--;
            j++;
          }
          // Check identifiers inside loop header
          const headerChunk = source.slice(parenStart, j);
          assertNoForbiddenInSnippet(headerChunk);
          instrumented += headerChunk;
          i = j;
          while (i < len && /\s/.test(source[i])) {
            instrumented += source[i];
            i++;
          }
          if (source[i] === '{') {
            instrumented += '{ __tick(); ';
            i++;
          } else {
            // Single-statement loop body -> wrap tick via comma or keep safe
            instrumented += '{ __tick(); } ';
          }
          continue;
        }
        continue;
      }

      if (word === 'do') {
        instrumented += word;
        while (i < len && /\s/.test(source[i])) {
          instrumented += source[i];
          i++;
        }
        if (source[i] === '{') {
          instrumented += '{ __tick(); ';
          i++;
        }
        continue;
      }

      instrumented += word;
      continue;
    }

    instrumented += ch;
    i++;
  }

  return instrumented;
}

function assertNoForbiddenInSnippet(snippet: string): void {
  const tokens = snippet.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? [];
  for (const t of tokens) {
    if (FORBIDDEN_IDENTIFIERS.has(t)) {
      throw new SandboxSecurityError(t);
    }
  }
}

export function runMacroActions(
  actions: readonly MacroAction[],
  maxSteps = DEFAULT_MAX_STEPS,
): MacroRunResult {
  const out: MacroAction[] = [];
  const trace: string[] = [];
  let steps = 0;

  for (const act of actions) {
    steps++;
    if (steps > maxSteps) {
      return {
        ok: false,
        actions: out,
        trace,
        stepsExecuted: steps - 1,
        error: {
          kind: 'stepBudget',
          message: `Action macro exceeded step budget of ${maxSteps}.`,
          quip: SCRIPT_ERROR_QUIPS.stepBudget,
        },
      };
    }
    out.push({ ...act });
    trace.push(`[action] ${act.type}`);
  }

  return { ok: true, actions: out, trace, stepsExecuted: steps };
}

export function runMacroScript(
  script: string,
  context: MacroRunContext = {},
): MacroRunResult {
  const trimmed = script.trim();
  const maxSteps = Math.max(1, Math.min(context.maxSteps ?? DEFAULT_MAX_STEPS, 50_000));

  if (!trimmed) {
    return { ok: true, actions: [], trace: ['(empty macro script)'], stepsExecuted: 0 };
  }

  // Support structured JSON action array macros directly
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (
        Array.isArray(parsed) &&
        parsed.every((item) => item && typeof item === 'object' && typeof (item as MacroAction).type === 'string')
      ) {
        return runMacroActions(parsed as MacroAction[], maxSteps);
      }
    } catch {
      // Fall through to JS script execution
    }
  }

  const actions: MacroAction[] = [];
  const trace: string[] = [];
  let stepsExecuted = 0;

  const tick = () => {
    stepsExecuted++;
    if (stepsExecuted > maxSteps) {
      throw new StepBudgetError(maxSteps);
    }
  };

  const emit = (type: string, app: MacroAction['app'], payload: Record<string, unknown> = {}) => {
    tick();
    const action: MacroAction = {
      type,
      app,
      payload,
      ...payload,
    };
    actions.push(action);
    const summary = formatActionTrace(type, payload);
    trace.push(summary);
    return action;
  };

  // App API hooks
  const sheetApi = {
    setCell: (cell: string, value: string | number | boolean) =>
      emit('cellmate.setCell', 'cellmate', { cell, value: String(value) }),
    setFormula: (cell: string, formula: string) =>
      emit('cellmate.setFormula', 'cellmate', {
        cell,
        formula: formula.startsWith('=') ? formula : `=${formula}`,
      }),
    formatRange: (
      range: string,
      style: {
        bold?: boolean;
        italic?: boolean;
        align?: 'left' | 'center' | 'right';
        bgColor?: string;
        bg?: string;
        textColor?: string;
        numberFormat?: string;
        numFmt?: string;
      } = {},
    ) =>
      emit('cellmate.formatRange', 'cellmate', {
        range,
        bold: style.bold,
        italic: style.italic,
        align: style.align,
        bgColor: style.bgColor ?? style.bg,
        textColor: style.textColor,
        numberFormat: style.numberFormat ?? style.numFmt,
      }),
    sortRange: (range: string, column = 0, ascending = true) =>
      emit('cellmate.sortRange', 'cellmate', { range, column, ascending }),
    fillDown: (range: string) => emit('cellmate.fillDown', 'cellmate', { range }),
    autosumRow: (range: string, targetCell?: string) =>
      emit('cellmate.autosumRow', 'cellmate', { range, targetCell }),
    autosumCol: (range: string, targetCell?: string) =>
      emit('cellmate.autosumCol', 'cellmate', { range, targetCell }),
    highlightAbove: (range: string, threshold: number, bgColor = '#FEE2E2') =>
      emit('cellmate.highlightAbove', 'cellmate', { range, threshold, bgColor }),
    insertRow: (index: number) => emit('cellmate.insertRow', 'cellmate', { index }),
    insertCol: (index: number) => emit('cellmate.insertCol', 'cellmate', { index }),
  };

  const docApi = {
    insertHeading: (level: 1 | 2 | 3, text: string) =>
      emit('typo.insertHeading', 'typo', { level, text }),
    insertParagraph: (text: string) => emit('typo.insertParagraph', 'typo', { text }),
    insertChecklist: (items: string[]) => emit('typo.insertChecklist', 'typo', { items }),
    insertMeetingTemplate: (title: string, attendees: string[] = []) =>
      emit('typo.insertMeetingTemplate', 'typo', { title, attendees }),
    replaceText: (find: string, replace: string, caseSensitive = false) =>
      emit('typo.replaceText', 'typo', { find, replace, caseSensitive }),
    jargonDetox: () => {
      for (const entry of JARGON_DETOX_DICTIONARY) {
        emit('typo.replaceText', 'typo', {
          find: entry.phrase,
          replace: entry.replacement,
          caseSensitive: false,
        });
      }
    },
    cleanWhitespace: () => emit('typo.cleanWhitespace', 'typo', {}),
    appendWordCount: () => emit('typo.appendWordCount', 'typo', {}),
  };

  const deckApi = {
    addSlide: (layout: string, title?: string) =>
      emit('slideways.addSlide', 'slideways', { layout, title }),
    setTitle: (text: string) => emit('slideways.setTitle', 'slideways', { text }),
    addMetric: (label: string, value: string, detail?: string) =>
      emit('slideways.addMetric', 'slideways', { label, value, detail }),
    setTheme: (theme: string) => emit('slideways.setTheme', 'slideways', { theme }),
    addSpeakerNote: (note: string) => emit('slideways.addSpeakerNote', 'slideways', { note }),
  };

  const mailApi = {
    addLabel: (threadId: string, label: string) =>
      emit('replyall.addLabel', 'replyall', { threadId, label }),
    star: (threadId: string, starred = true) =>
      emit('replyall.star', 'replyall', { threadId, starred }),
    archive: (threadId: string) => emit('replyall.archive', 'replyall', { threadId }),
    markRead: (threadId: string, read = true) =>
      emit('replyall.markRead', 'replyall', { threadId, read }),
    snooze: (threadId: string, until: string) =>
      emit('replyall.snooze', 'replyall', { threadId, until }),
    mute: (threadId: string, muted = true) =>
      emit('replyall.mute', 'replyall', { threadId, muted }),
    runInboxRules: () => emit('replyall.runInboxRules', 'replyall', {}),
    compose: (opts: { to?: string[]; subject?: string; body?: string }) =>
      emit('replyall.compose', 'replyall', opts),
  };

  const calApi = {
    createEvent: (opts: {
      title: string;
      date?: string;
      startMinutes?: number;
      durationMinutes?: number;
      category?: string;
      notes?: string;
    }) => emit('overbook.createEvent', 'overbook', opts),
    protectFocus: (hours = 2) => emit('overbook.protectFocus', 'overbook', { hours }),
    declineAgendaLess: () => emit('overbook.declineAgendaLess', 'overbook', {}),
  };

  const noteApi = {
    createNote: (title: string, markdown: string, notebook = 'General', tags: string[] = []) =>
      emit('napkin.createNote', 'napkin', { title, markdown, notebook, tags }),
    appendNote: (markdown: string) => emit('napkin.appendNote', 'napkin', { markdown }),
    addTag: (tag: string) => emit('napkin.addTag', 'napkin', { tag }),
    createDailyNote: () => emit('napkin.createDailyNote', 'napkin', {}),
  };

  // Global cross-app & convenience helpers (supporting both camelCase and classic snake_case)
  const globals: Record<string, unknown> = {
    __tick: tick,
    app: context.app ?? 'any',
    vars: { ...(context.vars ?? {}) },
    // App namespaces
    sheet: sheetApi,
    cellmate: sheetApi,
    doc: docApi,
    typo: docApi,
    deck: deckApi,
    slideways: deckApi,
    mail: mailApi,
    replyall: mailApi,
    cal: calApi,
    overbook: calApi,
    note: noteApi,
    napkin: noteApi,
    // Cross-app & utility functions
    confetti: () => emit('global.confetti', 'any', {}),
    trigger_confetti: () => emit('global.confetti', 'any', {}),
    toast: (title: string, detail?: string, level: 'info' | 'success' | 'warning' | 'error' = 'success', quip?: string) =>
      emit('global.toast', 'any', { title, detail, level, quip }),
    show_toast: (title: string, detail?: string, level = 'success', quip?: string) =>
      emit('global.toast', 'any', { title, detail, level, quip }),
    createDoc: (title: string, text: string) =>
      emit('global.createDoc', 'typo', { title, text }),
    create_doc: (title: string, text: string) =>
      emit('global.createDoc', 'typo', { title, text }),
    createSheetCsv: (title: string, csv: string) =>
      emit('global.createSheetCsv', 'cellmate', { title, csv }),
    create_sheet_csv: (title: string, csv: string) =>
      emit('global.createSheetCsv', 'cellmate', { title, csv }),
    log: (...parts: unknown[]) => {
      tick();
      trace.push(`[log] ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}`);
    },
    colLetter: (index: number) => colIndexToLetter(index),
    col_letter: (index: number) => colIndexToLetter(index),
    cellRef: (row: number, col: number) => formatA1(row, col),
    rangeRef: (r1: number, c1: number, r2: number, c2: number) =>
      `${formatA1(r1, c1)}:${formatA1(r2, c2)}`,
    // Classic v1 snake_case shorthands
    set_cell: sheetApi.setCell,
    set_formula: sheetApi.setFormula,
    format_range: sheetApi.formatRange,
    sort_range: sheetApi.sortRange,
    fill_down: sheetApi.fillDown,
    autosum_row: sheetApi.autosumRow,
    autosum_col: sheetApi.autosumCol,
    highlight_above: sheetApi.highlightAbove,
    insert_row: sheetApi.insertRow,
    insert_col: sheetApi.insertCol,
    insert_heading: docApi.insertHeading,
    insert_paragraph: docApi.insertParagraph,
    insert_checklist: docApi.insertChecklist,
    insert_meeting_template: docApi.insertMeetingTemplate,
    replace_text: docApi.replaceText,
    clean_whitespace: docApi.cleanWhitespace,
    append_word_count_summary: docApi.appendWordCount,
    add_label: mailApi.addLabel,
    star_thread: mailApi.star,
    archive_thread: mailApi.archive,
    mark_read: mailApi.markRead,
    snooze_thread: mailApi.snooze,
    // Safe built-ins
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Date,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    // Inject user vars directly if safe
    ...filterSafeVars(context.vars),
  };

  let instrumented: string;
  try {
    instrumented = scanAndValidateSource(trimmed);
  } catch (err) {
    if (err instanceof SandboxSecurityError) {
      return {
        ok: false,
        actions,
        trace,
        stepsExecuted,
        error: {
          kind: 'security',
          message: err.message,
          quip: SCRIPT_ERROR_QUIPS.runtime,
        },
      };
    }
    return {
      ok: false,
      actions,
      trace,
      stepsExecuted,
      error: {
        kind: 'syntax',
        message: err instanceof Error ? err.message : 'Failed to validate macro.',
        quip: SCRIPT_ERROR_QUIPS.syntax,
      },
    };
  }

  const paramNames = Object.keys(globals);
  const paramValues = paramNames.map((k) => globals[k]);

  let compiled: (...args: unknown[]) => unknown;
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    compiled = new Function(
      ...paramNames,
      `"use strict";\n__tick();\n${instrumented}`,
    ) as (...args: unknown[]) => unknown;
  } catch (err) {
    return {
      ok: false,
      actions,
      trace,
      stepsExecuted,
      error: {
        kind: 'syntax',
        message: err instanceof Error ? err.message : 'Syntax error in macro script.',
        quip: SCRIPT_ERROR_QUIPS.syntax,
      },
    };
  }

  try {
    compiled(...paramValues);
    return { ok: true, actions, trace, stepsExecuted };
  } catch (err) {
    if (err instanceof StepBudgetError) {
      return {
        ok: false,
        actions,
        trace,
        stepsExecuted,
        error: {
          kind: 'stepBudget',
          message: err.message,
          quip: SCRIPT_ERROR_QUIPS.stepBudget,
        },
      };
    }
    return {
      ok: false,
      actions,
      trace,
      stepsExecuted,
      error: {
        kind: 'runtime',
        message: err instanceof Error ? err.message : String(err),
        quip: SCRIPT_ERROR_QUIPS.runtime,
      },
    };
  }
}

function filterSafeVars(vars?: Record<string, unknown>): Record<string, unknown> {
  if (!vars) return {};
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(vars)) {
    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) && !FORBIDDEN_IDENTIFIERS.has(k)) {
      safe[k] = v;
    }
  }
  return safe;
}

function formatActionTrace(type: string, payload: Record<string, unknown>): string {
  const entries = Object.entries(payload).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return `✓ ${type}()`;
  const compact = entries
    .map(([k, v]) => `${k}=${typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v)}`)
    .join(', ');
  return `✓ ${type}(${compact})`;
}
