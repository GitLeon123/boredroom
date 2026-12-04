use boredroom_storage::WorkspaceContext;
use leptos::html;
use leptos::prelude::*;
use std::cell::RefCell;
use std::rc::Rc;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::JsCast;

struct Particle {
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    size: f64,
    angle: f64,
    spin: f64,
    color: &'static str,
    alpha: f64,
}

const COLORS: &[&str] = &[
    "#2563eb", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6", "#06b6d4", "#ef4444",
];

/// Full-screen pointer-events-none Canvas2D confetti burst triggered by `ctx.confetti_nonce`.
#[component]
pub fn ConfettiOverlay() -> impl IntoView {
    let ctx = expect_context::<WorkspaceContext>();
    let canvas_ref = NodeRef::<html::Canvas>::new();

    Effect::new(move |prev_nonce: Option<u64>| {
        let nonce = ctx.confetti_nonce.get();
        if prev_nonce.is_some() && nonce > 0 {
            if let Some(canvas) = canvas_ref.get() {
                launch_confetti(canvas);
            }
        }
        nonce
    });

    view! {
        <canvas class="br-confetti-canvas" node_ref=canvas_ref></canvas>
    }
}

fn launch_confetti(canvas: web_sys::HtmlCanvasElement) {
    let Some(window) = web_sys::window() else { return };
    let width = window
        .inner_width()
        .ok()
        .and_then(|v| v.as_f64())
        .unwrap_or(1280.0);
    let height = window
        .inner_height()
        .ok()
        .and_then(|v| v.as_f64())
        .unwrap_or(720.0);

    canvas.set_width(width as u32);
    canvas.set_height(height as u32);

    let Ok(Some(ctx_obj)) = canvas.get_context("2d") else {
        return;
    };
    let Ok(draw) = ctx_obj.dyn_into::<web_sys::CanvasRenderingContext2d>() else {
        return;
    };

    let mut particles = Vec::with_capacity(110);
    for i in 0..110 {
        let r1 = js_sys::Math::random();
        let r2 = js_sys::Math::random();
        let r3 = js_sys::Math::random();
        let spread_angle = -std::f64::consts::FRAC_PI_2 + (r1 - 0.5) * 1.45;
        let speed = 6.5 + r2 * 11.5;
        particles.push(Particle {
            x: width * (0.25 + r3 * 0.5),
            y: height * 0.62,
            vx: spread_angle.cos() * speed,
            vy: spread_angle.sin() * speed - 3.0,
            size: 5.5 + (i % 5) as f64 * 1.3,
            angle: r1 * std::f64::consts::TAU,
            spin: (r2 - 0.5) * 0.25,
            color: COLORS[i % COLORS.len()],
            alpha: 1.0,
        });
    }

    let state = Rc::new(RefCell::new(particles));
    let raf_cb: Rc<RefCell<Option<Closure<dyn FnMut()>>>> = Rc::new(RefCell::new(None));
    let raf_cb_clone = raf_cb.clone();
    let window_clone = window.clone();

    *raf_cb.borrow_mut() = Some(Closure::new(move || {
        draw.clear_rect(0.0, 0.0, width, height);
        let mut list = state.borrow_mut();
        let mut alive = false;

        for p in list.iter_mut() {
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.28; // gravity
            p.vx *= 0.988; // drag
            p.angle += p.spin;
            if p.y > height * 0.75 {
                p.alpha = (p.alpha - 0.025).max(0.0);
            }
            if p.alpha > 0.02 && p.y < height + 30.0 {
                alive = true;
                draw.save();
                draw.set_global_alpha(p.alpha);
                let _ = draw.translate(p.x, p.y);
                let _ = draw.rotate(p.angle);
                draw.set_fill_style_str(p.color);
                draw.fill_rect(-p.size * 0.5, -p.size * 0.3, p.size, p.size * 0.6);
                draw.restore();
            }
        }

        if alive {
            if let Some(ref cb) = *raf_cb_clone.borrow() {
                let _ = window_clone.request_animation_frame(cb.as_ref().unchecked_ref());
            }
        } else {
            draw.clear_rect(0.0, 0.0, width, height);
            *raf_cb_clone.borrow_mut() = None;
        }
    }));

    if let Some(ref cb) = *raf_cb.borrow() {
        let _ = window.request_animation_frame(cb.as_ref().unchecked_ref());
    };
}
