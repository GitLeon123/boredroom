import { describe, expect, it } from 'vitest';
import { FormulaEngine } from '@/engines/formulas';
import { buildSampleFormWorkspace } from '@/storage';
import { buildCellmateWorkbookFromForm, buildSlideDeckFromForm, exportFormResponsesCsv } from './exports';
import { decodeFormFromHashPayload, encodeFormToHashPayload } from './share';
import { SIMULATED_PERSONAS, simulateCrowdResponses } from './simulate';
import { REDTAPE_TEMPLATES } from './templates';
import {
  getVisibleQuestionIds,
  splitQuestionsIntoPages,
  validateQuestions,
} from './utils';

describe('RedTape core logic, sharing, simulation & cross-app exports', () => {
  it('encodes and decodes #redtape= share payloads without submissions', async () => {
    const sample = buildSampleFormWorkspace().forms[0];
    const encoded = await encodeFormToHashPayload(sample);
    const decoded = await decodeFormFromHashPayload(`https://example.local/#redtape=${encoded}`);
    expect(decoded.title).toBe(sample.title);
    expect(decoded.questions.length).toBe(sample.questions.length);
    expect(decoded.submissions).toEqual([]);
  });

  it('simulates 10 crowd personas (incl. Toby Flenderson-ish) and evaluates all Cellmate Summary formulas cleanly', () => {
    const form = REDTAPE_TEMPLATES[0].build();
    const batch = simulateCrowdResponses(form, 10);
    expect(batch.length).toBe(10);
    expect(SIMULATED_PERSONAS).toContain('Toby Flenderson-ish');

    const populated = { ...form, submissions: batch };
    const csv = exportFormResponsesCsv(populated);
    expect(csv).toContain('Toby Flenderson-ish');

    const wb = buildCellmateWorkbookFromForm(populated);
    expect(wb.sheets.length).toBe(2);
    expect(wb.sheets[0].name).toBe('Raw Responses');
    expect(wb.sheets[1].name).toBe('Summary');
    expect(wb.sheets[1].charts.length).toBeGreaterThan(0);

    // Evaluate every generated formula cleanly against Cellmate's FormulaEngine
    const engine = new FormulaEngine();
    engine.loadWorkbook(wb);
    const totalCell = engine.getValue('Summary', 'B4');
    expect(totalCell).toEqual({ type: 'number', value: 10 });

    // Confirm zero formula errors across the entire Summary sheet
    for (const ref of Object.keys(wb.sheets[1].cells)) {
      const val = engine.getValue('Summary', ref);
      expect(val.type).not.toBe('error');
    }

    const deck = buildSlideDeckFromForm(populated);
    expect(deck.slides.length).toBeGreaterThanOrEqual(2);
  });

  it('evaluates multi-rule conditional logic, multi-page section splits, and validation quips', () => {
    const retro = REDTAPE_TEMPLATES[2].build();
    const visibleEmpty = getVisibleQuestionIds(retro.questions, {});
    const visibleQuestions = retro.questions.filter((q) => visibleEmpty.has(q.id));
    const pages = splitQuestionsIntoPages(visibleQuestions);
    expect(pages.length).toBeGreaterThanOrEqual(1);

    const errors = validateQuestions(visibleQuestions, {}, 'full');
    const firstRequired = visibleQuestions.find((q) => q.required && q.kind !== 'section_break');
    if (firstRequired) {
      expect(errors[firstRequired.id]?.clear).toBeTruthy();
      expect(errors[firstRequired.id]?.quip).toBeTruthy();
    }
  });
});
