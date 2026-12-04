import type { StarterMacro } from './types';

export const STARTER_MACROS: readonly StarterMacro[] = [
  {
    id: 'exec-summary-formatter',
    name: 'Executive Summary Formatter',
    description: 'Styles the header row, formats currency columns, and adds an AutoSum total row.',
    humorNote: 'Makes any spreadsheet look 40% more board-ready in 0.2 seconds.',
    toastQuip: 'Finance will only ask three follow-up questions instead of twelve.',
    targetApp: 'cellmate',
    script: `// Format header bar & numeric columns for executive review
sheet.formatRange("A1:F1", { bold: true, bgColor: "#F3F4F6", align: "left" });
sheet.formatRange("B2:D8", { numberFormat: "currency", align: "right" });
sheet.setCell("A8", "Total");
sheet.autosumCol("B2:B7", "B8");
sheet.autosumCol("C2:C7", "C8");
sheet.formatRange("A8:F8", { bold: true, bgColor: "#ECFDF5" });
toast("Executive formatting applied", "Styled headers, currency, and totals.", "success", "Finance will only ask three follow-up questions instead of twelve.");`,
  },
  {
    id: 'highlight-over-budget',
    name: 'Highlight Over-Budget Cells',
    description: 'Scans variance and spend columns and flags cells exceeding the $1,000 threshold.',
    humorNote: 'Automatically locates the artisanal espresso line item.',
    toastQuip: "Somebody is getting a 'quick sync' invite from Procurement.",
    targetApp: 'cellmate',
    script: `// Highlight any line item exceeding $1,000
sheet.highlightAbove("C2:C12", 1000, "#FEE2E2");
sheet.highlightAbove("D2:D12", 0, "#FEF3C7");
log("Scanned budget columns C2:C12 and D2:D12 for threshold overruns.");
toast("Over-budget scan complete", "Flagged spend > $1,000 in soft rose.", "warning", "Somebody is getting a 'quick sync' invite from Procurement.");`,
  },
  {
    id: 'meeting-notes-starter',
    name: 'Meeting Notes Starter',
    description: 'Inserts a clean meeting header, agenda, decisions log, and action-item checklist into Typo.',
    humorNote: 'Guarantees at least one person looks organized on camera.',
    toastQuip: 'Could this meeting have been an email? Statistically, yes.',
    targetApp: 'typo',
    script: `// Build a crisp meeting notes structure
doc.insertMeetingTemplate("Weekly Alignment Sync", ["Alex", "Priya", "Morgan"]);
doc.insertHeading(2, "Key Decisions");
doc.insertParagraph("Document concrete decisions here — 'alignment' does not count.");
doc.insertHeading(2, "Action Items");
doc.insertChecklist([
  "Confirm Q4 launch milestones with Engineering",
  "Share updated budget workbook in Cellmate",
  "Cancel at least one recurring meeting this week"
]);
toast("Meeting template inserted", "Agenda, decisions, and checklist ready.", "success", "Could this meeting have been an email? Statistically, yes.");`,
  },
  {
    id: 'jargon-detox-cleanup',
    name: 'Jargon Detox',
    description: 'Replaces corporate buzzwords across your active Typo document with clear plain English.',
    humorNote: "Translates 'circle back' into actual human speech.",
    toastQuip: "Your readers' blood pressure just dropped 15 points.",
    targetApp: 'typo',
    script: `// Run full corporate jargon detox & clean extra whitespace
doc.jargonDetox();
doc.cleanWhitespace();
doc.appendWordCount();
toast("Jargon Detox complete", "Replaced clichés with plain English.", "success", "Your readers' blood pressure just dropped 15 points.");`,
  },
  {
    id: 'auto-triage-urgent',
    name: "Auto-Triage 'Urgent' Emails",
    description: 'Runs your ReplyAll Inbox Rules to flag passive-aggressive phrases, tag finance threads, and clear clutter.',
    humorNote: 'Because if everything is URGENT, nothing is.',
    toastQuip: 'Inbox Zero remains a myth, but Inbox Twelve is achievable.',
    targetApp: 'replyall',
    script: `// Execute active ReplyAll inbox triage rules
mail.runInboxRules();
log("Evaluated all enabled ReplyAll inbox rules.");
toast("Inbox triage finished", "Applied labels, stars, and auto-archive rules.", "success", "Inbox Zero remains a myth, but Inbox Twelve is achievable.");`,
  },
  {
    id: 'friday-victory',
    name: 'Friday Victory Celebration',
    description: 'Logs a celebratory milestone note and launches the global Boredroom confetti cannon.',
    humorNote: 'Mandatory morale booster approved by the Fun Committee.',
    toastQuip: 'Please close your laptop before someone schedules a 4:55 PM sync.',
    targetApp: 'any',
    script: `// Celebrate shipping cleanly before 5 PM
note.createNote(
  "Weekly Wins",
  "## Shipped This Week\\n\\n- Cleared inbox triage\\n- Kept Q4 budget balanced\\n- Survived Tuesday's triple-booking\\n",
  "General",
  ["wins", "friday"]
);
confetti();
toast("Friday Victory!", "Saved weekly wins note and fired confetti.", "success", "Please close your laptop before someone schedules a 4:55 PM sync.");`,
  },
  {
    id: 'overbook-focus-shield',
    name: 'Protect Deep Focus Block',
    description: 'Books a protected 2-hour Deep Focus slot in Overbook and flags agenda-less short meetings.',
    humorNote: 'Defensive calendar architecture for high-output afternoons.',
    toastQuip: 'Meetings without agendas are now legally classified as podcasts.',
    targetApp: 'overbook',
    script: `// Shield afternoon focus time on your Overbook calendar
cal.protectFocus(2);
cal.declineAgendaLess();
toast("Focus shield activated", "Reserved 2 hours of uninterrupted deep work.", "success", "Meetings without agendas are now legally classified as podcasts.");`,
  },
  {
    id: 'slideways-kpi-slide',
    name: 'Executive KPI Slide Builder',
    description: 'Appends a polished KPI showcase slide with three metric cards and presenter notes.',
    humorNote: 'Instant boardroom gravitas in 14 lines of TypeScript-powered automation.',
    toastQuip: 'Ready for someone to ask if we can make the font slightly bigger.',
    targetApp: 'slideways',
    script: `// Add a clean KPI summary slide
deck.addSlide("chart_metric", "Quarterly Highlights");
const metrics = [
  ["Velocity", "+34%", "Local-first workflow speed"],
  ["Focus Time", "18.5 hrs", "Protected weekly blocks"],
  ["Coffee ROI", "4.8x", "Espresso per deliverable"]
];
for (let i = 0; i < metrics.length; i++) {
  const m = metrics[i];
  deck.addMetric(m[0], m[1], m[2]);
}
deck.addSpeakerNote("Pause 3 seconds on the Coffee ROI metric for dramatic effect.");
toast("KPI slide generated", "Added 3 metric cards and speaker notes.", "success", "Ready for someone to ask if we can make the font slightly bigger.");`,
  },
];

export function getStarterMacroById(id: string): StarterMacro | undefined {
  return STARTER_MACROS.find((m) => m.id === id);
}
