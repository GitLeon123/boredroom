use boredroom_core::{new_id, ThemeMode};
use leptos::html;
use leptos::prelude::*;
use wasm_bindgen::JsCast;

use crate::model::{stroke_hit_test, SketchStroke, SKETCH_H, SKETCH_W};

#[derive(Clone, Copy, PartialEq, Eq)]
enum DrawTool {
    Ink,
    Blue,
    Rose,
    Sage,
    Highlighter,
    Eraser,
}

impl DrawTool {
    fn color_token(self) -> &'static str {
        match self {
            Self::Ink => "ink",
            Self::Blue => "#0071e3",
            Self::Rose => "#d93025",
            Self::Sage => "#1d9a6c",
            Self::Highlighter => "#facc15",
            Self::Eraser => "eraser",
        }
    }

    fn opacity(self) -> f32 {
        match self {
            Self::Highlighter => 0.34,
            _ => 1.0,
        }
    }
}

/// Real HTML5 `<canvas>` freehand Sketch Pad using pure-Rust pointer events.
#[component]
pub fn NapkinSketchPad(
    strokes: Signal<Vec<SketchStroke>>,
    theme_mode: Signal<ThemeMode>,
    on_commit: Callback<Vec<SketchStroke>>,
) -> impl IntoView {
    let canvas_ref = NodeRef::<html::Canvas>::new();
    let tool = RwSignal::new(DrawTool::Ink);
    let pen_size = RwSignal::new(2.8f32);
    let drawing = RwSignal::new(false);
    let live_strokes = RwSignal::new(Vec::<SketchStroke>::new());
    let active_stroke = RwSignal::new(Option::<SketchStroke>::None);

    Effect::new(move |_| {
        let incoming = strokes.get();
        if !drawing.get_untracked() {
            live_strokes.set(incoming);
        }
    });

    Effect::new(move |_| {
        let all = live_strokes.get();
        let active = active_stroke.get();
        let dark = theme_mode.get() == ThemeMode::Dark;
        if let Some(canvas) = canvas_ref.get() {
            paint_canvas(&canvas, &all, active.as_ref(), dark);
        }
    });

    let canvas_coords = move |e: &web_sys::PointerEvent| -> Option<[f32; 2]> {
        let canvas = canvas_ref.get_untracked()?;
        let rect = canvas.get_bounding_client_rect();
        if rect.width() < 10.0 || rect.height() < 10.0 {
            return None;
        }
        let x = ((e.client_x() as f64 - rect.left()) * (SKETCH_W / rect.width())) as f32;
        let y = ((e.client_y() as f64 - rect.top()) * (SKETCH_H / rect.height())) as f32;
        Some([x.clamp(0.0, SKETCH_W as f32), y.clamp(0.0, SKETCH_H as f32)])
    };

    let erase_at = move |pt: [f32; 2]| {
        let mut changed = false;
        live_strokes.update(|list| {
            let before = list.len();
            list.retain(|s| !stroke_hit_test(s, pt[0], pt[1], 14.0));
            changed = list.len() != before;
        });
        if changed {
            on_commit.run(live_strokes.get_untracked());
        }
    };

    let on_pointer_down = move |e: web_sys::PointerEvent| {
        if e.button() != 0 {
            return;
        }
        e.prevent_default();
        if let Some(canvas) = canvas_ref.get_untracked() {
            let _ = canvas.set_pointer_capture(e.pointer_id());
        }
        let Some(pt) = canvas_coords(&e) else {
            return;
        };
        drawing.set(true);
        let t = tool.get_untracked();
        if t == DrawTool::Eraser {
            erase_at(pt);
            return;
        }
        let width = match t {
            DrawTool::Highlighter => (pen_size.get_untracked() * 4.6).max(15.0),
            _ => pen_size.get_untracked(),
        };
        active_stroke.set(Some(SketchStroke {
            id: new_id("strk"),
            color: t.color_token().to_string(),
            width,
            opacity: t.opacity(),
            points: vec![pt],
        }));
    };

    let on_pointer_move = move |e: web_sys::PointerEvent| {
        if !drawing.get_untracked() {
            return;
        }
        let Some(pt) = canvas_coords(&e) else {
            return;
        };
        if tool.get_untracked() == DrawTool::Eraser {
            erase_at(pt);
            return;
        }
        active_stroke.update(|opt| {
            if let Some(st) = opt {
                let should_push = st
                    .points
                    .last()
                    .map(|last| {
                        let dx = last[0] - pt[0];
                        let dy = last[1] - pt[1];
                        dx * dx + dy * dy >= 3.0
                    })
                    .unwrap_or(true);
                if should_push {
                    st.points.push(pt);
                }
            }
        });
    };

    let finish_stroke = move || {
        if !drawing.get_untracked() {
            return;
        }
        drawing.set(false);
        if let Some(finished) = active_stroke.get_untracked() {
            active_stroke.set(None);
            if !finished.points.is_empty() {
                live_strokes.update(|list| list.push(finished));
                on_commit.run(live_strokes.get_untracked());
            }
        }
    };

    let on_undo = move |_| {
        let mut popped = false;
        live_strokes.update(|list| {
            if list.pop().is_some() {
                popped = true;
            }
        });
        if popped {
            on_commit.run(live_strokes.get_untracked());
        }
    };

    let on_clear = move |_| {
        if live_strokes.with_untracked(|l| !l.is_empty()) {
            live_strokes.set(Vec::new());
            on_commit.run(Vec::new());
        }
    };

    view! {
        <div class="nk-sketch-card">
            <div class="nk-sketch-toolbar">
                <div class="nk-sketch-tools">
                    <button
                        class=move || if tool.get() == DrawTool::Ink { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Ink pen"
                        on:click=move |_| tool.set(DrawTool::Ink)
                    >
                        <span class="nk-swatch-dot nk-dot-ink"></span>
                        <span>"Ink"</span>
                    </button>
                    <button
                        class=move || if tool.get() == DrawTool::Blue { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Blue pen"
                        on:click=move |_| tool.set(DrawTool::Blue)
                    >
                        <span class="nk-swatch-dot" style="background:#0071e3;"></span>
                    </button>
                    <button
                        class=move || if tool.get() == DrawTool::Rose { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Red pen"
                        on:click=move |_| tool.set(DrawTool::Rose)
                    >
                        <span class="nk-swatch-dot" style="background:#d93025;"></span>
                    </button>
                    <button
                        class=move || if tool.get() == DrawTool::Sage { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Green pen"
                        on:click=move |_| tool.set(DrawTool::Sage)
                    >
                        <span class="nk-swatch-dot" style="background:#1d9a6c;"></span>
                    </button>
                    <button
                        class=move || if tool.get() == DrawTool::Highlighter { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Highlighter"
                        on:click=move |_| tool.set(DrawTool::Highlighter)
                    >
                        <span class="nk-swatch-dot" style="background:#facc15;"></span>
                        <span>"Highlight"</span>
                    </button>
                    <button
                        class=move || if tool.get() == DrawTool::Eraser { "br-tool-btn active" } else { "br-tool-btn" }
                        title="Stroke eraser"
                        on:click=move |_| tool.set(DrawTool::Eraser)
                    >
                        "Eraser"
                    </button>
                </div>

                <div class="nk-sketch-tools">
                    <div class="br-segmented">
                        <button
                            class=move || if (pen_size.get() - 1.8).abs() < 0.2 { "br-segmented-btn active" } else { "br-segmented-btn" }
                            title="Fine"
                            on:click=move |_| pen_size.set(1.8)
                        >
                            "S"
                        </button>
                        <button
                            class=move || if (pen_size.get() - 2.8).abs() < 0.2 { "br-segmented-btn active" } else { "br-segmented-btn" }
                            title="Medium"
                            on:click=move |_| pen_size.set(2.8)
                        >
                            "M"
                        </button>
                        <button
                            class=move || if (pen_size.get() - 5.2).abs() < 0.2 { "br-segmented-btn active" } else { "br-segmented-btn" }
                            title="Bold"
                            on:click=move |_| pen_size.set(5.2)
                        >
                            "L"
                        </button>
                    </div>
                    <button
                        class="br-tool-btn"
                        disabled=move || live_strokes.with(|l| l.is_empty())
                        on:click=on_undo
                    >
                        "Undo"
                    </button>
                    <button
                        class="br-tool-btn"
                        disabled=move || live_strokes.with(|l| l.is_empty())
                        on:click=on_clear
                    >
                        "Clear"
                    </button>
                </div>
            </div>

            <div class="nk-sketch-surface">
                <canvas
                    node_ref=canvas_ref
                    class=move || {
                        if tool.get() == DrawTool::Eraser {
                            "nk-sketch-canvas nk-cursor-eraser"
                        } else {
                            "nk-sketch-canvas"
                        }
                    }
                    width=format!("{}", (SKETCH_W * 2.0) as u32)
                    height=format!("{}", (SKETCH_H * 2.0) as u32)
                    on:pointerdown=on_pointer_down
                    on:pointermove=on_pointer_move
                    on:pointerup=move |_| finish_stroke()
                    on:pointercancel=move |_| finish_stroke()
                ></canvas>
                {move || {
                    if live_strokes.with(|l| l.is_empty()) && active_stroke.with(|a| a.is_none()) {
                        Some(view! {
                            <div class="nk-sketch-watermark">
                                "Sketch a diagram or quick note..."
                            </div>
                        })
                    } else {
                        None
                    }
                }}
            </div>
        </div>
    }
}

fn paint_canvas(
    canvas: &web_sys::HtmlCanvasElement,
    strokes: &[SketchStroke],
    active: Option<&SketchStroke>,
    dark_mode: bool,
) {
    let Ok(Some(raw_ctx)) = canvas.get_context("2d") else {
        return;
    };
    let Ok(ctx) = raw_ctx.dyn_into::<web_sys::CanvasRenderingContext2d>() else {
        return;
    };

    let _ = ctx.set_transform(2.0, 0.0, 0.0, 2.0, 0.0, 0.0);
    ctx.clear_rect(0.0, 0.0, SKETCH_W, SKETCH_H);

    // Subtle paper dot grid
    let dot_color = if dark_mode {
        "rgba(255, 255, 255, 0.065)"
    } else {
        "rgba(55, 53, 47, 0.08)"
    };
    ctx.set_fill_style_str(dot_color);
    let mut y = 20.0;
    while y < SKETCH_H {
        let mut x = 20.0;
        while x < SKETCH_W {
            ctx.fill_rect(x, y, 1.3, 1.3);
            x += 22.0;
        }
        y += 22.0;
    }

    for st in strokes {
        draw_stroke(&ctx, st, dark_mode);
    }
    if let Some(st) = active {
        draw_stroke(&ctx, st, dark_mode);
    }
}

fn draw_stroke(ctx: &web_sys::CanvasRenderingContext2d, stroke: &SketchStroke, dark_mode: bool) {
    if stroke.points.is_empty() {
        return;
    }
    let resolved_color = if stroke.color == "ink" {
        if dark_mode {
            "#ededec"
        } else {
            "#1d1d1f"
        }
    } else {
        stroke.color.as_str()
    };

    ctx.save();
    ctx.set_global_alpha(stroke.opacity as f64);
    ctx.set_stroke_style_str(resolved_color);
    ctx.set_fill_style_str(resolved_color);
    ctx.set_line_width(stroke.width as f64);
    ctx.set_line_cap("round");
    ctx.set_line_join("round");

    if stroke.points.len() == 1 {
        let [x, y] = stroke.points[0];
        ctx.begin_path();
        let _ = ctx.arc(
            x as f64,
            y as f64,
            (stroke.width * 0.5) as f64,
            0.0,
            std::f64::consts::TAU,
        );
        ctx.fill();
    } else {
        ctx.begin_path();
        ctx.move_to(stroke.points[0][0] as f64, stroke.points[0][1] as f64);
        for i in 1..stroke.points.len() {
            let prev = stroke.points[i - 1];
            let curr = stroke.points[i];
            let mid_x = ((prev[0] + curr[0]) * 0.5) as f64;
            let mid_y = ((prev[1] + curr[1]) * 0.5) as f64;
            ctx.quadratic_curve_to(prev[0] as f64, prev[1] as f64, mid_x, mid_y);
        }
        if let Some(last) = stroke.points.last() {
            ctx.line_to(last[0] as f64, last[1] as f64);
        }
        ctx.stroke();
    }

    ctx.restore();
}
