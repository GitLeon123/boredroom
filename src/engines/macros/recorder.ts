import type { MacroAction } from './types';

export class MacroRecorder {
  private recording = false;
  private steps: MacroAction[] = [];

  start(): void {
    this.recording = true;
  }

  stop(): void {
    this.recording = false;
  }

  isRecording(): boolean {
    return this.recording;
  }

  record(action: MacroAction): boolean {
    if (!this.recording) return false;
    this.steps.push({
      ...action,
      ...(action.payload ? { payload: { ...action.payload } } : {}),
    });
    return true;
  }

  undoLast(): MacroAction | undefined {
    return this.steps.pop();
  }

  clear(): void {
    this.steps = [];
  }

  getActions(): MacroAction[] {
    return this.steps.map((s) => ({ ...s }));
  }

  get stepCount(): number {
    return this.steps.length;
  }

  /**
   * Emits a clean, human-readable, runnable JS macro script that reproduces
   * all recorded actions when passed to `runMacroScript()`.
   */
  toScript(commentHeader = '// Recorded Boredroom Macro'): string {
    const lines: string[] = [commentHeader];
    for (const act of this.steps) {
      lines.push(serializeActionToJsLine(act));
    }
    return lines.join('\n');
  }
}

function serializeActionToJsLine(act: MacroAction): string {
  const p = (act.payload ?? act) as Record<string, unknown>;
  const j = (v: unknown) => JSON.stringify(v);

  switch (act.type) {
    // Cellmate
    case 'cellmate.setCell':
      return `sheet.setCell(${j(p.cell)}, ${j(p.value)});`;
    case 'cellmate.setFormula':
      return `sheet.setFormula(${j(p.cell)}, ${j(p.formula)});`;
    case 'cellmate.formatRange': {
      const style: Record<string, unknown> = {};
      for (const k of ['bold', 'italic', 'align', 'bgColor', 'textColor', 'numberFormat']) {
        if (p[k] !== undefined) style[k] = p[k];
      }
      return `sheet.formatRange(${j(p.range)}, ${j(style)});`;
    }
    case 'cellmate.sortRange':
      return `sheet.sortRange(${j(p.range)}, ${j(p.column ?? 0)}, ${j(p.ascending ?? true)});`;
    case 'cellmate.fillDown':
      return `sheet.fillDown(${j(p.range)});`;
    case 'cellmate.autosumRow':
      return p.targetCell
        ? `sheet.autosumRow(${j(p.range)}, ${j(p.targetCell)});`
        : `sheet.autosumRow(${j(p.range)});`;
    case 'cellmate.autosumCol':
      return p.targetCell
        ? `sheet.autosumCol(${j(p.range)}, ${j(p.targetCell)});`
        : `sheet.autosumCol(${j(p.range)});`;
    case 'cellmate.highlightAbove':
      return `sheet.highlightAbove(${j(p.range)}, ${j(p.threshold)}, ${j(p.bgColor ?? '#FEE2E2')});`;
    case 'cellmate.insertRow':
      return `sheet.insertRow(${j(p.index)});`;
    case 'cellmate.insertCol':
      return `sheet.insertCol(${j(p.index)});`;

    // Typo
    case 'typo.insertHeading':
      return `doc.insertHeading(${j(p.level ?? 2)}, ${j(p.text ?? '')});`;
    case 'typo.insertParagraph':
      return `doc.insertParagraph(${j(p.text ?? '')});`;
    case 'typo.insertChecklist':
      return `doc.insertChecklist(${j(p.items ?? [])});`;
    case 'typo.insertMeetingTemplate':
      return `doc.insertMeetingTemplate(${j(p.title ?? 'Sync Notes')}, ${j(p.attendees ?? [])});`;
    case 'typo.replaceText':
      return `doc.replaceText(${j(p.find ?? '')}, ${j(p.replace ?? '')}, ${j(Boolean(p.caseSensitive))});`;
    case 'typo.cleanWhitespace':
      return `doc.cleanWhitespace();`;
    case 'typo.appendWordCount':
      return `doc.appendWordCount();`;

    // Slideways
    case 'slideways.addSlide':
      return `deck.addSlide(${j(p.layout ?? 'title_body')}, ${j(p.title ?? '')});`;
    case 'slideways.setTitle':
      return `deck.setTitle(${j(p.text ?? '')});`;
    case 'slideways.addMetric':
      return `deck.addMetric(${j(p.label ?? '')}, ${j(p.value ?? '')}, ${j(p.detail ?? '')});`;
    case 'slideways.setTheme':
      return `deck.setTheme(${j(p.theme ?? 'minimal_light')});`;
    case 'slideways.addSpeakerNote':
      return `deck.addSpeakerNote(${j(p.note ?? '')});`;

    // ReplyAll
    case 'replyall.addLabel':
      return `mail.addLabel(${j(p.threadId ?? '')}, ${j(p.label ?? '')});`;
    case 'replyall.star':
      return `mail.star(${j(p.threadId ?? '')}, ${j(p.starred ?? true)});`;
    case 'replyall.archive':
      return `mail.archive(${j(p.threadId ?? '')});`;
    case 'replyall.markRead':
      return `mail.markRead(${j(p.threadId ?? '')}, ${j(p.read ?? true)});`;
    case 'replyall.snooze':
      return `mail.snooze(${j(p.threadId ?? '')}, ${j(p.until ?? '')});`;
    case 'replyall.mute':
      return `mail.mute(${j(p.threadId ?? '')}, ${j(p.muted ?? true)});`;
    case 'replyall.runInboxRules':
      return `mail.runInboxRules();`;

    // Overbook
    case 'overbook.createEvent':
      return `cal.createEvent(${j(p)});`;
    case 'overbook.protectFocus':
      return `cal.protectFocus(${j(p.hours ?? 2)});`;
    case 'overbook.declineAgendaLess':
      return `cal.declineAgendaLess();`;

    // Napkin
    case 'napkin.createNote':
      return `note.createNote(${j(p.title ?? 'Untitled')}, ${j(p.markdown ?? '')}, ${j(p.notebook ?? 'General')}, ${j(p.tags ?? [])});`;
    case 'napkin.appendNote':
      return `note.appendNote(${j(p.markdown ?? '')});`;
    case 'napkin.addTag':
      return `note.addTag(${j(p.tag ?? '')});`;
    case 'napkin.createDailyNote':
      return `note.createDailyNote();`;

    // Global
    case 'global.confetti':
      return `confetti();`;
    case 'global.toast':
      return `toast(${j(p.title ?? '')}, ${j(p.detail ?? '')}, ${j(p.level ?? 'success')}, ${j(p.quip ?? '')});`;
    case 'global.createDoc':
      return `createDoc(${j(p.title ?? 'Untitled')}, ${j(p.text ?? '')});`;
    case 'global.createSheetCsv':
      return `createSheetCsv(${j(p.title ?? 'Data')}, ${j(p.csv ?? '')});`;

    default:
      return `log(${j(`Unknown action: ${act.type}`)});`;
  }
}
