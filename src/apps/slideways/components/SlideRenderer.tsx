import React from 'react';
import type { Slide, SlideThemeId } from '@/core';
import { SLIDE_THEMES, STAGE_HEIGHT, STAGE_WIDTH } from '../types';
import { SlideElementView } from './SlideElementView';

export function getSlideBackgroundStyle(slide: Slide, themeId: SlideThemeId): React.CSSProperties {
  const palette = SLIDE_THEMES[themeId] ?? SLIDE_THEMES.minimal_light;
  if (!slide.background || slide.background.type === 'theme') {
    return { background: palette.bg };
  }
  if (slide.background.type === 'solid' && slide.background.value) {
    return { background: slide.background.value };
  }
  if (slide.background.type === 'gradient' && slide.background.value) {
    return { background: slide.background.value };
  }
  if (slide.background.type === 'image' && slide.background.value) {
    return {
      backgroundImage: `url("${slide.background.value}")`,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
    };
  }
  return { background: palette.bg };
}

export interface SlideRendererProps {
  slide: Slide;
  theme: SlideThemeId;
  slideIndex?: number;
  totalSlides?: number;
  /** In Presenter Mode, elements with buildOrder > buildStep are hidden */
  buildStep?: number;
  showPageNumber?: boolean;
  interactive?: boolean;
}

export function SlideRenderer({
  slide,
  theme,
  slideIndex,
  totalSlides,
  buildStep,
  showPageNumber = true,
  interactive = false,
}: SlideRendererProps) {
  const palette = SLIDE_THEMES[theme] ?? SLIDE_THEMES.minimal_light;
  const accent = slide.accentOverride || palette.accent;
  const bgStyle = getSlideBackgroundStyle(slide, theme);

  return (
    <div
      className="sw-slide-surface"
      style={{
        width: STAGE_WIDTH,
        height: STAGE_HEIGHT,
        ...bgStyle,
        color: palette.ink,
      }}
    >
      {slide.elements.map((el) => {
        const order = el.buildOrder ?? 0;
        const hiddenByBuild = buildStep !== undefined && order > buildStep;
        const revealedByBuild = buildStep !== undefined && order > 0 && order === buildStep;

        return (
          <div
            key={el.id}
            className={`sw-static-el ${hiddenByBuild ? 'is-build-hidden' : ''} ${revealedByBuild ? 'is-build-reveal' : ''}`}
            style={{
              left: el.x,
              top: el.y,
              width: el.w,
              height: el.h,
              opacity: hiddenByBuild ? 0 : (el.opacity ?? 100) / 100,
              transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
            }}
          >
            <SlideElementView
              element={el}
              palette={palette}
              accent={accent}
              interactive={interactive}
            />
          </div>
        );
      })}

      {showPageNumber && slideIndex !== undefined && totalSlides !== undefined && (
        <div className="sw-slide-page-num br-tabular" style={{ color: palette.muted }}>
          {slideIndex + 1} / {totalSlides}
        </div>
      )}
    </div>
  );
}

export interface SlideThumbnailProps {
  slide: Slide;
  theme: SlideThemeId;
  width: number;
  slideIndex?: number;
  totalSlides?: number;
}

/**
 * Strictly React.memo-ized 16:9 slide preview.
 * Since transient drag/resize/rotate state stays local inside SlideStage until pointerup,
 * filmstrip thumbnails NEVER thrash at 60Hz while editing!
 */
export const SlideThumbnail = React.memo(function SlideThumbnail({
  slide,
  theme,
  width,
  slideIndex,
  totalSlides,
}: SlideThumbnailProps) {
  const scale = width / STAGE_WIDTH;
  const height = Math.round(STAGE_HEIGHT * scale);

  return (
    <div
      className="sw-thumb-frame"
      style={{ width, height }}
    >
      <div
        className="sw-thumb-scaler"
        style={{
          width: STAGE_WIDTH,
          height: STAGE_HEIGHT,
          transform: `scale(${scale})`,
        }}
      >
        <SlideRenderer
          slide={slide}
          theme={theme}
          slideIndex={slideIndex}
          totalSlides={totalSlides}
          showPageNumber={false}
          interactive={false}
        />
      </div>
    </div>
  );
});
