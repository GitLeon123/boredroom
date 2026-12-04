import type { AppId } from '@/core/apps';
import type { EmailThread, MailRule } from '@/core/models';

export interface MacroAction {
  type: string;
  app?: AppId | 'any';
  payload?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface StarterMacro {
  id: string;
  name: string;
  description: string;
  humorNote: string;
  toastQuip: string;
  targetApp: AppId | 'any';
  script: string;
}

export interface MacroRunContext {
  app?: AppId;
  vars?: Record<string, unknown>;
  maxSteps?: number;
}

export interface MacroRunError {
  message: string;
  quip: string;
  kind?: 'syntax' | 'runtime' | 'stepBudget' | 'security';
}

export interface MacroRunResult {
  ok: boolean;
  actions: MacroAction[];
  trace: string[];
  error?: MacroRunError;
  stepsExecuted: number;
}

export interface InboxRuleEvaluationResult {
  updatedThreads: EmailThread[];
  actions: MacroAction[];
  matchedThreadIds: string[];
  matchedCount: number;
  ruleMatchCounts: Record<string, number>;
}

export type { EmailThread, MailRule };
