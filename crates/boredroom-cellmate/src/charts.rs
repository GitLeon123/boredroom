use crate::model::Selection;
use boredroom_core::{ChartKind, SheetChart, SpreadsheetSheet};
use boredroom_formulas::{CellCoord, CellRange, CellValue, FormulaEngine};

const PALETTE: &[&str] = &[
    "#0071E3", "#1D9A6C", "#C97A00", "#D93025", "#7C3AED", "#0891B2", "#65A30D", "#BE185D",
];

#[derive(Debug, Clone, PartialEq)]
pub struct ChartPoint {
    pub label: String,
    pub value: f64,
}

/// Extract `(label, value)` series points for a `SheetChart` directly from the live `FormulaEngine`.
pub fn extract_chart_points(engine: &FormulaEngine, chart: &SheetChart) -> Vec<ChartPoint> {
    let labels = read_range_labels(engine, &chart.label_range);
    let values = read_range_numbers(engine, &chart.value_range);
    let count = values.len();
    let mut points = Vec::with_capacity(count);
    for (idx, val) in values.into_iter().enumerate() {
        let label = labels
            .get(idx)
            .filter(|s| !s.is_empty())
            .cloned()
            .unwrap_or_else(|| format!("Item {}", idx + 1));
        points.push(ChartPoint { label, value: val });
    }
    points
}

/// Infer `(label_range, value_range)` from a user's current grid selection.
pub fn infer_chart_ranges_from_selection(
    _sheet: &SpreadsheetSheet,
    sel: Selection,
) -> (String, String) {
    let (r0, c0, r1, c1) = sel.bounds();
    if c1 > c0 {
        let lbl = format!(
            "{}:{}",
            CellCoord::new(r0, c0).to_a1(),
            CellCoord::new(r1, c0).to_a1()
        );
        let val = format!(
            "{}:{}",
            CellCoord::new(r0, c1).to_a1(),
            CellCoord::new(r1, c1).to_a1()
        );
        (lbl, val)
    } else {
        let rng = sel.to_a1_range();
        // If single column selected and c0 > 0, use column to the left for labels
        if c0 > 0 {
            let lbl = format!(
                "{}:{}",
                CellCoord::new(r0, c0 - 1).to_a1(),
                CellCoord::new(r1, c0 - 1).to_a1()
            );
            (lbl, rng)
        } else {
            (rng.clone(), rng)
        }
    }
}

fn read_range_labels(engine: &FormulaEngine, range_str: &str) -> Vec<String> {
    let coords = parse_coords(range_str);
    coords
        .into_iter()
        .map(|c| engine.get_value(c).to_display_string())
        .collect()
}

fn read_range_numbers(engine: &FormulaEngine, range_str: &str) -> Vec<f64> {
    let coords = parse_coords(range_str);
    coords
        .into_iter()
        .filter_map(|c| match engine.get_value(c) {
            CellValue::Number(n) if n.is_finite() => Some(n),
            _ => None,
        })
        .collect()
}

fn parse_coords(s: &str) -> Vec<CellCoord> {
    if let Some(rng) = CellRange::parse(s) {
        rng.iter_coords()
    } else if let Some(single) = CellCoord::from_a1(s) {
        vec![single]
    } else {
        Vec::new()
    }
}

/// Render a live, crisp, theme-aware SVG chart (`Bar`, `Line`, or `Pie` donut).
pub fn render_chart_svg(chart: &SheetChart, points: &[ChartPoint]) -> String {
    if points.is_empty() {
        return r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 190" class="cm-chart-svg">
  <rect x="0" y="0" width="360" height="190" rx="10" fill="transparent"/>
  <text x="180" y="90" text-anchor="middle" font-size="13" font-weight="600" fill="currentColor" opacity="0.65">No numeric data in range</text>
  <text x="180" y="112" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.45">Select numbers (e.g. A2:C6) and click "+ Chart"</text>
</svg>"##
            .to_string();
    }

    match chart.kind {
        ChartKind::Bar => render_bar_svg(points),
        ChartKind::Line => render_line_svg(points),
        ChartKind::Pie => render_pie_svg(points),
    }
}

fn render_bar_svg(points: &[ChartPoint]) -> String {
    let w = 360.0_f64;
    let h = 210.0_f64;
    let pad_l = 46.0;
    let pad_r = 14.0;
    let pad_t = 20.0;
    let pad_b = 46.0;
    let plot_w = w - pad_l - pad_r;
    let plot_h = h - pad_t - pad_b;

    let min_val = points
        .iter()
        .map(|p| p.value)
        .fold(0.0_f64, f64::min)
        .min(0.0);
    let max_val = points
        .iter()
        .map(|p| p.value)
        .fold(0.0_f64, f64::max)
        .max(1.0);
    let span = (max_val - min_val).max(1e-6);

    let y_of = |v: f64| pad_t + plot_h * (1.0 - (v - min_val) / span);
    let zero_y = y_of(0.0);

    let mut out = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" class="cm-chart-svg">"#
    );

    // Subtle horizontal gridlines (4 levels)
    for i in 0..=3 {
        let frac = i as f64 / 3.0;
        let val = min_val + span * frac;
        let y = y_of(val);
        out.push_str(&format!(
            r#"<line x1="{pad_l:.1}" y1="{y:.1}" x2="{:.1}" y2="{y:.1}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="3 3"/>"#,
            w - pad_r
        ));
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{:.1}" text-anchor="end" font-size="9.5" fill="currentColor" opacity="0.55">{}</text>"#,
            pad_l - 6.0,
            y + 3.0,
            compact_num(val)
        ));
    }

    // Zero baseline
    out.push_str(&format!(
        r#"<line x1="{pad_l:.1}" y1="{zero_y:.1}" x2="{:.1}" y2="{zero_y:.1}" stroke="currentColor" stroke-opacity="0.22"/>"#,
        w - pad_r
    ));

    let n = points.len().max(1);
    let slot = plot_w / n as f64;
    let bar_w = (slot * 0.62).clamp(10.0, 44.0);

    for (idx, pt) in points.iter().enumerate() {
        let cx = pad_l + slot * (idx as f64 + 0.5);
        let x = cx - bar_w / 2.0;
        let vy = y_of(pt.value);
        let (y, bh) = if pt.value >= 0.0 {
            (vy, (zero_y - vy).max(2.0))
        } else {
            (zero_y, (vy - zero_y).max(2.0))
        };
        let color = PALETTE[idx % PALETTE.len()];
        out.push_str(&format!(
            r#"<rect x="{x:.1}" y="{y:.1}" width="{bar_w:.1}" height="{bh:.1}" rx="4" fill="{color}" fill-opacity="0.9"><title>{}: {}</title></rect>"#,
            xml_escape(&pt.label),
            compact_num(pt.value)
        ));
        // Value above bar
        let val_y = if pt.value >= 0.0 { y - 4.0 } else { y + bh + 10.0 };
        out.push_str(&format!(
            r#"<text x="{cx:.1}" y="{val_y:.1}" text-anchor="middle" font-size="9" font-weight="600" fill="currentColor" opacity="0.78">{}</text>"#,
            compact_num(pt.value)
        ));
        // Slot-aware truncated X label so adjacent bar labels never touch
        let max_chars = ((slot - 10.0) / 5.6).floor().clamp(4.0, 9.0) as usize;
        let short_lbl = truncate_label(&pt.label, max_chars);
        out.push_str(&format!(
            r#"<text x="{cx:.1}" y="{:.1}" text-anchor="middle" font-size="8.8" fill="currentColor" opacity="0.68">{}</text>"#,
            h - 14.0,
            xml_escape(&short_lbl)
        ));
    }

    out.push_str("</svg>");
    out
}

fn render_line_svg(points: &[ChartPoint]) -> String {
    let w = 360.0_f64;
    let h = 210.0_f64;
    let pad_l = 46.0;
    let pad_r = 18.0;
    let pad_t = 20.0;
    let pad_b = 46.0;
    let plot_w = w - pad_l - pad_r;
    let plot_h = h - pad_t - pad_b;

    let min_val = points
        .iter()
        .map(|p| p.value)
        .fold(f64::INFINITY, f64::min)
        .min(0.0);
    let max_val = points
        .iter()
        .map(|p| p.value)
        .fold(f64::NEG_INFINITY, f64::max);
    let span = (max_val - min_val).max(1.0);

    let y_of = |v: f64| pad_t + plot_h * (1.0 - (v - min_val) / span);
    let n = points.len();
    let x_of = |idx: usize| {
        if n <= 1 {
            pad_l + plot_w / 2.0
        } else {
            pad_l + plot_w * (idx as f64 / (n - 1) as f64)
        }
    };

    let mut out = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" class="cm-chart-svg">"#
    );

    for i in 0..=3 {
        let val = min_val + span * (i as f64 / 3.0);
        let y = y_of(val);
        out.push_str(&format!(
            r#"<line x1="{pad_l:.1}" y1="{y:.1}" x2="{:.1}" y2="{y:.1}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="3 3"/>"#,
            w - pad_r
        ));
        out.push_str(&format!(
            r#"<text x="{:.1}" y="{:.1}" text-anchor="end" font-size="9.5" fill="currentColor" opacity="0.55">{}</text>"#,
            pad_l - 6.0,
            y + 3.0,
            compact_num(val)
        ));
    }

    let coords: Vec<(f64, f64)> = points
        .iter()
        .enumerate()
        .map(|(i, p)| (x_of(i), y_of(p.value)))
        .collect();

    // Area fill polygon
    if coords.len() >= 2 {
        let base_y = pad_t + plot_h;
        let mut poly = format!("{:.1},{base_y:.1} ", coords[0].0);
        for (x, y) in &coords {
            poly.push_str(&format!("{x:.1},{y:.1} "));
        }
        poly.push_str(&format!("{:.1},{base_y:.1}", coords.last().unwrap().0));
        out.push_str(&format!(
            r#"<polygon points="{poly}" fill="var(--accent, #2563eb)" fill-opacity="0.13"/>"#
        ));

        let line_pts: String = coords
            .iter()
            .map(|(x, y)| format!("{x:.1},{y:.1}"))
            .collect::<Vec<_>>()
            .join(" ");
        out.push_str(&format!(
            r#"<polyline fill="none" stroke="var(--accent, #2563eb)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="{line_pts}"/>"#
        ));
    }

    for (idx, ((x, y), pt)) in coords.iter().zip(points.iter()).enumerate() {
        out.push_str(&format!(
            r#"<circle cx="{x:.1}" cy="{y:.1}" r="4" fill="var(--bg-surface, #fff)" stroke="var(--accent, #2563eb)" stroke-width="2.2"><title>{}: {}</title></circle>"#,
            xml_escape(&pt.label),
            compact_num(pt.value)
        ));
        let slot = plot_w / n.max(1) as f64;
        let max_chars = ((slot - 10.0) / 5.6).floor().clamp(4.0, 9.0) as usize;
        let short_lbl = truncate_label(&pt.label, max_chars);
        let step_skip = if n > 8 { 2 } else { 1 };
        if idx % step_skip == 0 || idx == n - 1 {
            out.push_str(&format!(
                r#"<text x="{x:.1}" y="{:.1}" text-anchor="middle" font-size="8.8" fill="currentColor" opacity="0.68">{}</text>"#,
                h - 14.0,
                xml_escape(&short_lbl)
            ));
        }
    }

    out.push_str("</svg>");
    out
}

fn render_pie_svg(points: &[ChartPoint]) -> String {
    let w = 360.0_f64;
    let h = 210.0_f64;
    let cx = 104.0_f64;
    let cy = 105.0_f64;
    let r_out = 76.0_f64;
    let r_in = 42.0_f64;

    let pos_pts: Vec<&ChartPoint> = points.iter().filter(|p| p.value.abs() > 1e-9).collect();
    let total: f64 = pos_pts.iter().map(|p| p.value.abs()).sum();
    if total <= 1e-9 {
        return render_bar_svg(points);
    }

    let mut out = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" class="cm-chart-svg">"#
    );

    let mut angle = -std::f64::consts::FRAC_PI_2;
    for (idx, pt) in pos_pts.iter().enumerate() {
        let frac = pt.value.abs() / total;
        let sweep = (frac * std::f64::consts::TAU).min(std::f64::consts::TAU - 0.001);
        let next_angle = angle + sweep;
        let large_arc = if sweep > std::f64::consts::PI { 1 } else { 0 };

        let x1 = cx + r_out * angle.cos();
        let y1 = cy + r_out * angle.sin();
        let x2 = cx + r_out * next_angle.cos();
        let y2 = cy + r_out * next_angle.sin();
        let x3 = cx + r_in * next_angle.cos();
        let y3 = cy + r_in * next_angle.sin();
        let x4 = cx + r_in * angle.cos();
        let y4 = cy + r_in * angle.sin();

        let color = PALETTE[idx % PALETTE.len()];
        let d = format!(
            "M {x1:.2} {y1:.2} A {r_out:.2} {r_out:.2} 0 {large_arc} 1 {x2:.2} {y2:.2} L {x3:.2} {y3:.2} A {r_in:.2} {r_in:.2} 0 {large_arc} 0 {x4:.2} {y4:.2} Z"
        );
        out.push_str(&format!(
            r#"<path d="{d}" fill="{color}" stroke="var(--bg-surface, #fff)" stroke-width="1.5"><title>{}: {} ({:.1}%)</title></path>"#,
            xml_escape(&pt.label),
            compact_num(pt.value),
            frac * 100.0
        ));
        angle = next_angle;
    }

    // Center total readout
    out.push_str(&format!(
        r#"<text x="{cx:.1}" y="{:.1}" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.55">Total</text>"#,
        cy - 4.0
    ));
    out.push_str(&format!(
        r#"<text x="{cx:.1}" y="{:.1}" text-anchor="middle" font-size="13" font-weight="700" fill="currentColor">{}</text>"#,
        cy + 13.0,
        compact_num(total)
    ));

    // Legend on right side (up to 7 items)
    for (idx, pt) in pos_pts.iter().take(7).enumerate() {
        let ly = 30.0 + idx as f64 * 24.0;
        let color = PALETTE[idx % PALETTE.len()];
        let pct = (pt.value.abs() / total) * 100.0;
        let label = truncate_label(&pt.label, 14);
        out.push_str(&format!(
            r#"<rect x="200" y="{:.1}" width="10" height="10" rx="3" fill="{color}"/>"#,
            ly - 8.5
        ));
        out.push_str(&format!(
            r#"<text x="216" y="{ly:.1}" font-size="10.5" fill="currentColor" opacity="0.82">{}</text>"#,
            xml_escape(&label)
        ));
        out.push_str(&format!(
            r#"<text x="352" y="{ly:.1}" text-anchor="end" font-size="10" font-weight="600" fill="currentColor" opacity="0.58">{pct:.0}%</text>"#
        ));
    }

    out.push_str("</svg>");
    out
}

fn compact_num(n: f64) -> String {
    let abs = n.abs();
    if abs >= 1_000_000.0 {
        format!("{:.1}M", n / 1_000_000.0)
    } else if abs >= 10_000.0 {
        format!("{:.1}k", n / 1_000.0)
    } else if (n.fract()).abs() < 1e-6 {
        format!("{}", n.round() as i64)
    } else {
        format!("{n:.1}")
    }
}

fn truncate_label(s: &str, max_chars: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max_chars {
        s.to_string()
    } else {
        let trimmed: String = chars[..max_chars.saturating_sub(1)].iter().collect();
        let mut out = trimmed.trim_end().to_string();
        out.push('…');
        out
    }
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
