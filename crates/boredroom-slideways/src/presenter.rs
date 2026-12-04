use leptos::ev;
use leptos::prelude::*;
use std::time::Duration;

use crate::model::{format_elapsed, RichSlideDeck, SlideTransition};
use crate::render::SlideCanvasView;

/// Full-screen Apple Keynote Presenter Mode with transitions, keyboard navigation,
/// live elapsed presentation timer, toggleable red laser pointer, progress bar,
/// and collapsible Speaker Notes HUD with next-slide preview.
#[component]
pub fn PresenterOverlay(
    deck: RwSignal<RichSlideDeck>,
    initial_index: usize,
    on_close: Callback<()>,
) -> impl IntoView {
    let slide_idx = RwSignal::new(initial_index);
    let nav_dir = RwSignal::new(1i8);
    let anim_nonce = RwSignal::new(0u64);
    let elapsed_secs = RwSignal::new(0u64);
    let timer_paused = RwSignal::new(false);
    let laser_on = RwSignal::new(false);
    let laser_pos = RwSignal::new(Option::<(f64, f64)>::None);
    let notes_open = RwSignal::new(false);

    if let Ok(handle) = set_interval_with_handle(
        move || {
            if !timer_paused.get_untracked() {
                elapsed_secs.update(|s| *s += 1);
            }
        },
        Duration::from_secs(1),
    ) {
        on_cleanup(move || handle.clear());
    }

    let go_delta = move |delta: isize| {
        let len = deck.with_untracked(|d| d.slides.len());
        if len == 0 {
            return;
        }
        let cur = slide_idx.get_untracked() as isize;
        let next = (cur + delta).clamp(0, (len - 1) as isize) as usize;
        if next != cur as usize {
            nav_dir.set(if delta >= 0 { 1 } else { -1 });
            slide_idx.set(next);
            anim_nonce.update(|n| *n += 1);
        }
    };

    let kb_handle = window_event_listener(ev::keydown, move |e: web_sys::KeyboardEvent| {
        match e.key().as_str() {
            "ArrowRight" | " " | "PageDown" | "Enter" => {
                e.prevent_default();
                e.stop_propagation();
                go_delta(1);
            }
            "ArrowLeft" | "PageUp" | "Backspace" => {
                e.prevent_default();
                e.stop_propagation();
                go_delta(-1);
            }
            "Home" => {
                e.prevent_default();
                nav_dir.set(-1);
                slide_idx.set(0);
                anim_nonce.update(|n| *n += 1);
            }
            "End" => {
                e.prevent_default();
                let last = deck.with_untracked(|d| d.slides.len().saturating_sub(1));
                nav_dir.set(1);
                slide_idx.set(last);
                anim_nonce.update(|n| *n += 1);
            }
            "l" | "L" => {
                e.prevent_default();
                laser_on.update(|v| *v = !*v);
            }
            "n" | "N" => {
                e.prevent_default();
                notes_open.update(|v| *v = !*v);
            }
            "Escape" => {
                e.prevent_default();
                e.stop_propagation();
                on_close.run(());
            }
            _ => {}
        }
    });

    on_cleanup(move || {
        kb_handle.remove();
    });

    let on_pointer_move = move |e: web_sys::PointerEvent| {
        laser_pos.set(Some((e.client_x() as f64, e.client_y() as f64)));
    };

    view! {
        <div
            class=move || if laser_on.get() { "sw-presenter sw-laser-cursor" } else { "sw-presenter" }
            on:pointermove=on_pointer_move
        >
            <div class="sw-presenter-stage-wrap">
                {move || {
                    let d = deck.get();
                    let total = d.slides.len().max(1);
                    let idx = slide_idx.get().min(total - 1);
                    let slide = d.slides.get(idx).cloned().unwrap_or_default();
                    let nonce = anim_nonce.get();
                    let dir = nav_dir.get();
                    let anim_class = match d.transition {
                        SlideTransition::Fade => "sw-presenter-frame sw-tr-fade",
                        SlideTransition::Slide => {
                            if dir >= 0 {
                                "sw-presenter-frame sw-tr-slide-next"
                            } else {
                                "sw-presenter-frame sw-tr-slide-prev"
                            }
                        }
                        SlideTransition::Zoom => "sw-presenter-frame sw-tr-zoom",
                        SlideTransition::DramaticSpin => "sw-presenter-frame sw-tr-spin",
                    };
                    view! {
                        <div class=anim_class data-anim=nonce>
                            <SlideCanvasView
                                slide=slide
                                theme=d.theme
                                show_number=true
                                show_placeholders=false
                                slide_number=idx + 1
                                total_slides=total
                            />
                        </div>
                    }
                }}
            </div>

            // Red Laser Pointer overlay
            {move || {
                if !laser_on.get() {
                    return None;
                }
                let (x, y) = laser_pos.get()?;
                Some(view! {
                    <div
                        class="sw-laser-dot"
                        style=format!("left:{x:.1}px;top:{y:.1}px;")
                    ></div>
                })
            }}

            // Speaker Notes HUD (collapsible)
            {move || {
                if !notes_open.get() {
                    return None;
                }
                let d = deck.get();
                let total = d.slides.len().max(1);
                let idx = slide_idx.get().min(total - 1);
                let cur_notes = d
                    .slides
                    .get(idx)
                    .map(|s| s.speaker_notes.clone())
                    .unwrap_or_default();
                let next_title = d
                    .slides
                    .get(idx + 1)
                    .map(|s| s.display_title())
                    .unwrap_or_else(|| "End of presentation".into());
                Some(view! {
                    <div class="sw-presenter-notes">
                        <div class="sw-presenter-notes-head">
                            <span>"Speaker Notes"</span>
                            <button
                                class="sw-hud-mini-btn"
                                title="Close speaker notes"
                                on:click=move |_| notes_open.set(false)
                            >
                                "×"
                            </button>
                        </div>
                        <p class="sw-presenter-notes-body">
                            {if cur_notes.trim().is_empty() {
                                "No speaker notes for this slide.".to_string()
                            } else {
                                cur_notes
                            }}
                        </p>
                        <div class="sw-presenter-next">
                            <span class="sw-presenter-next-lbl">"Up Next"</span>
                            <span>{next_title}</span>
                        </div>
                    </div>
                })
            }}

            // Slide Progress Hairline
            <div class="sw-presenter-progress">
                <div
                    class="sw-presenter-progress-fill"
                    style=move || {
                        let total = deck.with(|d| d.slides.len().max(1));
                        let idx = slide_idx.get().min(total - 1);
                        let pct = ((idx + 1) as f64 / total as f64) * 100.0;
                        format!("width:{pct:.1}%;")
                    }
                ></div>
            </div>

            // Bottom Presenter HUD
            <div class="sw-presenter-hud">
                <div class="sw-hud-group">
                    <span class="sw-hud-title">{move || deck.with(|d| d.title.clone())}</span>
                    <span class="sw-hud-counter">
                        {move || {
                            let total = deck.with(|d| d.slides.len().max(1));
                            let idx = slide_idx.get().min(total - 1);
                            format!("{} / {}", idx + 1, total)
                        }}
                    </span>
                    <div class="sw-hud-timer">
                        <span>{move || format_elapsed(elapsed_secs.get())}</span>
                        <button
                            class="sw-hud-mini-btn"
                            title="Pause / Resume timer"
                            on:click=move |_| timer_paused.update(|p| *p = !*p)
                        >
                            {move || {
                                if timer_paused.get() {
                                    view! {
                                        <svg class="sw-ico-sm" viewBox="0 0 12 12" fill="currentColor">
                                            <polygon points="2.5,1.5 10.5,6 2.5,10.5"/>
                                        </svg>
                                    }
                                    .into_any()
                                } else {
                                    view! {
                                        <svg class="sw-ico-sm" viewBox="0 0 12 12" fill="currentColor">
                                            <rect x="2.2" y="1.8" width="2.6" height="8.4" rx="0.6"/>
                                            <rect x="7.2" y="1.8" width="2.6" height="8.4" rx="0.6"/>
                                        </svg>
                                    }
                                    .into_any()
                                }
                            }}
                        </button>
                        <button
                            class="sw-hud-mini-btn"
                            title="Reset timer"
                            on:click=move |_| elapsed_secs.set(0)
                        >
                            "↺"
                        </button>
                    </div>
                </div>

                <div class="sw-hud-group">
                    <button
                        class="sw-hud-btn"
                        disabled=move || slide_idx.get() == 0
                        on:click=move |_| go_delta(-1)
                    >
                        "← Prev"
                    </button>
                    <button
                        class="sw-hud-btn"
                        disabled=move || {
                            let last = deck.with(|d| d.slides.len().saturating_sub(1));
                            slide_idx.get() >= last
                        }
                        on:click=move |_| go_delta(1)
                    >
                        "Next →"
                    </button>
                    <button
                        class=move || if laser_on.get() { "sw-hud-btn sw-hud-btn-laser" } else { "sw-hud-btn" }
                        title="Toggle Red Laser Pointer (L)"
                        on:click=move |_| laser_on.update(|v| *v = !*v)
                    >
                        "Laser (L)"
                    </button>
                    <button
                        class=move || if notes_open.get() { "sw-hud-btn sw-hud-btn-active" } else { "sw-hud-btn" }
                        title="Toggle Speaker Notes HUD (N)"
                        on:click=move |_| notes_open.update(|v| *v = !*v)
                    >
                        "Notes (N)"
                    </button>
                    <button
                        class="sw-hud-btn sw-hud-btn-exit"
                        title="Exit Presenter Mode (Esc)"
                        on:click=move |_| on_close.run(())
                    >
                        "Exit"
                    </button>
                </div>
            </div>
        </div>
    }
}
