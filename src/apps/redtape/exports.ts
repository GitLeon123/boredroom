import {
  nowIso,
  uid,
  type CellData,
  type CellStyle,
  type CellmateWorkbook,
  type FormSubmission,
  type RedTapeForm,
  type SheetChart,
  type Slide,
  type SlideDeck,
  type SlideElement,
} from '@/core';
import { colIndexToLetter, quoteSheetNameIfNeeded } from '@/engines/formulas/types';
import { serializeCsv } from '@/engines/ooxml/csv';
import { normalizeIncomingForm } from './share';
import {
  CHART_PALETTE,
  computeAverageCompletionPct,
  computeChoiceStats,
  computeFormAverageRating,
  computeFormPrimaryNps,
  computeMatrixStats,
  computeNpsStats,
  computeRatingStats,
  formatAnswerForCsv,
  isChartableKind,
} from './utils';

function escapeFormulaString(raw: string): string {
  return raw.replace(/"/g, '""');
}

// ---------------------------------------------------------------------------
// CSV Export (RFC 4180 via shared engine)
// ---------------------------------------------------------------------------

export function exportFormResponsesCsv(form: RedTapeForm): string {
  const answerable = form.questions.filter((q) => q.kind !== 'section_break');
  const header = ['Respondent', 'Submitted At', ...answerable.map((q, i) => q.prompt.trim() || `Question ${i + 1}`)];
  const rows: string[][] = [header];

  for (const sub of form.submissions) {
    rows.push([
      sub.respondent || 'Anonymous',
      sub.submittedAt,
      ...answerable.map((q) => formatAnswerForCsv(q, sub.answers[q.id])),
    ]);
  }

  return serializeCsv(rows);
}

// ---------------------------------------------------------------------------
// Analyze in Cellmate (Rich 2-Tab Workbook with Real Formulas & Charts!)
// ---------------------------------------------------------------------------

export function buildCellmateWorkbookFromForm(form: RedTapeForm): CellmateWorkbook {
  const now = nowIso();
  const answerable = form.questions.filter((q) => q.kind !== 'section_break');
  const rawSheetName = 'Raw Responses';
  const quotedRaw = quoteSheetNameIfNeeded(rawSheetName);

  const headerStyle: CellStyle = {
    bold: true,
    bgColor: '#F3F4F6',
    borderBottom: true,
  };
  const sectionHeaderStyle: CellStyle = {
    bold: true,
    bgColor: '#FDF2F8',
    textColor: '#9D174D',
    borderBottom: true,
  };
  const labelBold: CellStyle = { bold: true };
  const numRight: CellStyle = { align: 'right', numberFormat: 'integer' };
  const decRight: CellStyle = { align: 'right', numberFormat: 'decimal2' };
  const pctRight: CellStyle = { align: 'right', numberFormat: 'percent' };

  // Tab 1: Raw Responses
  const rawCells: Record<string, CellData> = {
    A1: { raw: 'Respondent', style: headerStyle },
    B1: { raw: 'Submitted At', style: headerStyle },
  };
  const rawColWidths: Record<number, number> = { 0: 170, 1: 185 };

  answerable.forEach((q, idx) => {
    const colIdx = idx + 2;
    const colLetter = colIndexToLetter(colIdx);
    rawCells[`${colLetter}1`] = {
      raw: q.prompt.trim() || `Question ${idx + 1}`,
      style: headerStyle,
    };
    rawColWidths[colIdx] = q.kind === 'long_text' || q.kind === 'matrix' ? 240 : 175;
  });

  form.submissions.forEach((sub, rIdx) => {
    const excelRow = rIdx + 2;
    rawCells[`A${excelRow}`] = { raw: sub.respondent || 'Anonymous' };
    rawCells[`B${excelRow}`] = { raw: sub.submittedAt.slice(0, 19).replace('T', ' ') };
    answerable.forEach((q, qIdx) => {
      const colLetter = colIndexToLetter(qIdx + 2);
      const formatted = formatAnswerForCsv(q, sub.answers[q.id]);
      if (!formatted) return;
      const numericKind = q.kind === 'rating' || q.kind === 'nps' || q.kind === 'number';
      rawCells[`${colLetter}${excelRow}`] = {
        raw: formatted,
        ...(numericKind ? { style: { align: 'right' } } : {}),
      };
    });
  });

  const lastDataRow = Math.max(2, form.submissions.length + 1);

  // Tab 2: Live Summary with real =COUNTA, =COUNTIF, =AVERAGE formulas + SheetCharts!
  const sumCells: Record<string, CellData> = {};
  const charts: SheetChart[] = [];

  sumCells.A1 = {
    raw: `${form.title || 'RedTape Form'} — Live Analytics Summary`,
    style: { bold: true, fontSize: 15, textColor: form.accentColor || '#BE185D' },
  };
  sumCells.A3 = { raw: 'Metric', style: headerStyle };
  sumCells.B3 = { raw: 'Value', style: { ...headerStyle, align: 'right' } };

  sumCells.A4 = { raw: 'Total Responses', style: labelBold };
  sumCells.B4 = { raw: `=COUNTA(${quotedRaw}!A2:A${lastDataRow})`, style: numRight };

  sumCells.A5 = { raw: 'Answerable Questions', style: labelBold };
  sumCells.B5 = { raw: String(answerable.length), style: numRight };

  sumCells.A6 = { raw: 'Form Status', style: labelBold };
  sumCells.B6 = { raw: form.published ? 'Live' : 'Draft', style: { align: 'right' } };

  let row = 8;

  answerable.forEach((q, qIdx) => {
    const rawCol = colIndexToLetter(qIdx + 2);
    const dataRange = `${quotedRaw}!${rawCol}2:${rawCol}${lastDataRow}`;
    const qLabel = q.prompt.trim() || `Question ${qIdx + 1}`;

    if (q.kind === 'single_choice' || q.kind === 'multi_choice' || q.kind === 'dropdown' || q.kind === 'yes_no') {
      const options =
        q.kind === 'yes_no'
          ? ['Yes', 'No']
          : q.options.map((o) => o.trim()).filter(Boolean);
      if (options.length === 0) return;

      sumCells[`A${row}`] = { raw: `Q${qIdx + 1}: ${qLabel}`, style: sectionHeaderStyle };
      sumCells[`B${row}`] = { raw: 'Count', style: { ...sectionHeaderStyle, align: 'right' } };
      sumCells[`C${row}`] = { raw: 'Share', style: { ...sectionHeaderStyle, align: 'right' } };
      row += 1;

      const startRow = row;
      for (const opt of options) {
        const criteria =
          q.kind === 'multi_choice'
            ? `*${escapeFormulaString(opt)}*`
            : escapeFormulaString(opt);
        sumCells[`A${row}`] = { raw: opt };
        sumCells[`B${row}`] = { raw: `=COUNTIF(${dataRange}, "${criteria}")`, style: numRight };
        sumCells[`C${row}`] = { raw: `=IFERROR(B${row}/$B$4, 0)`, style: pctRight };
        row += 1;
      }
      const endRow = row - 1;

      charts.push({
        id: uid('chart'),
        title: qLabel,
        kind: q.kind === 'yes_no' ? 'donut' : 'bar',
        labelRange: `A${startRow}:A${endRow}`,
        seriesRanges: [{ name: 'Responses', range: `B${startRow}:B${endRow}`, color: form.accentColor || '#BE185D' }],
      });

      row += 1;
      return;
    }

    if (q.kind === 'rating') {
      sumCells[`A${row}`] = { raw: `Q${qIdx + 1}: ${qLabel} (Rating 1–5)`, style: sectionHeaderStyle };
      sumCells[`B${row}`] = { raw: 'Value / Count', style: { ...sectionHeaderStyle, align: 'right' } };
      sumCells[`C${row}`] = { raw: 'Share', style: { ...sectionHeaderStyle, align: 'right' } };
      row += 1;

      sumCells[`A${row}`] = { raw: 'Average Rating', style: labelBold };
      sumCells[`B${row}`] = { raw: `=IFERROR(AVERAGE(${dataRange}), 0)`, style: decRight };
      row += 1;

      const startRow = row;
      for (let star = 5; star >= 1; star--) {
        sumCells[`A${row}`] = { raw: `${star} Star${star > 1 ? 's' : ''}` };
        sumCells[`B${row}`] = { raw: `=COUNTIF(${dataRange}, ${star})`, style: numRight };
        sumCells[`C${row}`] = { raw: `=IFERROR(B${row}/$B$4, 0)`, style: pctRight };
        row += 1;
      }
      const endRow = row - 1;

      charts.push({
        id: uid('chart'),
        title: `${qLabel} — Star Distribution`,
        kind: 'bar',
        labelRange: `A${startRow}:A${endRow}`,
        seriesRanges: [{ name: 'Responses', range: `B${startRow}:B${endRow}`, color: '#C97A00' }],
      });

      row += 1;
      return;
    }

    if (q.kind === 'nps') {
      sumCells[`A${row}`] = { raw: `Q${qIdx + 1}: ${qLabel} (NPS 0–10)`, style: sectionHeaderStyle };
      sumCells[`B${row}`] = { raw: 'Count / Score', style: { ...sectionHeaderStyle, align: 'right' } };
      sumCells[`C${row}`] = { raw: 'Share', style: { ...sectionHeaderStyle, align: 'right' } };
      row += 1;

      sumCells[`A${row}`] = { raw: 'Average Score', style: labelBold };
      sumCells[`B${row}`] = { raw: `=IFERROR(AVERAGE(${dataRange}), 0)`, style: decRight };
      row += 1;

      const promRow = row;
      sumCells[`A${row}`] = { raw: 'Promoters (9–10)' };
      sumCells[`B${row}`] = { raw: `=COUNTIF(${dataRange}, ">=9")`, style: numRight };
      sumCells[`C${row}`] = { raw: `=IFERROR(B${row}/$B$4, 0)`, style: pctRight };
      row += 1;

      sumCells[`A${row}`] = { raw: 'Passives (7–8)' };
      sumCells[`B${row}`] = {
        raw: `=COUNTIF(${dataRange}, ">=7")-COUNTIF(${dataRange}, ">=9")`,
        style: numRight,
      };
      sumCells[`C${row}`] = { raw: `=IFERROR(B${row}/$B$4, 0)`, style: pctRight };
      row += 1;

      const detRow = row;
      sumCells[`A${row}`] = { raw: 'Detractors (0–6)' };
      sumCells[`B${row}`] = { raw: `=COUNTIF(${dataRange}, "<=6")`, style: numRight };
      sumCells[`C${row}`] = { raw: `=IFERROR(B${row}/$B$4, 0)`, style: pctRight };
      row += 1;

      sumCells[`A${row}`] = { raw: 'Net Promoter Score (NPS)', style: labelBold };
      sumCells[`B${row}`] = {
        raw: `=IFERROR((B${promRow}-B${detRow})/COUNTA(${dataRange})*100, 0)`,
        style: decRight,
      };
      row += 1;

      charts.push({
        id: uid('chart'),
        title: `${qLabel} — NPS Breakdown`,
        kind: 'donut',
        labelRange: `A${promRow}:A${detRow}`,
        seriesRanges: [{ name: 'Respondents', range: `B${promRow}:B${detRow}`, color: '#1D9A6C' }],
      });

      row += 1;
      return;
    }

    if (q.kind === 'number') {
      sumCells[`A${row}`] = { raw: `Q${qIdx + 1}: ${qLabel} (Numeric)`, style: sectionHeaderStyle };
      sumCells[`B${row}`] = { raw: 'Statistic', style: { ...sectionHeaderStyle, align: 'right' } };
      row += 1;

      sumCells[`A${row}`] = { raw: 'Answered Count' };
      sumCells[`B${row}`] = { raw: `=COUNTA(${dataRange})`, style: numRight };
      row += 1;
      sumCells[`A${row}`] = { raw: 'Average' };
      sumCells[`B${row}`] = { raw: `=IFERROR(AVERAGE(${dataRange}), 0)`, style: decRight };
      row += 1;
      sumCells[`A${row}`] = { raw: 'Minimum' };
      sumCells[`B${row}`] = { raw: `=IFERROR(MIN(${dataRange}), 0)`, style: decRight };
      row += 1;
      sumCells[`A${row}`] = { raw: 'Maximum' };
      sumCells[`B${row}`] = { raw: `=IFERROR(MAX(${dataRange}), 0)`, style: decRight };
      row += 2;
      return;
    }

    if (q.kind === 'matrix') {
      const rows = q.options.filter((r) => r.trim().length > 0);
      const cols = q.matrixColumns?.filter((c) => c.trim().length > 0) ?? ['Poor', 'Fair', 'Good', 'Great'];
      if (rows.length === 0 || cols.length === 0) return;

      sumCells[`A${row}`] = { raw: `Q${qIdx + 1}: ${qLabel}`, style: sectionHeaderStyle };
      cols.forEach((col, cIdx) => {
        sumCells[`${colIndexToLetter(cIdx + 1)}${row}`] = {
          raw: col,
          style: { ...sectionHeaderStyle, align: 'right' },
        };
      });
      row += 1;

      for (const rLabel of rows) {
        sumCells[`A${row}`] = { raw: rLabel };
        cols.forEach((cLabel, cIdx) => {
          const criteria = `*${escapeFormulaString(`${rLabel}: ${cLabel}`)}*`;
          sumCells[`${colIndexToLetter(cIdx + 1)}${row}`] = {
            raw: `=COUNTIF(${dataRange}, "${criteria}")`,
            style: numRight,
          };
        });
        row += 1;
      }
      row += 1;
      return;
    }

    // Open text / email / date / url / file_upload / signature count summary
    sumCells[`A${row}`] = { raw: `Q${qIdx + 1}: ${qLabel}`, style: labelBold };
    sumCells[`B${row}`] = { raw: `=COUNTA(${dataRange})`, style: numRight };
    sumCells[`C${row}`] = { raw: 'answered', style: { textColor: '#6B7280' } };
    row += 1;
  });

  return {
    schemaVersion: 2,
    title: `${form.title || 'RedTape Survey'} — Analysis`,
    activeSheet: 1,
    namedRanges: {},
    updatedAt: now,
    sheets: [
      {
        id: uid('sheet'),
        name: rawSheetName,
        rows: Math.max(100, form.submissions.length + 25),
        cols: Math.max(26, answerable.length + 6),
        freezeRows: 1,
        freezeCols: 0,
        cells: rawCells,
        colWidths: rawColWidths,
        rowHeights: {},
        conditionalRules: [],
        validations: {},
        charts: [],
      },
      {
        id: uid('sheet'),
        name: 'Summary',
        rows: Math.max(100, row + 20),
        cols: 26,
        freezeRows: 0,
        freezeCols: 0,
        cells: sumCells,
        colWidths: { 0: 320, 1: 130, 2: 110, 3: 110, 4: 110 },
        rowHeights: {},
        conditionalRules: [],
        validations: {},
        charts,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Turn Results into Slideways Deck (KPI Title Slide + Chart Slides!)
// ---------------------------------------------------------------------------

export function buildSlideDeckFromForm(form: RedTapeForm): SlideDeck {
  const now = nowIso();
  const accent = form.accentColor || '#BE185D';
  const submissions = form.submissions;
  const answerable = form.questions.filter((q) => q.kind !== 'section_break');
  const avgRating = computeFormAverageRating(form, submissions);
  const primaryNps = computeFormPrimaryNps(form, submissions);
  const completionPct = computeAverageCompletionPct(form, submissions);

  const kpiCards: { label: string; value: string }[] = [
    { label: 'TOTAL RESPONSES', value: String(submissions.length) },
    { label: 'QUESTIONS', value: String(answerable.length) },
    avgRating !== null
      ? { label: 'AVG RATING', value: `${avgRating.toFixed(1)} ★` }
      : primaryNps !== null
        ? { label: 'NPS SCORE', value: `${primaryNps >= 0 ? '+' : ''}${primaryNps}` }
        : { label: 'COMPLETION', value: `${completionPct}%` },
  ];

  const titleElements: SlideElement[] = [
    {
      id: uid('el'),
      kind: 'pill_badge',
      x: 340,
      y: 66,
      w: 280,
      h: 34,
      rotation: 0,
      content: `REDTAPE FINDINGS · ${submissions.length} RESPONSES`,
      fillColor: '#FDF2F8',
      textColor: accent,
      fontSize: 12,
      align: 'center',
      bold: true,
      opacity: 100,
    },
    {
      id: uid('el'),
      kind: 'heading',
      x: 72,
      y: 122,
      w: 816,
      h: 96,
      rotation: 0,
      content: form.title || 'Survey Results',
      fontSize: 44,
      align: 'center',
      bold: true,
      opacity: 100,
    },
    {
      id: uid('el'),
      kind: 'text',
      x: 120,
      y: 222,
      w: 720,
      h: 58,
      rotation: 0,
      content:
        form.description.trim() ||
        `Executive summary generated locally from ${submissions.length} survey response(s).`,
      fontSize: 19,
      align: 'center',
      opacity: 76,
    },
    ...kpiCards.map(
      (kpi, idx): SlideElement => ({
        id: uid('el'),
        kind: 'metric_card',
        x: 96 + idx * 268,
        y: 326,
        w: 232,
        h: 128,
        rotation: 0,
        content: `${kpi.value}\n${kpi.label}`,
        fillColor: '#F8FAFC',
        textColor: idx === 0 ? accent : '#1D1D1F',
        strokeColor: '#E5E7EB',
        strokeWidth: 1,
        borderRadius: 14,
        fontSize: 32,
        align: 'center',
        bold: true,
        opacity: 100,
      }),
    ),
  ];

  const slides: Slide[] = [
    {
      id: uid('slide'),
      layout: 'title',
      accentOverride: accent,
      speakerNotes: `Survey summary for "${form.title}" with ${submissions.length} responses and ${completionPct}% average completion.`,
      elements: titleElements,
    },
  ];

  // 1 chart slide per chartable question
  answerable.forEach((q, idx) => {
    if (!isChartableKind(q.kind)) return;
    const prompt = q.prompt.trim() || `Question ${idx + 1}`;
    let chartKind: 'bar' | 'donut' = 'bar';
    let chartData: { label: string; value: number; color?: string }[] = [];
    let takeaway = '';

    if (q.kind === 'single_choice' || q.kind === 'multi_choice' || q.kind === 'dropdown' || q.kind === 'yes_no') {
      const stats = computeChoiceStats(q, submissions, accent);
      chartKind = q.kind === 'yes_no' ? 'donut' : 'bar';
      chartData = stats.items.map((item) => ({
        label: item.label,
        value: item.count,
        color: item.color,
      }));
      const top = [...stats.items].sort((a, b) => b.count - a.count)[0];
      takeaway = top && stats.answeredCount > 0
        ? `Leading response: "${top.label}" (${top.count} of ${stats.answeredCount} · ${top.pct}%)`
        : 'No responses recorded for this question yet.';
    } else if (q.kind === 'rating') {
      const stats = computeRatingStats(q, submissions);
      chartKind = 'bar';
      chartData = stats.items.map((item) => ({
        label: `${item.label} ★`,
        value: item.count,
        color: item.color,
      }));
      takeaway =
        stats.answeredCount > 0
          ? `Average rating: ${stats.average.toFixed(2)} / 5.0 across ${stats.answeredCount} responses.`
          : 'No ratings submitted yet.';
    } else if (q.kind === 'nps') {
      const stats = computeNpsStats(q, submissions);
      chartKind = 'donut';
      chartData = [
        { label: 'Promoters (9–10)', value: stats.promoters, color: '#1D9A6C' },
        { label: 'Passives (7–8)', value: stats.passives, color: '#C97A00' },
        { label: 'Detractors (0–6)', value: stats.detractors, color: '#D93025' },
      ];
      takeaway =
        stats.total > 0
          ? `Net Promoter Score: ${stats.npsScore >= 0 ? '+' : ''}${stats.npsScore} (${stats.promotersPct}% Promoters · ${stats.detractorsPct}% Detractors)`
          : 'No NPS scores submitted yet.';
    } else if (q.kind === 'matrix') {
      const stats = computeMatrixStats(q, submissions);
      chartKind = 'bar';
      chartData = stats.columns.map((col, cIdx) => {
        let sum = 0;
        for (const r of stats.rows) {
          sum += stats.counts[r]?.[col] ?? 0;
        }
        return {
          label: col,
          value: sum,
          color: CHART_PALETTE[cIdx % CHART_PALETTE.length],
        };
      });
      takeaway = `Aggregated matrix selections across ${stats.rows.length} dimensions (${stats.answeredCount} respondents).`;
    }

    slides.push({
      id: uid('slide'),
      layout: 'chart_metric',
      accentOverride: accent,
      speakerNotes: `${prompt} — ${takeaway}`,
      elements: [
        {
          id: uid('el'),
          kind: 'heading',
          x: 56,
          y: 38,
          w: 848,
          h: 64,
          rotation: 0,
          content: prompt,
          fontSize: 30,
          align: 'left',
          bold: true,
          opacity: 100,
        },
        {
          id: uid('el'),
          kind: 'text',
          x: 56,
          y: 102,
          w: 848,
          h: 34,
          rotation: 0,
          content: takeaway,
          textColor: accent,
          fontSize: 16,
          align: 'left',
          bold: true,
          opacity: 92,
        },
        {
          id: uid('el'),
          kind: 'chart',
          x: 56,
          y: 150,
          w: 848,
          h: 344,
          rotation: 0,
          content: prompt,
          fontSize: 14,
          align: 'left',
          opacity: 100,
          chartConfig: {
            kind: chartKind,
            title: prompt,
            data: chartData,
          },
        },
      ],
    });
  });

  // Add open-text highlights slide if open-text answers exist
  const textQs = answerable.filter((q) => q.kind === 'short_text' || q.kind === 'long_text');
  const quotes: string[] = [];
  for (const q of textQs) {
    for (const sub of submissions) {
      const text = (sub.answers[q.id] ?? []).join(' ').trim();
      if (text && quotes.length < 6) {
        quotes.push(`"${text}" — ${sub.respondent || 'Anonymous'}`);
      }
    }
  }
  if (quotes.length > 0) {
    slides.push({
      id: uid('slide'),
      layout: 'title_body',
      accentOverride: accent,
      speakerNotes: 'Verbatim highlights selected from open-ended survey responses.',
      elements: [
        {
          id: uid('el'),
          kind: 'heading',
          x: 64,
          y: 46,
          w: 832,
          h: 60,
          rotation: 0,
          content: 'Voice of the Respondent',
          fontSize: 34,
          align: 'left',
          bold: true,
          opacity: 100,
        },
        {
          id: uid('el'),
          kind: 'bullet_list',
          x: 64,
          y: 130,
          w: 832,
          h: 350,
          rotation: 0,
          content: quotes.join('\n'),
          fontSize: 19,
          align: 'left',
          opacity: 95,
        },
      ],
    });
  }

  return {
    schemaVersion: 2,
    title: `${form.title || 'Survey'} — Executive Deck`,
    theme: 'minimal_light',
    transition: 'fade',
    updatedAt: now,
    slides,
  };
}

// ---------------------------------------------------------------------------
// JSON Import (Supports FormSubmission[] OR RedTapeForm)
// ---------------------------------------------------------------------------

export type JsonImportResult =
  | { kind: 'submissions'; submissions: FormSubmission[] }
  | { kind: 'form'; form: RedTapeForm };

export function parseImportedRedTapeJson(rawJson: string): JsonImportResult {
  const parsed: unknown = JSON.parse(rawJson);

  if (Array.isArray(parsed)) {
    const submissions: FormSubmission[] = parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => {
        const answersObj: Record<string, string[]> = {};
        if (item.answers && typeof item.answers === 'object') {
          for (const [k, v] of Object.entries(item.answers as Record<string, unknown>)) {
            if (Array.isArray(v)) {
              answersObj[k] = v.map((entry) => String(entry));
            } else if (v !== undefined && v !== null) {
              answersObj[k] = [String(v)];
            }
          }
        }
        return {
          id: uid('sub'),
          submittedAt:
            typeof item.submittedAt === 'string'
              ? item.submittedAt
              : typeof item.submitted_at === 'string'
                ? item.submitted_at
                : nowIso(),
          respondent:
            typeof item.respondent === 'string' && item.respondent.trim()
              ? item.respondent
              : 'Anonymous',
          answers: answersObj,
        };
      });

    if (submissions.length === 0) {
      throw new Error('JSON array did not contain any valid submissions.');
    }
    return { kind: 'submissions', submissions };
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.questions)) {
      const form = normalizeIncomingForm(obj);
      if (Array.isArray(obj.submissions)) {
        const importedSubs = parseImportedRedTapeJson(JSON.stringify(obj.submissions));
        if (importedSubs.kind === 'submissions') {
          form.submissions = importedSubs.submissions;
        }
      }
      return { kind: 'form', form: { ...form, id: uid('form') } };
    }
  }

  throw new Error('Unrecognized JSON structure. Expected a form object or an array of submissions.');
}
