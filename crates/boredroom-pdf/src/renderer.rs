//! Pure-Rust PDF-to-SVG page renderer with zoom, smart dark reading mode,
//! search match highlights, and user annotation overlays (highlights, underlines, sticky notes).

use std::fmt::Write as FmtWrite;

use crate::types::{
    GraphicOp, ParsedPage, ParsedPdf, PathCommand, PdfAnnotationKind, RenderOptions,
};

/// Renders a single page of a `ParsedPdf` into a crisp, self-contained SVG string.
pub fn render_page_svg(pdf: &ParsedPdf, page_index: usize, options: &RenderOptions) -> String {
    let Some(page) = pdf.pages.get(page_index) else {
        return render_missing_page_svg(page_index, options);
    };

    let scale = options.scale.clamp(0.15, 6.0);
    let w = page.width.max(1.0);
    let h = page.height.max(1.0);
    let out_w = w * scale;
    let out_h = h * scale;

    // Detect if the page already paints a dark full-page background (e.g. a dark slide deck).
    // If so, avoid transforming colors in dark_mode so dark slides keep their intended theme.
    let already_dark_canvas = page_has_dark_background(page);
    let apply_dark_transform = options.dark_mode && !already_dark_canvas;

    let paper_bg = if apply_dark_transform {
        "#1e212a"
    } else {
        "#ffffff"
    };
    let border_stroke = if options.dark_mode {
        "#383e4f"
    } else {
        "#e2e8f0"
    };

    let mut svg = String::with_capacity(8192);
    let _ = write!(
        svg,
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 {w:.2} {h:.2}\" width=\"{out_w:.2}\" height=\"{out_h:.2}\" data-pdf-page=\"{page_index}\" style=\"display:block;user-select:text;\">"
    );

    // Layer 1: Page paper background
    let _ = write!(
        svg,
        "<rect x=\"0\" y=\"0\" width=\"{w:.2}\" height=\"{h:.2}\" fill=\"{paper_bg}\""
    );
    if options.show_page_border {
        let _ = write!(svg, " stroke=\"{border_stroke}\" stroke-width=\"1\"");
    }
    svg.push_str("/>");

    // Layer 2: Vector graphics (rectangles, rules, borders, paths)
    svg.push_str("<g data-layer=\"graphics\">");
    for op in &page.graphics {
        match op {
            GraphicOp::Rect {
                x,
                y,
                width,
                height,
                fill,
                stroke,
                stroke_width,
            } => {
                let fill_attr = match fill {
                    Some(c) => {
                        let mapped = if apply_dark_transform {
                            c.to_dark_reading_color(true)
                        } else {
                            *c
                        };
                        mapped.to_hex()
                    }
                    None => "none".to_string(),
                };
                let stroke_attr = match stroke {
                    Some(c) => {
                        let mapped = if apply_dark_transform {
                            c.to_dark_reading_color(false)
                        } else {
                            *c
                        };
                        mapped.to_hex()
                    }
                    None => "none".to_string(),
                };
                let _ = write!(
                    svg,
                    "<rect x=\"{x:.2}\" y=\"{y:.2}\" width=\"{width:.2}\" height=\"{height:.2}\" fill=\"{fill_attr}\""
                );
                if stroke.is_some() {
                    let _ = write!(
                        svg,
                        " stroke=\"{stroke_attr}\" stroke-width=\"{stroke_width:.2}\""
                    );
                }
                svg.push_str("/>");
            }
            GraphicOp::Path {
                commands,
                fill,
                fill_even_odd,
                stroke,
                stroke_width,
            } => {
                let d = build_svg_path_d(commands);
                if d.is_empty() {
                    continue;
                }
                let fill_attr = match fill {
                    Some(c) => {
                        let mapped = if apply_dark_transform {
                            c.to_dark_reading_color(true)
                        } else {
                            *c
                        };
                        mapped.to_hex()
                    }
                    None => "none".to_string(),
                };
                let _ = write!(svg, "<path d=\"{d}\" fill=\"{fill_attr}\"");
                if *fill_even_odd && fill.is_some() {
                    svg.push_str(" fill-rule=\"evenodd\"");
                }
                if let Some(c) = stroke {
                    let mapped = if apply_dark_transform {
                        c.to_dark_reading_color(false)
                    } else {
                        *c
                    };
                    let _ = write!(
                        svg,
                        " stroke=\"{}\" stroke-width=\"{stroke_width:.2}\" stroke-linecap=\"round\" stroke-linejoin=\"round\"",
                        mapped.to_hex()
                    );
                }
                svg.push_str("/>");
            }
        }
    }
    svg.push_str("</g>");

    // Layer 3: User highlight & underline annotations (behind text for crisp readability)
    if options.show_annotations {
        svg.push_str("<g data-layer=\"annotations-underlay\">");
        for ann in &options.annotations {
            if ann.page_index != page_index {
                continue;
            }
            let color = sanitize_css_color(&ann.color, "#fef08a");
            let id_esc = escape_xml(&ann.id);
            match ann.kind {
                PdfAnnotationKind::Highlight => {
                    let r = ann.bbox;
                    let _ = write!(
                        svg,
                        "<rect data-annotation-id=\"{id_esc}\" x=\"{:.2}\" y=\"{:.2}\" width=\"{:.2}\" height=\"{:.2}\" rx=\"2\" fill=\"{color}\" fill-opacity=\"0.42\">",
                        r.x, r.y, r.width, r.height
                    );
                    if let Some(ref note) = ann.note {
                        if !note.trim().is_empty() {
                            let _ = write!(svg, "<title>{}</title>", escape_xml(note));
                        }
                    }
                    svg.push_str("</rect>");
                }
                PdfAnnotationKind::Underline => {
                    let r = ann.bbox;
                    let uy = r.y + r.height;
                    let _ = write!(
                        svg,
                        "<line data-annotation-id=\"{id_esc}\" x1=\"{:.2}\" y1=\"{uy:.2}\" x2=\"{:.2}\" y2=\"{uy:.2}\" stroke=\"{color}\" stroke-width=\"2\" stroke-linecap=\"round\"/>",
                        r.x,
                        r.x + r.width
                    );
                }
                PdfAnnotationKind::StickyNote => {}
            }
        }
        svg.push_str("</g>");
    }

    // Layer 4: Search match highlight overlays
    let has_search = options
        .search_matches
        .iter()
        .any(|m| m.page_index == page_index)
        || !options.extra_highlights.is_empty();
    if has_search {
        svg.push_str("<g data-layer=\"search-highlights\">");
        for (idx, m) in options.search_matches.iter().enumerate() {
            if m.page_index != page_index {
                continue;
            }
            let is_active = options.active_match_index == Some(idx);
            let fill = if is_active { "#fb923c" } else { "#fde047" };
            let opacity = if is_active { "0.58" } else { "0.42" };
            let r = m.bbox;
            let pad = 1.5;
            let _ = write!(
                svg,
                "<rect data-search-match=\"{idx}\" x=\"{:.2}\" y=\"{:.2}\" width=\"{:.2}\" height=\"{:.2}\" rx=\"2.5\" fill=\"{fill}\" fill-opacity=\"{opacity}\"",
                (r.x - pad).max(0.0),
                (r.y - pad * 0.5).max(0.0),
                r.width + pad * 2.0,
                r.height + pad
            );
            if is_active {
                svg.push_str(" stroke=\"#ea580c\" stroke-width=\"1.2\"");
            }
            svg.push_str("/>");
        }
        for r in &options.extra_highlights {
            let _ = write!(
                svg,
                "<rect x=\"{:.2}\" y=\"{:.2}\" width=\"{:.2}\" height=\"{:.2}\" rx=\"2\" fill=\"#fde047\" fill-opacity=\"0.42\"/>",
                r.x, r.y, r.width, r.height
            );
        }
        svg.push_str("</g>");
    }

    // Layer 5: Positioned text spans
    svg.push_str("<g data-layer=\"text\">");
    for (sidx, span) in page.text_spans.iter().enumerate() {
        if span.text.is_empty() {
            continue;
        }
        let color = if apply_dark_transform {
            span.color.to_dark_reading_color(false)
        } else {
            span.color
        };
        let font_family = css_font_family(&span.font_name, span.monospace);
        let weight = if span.bold { "700" } else { "400" };
        let style = if span.italic { "italic" } else { "normal" };
        let escaped = escape_xml(&span.text);

        let _ = write!(
            svg,
            "<text data-span-idx=\"{sidx}\" x=\"{:.2}\" y=\"{:.2}\" font-family=\"{font_family}\" font-size=\"{:.2}\" font-weight=\"{weight}\" font-style=\"{style}\" fill=\"{}\" xml:space=\"preserve\">{escaped}</text>",
            span.x,
            span.baseline_y,
            span.font_size,
            color.to_hex()
        );
    }
    svg.push_str("</g>");

    // Layer 6: Sticky note pins on top
    if options.show_annotations {
        let sticky_notes: Vec<_> = options
            .annotations
            .iter()
            .filter(|a| a.page_index == page_index && a.kind == PdfAnnotationKind::StickyNote)
            .collect();
        if !sticky_notes.is_empty() {
            svg.push_str("<g data-layer=\"sticky-notes\">");
            for ann in sticky_notes {
                let x = ann.bbox.x;
                let y = ann.bbox.y;
                let size = 18.0;
                let fill = sanitize_css_color(&ann.color, "#fbbf24");
                let id_esc = escape_xml(&ann.id);
                let tooltip = match (&ann.author, &ann.note) {
                    (Some(a), Some(n)) if !a.is_empty() => format!("{a}: {n}"),
                    (_, Some(n)) => n.clone(),
                    _ => "Sticky note".to_string(),
                };
                let _ = write!(
                    svg,
                    "<g data-annotation-id=\"{id_esc}\" transform=\"translate({x:.2},{y:.2})\"><title>{}</title><rect x=\"0\" y=\"0\" width=\"{size:.1}\" height=\"{size:.1}\" rx=\"4\" fill=\"{fill}\" stroke=\"#b45309\" stroke-width=\"1\"/><line x1=\"4\" y1=\"6\" x2=\"14\" y2=\"6\" stroke=\"#78350f\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><line x1=\"4\" y1=\"10\" x2=\"12\" y2=\"10\" stroke=\"#78350f\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><line x1=\"4\" y1=\"14\" x2=\"10\" y2=\"14\" stroke=\"#78350f\" stroke-width=\"1.2\" stroke-linecap=\"round\"/></g>",
                    escape_xml(&tooltip)
                );
            }
            svg.push_str("</g>");
        }
    }

    svg.push_str("</svg>");
    svg
}

/// Renders a compact thumbnail SVG sized to `max_width` pixels (ideal for Squint's page sidebar).
pub fn render_thumbnail_svg(pdf: &ParsedPdf, page_index: usize, max_width: f32) -> String {
    let scale = pdf
        .pages
        .get(page_index)
        .map(|p| (max_width / p.width.max(1.0)).clamp(0.15, 1.0))
        .unwrap_or(0.25);
    let opts = RenderOptions {
        scale,
        show_annotations: false,
        show_page_border: true,
        ..RenderOptions::default()
    };
    render_page_svg(pdf, page_index, &opts)
}

fn render_missing_page_svg(page_index: usize, options: &RenderOptions) -> String {
    let bg = if options.dark_mode { "#1e212a" } else { "#f8fafc" };
    let fg = if options.dark_mode { "#94a3b8" } else { "#475569" };
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 400 220\" width=\"400\" height=\"220\"><rect width=\"400\" height=\"220\" rx=\"8\" fill=\"{bg}\" stroke=\"#cbd5e1\"/><text x=\"200\" y=\"115\" text-anchor=\"middle\" font-family=\"Inter, system-ui, sans-serif\" font-size=\"14\" fill=\"{fg}\">Page {} is not available</text></svg>",
        page_index + 1
    )
}

fn page_has_dark_background(page: &ParsedPage) -> bool {
    let area = page.width * page.height;
    if area <= 1.0 {
        return false;
    }
    for op in page.graphics.iter().take(4) {
        if let GraphicOp::Rect {
            width,
            height,
            fill: Some(c),
            ..
        } = op
        {
            if (width * height) >= area * 0.85 && c.luminance() < 0.35 {
                return true;
            }
        }
    }
    false
}

fn build_svg_path_d(commands: &[PathCommand]) -> String {
    let mut d = String::with_capacity(commands.len() * 16);
    for cmd in commands {
        match *cmd {
            PathCommand::MoveTo(x, y) => {
                let _ = write!(d, "M{x:.2} {y:.2} ");
            }
            PathCommand::LineTo(x, y) => {
                let _ = write!(d, "L{x:.2} {y:.2} ");
            }
            PathCommand::CurveTo(x1, y1, x2, y2, x3, y3) => {
                let _ = write!(d, "C{x1:.2} {y1:.2} {x2:.2} {y2:.2} {x3:.2} {y3:.2} ");
            }
            PathCommand::Close => {
                d.push_str("Z ");
            }
        }
    }
    d.trim_end().to_string()
}

fn css_font_family(pdf_font_name: &str, monospace: bool) -> &'static str {
    if monospace {
        return "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace";
    }
    let lower = pdf_font_name.to_lowercase();
    if lower.contains("times") || lower.contains("serif") || lower.contains("georgia") {
        return "Georgia, 'Times New Roman', serif";
    }
    "Inter, -apple-system, BlinkMacSystemFont, 'Helvetica Neue', Arial, sans-serif"
}

fn sanitize_css_color<'a>(color: &'a str, fallback: &'a str) -> &'a str {
    let c = color.trim();
    if c.starts_with('#')
        && (c.len() == 4 || c.len() == 7 || c.len() == 9)
        && c[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        return c;
    }
    if c.starts_with("rgb(") || c.starts_with("rgba(") {
        if !c.contains(['"', '\'', '<', '>', ';']) {
            return c;
        }
    }
    fallback
}

fn escape_xml(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c if c.is_control() && c != '\t' && c != '\n' => {}
            c => out.push(c),
        }
    }
    out
}
