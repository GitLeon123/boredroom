import { uid, type Slide, type SlideElement, type SlideElementKind, type SlideThemeId, type SlideTransition } from '@/core';

export const STAGE_WIDTH = 960;
export const STAGE_HEIGHT = 540;
export const MIN_EL_W = 24;
export const MIN_EL_H = 18;
export const SNAP_THRESHOLD = 6;
export const HISTORY_LIMIT = 60;

export interface SlideThemePalette {
  id: SlideThemeId;
  name: string;
  tagline: string;
  bg: string;
  surface: string;
  ink: string;
  muted: string;
  accent: string;
  border: string;
  isDark: boolean;
  fontDisplay: string;
  fontBody: string;
}

export const SLIDE_THEMES: Record<SlideThemeId, SlideThemePalette> = {
  minimal_light: {
    id: 'minimal_light',
    name: 'Minimal White',
    tagline: 'Crisp Apple Keynote clarity',
    bg: '#FFFFFF',
    surface: '#F6F6F4',
    ink: '#1D1D1F',
    muted: '#5C5B57',
    accent: '#0071E3',
    border: '#E5E5E0',
    isDark: false,
    fontDisplay: 'var(--font-display)',
    fontBody: 'var(--font-sans)',
  },
  obsidian_dark: {
    id: 'obsidian_dark',
    name: 'Obsidian Dark',
    tagline: 'High-contrast studio dark',
    bg: '#161618',
    surface: '#222226',
    ink: '#F5F5F4',
    muted: '#A1A1AA',
    accent: '#3B8BF7',
    border: '#34343B',
    isDark: true,
    fontDisplay: 'var(--font-display)',
    fontBody: 'var(--font-sans)',
  },
  warm_editorial: {
    id: 'warm_editorial',
    name: 'Editorial Paper',
    tagline: 'Warm literary serif tone',
    bg: '#FAF7F2',
    surface: '#F2ECE1',
    ink: '#26211C',
    muted: '#6E6459',
    accent: '#C97A00',
    border: '#E5DDD0',
    isDark: false,
    fontDisplay: 'var(--font-serif)',
    fontBody: 'var(--font-sans)',
  },
  sage_studio: {
    id: 'sage_studio',
    name: 'Sage Studio',
    tagline: 'Calm botanical precision',
    bg: '#F4F8F5',
    surface: '#E6F0EA',
    ink: '#172821',
    muted: '#4B6358',
    accent: '#1D9A6C',
    border: '#D1E2D8',
    isDark: false,
    fontDisplay: 'var(--font-display)',
    fontBody: 'var(--font-sans)',
  },
  midnight_keynote: {
    id: 'midnight_keynote',
    name: 'Midnight Keynote',
    tagline: 'Deep slate executive spotlight',
    bg: '#0F172A',
    surface: '#1E293B',
    ink: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#F59E0B',
    border: '#334155',
    isDark: true,
    fontDisplay: 'var(--font-display)',
    fontBody: 'var(--font-sans)',
  },
};

export const SLIDE_THEME_ORDER: readonly SlideThemeId[] = [
  'minimal_light',
  'obsidian_dark',
  'warm_editorial',
  'sage_studio',
  'midnight_keynote',
];

export const SLIDE_TRANSITIONS: readonly {
  id: SlideTransition;
  label: string;
  desc: string;
}[] = [
  { id: 'fade', label: 'Fade', desc: 'Smooth cross-dissolve' },
  { id: 'slide', label: 'Slide', desc: 'Directional push glide' },
  { id: 'zoom', label: 'Zoom', desc: 'Crisp scale reveal' },
  { id: 'dramatic_spin', label: 'Pivot!', desc: 'Iconic dramatic spin' },
];

export const SLIDE_GRADIENTS: readonly { id: string; label: string; value: string }[] = [
  {
    id: 'amber_glow',
    label: 'Warm Amber',
    value: 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 48%, #FDE68A 100%)',
  },
  {
    id: 'ocean_mist',
    label: 'Ocean Mist',
    value: 'linear-gradient(135deg, #F0F9FF 0%, #E0F2FE 55%, #DBEAFE 100%)',
  },
  {
    id: 'sage_breeze',
    label: 'Sage Breeze',
    value: 'linear-gradient(135deg, #F0FDF4 0%, #DCFCE7 50%, #D1FAE5 100%)',
  },
  {
    id: 'midnight_aurora',
    label: 'Midnight Aurora',
    value: 'linear-gradient(135deg, #0F172A 0%, #1E1B4B 52%, #0F172A 100%)',
  },
  {
    id: 'obsidian_ember',
    label: 'Obsidian Ember',
    value: 'linear-gradient(135deg, #18181B 0%, #27272A 55%, #451A03 100%)',
  },
  {
    id: 'studio_slate',
    label: 'Studio Slate',
    value: 'linear-gradient(135deg, #F8FAFC 0%, #F1F5F9 50%, #E2E8F0 100%)',
  },
];

export const FILL_SWATCHES: readonly { label: string; value: string }[] = [
  { label: 'White', value: '#FFFFFF' },
  { label: 'Paper', value: '#F6F6F4' },
  { label: 'Slate', value: '#1E293B' },
  { label: 'Obsidian', value: '#161618' },
  { label: 'Amber Soft', value: '#FEF3C7' },
  { label: 'Amber', value: '#D97706' },
  { label: 'Blue Soft', value: '#EFF6FF' },
  { label: 'Blue', value: '#0071E3' },
  { label: 'Sage Soft', value: '#ECFDF5' },
  { label: 'Sage', value: '#1D9A6C' },
  { label: 'Rose Soft', value: '#FEF2F2' },
  { label: 'Rose', value: '#DC2626' },
  { label: 'Indigo Soft', value: '#EEF2FF' },
  { label: 'Indigo', value: '#4F46E5' },
];

export const TEXT_SWATCHES: readonly { label: string; value: string }[] = [
  { label: 'Ink', value: '#1D1D1F' },
  { label: 'White', value: '#FFFFFF' },
  { label: 'Muted', value: '#5C5B57' },
  { label: 'Silver', value: '#A1A1AA' },
  { label: 'Amber', value: '#D97706' },
  { label: 'Ocean', value: '#0071E3' },
  { label: 'Sage', value: '#1D9A6C' },
  { label: 'Indigo', value: '#4F46E5' },
  { label: 'Crimson', value: '#DC2626' },
  { label: 'Rose', value: '#BE185D' },
];

export const ACCENT_SWATCHES: readonly { label: string; value: string }[] = [
  { label: 'Amber', value: '#D97706' },
  { label: 'Ocean', value: '#0071E3' },
  { label: 'Sage', value: '#1D9A6C' },
  { label: 'Indigo', value: '#4F46E5' },
  { label: 'Sky', value: '#0284C7' },
  { label: 'Rose', value: '#BE185D' },
  { label: 'Crimson', value: '#DC2626' },
  { label: 'Charcoal', value: '#3F3F46' },
];

export const CHART_PALETTE: readonly string[] = [
  '#D97706',
  '#0071E3',
  '#1D9A6C',
  '#4F46E5',
  '#BE185D',
  '#0284C7',
  '#CA8A04',
  '#DC2626',
];

export const SLIDE_ICON_KEYS = [
  'Sparkles',
  'Rocket',
  'Target',
  'TrendingUp',
  'Zap',
  'CheckCircle2',
  'ShieldCheck',
  'Lightbulb',
  'Award',
  'Users',
  'Globe',
  'Clock',
  'Coffee',
  'BarChart3',
  'Cpu',
  'Layers',
  'Heart',
  'Star',
  'Flame',
  'Compass',
  'Briefcase',
  'Calendar',
  'MessageSquare',
  'ThumbsUp',
] as const;

export type SlideIconKey = (typeof SLIDE_ICON_KEYS)[number];

export interface SlideLayoutPreset {
  id: Slide['layout'];
  label: string;
  desc: string;
}

export const SLIDE_LAYOUTS: readonly SlideLayoutPreset[] = [
  { id: 'title', label: 'Title Slide', desc: 'Hero title & subtitle' },
  { id: 'title_body', label: 'Title & Body', desc: 'Header with bullet list' },
  { id: 'two_column', label: 'Two Column', desc: 'Side-by-side comparison cards' },
  { id: 'section', label: 'Section Header', desc: 'Bold chapter divider' },
  { id: 'big_number', label: 'Big Number', desc: 'Spotlight KPI stat' },
  { id: 'quote', label: 'Quote', desc: 'Centered pull quote' },
  { id: 'chart_metric', label: 'Chart & Metric', desc: 'Live chart with KPI callout' },
  { id: 'blank', label: 'Blank Canvas', desc: 'Empty 16:9 stage' },
];

export type ResizeHandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export type ZoomMode = 'fit' | 0.5 | 0.75 | 1 | 1.5;

export interface SmartGuide {
  axis: 'x' | 'y';
  position: number;
  start: number;
  end: number;
  kind: 'center' | 'edge' | 'spacing';
}

export interface DistancePill {
  axis: 'x' | 'y';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  distance: number;
}

export interface MarqueeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type AlignOp =
  | 'left'
  | 'center-h'
  | 'right'
  | 'top'
  | 'middle-v'
  | 'bottom'
  | 'distribute-h'
  | 'distribute-v';

export function getElementKindLabel(kind: SlideElementKind): string {
  switch (kind) {
    case 'heading':
      return 'Heading';
    case 'text':
      return 'Text';
    case 'bullet_list':
      return 'Bullet List';
    case 'rounded_card':
      return 'Card';
    case 'pill_badge':
      return 'Badge';
    case 'circle':
      return 'Circle';
    case 'arrow':
      return 'Arrow';
    case 'line':
      return 'Line';
    case 'metric_card':
      return 'Metric Card';
    case 'table':
      return 'Table';
    case 'chart':
      return 'Chart';
    case 'image':
      return 'Image';
    case 'code':
      return 'Code';
    case 'icon':
      return 'Icon';
  }
}

export function createSlideFromLayout(layout: Slide['layout'], themeId: SlideThemeId = 'minimal_light'): Slide {
  const palette = SLIDE_THEMES[themeId] ?? SLIDE_THEMES.minimal_light;
  const accent = palette.accent;
  const id = uid('slide');

  switch (layout) {
    case 'title':
      return {
        id,
        layout,
        speakerNotes: '',
        elements: [
          {
            id: uid('el'),
            kind: 'pill_badge',
            x: 390,
            y: 124,
            w: 180,
            h: 32,
            rotation: 0,
            content: 'PRESENTATION',
            fillColor: palette.isDark ? '#27272A' : '#FEF3C7',
            textColor: accent,
            fontSize: 12,
            align: 'center',
            bold: true,
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'heading',
            x: 80,
            y: 178,
            w: 800,
            h: 96,
            rotation: 0,
            content: '',
            fontSize: 50,
            align: 'center',
            bold: true,
            opacity: 100,
            placeholder: 'Click to add title',
          },
          {
            id: uid('el'),
            kind: 'text',
            x: 160,
            y: 288,
            w: 640,
            h: 58,
            rotation: 0,
            content: '',
            fontSize: 21,
            align: 'center',
            opacity: 80,
            placeholder: 'Click to add subtitle',
          },
        ],
      };

    case 'title_body':
      return {
        id,
        layout,
        speakerNotes: '',
        elements: [
          {
            id: uid('el'),
            kind: 'heading',
            x: 64,
            y: 48,
            w: 832,
            h: 64,
            rotation: 0,
            content: '',
            fontSize: 36,
            align: 'left',
            bold: true,
            opacity: 100,
            placeholder: 'Slide heading',
          },
          {
            id: uid('el'),
            kind: 'bullet_list',
            x: 64,
            y: 132,
            w: 832,
            h: 340,
            rotation: 0,
            content: 'First key takeaway\nSupporting data point or milestone\nClear next step for the team',
            fontSize: 22,
            align: 'left',
            opacity: 96,
          },
        ],
      };

    case 'two_column':
      return {
        id,
        layout,
        speakerNotes: '',
        elements: [
          {
            id: uid('el'),
            kind: 'heading',
            x: 64,
            y: 48,
            w: 832,
            h: 60,
            rotation: 0,
            content: 'Comparison & Trade-offs',
            fontSize: 34,
            align: 'left',
            bold: true,
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'rounded_card',
            x: 64,
            y: 132,
            w: 400,
            h: 348,
            rotation: 0,
            fillColor: palette.surface,
            borderRadius: 16,
            shadow: 'sm',
            content: 'COLUMN ONE\n\n• Primary strength\n• Fast local iteration\n• Clear ownership',
            fontSize: 19,
            align: 'left',
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'rounded_card',
            x: 496,
            y: 132,
            w: 400,
            h: 348,
            rotation: 0,
            fillColor: palette.surface,
            borderRadius: 16,
            shadow: 'sm',
            content: 'COLUMN TWO\n\n• Key consideration\n• Migration path\n• Expected impact',
            fontSize: 19,
            align: 'left',
            opacity: 100,
          },
        ],
      };

    case 'section':
      return {
        id,
        layout,
        speakerNotes: '',
        elements: [
          {
            id: uid('el'),
            kind: 'pill_badge',
            x: 80,
            y: 170,
            w: 148,
            h: 32,
            rotation: 0,
            content: 'SECTION 01',
            fillColor: accent,
            textColor: '#FFFFFF',
            fontSize: 12,
            align: 'center',
            bold: true,
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'heading',
            x: 80,
            y: 218,
            w: 800,
            h: 96,
            rotation: 0,
            content: '',
            fontSize: 48,
            align: 'left',
            bold: true,
            opacity: 100,
            placeholder: 'Section title',
          },
          {
            id: uid('el'),
            kind: 'line',
            x: 80,
            y: 332,
            w: 180,
            h: 16,
            rotation: 0,
            content: '',
            strokeColor: accent,
            strokeWidth: 4,
            fontSize: 14,
            align: 'left',
            opacity: 100,
          },
        ],
      };

    case 'big_number':
      return {
        id,
        layout,
        speakerNotes: '',
        elements: [
          {
            id: uid('el'),
            kind: 'heading',
            x: 120,
            y: 128,
            w: 720,
            h: 150,
            rotation: 0,
            content: '98.4%',
            textColor: accent,
            fontSize: 96,
            align: 'center',
            bold: true,
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'text',
            x: 170,
            y: 298,
            w: 620,
            h: 82,
            rotation: 0,
            content: 'Describe why this metric matters and how it trends quarter-over-quarter.',
            fontSize: 22,
            align: 'center',
            opacity: 84,
          },
        ],
      };

    case 'quote':
      return {
        id,
        layout,
        speakerNotes: '',
        elements: [
          {
            id: uid('el'),
            kind: 'heading',
            x: 96,
            y: 150,
            w: 768,
            h: 176,
            rotation: 0,
            content: '"Simplicity is about subtracting the obvious and adding the meaningful."',
            fontSize: 38,
            align: 'center',
            italic: true,
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'text',
            x: 200,
            y: 350,
            w: 560,
            h: 44,
            rotation: 0,
            content: '— Attribution or Speaker Name',
            fontSize: 19,
            align: 'center',
            opacity: 72,
          },
        ],
      };

    case 'chart_metric':
      return {
        id,
        layout,
        speakerNotes: '',
        elements: [
          {
            id: uid('el'),
            kind: 'heading',
            x: 56,
            y: 42,
            w: 848,
            h: 56,
            rotation: 0,
            content: 'Quarterly Performance Snapshot',
            fontSize: 32,
            align: 'left',
            bold: true,
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'chart',
            x: 56,
            y: 118,
            w: 560,
            h: 368,
            rotation: 0,
            content: '',
            borderRadius: 14,
            shadow: 'sm',
            fontSize: 14,
            align: 'left',
            opacity: 100,
            chartConfig: {
              kind: 'bar',
              title: 'Quarterly Velocity',
              data: [
                { label: 'Q1', value: 42, color: CHART_PALETTE[0] },
                { label: 'Q2', value: 58, color: CHART_PALETTE[1] },
                { label: 'Q3', value: 74, color: CHART_PALETTE[2] },
                { label: 'Q4', value: 96, color: CHART_PALETTE[3] },
              ],
            },
          },
          {
            id: uid('el'),
            kind: 'metric_card',
            x: 644,
            y: 118,
            w: 260,
            h: 172,
            rotation: 0,
            fillColor: palette.surface,
            borderRadius: 14,
            shadow: 'sm',
            content: '+38%\nFocus time reclaimed across teams',
            fontSize: 40,
            align: 'left',
            bold: true,
            opacity: 100,
          },
          {
            id: uid('el'),
            kind: 'metric_card',
            x: 644,
            y: 314,
            w: 260,
            h: 172,
            rotation: 0,
            fillColor: palette.surface,
            borderRadius: 14,
            shadow: 'sm',
            content: '0 ms\nCloud spinner wait time',
            fontSize: 40,
            align: 'left',
            bold: true,
            opacity: 100,
          },
        ],
      };

    case 'blank':
    default:
      return {
        id,
        layout: 'blank',
        speakerNotes: '',
        elements: [],
      };
  }
}

export function createDefaultElement(
  kind: SlideElementKind,
  palette: SlideThemePalette,
  overrides?: Partial<SlideElement>,
): SlideElement {
  const accent = palette.accent;
  const base: SlideElement = {
    id: uid('el'),
    kind,
    x: 180,
    y: 150,
    w: 320,
    h: 96,
    rotation: 0,
    content: '',
    fontSize: 20,
    align: 'left',
    opacity: 100,
    buildOrder: 0,
  };

  let specific: Partial<SlideElement>;
  switch (kind) {
    case 'heading':
      specific = {
        x: 120,
        y: 120,
        w: 720,
        h: 72,
        content: 'New Heading',
        fontSize: 40,
        bold: true,
        placeholder: 'Heading',
      };
      break;
    case 'text':
      specific = {
        x: 140,
        y: 200,
        w: 440,
        h: 88,
        content: 'Double-click to edit text',
        fontSize: 20,
        placeholder: 'Add text…',
      };
      break;
    case 'bullet_list':
      specific = {
        x: 120,
        y: 150,
        w: 520,
        h: 220,
        content: 'Key point one\nKey point two\nKey point three',
        fontSize: 21,
      };
      break;
    case 'rounded_card':
      specific = {
        x: 240,
        y: 150,
        w: 360,
        h: 210,
        content: 'Card Title\n\nAdd supporting notes or callout copy here.',
        fillColor: palette.surface,
        borderRadius: 16,
        shadow: 'sm',
        fontSize: 18,
      };
      break;
    case 'pill_badge':
      specific = {
        x: 380,
        y: 240,
        w: 180,
        h: 36,
        content: 'HIGHLIGHT',
        fillColor: accent,
        textColor: '#FFFFFF',
        fontSize: 13,
        align: 'center',
        bold: true,
        borderRadius: 999,
      };
      break;
    case 'circle':
      specific = {
        x: 400,
        y: 190,
        w: 150,
        h: 150,
        content: '',
        fillColor: accent,
        textColor: '#FFFFFF',
        fontSize: 18,
        align: 'center',
        bold: true,
        shadow: 'sm',
      };
      break;
    case 'arrow':
      specific = {
        x: 340,
        y: 252,
        w: 240,
        h: 36,
        content: '',
        strokeColor: accent,
        strokeWidth: 4,
      };
      break;
    case 'line':
      specific = {
        x: 280,
        y: 260,
        w: 360,
        h: 20,
        content: '',
        strokeColor: accent,
        strokeWidth: 3,
      };
      break;
    case 'metric_card':
      specific = {
        x: 310,
        y: 170,
        w: 280,
        h: 180,
        content: '4.9×\nFaster workflow execution',
        fillColor: palette.surface,
        borderRadius: 16,
        shadow: 'sm',
        fontSize: 42,
        bold: true,
      };
      break;
    case 'table':
      specific = {
        x: 140,
        y: 140,
        w: 660,
        h: 220,
        content: '',
        fontSize: 15,
        borderRadius: 10,
        tableRows: [
          ['Metric', 'Q3 Actual', 'Q4 Target'],
          ['Focus Hours', '18 hrs/wk', '24 hrs/wk'],
          ['Latency', '42 ms', '< 16 ms'],
          ['Adoption', '74%', '95%'],
        ],
      };
      break;
    case 'chart':
      specific = {
        x: 180,
        y: 100,
        w: 580,
        h: 340,
        content: '',
        borderRadius: 14,
        shadow: 'sm',
        fontSize: 14,
        chartConfig: {
          kind: 'bar',
          title: 'Quarterly Growth',
          data: [
            { label: 'Q1', value: 36, color: CHART_PALETTE[0] },
            { label: 'Q2', value: 54, color: CHART_PALETTE[1] },
            { label: 'Q3', value: 78, color: CHART_PALETTE[2] },
            { label: 'Q4', value: 94, color: CHART_PALETTE[3] },
          ],
        },
      };
      break;
    case 'image':
      specific = {
        x: 220,
        y: 110,
        w: 480,
        h: 300,
        content: 'Slide image',
        borderRadius: 12,
        shadow: 'sm',
      };
      break;
    case 'code':
      specific = {
        x: 160,
        y: 130,
        w: 620,
        h: 270,
        content: `// Local-first presentation engine\nexport function deliverPitch(slides: number) {\n  const speed = "60 FPS";\n  return \`Shipped \${slides} slides at \${speed}\`;\n}`,
        codeLang: 'typescript',
        fontSize: 15,
        borderRadius: 12,
        shadow: 'md',
      };
      break;
    case 'icon':
      specific = {
        x: 424,
        y: 214,
        w: 112,
        h: 112,
        content: '',
        iconName: 'Sparkles',
        fillColor: palette.isDark ? '#27272A' : '#FEF3C7',
        textColor: accent,
        borderRadius: 24,
        shadow: 'sm',
      };
      break;
  }

  return {
    ...base,
    ...specific,
    ...overrides,
  };
}
