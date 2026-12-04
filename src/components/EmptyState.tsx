import React from 'react';
import { getEmptyStateCopy, type AppId } from '@/core';
import { useSettings } from '@/storage';
import { AppIcon } from './AppIcon';

export interface EmptyStateProps {
  app?: AppId;
  title?: string;
  subtitle?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
}

export function EmptyState({ app, title, subtitle, icon, actions }: EmptyStateProps) {
  const { settings } = useSettings();
  const appCopy = app ? getEmptyStateCopy(app, settings.humor) : null;
  const resolvedTitle = title ?? appCopy?.title ?? 'Nothing here yet';
  const resolvedSubtitle = subtitle ?? appCopy?.subtitle ?? '';

  return (
    <div className="br-empty-state">
      {icon ?? (app ? <AppIcon app={app} size="lg" /> : null)}
      <div className="br-empty-title">{resolvedTitle}</div>
      {resolvedSubtitle && <div className="br-empty-subtitle">{resolvedSubtitle}</div>}
      {actions && <div className="br-empty-actions">{actions}</div>}
    </div>
  );
}
