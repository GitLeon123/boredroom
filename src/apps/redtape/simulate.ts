import { uid, type FormQuestion, type FormSubmission, type RedTapeForm } from '@/core';
import { encodeMatrixCell, getVisibleQuestionIds } from './utils';

export const SIMULATED_PERSONAS: readonly string[] = [
  'Elena Rostova',
  'Marcus Vance',
  'Devon Brooks',
  'Hana Takahashi',
  "Liam O'Connor",
  'Nadia Benali',
  'Toby Flenderson-ish',
  'Sora Kim',
  'Clara Lindqvist',
  'Omar Farooq',
] as const;

export const SIMULATED_SHORT_QUIPS: readonly string[] = [
  'Oat milk cold brew on tap, please.',
  'Literally anything except unflavored rice cakes.',
  'Warm croissants on Tuesdays to soften the 2 PM triple-booking.',
  'Emergency gummy bears near the CI dashboard.',
  'Good espresso beans — consider it cloud infrastructure.',
  'Sparkling yuzu water and dark chocolate pretzels.',
  'Pre-shelled pistachios for maximum Q4 typing velocity.',
  'Chili lime mango slices and kettle chips.',
] as const;

export const SIMULATED_LONG_QUIPS: readonly string[] = [
  'Decide whether we ship on Friday or push to Monday before inviting 11 observers.',
  "Align on one single naming convention that bans '_FINAL_v3'.",
  'Confirm who actually owns the office espresso tamper.',
  'Approve the Q1 browser performance budget and retire the weekly status deck.',
  'Automate release notes from closed sprint tickets so Friday wrap-up takes 4 minutes.',
  'Establish a strict no-meeting Wednesday afternoon block across Product and Engineering.',
] as const;

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makePrng(seed: number): () => number {
  let s = seed || 1337;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSyntheticSignatureSvg(name: string): string {
  const safe = name.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="90" viewBox="0 0 320 90"><rect width="320" height="90" fill="#ffffff"/><path d="M24 64 C 65 24, 98 76, 154 44 C 192 22, 238 66, 288 46" fill="none" stroke="#1D1D1F" stroke-width="2.2" stroke-linecap="round" opacity="0.25"/><text x="28" y="54" font-family="Georgia, serif" font-style="italic" font-size="24" fill="#1D1D1F">${safe}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function generateAnswerForQuestion(
  q: FormQuestion,
  persona: string,
  rand: () => number,
  idx: number,
): string[] {
  const weightedIndex = (len: number): number => {
    if (len <= 1) return 0;
    // Slight realistic preference toward earlier options so charts show clear winners
    const r = rand();
    if (r < 0.42) return 0;
    if (r < 0.72) return Math.min(1, len - 1);
    return Math.floor(rand() * len);
  };

  switch (q.kind) {
    case 'section_break':
      return [];

    case 'single_choice':
    case 'dropdown': {
      const opts = q.options.map((o) => o.trim()).filter(Boolean);
      if (opts.length === 0) return ['Option 1'];
      return [opts[weightedIndex(opts.length)]];
    }

    case 'multi_choice': {
      const opts = q.options.map((o) => o.trim()).filter(Boolean);
      if (opts.length === 0) return [];
      const pickCount = Math.min(opts.length, 1 + Math.floor(rand() * Math.min(3, opts.length)));
      const pool = [...opts];
      const chosen: string[] = [];
      for (let i = 0; i < pickCount && pool.length > 0; i++) {
        const pickIdx = Math.floor(rand() * pool.length);
        chosen.push(pool.splice(pickIdx, 1)[0]);
      }
      return chosen;
    }

    case 'yes_no':
      return [rand() < 0.74 ? 'Yes' : 'No'];

    case 'rating': {
      const r = rand();
      const score = r < 0.06 ? 1 : r < 0.16 ? 2 : r < 0.38 ? 3 : r < 0.74 ? 4 : 5;
      return [String(score)];
    }

    case 'nps': {
      const r = rand();
      let score: number;
      if (r < 0.16) score = Math.floor(rand() * 7); // 0-6 detractor
      else if (r < 0.42) score = 7 + Math.floor(rand() * 2); // 7-8 passive
      else score = 9 + Math.floor(rand() * 2); // 9-10 promoter
      return [String(score)];
    }

    case 'matrix': {
      const rows = q.options.filter((r) => r.trim().length > 0);
      const cols =
        q.matrixColumns && q.matrixColumns.length > 0
          ? q.matrixColumns.filter((c) => c.trim().length > 0)
          : ['Poor', 'Fair', 'Good', 'Great'];
      return rows.map((row) => {
        // Favor middle-upper columns naturally
        const colIdx = Math.min(
          cols.length - 1,
          Math.max(0, Math.floor((rand() * 0.75 + 0.25) * cols.length)),
        );
        return encodeMatrixCell(row, cols[colIdx]);
      });
    }

    case 'short_text': {
      if (!q.required && rand() < 0.12) return [];
      const quip = SIMULATED_SHORT_QUIPS[(idx + Math.floor(rand() * SIMULATED_SHORT_QUIPS.length)) % SIMULATED_SHORT_QUIPS.length];
      return [quip];
    }

    case 'long_text': {
      if (!q.required && rand() < 0.1) return [];
      const quip = SIMULATED_LONG_QUIPS[(idx + Math.floor(rand() * SIMULATED_LONG_QUIPS.length)) % SIMULATED_LONG_QUIPS.length];
      return [quip];
    }

    case 'email': {
      const slug = persona
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '');
      return [`${slug}@boredroom.local`];
    }

    case 'number': {
      const val = 2 + Math.floor(rand() * 14);
      return [String(val)];
    }

    case 'date': {
      const d = new Date();
      d.setDate(d.getDate() + Math.floor(rand() * 21) - 5);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return [`${y}-${m}-${day}`];
    }

    case 'url': {
      const slugs = ['q4-roadmap', 'snack-budget', 'sprint-notes', 'ops-dashboard', 'design-review'];
      return [`https://boredroom.local/${slugs[idx % slugs.length]}`];
    }

    case 'signature':
      return [makeSyntheticSignatureSvg(persona)];

    case 'file_upload':
      return [];
  }
}

export function simulateCrowdResponses(form: RedTapeForm, count = 10): FormSubmission[] {
  const baseSeed = hashSeed(`${form.id}:${form.submissions.length}:${Date.now()}`);
  const rand = makePrng(baseSeed);
  const now = Date.now();
  const offset = form.submissions.length;
  const generated: FormSubmission[] = [];

  for (let i = 0; i < count; i++) {
    const persona = SIMULATED_PERSONAS[(offset + i) % SIMULATED_PERSONAS.length];
    const answers: Record<string, string[]> = {};

    // Evaluate sequentially so conditional logic is respected authentically!
    for (const q of form.questions) {
      if (q.kind === 'section_break') continue;
      const visible = getVisibleQuestionIds(form.questions, answers);
      if (!visible.has(q.id)) continue;
      const vals = generateAnswerForQuestion(q, persona, rand, offset + i);
      if (vals.length > 0) {
        answers[q.id] = vals;
      }
    }

    const minutesAgo = Math.floor(rand() * 60 * 72) + i * 7;
    const submittedAt = new Date(now - minutesAgo * 60_000).toISOString();

    generated.push({
      id: uid('sub'),
      submittedAt,
      respondent: persona,
      answers,
    });
  }

  return generated;
}
