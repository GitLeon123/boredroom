use boredroom_core::SlideTheme;
use leptos::prelude::*;

use crate::model::{
    theme_palette, BarDatum, RichElement, RichElementKind, RichSlide, STAGE_H, STAGE_W,
};

/// Renders a read-only 16:9 visual slide (used for live Filmstrip Thumbnails and Full-Screen Presenter).
#[component]
pub fn SlideCanvasView(
    slide: RichSlide,
    theme: SlideTheme,
    #[prop(default = false)] show_number: bool,
    #[prop(default = false)] show_placeholders: bool,
    #[prop(default = 1)] slide_number: usize,
    #[prop(default = 1)] total_slides: usize,
) -> impl IntoView {
    let palette = theme_palette(theme);
    let accent = slide
        .accent_override
        .clone()
        .unwrap_or_else(|| palette.accent_hex.to_string());

    let surface_style = format!(
        "background:{};color:{};--sl-accent:{};--sl-surface:{};--sl-border:{};--sl-muted:{};",
        palette.bg_css,
        palette.text_hex,
        accent,
        palette.surface_css,
        palette.border_css,
        palette.muted_hex,
    );

    let elements = slide.elements.clone();
    let accent_for_els = accent.clone();

    view! {
        <div class="sw-slide-surface" style=surface_style>
            {elements
                .into_iter()
                .map(|el| {
                    render_static_element(
                        el,
                        accent_for_els.clone(),
                        palette.surface_css,
                        palette.border_css,
                        palette.text_hex,
                        palette.muted_hex,
                        show_placeholders,
                    )
                })
                .collect_view()}
            {if show_number {
                Some(view! {
                    <div class="sw-slide-page-badge">
                        {format!("{slide_number} / {total_slides}")}
                    </div>
                })
            } else {
                None
            }}
        </div>
    }
}

pub fn element_box_style(el: &RichElement, default_text: &str) -> String {
    let left_pct = (el.x as f64 / STAGE_W) * 100.0;
    let top_pct = (el.y as f64 / STAGE_H) * 100.0;
    let w_pct = (el.w as f64 / STAGE_W) * 100.0;
    let h_pct = (el.h as f64 / STAGE_H) * 100.0;
    let opacity = (el.opacity as f64 / 100.0).clamp(0.05, 1.0);
    let font_cqw = (el.font_size as f64 / STAGE_W) * 100.0;
    let color = el.text_color.as_deref().unwrap_or(default_text);
    let weight = if el.bold { "700" } else { "400" };
    let fstyle = if el.italic { "italic" } else { "normal" };
    format!(
        "left:{left_pct:.3}%;top:{top_pct:.3}%;width:{w_pct:.3}%;height:{h_pct:.3}%;opacity:{opacity:.2};text-align:{};font-weight:{weight};font-style:{fstyle};color:{color};font-size:{font_cqw:.3}cqw;",
        el.align.as_css(),
    )
}

/// Renders the visual inner body of any `RichElement` (shared by static view and interactive stage).
pub fn render_element_body(
    el: &RichElement,
    accent: &str,
    surface: &'static str,
    border: &'static str,
    text_hex: &'static str,
    muted_hex: &'static str,
    show_placeholders: bool,
) -> AnyView {
    match el.effective_kind() {
        RichElementKind::Heading | RichElementKind::Text => {
            let bg = el
                .fill_color
                .as_deref()
                .map(|c| format!("background:{c};padding:0.9cqw 1.3cqw;border-radius:1.0cqw;"))
                .unwrap_or_default();
            let content = el.content.clone();
            if content.trim().is_empty() {
                if !show_placeholders {
                    return view! { <div class="sw-el-text"></div> }.into_any();
                }
                let ph = el.effective_placeholder().to_string();
                let ph_style = format!("{bg}color:{muted_hex};");
                view! {
                    <div class="sw-el-text sw-el-placeholder" style=ph_style>
                        {ph}
                    </div>
                }
                .into_any()
            } else {
                view! {
                    <div class="sw-el-text" style=bg>
                        {content}
                    </div>
                }
                .into_any()
            }
        }
        RichElementKind::BulletList => {
            let lines = el.bullet_lines();
            if lines.is_empty() {
                if !show_placeholders {
                    return view! { <div class="sw-el-text"></div> }.into_any();
                }
                let ph = el.effective_placeholder().to_string();
                return view! {
                    <div class="sw-el-text sw-el-placeholder" style=format!("color:{muted_hex};")>
                        {ph}
                    </div>
                }
                .into_any();
            }
            let accent_str = accent.to_string();
            view! {
                <ul class="sw-el-bullets">
                    {lines
                        .into_iter()
                        .map(|line| {
                            let dot_style = format!("background:{accent_str};");
                            view! {
                                <li>
                                    <span class="sw-el-bullet-dot" style=dot_style></span>
                                    <span>{line}</span>
                                </li>
                            }
                        })
                        .collect_view()}
                </ul>
            }
            .into_any()
        }
        RichElementKind::RoundedCard => {
            let bg = el.fill_color.as_deref().unwrap_or(surface);
            let style = format!("background:{bg};border:1px solid {border};");
            let content = el.content.clone();
            if content.trim().is_empty() && show_placeholders {
                let ph = el.effective_placeholder().to_string();
                view! {
                    <div class="sw-el-card sw-el-placeholder-inner" style=format!("{style}color:{muted_hex};")>
                        {ph}
                    </div>
                }
                .into_any()
            } else {
                view! {
                    <div class="sw-el-card" style=style>
                        {content}
                    </div>
                }
                .into_any()
            }
        }
        RichElementKind::PillBadge => {
            let bg = el.fill_color.as_deref().unwrap_or(accent);
            let txt = el.text_color.as_deref().unwrap_or("#ffffff");
            let style = format!("background:{bg};color:{txt};");
            let content = if el.content.trim().is_empty() && show_placeholders {
                el.effective_placeholder().to_string()
            } else {
                el.content.clone()
            };
            view! {
                <div class="sw-el-pill" style=style>
                    {content}
                </div>
            }
            .into_any()
        }
        RichElementKind::Circle => {
            let bg = el.fill_color.as_deref().unwrap_or(accent);
            let txt = el.text_color.as_deref().unwrap_or("#ffffff");
            let style = format!("background:{bg};color:{txt};");
            let content = el.content.clone();
            view! {
                <div class="sw-el-circle" style=style>
                    {content}
                </div>
            }
            .into_any()
        }
        RichElementKind::Arrow => {
            let fill = el.fill_color.clone().unwrap_or_else(|| accent.to_string());
            let txt = el.text_color.clone().unwrap_or_else(|| "#ffffff".to_string());
            let label = el.content.clone();
            view! {
                <div class="sw-el-arrow">
                    <svg viewBox="0 0 220 70" preserveAspectRatio="none" class="sw-el-arrow-svg">
                        <polygon points="0,18 158,18 158,4 220,35 158,66 158,52 0,52" fill=fill />
                    </svg>
                    <span class="sw-el-arrow-label" style=format!("color:{txt};")>{label}</span>
                </div>
            }
            .into_any()
        }
        RichElementKind::MetricCard => {
            let is_empty = el.content.trim().is_empty();
            let raw = if is_empty && show_placeholders {
                el.effective_placeholder()
            } else {
                el.content.as_str()
            };
            let mut parts = raw.splitn(2, '\n');
            let stat = parts.next().unwrap_or(raw).to_string();
            let caption = parts.next().unwrap_or("").to_string();
            let bg = el.fill_color.as_deref().unwrap_or(surface);
            let card_style = format!("background:{bg};border:1px solid {border};");
            let val_style = format!(
                "color:{};{}",
                el.text_color.as_deref().unwrap_or(accent),
                if is_empty { "opacity:0.42;" } else { "" }
            );
            let sub_style = format!(
                "color:{muted_hex};{}",
                if is_empty { "opacity:0.65;" } else { "" }
            );
            view! {
                <div class="sw-el-metric" style=card_style>
                    <div class="sw-el-metric-val" style=val_style>{stat}</div>
                    {if !caption.is_empty() {
                        Some(view! { <div class="sw-el-metric-sub" style=sub_style>{caption}</div> })
                    } else {
                        None
                    }}
                </div>
            }
            .into_any()
        }
        RichElementKind::Table => {
            let rows = el.table_rows.clone();
            let wrap_style = format!("background:{surface};border:1px solid {border};");
            view! {
                <div class="sw-el-table-wrap" style=wrap_style>
                    <table class="sw-el-table">
                        <tbody>
                            {rows
                                .into_iter()
                                .enumerate()
                                .map(|(r_idx, row)| {
                                    view! {
                                        <tr class=if r_idx == 0 { "sw-tr-head" } else { "" }>
                                            {row
                                                .into_iter()
                                                .map(|cell| {
                                                    if r_idx == 0 {
                                                        view! { <th>{cell}</th> }.into_any()
                                                    } else {
                                                        view! { <td>{cell}</td> }.into_any()
                                                    }
                                                })
                                                .collect_view()}
                                        </tr>
                                    }
                                })
                                .collect_view()}
                        </tbody>
                    </table>
                </div>
            }
            .into_any()
        }
        RichElementKind::BarChart => {
            let bar_color = el.fill_color.clone().unwrap_or_else(|| accent.to_string());
            let title = el.chart_title.clone();
            let data = el.chart_data.clone();
            let wrap_style = format!("background:{surface};border:1px solid {border};");
            view! {
                <div class="sw-el-chart-wrap" style=wrap_style>
                    {render_bar_chart_svg(title, data, bar_color, text_hex, muted_hex)}
                </div>
            }
            .into_any()
        }
        RichElementKind::Image => {
            let url = el.image_url.trim().to_string();
            let alt = el.content.clone();
            if url.is_empty() {
                if !show_placeholders {
                    return view! { <div class="sw-el-img-wrap"></div> }.into_any();
                }
                let style = format!(
                    "background:{surface};border:1.5px dashed {border};color:{muted_hex};"
                );
                view! {
                    <div class="sw-el-img-empty" style=style>
                        <svg class="sw-el-img-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="3" y="4" width="18" height="16" rx="2.5"/>
                            <circle cx="8.5" cy="9" r="1.5"/>
                            <path d="m4 17 5-4.5 3.8 3.4 2.7-2.4L20 17"/>
                        </svg>
                        <div>"Upload image or paste URL"</div>
                    </div>
                }
                .into_any()
            } else {
                view! {
                    <div class="sw-el-img-wrap">
                        <img src=url alt=alt class="sw-el-img" draggable="false" />
                    </div>
                }
                .into_any()
            }
        }
    }
}

fn render_static_element(
    el: RichElement,
    accent: String,
    surface: &'static str,
    border: &'static str,
    text_hex: &'static str,
    muted_hex: &'static str,
    show_placeholders: bool,
) -> impl IntoView {
    let style = element_box_style(&el, text_hex);
    let body = render_element_body(
        &el,
        &accent,
        surface,
        border,
        text_hex,
        muted_hex,
        show_placeholders,
    );
    view! {
        <div class="sw-el-box" style=style>
            {body}
        </div>
    }
}

fn render_bar_chart_svg(
    title: String,
    data: Vec<BarDatum>,
    bar_color: String,
    text_hex: &'static str,
    muted_hex: &'static str,
) -> impl IntoView {
    let max_val = data
        .iter()
        .map(|d| d.value.abs())
        .fold(1.0_f64, f64::max);
    let count = data.len().max(1);
    let chart_w = 460.0_f64;
    let chart_h = 250.0_f64;
    let plot_x = 30.0_f64;
    let plot_y = 48.0_f64;
    let plot_w = chart_w - 54.0;
    let plot_h = 158.0_f64;
    let slot = plot_w / count as f64;
    let bar_w = (slot * 0.52).clamp(18.0, 68.0);
    let axis_y = plot_y + plot_h;
    let grid_mid_y = plot_y + plot_h * 0.5;

    let bars_view = data
        .into_iter()
        .enumerate()
        .map(|(i, d)| {
            let ratio = (d.value.max(0.0) / max_val).clamp(0.03, 1.0);
            let h = plot_h * ratio;
            let x = plot_x + (i as f64) * slot + (slot - bar_w) / 2.0;
            let y = axis_y - h;
            let cx = x + bar_w / 2.0;
            let val_text = if (d.value - d.value.round()).abs() < 0.05 {
                format!("{}", d.value.round() as i64)
            } else {
                format!("{:.1}", d.value)
            };
            let fill = bar_color.clone();
            view! {
                <g>
                    <rect
                        x=format!("{x:.1}")
                        y=format!("{y:.1}")
                        width=format!("{bar_w:.1}")
                        height=format!("{h:.1}")
                        rx="6"
                        fill=fill
                        opacity="0.92"
                    />
                    <text
                        x=format!("{cx:.1}")
                        y=format!("{:.1}", y - 7.0)
                        text-anchor="middle"
                        font-size="13"
                        font-weight="600"
                        fill=text_hex
                    >
                        {val_text}
                    </text>
                    <text
                        x=format!("{cx:.1}")
                        y=format!("{:.1}", axis_y + 22.0)
                        text-anchor="middle"
                        font-size="13"
                        fill=muted_hex
                    >
                        {d.label}
                    </text>
                </g>
            }
        })
        .collect_view();

    view! {
        <svg viewBox=format!("0 0 {chart_w} {chart_h}") class="sw-chart-svg">
            <text
                x=format!("{plot_x}")
                y="24"
                font-size="16"
                font-weight="600"
                fill=text_hex
            >
                {title}
            </text>
            <line
                x1=format!("{plot_x}")
                y1=format!("{grid_mid_y:.1}")
                x2=format!("{:.1}", plot_x + plot_w)
                y2=format!("{grid_mid_y:.1}")
                stroke=muted_hex
                stroke-opacity="0.16"
                stroke-dasharray="4 4"
                stroke-width="1"
            />
            <line
                x1=format!("{plot_x}")
                y1=format!("{axis_y:.1}")
                x2=format!("{:.1}", plot_x + plot_w)
                y2=format!("{axis_y:.1}")
                stroke=muted_hex
                stroke-opacity="0.32"
                stroke-width="1.2"
            />
            {bars_view}
        </svg>
    }
}
