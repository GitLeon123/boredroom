import { describe, expect, it, vi } from 'vitest';
import {
  cleanDisplayName,
  createIntentBus,
  filterCommands,
  formatBoredError,
  formatHashRoute,
  getBaseCommands,
  normalizeFolderPath,
  normalizeSettings,
  overbookConflictHeadline,
  parseHashRoute,
  productivityQuip,
  resolveAppAlias,
} from './index';

describe('src/core foundation contracts', () => {
  it('parses and formats hash routes including app aliases and #redtape= deep links', () => {
    expect(parseHashRoute('')).toEqual({ kind: 'home' });
    expect(parseHashRoute('#/')).toEqual({ kind: 'home' });
    expect(parseHashRoute('#/docs/file_123')).toEqual({
      kind: 'app',
      app: 'typo',
      fileId: 'file_123',
      subParam: undefined,
    });
    expect(parseHashRoute('#/pdf')).toEqual({
      kind: 'app',
      app: 'squint',
      fileId: undefined,
      subParam: undefined,
    });
    expect(parseHashRoute('#redtape=abc123XYZ')).toEqual({
      kind: 'app',
      app: 'redtape',
      subParam: 'abc123XYZ',
    });
    expect(resolveAppAlias('spreadsheets')).toBe('cellmate');
    expect(formatHashRoute({ kind: 'app', app: 'cellmate', fileId: 'wb_1' })).toBe(
      '#/cellmate/wb_1',
    );
  });

  it('queues cross-app intents for unmounted lazy apps and flushes on subscribe', () => {
    const bus = createIntentBus();
    bus.dispatch({ type: 'open-in-squint', fileId: 'pdf_1', page: 2 });
    expect(bus.pendingCount('squint')).toBe(1);

    const received: unknown[] = [];
    const unsub = bus.subscribe('squint', (intent) => received.push(intent));
    expect(received).toHaveLength(1);
    expect(bus.pendingCount('squint')).toBe(0);

    const spy = vi.fn();
    bus.subscribe('typo', spy);
    bus.dispatch({ type: 'open-in-typo', title: 'Notes', markdown: '# Hi' });
    expect(spy).toHaveBeenCalledTimes(1);
    unsub();
  });

  it('ranks command palette fuzzy queries accurately', () => {
    const commands = getBaseCommands();
    const panic = filterCommands(commands, 'panic');
    expect(panic[0]?.id).toBe('panic-mode');

    const dark = filterCommands(commands, 'dark theme');
    expect(dark[0]?.id).toBe('toggle-theme');

    const squint = filterCommands(commands, 'sqnt');
    expect(squint.some((c) => c.appId === 'squint')).toBe(true);
  });

  it('respects Full Boredroom vs Corporate Zen humor dial with zero legacy Rust copy', () => {
    const fullErr = formatBoredError('parse_failed', 'bad token', 'full');
    const zenErr = formatBoredError('parse_failed', 'bad token', 'zen');
    expect(fullErr).toContain('—');
    expect(fullErr.toLowerCase()).not.toContain('rust');
    expect(zenErr).not.toContain('—');

    expect(productivityQuip(800, 'full')).toContain('manifesto');
    expect(productivityQuip(800, 'zen')).toContain('min read');
    expect(overbookConflictHeadline(3, '2:00 PM', 'Tue', 'full')).toContain('astral projection');
    expect(overbookConflictHeadline(3, '2:00 PM', 'Tue', 'zen')).toContain('3 overlapping events');
  });

  it('normalizes legacy settings and file/folder names cleanly', () => {
    const legacy = normalizeSettings({ humor: 'subtle' as unknown as 'zen' });
    expect(legacy.humor).toBe('zen');
    expect(cleanDisplayName('Q4 Plan.typo.json')).toBe('Q4 Plan');
    expect(normalizeFolderPath('Documents//Q4/')).toBe('/Documents/Q4');
  });
});
