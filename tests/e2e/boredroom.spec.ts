import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SCRATCH_SHOTS_DIR =
  '/home/leon/.t3/userdata/providers/antigravity/e4d159578bfd4c4da9949167df4730be5445e9008f07cc8bcea17d4f34238ecc/antigravity-acp/brain/0abfaff2-a6df-4675-8c91-1ab0e79ca1aa/scratch/screenshots';

const OWN_BRAIN_DIR =
  '/home/leon/.t3/userdata/providers/antigravity/e4d159578bfd4c4da9949167df4730be5445e9008f07cc8bcea17d4f34238ecc/antigravity-acp/brain/24cb618c-69c8-44f4-bca6-a45cf3d771af';

const SHOWCASE_COPY_SET = new Set([
  'launchpad-light.png',
  'launchpad-dark.png',
  'typo-light.png',
  'cellmate-light.png',
  'slideways-light.png',
  'replyall-light.png',
  'overbook-light.png',
  'napkin-light.png',
  'redtape-light.png',
  'hoard-light.png',
  'squint-light.png',
]);

fs.mkdirSync(SCRATCH_SHOTS_DIR, { recursive: true });
fs.mkdirSync(OWN_BRAIN_DIR, { recursive: true });

interface ErrorTracker {
  consoleErrors: string[];
  pageErrors: string[];
  failedResponses: string[];
  failedRequests: string[];
  assertClean: () => void;
}

function attachStrictMonitors(page: Page): ErrorTracker {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedResponses: string[] = [];
  const failedRequests: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push(`${err.name}: ${err.message}\n${err.stack ?? ''}`);
  });

  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedResponses.push(`${res.status()} ${res.url()}`);
    }
  });

  page.on('requestfailed', (req) => {
    failedRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText ?? 'failed'})`);
  });

  return {
    consoleErrors,
    pageErrors,
    failedResponses,
    failedRequests,
    assertClean: () => {
      expect(consoleErrors, `Unexpected console.error:\n${consoleErrors.join('\n')}`).toEqual([]);
      expect(pageErrors, `Unexpected pageerror:\n${pageErrors.join('\n')}`).toEqual([]);
      expect(failedResponses, `Unexpected HTTP 4xx/5xx responses:\n${failedResponses.join('\n')}`).toEqual([]);
      expect(failedRequests, `Unexpected failed network requests:\n${failedRequests.join('\n')}`).toEqual([]);
    },
  };
}

async function saveShot(page: Page, filename: string) {
  // Dismiss any transient toast pill and wait for fonts & layout to settle cleanly before capture
  await dismissToastsIfAny(page);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(180);
  const dest = path.join(SCRATCH_SHOTS_DIR, filename);
  await page.screenshot({ path: dest, fullPage: false });
  if (SHOWCASE_COPY_SET.has(filename)) {
    fs.copyFileSync(dest, path.join(OWN_BRAIN_DIR, filename));
  }
}

async function setTheme(page: Page, target: 'light' | 'dark') {
  const current = await page.locator('html').getAttribute('data-theme');
  if (current !== target) {
    await page.keyboard.press('Control+Shift+L');
    await expect(page.locator('html')).toHaveAttribute('data-theme', target);
  }
}

async function dismissToastsIfAny(page: Page) {
  const toast = page.locator('.br-toast-pill');
  if (await toast.isVisible().catch(() => false)) {
    await toast.click().catch(() => {});
    await toast.waitFor({ state: 'hidden', timeout: 2000 }).catch(() => {});
  }
}

async function captureLightAndDark(
  page: Page,
  baseName: string,
  opts?: { compact?: boolean; afterThemeChange?: () => Promise<void> },
) {
  await dismissToastsIfAny(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await setTheme(page, 'light');
  if (opts?.afterThemeChange) await opts.afterThemeChange();
  await saveShot(page, `${baseName}-light.png`);

  await setTheme(page, 'dark');
  if (opts?.afterThemeChange) await opts.afterThemeChange();
  await saveShot(page, `${baseName}-dark.png`);

  await setTheme(page, 'light');
  if (opts?.afterThemeChange) await opts.afterThemeChange();

  if (opts?.compact) {
    await page.setViewportSize({ width: 900, height: 700 });
    await saveShot(page, `${baseName}-compact.png`);
    await page.setViewportSize({ width: 1440, height: 900 });
  }
}

async function bootAndLoadSampleWorkspace(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Workspace' })).toBeVisible();
  const loadBtn = page.getByRole('button', { name: /Load Sample Workspace/i });
  await expect(loadBtn).toBeVisible();
  await loadBtn.click();
  await expect(page.locator('.br-glance-grid')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.br-recent-row').first()).toBeVisible({ timeout: 10_000 });
}

test.describe('Boredroom 2.0 — Comprehensive End-to-End Verification', () => {
  test('1. Launchpad & Shell: Blank startup, Sample Workspace, Palette, Humor Dial, Theme, Panic, Quick Capture', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Workspace' })).toBeVisible();
    await expect(
      page.getByText('Your local workspace starts completely clean — zero sample clutter.'),
    ).toBeVisible();

    // Load Sample Workspace
    await page.getByRole('button', { name: /Load Sample Workspace/i }).click();
    await expect(page.locator('.br-glance-grid')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.br-glance-card')).toHaveCount(3);
    const glance = page.locator('.br-glance-grid');
    await expect(glance.getByText('ReplyAll Inbox')).toBeVisible();
    await expect(glance.getByText('Overbook Schedule')).toBeVisible();
    await expect(glance.getByText('Hoard Local Drive')).toBeVisible();

    // Verify all 9 app tiles render
    await expect(page.locator('.br-app-tile')).toHaveCount(9);
    for (const name of [
      'Typo',
      'Cellmate',
      'Slideways',
      'ReplyAll',
      'Overbook',
      'Napkin',
      'RedTape',
      'Hoard',
      'Squint',
    ]) {
      await expect(page.locator('.br-app-tile-name', { hasText: new RegExp(`^${name}$`) })).toBeVisible();
    }

    // Verify Recent Files populated
    const recentCount = await page.locator('.br-recent-row').count();
    expect(recentCount).toBeGreaterThanOrEqual(5);

    // Wait briefly for quick glance counts to hydrate & toast to settle, then capture Light/Dark/Compact
    await expect(page.locator('.br-glance-card').nth(1)).toContainText('3 overlapping events');
    await dismissToastsIfAny(page);
    await captureLightAndDark(page, 'launchpad', { compact: true });

    // Command Palette (Ctrl+K)
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Command Palette' });
    await expect(palette).toBeVisible();
    await palette.getByLabel('Search commands').fill('Cellmate');
    await expect(palette.getByRole('option').first()).toContainText(/Cellmate/i);
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();

    // Humor Dial switch via Settings Modal -> Corporate Zen & back to Full Boredroom
    await page.getByRole('button', { name: 'Open Settings' }).click();
    const settingsDialog = page.getByRole('dialog', { name: /Workspace Settings/i });
    await expect(settingsDialog).toBeVisible();
    await settingsDialog.getByRole('tab', { name: 'Corporate Zen' }).click();
    await page.keyboard.press('Escape');
    await expect(settingsDialog).toBeHidden();
    await expect(page.locator('.br-launchpad-topbar')).toContainText('Corporate Zen');

    // Switch back to Full Boredroom via Settings Modal
    await page.getByRole('button', { name: 'Open Settings' }).click();
    await expect(settingsDialog).toBeVisible();
    await settingsDialog.getByRole('tab', { name: 'Full Boredroom' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.br-launchpad-topbar')).toContainText('Full Boredroom');

    // Dark/Light toggle via Ctrl+Shift+L
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.keyboard.press('Control+Shift+L');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.keyboard.press('Control+Shift+L');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // Panic Mode (Ctrl+Shift+B & Esc)
    await page.keyboard.press('Control+Shift+B');
    const panicDialog = page.getByRole('dialog', { name: 'Consolidated ERP Financial Ledger' });
    await expect(panicDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panicDialog).toBeHidden();

    // Quick Capture (Alt+N)
    await page.keyboard.press('Alt+n');
    const quickCap = page.getByRole('dialog', { name: /Quick Capture/i });
    await expect(quickCap).toBeVisible();
    await quickCap.getByPlaceholder('Note title…').fill('E2E Captured Thought');
    await quickCap.getByPlaceholder(/Capture an idea/i).fill('Verify [[Q4 Roadmap]] link.');
    await quickCap.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(quickCap).toBeHidden();

    errors.assertClean();
  });

  test('2. Typo (Alt+1): Sample doc, editing, slash menu, Outline, Jargon Detox, quip footer, Export PDF -> Squint', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open Typo via Alt+1
    await page.keyboard.press('Alt+1');
    await expect(page.locator('.tp-app')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.tp-prosemirror')).toBeVisible();

    // Ensure flagship Q4 Master Plan sample doc is open
    const titleInput = page.getByLabel('Document heading title');
    const currentTitle = await titleInput.inputValue();
    if (!currentTitle.includes('Q4 Master Plan')) {
      await page.getByRole('button', { name: /^File$/ }).click();
      await page.getByRole('button', { name: /Q4 Master Plan/i }).click();
      await expect(titleInput).toHaveValue(/Q4 Master Plan/i);
    }
    await expect(page.locator('.tp-prosemirror')).toContainText('Executive Summary');

    // Capture Light, Dark, Compact on clean flagship sample doc
    await captureLightAndDark(page, 'typo', { compact: true });

    // Verify live productivityQuip footer
    const quipBadge = page.locator('.tp-quip-badge');
    await expect(quipBadge).toBeVisible();
    const initialFooterText = await page.locator('.tp-footer-left').innerText();
    expect(initialFooterText).toMatch(/\d+ words/);

    // Edit text in editor and verify word count updates
    const editorEl = page.locator('.tp-prosemirror');
    await editorEl.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Fresh E2E verification paragraph added calmly.');
    await expect(editorEl).toContainText('Fresh E2E verification paragraph added calmly.');

    // Open `/` slash command menu
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    const slashMenu = page.locator('.tp-slash-menu');
    await expect(slashMenu).toBeVisible();
    await expect(slashMenu).toContainText(/Heading|Callout|Table/i);
    await page.keyboard.press('Escape');
    await expect(slashMenu).toBeHidden();
    await page.keyboard.press('Backspace');

    // Open Outline sidebar & verify headings render
    await page.getByRole('button', { name: 'Toggle Document Outline' }).click();
    const outline = page.locator('.tp-outline-list');
    await expect(outline).toBeVisible();
    await expect(outline).toContainText('Executive Summary');
    await expect(outline).toContainText('Key Q4 Action Items');

    // Open Jargon Detox drawer & click Fix on a buzzword
    await page.getByRole('button', { name: 'Jargon Detox' }).click();
    const jargonCards = page.locator('.tp-jargon-card');
    const beforeCount = await jargonCards.count();
    expect(beforeCount).toBeGreaterThanOrEqual(1);
    await jargonCards.first().getByRole('button', { name: /Fix/i }).click();
    await expect(jargonCards).toHaveCount(beforeCount - 1);

    // Export PDF -> Open in Squint
    await page.getByRole('button', { name: /^Export$/ }).click();
    await page.getByRole('button', { name: /Export PDF → Open in Squint/i }).click();

    // Verify Squint opens cleanly and renders real PDF canvas
    await expect(page.locator('.sq-app, .sq-shell')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.sq-page-canvas').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.sq-page-placeholder')).toHaveCount(0, { timeout: 15_000 });
    const canvasDims = await page
      .locator('.sq-page-canvas')
      .first()
      .evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height }));
    expect(canvasDims.w).toBeGreaterThan(100);
    expect(canvasDims.h).toBeGreaterThan(100);

    errors.assertClean();
  });

  test('3. Cellmate (Alt+2): Sample Q4 Budget formulas, =MEANING(), =CONFETTI(), Charts drawer SVG', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open Cellmate via Alt+2
    await page.keyboard.press('Alt+2');
    await expect(page.locator('.cm-grid-scroll')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('[data-ref="A1"]')).toBeVisible();
    await expect(page.locator('[data-ref="A2"]')).toContainText(/Engineering|Coffee|Marketing|Category/i);

    // Verify no formula errors (#ERR!, #NAME?, #REF!, #VALUE!) on seeded sheet
    const visibleGridText = await page.locator('.cm-grid-canvas').innerText();
    expect(visibleGridText).not.toMatch(/#(ERR!|NAME\?|REF!|VALUE!|DIV\/0!|CYCLE!)/);

    // Capture Light, Dark, Compact on clean Q4 Budget workbook
    await captureLightAndDark(page, 'cellmate', { compact: true });

    // Enter =MEANING() into empty cell G2 and verify 42
    const g2 = page.locator('[data-ref="G2"]');
    await g2.click();
    const formulaInput = page.locator('.cm-formula-input');
    await formulaInput.click();
    await formulaInput.fill('=MEANING()');
    await formulaInput.press('Enter');
    await expect(g2).toContainText('42');

    // Enter =CONFETTI() into G3 and verify confetti celebration triggers
    const g3 = page.locator('[data-ref="G3"]');
    await g3.click();
    await formulaInput.click();
    await formulaInput.fill('=CONFETTI()');
    await formulaInput.press('Enter');
    await expect(page.getByText(/Confetti deployed!/i)).toBeVisible();

    // Open Charts drawer & verify SVG chart renders
    await page.getByRole('button', { name: /Charts/i }).click();
    const chartSvg = page.locator('svg.cm-chart-svg').first();
    await expect(chartSvg).toBeVisible({ timeout: 5_000 });
    const box = await chartSvg.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(80);
    expect(box?.height ?? 0).toBeGreaterThan(60);

    errors.assertClean();
  });

  test('4. Slideways (Alt+3): 5-slide sample deck, drag element, Format Inspector, Presenter Mode (L, N, Esc)', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open Slideways via Alt+3
    await page.keyboard.press('Alt+3');
    await expect(page.locator('.sw-stage-canvas')).toBeVisible({ timeout: 10_000 });

    // Verify 5 slides in filmstrip
    const thumbCards = page.locator('.sw-film-item');
    await expect(thumbCards).toHaveCount(5);

    // Capture Light & Dark on flagship Slide 1
    await captureLightAndDark(page, 'slideways');

    // Select & drag an element on 960x540 stage
    const firstEl = page.locator('.sw-stage-el').first();
    await expect(firstEl).toBeVisible();
    await firstEl.click();
    await expect(firstEl).toHaveClass(/is-selected/);

    // Verify Format Inspector reflects selected element
    const inspector = page.locator('.sw-inspector');
    await expect(inspector).toBeVisible();
    await expect(inspector).toContainText(/Format|Position|Size|Style/i);

    const beforeLeft = await firstEl.evaluate((el) => parseFloat(getComputedStyle(el).left));
    const beforeTop = await firstEl.evaluate((el) => parseFloat(getComputedStyle(el).top));
    const elBox = await firstEl.boundingBox();
    expect(elBox).not.toBeNull();
    if (elBox) {
      const cx = elBox.x + elBox.width / 2;
      const cy = elBox.y + elBox.height / 2;
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 48, cy + 28, { steps: 6 });
      await page.mouse.up();
    }
    const afterLeft = await firstEl.evaluate((el) => parseFloat(getComputedStyle(el).left));
    const afterTop = await firstEl.evaluate((el) => parseFloat(getComputedStyle(el).top));
    expect(Math.abs(afterLeft - beforeLeft) + Math.abs(afterTop - beforeTop)).toBeGreaterThan(10);

    // Enter Presenter Mode -> toggle Laser (L), Notes (N), exit (Esc)
    await page.getByRole('button', { name: /Play/i }).click();
    const presenter = page.locator('.sw-presenter, .sw-present-overlay');
    await expect(presenter).toBeVisible();

    await page.keyboard.press('l');
    await expect(presenter.locator('button[data-active="true"]', { hasText: /Laser/i }).or(presenter.locator('.sw-present-laser-canvas'))).toBeVisible();

    await page.keyboard.press('n');
    await expect(presenter).toContainText(/Speaker Notes|Notes/i);

    await page.keyboard.press('Escape');
    await expect(presenter).toBeHidden();
    await expect(page.locator('.sw-stage-canvas')).toBeVisible();

    errors.assertClean();
  });

  test('5. ReplyAll (Alt+4): Seeded threads, Compose HR Danger Meter, Safeguard modal, 5s Undo Send, Rules Studio', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open ReplyAll via Alt+4
    await page.keyboard.press('Alt+4');
    await expect(page.locator('.ra-list-pane')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.ra-reading-pane')).toBeVisible();
    await expect(page.locator('.ra-thread-row').first()).toBeVisible();

    // Capture Light & Dark on seeded mailbox
    await captureLightAndDark(page, 'replyall');

    // Open Compose & add everyone@boredroom.local -> HR Danger Meter appears
    await page.locator('.ra-rail').getByRole('button', { name: /Compose/i }).click();
    const composeDialog = page.getByRole('dialog').last();
    await expect(composeDialog).toBeVisible();

    const toInput = composeDialog.getByPlaceholder(/Add recipients/i);
    await toInput.fill('everyone@boredroom.local');
    await toInput.press('Enter');

    const dangerMeter = composeDialog.locator('.ra-danger-meter');
    await expect(dangerMeter).toBeVisible();
    await expect(dangerMeter).toContainText(/HR Risk/i);

    await composeDialog.getByPlaceholder('Subject').fill('Company-Wide Bagel Alert');
    await composeDialog.getByRole('button', { name: /^Send/ }).click();

    // ReplyAll Safeguard modal intercepts high-blast-radius send!
    const safeguardModal = page.getByRole('dialog').filter({ hasText: /Safeguard|HR Meeting Probability/i });
    await expect(safeguardModal).toBeVisible();
    await safeguardModal.getByRole('button', { name: /Send Anyway/i }).click();
    await expect(safeguardModal).toBeHidden();

    // 5-second Undo Send bar appears -> click Undo
    const undoBar = page.locator('.ra-undo-send-bar');
    await expect(undoBar).toBeVisible();
    await expect(undoBar).toContainText(/Sending in \ds/i);
    await undoBar.getByRole('button', { name: /Undo/i }).click();
    await expect(undoBar).toBeHidden();

    // Close reopened compose modal if Undo reopened draft
    if (await composeDialog.isVisible()) {
      await page.keyboard.press('Escape');
    }

    // Open Inbox Rules Studio
    await page.locator('.ra-rail').getByRole('button', { name: /Inbox Rules/i }).click();
    const rulesDialog = page.getByRole('dialog').filter({ hasText: /Inbox Rules/i });
    await expect(rulesDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(rulesDialog).toBeHidden();

    errors.assertClean();
  });

  test('6. Overbook (Alt+5): Tuesday 2 PM 3x triple-booking, Conflict Resolver, Day/Week/Month/Agenda, Event Inspector', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open Overbook via Alt+5
    await page.keyboard.press('Alt+5');
    await expect(page.locator('.ob-app')).toBeVisible({ timeout: 10_000 });

    // Verify Tuesday 2 PM triple-booking renders with 3× badge & conflict banner
    const conflictBanner = page.locator('.ob-conflict-banner');
    await expect(conflictBanner).toBeVisible();
    await expect(conflictBanner).toContainText('3× OVERBOOKED');
    await expect(page.getByText('Sync About the Sync')).toBeVisible();
    await expect(page.getByText('Q4 Coffee Budget Deep Dive')).toBeVisible();
    await expect(page.getByText('Mandatory Morale Workshop')).toBeVisible();

    // Capture Light & Dark in Week view with triple-booking drama visible
    await captureLightAndDark(page, 'overbook');

    // Open Conflict Resolver modal
    await conflictBanner.getByRole('button', { name: /Resolve \/ Find Free Slot/i }).click();
    const resolverDialog = page.getByRole('dialog').filter({ hasText: /Conflict|Resolve|Free Slot/i });
    await expect(resolverDialog).toBeVisible();
    await expect(resolverDialog).toContainText('Sync About the Sync');
    await page.keyboard.press('Escape');
    await expect(resolverDialog).toBeHidden();

    // Switch Day / Week / Month / Agenda views
    const viewGroup = page.getByRole('tablist', { name: 'Calendar view' });
    await viewGroup.getByRole('tab', { name: 'Day' }).click();
    await expect(page.locator('.ob-main')).toContainText('Sync About the Sync');

    await viewGroup.getByRole('tab', { name: 'Month' }).click();
    await expect(page.locator('.ob-month-grid')).toBeVisible();
    await expect(page.locator('.ob-day-conflict-pill').first()).toContainText('3×');

    await viewGroup.getByRole('tab', { name: 'Agenda' }).click();
    await expect(page.locator('.ob-agenda-scroll')).toBeVisible();
    await expect(page.locator('.ob-agenda-row').first()).toBeVisible();

    await viewGroup.getByRole('tab', { name: 'Week' }).click();

    // Click an event -> open right-side Event Inspector
    await page.getByText('Q4 Coffee Budget Deep Dive').first().click();
    const inspector = page.locator('.ob-inspector, aside[aria-label*="Inspector"], aside[aria-label*="Event"]');
    await expect(inspector.first()).toBeVisible();
    await expect(inspector.first()).toContainText(/Q4 Coffee Budget Deep Dive|Attendee|Location|Convert/i);

    errors.assertClean();
  });

  test('7. Napkin (Alt+6): Seeded notes, [[wikilinks]], Sketch Pad, Knowledge Graph SVG nodes & edges', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open Napkin via Alt+6
    await page.keyboard.press('Alt+6');
    await expect(page.locator('.nk-app')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.nk-note-title-input')).toBeVisible();

    // Verify seeded notes & [[wikilinks]] & Sketch Pad on the flagship note ("Startup Idea: Uber for Calendar Excuses")
    const titleVal = await page.locator('.nk-note-title-input').inputValue();
    if (!titleVal.includes('Uber for Calendar Excuses')) {
      await page.getByText('Uber for Calendar Excuses').first().click();
    }
    await expect(page.locator('.nk-note-title-input')).toHaveValue(/Uber for Calendar Excuses/i);
    // Verify wikilink rendered in editor or context panel
    await expect(page.locator('.nk-editor-layout')).toContainText(/1:1 Notes with Morgan|Boredroom Shortcuts|Backlinks|Outgoing/i);
    // Verify inline Sketch Pad renders
    await expect(page.locator('.nk-sketches-section canvas, .nk-sketches-section svg').first()).toBeVisible();

    // Capture Napkin Editor Light & Dark
    await captureLightAndDark(page, 'napkin');

    // Switch to Knowledge Graph view -> verify SVG nodes & edges render
    const modeGroup = page.getByRole('tablist', { name: 'Napkin view mode' });
    await modeGroup.getByRole('tab', { name: 'Knowledge Graph' }).click();
    const graphSvg = page.locator('.nk-graph-stage svg');
    await expect(graphSvg).toBeVisible();

    const nodeCount = await graphSvg.locator('circle').count();
    const edgeCount = await graphSvg.locator('line, path').count();
    expect(nodeCount).toBeGreaterThanOrEqual(3);
    expect(edgeCount).toBeGreaterThanOrEqual(1);

    // Wait briefly for force simulation to spread cleanly, then capture Light & Dark Knowledge Graph
    await page.waitForTimeout(450);
    await captureLightAndDark(page, 'napkin-graph');

    errors.assertClean();
  });

  test('8. RedTape (Alt+7): Build/Fill/Responses, Simulate Crowd (+10) SVG charts, Conversational mode, Analyze in Cellmate', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open RedTape via Alt+7
    await page.keyboard.press('Alt+7');
    await expect(page.locator('.rt-app')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByLabel('Document title')).toHaveValue(/Snack|Vibe|Audit/i);

    // Capture RedTape Build Light & Dark
    await captureLightAndDark(page, 'redtape');

    // Switch to Fill tab -> toggle Conversational mode
    const tabGroup = page.getByRole('tablist', { name: 'RedTape workspace view' });
    await tabGroup.getByRole('tab', { name: 'Fill' }).click();
    await expect(page.locator('.rt-main')).toContainText(/Classic|Conversational/i);
    await page.getByRole('tab', { name: 'Conversational' }).click();
    await expect(page.locator('.rt-conv-viewport')).toBeVisible();

    // Switch to Responses tab -> click Simulate Crowd (+10) -> verify SVG charts render
    await tabGroup.getByRole('tab', { name: /Responses/i }).click();
    const simBtn = page.getByRole('button', { name: /Simulate Crowd \(\+10\)/i });
    await expect(simBtn).toBeVisible();
    await simBtn.click();

    await expect(page.locator('.rt-chart-card').first()).toBeVisible();
    const chartSvgs = page.locator('.rt-chart-card svg');
    expect(await chartSvgs.count()).toBeGreaterThanOrEqual(1);
    await expect(chartSvgs.first()).toBeVisible();

    // Capture RedTape Responses Light & Dark
    await captureLightAndDark(page, 'redtape-responses');

    // Click Analyze in Cellmate -> verify 2-tab formula workbook opens cleanly in Cellmate!
    await page.getByRole('button', { name: /Analyze in Cellmate/i }).click();
    await expect(page.locator('.cm-grid-scroll')).toBeVisible({ timeout: 10_000 });

    // Verify 2 sheet tabs exist (e.g. Responses & Summary) and formulas evaluated with zero errors
    const sheetTabs = page.locator('.cm-sheet-tab');
    expect(await sheetTabs.count()).toBeGreaterThanOrEqual(2);
    // Click second tab (Summary) to verify formula cells evaluated cleanly
    await sheetTabs.nth(1).click();
    await page.waitForTimeout(200);
    const summaryText = await page.locator('.cm-grid-canvas').innerText();
    expect(summaryText).not.toMatch(/#(ERR!|NAME\?|REF!|VALUE!|DIV\/0!|CYCLE!)/);
    expect(summaryText.length).toBeGreaterThan(20);

    errors.assertClean();
  });

  test('9. Hoard (Alt+8): Nested folders, Grid/List toggle, Storage Breakdown bar, Spacebar Quick Look, Inspector', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open Hoard via Alt+8
    await page.keyboard.press('Alt+8');
    await expect(page.locator('.hrd-shell')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('.hrd-sidebar')).toBeVisible();

    // Verify folders & segmented Storage Breakdown bar render
    await expect(page.locator('.hrd-storage-bar')).toBeVisible();
    const segCount = await page.locator('.hrd-storage-seg').count();
    expect(segCount).toBeGreaterThanOrEqual(1);
    await expect(page.locator('.hrd-card').first()).toBeVisible();

    // Capture Hoard Light & Dark (Grid mode)
    await captureLightAndDark(page, 'hoard');

    // Toggle Grid -> List -> Grid
    const viewGroup = page.getByRole('tablist', { name: 'View mode' });
    await viewGroup.getByRole('tab', { name: 'List' }).click();
    await expect(page.locator('.hrd-list-row').first()).toBeVisible();
    await viewGroup.getByRole('tab', { name: 'Grid' }).click();
    await expect(page.locator('.hrd-card').first()).toBeVisible();

    // Select a file & press Space -> verify Spacebar Quick Look modal opens
    await page.locator('.hrd-card').first().click();
    await page.keyboard.press('Space');
    const qlModal = page.locator('.hrd-ql-modal');
    await expect(qlModal).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(qlModal).toBeHidden();

    // Open Right Inspector
    await page.getByRole('button', { name: 'Toggle Inspector' }).click();
    const inspector = page.locator('.hrd-inspector');
    await expect(inspector).toBeVisible();
    await expect(inspector).toContainText(/Folder|Tags|Size|Modified|Open/i);

    errors.assertClean();
  });

  test('10. Squint (Alt+9): 3-page Handbook PDF canvas + text layer, 400% Squint, Ctrl+F Find, Studio Drawer tabs', async ({
    page,
  }) => {
    const errors = attachStrictMonitors(page);
    await bootAndLoadSampleWorkspace(page);

    // Open Squint via Alt+9
    await page.keyboard.press('Alt+9');
    await expect(page.locator('.sq-toolbar')).toBeVisible({ timeout: 15_000 });

    // Verify 3-page Boredroom Employee Handbook renders on real <canvas> via pdfjs-dist with text layer
    await expect(page.locator('.sq-page-total')).toHaveText('/ 3');
    await expect(page.locator('.sq-page-canvas').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.sq-page-placeholder')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator('.sq-text-layer .sq-text-span').first()).toBeVisible({ timeout: 15_000 });

    const canvasDims = await page
      .locator('.sq-page-canvas')
      .first()
      .evaluate((c: HTMLCanvasElement) => ({ w: c.width, h: c.height }));
    expect(canvasDims.w).toBeGreaterThan(200);
    expect(canvasDims.h).toBeGreaterThan(200);

    // Capture Squint Light & Dark (wait briefly after theme toggle for Smart Dark Reading repaint)
    await captureLightAndDark(page, 'squint', {
      afterThemeChange: async () => {
        await page.waitForTimeout(250);
      },
    });

    // Click 400% Squint mode
    const squintBtn = page.getByRole('button', { name: /400% Squint/i });
    await squintBtn.click();
    await expect(squintBtn).toHaveAttribute('data-active', 'true');
    await squintBtn.click();
    await expect(squintBtn).toHaveAttribute('data-active', 'false');

    // Open Find bar (Ctrl+F) & search
    await page.keyboard.press('Control+f');
    const findBar = page.getByRole('search', { name: 'Find in PDF' });
    await expect(findBar).toBeVisible();
    await findBar.getByPlaceholder('Find in document…').fill('Boredroom');
    await expect(findBar).toContainText(/\d+\s*\/\s*\d+/);
    await page.keyboard.press('Escape');

    // Verify Right Studio Drawer tabs: Annotate, Sign (Signatures & Stamps), Organize
    const studioTabs = page.getByRole('tablist', { name: 'Studio tabs' });
    await expect(studioTabs).toBeVisible();

    await studioTabs.getByRole('tab', { name: 'Annotate' }).click();
    await expect(page.locator('.sq-right-drawer')).toContainText(/Markup Tools/i);

    await studioTabs.getByRole('tab', { name: 'Sign' }).click();
    await expect(page.locator('.sq-right-drawer')).toContainText(/Signature|Stamp/i);

    await studioTabs.getByRole('tab', { name: 'Organize' }).click();
    await expect(page.locator('.sq-right-drawer')).toContainText(/Page|Rotate|Merge|Extract/i);

    errors.assertClean();
  });
});
