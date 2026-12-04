import { describe, expect, it } from 'vitest';
import { buildSampleMailWorkspace } from '@/storage/seed';
import {
  assessRecipientsRisk,
  buildSimulatedIncomingThread,
  detectPassiveAggressiveTone,
  extractScheduleFromThread,
  sanitizeEmailHtml,
} from './helpers';

describe('ReplyAll helpers', () => {
  it('computes critical blast radius & HR risk for distribution lists', () => {
    const critical = assessRecipientsRisk(['everyone@boredroom.local'], 'full');
    expect(critical.level).toBe('critical');
    expect(critical.estimatedRecipients).toBe(1412);
    expect(critical.hrRiskPercent).toBeGreaterThanOrEqual(95);
    expect(critical.requiresSafeguard).toBe(true);

    const allHands = assessRecipientsRisk(['all-hands@boredroom.local'], 'full');
    expect(allHands.estimatedRecipients).toBe(340);
    expect(allHands.requiresSafeguard).toBe(true);

    const leadership = assessRecipientsRisk(['leadership@boredroom.local'], 'full');
    expect(leadership.estimatedRecipients).toBe(42);
    expect(leadership.requiresSafeguard).toBe(true);

    const safe = assessRecipientsRisk(['morgan.chen@boredroom.local'], 'zen');
    expect(safe.level).toBe('safe');
    expect(safe.requiresSafeguard).toBe(false);
  });

  it('detects passive-aggressive corporate phrases', () => {
    const tone = detectPassiveAggressiveTone(
      'Per my last email, just circling back with a friendly reminder.',
    );
    expect(tone.flags.length).toBeGreaterThanOrEqual(3);
    expect(tone.spiceScore).toBeGreaterThanOrEqual(75);
  });

  it('extracts schedule day and time from Morgan Chen seeded email', () => {
    const sample = buildSampleMailWorkspace();
    const coffeeThread = sample.threads.find((t) => t.id === 'thread_coffee_budget');
    expect(coffeeThread).toBeDefined();
    const extracted = extractScheduleFromThread(coffeeThread!, 'you@local.workspace');
    expect(extracted.startMinutes).toBe(14 * 60); // Tuesday at 2:00 PM
    expect(extracted.attendees).toContain('morgan.chen@boredroom.local');
  });

  it('strips malicious script tags via DOMPurify', () => {
    const clean = sanitizeEmailHtml('<p>Hello</p><script>alert(1)</script><img src=x onerror=alert(1) />');
    expect(clean).toContain('<p>Hello</p>');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
  });

  it('produces 7 distinct simulated incoming emails with clean Boredroom 2.0 copy', () => {
    const legacyPattern = new RegExp(['ru' + 'st', 'wa' + 'sm', 'car' + 'go', 'lep' + 'tos'].join('|'), 'i');
    const subjects = new Set<string>();
    for (let i = 0; i < 7; i++) {
      const t = buildSimulatedIncomingThread(i, 'you@local.workspace', []);
      subjects.add(t.subject);
      expect(JSON.stringify(t)).not.toMatch(legacyPattern);
    }
    expect(subjects.size).toBe(7);
  });
});
