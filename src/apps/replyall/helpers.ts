import DOMPurify from 'dompurify';
import { addDays, toDateKey, uid } from '@/core';
import type {
  EmailAttachment,
  EmailMessage,
  EmailThread,
  FileMeta,
  HumorDial,
  MailFolder,
  SplitInboxTab,
} from '@/core';

// ---------------------------------------------------------------------------
// Labels & Visual Palette (Light + Dark safe)
// ---------------------------------------------------------------------------

export const DEFAULT_MAIL_LABELS = [
  'Urgent',
  'Definitely Could Be An Email',
  'Finance',
  'Snack Committee',
  'Spicy',
] as const;

const LABEL_COLOR_MAP: Record<string, { light: string; dark: string }> = {
  urgent: { light: '#DC2626', dark: '#F87171' },
  'definitely could be an email': { light: '#4F46E5', dark: '#818CF8' },
  finance: { light: '#059669', dark: '#34D399' },
  'snack committee': { light: '#D97706', dark: '#FBBF24' },
  spicy: { light: '#E11D48', dark: '#FB7185' },
  chaos: { light: '#9333EA', dark: '#C084FC' },
  triage: { light: '#0284C7', dark: '#38BDF8' },
  'all-hands': { light: '#EA580C', dark: '#FB923C' },
};

const FALLBACK_LABEL_PALETTE = [
  '#4F46E5',
  '#0284C7',
  '#059669',
  '#D97706',
  '#9333EA',
  '#DB2777',
  '#0D9488',
  '#DC2626',
];

export function getLabelColor(label: string): string {
  const key = label.trim().toLowerCase();
  const known = LABEL_COLOR_MAP[key];
  if (known) return known.light;
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_LABEL_PALETTE[hash % FALLBACK_LABEL_PALETTE.length];
}

export function getAvatarHue(nameOrEmail: string): string {
  const palette = ['#4F46E5', '#0284C7', '#059669', '#D97706', '#BE185D', '#7C3AED', '#0F766E', '#DC2626'];
  let hash = 0;
  for (let i = 0; i < nameOrEmail.length; i++) {
    hash = (hash * 33 + nameOrEmail.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

export function getInitials(name: string, email?: string): string {
  const cleaned = (name || email || '?').replace(/\(.*?\)/g, '').trim();
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

// ---------------------------------------------------------------------------
// Reply-All Blast Radius & HR Risk Assessment
// ---------------------------------------------------------------------------

export interface DistributionMatch {
  address: string;
  label: string;
  estimatedHeadcount: number;
  riskWeight: number;
}

export interface ReplyAllRisk {
  directCount: number;
  estimatedRecipients: number;
  hrRiskPercent: number;
  level: 'safe' | 'caution' | 'high' | 'critical';
  requiresSafeguard: boolean;
  matchedLists: DistributionMatch[];
  headline: string;
  subline: string;
}

const DIST_LIST_PATTERNS: {
  pattern: RegExp;
  label: string;
  headcount: number;
  risk: number;
}[] = [
  { pattern: /^(everyone|all-staff|all-company|company-wide|global)@/i, label: 'Entire Company', headcount: 1412, risk: 98 },
  { pattern: /^(all-hands|hq|office-all|org-wide)@/i, label: 'HQ & All-Hands', headcount: 340, risk: 84 },
  { pattern: /^(leadership|exec|execs|board|ceo|c-suite|founders)@/i, label: 'Executive Leadership', headcount: 42, risk: 76 },
  { pattern: /^(finance|engineering|eng-all|product|sales|people-ops|hr|team|all)@/i, label: 'Department List', headcount: 24, risk: 48 },
];

export function assessRecipientsRisk(
  recipients: readonly string[],
  humor: HumorDial = 'full',
): ReplyAllRisk {
  const unique = Array.from(
    new Set(
      recipients
        .map((r) => r.trim().toLowerCase())
        .filter(Boolean),
    ),
  );

  const matchedLists: DistributionMatch[] = [];
  let estimatedRecipients = 0;
  let maxRisk = 0;

  for (const addr of unique) {
    let matched = false;
    for (const rule of DIST_LIST_PATTERNS) {
      if (rule.pattern.test(addr)) {
        matchedLists.push({
          address: addr,
          label: rule.label,
          estimatedHeadcount: rule.headcount,
          riskWeight: rule.risk,
        });
        estimatedRecipients += rule.headcount;
        maxRisk = Math.max(maxRisk, rule.risk);
        matched = true;
        break;
      }
    }
    if (!matched) {
      estimatedRecipients += 1;
    }
  }

  // Additional multiplier if sending to multiple lists or >= 3 people
  let hrRiskPercent = maxRisk;
  if (hrRiskPercent === 0) {
    if (unique.length >= 6) hrRiskPercent = 54;
    else if (unique.length >= 4) hrRiskPercent = 36;
    else if (unique.length >= 3) hrRiskPercent = 22;
    else if (unique.length === 2) hrRiskPercent = 8;
    else hrRiskPercent = 2;
  } else if (unique.length >= 3) {
    hrRiskPercent = Math.min(99, hrRiskPercent + Math.min(10, (unique.length - 2) * 3));
  }

  const requiresSafeguard = matchedLists.length > 0 || unique.length >= 3;

  let level: ReplyAllRisk['level'] = 'safe';
  if (hrRiskPercent >= 80 || estimatedRecipients >= 300) level = 'critical';
  else if (hrRiskPercent >= 50 || estimatedRecipients >= 30) level = 'high';
  else if (requiresSafeguard) level = 'caution';

  let headline: string;
  let subline: string;
  if (humor === 'zen') {
    headline =
      level === 'critical'
        ? `Broad distribution list (${estimatedRecipients.toLocaleString()} recipients)`
        : level === 'high'
          ? `Large recipient group (${estimatedRecipients.toLocaleString()} recipients)`
          : requiresSafeguard
            ? `Multiple recipients (${estimatedRecipients})`
            : 'Direct message';
    subline = requiresSafeguard
      ? 'Verify whether all listed recipients need this reply before sending.'
      : 'Only direct recipients will receive this message.';
  } else {
    if (level === 'critical') {
      headline = `CRITICAL BLAST RADIUS — ${estimatedRecipients.toLocaleString()} coworkers`;
      subline =
        'Once sent, at least 14 people will Reply All asking to be removed from the list.';
    } else if (level === 'high') {
      headline = `HIGH HR VISIBILITY — ~${estimatedRecipients.toLocaleString()} recipients`;
      subline =
        "There is no 'Unsend' button strong enough for a leadership distribution list.";
    } else if (level === 'caution') {
      headline = `Group Reply Caution — ${estimatedRecipients} recipients`;
      subline = 'Double-check whether everyone on CC actually needs your take.';
    } else {
      headline = 'Safe trajectory';
      subline = 'Low blast radius. HR remains peacefully unaware.';
    }
  }

  return {
    directCount: unique.length,
    estimatedRecipients,
    hrRiskPercent,
    level,
    requiresSafeguard,
    matchedLists,
    headline,
    subline,
  };
}

export function getThreadReplyAllRecipients(
  thread: EmailThread,
  userEmail: string,
): { to: string[]; cc: string[]; senderEmail: string; senderName: string } {
  const latest = thread.messages[thread.messages.length - 1];
  if (!latest) {
    return { to: [], cc: [], senderEmail: '', senderName: '' };
  }
  const me = userEmail.trim().toLowerCase();
  const senderEmail = latest.fromEmail;
  const senderName = latest.fromName;

  const toSet = new Set<string>();
  const ccSet = new Set<string>();

  if (latest.isOutgoing) {
    for (const addr of latest.to) {
      if (addr.trim()) toSet.add(addr.trim());
    }
  } else if (senderEmail && senderEmail.toLowerCase() !== me) {
    toSet.add(senderEmail);
  }

  for (const m of thread.messages) {
    if (m.fromEmail && m.fromEmail.toLowerCase() !== me && !toSet.has(m.fromEmail)) {
      ccSet.add(m.fromEmail);
    }
    for (const addr of m.to) {
      if (addr && addr.toLowerCase() !== me && !toSet.has(addr)) {
        toSet.add(addr);
      }
    }
    for (const addr of m.cc) {
      if (addr && addr.toLowerCase() !== me && !toSet.has(addr)) {
        ccSet.add(addr);
      }
    }
  }

  // Ensure sender is in `to` if non-empty
  if (toSet.size === 0 && senderEmail) {
    toSet.add(senderEmail);
  }

  return {
    to: Array.from(toSet),
    cc: Array.from(ccSet),
    senderEmail,
    senderName,
  };
}

export function assessThreadRisk(
  thread: EmailThread,
  userEmail: string,
  humor: HumorDial = 'full',
): ReplyAllRisk {
  const { to, cc } = getThreadReplyAllRecipients(thread, userEmail);
  return assessRecipientsRisk([...to, ...cc], humor);
}

// ---------------------------------------------------------------------------
// Passive-Aggressive Tone Detector
// ---------------------------------------------------------------------------

export interface ToneFlag {
  phrase: string;
  spice: number; // 1..4
  softener: string;
  quip: string;
}

const PASSIVE_AGGRESSIVE_PATTERNS: {
  regex: RegExp;
  phrase: string;
  spice: number;
  softener: string;
  quip: string;
}[] = [
  {
    regex: /\bper my last email\b/i,
    phrase: 'per my last email',
    spice: 4,
    softener: 'as noted earlier',
    quip: 'Classic corporate lightning bolt — 92% passive-aggressive voltage.',
  },
  {
    regex: /\bas previously stated\b/i,
    phrase: 'as previously stated',
    spice: 4,
    softener: 'for easy reference',
    quip: 'Translation: "Please scroll up three inches."',
  },
  {
    regex: /\bfriendly reminder\b/i,
    phrase: 'friendly reminder',
    spice: 3,
    softener: 'quick reminder',
    quip: 'Statistically the least friendly phrase in modern business.',
  },
  {
    regex: /\bjust circling back\b|\bcircling back\b/i,
    phrase: 'just circling back',
    spice: 2,
    softener: 'following up',
    quip: 'Orbiting their inbox like a polite satellite.',
  },
  {
    regex: /\bgoing forward\b/i,
    phrase: 'going forward',
    spice: 2,
    softener: 'next time',
    quip: 'Mild managerial eyebrow raise detected.',
  },
  {
    regex: /\bhope this helps\b/i,
    phrase: 'hope this helps',
    spice: 2,
    softener: 'let me know if you need anything else',
    quip: 'Often paired with closing the laptop immediately.',
  },
  {
    regex: /\bplease advise\b/i,
    phrase: 'please advise',
    spice: 2,
    softener: 'what do you think?',
    quip: 'Formal code for "this is now on your plate."',
  },
];

export interface ToneAnalysis {
  flags: ToneFlag[];
  spiceScore: number; // 0..100
  label: string;
}

export function detectPassiveAggressiveTone(text: string): ToneAnalysis {
  const flags: ToneFlag[] = [];
  let totalSpice = 0;

  for (const entry of PASSIVE_AGGRESSIVE_PATTERNS) {
    if (entry.regex.test(text)) {
      flags.push({
        phrase: entry.phrase,
        spice: entry.spice,
        softener: entry.softener,
        quip: entry.quip,
      });
      totalSpice += entry.spice * 22;
    }
  }

  const spiceScore = Math.min(100, totalSpice);
  const label =
    spiceScore >= 75
      ? 'Spicy'
      : spiceScore >= 45
        ? 'Warm'
        : spiceScore > 0
          ? 'Mild Zing'
          : 'Calm';

  return { flags, spiceScore, label };
}

// ---------------------------------------------------------------------------
// Smart Date/Time Extraction for "Schedule in Overbook"
// ---------------------------------------------------------------------------

export interface ExtractedSchedule {
  title: string;
  date: string;
  startMinutes: number;
  durationMinutes: number;
  attendees: string[];
  notes: string;
}

const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAY_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function extractScheduleFromThread(thread: EmailThread, userEmail: string): ExtractedSchedule {
  const fullText = `${thread.subject}\n${thread.messages.map((m) => m.bodyText).join('\n')}`;
  const lower = fullText.toLowerCase();
  const today = new Date();
  let targetDate = addDays(today, 1); // sensible default: tomorrow

  // 1. Check explicit ISO date YYYY-MM-DD
  const isoMatch = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(fullText);
  if (isoMatch) {
    const [y, m, d] = isoMatch[1].split('-').map(Number);
    targetDate = new Date(y, m - 1, d);
  } else if (/\btoday\b/i.test(lower)) {
    targetDate = today;
  } else if (/\btomorrow\b/i.test(lower)) {
    targetDate = addDays(today, 1);
  } else {
    // Look for weekday mention ("Tuesday", "Thu", etc.)
    let matchedDow = -1;
    for (let i = 0; i < 7; i++) {
      const re = new RegExp(`\\b(${WEEKDAY_NAMES[i]}|${WEEKDAY_SHORT[i]})\\b`, 'i');
      if (re.test(lower)) {
        matchedDow = i;
        break;
      }
    }
    if (matchedDow !== -1) {
      const currentDow = today.getDay();
      let delta = matchedDow - currentDow;
      // Pick this week's day if today or ahead, or next occurrence if already passed
      if (delta < 0) delta += 7;
      targetDate = addDays(today, delta);
    }
  }

  // 2. Extract time (e.g. "2:00 PM", "2pm", "14:30", "10:15 am", "noon")
  let startMinutes = 10 * 60; // default 10:00 AM
  const time12 = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(fullText);
  const time24 = /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(fullText);
  if (time12) {
    let h = Number(time12[1]);
    const m = Number(time12[2] ?? '0');
    const mer = time12[3].toLowerCase();
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    startMinutes = Math.min(23 * 60 + 45, h * 60 + Math.round(m / 15) * 15);
  } else if (time24) {
    const h = Number(time24[1]);
    const m = Number(time24[2]);
    startMinutes = Math.min(23 * 60 + 45, h * 60 + Math.round(m / 15) * 15);
  } else if (/\bnoon\b/i.test(lower)) {
    startMinutes = 12 * 60;
  }

  // 3. Extract duration (e.g. "45-min", "45 minutes", "1 hour", "30m")
  let durationMinutes = 45;
  const minMatch = /\b(\d{2,3})\s*(?:-|\s)?(?:min(?:ute)?s?|m)\b/i.exec(fullText);
  const hrMatch = /\b(\d(?:\.\d)?)\s*(?:-|\s)?(?:hour|hr)s?\b/i.exec(fullText);
  if (minMatch) {
    const parsed = Number(minMatch[1]);
    if (parsed >= 15 && parsed <= 240) durationMinutes = Math.round(parsed / 15) * 15;
  } else if (hrMatch) {
    const parsed = Math.round(Number(hrMatch[1]) * 60);
    if (parsed >= 15 && parsed <= 240) durationMinutes = Math.round(parsed / 15) * 15;
  }

  // 4. Participants
  const me = userEmail.trim().toLowerCase();
  const participantSet = new Set<string>();
  for (const m of thread.messages) {
    if (m.fromEmail && m.fromEmail.toLowerCase() !== me) participantSet.add(m.fromEmail);
    for (const addr of [...m.to, ...m.cc]) {
      if (addr && addr.toLowerCase() !== me && !addr.toLowerCase().startsWith('everyone@')) {
        participantSet.add(addr);
      }
    }
  }

  const cleanTitle = thread.subject.replace(/^(re|fwd|fw):\s*/i, '').trim() || 'Follow-up Meeting';
  const latestBody = thread.messages[thread.messages.length - 1]?.bodyText ?? thread.snippet;

  return {
    title: cleanTitle,
    date: toDateKey(targetDate),
    startMinutes,
    durationMinutes,
    attendees: Array.from(participantSet).slice(0, 8),
    notes: `Scheduled from ReplyAll thread "${thread.subject}".\n\nContext:\n${latestBody.slice(0, 420)}`,
  };
}

// ---------------------------------------------------------------------------
// Snooze Helpers (Real ISO Timestamps)
// ---------------------------------------------------------------------------

export interface SnoozePreset {
  id: string;
  label: string;
  hint: string;
  computeIso: () => string;
}

export function getSnoozePresets(): SnoozePreset[] {
  return [
    {
      id: 'later-today',
      label: 'Later Today',
      hint: 'Today · 4:00 PM',
      computeIso: () => {
        const d = new Date();
        if (d.getHours() >= 16) {
          d.setHours(d.getHours() + 2, 0, 0, 0);
        } else {
          d.setHours(16, 0, 0, 0);
        }
        return d.toISOString();
      },
    },
    {
      id: 'tomorrow',
      label: 'Tomorrow Morning',
      hint: 'Tomorrow · 9:00 AM',
      computeIso: () => {
        const d = addDays(new Date(), 1);
        d.setHours(9, 0, 0, 0);
        return d.toISOString();
      },
    },
    {
      id: 'next-monday',
      label: 'Next Monday',
      hint: 'Monday · 9:00 AM',
      computeIso: () => {
        const now = new Date();
        const dow = now.getDay();
        const daysUntilMon = dow === 1 ? 7 : ((8 - dow) % 7) || 7;
        const d = addDays(now, daysUntilMon);
        d.setHours(9, 0, 0, 0);
        return d.toISOString();
      },
    },
    {
      id: 'demo-10s',
      label: 'In 10 Seconds (Demo!)',
      hint: 'Auto-wakes live',
      computeIso: () => new Date(Date.now() + 10_000).toISOString(),
    },
  ];
}

export function formatSnoozeLabel(iso?: string): string {
  if (!iso) return 'Snoozed';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Snoozed';
  const diffSec = Math.round((dt.getTime() - Date.now()) / 1000);
  if (diffSec <= 0) return 'Waking now…';
  if (diffSec < 60) return `Wakes in ${diffSec}s`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `Wakes in ${diffMin}m`;
  return `Until ${dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · ${dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

// ---------------------------------------------------------------------------
// HTML Sanitization & Text Conversion
// ---------------------------------------------------------------------------

export function sanitizeEmailHtml(html: string): string {
  const isHappyDom =
    typeof navigator !== 'undefined' && /HappyDOM/i.test(navigator.userAgent);
  if (DOMPurify.isSupported && !isHappyDom) {
    return DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      ADD_ATTR: ['target', 'rel'],
    });
  }
  return html
    .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(['"])\s*javascript:[^'"]*\2/gi, '$1=$2#$2');
}

export function htmlToPlainText(html: string): string {
  if (!html) return '';
  if (typeof document !== 'undefined') {
    const div = document.createElement('div');
    div.innerHTML = sanitizeEmailHtml(html);
    return (div.innerText || div.textContent || '').trim();
  }
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|blockquote|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export function plainTextToHtml(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const paragraphs = escaped.split(/\n{2,}/);
  return paragraphs
    .map((p) => `<p>${p.replace(/\n/g, '<br />')}</p>`)
    .join('');
}

// ---------------------------------------------------------------------------
// Thread Export to Napkin / Typo
// ---------------------------------------------------------------------------

export function threadToMarkdown(thread: EmailThread): string {
  const lines: string[] = [
    `# ${thread.subject}`,
    '',
    thread.labels.length > 0 ? `**Labels:** ${thread.labels.join(', ')}` : '',
    '',
  ];

  for (const msg of thread.messages) {
    const dt = new Date(msg.timestampIso);
    const when = Number.isNaN(dt.getTime()) ? msg.timestampIso : dt.toLocaleString();
    lines.push(`### ${msg.fromName} <${msg.fromEmail}>`);
    lines.push(`*${when} · To: ${msg.to.join(', ')}${msg.cc.length ? ` · Cc: ${msg.cc.join(', ')}` : ''}*`);
    lines.push('');
    lines.push(msg.bodyText);
    lines.push('');
    lines.push('---');
    lines.push('');
  }

  lines.push('## Follow-Up Action Items');
  lines.push('- [ ] Review key points from this thread');
  lines.push('- [ ] Confirm next owner and timeline');
  return lines.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
}

// ---------------------------------------------------------------------------
// Contact Autocomplete Directory
// ---------------------------------------------------------------------------

export interface ContactSuggestion {
  name: string;
  email: string;
  badge?: string;
}

const BUILTIN_CONTACTS: readonly ContactSuggestion[] = [
  { name: 'Morgan Chen (CFO)', email: 'morgan.chen@boredroom.local' },
  { name: 'Priya Kapoor', email: 'priya.kapoor@boredroom.local' },
  { name: 'Alex Mercer', email: 'alex.mercer@boredroom.local' },
  { name: 'Samira Patel (People Ops)', email: 'samira.patel@boredroom.local' },
  { name: 'Chadwick Sterling (VP Synergy)', email: 'chadwick.sterling@boredroom.local' },
  { name: 'Jordan Rivera', email: 'jordan.rivera@boredroom.local' },
  { name: 'Derek Vance', email: 'derek.vance@boredroom.local' },
  { name: 'Greg from Facilities', email: 'facilities@boredroom.local' },
  { name: 'Everyone (All Company)', email: 'everyone@boredroom.local', badge: '⚠ 1,412' },
  { name: 'All-Hands Distribution', email: 'all-hands@boredroom.local', badge: '⚠ 340' },
  { name: 'Executive Leadership', email: 'leadership@boredroom.local', badge: '⚠ 42' },
  { name: 'Finance Team', email: 'finance@boredroom.local', badge: '24' },
  { name: 'Engineering Team', email: 'engineering@boredroom.local', badge: '24' },
];

export function collectContacts(threads: readonly EmailThread[]): ContactSuggestion[] {
  const byEmail = new Map<string, ContactSuggestion>();
  for (const c of BUILTIN_CONTACTS) {
    byEmail.set(c.email.toLowerCase(), c);
  }
  for (const t of threads) {
    for (const m of t.messages) {
      if (m.fromEmail && !byEmail.has(m.fromEmail.toLowerCase())) {
        byEmail.set(m.fromEmail.toLowerCase(), {
          name: m.fromName || m.fromEmail.split('@')[0],
          email: m.fromEmail,
        });
      }
      for (const addr of [...m.to, ...m.cc]) {
        const key = addr.trim().toLowerCase();
        if (key && !byEmail.has(key)) {
          byEmail.set(key, { name: key.split('@')[0], email: addr.trim() });
        }
      }
    }
  }
  return Array.from(byEmail.values());
}

// ---------------------------------------------------------------------------
// 7 Curated "Simulate Incoming Mail" Gems
// ---------------------------------------------------------------------------

interface SimulatedMailBlueprint {
  subject: string;
  fromName: string;
  fromEmail: string;
  to: string[];
  cc: string[];
  category: Exclude<SplitInboxTab, 'all'>;
  labels: string[];
  bodyText: string;
  preferAppAttachment?: 'typo' | 'cellmate' | 'squint';
}

const SIMULATED_MAIL_POOL: readonly SimulatedMailBlueprint[] = [
  {
    subject: 'URGENT: Quick sync to align on the alignment doc',
    fromName: 'Chadwick Sterling (VP of Synergy)',
    fromEmail: 'chadwick.sterling@boredroom.local',
    to: ['you@local.workspace', 'leadership@boredroom.local'],
    cc: ['product@boredroom.local'],
    category: 'chaos',
    labels: ['Urgent', 'Definitely Could Be An Email'],
    bodyText:
      'Team,\n\nLet us schedule a 45-minute pre-sync tomorrow at 2:00 PM so we can read the three bullet points in our alignment doc aloud together.\n\nJust circling back to ensure total north-star clarity before Thursday.\n\nBest,\nChadwick',
    preferAppAttachment: 'typo',
  },
  {
    subject: 'Emergency Pretzel & Bagels Summit',
    fromName: 'Snack Committee',
    fromEmail: 'snacks@boredroom.local',
    to: ['hq@boredroom.local'],
    cc: [],
    category: 'team',
    labels: ['Snack Committee'],
    bodyText:
      'Breaking kitchen news:\n\nEffective immediately, unflavored rice cakes have been retired to the archives. Warm pretzels and fresh everything bagels arrive in Kitchen B at 11:00 AM.\n\nPlease form an orderly, agile queue.',
  },
  {
    subject: 'Per my last email: Q4 Espresso ROI Audit',
    fromName: 'Morgan Chen (CFO)',
    fromEmail: 'morgan.chen@boredroom.local',
    to: ['you@local.workspace'],
    cc: ['finance@boredroom.local'],
    category: 'important',
    labels: ['Finance', 'Spicy'],
    bodyText:
      'Hi,\n\nPer my last email, our artisanal oat-milk latte spend grew 23% QoQ while overall meeting length only dropped 11%.\n\nAs previously stated, please review the attached Cellmate budget before Friday at 10:00 AM.\n\nThanks,\nMorgan',
    preferAppAttachment: 'cellmate',
  },
  {
    subject: 'Who microwaved fish in Kitchen A??',
    fromName: 'Greg from Facilities',
    fromEmail: 'facilities@boredroom.local',
    to: ['everyone@boredroom.local'],
    cc: ['all-hands@boredroom.local'],
    category: 'chaos',
    labels: ['Chaos', 'Urgent'],
    bodyText:
      'Folks,\n\nSomeone reheated salmon curry for 4 minutes on HIGH in Kitchen A. The 3rd floor is now an involuntary maritime museum.\n\nPlease do NOT Reply All to deny involvement. (Sent to 1,412 coworkers.)',
  },
  {
    subject: 'Friendly reminder: 14-question "Do You Like Surveys?" survey',
    fromName: 'Samira Patel (People Ops)',
    fromEmail: 'samira.patel@boredroom.local',
    to: ['you@local.workspace'],
    cc: ['hq@boredroom.local'],
    category: 'important',
    labels: ['Definitely Could Be An Email'],
    bodyText:
      'Hello!\n\nFriendly reminder to complete our 14-question survey measuring whether employees enjoy receiving quarterly surveys.\n\nAlso attached is the latest Employee Handbook PDF in case you missed Section 4.2 on agenda-less meetings.',
    preferAppAttachment: 'squint',
  },
  {
    subject: 'URGENT: Can we add "AI" to the company coffee mug?',
    fromName: 'Alex Mercer (VP Product)',
    fromEmail: 'alex.mercer@boredroom.local',
    to: ['you@local.workspace', 'design@boredroom.local'],
    cc: ['leadership@boredroom.local'],
    category: 'important',
    labels: ['Urgent'],
    bodyText:
      'Quick thought before the merch order locks today at 3:30 PM:\n\nShould our Q4 ceramic mugs say "AI-Powered Caffeine Vessel" or keep it calm and minimalist?\n\nReply directly (not Reply All!) with your vote.',
  },
  {
    subject: "Calendar Tetris: Moving Thursday's sync to Tuesday at 2 PM?",
    fromName: 'Jordan Rivera',
    fromEmail: 'jordan.rivera@boredroom.local',
    to: ['you@local.workspace'],
    cc: ['priya.kapoor@boredroom.local'],
    category: 'team',
    labels: ['Definitely Could Be An Email'],
    bodyText:
      'Hey!\n\nAny chance we can move Thursday’s 30-minute roadmap check-in to Tuesday at 2:00 PM? Overbook says you only have three meetings in that slot right now.\n\nLet me know — otherwise we can just summarize it in two lines here.',
  },
];

export function buildSimulatedIncomingThread(
  simIndex: number,
  userEmail: string,
  hoardFiles: readonly FileMeta[],
): EmailThread {
  const blueprint = SIMULATED_MAIL_POOL[simIndex % SIMULATED_MAIL_POOL.length];
  const now = new Date().toISOString();

  const attachments: EmailAttachment[] = [];
  if (blueprint.preferAppAttachment) {
    const match = hoardFiles.find(
      (f) => !f.trashed && !f.hidden && f.app === blueprint.preferAppAttachment,
    );
    if (match) {
      attachments.push({
        name: match.name,
        sizeBytes: match.sizeBytes,
        mimeType: match.mimeType,
        fileId: match.id,
      });
    }
  }

  const toList = blueprint.to.map((addr) =>
    addr === 'you@local.workspace' ? userEmail : addr,
  );

  const msg: EmailMessage = {
    id: uid('msg'),
    fromName: blueprint.fromName,
    fromEmail: blueprint.fromEmail,
    to: toList,
    cc: [...blueprint.cc],
    timestampIso: now,
    bodyText: blueprint.bodyText,
    isOutgoing: false,
  };

  return {
    id: uid('thread'),
    subject: blueprint.subject,
    snippet: blueprint.bodyText.replace(/\s+/g, ' ').slice(0, 140),
    folder: 'inbox',
    category: blueprint.category,
    labels: [...blueprint.labels],
    unread: true,
    starred: false,
    muted: false,
    attachments,
    messages: [msg],
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------
// 4 Witty Auto-Replies (for Composer "Simulate witty auto-reply" toggle)
// ---------------------------------------------------------------------------

const AUTO_REPLY_POOL: readonly ((subject: string, senderName: string) => string)[] = [
  (subject) =>
    `Thanks for the note on "${subject}"!\n\nI have added this to my mental backlog right after coffee #2 and before the 2:00 PM meeting about tomorrow's meeting.`,
  (subject) =>
    `Got it — really appreciate you keeping "${subject}" crisp and asynchronous.\n\nSending a virtual thumbs-up emoji instead of booking a 45-minute sync.`,
  () =>
    `Automatic Out-of-Office Reply:\n\nI am currently away from my keyboard securing the last everything bagel in Kitchen B. For genuine emergencies, please do NOT Reply All.`,
  (subject) =>
    `Received "${subject}" loud and clear!\n\nLooping back cleanly with zero buzzwords: looks good to ship. Let us protect Friday afternoon.`,
];

export function buildWittyAutoReplyMessage(
  subject: string,
  toEmails: readonly string[],
  userEmail: string,
  seed: number,
): EmailMessage {
  const firstRecipient = toEmails[0] || 'priya.kapoor@boredroom.local';
  const contact = BUILTIN_CONTACTS.find(
    (c) => c.email.toLowerCase() === firstRecipient.toLowerCase(),
  );
  const fromName =
    contact && !contact.badge
      ? contact.name
      : firstRecipient.startsWith('everyone@') || firstRecipient.startsWith('all-hands@')
        ? 'Derek Vance (Auto-Reply)'
        : firstRecipient
            .split('@')[0]
            .replace(/[._-]+/g, ' ')
            .replace(/\b\w/g, (ch) => ch.toUpperCase());
  const fromEmail =
    firstRecipient.startsWith('everyone@') || firstRecipient.startsWith('all-hands@')
      ? 'derek.vance@boredroom.local'
      : firstRecipient;

  const bodyText = AUTO_REPLY_POOL[Math.abs(seed) % AUTO_REPLY_POOL.length](subject, fromName);

  return {
    id: uid('msg'),
    fromName,
    fromEmail,
    to: [userEmail],
    cc: [],
    timestampIso: new Date().toISOString(),
    bodyText,
    isOutgoing: false,
  };
}

// ---------------------------------------------------------------------------
// Folder & Filter Matching
// ---------------------------------------------------------------------------

export function threadMatchesFolder(
  thread: EmailThread,
  folder: MailFolder,
  activeLabel: string | null,
): boolean {
  if (activeLabel) {
    return thread.folder !== 'trash' && thread.labels.includes(activeLabel);
  }
  if (folder === 'starred') {
    return thread.starred && thread.folder !== 'trash';
  }
  return thread.folder === folder;
}

export function threadMatchesQuery(thread: EmailThread, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (thread.subject.toLowerCase().includes(q)) return true;
  if (thread.snippet.toLowerCase().includes(q)) return true;
  if (thread.labels.some((l) => l.toLowerCase().includes(q))) return true;
  if (thread.attachments.some((a) => a.name.toLowerCase().includes(q))) return true;
  return thread.messages.some(
    (m) =>
      m.fromName.toLowerCase().includes(q) ||
      m.fromEmail.toLowerCase().includes(q) ||
      m.to.some((t) => t.toLowerCase().includes(q)) ||
      m.cc.some((c) => c.toLowerCase().includes(q)) ||
      m.bodyText.toLowerCase().includes(q),
  );
}
