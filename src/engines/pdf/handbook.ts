import { PDFDocument, StandardFonts, rgb, type PDFPage } from 'pdf-lib';
import { sanitizeWinAnsi, wrapTextLines } from './generator';

/**
 * Generates the iconic 3-page Boredroom Employee Handbook & Quarterly Synergy Report
 * as genuine, crisp, spec-compliant PDF bytes using pdf-lib.
 */
export async function generateHandbookPdfBytes(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Boredroom Employee Handbook & Quarterly Synergy Report');
  pdf.setAuthor('Boredroom Operations & Mandatory Fun Committee');
  pdf.setSubject('Onboarding, Suite Etiquette, Panic Protocol & Expense Thresholds');
  pdf.setCreator('Boredroom 2.0 PDF Studio');

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const serifBold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const serifItalic = await pdf.embedFont(StandardFonts.TimesRomanItalic);

  const pageW = 612;
  const pageH = 792;
  const margin = 48;
  const contentW = pageW - margin * 2;

  const charcoal = rgb(29 / 255, 29 / 255, 31 / 255);
  const secondary = rgb(92 / 255, 91 / 255, 87 / 255);
  const muted = rgb(138 / 255, 137 / 255, 133 / 255);
  const surface = rgb(246 / 255, 246 / 255, 244 / 255);
  const border = rgb(225 / 255, 224 / 255, 220 / 255);
  const ocean = rgb(0 / 255, 113 / 255, 227 / 255);
  const sage = rgb(29 / 255, 154 / 255, 108 / 255);
  const amber = rgb(201 / 255, 122 / 255, 0 / 255);
  const rose = rgb(217 / 255, 48 / 255, 37 / 255);

  const drawFooter = (page: PDFPage, pageNum: number) => {
    page.drawLine({
      start: { x: margin, y: 44 },
      end: { x: pageW - margin, y: 44 },
      thickness: 0.6,
      color: border,
    });
    page.drawText('BOREDROOM EMPLOYEE HANDBOOK  |  FY26 Q4 EDITION (100% LOCAL-FIRST)', {
      x: margin,
      y: 28,
      size: 7.5,
      font: regular,
      color: muted,
    });
    const pText = `Page ${pageNum} of 3`;
    const pw = bold.widthOfTextAtSize(pText, 8);
    page.drawText(pText, {
      x: pageW - margin - pw,
      y: 28,
      size: 8,
      font: bold,
      color: secondary,
    });
  };

  // =========================================================================
  // PAGE 1 — KPI Dashboard, Suite Etiquette & Onboarding Checklist
  // =========================================================================
  const p1 = pdf.addPage([pageW, pageH]);

  // Dark Apple-style masthead banner
  p1.drawRectangle({ x: 0, y: pageH - 128, width: pageW, height: 128, color: charcoal });
  // 2x2 brand mark
  const bx = margin;
  const by = pageH - 64;
  p1.drawRectangle({ x: bx, y: by + 12, width: 10, height: 10, color: rgb(1, 1, 1) });
  p1.drawRectangle({ x: bx + 13, y: by + 12, width: 10, height: 10, color: rgb(1, 1, 1), opacity: 0.55 });
  p1.drawRectangle({ x: bx, y: by - 1, width: 10, height: 10, color: rgb(1, 1, 1), opacity: 0.55 });
  p1.drawRectangle({ x: bx + 13, y: by - 1, width: 10, height: 10, color: ocean });

  p1.drawText('BOREDROOM', {
    x: bx + 34,
    y: pageH - 54,
    size: 11,
    font: bold,
    color: rgb(180 / 255, 180 / 255, 186 / 255),
  });
  p1.drawText('Employee Handbook & Quarterly Synergy Report', {
    x: margin,
    y: pageH - 86,
    size: 20,
    font: bold,
    color: rgb(1, 1, 1),
  });
  p1.drawText('Calm, local-first productivity. Look wildly productive at 60 frames per second.', {
    x: margin,
    y: pageH - 108,
    size: 10.5,
    font: regular,
    color: rgb(185 / 255, 185 / 255, 190 / 255),
  });

  // KPI Dashboard Row (4 cards)
  let y = pageH - 152;
  p1.drawText('QUARTERLY SYNERGY KPI DASHBOARD', { x: margin, y, size: 8.5, font: bold, color: muted });
  y -= 12;

  const kpis = [
    { value: '42', label: 'Meaning of Q4', sub: '=MEANING() verified', color: ocean },
    { value: '60 FPS', label: 'Local-First Speed', sub: 'Zero cloud spinners', color: sage },
    { value: '3x', label: 'Peak 2 PM Overlap', sub: 'Tuesday Overbook record', color: amber },
    { value: '6 Cups', label: 'Coffee Index', sub: '=COFFEENEEDED(8)', color: rose },
  ];
  const cardGap = 10;
  const cardW = (contentW - cardGap * 3) / 4;
  const cardH = 68;

  kpis.forEach((kpi, i) => {
    const cx = margin + i * (cardW + cardGap);
    p1.drawRectangle({
      x: cx,
      y: y - cardH,
      width: cardW,
      height: cardH,
      color: surface,
      borderColor: border,
      borderWidth: 0.8,
    });
    p1.drawRectangle({ x: cx, y: y - 3, width: cardW, height: 3, color: kpi.color });
    p1.drawText(kpi.value, { x: cx + 10, y: y - 27, size: 17, font: bold, color: charcoal });
    p1.drawText(kpi.label, { x: cx + 10, y: y - 43, size: 8.5, font: bold, color: secondary });
    p1.drawText(kpi.sub, { x: cx + 10, y: y - 57, size: 7.5, font: regular, color: muted });
  });

  y -= cardH + 26;

  // Suite Etiquette (All 9 Apps)
  p1.drawText('THE NINE-APP SUITE & OFFICIAL ETIQUETTE', { x: margin, y, size: 8.5, font: bold, color: muted });
  y -= 14;

  const apps: [string, string, string][] = [
    ['Typo (Alt+1)', 'Documents', 'Draft first, apologize later. Run Jargon Detox before emailing Legal.'],
    ['Cellmate (Alt+2)', 'Spreadsheets', '105+ formulas, DAG recalculation, and =CONFETTI() for budget wins.'],
    ['Slideways (Alt+3)', 'Presentations', 'Turn three bullet points into a 45-minute epic with laser pointer mode.'],
    ['ReplyAll (Alt+4)', 'Email', 'Heed the HR Risk Meter before replying to 1,412 coworkers at once.'],
    ['Overbook (Alt+5)', 'Calendar', 'Triple-booked at 2 PM? Protect Deep Focus or convert to an email.'],
    ['Napkin (Alt+6)', 'Notes', 'Connect [[wikilinks]] and draw hockey-stick graphs past lunch.'],
    ['RedTape (Alt+7)', 'Forms', 'Mandatory questionnaires with soothing corners and instant analytics.'],
    ['Hoard (Alt+8)', 'File Storage', 'Save everything. Delete nothing. Try not to name files final_v3.'],
    ['Squint (Alt+9)', 'PDF Studio', 'Pinch, zoom to 400% Squint Mode, stamp, redact, and sign locally.'],
  ];

  for (const [name, role, note] of apps) {
    p1.drawRectangle({ x: margin, y: y - 20, width: contentW, height: 21, color: rgb(1, 1, 1), borderColor: border, borderWidth: 0.4 });
    p1.drawText(name, { x: margin + 8, y: y - 13.5, size: 9, font: bold, color: charcoal });
    p1.drawText(role, { x: margin + 106, y: y - 13.5, size: 8.5, font: bold, color: ocean });
    p1.drawText(sanitizeWinAnsi(note), { x: margin + 186, y: y - 13.5, size: 8.5, font: regular, color: secondary });
    y -= 22;
  }

  y -= 18;

  // Onboarding Checklist
  p1.drawText('DAY-ONE ONBOARDING CHECKLIST', { x: margin, y, size: 8.5, font: bold, color: muted });
  y -= 14;

  const checks: [boolean, string][] = [
    [true, 'Verify zero accounts, zero cloud telemetry, and 100% offline browser storage.'],
    [true, 'Set Humor Dial to Full Boredroom (or Corporate Zen when screen-sharing with Finance).'],
    [false, 'Practice Ctrl+Shift+B Panic Mode until reflexes drop under 180 milliseconds.'],
    [false, 'Run Jargon Detox on Q4 Master Plan and eliminate all instances of "boil the ocean".'],
    [false, 'Locate Kitchen B before only the suspiciously heavy plain bagel remains.'],
  ];

  for (const [done, text] of checks) {
    p1.drawRectangle({
      x: margin + 2,
      y: y - 10,
      width: 9,
      height: 9,
      color: done ? sage : rgb(1, 1, 1),
      borderColor: done ? sage : muted,
      borderWidth: 1,
    });
    if (done) {
      p1.drawText('x', { x: margin + 4.4, y: y - 8.5, size: 7.5, font: bold, color: rgb(1, 1, 1) });
    }
    p1.drawText(text, { x: margin + 18, y: y - 9, size: 9.5, font: regular, color: done ? muted : charcoal });
    y -= 18;
  }

  drawFooter(p1, 1);

  // =========================================================================
  // PAGE 2 — Operational Laws, Panic Protocol, Macros & Expense Thresholds
  // =========================================================================
  const p2 = pdf.addPage([pageW, pageH]);
  y = pageH - 54;

  p2.drawText('SECTION 2  //  OPERATIONAL PROTOCOLS & GOVERNANCE', { x: margin, y, size: 8.5, font: bold, color: ocean });
  y -= 24;
  p2.drawText('Meeting Laws, Panic Protocol & Expense Thresholds', { x: margin, y, size: 17, font: bold, color: charcoal });
  y -= 18;
  p2.drawLine({ start: { x: margin, y }, end: { x: pageW - margin, y }, thickness: 0.75, color: border });
  y -= 22;

  // Callout: Meeting Governance
  const calloutH = 66;
  p2.drawRectangle({ x: margin, y: y - calloutH, width: contentW, height: calloutH, color: surface, borderColor: border, borderWidth: 0.7 });
  p2.drawRectangle({ x: margin, y: y - calloutH, width: 4, height: calloutH, color: ocean });
  p2.drawText('OFFICIAL SUITE COMMUNICATION LAWS', { x: margin + 14, y: y - 16, size: 8.5, font: bold, color: ocean });
  p2.drawText('Law 1: If a meeting has no agenda, it is legally a podcast.', { x: margin + 14, y: y - 34, size: 10, font: bold, color: charcoal });
  p2.drawText('Law 2: Any meeting under 15 minutes legally qualifies as an email (use Overbook 1-click convert).', { x: margin + 14, y: y - 50, size: 9.5, font: regular, color: secondary });
  y -= calloutH + 22;

  // Panic Protocol Box
  p2.drawText('EMERGENCY PANIC PROTOCOL (CTRL + SHIFT + B)', { x: margin, y, size: 8.5, font: bold, color: muted });
  y -= 10;
  const panicH = 92;
  p2.drawRectangle({ x: margin, y: y - panicH, width: contentW, height: panicH, color: charcoal });
  p2.drawText('ERP-LEDGER-PRO v4.12 // CONSOLIDATED FY26 Q4 AUDIT', { x: margin + 14, y: y - 18, size: 8.5, font: mono, color: sage });
  p2.drawText('COST CENTER     | REVENUE ($M) | OPEX ($M) | EBITDA % | STATE', { x: margin + 14, y: y - 36, size: 8.5, font: mono, color: rgb(220 / 255, 220 / 255, 225 / 255) });
  p2.drawText('CONSOLIDATED    |       511.31 |    374.71 |    26.7% | CLEAN', { x: margin + 14, y: y - 52, size: 8.5, font: mono, color: rgb(1, 1, 1) });
  p2.drawText('Press Ctrl+Shift+B anywhere in Boredroom to deploy instantly. Press Esc when coast is clear.', {
    x: margin + 14,
    y: y - 74,
    size: 8.5,
    font: italic,
    color: rgb(175 / 255, 175 / 255, 182 / 255),
  });
  y -= panicH + 22;

  // Automation Studio Macro Snippet
  p2.drawText('AUTOMATION STUDIO (CTRL + SHIFT + M)  —  SAFE JS MACRO EXAMPLE', { x: margin, y, size: 8.5, font: bold, color: muted });
  y -= 10;
  const codeH = 80;
  p2.drawRectangle({ x: margin, y: y - codeH, width: contentW, height: codeH, color: surface, borderColor: border, borderWidth: 0.7 });
  const macroLines = [
    '// Sandboxed Automation Studio script (10,000-step safety budget)',
    'sheet.formatRange("A1:E1", { bold: true, bgColor: "#F3F4F6" });',
    'doc.jargonDetox(); // Translates "circle back" into human speech',
    'confetti();        // Approved by the Mandatory Fun Committee',
  ];
  let cy = y - 18;
  for (const ml of macroLines) {
    p2.drawText(ml, { x: margin + 12, y: cy, size: 8.5, font: mono, color: charcoal });
    cy -= 15;
  }
  y -= codeH + 24;

  // Expense Approval Thresholds Table
  p2.drawText('EXPENSE APPROVAL THRESHOLDS (FY26)', { x: margin, y, size: 8.5, font: bold, color: muted });
  y -= 12;

  const cols = [180, 95, 241];
  const headers = ['Expense Category', 'Threshold', 'Approval Authority & Policy Note'];
  const rows: [string, string, string][] = [
    ['Artisanal Espresso Machine', '$2,400.00', 'Auto-approved as mission-critical infrastructure.'],
    ['Emergency Bagel Acquisition', '$150.00', 'Requires proof that plain bagels outnumber raisin.'],
    ['Ergonomic Mechanical Keyboard', '$350.00', 'Approved if silent switches are selected.'],
    ['Standing Desk Hammock', '$0.00', 'Denied by Legal (again). Please stop resubmitting.'],
    ['Q4 Offsite Synergy Retreat', '$12,000.00', 'Requires CFO signoff and minimum 3 slide decks.'],
    ['Corporate Rubber Stamps', '$45.00', 'Includes CONFIDENTIAL-ISH and COULD BE AN EMAIL.'],
  ];

  const drawTableRow = (vals: string[], isHeader: boolean, zebra: boolean) => {
    const rh = 24;
    let cx = margin;
    vals.forEach((val, idx) => {
      p2.drawRectangle({
        x: cx,
        y: y - rh,
        width: cols[idx],
        height: rh,
        color: isHeader ? charcoal : zebra ? surface : rgb(1, 1, 1),
        borderColor: border,
        borderWidth: 0.6,
      });
      p2.drawText(val, {
        x: cx + 8,
        y: y - 15.5,
        size: isHeader ? 8.5 : 8.5,
        font: isHeader ? bold : idx === 0 ? bold : regular,
        color: isHeader ? rgb(1, 1, 1) : idx === 1 && val === '$0.00' ? rose : charcoal,
      });
      cx += cols[idx];
    });
    y -= rh;
  };

  drawTableRow(headers, true, false);
  rows.forEach((r, idx) => drawTableRow(r, false, idx % 2 === 1));

  drawFooter(p2, 2);

  // =========================================================================
  // PAGE 3 — Certificate of Completely Thorough Reading
  // =========================================================================
  const p3 = pdf.addPage([pageW, pageH]);

  // Decorative double-border certificate frame
  p3.drawRectangle({
    x: 34,
    y: 72,
    width: pageW - 68,
    height: pageH - 116,
    color: rgb(253 / 255, 252 / 255, 249 / 255),
    borderColor: charcoal,
    borderWidth: 2.2,
  });
  p3.drawRectangle({
    x: 44,
    y: 82,
    width: pageW - 88,
    height: pageH - 136,
    borderColor: amber,
    borderWidth: 1,
  });

  const centerText = (text: string, font: typeof bold, size: number, py: number, color: ReturnType<typeof rgb>) => {
    const safe = sanitizeWinAnsi(text);
    const tw = font.widthOfTextAtSize(safe, size);
    p3.drawText(safe, { x: (pageW - tw) / 2, y: py, size, font, color });
  };

  centerText('BOREDROOM COMPLIANCE & SYNERGY DIVISION', bold, 9.5, pageH - 124, amber);
  centerText('Certificate of Completely Thorough Reading', serifBold, 24, pageH - 168, charcoal);
  centerText('OFFICIALLY RECOGNIZING HEROIC DOCUMENT SKIMMING EXCELLENCE', bold, 8.5, pageH - 196, muted);

  p3.drawLine({
    start: { x: 160, y: pageH - 216 },
    end: { x: pageW - 160, y: pageH - 216 },
    thickness: 1,
    color: border,
  });

  centerText('THIS CERTIFIES THAT', regular, 10, pageH - 252, secondary);
  centerText('Principal Synergy Architect', serifItalic, 26, pageH - 292, ocean);
  p3.drawLine({
    start: { x: 145, y: pageH - 304 },
    end: { x: pageW - 145, y: pageH - 304 },
    thickness: 0.8,
    color: muted,
  });

  const bodyCopy =
    'has scrolled smoothly past Page 1, inspected the Expense Approval Thresholds on Page 2, tested 400% Squint Mode at least once, and solemnly agrees to nod thoughtfully when anyone references Page 47 during an all-hands review.';
  const certLines = wrapTextLines(bodyCopy, regular, 11.5, 420);
  let certY = pageH - 344;
  for (const line of certLines) {
    centerText(line, regular, 11.5, certY, secondary);
    certY -= 19;
  }

  // Seal badge
  const sealX = pageW / 2;
  const sealY = 266;
  p3.drawCircle({ x: sealX, y: sealY, size: 42, color: surface, borderColor: amber, borderWidth: 2 });
  p3.drawCircle({ x: sealX, y: sealY, size: 35, borderColor: amber, borderWidth: 0.7 });
  centerText('SYNERGY', bold, 9, sealY + 6, charcoal);
  centerText('CERTIFIED', bold, 8, sealY - 6, amber);
  centerText('FY26 Q4', mono, 7.5, sealY - 19, muted);

  // Signature blocks
  const sigY = 152;
  p3.drawText('M. Vance', { x: 96, y: sigY + 14, size: 15, font: serifItalic, color: charcoal });
  p3.drawLine({ start: { x: 82, y: sigY + 6 }, end: { x: 242, y: sigY + 6 }, thickness: 0.8, color: charcoal });
  p3.drawText('Chief Vibe Compliance Officer', { x: 92, y: sigY - 9, size: 8.5, font: bold, color: secondary });

  p3.drawText('BR-2026-Q4-0042', { x: 374, y: sigY + 14, size: 11, font: mono, color: ocean });
  p3.drawLine({ start: { x: 356, y: sigY + 6 }, end: { x: 520, y: sigY + 6 }, thickness: 0.8, color: charcoal });
  p3.drawText('Verification Serial (100% Local)', { x: 368, y: sigY - 9, size: 8.5, font: bold, color: secondary });

  centerText(
    'Tip: Use Squint Studio right now to stamp APPROVED or sign this certificate and export a real PDF!',
    italic,
    9,
    102,
    muted,
  );

  drawFooter(p3, 3);

  return pdf.save();
}
