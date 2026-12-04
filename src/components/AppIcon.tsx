import React from 'react';
import {
  Calendar,
  ClipboardList,
  FileSearch,
  FileText,
  FolderArchive,
  Mail,
  Presentation,
  StickyNote,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import type { AppId } from '@/core';

const APP_ICON_MAP: Record<AppId, LucideIcon> = {
  typo: FileText,
  cellmate: Table2,
  slideways: Presentation,
  replyall: Mail,
  overbook: Calendar,
  napkin: StickyNote,
  redtape: ClipboardList,
  hoard: FolderArchive,
  squint: FileSearch,
};

const TILE_ICON_PX: Record<'xs' | 'sm' | 'md' | 'lg', number> = {
  xs: 13,
  sm: 15,
  md: 18,
  lg: 22,
};

export interface AppIconProps {
  app: AppId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  bare?: boolean;
  className?: string;
}

export function AppIcon({ app, size = 'sm', bare = false, className = '' }: AppIconProps) {
  const Icon = APP_ICON_MAP[app];
  const px = TILE_ICON_PX[size];

  if (bare) {
    return (
      <Icon
        size={px}
        strokeWidth={1.85}
        style={{ color: `var(--app-${app})` }}
        className={className}
        aria-hidden="true"
      />
    );
  }

  return (
    <span
      className={`br-app-icon-tile ${className}`.trim()}
      data-size={size}
      style={{ '--tile-accent': `var(--app-${app})` } as React.CSSProperties}
      aria-hidden="true"
    >
      <Icon size={px} strokeWidth={1.85} />
    </span>
  );
}

export function BrandMark({ size = 26, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={`br-brand-mark ${className}`.trim()}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="8" fill="#1D1D1F" />
      <rect x="6.5" y="6.5" width="7.5" height="7.5" rx="2.1" fill="#FFFFFF" />
      <rect x="18" y="6.5" width="7.5" height="7.5" rx="2.1" fill="#FFFFFF" fillOpacity="0.56" />
      <rect x="6.5" y="18" width="7.5" height="7.5" rx="2.1" fill="#FFFFFF" fillOpacity="0.56" />
      <rect x="18" y="18" width="7.5" height="7.5" rx="2.1" fill="var(--accent)" />
    </svg>
  );
}
