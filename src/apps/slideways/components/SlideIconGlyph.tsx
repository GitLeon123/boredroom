import React from 'react';
import {
  Award,
  BarChart3,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  Coffee,
  Compass,
  Cpu,
  Flame,
  Globe,
  Heart,
  Layers,
  Lightbulb,
  MessageSquare,
  Rocket,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  ThumbsUp,
  TrendingUp,
  Users,
  Zap,
  type LucideProps,
} from 'lucide-react';
import type { SlideIconKey } from '../types';

const ICON_MAP: Record<SlideIconKey, React.ComponentType<LucideProps>> = {
  Sparkles,
  Rocket,
  Target,
  TrendingUp,
  Zap,
  CheckCircle2,
  ShieldCheck,
  Lightbulb,
  Award,
  Users,
  Globe,
  Clock,
  Coffee,
  BarChart3,
  Cpu,
  Layers,
  Heart,
  Star,
  Flame,
  Compass,
  Briefcase,
  Calendar,
  MessageSquare,
  ThumbsUp,
};

export interface SlideIconGlyphProps {
  name?: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
}

export function SlideIconGlyph({
  name = 'Sparkles',
  size = 36,
  color,
  strokeWidth = 1.8,
}: SlideIconGlyphProps) {
  const Icon = (ICON_MAP[name as SlideIconKey] ?? Sparkles);
  return <Icon size={size} color={color} strokeWidth={strokeWidth} />;
}
