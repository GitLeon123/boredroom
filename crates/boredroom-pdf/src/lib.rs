//! Pure-Rust PDF generator, parser, text extractor, full-text search, and SVG renderer
//! for Boredroom (compiles cleanly to both native x86_64 and `wasm32-unknown-unknown`
//! with zero C and zero JS dependencies).

pub mod encoding;
pub mod error;
pub mod generator;
pub mod parser;
pub mod renderer;
pub mod types;

use base64::Engine as _;

pub use encoding::BuiltinFont;
pub use error::PdfError;
pub use generator::{
    generate_document_pdf, generate_sample_boredroom_pdf, generate_slides_pdf,
    generate_spreadsheet_pdf, PdfDocumentBuilder, PdfPageCanvas, TextAlign, LETTER_HEIGHT,
    LETTER_WIDTH, SLIDE_HEIGHT, SLIDE_WIDTH,
};
pub use parser::{extract_all_text, parse_pdf, search_pdf};
pub use renderer::{render_page_svg, render_thumbnail_svg};
pub use types::{
    GraphicOp, ParsedPage, ParsedPdf, PathCommand, PdfAnnotation, PdfAnnotationKind, PdfDocBlock,
    PdfMetadata, PdfRect, PdfSearchMatch, PdfSlide, PdfSlideShape, RenderOptions, RgbColor,
    SlideLayout, TextSpan,
};

/// Encodes raw PDF bytes to standard Base64 (for VirtualDrive / CrossAppEvent handoffs).
pub fn pdf_to_base64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// Decodes a Base64-encoded PDF string (optionally stripping a `data:application/pdf;base64,` prefix).
pub fn pdf_from_base64(b64: &str) -> Result<Vec<u8>, PdfError> {
    let clean = b64
        .trim()
        .strip_prefix("data:application/pdf;base64,")
        .unwrap_or(b64.trim());
    base64::engine::general_purpose::STANDARD
        .decode(clean)
        .map_err(|e| PdfError::invalid_base64(e.to_string()))
}

/// Convenience helper: decodes Base64 and parses the PDF in one step.
pub fn parse_pdf_base64(b64: &str) -> Result<ParsedPdf, PdfError> {
    let bytes = pdf_from_base64(b64)?;
    parse_pdf(&bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;

    fn assert_valid_pdf14_structure(bytes: &[u8]) {
        assert!(
            bytes.starts_with(b"%PDF-1.4\n"),
            "PDF must begin with %PDF-1.4 header"
        );
        let tail = String::from_utf8_lossy(&bytes[bytes.len().saturating_sub(256)..]);
        assert!(tail.contains("trailer"), "PDF must contain trailer");
        assert!(tail.contains("startxref"), "PDF must contain startxref");
        assert!(tail.trim_end().ends_with("%%EOF"), "PDF must end with %%EOF");

        // Verify xref table presence, exact startxref raw byte pointer, and 20-byte entry alignment
        let xref_pos = bytes
            .windows(6)
            .rposition(|w| w == b"\nxref\n")
            .map(|p| p + 1)
            .expect("PDF must contain xref table");
        let after_xref = String::from_utf8_lossy(&bytes[xref_pos..]);
        assert!(
            after_xref.contains("0000000000 65535 f \n"),
            "xref entry 0 must be exact 20-byte free entry"
        );
        let expected_startxref = format!("startxref\n{xref_pos}\n%%EOF");
        assert!(
            tail.contains(&expected_startxref),
            "startxref offset must point exactly to xref table ({xref_pos})"
        );
        // Verify every `n` xref entry offset points directly to `<id> 0 obj`
        let mut obj_num = 0usize;
        for line in after_xref.lines().skip(2) {
            if line.starts_with("trailer") {
                break;
            }
            assert_eq!(line.len(), 19, "xref entry (minus LF) must be 19 bytes: {line:?}");
            if line.ends_with(" n ") {
                let offset: usize = line[..10].parse().expect("valid 10-digit xref offset");
                let expected_hdr = format!("{obj_num} 0 obj");
                assert!(
                    bytes[offset..].starts_with(expected_hdr.as_bytes()),
                    "xref entry {obj_num} at {offset} does not start with {expected_hdr:?}"
                );
            }
            obj_num += 1;
        }
    }

    #[test]
    fn roundtrip_sample_boredroom_handbook_is_3_pages() {
        let bytes = generate_sample_boredroom_pdf();
        assert_valid_pdf14_structure(&bytes);

        let parsed = parse_pdf(&bytes).expect("sample handbook should parse cleanly");
        assert_eq!(parsed.version, "1.4");
        assert_eq!(parsed.page_count(), 3, "handbook must be exactly 3 pages");
        assert_eq!(
            parsed.metadata.title.as_deref(),
            Some("Boredroom Employee Handbook & Quarterly Synergy Report")
        );
        assert_eq!(
            parsed.metadata.author.as_deref(),
            Some("Boredroom Office of Executive Synergy")
        );

        let texts = extract_all_text(&parsed);
        assert_eq!(texts.len(), 3);
        assert!(texts[0].contains("Welcome to Boredroom"));
        assert!(texts[0].contains("Q4 Executive Synergy Dashboard"));
        assert!(texts[0].contains("1,847 L"));
        assert!(texts[0].contains("Page 1 of 3"));

        assert!(texts[1].contains("Suite Etiquette"));
        assert!(texts[1].contains("Cellmate (Spreadsheets)"));
        assert!(texts[1].contains("First-Week Onboarding Checklist"));
        assert!(texts[1].contains("Page 2 of 3"));

        assert!(texts[2].contains("Emergency Protocols"));
        assert!(texts[2].contains("trigger_confetti();"));
        assert!(texts[2].contains("Standing Desk Hammock"));
        assert!(texts[2].contains("Page 3 of 3"));

        // Full-text search across pages
        let hits = search_pdf(&parsed, "synergy");
        assert!(hits.len() >= 4, "expected multiple synergy hits, got {}", hits.len());
        assert!(hits.iter().any(|h| h.page_index == 0));
        assert!(hits.iter().any(|h| h.page_index == 2));
        for h in &hits {
            assert!(h.bbox.width > 0.0 && h.bbox.height > 0.0);
            assert!(!h.snippet.is_empty());
        }

        // SVG rendering with search highlights, dark mode, zoom, and user annotations
        let opts = RenderOptions {
            scale: 1.5,
            dark_mode: true,
            search_matches: hits,
            active_match_index: Some(0),
            annotations: vec![
                PdfAnnotation {
                    id: "ann-hl-1".into(),
                    page_index: 0,
                    kind: PdfAnnotationKind::Highlight,
                    bbox: PdfRect::new(52.0, 200.0, 180.0, 14.0),
                    color: "#fef08a".into(),
                    note: Some("Very important synergy clause".into()),
                    author: Some("Alice".into()),
                },
                PdfAnnotation {
                    id: "ann-note-1".into(),
                    page_index: 0,
                    kind: PdfAnnotationKind::StickyNote,
                    bbox: PdfRect::new(480.0, 210.0, 18.0, 18.0),
                    color: "#fbbf24".into(),
                    note: Some("Check Q4 espresso budget!".into()),
                    author: Some("Bob".into()),
                },
            ],
            ..RenderOptions::default()
        };
        let svg = render_page_svg(&parsed, 0, &opts);
        assert!(svg.starts_with("<svg xmlns=\"http://www.w3.org/2000/svg\""));
        assert!(svg.ends_with("</svg>"));
        assert!(svg.contains("width=\"918.00\"")); // 612 * 1.5
        assert!(svg.contains("data-search-match=\"0\""));
        assert!(svg.contains("data-annotation-id=\"ann-hl-1\""));
        assert!(svg.contains("data-annotation-id=\"ann-note-1\""));
        assert!(svg.contains("Welcome to Boredroom"));

        let thumb = render_thumbnail_svg(&parsed, 1, 140.0);
        assert!(thumb.starts_with("<svg ") && thumb.ends_with("</svg>"));
    }

    #[test]
    fn roundtrip_typo_document_all_block_types_and_multipage() {
        let mut blocks = vec![
            PdfDocBlock::Heading {
                level: 1,
                text: "Q4 Architecture Review — Draft".into(),
            },
            PdfDocBlock::Paragraph(
                "This paragraph tests word wrapping, smart quotes \u{201C}like these\u{201D}, parentheses (nested cleanly), currency \u{20AC}100, and long sentences that wrap smoothly across multiple lines without overflowing page margins.".into(),
            ),
            PdfDocBlock::Heading {
                level: 2,
                text: "Action Items".into(),
            },
            PdfDocBlock::BulletItem("Ship pure-Rust PDF generator with zero JS".into()),
            PdfDocBlock::NumberedItem {
                index: 1,
                text: "Verify round-trip text extraction".into(),
            },
            PdfDocBlock::CheckItem {
                checked: true,
                text: "Completed initial Typo export layout".into(),
            },
            PdfDocBlock::CheckItem {
                checked: false,
                text: "Schedule totally unnecessary alignment meeting".into(),
            },
            PdfDocBlock::Quote("Draft first, apologize later.".into()),
            PdfDocBlock::Callout {
                label: "TIP".into(),
                title: "Keyboard Ninja".into(),
                body: "Use Cmd/Ctrl+K to teleport anywhere in Boredroom.".into(),
            },
            PdfDocBlock::CodeBlock("fn main() {\n    println!(\"Hello Boredroom\");\n}".into()),
            PdfDocBlock::Divider,
            PdfDocBlock::Table {
                headers: vec!["Module".into(), "Status".into(), "Coverage".into()],
                rows: vec![
                    vec!["generator.rs".into(), "Ready".into(), "100%".into()],
                    vec!["parser.rs".into(), "Ready".into(), "100%".into()],
                    vec!["renderer.rs".into(), "Ready".into(), "100%".into()],
                ],
            },
        ];
        // Add extra paragraphs to guarantee multi-page pagination
        for i in 1..=18 {
            blocks.push(PdfDocBlock::Paragraph(format!(
                "Extended review paragraph #{i}: ensuring clean automatic page breaks, running headers on subsequent pages, and consistent footers across the entire Typo document export."
            )));
        }

        let pdf_bytes = generate_document_pdf(
            "Typo Master Specification",
            "Draft first, apologize later",
            &blocks,
        );
        assert_valid_pdf14_structure(&pdf_bytes);

        let parsed = parse_pdf(&pdf_bytes).expect("Typo PDF should parse");
        assert!(
            parsed.page_count() >= 2,
            "expected multi-page document, got {}",
            parsed.page_count()
        );
        assert_eq!(
            parsed.metadata.title.as_deref(),
            Some("Typo Master Specification")
        );

        let all_text = extract_all_text(&parsed).join("\n");
        assert!(all_text.contains("Q4 Architecture Review \u{2014} Draft"));
        assert!(all_text.contains("\u{201C}like these\u{201D}"));
        assert!(all_text.contains("(nested cleanly)"));
        assert!(all_text.contains("\u{20AC}100"));
        assert!(all_text.contains("Draft first, apologize later."));
        assert!(all_text.contains("println!(\"Hello Boredroom\");"));
        assert!(all_text.contains("generator.rs"));
        assert!(all_text.contains("Extended review paragraph #18"));

        let hits = search_pdf(&parsed, "Hello Boredroom");
        assert_eq!(hits.len(), 1);

        let svg = render_page_svg(&parsed, 0, &RenderOptions::default());
        assert!(svg.contains("Typo Master Specification"));
    }

    #[test]
    fn roundtrip_cellmate_spreadsheet_landscape_and_pagination() {
        let headers = vec![
            "Department".into(),
            "Q1 Budget".into(),
            "Q2 Budget".into(),
            "Q3 Budget".into(),
            "Q4 Budget".into(),
            "Annual Total".into(),
            "Owner".into(),
        ];
        let rows: Vec<Vec<String>> = (1..=35)
            .map(|i| {
                vec![
                    format!("Team Synergy #{i}"),
                    format!("${},000", 10 + i),
                    format!("${},500", 12 + i),
                    format!("${},200", 14 + i),
                    format!("${},800", 16 + i),
                    format!("${},500", 53 + i * 4),
                    format!("Manager {i}"),
                ]
            })
            .collect();

        let bytes = generate_spreadsheet_pdf("Annual Synergy Budget", &headers, &rows);
        assert_valid_pdf14_structure(&bytes);

        let parsed = parse_pdf(&bytes).expect("Cellmate PDF should parse");
        assert!(
            parsed.page_count() >= 2,
            "35 rows should paginate across multiple pages"
        );
        // > 5 columns triggers landscape orientation (792 x 612)
        assert!((parsed.pages[0].width - LETTER_HEIGHT).abs() < 1.0);
        assert!((parsed.pages[0].height - LETTER_WIDTH).abs() < 1.0);

        let texts = extract_all_text(&parsed);
        // Header repeated on page 2
        assert!(texts[0].contains("Department"));
        assert!(texts[1].contains("Department"));
        assert!(texts.join("\n").contains("Team Synergy #35"));

        let hits = search_pdf(&parsed, "Team Synergy #25");
        assert_eq!(hits.len(), 1);

        let svg = render_page_svg(&parsed, 0, &RenderOptions::default());
        assert!(svg.contains("Annual Synergy Budget"));
    }

    #[test]
    fn roundtrip_slideways_presentation_16_9() {
        let slides = vec![
            PdfSlide::new("Q4 Executive Synergy Deck")
                .with_subtitle("Turning 3 bullet points into a 45-minute epic")
                .with_theme(RgbColor::SLATE_900, RgbColor::OCEAN_600, RgbColor::WHITE)
                .with_layout(SlideLayout::Title)
                .with_notes("Remember to pause dramatically for applause."),
            PdfSlide::new("Key Takeaways")
                .with_bullets([
                    "Pure Rust compiles cleanly to WebAssembly",
                    "Zero external JS PDF libraries required",
                    "Espresso consumption correlates with shipping velocity",
                ])
                .with_layout(SlideLayout::Content)
                .with_shape(PdfSlideShape {
                    x: 700.0,
                    y: 120.0,
                    width: 196.0,
                    height: 110.0,
                    fill: Some(RgbColor::OCEAN_50),
                    stroke: Some(RgbColor::OCEAN_600),
                    label: Some("KPI: 60 FPS".into()),
                    text_color: Some(RgbColor::SLATE_900),
                }),
            PdfSlide::new("Growth Milestone")
                .with_subtitle("Year-over-year synergy acceleration")
                .with_bullets(["+412%", "Driven entirely by nicer rounded corners"])
                .with_layout(SlideLayout::BigStat),
            PdfSlide::new("Comparison Matrix")
                .with_bullets([
                    "Before: 14 browser tabs",
                    "Before: Slow cloud spinners",
                    "After: Instant Rust WASM",
                    "After: Offline-first IndexedDB",
                ])
                .with_layout(SlideLayout::TwoColumn),
        ];

        let bytes = generate_slides_pdf("Q4 Pitch Deck", &slides);
        assert_valid_pdf14_structure(&bytes);

        let parsed = parse_pdf(&bytes).expect("Slideways PDF should parse");
        assert_eq!(parsed.page_count(), 4);
        assert!((parsed.pages[0].width - SLIDE_WIDTH).abs() < 1.0);
        assert!((parsed.pages[0].height - SLIDE_HEIGHT).abs() < 1.0);

        let texts = extract_all_text(&parsed);
        assert!(texts[0].contains("Q4 Executive Synergy Deck"));
        assert!(texts[0].contains("pause dramatically"));
        assert!(texts[1].contains("KPI: 60 FPS"));
        assert!(texts[2].contains("+412%"));
        assert!(texts[3].contains("Instant Rust WASM"));

        // Dark slide in dark mode preserves dark background color directly
        let svg_dark = render_page_svg(
            &parsed,
            0,
            &RenderOptions {
                dark_mode: true,
                ..RenderOptions::default()
            },
        );
        assert!(svg_dark.contains("Q4 Executive Synergy Deck"));
        assert!(svg_dark.contains("viewBox=\"0 0 960.00 540.00\""));
    }

    #[test]
    fn flatedecode_compressed_pdf_roundtrip() {
        let mut builder = PdfDocumentBuilder::new()
            .with_title("Compressed Report")
            .with_compression(true);
        let p = builder.add_page(LETTER_WIDTH, LETTER_HEIGHT);
        p.fill_rect(40.0, 40.0, 200.0, 40.0, RgbColor::OCEAN_50);
        p.draw_text(
            52.0,
            52.0,
            "FlateDecode pure-Rust decompression works!",
            BuiltinFont::HelveticaBold,
            14.0,
            RgbColor::SLATE_900,
        );
        let bytes = builder.finish();
        assert_valid_pdf14_structure(&bytes);
        assert!(
            String::from_utf8_lossy(&bytes).contains("/Filter /FlateDecode"),
            "compressed PDF must declare FlateDecode filter"
        );

        let parsed = parse_pdf(&bytes).expect("FlateDecode PDF must parse");
        assert_eq!(parsed.page_count(), 1);
        let text = extract_all_text(&parsed);
        assert!(text[0].contains("FlateDecode pure-Rust decompression works!"));
        assert!(!parsed.pages[0].graphics.is_empty());
    }

    #[test]
    fn parses_hex_strings_escaped_strings_tj_kerning_and_text_positioning() {
        let mut builder = PdfDocumentBuilder::new().with_title("Operator Stress Test");
        let p = builder.add_page(612.0, 792.0);
        // Test hex strings, escaped parens/backslashes/octals, TJ kerning arrays, Td, TD, T*, ', ", paths/curves
        p.push_raw_op(
            r#"
q
0.1 0.4 0.7 RG 1.5 w
50 700 m 120 740 180 660 250 700 c S
Q
BT
/F1 12 Tf
16 TL
50 650 Td
<48656C6C6F20537175696E74> Tj
T*
(Escaped \(parens\) and \\backslash and \227 emdash) Tj
0 -20 TD
[(Bo) 25 (re) -15 (dr) 10 (oom) -260 (Sy) 15 (nergy)] TJ
(Line via apostrophe operator) '
1.0 0.2 (Line via quote operator) "
ET
"#,
        );
        let bytes = builder.finish();
        let parsed = parse_pdf(&bytes).expect("operator PDF must parse");
        assert_eq!(parsed.page_count(), 1);

        let text = &parsed.pages[0].plain_text;
        assert!(text.contains("Hello Squint"), "hex string failed: {text}");
        assert!(
            text.contains("Escaped (parens) and \\backslash and \u{2014} emdash"),
            "escaped literal failed: {text}"
        );
        assert!(
            text.contains("Boredroom Synergy"),
            "TJ kerning array failed: {text}"
        );
        assert!(
            text.contains("Line via apostrophe operator"),
            "' operator failed: {text}"
        );
        assert!(
            text.contains("Line via quote operator"),
            "\" operator failed: {text}"
        );

        // Verify Bezier path was captured and renders into SVG
        assert!(
            parsed.pages[0]
                .graphics
                .iter()
                .any(|g| matches!(g, GraphicOp::Path { .. })),
            "expected Bezier path in graphics"
        );
        let svg = render_page_svg(&parsed, 0, &RenderOptions::default());
        assert!(svg.contains("<path d=\"M50.00 92.00 C"));
    }

    #[test]
    fn parses_tounicode_cmap_and_linear_fallback_without_xref() {
        // Construct a synthetic PDF with NO xref table (tests linear scan fallback!)
        // AND a /ToUnicode CMap mapping 2-byte CIDs <0001><0002><0003><0004> -> "RUST"
        let cmap = b"/CIDInit /ProcSet findresource begin\n\
            1 beginbfchar\n\
            <0001> <0052>\n\
            endbfchar\n\
            1 beginbfrange\n\
            <0002> <0004> [<0055> <0053> <0054>]\n\
            endbfrange\n\
            endcmap\n";
        let content = b"BT /F1 18 Tf 72 700 Td <0001000200030004> Tj ET\n";

        let pdf = format!(
            "%PDF-1.5\n\
            1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n\
            2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n\
            3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>\nendobj\n\
            4 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+Inter-Bold /ToUnicode 5 0 R >>\nendobj\n\
            5 0 obj\n<< /Length {} >>\nstream\n{}\nendstream\nendobj\n\
            6 0 obj\n<< /Length {} >>\nstream\n{}\nendstream\nendobj\n\
            %%EOF\n",
            cmap.len(),
            String::from_utf8_lossy(cmap),
            content.len(),
            String::from_utf8_lossy(content),
        );

        let parsed = parse_pdf(pdf.as_bytes()).expect("CMap + linear fallback PDF must parse");
        assert_eq!(parsed.page_count(), 1);
        assert_eq!(parsed.pages[0].plain_text.trim(), "RUST");
        assert!(parsed.pages[0].text_spans[0].bold);
    }

    #[test]
    fn parses_pdf15_object_stream_and_xref_stream() {
        // Compress object 1 (Catalog) and object 2 (Pages) inside ObjStm object 5,
        // and index objects using a compressed FlateDecode XRef stream!
        let obj1 = b"<< /Type /Catalog /Pages 2 0 R >>";
        let obj2 = b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>";
        let header = format!("1 0 2 {} ", obj1.len() + 1);
        let first = header.len();
        let mut stm_plain = Vec::new();
        stm_plain.extend_from_slice(header.as_bytes());
        stm_plain.extend_from_slice(obj1);
        stm_plain.push(b' ');
        stm_plain.extend_from_slice(obj2);

        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&stm_plain).unwrap();
        let stm_compressed = enc.finish().unwrap();

        let content = b"BT /F1 14 Tf 50 720 Td (Inside ObjStm PDF 1.5!) Tj ET\n";

        let mut buf = Vec::new();
        buf.extend_from_slice(b"%PDF-1.5\n");

        let off3 = buf.len();
        buf.extend_from_slice(
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents 4 0 R >>\nendobj\n",
        );

        let off4 = buf.len();
        let obj4 = format!(
            "4 0 obj\n<< /Length {} >>\nstream\n{}\nendstream\nendobj\n",
            content.len(),
            String::from_utf8_lossy(content)
        );
        buf.extend_from_slice(obj4.as_bytes());

        let off5 = buf.len();
        let obj5_hdr = format!(
            "5 0 obj\n<< /Type /ObjStm /N 2 /First {first} /Filter /FlateDecode /Length {} >>\nstream\n",
            stm_compressed.len()
        );
        buf.extend_from_slice(obj5_hdr.as_bytes());
        buf.extend_from_slice(&stm_compressed);
        buf.extend_from_slice(b"\nendstream\nendobj\n");

        // Build XRef stream (object 6) with /W [1 2 1] for objects 0..7
        let off6 = buf.len();
        let mut xref_raw = Vec::new();
        let push_entry = |v: &mut Vec<u8>, t: u8, f2: u16, f3: u8| {
            v.push(t);
            v.extend_from_slice(&f2.to_be_bytes());
            v.push(f3);
        };
        push_entry(&mut xref_raw, 0, 0, 255); // obj 0 free
        push_entry(&mut xref_raw, 2, 5, 0); // obj 1 in ObjStm 5 idx 0
        push_entry(&mut xref_raw, 2, 5, 1); // obj 2 in ObjStm 5 idx 1
        push_entry(&mut xref_raw, 1, off3 as u16, 0);
        push_entry(&mut xref_raw, 1, off4 as u16, 0);
        push_entry(&mut xref_raw, 1, off5 as u16, 0);
        push_entry(&mut xref_raw, 1, off6 as u16, 0);

        let mut xenc = ZlibEncoder::new(Vec::new(), Compression::default());
        xenc.write_all(&xref_raw).unwrap();
        let xref_compressed = xenc.finish().unwrap();

        let obj6_hdr = format!(
            "6 0 obj\n<< /Type /XRef /Size 7 /W [1 2 1] /Root 1 0 R /Filter /FlateDecode /Length {} >>\nstream\n",
            xref_compressed.len()
        );
        buf.extend_from_slice(obj6_hdr.as_bytes());
        buf.extend_from_slice(&xref_compressed);
        buf.extend_from_slice(b"\nendstream\nendobj\n");
        buf.extend_from_slice(format!("startxref\n{off6}\n%%EOF\n").as_bytes());

        let parsed = parse_pdf(&buf).expect("PDF 1.5 XRefStm + ObjStm should parse");
        assert_eq!(parsed.version, "1.5");
        assert_eq!(parsed.page_count(), 1);
        assert!(parsed.pages[0].plain_text.contains("Inside ObjStm PDF 1.5!"));
    }

    #[test]
    fn encrypted_pdf_returns_clear_first_funny_second_error() {
        let encrypted_pdf = b"%PDF-1.4\n\
            1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n\
            2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n\
            3 0 obj\n<< /Filter /Standard /V 2 /R 3 /O (ownerhash) /U (userhash) /P -4 >>\nendobj\n\
            xref\n0 4\n\
            0000000000 65535 f \n\
            0000000009 00000 n \n\
            0000000058 00000 n \n\
            0000000108 00000 n \n\
            trailer\n<< /Size 4 /Root 1 0 R /Encrypt 3 0 R >>\n\
            startxref\n190\n%%EOF\n";

        let err = parse_pdf(encrypted_pdf).expect_err("encrypted PDF must return Err");
        assert!(err.is_encrypted());
        assert!(err.suggest_native_fallback());
        assert!(
            err.clear_message().contains("password-encrypted"),
            "clear message should explain encryption: {}",
            err.clear_message()
        );
        assert!(!err.quip().is_empty());
    }

    #[test]
    fn invalid_input_and_base64_helpers() {
        let err = parse_pdf(b"<html>Definitely not a PDF</html>").expect_err("non-PDF must fail");
        assert!(matches!(err, PdfError::NotAPdf { .. }));
        assert!(err.clear_message().contains("valid PDF"));
        assert!(!err.quip().is_empty());

        let sample = generate_sample_boredroom_pdf();
        let b64 = pdf_to_base64(&sample);
        let parsed = parse_pdf_base64(&format!("data:application/pdf;base64,{b64}"))
            .expect("base64 round-trip should work");
        assert_eq!(parsed.page_count(), 3);

        let b64_err = parse_pdf_base64("!!!not-valid-base64!!!").expect_err("bad b64 must fail");
        assert!(matches!(b64_err, PdfError::InvalidBase64 { .. }));
    }

    #[test]
    fn multi_span_line_search_and_out_of_bounds_svg_safety() {
        let mut builder = PdfDocumentBuilder::new().with_title("Split Spans");
        let p = builder.add_page(LETTER_WIDTH, LETTER_HEIGHT);
        p.push_raw_op(
            "BT /F1 12 Tf 72 720 Td (Quarterly) Tj 55 0 Td (Synergy) Tj 50 0 Td (Report) Tj ET\n",
        );
        let bytes = builder.finish();
        let parsed = parse_pdf(&bytes).expect("split span PDF should parse");

        assert!(parsed.pages[0].plain_text.contains("Quarterly Synergy Report"));
        let hits = search_pdf(&parsed, "Quarterly Synergy");
        assert_eq!(hits.len(), 1, "cross-span search should find 1 union hit");
        assert!(hits[0].bbox.width > 80.0);

        // Out-of-bounds page index must never panic
        let fallback_svg = render_page_svg(&parsed, 99, &RenderOptions::default());
        assert!(fallback_svg.starts_with("<svg ") && fallback_svg.contains("Page 100"));
    }

    #[test]
    fn parses_form_xobject_png_predictor_utf16be_metadata_and_rotation() {
        // Build a PNG-Up-predicted FlateDecode content stream for a Form XObject
        let form_content = b"BT /F1 14 Tf 10 20 Td (From Form XObject!) Tj ET";
        let cols = form_content.len();
        let mut png_rows = Vec::with_capacity(cols + 1);
        png_rows.push(2u8); // PNG Up filter (previous row = all zeroes -> unchanged)
        png_rows.extend_from_slice(form_content);

        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&png_rows).unwrap();
        let form_compressed = enc.finish().unwrap();

        // Main page invokes `/Fm1 Do` inside a translated CTM, with /Rotate 90 and UTF-16BE /Title
        let page_content = b"q 1 0 0 1 50 100 cm /Fm1 Do Q\n";
        // UTF-16BE BOM + "UTF16 Title"
        let utf16_title = "<FEFF005500540046003100360020005400690074006C0065>";

        let mut buf = Vec::new();
        buf.extend_from_slice(b"%PDF-1.4\n");
        buf.extend_from_slice(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
        buf.extend_from_slice(b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
        buf.extend_from_slice(
            b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Rotate 90 /Resources << /Font << /F1 4 0 R >> /XObject << /Fm1 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
        );
        buf.extend_from_slice(
            b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        );
        let obj5 = format!(
            "5 0 obj\n<< /Type /XObject /Subtype /Form /BBox [0 0 200 100] /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns {cols} >> /Length {} >>\nstream\n",
            form_compressed.len()
        );
        buf.extend_from_slice(obj5.as_bytes());
        buf.extend_from_slice(&form_compressed);
        buf.extend_from_slice(b"\nendstream\nendobj\n");
        let obj6 = format!(
            "6 0 obj\n<< /Length {} >>\nstream\n{}\nendstream\nendobj\n",
            page_content.len(),
            String::from_utf8_lossy(page_content)
        );
        buf.extend_from_slice(obj6.as_bytes());
        let obj7 = format!("7 0 obj\n<< /Title {utf16_title} >>\nendobj\n");
        buf.extend_from_slice(obj7.as_bytes());
        buf.extend_from_slice(b"trailer\n<< /Root 1 0 R /Info 7 0 R >>\n%%EOF\n");

        let parsed = parse_pdf(&buf).expect("Form XObject + Predictor 12 + Rotate 90 must parse");
        assert_eq!(parsed.metadata.title.as_deref(), Some("UTF16 Title"));
        assert_eq!(parsed.pages[0].rotation, 90);
        // Rotated 90 degrees swaps 612x792 to 792x612
        assert!((parsed.pages[0].width - 792.0).abs() < 1.0);
        assert!((parsed.pages[0].height - 612.0).abs() < 1.0);
        assert!(parsed.pages[0].plain_text.contains("From Form XObject!"));
    }

    #[test]
    fn wide_spreadsheet_splits_columns_across_pages() {
        let headers: Vec<String> = (1..=14).map(|i| format!("Col {i}")).collect();
        let rows = vec![
            (1..=14).map(|i| format!("{}", i * 100)).collect(),
            (1..=14).map(|i| format!("{}", i * 250)).collect(),
        ];
        let bytes = generate_spreadsheet_pdf("Ultra Wide Forecast", &headers, &rows);
        assert_valid_pdf14_structure(&bytes);

        let parsed = parse_pdf(&bytes).expect("wide spreadsheet should parse");
        assert_eq!(parsed.page_count(), 2, "14 columns should split into 2 horizontal sections");
        let texts = extract_all_text(&parsed);
        assert!(texts[0].contains("Col 1") && texts[0].contains("Col 10"));
        assert!(texts[1].contains("Col 11") && texts[1].contains("Col 14"));
    }

    #[test]
    fn dark_reading_mode_preserves_high_contrast_for_white_and_slate_inks() {
        // White text on dark navy banner must remain crisp bright white
        let banner_bg = RgbColor::SLATE_900.to_dark_reading_color(true);
        let banner_fg = RgbColor::WHITE.to_dark_reading_color(false);
        assert!(banner_bg.luminance() < 0.12, "banner bg should stay dark: {banner_bg:?}");
        assert!(banner_fg.luminance() > 0.90, "white text must stay crisp light: {banner_fg:?}");

        // Slate heading/body text on dark charcoal paper must invert to bright readable off-white
        let paper_bg = RgbColor::WHITE.to_dark_reading_color(true);
        let h1_fg = RgbColor::SLATE_900.to_dark_reading_color(false);
        let body_fg = RgbColor::SLATE_700.to_dark_reading_color(false);
        assert!(paper_bg.luminance() < 0.16, "paper bg should be dark: {paper_bg:?}");
        assert!(h1_fg.luminance() > 0.85, "SLATE_900 heading must be crisp light: {h1_fg:?}");
        assert!(body_fg.luminance() > 0.72, "SLATE_700 body must be high-contrast light: {body_fg:?}");
    }
}
