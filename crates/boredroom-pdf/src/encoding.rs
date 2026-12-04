//! Character encodings (WinAnsi, PDFDocEncoding, MacRoman, UTF-16BE, Adobe Glyph List)
//! and Type 1 font metrics (Helvetica / Courier AFM widths) for accurate layout & extraction.

/// Standard Adobe Helvetica AFM widths (in 1/1000 em) for ASCII 32..=126.
const HELVETICA_WIDTHS: [u16; 95] = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, // 32..47
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, // 48..63
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, // 64..79
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, // 80..95
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, // 96..111
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, // 112..126
];

/// Standard Adobe Helvetica-Bold AFM widths (in 1/1000 em) for ASCII 32..=126.
const HELVETICA_BOLD_WIDTHS: [u16; 95] = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, // 32..47
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, // 48..63
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, // 64..79
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, // 80..95
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, // 96..111
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, // 112..126
];

/// Standard built-in PDF Type 1 font families used by the generator.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuiltinFont {
    Helvetica,
    HelveticaBold,
    HelveticaOblique,
    Courier,
    CourierBold,
}

impl BuiltinFont {
    pub fn resource_name(self) -> &'static str {
        match self {
            Self::Helvetica => "F1",
            Self::HelveticaBold => "F2",
            Self::HelveticaOblique => "F3",
            Self::Courier => "F4",
            Self::CourierBold => "F5",
        }
    }

    pub fn base_font_name(self) -> &'static str {
        match self {
            Self::Helvetica => "Helvetica",
            Self::HelveticaBold => "Helvetica-Bold",
            Self::HelveticaOblique => "Helvetica-Oblique",
            Self::Courier => "Courier",
            Self::CourierBold => "Courier-Bold",
        }
    }

    pub fn is_bold(self) -> bool {
        matches!(self, Self::HelveticaBold | Self::CourierBold)
    }

    pub fn is_monospace(self) -> bool {
        matches!(self, Self::Courier | Self::CourierBold)
    }
}

/// Returns glyph width in 1/1000 em units for a single Unicode character.
pub fn char_width_1000(ch: char, bold: bool, monospace: bool) -> f32 {
    if monospace {
        return 600.0;
    }
    let code = ch as u32;
    if (32..=126).contains(&code) {
        let idx = (code - 32) as usize;
        let table = if bold {
            &HELVETICA_BOLD_WIDTHS
        } else {
            &HELVETICA_WIDTHS
        };
        return table[idx] as f32;
    }
    match ch {
        '\u{2014}' => 1000.0, // em dash
        '\u{2013}' => 556.0,  // en dash
        '\u{2022}' => 350.0,  // bullet
        '\u{2026}' => 1000.0, // ellipsis
        '\u{2018}' | '\u{2019}' => 222.0,
        '\u{201C}' | '\u{201D}' => 333.0,
        '\u{00A0}' => 278.0, // nbsp
        _ => 556.0,
    }
}

/// Measures the rendered width in points of a string at `font_size`.
pub fn measure_text_width(text: &str, font_size: f32, bold: bool, monospace: bool) -> f32 {
    let units: f32 = text
        .chars()
        .map(|c| char_width_1000(c, bold, monospace))
        .sum();
    units * font_size / 1000.0
}

/// Conservative cross-platform font-width safety factor when wrapping, aligning, or truncating text.
/// Browser/Linux fallback fonts (e.g. DejaVu Sans, Inter) can be ~12–16% wider than
/// Adobe Type 1 Helvetica AFM metrics; applying this margin prevents right-edge clipping.
pub(crate) fn layout_width_scale(bold: bool, monospace: bool) -> f32 {
    if monospace {
        1.06
    } else if bold {
        1.16
    } else {
        1.12
    }
}

/// Wraps text to fit within `max_width` points, preserving explicit newlines.
pub fn wrap_text(
    text: &str,
    max_width: f32,
    font_size: f32,
    bold: bool,
    monospace: bool,
) -> Vec<String> {
    let eff_max = max_width / layout_width_scale(bold, monospace);
    if eff_max <= font_size {
        return vec![text.to_string()];
    }
    let mut lines = Vec::new();
    for raw_line in text.split('\n') {
        if raw_line.trim().is_empty() {
            lines.push(String::new());
            continue;
        }
        let mut current = String::new();
        for word in raw_line.split_whitespace() {
            let candidate = if current.is_empty() {
                word.to_string()
            } else {
                format!("{current} {word}")
            };
            if measure_text_width(&candidate, font_size, bold, monospace) <= eff_max {
                current = candidate;
            } else if current.is_empty() {
                // Single word wider than eff_max: split by characters cleanly.
                let mut chunk = String::new();
                for ch in word.chars() {
                    let mut next = chunk.clone();
                    next.push(ch);
                    if !chunk.is_empty()
                        && measure_text_width(&next, font_size, bold, monospace) > eff_max
                    {
                        lines.push(chunk);
                        chunk = ch.to_string();
                    } else {
                        chunk = next;
                    }
                }
                current = chunk;
            } else {
                lines.push(current);
                // Re-check if the new word itself overflows.
                if measure_text_width(word, font_size, bold, monospace) <= eff_max {
                    current = word.to_string();
                } else {
                    let mut chunk = String::new();
                    for ch in word.chars() {
                        let mut next = chunk.clone();
                        next.push(ch);
                        if !chunk.is_empty()
                            && measure_text_width(&next, font_size, bold, monospace) > eff_max
                        {
                            lines.push(chunk);
                            chunk = ch.to_string();
                        } else {
                            chunk = next;
                        }
                    }
                    current = chunk;
                }
            }
        }
        if !current.is_empty() {
            lines.push(current);
        }
    }
    if lines.is_empty() {
        lines.push(String::new());
    }
    lines
}

/// Truncates text with `...` so it fits within `max_width` points.
pub fn truncate_text(
    text: &str,
    max_width: f32,
    font_size: f32,
    bold: bool,
    monospace: bool,
) -> String {
    let eff_max = max_width / layout_width_scale(bold, monospace);
    if measure_text_width(text, font_size, bold, monospace) <= eff_max {
        return text.to_string();
    }
    let ellipsis = "...";
    let ellipsis_w = measure_text_width(ellipsis, font_size, bold, monospace);
    if eff_max <= ellipsis_w {
        return ".".to_string();
    }
    let mut out = String::new();
    let mut w = 0.0;
    for ch in text.chars() {
        let cw = char_width_1000(ch, bold, monospace) * font_size / 1000.0;
        if w + cw + ellipsis_w > eff_max {
            break;
        }
        out.push(ch);
        w += cw;
    }
    out.push_str(ellipsis);
    out
}

/// Windows-1252 (WinAnsiEncoding) high table for bytes `0x80..=0x9F`.
const WINANSI_80_9F: [char; 32] = [
    '\u{20AC}', '\u{0081}', '\u{201A}', '\u{0192}', '\u{201E}', '\u{2026}', '\u{2020}', '\u{2021}',
    '\u{02C6}', '\u{2030}', '\u{0160}', '\u{2039}', '\u{0152}', '\u{008D}', '\u{017D}', '\u{008F}',
    '\u{0090}', '\u{2018}', '\u{2019}', '\u{201C}', '\u{201D}', '\u{2022}', '\u{2013}', '\u{2014}',
    '\u{02DC}', '\u{2122}', '\u{0161}', '\u{203A}', '\u{0153}', '\u{009D}', '\u{017E}', '\u{0178}',
];

/// Converts a Unicode character to a WinAnsi byte if representable,
/// or a clean ASCII fallback string for symbols outside WinAnsi.
fn unicode_to_winansi_bytes(ch: char, out: &mut Vec<u8>) {
    let code = ch as u32;
    if (0x20..=0x7E).contains(&code) {
        out.push(code as u8);
        return;
    }
    if (0xA0..=0xFF).contains(&code) {
        out.push(code as u8);
        return;
    }
    for (idx, &mapped) in WINANSI_80_9F.iter().enumerate() {
        if mapped == ch {
            out.push(0x80 + idx as u8);
            return;
        }
    }
    // Clean transliterations for common office / UI symbols
    let fallback: &[u8] = match ch {
        '\t' => b"    ",
        '\r' | '\n' => b" ",
        '\u{2192}' | '\u{279C}' => b"->",
        '\u{2190}' => b"<-",
        '\u{2194}' => b"<->",
        '\u{2713}' | '\u{2714}' | '\u{2611}' => b"[x]",
        '\u{2610}' => b"[ ]",
        '\u{2605}' | '\u{2606}' => b"*",
        '\u{2264}' => b"<=",
        '\u{2265}' => b">=",
        '\u{2260}' => b"!=",
        '\u{2248}' => b"~=",
        '\u{2212}' => b"-",
        '\u{2010}' | '\u{2011}' | '\u{2012}' => b"-",
        _ if ch.is_control() => b"",
        _ => b"?",
    };
    out.extend_from_slice(fallback);
}

/// Encodes a UTF-8 string into a PDF literal string `(...)` using WinAnsiEncoding
/// with proper `(`, `)`, `\` escaping and octal `\ooo` encoding for non-ASCII bytes.
pub fn encode_pdf_literal_string(text: &str) -> String {
    let mut raw = Vec::with_capacity(text.len());
    for ch in text.chars() {
        unicode_to_winansi_bytes(ch, &mut raw);
    }
    let mut out = String::with_capacity(raw.len() + 4);
    out.push('(');
    for b in raw {
        match b {
            b'(' => out.push_str("\\("),
            b')' => out.push_str("\\)"),
            b'\\' => out.push_str("\\\\"),
            0x20..=0x7E => out.push(b as char),
            _ => out.push_str(&format!("\\{b:03o}")),
        }
    }
    out.push(')');
    out
}

/// Decodes a single WinAnsi byte into a Unicode `char`.
pub fn decode_winansi_byte(b: u8) -> char {
    if (0x80..=0x9F).contains(&b) {
        WINANSI_80_9F[(b - 0x80) as usize]
    } else {
        b as char
    }
}

/// Decodes raw PDF metadata or text bytes (handles UTF-16BE BOM, UTF-8 BOM, and WinAnsi/PDFDoc).
pub fn decode_pdf_text_bytes(bytes: &[u8]) -> String {
    if bytes.len() >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF {
        // UTF-16BE
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_be_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if bytes.len() >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    bytes.iter().map(|&b| decode_winansi_byte(b)).collect()
}

/// Basic MacRoman decoding for legacy macOS PDFs.
pub fn decode_macroman_byte(b: u8) -> char {
    if b < 0x80 {
        return b as char;
    }
    match b {
        0x80 => '\u{00C4}',
        0x81 => '\u{00C5}',
        0x82 => '\u{00C7}',
        0x83 => '\u{00C9}',
        0x84 => '\u{00D1}',
        0x85 => '\u{00D6}',
        0x86 => '\u{00DC}',
        0x87 => '\u{00E1}',
        0x88 => '\u{00E0}',
        0x89 => '\u{00E2}',
        0x8A => '\u{00E4}',
        0x8B => '\u{00E3}',
        0x8C => '\u{00E5}',
        0x8D => '\u{00E7}',
        0x8E => '\u{00E9}',
        0x8F => '\u{00E8}',
        0x90 => '\u{00EA}',
        0x91 => '\u{00EB}',
        0x92 => '\u{00ED}',
        0x93 => '\u{00EC}',
        0x94 => '\u{00EE}',
        0x95 => '\u{00EF}',
        0x96 => '\u{00F1}',
        0x97 => '\u{00F3}',
        0x98 => '\u{00F2}',
        0x99 => '\u{00F4}',
        0x9A => '\u{00F6}',
        0x9B => '\u{00F5}',
        0x9C => '\u{00FA}',
        0x9D => '\u{00F9}',
        0x9E => '\u{00FB}',
        0x9F => '\u{00FC}',
        0xA5 => '\u{2022}',
        0xA8 => '\u{00AE}',
        0xA9 => '\u{00A9}',
        0xAA => '\u{2122}',
        0xC9 => '\u{2026}',
        0xCA => '\u{00A0}',
        0xD0 => '\u{2013}',
        0xD1 => '\u{2014}',
        0xD2 => '\u{201C}',
        0xD3 => '\u{201D}',
        0xD4 => '\u{2018}',
        0xD5 => '\u{2019}',
        0xDB => '\u{20AC}',
        _ => decode_winansi_byte(b),
    }
}

/// Maps common Adobe Glyph List names (used in PDF `/Differences` arrays) to Unicode strings.
pub fn adobe_glyph_to_str(name: &str) -> Option<&'static str> {
    Some(match name {
        "space" | "nbspace" => " ",
        "exclam" => "!",
        "quotedbl" => "\"",
        "numbersign" => "#",
        "dollar" => "$",
        "percent" => "%",
        "ampersand" => "&",
        "quotesingle" => "'",
        "parenleft" => "(",
        "parenright" => ")",
        "asterisk" => "*",
        "plus" => "+",
        "comma" => ",",
        "hyphen" | "minus" => "-",
        "period" => ".",
        "slash" => "/",
        "zero" => "0",
        "one" => "1",
        "two" => "2",
        "three" => "3",
        "four" => "4",
        "five" => "5",
        "six" => "6",
        "seven" => "7",
        "eight" => "8",
        "nine" => "9",
        "colon" => ":",
        "semicolon" => ";",
        "less" => "<",
        "equal" => "=",
        "greater" => ">",
        "question" => "?",
        "at" => "@",
        "bracketleft" => "[",
        "backslash" => "\\",
        "bracketright" => "]",
        "asciicircum" => "^",
        "underscore" => "_",
        "grave" => "`",
        "braceleft" => "{",
        "bar" => "|",
        "braceright" => "}",
        "asciitilde" => "~",
        "bullet" => "\u{2022}",
        "endash" => "\u{2013}",
        "emdash" => "\u{2014}",
        "ellipsis" => "\u{2026}",
        "quoteleft" => "\u{2018}",
        "quoteright" => "\u{2019}",
        "quotedblleft" => "\u{201C}",
        "quotedblright" => "\u{201D}",
        "Euro" => "\u{20AC}",
        "trademark" => "\u{2122}",
        "copyright" => "\u{00A9}",
        "registered" => "\u{00AE}",
        "fi" => "fi",
        "fl" => "fl",
        "ff" => "ff",
        "ffi" => "ffi",
        "ffl" => "ffl",
        "eacute" => "\u{00E9}",
        "egrave" => "\u{00E8}",
        "aacute" => "\u{00E1}",
        "agrave" => "\u{00E0}",
        "ntilde" => "\u{00F1}",
        "udieresis" => "\u{00FC}",
        "odieresis" => "\u{00F6}",
        "adieresis" => "\u{00E4}",
        "germandbls" => "\u{00DF}",
        _ => {
            // Single ASCII letter glyph names like "A", "b"
            if name.len() == 1 {
                let b = name.as_bytes()[0];
                if b.is_ascii_alphabetic() {
                    return match b {
                        b'A' => Some("A"), b'B' => Some("B"), b'C' => Some("C"), b'D' => Some("D"),
                        b'E' => Some("E"), b'F' => Some("F"), b'G' => Some("G"), b'H' => Some("H"),
                        b'I' => Some("I"), b'J' => Some("J"), b'K' => Some("K"), b'L' => Some("L"),
                        b'M' => Some("M"), b'N' => Some("N"), b'O' => Some("O"), b'P' => Some("P"),
                        b'Q' => Some("Q"), b'R' => Some("R"), b'S' => Some("S"), b'T' => Some("T"),
                        b'U' => Some("U"), b'V' => Some("V"), b'W' => Some("W"), b'X' => Some("X"),
                        b'Y' => Some("Y"), b'Z' => Some("Z"),
                        b'a' => Some("a"), b'b' => Some("b"), b'c' => Some("c"), b'd' => Some("d"),
                        b'e' => Some("e"), b'f' => Some("f"), b'g' => Some("g"), b'h' => Some("h"),
                        b'i' => Some("i"), b'j' => Some("j"), b'k' => Some("k"), b'l' => Some("l"),
                        b'm' => Some("m"), b'n' => Some("n"), b'o' => Some("o"), b'p' => Some("p"),
                        b'q' => Some("q"), b'r' => Some("r"), b's' => Some("s"), b't' => Some("t"),
                        b'u' => Some("u"), b'v' => Some("v"), b'w' => Some("w"), b'x' => Some("x"),
                        b'y' => Some("y"), b'z' => Some("z"),
                        _ => None,
                    };
                }
            }
            return None;
        }
    })
}
