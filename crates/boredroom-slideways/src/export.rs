use boredroom_core::SlideLayout as CoreSlideLayout;
use boredroom_pdf::{
    generate_slides_pdf, PdfSlide, PdfSlideShape, RgbColor, SlideLayout as PdfSlideLayout,
};

use crate::model::{
    theme_palette, RichElement, RichElementKind, RichSlide, RichSlideDeck, STAGE_H, STAGE_W,
};

fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

/// Generates a clean, self-contained interactive HTML slide deck file with keyboard navigation,
/// transitions, laser pointer toggle (`L`), speaker notes drawer (`N`), and progress bar.
pub fn export_deck_html(deck: &RichSlideDeck) -> String {
    let palette = theme_palette(deck.theme);
    let transition = deck.transition.id();
    let mut slides_html = String::new();

    for (idx, slide) in deck.slides.iter().enumerate() {
        let accent = slide
            .accent_override
            .as_deref()
            .unwrap_or(palette.accent_hex);
        let active_cls = if idx == 0 { " active" } else { "" };
        slides_html.push_str(&format!(
            "<section class=\"slide{active_cls}\" data-index=\"{idx}\" data-notes=\"{}\" style=\"background:{};color:{};--sl-accent:{};--sl-surface:{};--sl-border:{};--sl-muted:{};\">\n",
            escape_html(&slide.speaker_notes),
            palette.bg_css,
            palette.text_hex,
            escape_html(accent),
            palette.surface_css,
            palette.border_css,
            palette.muted_hex,
        ));
        for el in &slide.elements {
            slides_html.push_str(&render_element_html(
                el,
                accent,
                palette.surface_css,
                palette.border_css,
                palette.text_hex,
                palette.muted_hex,
            ));
        }
        slides_html.push_str(&format!(
            "<div class=\"slide-num\">{} / {}</div></section>\n",
            idx + 1,
            deck.slides.len()
        ));
    }

    format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>{title} — Slideways</title>
<style>
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{width:100%;height:100%;overflow:hidden;background:#0a0a0c;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,"Inter","SF Pro Display","Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}}
.deck-stage{{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:28px 28px 64px}}
.deck-frame{{position:relative;width:min(96vw, calc((100vh - 92px) * 16 / 9));aspect-ratio:16 / 9;border-radius:12px;overflow:hidden;box-shadow:0 28px 80px rgba(0,0,0,0.55)}}
.slide{{position:absolute;inset:0;display:none;overflow:hidden}}
.slide.active{{display:block;animation:tr-{transition} 360ms cubic-bezier(.2,.8,.2,1) both}}
@keyframes tr-fade{{from{{opacity:0}}to{{opacity:1}}}}
@keyframes tr-slide{{from{{opacity:0;transform:translateX(44px)}}to{{opacity:1;transform:translateX(0)}}}}
@keyframes tr-zoom{{from{{opacity:0;transform:scale(.94)}}to{{opacity:1;transform:scale(1)}}}}
@keyframes tr-dramatic_spin{{from{{opacity:0;transform:scale(.82) rotate(-6deg)}}to{{opacity:1;transform:scale(1) rotate(0)}}}}
.el{{position:absolute;overflow:hidden;word-break:break-word}}
.el-bullets{{list-style:none;display:flex;flex-direction:column;gap:10px}}
.el-bullets li{{display:flex;gap:10px;align-items:flex-start;line-height:1.4}}
.el-dot{{width:8px;height:8px;border-radius:50%;margin-top:.45em;flex-shrink:0;background:var(--sl-accent)}}
.el-table{{width:100%;height:100%;border-collapse:collapse;font-size:inherit}}
.el-table th,.el-table td{{border:1px solid var(--sl-border);padding:8px 10px;text-align:left}}
.el-table th{{background:var(--sl-surface);font-weight:600}}
.slide-num{{position:absolute;right:20px;bottom:14px;font-size:12px;opacity:.55;font-variant-numeric:tabular-nums}}
.hud{{position:fixed;left:0;right:0;bottom:0;height:52px;display:flex;align-items:center;justify-content:space-between;padding:0 22px;background:rgba(16,16,18,.88);backdrop-filter:blur(12px);border-top:1px solid rgba(255,255,255,.08);font-size:13px}}
.hud-left,.hud-right{{display:flex;align-items:center;gap:10px}}
.hud button{{background:rgba(255,255,255,.09);color:#f5f5f7;border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:6px 12px;cursor:pointer;font-size:12.5px}}
.hud button:hover{{background:rgba(255,255,255,.18)}}
.hud button.on{{background:#dc2626;border-color:#dc2626}}
.progress{{position:fixed;left:0;right:0;bottom:52px;height:2px;background:rgba(255,255,255,.12)}}
.progress-fill{{height:100%;background:#0071e3;transition:width 240ms ease}}
.notes-panel{{position:fixed;right:24px;bottom:68px;width:360px;max-width:90vw;background:rgba(22,22,24,.94);border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:14px 16px;font-size:13px;line-height:1.5;display:none;box-shadow:0 16px 40px rgba(0,0,0,.45)}}
.notes-panel.open{{display:block}}
.notes-title{{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#a1a1a6;margin-bottom:6px}}
.laser{{position:fixed;width:16px;height:16px;border-radius:50%;background:radial-gradient(circle,#fff 0%,#ff2a2a 42%,rgba(255,30,30,0) 74%);box-shadow:0 0 18px 6px rgba(255,30,30,.65);pointer-events:none;transform:translate(-50%,-50%);display:none;z-index:999}}
@media print{{.hud,.progress,.notes-panel,.laser{{display:none!important}}.deck-stage{{position:static;display:block;padding:0}}.deck-frame{{width:100%;height:auto;aspect-ratio:auto;box-shadow:none;overflow:visible}}.slide{{position:relative;display:block!important;width:960px;height:540px;page-break-after:always;margin:0 auto 16px}}}}
</style>
</head>
<body>
<div class="deck-stage"><div class="deck-frame" id="frame">{slides_html}</div></div>
<div class="progress"><div class="progress-fill" id="pfill"></div></div>
<div class="notes-panel" id="notesBox"><div class="notes-title">Speaker Notes</div><div id="notesText"></div></div>
<div class="laser" id="laser"></div>
<div class="hud">
  <div class="hud-left">
    <strong>{title}</strong>
    <span id="counter" style="opacity:.7"></span>
    <span id="timer" style="opacity:.7;font-variant-numeric:tabular-nums">00:00</span>
  </div>
  <div class="hud-right">
    <button onclick="go(-1)">&larr; Prev</button>
    <button onclick="go(1)">Next &rarr;</button>
    <button id="laserBtn" onclick="toggleLaser()">Laser (L)</button>
    <button onclick="toggleNotes()">Notes (N)</button>
  </div>
</div>
<script>
const slides=[...document.querySelectorAll('.slide')];
let idx=0,laserOn=false,sec=0;
function show(i){{
  idx=Math.max(0,Math.min(slides.length-1,i));
  slides.forEach((s,k)=>s.classList.toggle('active',k===idx));
  document.getElementById('counter').textContent=(idx+1)+' / '+slides.length;
  document.getElementById('pfill').style.width=(((idx+1)/Math.max(1,slides.length))*100)+'%';
  document.getElementById('notesText').textContent=slides[idx].dataset.notes||'No speaker notes for this slide.';
}}
function go(d){{show(idx+d)}}
function toggleNotes(){{document.getElementById('notesBox').classList.toggle('open')}}
function toggleLaser(){{laserOn=!laserOn;document.getElementById('laser').style.display=laserOn?'block':'none';document.getElementById('laserBtn').classList.toggle('on',laserOn)}}
window.addEventListener('keydown',e=>{{
  if(e.key==='ArrowRight'||e.key===' '||e.key==='PageDown'){{e.preventDefault();go(1)}}
  else if(e.key==='ArrowLeft'||e.key==='PageUp'){{e.preventDefault();go(-1)}}
  else if(e.key==='l'||e.key==='L')toggleLaser();
  else if(e.key==='n'||e.key==='N')toggleNotes();
}});
window.addEventListener('mousemove',e=>{{if(!laserOn)return;const l=document.getElementById('laser');l.style.left=e.clientX+'px';l.style.top=e.clientY+'px'}});
setInterval(()=>{{sec++;const m=String(Math.floor(sec/60)).padStart(2,'0'),s=String(sec%60).padStart(2,'0');document.getElementById('timer').textContent=m+':'+s}},1000);
show(0);
</script>
</body>
</html>"#,
        title = escape_html(&deck.title),
        transition = transition,
        slides_html = slides_html,
    )
}

fn render_element_html(
    el: &RichElement,
    accent: &str,
    surface: &str,
    border: &str,
    text_hex: &str,
    muted_hex: &str,
) -> String {
    let left_pct = (el.x as f64 / STAGE_W) * 100.0;
    let top_pct = (el.y as f64 / STAGE_H) * 100.0;
    let w_pct = (el.w as f64 / STAGE_W) * 100.0;
    let h_pct = (el.h as f64 / STAGE_H) * 100.0;
    let opacity = (el.opacity as f64 / 100.0).clamp(0.05, 1.0);
    let align = el.align.as_css();
    let weight = if el.bold { "700" } else { "400" };
    let font_style = if el.italic { "italic" } else { "normal" };
    let color = el.text_color.as_deref().unwrap_or(text_hex);
    let font_vw = (el.font_size as f64 / STAGE_W) * 100.0;

    let base_style = format!(
        "left:{left_pct:.2}%;top:{top_pct:.2}%;width:{w_pct:.2}%;height:{h_pct:.2}%;opacity:{opacity:.2};text-align:{align};font-weight:{weight};font-style:{font_style};color:{color};font-size:clamp(10px,{font_vw:.2}vw,{}px);",
        el.font_size + 6
    );

    match el.effective_kind() {
        RichElementKind::Heading | RichElementKind::Text => {
            if el.content.trim().is_empty() && el.fill_color.is_none() {
                return String::new();
            }
            let bg = el
                .fill_color
                .as_deref()
                .map(|c| format!("background:{c};padding:10px 14px;border-radius:10px;"))
                .unwrap_or_default();
            format!(
                "<div class=\"el\" style=\"{base_style}{bg}line-height:1.25;white-space:pre-wrap;\">{}</div>\n",
                escape_html(&el.content)
            )
        }
        RichElementKind::BulletList => {
            let lines = el.bullet_lines();
            if lines.is_empty() {
                return String::new();
            }
            let items: String = lines
                .iter()
                .map(|line| {
                    format!(
                        "<li><span class=\"el-dot\"></span><span>{}</span></li>",
                        escape_html(line)
                    )
                })
                .collect();
            format!("<ul class=\"el el-bullets\" style=\"{base_style}\">{items}</ul>\n")
        }
        RichElementKind::RoundedCard => {
            let bg = el.fill_color.as_deref().unwrap_or(surface);
            format!(
                "<div class=\"el\" style=\"{base_style}background:{bg};border:1px solid {border};border-radius:14px;padding:16px 18px;white-space:pre-wrap;line-height:1.45;\">{}</div>\n",
                escape_html(&el.content)
            )
        }
        RichElementKind::PillBadge => {
            let bg = el.fill_color.as_deref().unwrap_or(accent);
            let txt = el.text_color.as_deref().unwrap_or("#ffffff");
            format!(
                "<div class=\"el\" style=\"{base_style}background:{bg};color:{txt};border-radius:999px;display:flex;align-items:center;justify-content:center;padding:4px 14px;letter-spacing:.05em;\">{}</div>\n",
                escape_html(&el.content)
            )
        }
        RichElementKind::Circle => {
            let bg = el.fill_color.as_deref().unwrap_or(accent);
            let txt = el.text_color.as_deref().unwrap_or("#ffffff");
            format!(
                "<div class=\"el\" style=\"{base_style}background:{bg};color:{txt};border-radius:50%;display:flex;align-items:center;justify-content:center;padding:10px;\">{}</div>\n",
                escape_html(&el.content)
            )
        }
        RichElementKind::Arrow => {
            let fill = el.fill_color.as_deref().unwrap_or(accent);
            let txt = el.text_color.as_deref().unwrap_or("#ffffff");
            format!(
                "<div class=\"el\" style=\"{base_style}display:flex;align-items:center;justify-content:center;\">\
                 <svg viewBox=\"0 0 220 70\" preserveAspectRatio=\"none\" style=\"width:100%;height:100%\">\
                 <polygon points=\"0,18 158,18 158,4 220,35 158,66 158,52 0,52\" fill=\"{fill}\"/>\
                 </svg>\
                 <span style=\"position:absolute;color:{txt};font-weight:700;padding-right:18%\">{}</span></div>\n",
                escape_html(&el.content)
            )
        }
        RichElementKind::MetricCard => {
            let mut parts = el.content.splitn(2, '\n');
            let big = parts.next().unwrap_or(&el.content);
            let sub = parts.next().unwrap_or("");
            let bg = el.fill_color.as_deref().unwrap_or(surface);
            format!(
                "<div class=\"el\" style=\"{base_style}background:{bg};border:1px solid {border};border-radius:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:18px;gap:8px;\">\
                 <div style=\"color:{accent};font-weight:800;line-height:1.05;\">{}</div>\
                 <div style=\"font-size:16px;font-weight:500;color:{muted_hex};\">{}</div></div>\n",
                escape_html(big),
                escape_html(sub)
            )
        }
        RichElementKind::Table => {
            let mut rows_html = String::new();
            for (r_idx, row) in el.table_rows.iter().enumerate() {
                rows_html.push_str("<tr>");
                let tag = if r_idx == 0 { "th" } else { "td" };
                for cell in row {
                    rows_html.push_str(&format!("<{tag}>{}</{tag}>", escape_html(cell)));
                }
                rows_html.push_str("</tr>");
            }
            format!(
                "<div class=\"el\" style=\"{base_style}background:{surface};border-radius:12px;padding:8px;\"><table class=\"el-table\">{rows_html}</table></div>\n"
            )
        }
        RichElementKind::BarChart => {
            let bar_color = el.fill_color.as_deref().unwrap_or(accent);
            let svg =
                build_bar_chart_svg(&el.chart_title, &el.chart_data, bar_color, text_hex, muted_hex);
            format!(
                "<div class=\"el\" style=\"{base_style}background:{surface};border:1px solid {border};border-radius:14px;padding:12px;\">{svg}</div>\n"
            )
        }
        RichElementKind::Image => {
            if el.image_url.trim().is_empty() {
                String::new()
            } else {
                format!(
                    "<div class=\"el\" style=\"{base_style}border-radius:14px;\"><img src=\"{}\" alt=\"{}\" style=\"width:100%;height:100%;object-fit:cover;border-radius:14px;\"/></div>\n",
                    escape_html(&el.image_url),
                    escape_html(&el.content)
                )
            }
        }
    }
}

/// Pure-Rust SVG bar chart markup used inside HTML export.
pub fn build_bar_chart_svg(
    title: &str,
    data: &[crate::model::BarDatum],
    bar_color: &str,
    text_color: &str,
    muted_color: &str,
) -> String {
    let max_val = data
        .iter()
        .map(|d| d.value.abs())
        .fold(1.0_f64, f64::max);
    let count = data.len().max(1);
    let chart_w = 460.0_f64;
    let chart_h = 240.0_f64;
    let plot_x = 34.0;
    let plot_y = 44.0;
    let plot_w = chart_w - 56.0;
    let plot_h = 156.0;
    let slot = plot_w / count as f64;
    let bar_w = (slot * 0.56).clamp(18.0, 74.0);

    let mut bars = String::new();
    for (i, d) in data.iter().enumerate() {
        let ratio = (d.value.max(0.0) / max_val).clamp(0.02, 1.0);
        let h = plot_h * ratio;
        let x = plot_x + (i as f64) * slot + (slot - bar_w) / 2.0;
        let y = plot_y + plot_h - h;
        let cx = x + bar_w / 2.0;
        let val_label = if (d.value - d.value.round()).abs() < 0.05 {
            format!("{}", d.value.round() as i64)
        } else {
            format!("{:.1}", d.value)
        };
        bars.push_str(&format!(
            "<rect x=\"{x:.1}\" y=\"{y:.1}\" width=\"{bar_w:.1}\" height=\"{h:.1}\" rx=\"6\" fill=\"{bar_color}\" opacity=\"0.9\"/>\
             <text x=\"{cx:.1}\" y=\"{:.1}\" text-anchor=\"middle\" font-size=\"12\" font-weight=\"600\" fill=\"{text_color}\">{}</text>\
             <text x=\"{cx:.1}\" y=\"{:.1}\" text-anchor=\"middle\" font-size=\"12\" fill=\"{muted_color}\">{}</text>",
            y - 6.0,
            escape_html(&val_label),
            plot_y + plot_h + 20.0,
            escape_html(&d.label),
        ));
    }

    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {chart_w} {chart_h}\" style=\"width:100%;height:100%\">\
         <text x=\"{plot_x}\" y=\"22\" font-size=\"15\" font-weight=\"700\" fill=\"{text_color}\">{}</text>\
         <line x1=\"{plot_x}\" y1=\"{:.1}\" x2=\"{:.1}\" y2=\"{:.1}\" stroke=\"{muted_color}\" stroke-opacity=\"0.3\" stroke-width=\"1\"/>\
         {bars}</svg>",
        escape_html(title),
        plot_y + plot_h,
        plot_x + plot_w,
        plot_y + plot_h,
    )
}

/// Export the Slideways deck into genuine 16:9 PDF 1.4 bytes via `boredroom-pdf`.
pub fn export_deck_pdf(deck: &RichSlideDeck) -> Vec<u8> {
    let palette = theme_palette(deck.theme);
    let bg = RgbColor::from_hex(palette.bg_hex).unwrap_or(RgbColor::WHITE);
    let default_accent = RgbColor::from_hex(palette.accent_hex).unwrap_or(RgbColor::OCEAN_600);
    let text_col = RgbColor::from_hex(palette.text_hex).unwrap_or(RgbColor::SLATE_900);

    let pdf_slides: Vec<PdfSlide> = deck
        .slides
        .iter()
        .map(|s| rich_slide_to_pdf(s, bg, default_accent, text_col))
        .collect();

    generate_slides_pdf(&deck.title, &pdf_slides)
}

fn rich_slide_to_pdf(
    s: &RichSlide,
    bg: RgbColor,
    default_accent: RgbColor,
    text_col: RgbColor,
) -> PdfSlide {
    let accent = s
        .accent_override
        .as_deref()
        .and_then(RgbColor::from_hex)
        .unwrap_or(default_accent);

    let pdf_layout = if s.extra_layout.as_deref() == Some("section") {
        PdfSlideLayout::Section
    } else {
        match s.layout {
            CoreSlideLayout::TitleSlide => PdfSlideLayout::Title,
            CoreSlideLayout::TwoColumn => PdfSlideLayout::TwoColumn,
            CoreSlideLayout::BigNumber => PdfSlideLayout::BigStat,
            _ => PdfSlideLayout::Content,
        }
    };

    let mut bullets = s.bullets.clone();
    if bullets.is_empty() {
        for el in &s.elements {
            match el.effective_kind() {
                RichElementKind::BulletList => bullets.extend(el.bullet_lines()),
                RichElementKind::BarChart => {
                    let summary: Vec<String> = el
                        .chart_data
                        .iter()
                        .map(|d| format!("{}: {}", d.label, d.value))
                        .collect();
                    if !summary.is_empty() {
                        bullets.push(format!("{} — {}", el.chart_title, summary.join(" | ")));
                    }
                }
                RichElementKind::Table => {
                    for row in el.table_rows.iter().take(4) {
                        bullets.push(row.join(" | "));
                    }
                }
                _ => {}
            }
        }
    }

    let mut ps = PdfSlide::new(s.display_title())
        .with_theme(bg, accent, text_col)
        .with_layout(pdf_layout)
        .with_bullets(bullets);

    if !s.subtitle.trim().is_empty() {
        ps = ps.with_subtitle(s.subtitle.clone());
    }
    if !s.speaker_notes.trim().is_empty() {
        ps = ps.with_notes(s.speaker_notes.clone());
    }

    for el in &s.elements {
        match el.effective_kind() {
            RichElementKind::RoundedCard
            | RichElementKind::PillBadge
            | RichElementKind::Circle
            | RichElementKind::MetricCard => {
                if el.role.as_deref() == Some("title") {
                    continue;
                }
                let fill = el
                    .fill_color
                    .as_deref()
                    .and_then(RgbColor::from_hex)
                    .or(Some(RgbColor::OCEAN_50));
                let lbl = el.content.lines().next().unwrap_or("").trim();
                ps = ps.with_shape(PdfSlideShape {
                    x: el.x as f32,
                    y: el.y as f32,
                    width: el.w as f32,
                    height: el.h as f32,
                    fill,
                    stroke: Some(accent),
                    label: if lbl.is_empty() {
                        None
                    } else {
                        Some(lbl.to_string())
                    },
                    text_color: Some(RgbColor::SLATE_900),
                });
            }
            _ => {}
        }
    }

    ps
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{new_slide_from_preset, LayoutPreset, SlideTransition};

    #[test]
    fn html_export_contains_slides_transitions_and_svg_chart() {
        let mut deck = RichSlideDeck::default();
        deck.title = "Executive <Demo>".into();
        deck.transition = SlideTransition::DramaticSpin;
        deck.slides.push(new_slide_from_preset(LayoutPreset::ChartVisual));

        let html = export_deck_html(&deck);
        assert!(html.contains("<!DOCTYPE html>"));
        assert!(html.contains("Executive &lt;Demo&gt;"));
        assert!(html.contains("tr-dramatic_spin"));
        assert!(html.contains("<svg "));
        assert!(html.contains("toggleLaser"));
    }

    #[test]
    fn pdf_export_produces_valid_multipage_pdf() {
        let mut deck = RichSlideDeck::default();
        deck.slides.push(new_slide_from_preset(LayoutPreset::Bullets));
        let pdf = export_deck_pdf(&deck);
        assert!(pdf.starts_with(b"%PDF-1.4\n"));
        let parsed = boredroom_pdf::parse_pdf(&pdf).expect("exported PDF must parse cleanly");
        assert_eq!(parsed.page_count(), 2);
    }
}
