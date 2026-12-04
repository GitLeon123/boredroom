//! Pure-Rust PDF parser, text extractor, and full-text search engine.
//!
//! Supports classic `xref` tables, PDF 1.5+ cross-reference streams (`/Type /XRef`),
//! compressed object streams (`/Type /ObjStm`), linear object scanning fallback,
//! `FlateDecode` (with PNG/TIFF predictors), `ASCIIHexDecode`, `ASCII85Decode`,
//! `RunLengthDecode`, `ToUnicode` CMaps, Form XObjects, text and vector graphics operators.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;

use flate2::read::{DeflateDecoder, ZlibDecoder};

use crate::encoding::{
    adobe_glyph_to_str, char_width_1000, decode_macroman_byte, decode_pdf_text_bytes,
    decode_winansi_byte, measure_text_width,
};
use crate::error::PdfError;
use crate::types::{
    GraphicOp, ParsedPage, ParsedPdf, PathCommand, PdfMetadata, PdfRect, PdfSearchMatch, RgbColor,
    TextSpan,
};

// ============================================================================
// Public Entry Points
// ============================================================================

/// Parses a PDF byte slice into structured pages, metadata, positioned `TextSpan`s,
/// and vector `GraphicOp`s.
pub fn parse_pdf(bytes: &[u8]) -> Result<ParsedPdf, PdfError> {
    let (pdf_start, version) = parse_header(bytes)?;
    let slice = &bytes[pdf_start..];

    let mut doc = PdfDocStore::load(slice)?;

    // Check encryption before walking pages so Squint gets a clear, actionable signal.
    if doc.is_encrypted() {
        return Err(PdfError::encrypted());
    }

    let metadata = doc.extract_metadata();
    let page_ids = doc.collect_page_ids();
    if page_ids.is_empty() {
        return Err(PdfError::no_pages());
    }

    let mut pages = Vec::with_capacity(page_ids.len());
    for (idx, page_entry) in page_ids.into_iter().enumerate() {
        let parsed = doc.parse_page(idx, &page_entry)?;
        pages.push(parsed);
    }

    Ok(ParsedPdf {
        version,
        metadata,
        pages,
        warnings: doc.warnings,
    })
}

/// Extracts reading-order plain text for every page of a parsed PDF.
pub fn extract_all_text(pdf: &ParsedPdf) -> Vec<String> {
    pdf.pages.iter().map(|p| p.plain_text.clone()).collect()
}

/// Performs case-insensitive full-text search across all pages of a parsed PDF,
/// returning context snippets and exact sub-span highlight bounding boxes.
pub fn search_pdf(pdf: &ParsedPdf, query: &str) -> Vec<PdfSearchMatch> {
    let q_trimmed = query.trim();
    if q_trimmed.is_empty() {
        return Vec::new();
    }
    let q_lower = q_trimmed.to_lowercase();
    let mut matches = Vec::new();

    for page in &pdf.pages {
        let mut matched_span_ranges: HashSet<(usize, usize)> = HashSet::new();

        // 1. Direct matches within individual TextSpans (accurate sub-span highlight bbox)
        for (span_idx, span) in page.text_spans.iter().enumerate() {
            if span.text.is_empty() {
                continue;
            }
            let lower = span.text.to_lowercase();
            let mut search_from = 0usize;
            while let Some(rel) = lower[search_from..].find(&q_lower) {
                let start_byte = search_from + rel;
                let start_char = lower[..start_byte].chars().count();
                let match_chars = q_lower.chars().count();

                let match_text = slice_chars(&span.text, start_char, match_chars);
                let bbox = sub_span_bbox(span, start_char, match_chars);
                let snippet = build_snippet(&page.plain_text, &match_text, &span.text);

                matches.push(PdfSearchMatch {
                    page_index: page.index,
                    span_index: span_idx,
                    match_text,
                    snippet,
                    bbox,
                });
                matched_span_ranges.insert((span_idx, start_char));

                search_from = start_byte + q_lower.len().max(1);
                if search_from >= lower.len() {
                    break;
                }
            }
        }

        // 2. Cross-span line matches (handles PDFs where words on one line are split across spans)
        let lines = group_spans_into_lines(&page.text_spans);
        for line_indices in lines {
            if line_indices.len() < 2 {
                continue;
            }
            let mut combined = String::new();
            let mut segments: Vec<(usize, usize, usize)> = Vec::new(); // (span_idx, char_start, char_end)
            let mut cursor_chars = 0usize;
            let mut prev_right: Option<f32> = None;

            for &sidx in &line_indices {
                let sp = &page.text_spans[sidx];
                if let Some(pr) = prev_right {
                    let gap = sp.x - pr;
                    if gap > sp.font_size * 0.16 && !combined.ends_with(' ') && !sp.text.starts_with(' ') {
                        combined.push(' ');
                        cursor_chars += 1;
                    }
                }
                let c_start = cursor_chars;
                let c_len = sp.text.chars().count();
                combined.push_str(&sp.text);
                cursor_chars += c_len;
                segments.push((sidx, c_start, cursor_chars));
                prev_right = Some(sp.x + sp.width);
            }

            let combined_lower = combined.to_lowercase();
            let mut search_from = 0usize;
            while let Some(rel) = combined_lower[search_from..].find(&q_lower) {
                let start_byte = search_from + rel;
                let start_char = combined_lower[..start_byte].chars().count();
                let match_chars = q_lower.chars().count();
                let end_char = start_char + match_chars;

                let touched: Vec<(usize, usize, usize)> = segments
                    .iter()
                    .copied()
                    .filter(|&(_, s, e)| e > start_char && s < end_char)
                    .collect();

                // Only add if this match actually spans multiple TextSpans
                if touched.len() >= 2 {
                    let first_span = touched[0].0;
                    if !matched_span_ranges.contains(&(first_span, start_char.saturating_sub(touched[0].1))) {
                        let mut union_box: Option<PdfRect> = None;
                        for (sidx, seg_start, seg_end) in touched {
                            let sp = &page.text_spans[sidx];
                            let local_start = start_char.saturating_sub(seg_start);
                            let local_end = end_char.min(seg_end).saturating_sub(seg_start);
                            let local_len = local_end.saturating_sub(local_start);
                            let b = sub_span_bbox(sp, local_start, local_len.max(1));
                            union_box = Some(match union_box {
                                Some(u) => u.union(b),
                                None => b,
                            });
                        }
                        if let Some(bbox) = union_box {
                            let match_text = slice_chars(&combined, start_char, match_chars);
                            let snippet = build_snippet(&page.plain_text, &match_text, &combined);
                            matches.push(PdfSearchMatch {
                                page_index: page.index,
                                span_index: first_span,
                                match_text,
                                snippet,
                                bbox,
                            });
                        }
                    }
                }

                search_from = start_byte + q_lower.len().max(1);
                if search_from >= combined_lower.len() {
                    break;
                }
            }
        }
    }

    matches
}

fn slice_chars(s: &str, start: usize, len: usize) -> String {
    s.chars().skip(start).take(len).collect()
}

fn sub_span_bbox(span: &TextSpan, start_char: usize, match_chars: usize) -> PdfRect {
    let total_chars = span.text.chars().count();
    if total_chars == 0 || match_chars == 0 {
        return span.bbox();
    }
    let full_w: f32 = span
        .text
        .chars()
        .map(|c| char_width_1000(c, span.bold, span.monospace))
        .sum();
    if full_w <= 0.001 {
        let ratio_x = start_char as f32 / total_chars as f32;
        let ratio_w = (match_chars as f32 / total_chars as f32).min(1.0 - ratio_x);
        return PdfRect::new(
            span.x + span.width * ratio_x,
            span.y,
            (span.width * ratio_w).max(4.0),
            span.height,
        );
    }
    let prefix_w: f32 = span
        .text
        .chars()
        .take(start_char)
        .map(|c| char_width_1000(c, span.bold, span.monospace))
        .sum();
    let match_w: f32 = span
        .text
        .chars()
        .skip(start_char)
        .take(match_chars)
        .map(|c| char_width_1000(c, span.bold, span.monospace))
        .sum();

    let scale = span.width / full_w;
    PdfRect::new(
        span.x + prefix_w * scale,
        span.y,
        (match_w * scale).max(4.0),
        span.height,
    )
}

fn build_snippet(page_text: &str, match_text: &str, fallback: &str) -> String {
    let source = if !page_text.is_empty() {
        page_text
    } else {
        fallback
    };
    let lower_src = source.to_lowercase();
    let lower_m = match_text.to_lowercase();
    if let Some(byte_idx) = lower_src.find(&lower_m) {
        let char_idx = lower_src[..byte_idx].chars().count();
        let m_chars = lower_m.chars().count();
        let chars: Vec<char> = source.chars().collect();
        let start = char_idx.saturating_sub(32);
        let end = (char_idx + m_chars + 40).min(chars.len());
        let mut snippet: String = chars[start..end].iter().collect();
        snippet = snippet.replace('\n', " ");
        let mut out = String::new();
        if start > 0 {
            out.push_str("...");
        }
        out.push_str(snippet.trim());
        if end < chars.len() {
            out.push_str("...");
        }
        out
    } else {
        fallback.replace('\n', " ").trim().to_string()
    }
}

// ============================================================================
// PDF Header & Low-Level Value AST
// ============================================================================

fn parse_header(bytes: &[u8]) -> Result<(usize, String), PdfError> {
    let search_len = bytes.len().min(1024);
    let head = &bytes[..search_len];
    let pos = find_subslice(head, b"%PDF-").ok_or_else(PdfError::not_a_pdf)?;
    let ver_start = pos + 5;
    let mut ver_end = ver_start;
    while ver_end < bytes.len()
        && ver_end < ver_start + 12
        && !matches!(bytes[ver_end], b'\r' | b'\n' | b' ' | b'\t')
    {
        ver_end += 1;
    }
    let version = String::from_utf8_lossy(&bytes[ver_start..ver_end])
        .trim()
        .to_string();
    let version = if version.is_empty() {
        "1.4".to_string()
    } else {
        version
    };
    Ok((pos, version))
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
enum PdfValue {
    Null,
    Bool(bool),
    Int(i64),
    Real(f64),
    Name(String),
    String(Vec<u8>),
    Array(Vec<PdfValue>),
    Dict(BTreeMap<String, PdfValue>),
    Stream {
        dict: BTreeMap<String, PdfValue>,
        data: Vec<u8>,
    },
    Ref(u32, u16),
    Operator(String),
}

impl PdfValue {
    fn as_i64(&self) -> Option<i64> {
        match self {
            Self::Int(n) => Some(*n),
            Self::Real(r) => Some(*r as i64),
            _ => None,
        }
    }

    fn as_f32(&self) -> Option<f32> {
        match self {
            Self::Int(n) => Some(*n as f32),
            Self::Real(r) => Some(*r as f32),
            _ => None,
        }
    }

    fn as_name(&self) -> Option<&str> {
        match self {
            Self::Name(s) => Some(s.as_str()),
            _ => None,
        }
    }

    fn as_bytes(&self) -> Option<&[u8]> {
        match self {
            Self::String(b) => Some(b.as_slice()),
            _ => None,
        }
    }

    fn as_array(&self) -> Option<&[PdfValue]> {
        match self {
            Self::Array(a) => Some(a.as_slice()),
            _ => None,
        }
    }

    fn as_dict(&self) -> Option<&BTreeMap<String, PdfValue>> {
        match self {
            Self::Dict(d) => Some(d),
            Self::Stream { dict, .. } => Some(dict),
            _ => None,
        }
    }
}

// ============================================================================
// PDF Lexer / Scanner
// ============================================================================

struct Scanner<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Scanner<'a> {
    fn new(data: &'a [u8], pos: usize) -> Self {
        Self { data, pos }
    }

    #[inline]
    fn is_eof(&self) -> bool {
        self.pos >= self.data.len()
    }

    #[inline]
    fn peek(&self) -> Option<u8> {
        self.data.get(self.pos).copied()
    }

    #[inline]
    fn peek_at(&self, offset: usize) -> Option<u8> {
        self.data.get(self.pos + offset).copied()
    }

    fn skip_ws_and_comments(&mut self) {
        while let Some(b) = self.peek() {
            if is_pdf_ws(b) {
                self.pos += 1;
            } else if b == b'%' {
                while let Some(c) = self.peek() {
                    self.pos += 1;
                    if c == b'\n' || c == b'\r' {
                        break;
                    }
                }
            } else {
                break;
            }
        }
    }

    fn starts_with(&self, pat: &[u8]) -> bool {
        self.data[self.pos..].starts_with(pat)
    }

    fn read_keyword(&mut self) -> String {
        self.skip_ws_and_comments();
        let start = self.pos;
        while let Some(b) = self.peek() {
            if is_pdf_ws(b) || is_pdf_delim(b) {
                break;
            }
            self.pos += 1;
        }
        String::from_utf8_lossy(&self.data[start..self.pos]).into_owned()
    }

    fn parse_value(&mut self, allow_stream: bool, depth: usize) -> Option<PdfValue> {
        if depth > 48 {
            return None;
        }
        self.skip_ws_and_comments();
        let b = self.peek()?;
        match b {
            b'/' => Some(PdfValue::Name(self.parse_name())),
            b'(' => Some(PdfValue::String(self.parse_literal_string())),
            b'<' => {
                if self.peek_at(1) == Some(b'<') {
                    let dict = self.parse_dict(depth + 1)?;
                    if allow_stream {
                        let saved = self.pos;
                        self.skip_ws_and_comments();
                        if self.starts_with(b"stream")
                            && self
                                .peek_at(6)
                                .map(|c| c == b'\r' || c == b'\n')
                                .unwrap_or(false)
                        {
                            self.pos += 6;
                            if self.peek() == Some(b'\r') && self.peek_at(1) == Some(b'\n') {
                                self.pos += 2;
                            } else if self.peek() == Some(b'\n') || self.peek() == Some(b'\r') {
                                self.pos += 1;
                            }
                            let stream_data = self.read_stream_bytes(&dict);
                            return Some(PdfValue::Stream {
                                dict,
                                data: stream_data,
                            });
                        } else {
                            self.pos = saved;
                        }
                    }
                    Some(PdfValue::Dict(dict))
                } else {
                    Some(PdfValue::String(self.parse_hex_string()))
                }
            }
            b'[' => Some(PdfValue::Array(self.parse_array(depth + 1))),
            b'+' | b'-' | b'.' | b'0'..=b'9' => self.parse_number_or_ref(),
            _ => {
                let kw = self.read_keyword();
                if kw.is_empty() {
                    // Skip stray delimiter to avoid infinite loop
                    self.pos += 1;
                    return None;
                }
                match kw.as_str() {
                    "true" => Some(PdfValue::Bool(true)),
                    "false" => Some(PdfValue::Bool(false)),
                    "null" => Some(PdfValue::Null),
                    _ => Some(PdfValue::Operator(kw)),
                }
            }
        }
    }

    fn parse_name(&mut self) -> String {
        // Consume leading '/'
        if self.peek() == Some(b'/') {
            self.pos += 1;
        }
        let mut bytes = Vec::new();
        while let Some(b) = self.peek() {
            if is_pdf_ws(b) || is_pdf_delim(b) {
                break;
            }
            if b == b'#' {
                if let (Some(h1), Some(h2)) = (self.peek_at(1), self.peek_at(2)) {
                    if let (Some(v1), Some(v2)) = (hex_val(h1), hex_val(h2)) {
                        bytes.push((v1 << 4) | v2);
                        self.pos += 3;
                        continue;
                    }
                }
            }
            bytes.push(b);
            self.pos += 1;
        }
        String::from_utf8_lossy(&bytes).into_owned()
    }

    fn parse_literal_string(&mut self) -> Vec<u8> {
        if self.peek() == Some(b'(') {
            self.pos += 1;
        }
        let mut out = Vec::new();
        let mut paren_depth = 1i32;

        while let Some(b) = self.peek() {
            self.pos += 1;
            match b {
                b'(' => {
                    paren_depth += 1;
                    out.push(b'(');
                }
                b')' => {
                    paren_depth -= 1;
                    if paren_depth == 0 {
                        break;
                    }
                    out.push(b')');
                }
                b'\\' => {
                    let Some(next) = self.peek() else {
                        break;
                    };
                    self.pos += 1;
                    match next {
                        b'n' => out.push(b'\n'),
                        b'r' => out.push(b'\r'),
                        b't' => out.push(b'\t'),
                        b'b' => out.push(0x08),
                        b'f' => out.push(0x0C),
                        b'(' => out.push(b'('),
                        b')' => out.push(b')'),
                        b'\\' => out.push(b'\\'),
                        b'\r' => {
                            if self.peek() == Some(b'\n') {
                                self.pos += 1;
                            }
                        }
                        b'\n' => {}
                        b'0'..=b'7' => {
                            let mut val = (next - b'0') as u32;
                            for _ in 0..2 {
                                if let Some(d @ b'0'..=b'7') = self.peek() {
                                    val = val * 8 + (d - b'0') as u32;
                                    self.pos += 1;
                                } else {
                                    break;
                                }
                            }
                            out.push((val & 0xFF) as u8);
                        }
                        other => out.push(other),
                    }
                }
                b'\r' => {
                    if self.peek() == Some(b'\n') {
                        self.pos += 1;
                    }
                    out.push(b'\n');
                }
                other => out.push(other),
            }
        }
        out
    }

    fn parse_hex_string(&mut self) -> Vec<u8> {
        if self.peek() == Some(b'<') {
            self.pos += 1;
        }
        let mut out = Vec::new();
        let mut high: Option<u8> = None;

        while let Some(b) = self.peek() {
            self.pos += 1;
            if b == b'>' {
                break;
            }
            if is_pdf_ws(b) {
                continue;
            }
            if let Some(v) = hex_val(b) {
                match high {
                    None => high = Some(v),
                    Some(h) => {
                        out.push((h << 4) | v);
                        high = None;
                    }
                }
            }
        }
        if let Some(h) = high {
            // PDF spec: trailing odd hex digit is padded with 0
            out.push(h << 4);
        }
        out
    }

    fn parse_array(&mut self, depth: usize) -> Vec<PdfValue> {
        if self.peek() == Some(b'[') {
            self.pos += 1;
        }
        let mut items = Vec::new();
        loop {
            self.skip_ws_and_comments();
            match self.peek() {
                None => break,
                Some(b']') => {
                    self.pos += 1;
                    break;
                }
                _ => {
                    let before = self.pos;
                    if let Some(v) = self.parse_value(false, depth) {
                        items.push(v);
                    }
                    if self.pos == before {
                        self.pos += 1;
                    }
                }
            }
        }
        items
    }

    fn parse_dict(&mut self, depth: usize) -> Option<BTreeMap<String, PdfValue>> {
        if !self.starts_with(b"<<") {
            return None;
        }
        self.pos += 2;
        let mut map = BTreeMap::new();
        loop {
            self.skip_ws_and_comments();
            if self.is_eof() {
                break;
            }
            if self.starts_with(b">>") {
                self.pos += 2;
                break;
            }
            if self.peek() != Some(b'/') {
                // Recover from malformed token inside dict
                self.pos += 1;
                continue;
            }
            let key = self.parse_name();
            self.skip_ws_and_comments();
            if self.starts_with(b">>") {
                self.pos += 2;
                break;
            }
            if let Some(val) = self.parse_value(false, depth) {
                map.insert(key, val);
            }
        }
        Some(map)
    }

    fn parse_number_or_ref(&mut self) -> Option<PdfValue> {
        let start = self.pos;
        let mut has_dot = false;
        if matches!(self.peek(), Some(b'+' | b'-')) {
            self.pos += 1;
        }
        while let Some(b) = self.peek() {
            if b.is_ascii_digit() {
                self.pos += 1;
            } else if b == b'.' && !has_dot {
                has_dot = true;
                self.pos += 1;
            } else {
                break;
            }
        }
        let s = std::str::from_utf8(&self.data[start..self.pos]).ok()?;
        if has_dot {
            let r = s.parse::<f64>().ok()?;
            return Some(PdfValue::Real(r));
        }
        let n = s.parse::<i64>().ok()?;

        // Lookahead for indirect object reference: `<obj> <gen> R`
        if n > 0 {
            let saved = self.pos;
            self.skip_ws_and_comments();
            if let Some(b) = self.peek() {
                if b.is_ascii_digit() {
                    let g_start = self.pos;
                    while let Some(d) = self.peek() {
                        if d.is_ascii_digit() {
                            self.pos += 1;
                        } else {
                            break;
                        }
                    }
                    if let Ok(gen_s) = std::str::from_utf8(&self.data[g_start..self.pos]) {
                        if let Ok(gen) = gen_s.parse::<u16>() {
                            self.skip_ws_and_comments();
                            if self.peek() == Some(b'R')
                                && self
                                    .peek_at(1)
                                    .map(|c| is_pdf_ws(c) || is_pdf_delim(c))
                                    .unwrap_or(true)
                            {
                                self.pos += 1;
                                return Some(PdfValue::Ref(n as u32, gen));
                            }
                        }
                    }
                }
            }
            self.pos = saved;
        }

        Some(PdfValue::Int(n))
    }

    fn read_stream_bytes(&mut self, dict: &BTreeMap<String, PdfValue>) -> Vec<u8> {
        let stream_start = self.pos;

        // First try direct integer `/Length` if verified by trailing `endstream`
        if let Some(PdfValue::Int(len)) = dict.get("Length") {
            if *len >= 0 {
                let len = *len as usize;
                if stream_start + len <= self.data.len() {
                    let mut check = stream_start + len;
                    while check < self.data.len()
                        && matches!(self.data[check], b'\r' | b'\n' | b' ' | b'\t')
                    {
                        check += 1;
                    }
                    if self.data[check..].starts_with(b"endstream") {
                        let out = self.data[stream_start..stream_start + len].to_vec();
                        self.pos = check + 9;
                        return out;
                    }
                }
            }
        }

        // Fallback: scan for `endstream`
        if let Some(rel) = find_subslice(&self.data[stream_start..], b"endstream") {
            let mut end = stream_start + rel;
            if end >= stream_start + 2
                && self.data[end - 2] == b'\r'
                && self.data[end - 1] == b'\n'
            {
                end -= 2;
            } else if end > stream_start
                && (self.data[end - 1] == b'\n' || self.data[end - 1] == b'\r')
            {
                end -= 1;
            }
            let out = self.data[stream_start..end].to_vec();
            self.pos = stream_start + rel + 9;
            return out;
        }

        // Unterminated stream fallback
        let out = self.data[stream_start..].to_vec();
        self.pos = self.data.len();
        out
    }
}

// ============================================================================
// Object Store, XRef / XRefStream / ObjStm / Linear Fallback
// ============================================================================

#[derive(Debug, Clone, Copy)]
#[allow(dead_code)]
enum XrefEntry {
    Offset(usize),
    Compressed { obj_stm: u32, index: usize },
}

struct PdfDocStore {
    objects: BTreeMap<u32, PdfValue>,
    trailer: BTreeMap<String, PdfValue>,
    warnings: Vec<String>,
}

impl PdfDocStore {
    fn load(data: &[u8]) -> Result<Self, PdfError> {
        let mut store = Self {
            objects: BTreeMap::new(),
            trailer: BTreeMap::new(),
            warnings: Vec::new(),
        };

        let mut xref_entries: BTreeMap<u32, XrefEntry> = BTreeMap::new();

        // Tier 1 & 2: Follow `startxref` -> classic xref tables and/or PDF 1.5+ XRef streams
        if let Some(start_offset) = find_startxref(data) {
            let mut visited = HashSet::new();
            let mut queue = vec![start_offset];
            while let Some(offset) = queue.pop() {
                if offset >= data.len() || !visited.insert(offset) {
                    continue;
                }
                let mut sc = Scanner::new(data, offset);
                sc.skip_ws_and_comments();
                if sc.starts_with(b"xref") {
                    if let Some(tr) = parse_classic_xref(&mut sc, &mut xref_entries) {
                        if let Some(prev) = tr.get("Prev").and_then(PdfValue::as_i64) {
                            if prev >= 0 {
                                queue.push(prev as usize);
                            }
                        }
                        if let Some(xstm) = tr.get("XRefStm").and_then(PdfValue::as_i64) {
                            if xstm >= 0 {
                                queue.push(xstm as usize);
                            }
                        }
                        for (k, v) in tr {
                            store.trailer.entry(k).or_insert(v);
                        }
                    }
                } else if let Some((_id, val)) = parse_indirect_object_at(data, offset) {
                    if let PdfValue::Stream { ref dict, ref data } = val {
                        if dict.get("Type").and_then(PdfValue::as_name) == Some("XRef") {
                            if let Ok(decoded) = decode_stream(dict, data) {
                                parse_xref_stream(dict, &decoded, &mut xref_entries);
                            }
                            if let Some(prev) = dict.get("Prev").and_then(PdfValue::as_i64) {
                                if prev >= 0 {
                                    queue.push(prev as usize);
                                }
                            }
                            for (k, v) in dict {
                                store.trailer.entry(k.clone()).or_insert_with(|| v.clone());
                            }
                        }
                    }
                }
            }
        }

        // Load uncompressed objects referenced by xref
        for (&obj_id, entry) in &xref_entries {
            if let XrefEntry::Offset(off) = *entry {
                if let Some((parsed_id, val)) = parse_indirect_object_at(data, off) {
                    if parsed_id == obj_id {
                        store.objects.insert(obj_id, val);
                    }
                }
            }
        }

        // Tier 3: Linear object scanning fallback for missing objects, broken xrefs, or trailers
        if store.objects.is_empty() || !store.trailer.contains_key("Root") {
            let scanned = linear_scan_objects(data);
            for (id, val) in scanned {
                store.objects.entry(id).or_insert(val);
            }
            if !store.trailer.contains_key("Root") {
                if let Some(tr) = find_any_trailer(data) {
                    for (k, v) in tr {
                        store.trailer.entry(k).or_insert(v);
                    }
                }
            }
            if !store.trailer.contains_key("Root") {
                // Locate Catalog object directly
                for (&id, val) in &store.objects {
                    if val
                        .as_dict()
                        .and_then(|d| d.get("Type"))
                        .and_then(PdfValue::as_name)
                        == Some("Catalog")
                    {
                        store.trailer.insert("Root".to_string(), PdfValue::Ref(id, 0));
                        break;
                    }
                }
            }
        }

        // Unpack PDF 1.5+ Object Streams (`/Type /ObjStm`)
        let obj_stm_ids: Vec<u32> = store
            .objects
            .iter()
            .filter_map(|(&id, val)| {
                let is_stm = val
                    .as_dict()
                    .and_then(|d| d.get("Type"))
                    .and_then(PdfValue::as_name)
                    == Some("ObjStm");
                if is_stm { Some(id) } else { None }
            })
            .collect();

        for stm_id in obj_stm_ids {
            if let Some(PdfValue::Stream { dict, data }) = store.objects.get(&stm_id).cloned() {
                if let Ok(decoded) = decode_stream(&dict, &data) {
                    let embedded = unpack_object_stream(&dict, &decoded);
                    for (eid, eval) in embedded {
                        store.objects.entry(eid).or_insert(eval);
                    }
                }
            }
        }

        // Also unpack any xref-indexed compressed entries if their ObjStm was just loaded
        let _ = xref_entries;

        if store.objects.is_empty() {
            return Err(PdfError::corrupt_structure("no PDF objects found"));
        }

        Ok(store)
    }

    fn is_encrypted(&self) -> bool {
        if let Some(enc) = self.trailer.get("Encrypt") {
            if !matches!(enc, PdfValue::Null) {
                return true;
            }
        }
        // Also detect orphan `/Encrypt` dicts when trailer wasn't parsed
        for val in self.objects.values() {
            if let Some(d) = val.as_dict() {
                if d.get("Filter").and_then(PdfValue::as_name) == Some("Standard")
                    && d.contains_key("O")
                    && d.contains_key("U")
                {
                    return true;
                }
            }
        }
        false
    }

    fn resolve<'a>(&'a self, val: &'a PdfValue) -> &'a PdfValue {
        let mut cur = val;
        for _ in 0..8 {
            match cur {
                PdfValue::Ref(id, _) => {
                    if let Some(target) = self.objects.get(id) {
                        cur = target;
                    } else {
                        return &PdfValue::Null;
                    }
                }
                _ => return cur,
            }
        }
        cur
    }

    fn resolve_dict<'a>(&'a self, val: &'a PdfValue) -> Option<&'a BTreeMap<String, PdfValue>> {
        self.resolve(val).as_dict()
    }

    fn extract_metadata(&self) -> PdfMetadata {
        let mut meta = PdfMetadata::default();
        let Some(info_val) = self.trailer.get("Info") else {
            return meta;
        };
        let Some(dict) = self.resolve_dict(info_val) else {
            return meta;
        };
        let get_str = |key: &str| -> Option<String> {
            dict.get(key)
                .map(|v| self.resolve(v))
                .and_then(PdfValue::as_bytes)
                .map(decode_pdf_text_bytes)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };
        meta.title = get_str("Title");
        meta.author = get_str("Author");
        meta.subject = get_str("Subject");
        meta.creator = get_str("Creator");
        meta.producer = get_str("Producer");
        meta.keywords = get_str("Keywords");
        meta.creation_date = get_str("CreationDate");
        meta
    }

    fn collect_page_ids(&self) -> Vec<PageNodeContext> {
        let mut result = Vec::new();
        let mut visited = HashSet::new();

        if let Some(root_val) = self.trailer.get("Root") {
            if let Some(root_dict) = self.resolve_dict(root_val) {
                if let Some(pages_ref) = root_dict.get("Pages") {
                    let inherited = InheritedPageAttrs::default();
                    self.walk_page_tree(pages_ref, &inherited, &mut visited, &mut result);
                }
            }
        }

        // Fallback: scan all `/Type /Page` objects in object-ID order
        if result.is_empty() {
            for (&id, val) in &self.objects {
                if let Some(d) = val.as_dict() {
                    if d.get("Type").and_then(PdfValue::as_name) == Some("Page") {
                        result.push(PageNodeContext {
                            page_dict: d.clone(),
                            inherited: InheritedPageAttrs::default(),
                        });
                        let _ = id;
                    }
                }
            }
        }

        result
    }

    fn walk_page_tree(
        &self,
        node_val: &PdfValue,
        inherited: &InheritedPageAttrs,
        visited: &mut HashSet<u32>,
        out: &mut Vec<PageNodeContext>,
    ) {
        if let PdfValue::Ref(id, _) = *node_val {
            if !visited.insert(id) {
                return;
            }
        }
        let Some(dict) = self.resolve_dict(node_val) else {
            return;
        };

        let mut next_inherited = inherited.clone();
        if let Some(mb) = dict.get("MediaBox") {
            if let Some(rect) = self.parse_pdf_box(mb) {
                next_inherited.media_box = Some(rect);
            }
        }
        if let Some(cb) = dict.get("CropBox") {
            if let Some(rect) = self.parse_pdf_box(cb) {
                next_inherited.crop_box = Some(rect);
            }
        }
        if let Some(rot) = dict.get("Rotate").and_then(|v| self.resolve(v).as_i64()) {
            next_inherited.rotation = Some(rot as i32);
        }
        if let Some(res) = dict.get("Resources") {
            if let Some(rd) = self.resolve_dict(res) {
                next_inherited.resources = Some(rd.clone());
            }
        }

        let node_type = dict.get("Type").and_then(PdfValue::as_name);
        if node_type == Some("Page") || (node_type.is_none() && !dict.contains_key("Kids")) {
            out.push(PageNodeContext {
                page_dict: dict.clone(),
                inherited: next_inherited,
            });
            return;
        }

        if let Some(kids_val) = dict.get("Kids") {
            if let Some(kids) = self.resolve(kids_val).as_array() {
                for kid in kids {
                    self.walk_page_tree(kid, &next_inherited, visited, out);
                }
            }
        }
    }

    fn parse_pdf_box(&self, val: &PdfValue) -> Option<PdfRect> {
        let arr = self.resolve(val).as_array()?;
        if arr.len() < 4 {
            return None;
        }
        let x0 = self.resolve(&arr[0]).as_f32()?;
        let y0 = self.resolve(&arr[1]).as_f32()?;
        let x1 = self.resolve(&arr[2]).as_f32()?;
        let y1 = self.resolve(&arr[3]).as_f32()?;
        let min_x = x0.min(x1);
        let min_y = y0.min(y1);
        let w = (x1 - x0).abs();
        let h = (y1 - y0).abs();
        if w <= 0.0 || h <= 0.0 {
            return None;
        }
        Some(PdfRect::new(min_x, min_y, w, h))
    }

    fn parse_page(&mut self, index: usize, ctx: &PageNodeContext) -> Result<ParsedPage, PdfError> {
        let media_box = ctx
            .page_dict
            .get("MediaBox")
            .and_then(|v| self.parse_pdf_box(v))
            .or(ctx.inherited.media_box)
            .unwrap_or_else(|| PdfRect::new(0.0, 0.0, 612.0, 792.0));

        let crop_box = ctx
            .page_dict
            .get("CropBox")
            .and_then(|v| self.parse_pdf_box(v))
            .or(ctx.inherited.crop_box);

        let raw_rot = ctx
            .page_dict
            .get("Rotate")
            .and_then(|v| self.resolve(v).as_i64())
            .map(|r| r as i32)
            .or(ctx.inherited.rotation)
            .unwrap_or(0);
        let rotation = ((raw_rot % 360) + 360) % 360;

        let view_box = crop_box.unwrap_or(media_box);
        let (page_w, page_h) = if rotation == 90 || rotation == 270 {
            (view_box.height, view_box.width)
        } else {
            (view_box.width, view_box.height)
        };

        let resources = ctx
            .page_dict
            .get("Resources")
            .and_then(|v| self.resolve_dict(v).cloned())
            .or_else(|| ctx.inherited.resources.clone())
            .unwrap_or_default();

        let fonts = self.build_font_map(&resources);

        // Concatenate all `/Contents` streams
        let mut combined_stream = Vec::new();
        if let Some(contents_val) = ctx.page_dict.get("Contents") {
            let resolved = self.resolve(contents_val).clone();
            match resolved {
                PdfValue::Stream { dict, data } => match decode_stream(&dict, &data) {
                    Ok(decoded) => combined_stream.extend_from_slice(&decoded),
                    Err(e) => self.warnings.push(format!("Page {}: {}", index + 1, e.clear_message())),
                },
                PdfValue::Array(items) => {
                    for item in items {
                        if let PdfValue::Stream { dict, data } = self.resolve(&item).clone() {
                            match decode_stream(&dict, &data) {
                                Ok(decoded) => {
                                    combined_stream.extend_from_slice(&decoded);
                                    combined_stream.push(b'\n');
                                }
                                Err(e) => self
                                    .warnings
                                    .push(format!("Page {}: {}", index + 1, e.clear_message())),
                            }
                        }
                    }
                }
                _ => {}
            }
        }

        let mut interp = ContentInterpreter::new(self, view_box, rotation, fonts, resources);
        interp.execute(&combined_stream, 0);

        let plain_text = reconstruct_plain_text(&interp.text_spans);

        Ok(ParsedPage {
            index,
            width: page_w,
            height: page_h,
            media_box,
            crop_box,
            rotation,
            text_spans: interp.text_spans,
            graphics: interp.graphics,
            plain_text,
        })
    }

    fn build_font_map(&self, resources: &BTreeMap<String, PdfValue>) -> HashMap<String, FontInfo> {
        let mut map = HashMap::new();
        let Some(font_val) = resources.get("Font") else {
            return map;
        };
        let Some(font_dict) = self.resolve_dict(font_val) else {
            return map;
        };

        for (key, fref) in font_dict {
            if let Some(fdict) = self.resolve_dict(fref) {
                let info = self.parse_font_info(fdict);
                map.insert(key.clone(), info);
            }
        }
        map
    }

    fn parse_font_info(&self, fdict: &BTreeMap<String, PdfValue>) -> FontInfo {
        let base_font = fdict
            .get("BaseFont")
            .and_then(|v| self.resolve(v).as_name())
            .unwrap_or("Helvetica")
            .to_string();

        // Strip subset prefix like `ABCDEF+Inter-Bold`
        let clean_name = base_font
            .split_once('+')
            .map(|(_, rhs)| rhs)
            .unwrap_or(&base_font)
            .to_string();
        let lower = clean_name.to_lowercase();

        let bold = lower.contains("bold")
            || lower.contains("black")
            || lower.contains("heavy")
            || lower.contains("semibold")
            || lower.contains("demi");
        let italic = lower.contains("italic") || lower.contains("oblique") || lower.contains("slant");
        let monospace = lower.contains("courier")
            || lower.contains("mono")
            || lower.contains("consolas")
            || lower.contains("menlo")
            || lower.contains("code");

        let is_type0 = fdict
            .get("Subtype")
            .and_then(|v| self.resolve(v).as_name())
            == Some("Type0");

        // Encoding & Differences
        let mut base_encoding = FontEncoding::WinAnsi;
        let mut differences: HashMap<u8, String> = HashMap::new();
        if let Some(enc_val) = fdict.get("Encoding") {
            let enc = self.resolve(enc_val);
            if let Some(name) = enc.as_name() {
                if name.contains("MacRoman") {
                    base_encoding = FontEncoding::MacRoman;
                }
            } else if let Some(ed) = enc.as_dict() {
                if let Some(bn) = ed.get("BaseEncoding").and_then(PdfValue::as_name) {
                    if bn.contains("MacRoman") {
                        base_encoding = FontEncoding::MacRoman;
                    }
                }
                if let Some(diffs) = ed.get("Differences").and_then(|v| self.resolve(v).as_array()) {
                    let mut code: i64 = 0;
                    for item in diffs {
                        if let Some(n) = item.as_i64() {
                            code = n;
                        } else if let Some(gname) = item.as_name() {
                            if (0..=255).contains(&code) {
                                if let Some(s) = adobe_glyph_to_str(gname) {
                                    differences.insert(code as u8, s.to_string());
                                }
                            }
                            code += 1;
                        }
                    }
                }
            }
        }

        // ToUnicode CMap
        let mut to_unicode = ToUnicodeMap::default();
        if let Some(tu_val) = fdict.get("ToUnicode") {
            if let PdfValue::Stream { dict, data } = self.resolve(tu_val) {
                if let Ok(decoded) = decode_stream(dict, data) {
                    to_unicode = parse_to_unicode_cmap(&decoded);
                }
            }
        }

        // Optional simple font `/Widths`
        let first_char = fdict
            .get("FirstChar")
            .and_then(|v| self.resolve(v).as_i64())
            .unwrap_or(0) as u32;
        let widths: Vec<f32> = fdict
            .get("Widths")
            .and_then(|v| self.resolve(v).as_array())
            .map(|arr| {
                arr.iter()
                    .map(|item| self.resolve(item).as_f32().unwrap_or(500.0))
                    .collect()
            })
            .unwrap_or_default();

        FontInfo {
            name: clean_name,
            bold,
            italic,
            monospace,
            is_two_byte: is_type0 || to_unicode.two_byte_keys,
            base_encoding,
            differences,
            to_unicode,
            first_char,
            widths,
        }
    }
}

#[derive(Debug, Clone, Default)]
struct InheritedPageAttrs {
    media_box: Option<PdfRect>,
    crop_box: Option<PdfRect>,
    rotation: Option<i32>,
    resources: Option<BTreeMap<String, PdfValue>>,
}

#[derive(Debug, Clone)]
struct PageNodeContext {
    page_dict: BTreeMap<String, PdfValue>,
    inherited: InheritedPageAttrs,
}

// ============================================================================
// Font Info & ToUnicode CMap Decoding
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FontEncoding {
    WinAnsi,
    MacRoman,
}

#[derive(Debug, Clone, Default)]
struct ToUnicodeMap {
    map_1: HashMap<u8, String>,
    map_2: HashMap<u16, String>,
    two_byte_keys: bool,
}

impl ToUnicodeMap {
    fn is_empty(&self) -> bool {
        self.map_1.is_empty() && self.map_2.is_empty()
    }
}

#[derive(Debug, Clone)]
struct FontInfo {
    name: String,
    bold: bool,
    italic: bool,
    monospace: bool,
    is_two_byte: bool,
    base_encoding: FontEncoding,
    differences: HashMap<u8, String>,
    to_unicode: ToUnicodeMap,
    first_char: u32,
    widths: Vec<f32>,
}

impl Default for FontInfo {
    fn default() -> Self {
        Self {
            name: "Helvetica".to_string(),
            bold: false,
            italic: false,
            monospace: false,
            is_two_byte: false,
            base_encoding: FontEncoding::WinAnsi,
            differences: HashMap::new(),
            to_unicode: ToUnicodeMap::default(),
            first_char: 0,
            widths: Vec::new(),
        }
    }
}

impl FontInfo {
    fn decode_bytes(&self, raw: &[u8]) -> String {
        if !self.to_unicode.is_empty() {
            let mut out = String::new();
            let mut i = 0;
            while i < raw.len() {
                if self.is_two_byte && i + 1 < raw.len() {
                    let code = u16::from_be_bytes([raw[i], raw[i + 1]]);
                    if let Some(s) = self.to_unicode.map_2.get(&code) {
                        out.push_str(s);
                        i += 2;
                        continue;
                    }
                }
                if let Some(s) = self.to_unicode.map_1.get(&raw[i]) {
                    out.push_str(s);
                    i += 1;
                    continue;
                }
                if self.is_two_byte && i + 1 < raw.len() {
                    // Fallback: decode two-byte CID as ASCII if low byte is printable
                    let lo = raw[i + 1];
                    if raw[i] == 0 && (0x20..=0x7E).contains(&lo) {
                        out.push(lo as char);
                    }
                    i += 2;
                } else {
                    out.push(decode_winansi_byte(raw[i]));
                    i += 1;
                }
            }
            return out;
        }

        // UTF-16BE string fallback if BOM present
        if raw.len() >= 2 && raw[0] == 0xFE && raw[1] == 0xFF {
            return decode_pdf_text_bytes(raw);
        }

        let mut out = String::with_capacity(raw.len());
        for &b in raw {
            if let Some(s) = self.differences.get(&b) {
                out.push_str(s);
            } else {
                let ch = match self.base_encoding {
                    FontEncoding::WinAnsi => decode_winansi_byte(b),
                    FontEncoding::MacRoman => decode_macroman_byte(b),
                };
                out.push(ch);
            }
        }
        out
    }

    fn measure_raw_width(&self, raw: &[u8], decoded: &str, font_size: f32) -> f32 {
        if !self.widths.is_empty() && !self.is_two_byte {
            let mut units = 0.0f32;
            for &b in raw {
                let code = b as u32;
                if code >= self.first_char {
                    let idx = (code - self.first_char) as usize;
                    if let Some(&w) = self.widths.get(idx) {
                        units += w;
                        continue;
                    }
                }
                units += char_width_1000(decode_winansi_byte(b), self.bold, self.monospace);
            }
            return units * font_size / 1000.0;
        }
        measure_text_width(decoded, font_size, self.bold, self.monospace)
    }
}

fn parse_to_unicode_cmap(bytes: &[u8]) -> ToUnicodeMap {
    let mut map = ToUnicodeMap::default();
    let mut sc = Scanner::new(bytes, 0);
    let mut tokens: Vec<PdfValue> = Vec::new();
    while !sc.is_eof() {
        let before = sc.pos;
        if let Some(v) = sc.parse_value(false, 0) {
            tokens.push(v);
        }
        if sc.pos == before {
            sc.pos += 1;
        }
    }

    let mut i = 0;
    while i < tokens.len() {
        if let PdfValue::Operator(ref op) = tokens[i] {
            if op == "beginbfchar" {
                i += 1;
                while i + 1 < tokens.len() {
                    if matches!(&tokens[i], PdfValue::Operator(o) if o == "endbfchar") {
                        break;
                    }
                    if let (PdfValue::String(src), PdfValue::String(dst)) =
                        (&tokens[i], &tokens[i + 1])
                    {
                        let unicode = decode_cmap_utf16(dst);
                        insert_cmap_entry(&mut map, src, unicode);
                        i += 2;
                    } else {
                        i += 1;
                    }
                }
            } else if op == "beginbfrange" {
                i += 1;
                while i + 2 < tokens.len() {
                    if matches!(&tokens[i], PdfValue::Operator(o) if o == "endbfrange") {
                        break;
                    }
                    if let (PdfValue::String(lo), PdfValue::String(hi)) =
                        (&tokens[i], &tokens[i + 1])
                    {
                        let start = bytes_to_u32(lo);
                        let end = bytes_to_u32(hi);
                        let key_len = lo.len();
                        if end >= start && (end - start) <= 4096 {
                            match &tokens[i + 2] {
                                PdfValue::String(dst_start) => {
                                    let mut dst_code = bytes_to_u32(dst_start);
                                    for code in start..=end {
                                        if let Some(ch) = char::from_u32(dst_code) {
                                            insert_cmap_code(&mut map, key_len, code, ch.to_string());
                                        }
                                        dst_code = dst_code.saturating_add(1);
                                    }
                                }
                                PdfValue::Array(arr) => {
                                    for (offset, item) in arr.iter().enumerate() {
                                        let code = start + offset as u32;
                                        if code > end {
                                            break;
                                        }
                                        if let PdfValue::String(dst) = item {
                                            let unicode = decode_cmap_utf16(dst);
                                            insert_cmap_code(&mut map, key_len, code, unicode);
                                        }
                                    }
                                }
                                _ => {}
                            }
                        }
                        i += 3;
                    } else {
                        i += 1;
                    }
                }
            }
        }
        i += 1;
    }

    map
}

fn insert_cmap_entry(map: &mut ToUnicodeMap, src: &[u8], unicode: String) {
    if src.len() == 1 {
        map.map_1.insert(src[0], unicode);
    } else if src.len() == 2 {
        map.two_byte_keys = true;
        map.map_2
            .insert(u16::from_be_bytes([src[0], src[1]]), unicode);
    }
}

fn insert_cmap_code(map: &mut ToUnicodeMap, key_len: usize, code: u32, unicode: String) {
    if key_len == 1 && code <= 255 {
        map.map_1.insert(code as u8, unicode);
    } else if key_len >= 2 && code <= 0xFFFF {
        map.two_byte_keys = true;
        map.map_2.insert(code as u16, unicode);
    }
}

fn decode_cmap_utf16(bytes: &[u8]) -> String {
    if bytes.len() == 1 {
        return decode_winansi_byte(bytes[0]).to_string();
    }
    let units: Vec<u16> = bytes
        .chunks_exact(2)
        .map(|c| u16::from_be_bytes([c[0], c[1]]))
        .collect();
    String::from_utf16_lossy(&units)
}

fn bytes_to_u32(bytes: &[u8]) -> u32 {
    let mut v = 0u32;
    for &b in bytes.iter().take(4) {
        v = (v << 8) | b as u32;
    }
    v
}

// ============================================================================
// Content Stream Interpreter
// ============================================================================

#[derive(Debug, Clone)]
struct GraphicsState {
    ctm: [f32; 6],
    fill_color: RgbColor,
    stroke_color: RgbColor,
    line_width: f32,
}

impl Default for GraphicsState {
    fn default() -> Self {
        Self {
            ctm: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            fill_color: RgbColor::BLACK,
            stroke_color: RgbColor::BLACK,
            line_width: 1.0,
        }
    }
}

#[derive(Debug, Clone)]
struct TextState {
    in_text: bool,
    tm: [f32; 6],
    tlm: [f32; 6],
    font_key: String,
    font_size: f32,
    leading: f32,
    char_spacing: f32,
    word_spacing: f32,
    horiz_scale: f32,
    rise: f32,
}

impl Default for TextState {
    fn default() -> Self {
        Self {
            in_text: false,
            tm: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            tlm: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            font_key: String::new(),
            font_size: 12.0,
            leading: 0.0,
            char_spacing: 0.0,
            word_spacing: 0.0,
            horiz_scale: 100.0,
            rise: 0.0,
        }
    }
}

struct ContentInterpreter<'a> {
    store: &'a PdfDocStore,
    view_box: PdfRect,
    rotation: i32,
    fonts: HashMap<String, FontInfo>,
    resources: BTreeMap<String, PdfValue>,
    gstate: GraphicsState,
    gstack: Vec<GraphicsState>,
    tstate: TextState,
    current_path: Vec<PathCommand>,
    pending_rect: Option<(f32, f32, f32, f32)>,
    current_point: Option<(f32, f32)>,
    subpath_start: Option<(f32, f32)>,
    text_spans: Vec<TextSpan>,
    graphics: Vec<GraphicOp>,
}

impl<'a> ContentInterpreter<'a> {
    fn new(
        store: &'a PdfDocStore,
        view_box: PdfRect,
        rotation: i32,
        fonts: HashMap<String, FontInfo>,
        resources: BTreeMap<String, PdfValue>,
    ) -> Self {
        Self {
            store,
            view_box,
            rotation,
            fonts,
            resources,
            gstate: GraphicsState::default(),
            gstack: Vec::new(),
            tstate: TextState::default(),
            current_path: Vec::new(),
            pending_rect: None,
            current_point: None,
            subpath_start: None,
            text_spans: Vec::new(),
            graphics: Vec::new(),
        }
    }

    fn execute(&mut self, stream: &[u8], depth: usize) {
        if depth > 6 {
            return;
        }
        let mut sc = Scanner::new(stream, 0);
        let mut operands: Vec<PdfValue> = Vec::with_capacity(16);

        while !sc.is_eof() {
            sc.skip_ws_and_comments();
            if sc.is_eof() {
                break;
            }
            let before = sc.pos;
            let Some(val) = sc.parse_value(false, 0) else {
                if sc.pos == before {
                    sc.pos += 1;
                }
                continue;
            };
            match val {
                PdfValue::Operator(op) => {
                    if op == "BI" {
                        // Skip inline image data up to `EI`
                        if let Some(rel) = find_subslice(&stream[sc.pos..], b"EI") {
                            sc.pos += rel + 2;
                        } else {
                            break;
                        }
                    } else {
                        self.handle_operator(&op, &operands, depth);
                    }
                    operands.clear();
                }
                other => {
                    if operands.len() < 128 {
                        operands.push(other);
                    }
                }
            }
        }
    }

    fn handle_operator(&mut self, op: &str, args: &[PdfValue], depth: usize) {
        match op {
            // Graphics state stack & CTM
            "q" => {
                if self.gstack.len() < 64 {
                    self.gstack.push(self.gstate.clone());
                }
            }
            "Q" => {
                if let Some(prev) = self.gstack.pop() {
                    self.gstate = prev;
                }
            }
            "cm" => {
                if let Some(m) = args_matrix(args) {
                    self.gstate.ctm = multiply_matrix(m, self.gstate.ctm);
                }
            }
            "w" => {
                if let Some(w) = arg_f32(args, 0) {
                    self.gstate.line_width = w.max(0.1);
                }
            }

            // Colors
            "rg" => {
                if let (Some(r), Some(g), Some(b)) = (arg_f32(args, 0), arg_f32(args, 1), arg_f32(args, 2)) {
                    self.gstate.fill_color = RgbColor::new(r, g, b);
                }
            }
            "RG" => {
                if let (Some(r), Some(g), Some(b)) = (arg_f32(args, 0), arg_f32(args, 1), arg_f32(args, 2)) {
                    self.gstate.stroke_color = RgbColor::new(r, g, b);
                }
            }
            "g" => {
                if let Some(gray) = arg_f32(args, 0) {
                    self.gstate.fill_color = RgbColor::from_gray(gray);
                }
            }
            "G" => {
                if let Some(gray) = arg_f32(args, 0) {
                    self.gstate.stroke_color = RgbColor::from_gray(gray);
                }
            }
            "k" => {
                if let (Some(c), Some(m), Some(y), Some(k)) = (
                    arg_f32(args, 0),
                    arg_f32(args, 1),
                    arg_f32(args, 2),
                    arg_f32(args, 3),
                ) {
                    self.gstate.fill_color = RgbColor::from_cmyk(c, m, y, k);
                }
            }
            "K" => {
                if let (Some(c), Some(m), Some(y), Some(k)) = (
                    arg_f32(args, 0),
                    arg_f32(args, 1),
                    arg_f32(args, 2),
                    arg_f32(args, 3),
                ) {
                    self.gstate.stroke_color = RgbColor::from_cmyk(c, m, y, k);
                }
            }
            "sc" | "scn" => {
                if let Some(c) = color_from_args(args) {
                    self.gstate.fill_color = c;
                }
            }
            "SC" | "SCN" => {
                if let Some(c) = color_from_args(args) {
                    self.gstate.stroke_color = c;
                }
            }

            // Path construction
            "m" => {
                if let (Some(x), Some(y)) = (arg_f32(args, 0), arg_f32(args, 1)) {
                    let pt = self.to_page_point(x, y);
                    self.pending_rect = None;
                    self.current_path.push(PathCommand::MoveTo(pt.0, pt.1));
                    self.current_point = Some(pt);
                    self.subpath_start = Some(pt);
                }
            }
            "l" => {
                if let (Some(x), Some(y)) = (arg_f32(args, 0), arg_f32(args, 1)) {
                    let pt = self.to_page_point(x, y);
                    self.pending_rect = None;
                    self.current_path.push(PathCommand::LineTo(pt.0, pt.1));
                    self.current_point = Some(pt);
                }
            }
            "c" => {
                if args.len() >= 6 {
                    if let (Some(x1), Some(y1), Some(x2), Some(y2), Some(x3), Some(y3)) = (
                        arg_f32(args, 0),
                        arg_f32(args, 1),
                        arg_f32(args, 2),
                        arg_f32(args, 3),
                        arg_f32(args, 4),
                        arg_f32(args, 5),
                    ) {
                        let p1 = self.to_page_point(x1, y1);
                        let p2 = self.to_page_point(x2, y2);
                        let p3 = self.to_page_point(x3, y3);
                        self.pending_rect = None;
                        self.current_path
                            .push(PathCommand::CurveTo(p1.0, p1.1, p2.0, p2.1, p3.0, p3.1));
                        self.current_point = Some(p3);
                    }
                }
            }
            "v" => {
                if let (Some(cp), Some(x2), Some(y2), Some(x3), Some(y3)) = (
                    self.current_point,
                    arg_f32(args, 0),
                    arg_f32(args, 1),
                    arg_f32(args, 2),
                    arg_f32(args, 3),
                ) {
                    let p2 = self.to_page_point(x2, y2);
                    let p3 = self.to_page_point(x3, y3);
                    self.pending_rect = None;
                    self.current_path
                        .push(PathCommand::CurveTo(cp.0, cp.1, p2.0, p2.1, p3.0, p3.1));
                    self.current_point = Some(p3);
                }
            }
            "y" => {
                if let (Some(x1), Some(y1), Some(x3), Some(y3)) = (
                    arg_f32(args, 0),
                    arg_f32(args, 1),
                    arg_f32(args, 2),
                    arg_f32(args, 3),
                ) {
                    let p1 = self.to_page_point(x1, y1);
                    let p3 = self.to_page_point(x3, y3);
                    self.pending_rect = None;
                    self.current_path
                        .push(PathCommand::CurveTo(p1.0, p1.1, p3.0, p3.1, p3.0, p3.1));
                    self.current_point = Some(p3);
                }
            }
            "h" => {
                self.current_path.push(PathCommand::Close);
                self.current_point = self.subpath_start;
            }
            "re" => {
                if let (Some(x), Some(y), Some(w), Some(h)) = (
                    arg_f32(args, 0),
                    arg_f32(args, 1),
                    arg_f32(args, 2),
                    arg_f32(args, 3),
                ) {
                    let p0 = self.to_page_point(x, y);
                    let p1 = self.to_page_point(x + w, y);
                    let p2 = self.to_page_point(x + w, y + h);
                    let p3 = self.to_page_point(x, y + h);

                    let is_axis_aligned =
                        self.gstate.ctm[1].abs() < 1e-4 && self.gstate.ctm[2].abs() < 1e-4;
                    if self.current_path.is_empty() && self.pending_rect.is_none() && is_axis_aligned {
                        let min_x = p0.0.min(p2.0);
                        let min_y = p0.1.min(p2.1);
                        let rw = (p2.0 - p0.0).abs();
                        let rh = (p2.1 - p0.1).abs();
                        self.pending_rect = Some((min_x, min_y, rw, rh));
                    } else {
                        self.materialize_pending_rect();
                        self.current_path.push(PathCommand::MoveTo(p0.0, p0.1));
                        self.current_path.push(PathCommand::LineTo(p1.0, p1.1));
                        self.current_path.push(PathCommand::LineTo(p2.0, p2.1));
                        self.current_path.push(PathCommand::LineTo(p3.0, p3.1));
                        self.current_path.push(PathCommand::Close);
                    }
                    self.current_point = Some(p0);
                    self.subpath_start = Some(p0);
                }
            }

            // Path painting
            "S" => self.paint_path(false, false, true, false),
            "s" => self.paint_path(false, false, true, true),
            "f" | "F" => self.paint_path(true, false, false, false),
            "f*" => self.paint_path(true, true, false, false),
            "B" => self.paint_path(true, false, true, false),
            "B*" => self.paint_path(true, true, true, false),
            "b" => self.paint_path(true, false, true, true),
            "b*" => self.paint_path(true, true, true, true),
            "n" => {
                self.current_path.clear();
                self.pending_rect = None;
                self.current_point = None;
            }

            // Form XObject invocation
            "Do" => {
                if let Some(name) = args.first().and_then(PdfValue::as_name) {
                    self.execute_form_xobject(name, depth + 1);
                }
            }

            // Text object operators
            "BT" => {
                self.tstate.in_text = true;
                self.tstate.tm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
                self.tstate.tlm = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];
            }
            "ET" => {
                self.tstate.in_text = false;
            }
            "Tf" => {
                if let (Some(fname), Some(size)) = (args.first().and_then(PdfValue::as_name), arg_f32(args, 1)) {
                    self.tstate.font_key = fname.to_string();
                    self.tstate.font_size = size.abs().max(0.1);
                }
            }
            "TL" => {
                if let Some(l) = arg_f32(args, 0) {
                    self.tstate.leading = l;
                }
            }
            "Tc" => {
                if let Some(tc) = arg_f32(args, 0) {
                    self.tstate.char_spacing = tc;
                }
            }
            "Tw" => {
                if let Some(tw) = arg_f32(args, 0) {
                    self.tstate.word_spacing = tw;
                }
            }
            "Tz" => {
                if let Some(tz) = arg_f32(args, 0) {
                    self.tstate.horiz_scale = tz.max(1.0);
                }
            }
            "Ts" => {
                if let Some(ts) = arg_f32(args, 0) {
                    self.tstate.rise = ts;
                }
            }
            "Td" => {
                if let (Some(tx), Some(ty)) = (arg_f32(args, 0), arg_f32(args, 1)) {
                    let m = [1.0, 0.0, 0.0, 1.0, tx, ty];
                    self.tstate.tlm = multiply_matrix(m, self.tstate.tlm);
                    self.tstate.tm = self.tstate.tlm;
                }
            }
            "TD" => {
                if let (Some(tx), Some(ty)) = (arg_f32(args, 0), arg_f32(args, 1)) {
                    self.tstate.leading = -ty;
                    let m = [1.0, 0.0, 0.0, 1.0, tx, ty];
                    self.tstate.tlm = multiply_matrix(m, self.tstate.tlm);
                    self.tstate.tm = self.tstate.tlm;
                }
            }
            "Tm" => {
                if let Some(m) = args_matrix(args) {
                    self.tstate.tm = m;
                    self.tstate.tlm = m;
                }
            }
            "T*" => {
                let m = [1.0, 0.0, 0.0, 1.0, 0.0, -self.tstate.leading];
                self.tstate.tlm = multiply_matrix(m, self.tstate.tlm);
                self.tstate.tm = self.tstate.tlm;
            }
            "Tj" => {
                if let Some(raw) = args.first().and_then(PdfValue::as_bytes) {
                    self.show_text_bytes(raw);
                }
            }
            "TJ" => {
                if let Some(arr) = args.first().and_then(PdfValue::as_array) {
                    self.show_text_array(arr);
                }
            }
            "'" => {
                let m = [1.0, 0.0, 0.0, 1.0, 0.0, -self.tstate.leading];
                self.tstate.tlm = multiply_matrix(m, self.tstate.tlm);
                self.tstate.tm = self.tstate.tlm;
                if let Some(raw) = args.first().and_then(PdfValue::as_bytes) {
                    self.show_text_bytes(raw);
                }
            }
            "\"" => {
                if let (Some(aw), Some(ac), Some(raw)) = (
                    arg_f32(args, 0),
                    arg_f32(args, 1),
                    args.get(2).and_then(PdfValue::as_bytes),
                ) {
                    self.tstate.word_spacing = aw;
                    self.tstate.char_spacing = ac;
                    let m = [1.0, 0.0, 0.0, 1.0, 0.0, -self.tstate.leading];
                    self.tstate.tlm = multiply_matrix(m, self.tstate.tlm);
                    self.tstate.tm = self.tstate.tlm;
                    self.show_text_bytes(raw);
                }
            }
            _ => {}
        }
    }

    fn execute_form_xobject(&mut self, name: &str, depth: usize) {
        let Some(xobjs_val) = self.resources.get("XObject") else {
            return;
        };
        let Some(xobjs) = self.store.resolve_dict(xobjs_val) else {
            return;
        };
        let Some(target) = xobjs.get(name) else {
            return;
        };
        let PdfValue::Stream { dict, data } = self.store.resolve(target) else {
            return;
        };
        if dict.get("Subtype").and_then(PdfValue::as_name) != Some("Form") {
            return;
        }
        let Ok(decoded) = decode_stream(dict, data) else {
            return;
        };

        let saved_gstate = self.gstate.clone();
        let saved_fonts = self.fonts.clone();
        let saved_resources = self.resources.clone();

        if let Some(mat_arr) = dict.get("Matrix").and_then(|v| self.store.resolve(v).as_array()) {
            if let Some(m) = args_matrix(mat_arr) {
                self.gstate.ctm = multiply_matrix(m, self.gstate.ctm);
            }
        }
        if let Some(res_val) = dict.get("Resources") {
            if let Some(rd) = self.store.resolve_dict(res_val) {
                let extra_fonts = self.store.build_font_map(rd);
                for (k, v) in extra_fonts {
                    self.fonts.insert(k, v);
                }
                self.resources = rd.clone();
            }
        }

        self.execute(&decoded, depth);

        self.gstate = saved_gstate;
        self.fonts = saved_fonts;
        self.resources = saved_resources;
    }

    fn to_page_point(&self, x: f32, y: f32) -> (f32, f32) {
        let (ux, uy) = transform_point(self.gstate.ctm, x, y);
        self.user_to_page(ux, uy)
    }

    fn user_to_page(&self, ux: f32, uy: f32) -> (f32, f32) {
        let sx = ux - self.view_box.x;
        let sy = (self.view_box.y + self.view_box.height) - uy;
        match self.rotation {
            90 => (self.view_box.height - sy, sx),
            180 => (self.view_box.width - sx, self.view_box.height - sy),
            270 => (sy, self.view_box.width - sx),
            _ => (sx, sy),
        }
    }

    fn materialize_pending_rect(&mut self) {
        if let Some((rx, ry, rw, rh)) = self.pending_rect.take() {
            self.current_path.push(PathCommand::MoveTo(rx, ry));
            self.current_path.push(PathCommand::LineTo(rx + rw, ry));
            self.current_path.push(PathCommand::LineTo(rx + rw, ry + rh));
            self.current_path.push(PathCommand::LineTo(rx, ry + rh));
            self.current_path.push(PathCommand::Close);
        }
    }

    fn paint_path(&mut self, fill: bool, even_odd: bool, stroke: bool, close: bool) {
        let fill_color = if fill {
            Some(self.gstate.fill_color)
        } else {
            None
        };
        let stroke_color = if stroke {
            Some(self.gstate.stroke_color)
        } else {
            None
        };
        let scale = self.gstate.ctm[0]
            .hypot(self.gstate.ctm[1])
            .max(self.gstate.ctm[2].hypot(self.gstate.ctm[3]))
            .max(0.01);
        let sw = (self.gstate.line_width * scale).max(0.25);

        if let Some((x, y, w, h)) = self.pending_rect.take() {
            if self.current_path.is_empty() {
                self.graphics.push(GraphicOp::Rect {
                    x,
                    y,
                    width: w,
                    height: h,
                    fill: fill_color,
                    stroke: stroke_color,
                    stroke_width: sw,
                });
                self.current_point = None;
                return;
            } else {
                // Re-insert as commands
                self.current_path.insert(0, PathCommand::Close);
                self.current_path.insert(0, PathCommand::LineTo(x, y + h));
                self.current_path.insert(0, PathCommand::LineTo(x + w, y + h));
                self.current_path.insert(0, PathCommand::LineTo(x + w, y));
                self.current_path.insert(0, PathCommand::MoveTo(x, y));
            }
        }

        if !self.current_path.is_empty() {
            let mut cmds = std::mem::take(&mut self.current_path);
            if close && !matches!(cmds.last(), Some(PathCommand::Close)) {
                cmds.push(PathCommand::Close);
            }
            self.graphics.push(GraphicOp::Path {
                commands: cmds,
                fill: fill_color,
                fill_even_odd: even_odd,
                stroke: stroke_color,
                stroke_width: sw,
            });
        }
        self.current_point = None;
    }

    fn current_font(&self) -> FontInfo {
        self.fonts
            .get(&self.tstate.font_key)
            .cloned()
            .unwrap_or_default()
    }

    fn show_text_bytes(&mut self, raw: &[u8]) {
        if raw.is_empty() {
            return;
        }
        let font = self.current_font();
        let decoded = font.decode_bytes(raw);
        let advance = self.compute_text_advance(&font, raw, &decoded);
        self.emit_text_span(&font, decoded, advance);
        self.advance_tm(advance);
    }

    fn show_text_array(&mut self, arr: &[PdfValue]) {
        let font = self.current_font();
        let h_scale = self.tstate.horiz_scale / 100.0;

        let mut acc_text = String::new();
        let mut acc_advance = 0.0f32;
        let mut start_tm = self.tstate.tm;

        for item in arr {
            match item {
                PdfValue::String(raw) => {
                    let decoded = font.decode_bytes(raw);
                    let adv = self.compute_text_advance(&font, raw, &decoded);
                    if acc_text.is_empty() {
                        start_tm = self.tstate.tm;
                    }
                    acc_text.push_str(&decoded);
                    acc_advance += adv;
                    self.advance_tm(adv);
                }
                PdfValue::Int(_) | PdfValue::Real(_) => {
                    let adj = item.as_f32().unwrap_or(0.0);
                    let dx = -adj / 1000.0 * self.tstate.font_size * h_scale;
                    if adj <= -900.0 && !acc_text.is_empty() {
                        // Large column/tab jump: emit current span and start a fresh one
                        let saved_tm = self.tstate.tm;
                        self.tstate.tm = start_tm;
                        self.emit_text_span(&font, std::mem::take(&mut acc_text), acc_advance);
                        self.tstate.tm = saved_tm;
                        acc_advance = 0.0;
                        self.advance_tm(dx);
                        start_tm = self.tstate.tm;
                    } else {
                        if adj <= -180.0 && !acc_text.is_empty() && !acc_text.ends_with(' ') {
                            acc_text.push(' ');
                        }
                        acc_advance += dx;
                        self.advance_tm(dx);
                    }
                }
                _ => {}
            }
        }

        if !acc_text.is_empty() {
            let final_tm = self.tstate.tm;
            self.tstate.tm = start_tm;
            self.emit_text_span(&font, acc_text, acc_advance);
            self.tstate.tm = final_tm;
        }
    }

    fn compute_text_advance(&self, font: &FontInfo, raw: &[u8], decoded: &str) -> f32 {
        let h_scale = self.tstate.horiz_scale / 100.0;
        let base_w = font.measure_raw_width(raw, decoded, self.tstate.font_size);
        let char_count = decoded.chars().count() as f32;
        let space_count = decoded.chars().filter(|&c| c == ' ').count() as f32;
        (base_w + char_count * self.tstate.char_spacing + space_count * self.tstate.word_spacing)
            * h_scale
    }

    fn emit_text_span(&mut self, font: &FontInfo, text: String, advance_text_space: f32) {
        if text.is_empty() {
            return;
        }
        let trm = multiply_matrix(self.tstate.tm, self.gstate.ctm);
        let (ux, uy) = transform_point(trm, 0.0, self.tstate.rise);
        let (sx, baseline_y) = self.user_to_page(ux, uy);

        let scale_x = trm[0].hypot(trm[1]).max(0.01);
        let scale_y = trm[2].hypot(trm[3]).max(0.01);
        let eff_size = (self.tstate.font_size * scale_y).clamp(2.0, 300.0);
        let width = (advance_text_space * scale_x).abs().max(eff_size * 0.25);
        let height = eff_size * 1.15;
        let top_y = baseline_y - eff_size * 0.82;

        self.text_spans.push(TextSpan {
            x: sx,
            y: top_y,
            width,
            height,
            baseline_y,
            font_name: font.name.clone(),
            font_size: eff_size,
            bold: font.bold,
            italic: font.italic,
            monospace: font.monospace,
            color: self.gstate.fill_color,
            text,
        });
    }

    fn advance_tm(&mut self, dx: f32) {
        let m = [1.0, 0.0, 0.0, 1.0, dx, 0.0];
        self.tstate.tm = multiply_matrix(m, self.tstate.tm);
    }
}

// ============================================================================
// Reading-Order Line Grouping & Plain Text Reconstruction
// ============================================================================

fn group_spans_into_lines(spans: &[TextSpan]) -> Vec<Vec<usize>> {
    if spans.is_empty() {
        return Vec::new();
    }
    let mut order: Vec<usize> = (0..spans.len()).collect();
    order.sort_by(|&a, &b| {
        spans[a]
            .baseline_y
            .partial_cmp(&spans[b].baseline_y)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| {
                spans[a]
                    .x
                    .partial_cmp(&spans[b].x)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
    });

    let mut lines: Vec<(f32, f32, Vec<usize>)> = Vec::new(); // (baseline_y, font_size, indices)
    for idx in order {
        let sp = &spans[idx];
        if let Some((ly, lfs, idxs)) = lines.last_mut() {
            let tol = lfs.max(sp.font_size) * 0.45;
            if (sp.baseline_y - *ly).abs() <= tol {
                idxs.push(idx);
                continue;
            }
        }
        lines.push((sp.baseline_y, sp.font_size, vec![idx]));
    }

    lines
        .into_iter()
        .map(|(_, _, mut idxs)| {
            idxs.sort_by(|&a, &b| {
                spans[a]
                    .x
                    .partial_cmp(&spans[b].x)
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
            idxs
        })
        .collect()
}

fn reconstruct_plain_text(spans: &[TextSpan]) -> String {
    let lines = group_spans_into_lines(spans);
    let mut out_lines = Vec::with_capacity(lines.len());

    for line_idxs in lines {
        let mut line = String::new();
        let mut prev_right: Option<f32> = None;
        for idx in line_idxs {
            let sp = &spans[idx];
            if let Some(pr) = prev_right {
                let gap = sp.x - pr;
                if gap > sp.font_size * 0.16 && !line.ends_with(' ') && !sp.text.starts_with(' ') {
                    line.push(' ');
                }
            }
            line.push_str(&sp.text);
            prev_right = Some(sp.x + sp.width);
        }
        let trimmed = line.trim();
        if !trimmed.is_empty() {
            out_lines.push(trimmed.to_string());
        }
    }

    out_lines.join("\n")
}

// ============================================================================
// XRef Table, XRef Stream, ObjStm, Linear Scan & Stream Filters
// ============================================================================

fn find_startxref(data: &[u8]) -> Option<usize> {
    let tail_start = data.len().saturating_sub(4096);
    let tail = &data[tail_start..];
    let rel = rfind_subslice(tail, b"startxref")?;
    let mut sc = Scanner::new(data, tail_start + rel + 9);
    sc.skip_ws_and_comments();
    let val = sc.parse_value(false, 0)?;
    let offset = val.as_i64()?;
    if offset >= 0 && (offset as usize) < data.len() {
        Some(offset as usize)
    } else {
        None
    }
}

fn parse_classic_xref(
    sc: &mut Scanner<'_>,
    entries: &mut BTreeMap<u32, XrefEntry>,
) -> Option<BTreeMap<String, PdfValue>> {
    let kw = sc.read_keyword();
    if kw != "xref" {
        return None;
    }
    loop {
        sc.skip_ws_and_comments();
        if sc.starts_with(b"trailer") {
            let _ = sc.read_keyword();
            sc.skip_ws_and_comments();
            return sc.parse_dict(0);
        }
        if sc.is_eof() {
            return None;
        }
        let Some(first_id) = sc.parse_value(false, 0).and_then(|v| v.as_i64()) else {
            return None;
        };
        let Some(count) = sc.parse_value(false, 0).and_then(|v| v.as_i64()) else {
            return None;
        };
        if first_id < 0 || count < 0 || count > 500_000 {
            return None;
        }
        for i in 0..count {
            let Some(off) = sc.parse_value(false, 0).and_then(|v| v.as_i64()) else {
                break;
            };
            let _gen = sc.parse_value(false, 0);
            let flag = sc.read_keyword();
            if flag == "n" && off > 0 {
                let obj_id = (first_id + i) as u32;
                entries
                    .entry(obj_id)
                    .or_insert(XrefEntry::Offset(off as usize));
            }
        }
    }
}

fn parse_xref_stream(
    dict: &BTreeMap<String, PdfValue>,
    decoded: &[u8],
    entries: &mut BTreeMap<u32, XrefEntry>,
) {
    let Some(w_arr) = dict.get("W").and_then(PdfValue::as_array) else {
        return;
    };
    if w_arr.len() < 3 {
        return;
    }
    let w1 = w_arr[0].as_i64().unwrap_or(0).max(0) as usize;
    let w2 = w_arr[1].as_i64().unwrap_or(0).max(0) as usize;
    let w3 = w_arr[2].as_i64().unwrap_or(0).max(0) as usize;
    let row_size = w1 + w2 + w3;
    if row_size == 0 {
        return;
    }

    let size = dict.get("Size").and_then(PdfValue::as_i64).unwrap_or(0).max(0) as u32;
    let mut ranges: Vec<(u32, u32)> = Vec::new();
    if let Some(idx_arr) = dict.get("Index").and_then(PdfValue::as_array) {
        for pair in idx_arr.chunks_exact(2) {
            let start = pair[0].as_i64().unwrap_or(0).max(0) as u32;
            let count = pair[1].as_i64().unwrap_or(0).max(0) as u32;
            ranges.push((start, count));
        }
    } else {
        ranges.push((0, size));
    }

    let mut pos = 0usize;
    for (start_id, count) in ranges {
        for i in 0..count {
            if pos + row_size > decoded.len() {
                return;
            }
            let f1 = if w1 == 0 {
                1u64
            } else {
                read_be_uint(&decoded[pos..pos + w1])
            };
            let f2 = read_be_uint(&decoded[pos + w1..pos + w1 + w2]);
            let f3 = read_be_uint(&decoded[pos + w1 + w2..pos + row_size]);
            pos += row_size;

            let obj_id = start_id + i;
            match f1 {
                1 if f2 > 0 => {
                    entries
                        .entry(obj_id)
                        .or_insert(XrefEntry::Offset(f2 as usize));
                }
                2 => {
                    entries.entry(obj_id).or_insert(XrefEntry::Compressed {
                        obj_stm: f2 as u32,
                        index: f3 as usize,
                    });
                }
                _ => {}
            }
        }
    }
}

fn read_be_uint(bytes: &[u8]) -> u64 {
    let mut v = 0u64;
    for &b in bytes {
        v = (v << 8) | b as u64;
    }
    v
}

fn parse_indirect_object_at(data: &[u8], offset: usize) -> Option<(u32, PdfValue)> {
    let mut sc = Scanner::new(data, offset);
    sc.skip_ws_and_comments();
    let id = sc.parse_value(false, 0)?.as_i64()?;
    let _gen = sc.parse_value(false, 0)?.as_i64()?;
    let kw = sc.read_keyword();
    if kw != "obj" || id <= 0 {
        return None;
    }
    let val = sc.parse_value(true, 0)?;
    Some((id as u32, val))
}

fn linear_scan_objects(data: &[u8]) -> Vec<(u32, PdfValue)> {
    let mut found = Vec::new();
    let mut i = 0usize;

    while i + 6 < data.len() {
        // Object declarations begin at start of file or right after whitespace/newline
        let at_boundary = i == 0 || matches!(data[i - 1], b'\n' | b'\r' | b' ' | b'\t');
        if at_boundary && data[i].is_ascii_digit() {
            let mut sc = Scanner::new(data, i);
            let start_pos = sc.pos;
            if let Some(id) = sc.parse_value(false, 0).and_then(|v| v.as_i64()) {
                if id > 0 {
                    if let Some(gen) = sc.parse_value(false, 0).and_then(|v| v.as_i64()) {
                        if (0..=65535).contains(&gen) {
                            let kw = sc.read_keyword();
                            if kw == "obj" {
                                if let Some(val) = sc.parse_value(true, 0) {
                                    found.push((id as u32, val));
                                    // Advance past parsed object (and stream body!)
                                    i = sc.pos.max(start_pos + 1);
                                    continue;
                                }
                            }
                        }
                    }
                }
            }
        }
        i += 1;
    }

    found
}

fn find_any_trailer(data: &[u8]) -> Option<BTreeMap<String, PdfValue>> {
    let rel = rfind_subslice(data, b"trailer")?;
    let mut sc = Scanner::new(data, rel + 7);
    sc.skip_ws_and_comments();
    sc.parse_dict(0)
}

fn unpack_object_stream(
    dict: &BTreeMap<String, PdfValue>,
    decoded: &[u8],
) -> Vec<(u32, PdfValue)> {
    let n = dict.get("N").and_then(PdfValue::as_i64).unwrap_or(0).max(0) as usize;
    let first = dict
        .get("First")
        .and_then(PdfValue::as_i64)
        .unwrap_or(0)
        .max(0) as usize;
    if n == 0 || first > decoded.len() {
        return Vec::new();
    }

    let mut header_sc = Scanner::new(&decoded[..first], 0);
    let mut pairs = Vec::with_capacity(n);
    for _ in 0..n {
        let Some(obj_num) = header_sc.parse_value(false, 0).and_then(|v| v.as_i64()) else {
            break;
        };
        let Some(rel_off) = header_sc.parse_value(false, 0).and_then(|v| v.as_i64()) else {
            break;
        };
        if obj_num > 0 && rel_off >= 0 {
            pairs.push((obj_num as u32, rel_off as usize));
        }
    }

    let mut out = Vec::with_capacity(pairs.len());
    for (obj_num, rel_off) in pairs {
        let abs = first + rel_off;
        if abs >= decoded.len() {
            continue;
        }
        let mut sc = Scanner::new(decoded, abs);
        if let Some(val) = sc.parse_value(false, 0) {
            out.push((obj_num, val));
        }
    }
    out
}

fn decode_stream(dict: &BTreeMap<String, PdfValue>, raw: &[u8]) -> Result<Vec<u8>, PdfError> {
    let mut filters: Vec<String> = Vec::new();
    if let Some(f) = dict.get("Filter") {
        match f {
            PdfValue::Name(n) => filters.push(n.clone()),
            PdfValue::Array(arr) => {
                for item in arr {
                    if let Some(n) = item.as_name() {
                        filters.push(n.to_string());
                    }
                }
            }
            _ => {}
        }
    }

    if filters.is_empty() {
        return Ok(raw.to_vec());
    }

    let parms_list: Vec<Option<&BTreeMap<String, PdfValue>>> = match dict.get("DecodeParms") {
        Some(PdfValue::Dict(d)) => vec![Some(d)],
        Some(PdfValue::Array(arr)) => arr.iter().map(PdfValue::as_dict).collect(),
        _ => Vec::new(),
    };

    let mut current = raw.to_vec();
    for (idx, filter) in filters.iter().enumerate() {
        let parms = parms_list.get(idx).copied().flatten();
        current = match filter.as_str() {
            "FlateDecode" | "Fl" => {
                let inflated = flate_decompress(&current)?;
                if let Some(p) = parms {
                    apply_predictor(&inflated, p)
                } else {
                    inflated
                }
            }
            "ASCIIHexDecode" | "AHx" => decode_ascii_hex(&current),
            "ASCII85Decode" | "A85" => decode_ascii85(&current),
            "RunLengthDecode" | "RL" => decode_run_length(&current),
            other => return Err(PdfError::unsupported_compression(other)),
        };
    }

    Ok(current)
}

fn flate_decompress(input: &[u8]) -> Result<Vec<u8>, PdfError> {
    // Strip leading whitespace some non-compliant generators leave inside Flate streams
    let trimmed = if input.first() == Some(&b'\r') || input.first() == Some(&b'\n') {
        let start = input
            .iter()
            .position(|&b| b != b'\r' && b != b'\n')
            .unwrap_or(0);
        &input[start..]
    } else {
        input
    };

    let mut out = Vec::new();
    let mut zlib = ZlibDecoder::new(trimmed);
    if zlib.read_to_end(&mut out).is_ok() && !out.is_empty() {
        return Ok(out);
    }
    // Fallback: raw deflate without zlib header
    let mut raw_out = Vec::new();
    let mut deflate = DeflateDecoder::new(trimmed);
    if deflate.read_to_end(&mut raw_out).is_ok() {
        return Ok(raw_out);
    }
    // Partial zlib decode fallback (some PDFs omit the trailing Adler-32 checksum)
    if !out.is_empty() {
        return Ok(out);
    }
    Err(PdfError::corrupt_structure("FlateDecode stream decompression failed"))
}

fn apply_predictor(data: &[u8], parms: &BTreeMap<String, PdfValue>) -> Vec<u8> {
    let predictor = parms.get("Predictor").and_then(PdfValue::as_i64).unwrap_or(1);
    if predictor <= 1 {
        return data.to_vec();
    }
    let columns = parms
        .get("Columns")
        .and_then(PdfValue::as_i64)
        .unwrap_or(1)
        .max(1) as usize;
    let colors = parms
        .get("Colors")
        .and_then(PdfValue::as_i64)
        .unwrap_or(1)
        .max(1) as usize;
    let bpc = parms
        .get("BitsPerComponent")
        .and_then(PdfValue::as_i64)
        .unwrap_or(8)
        .max(1) as usize;

    let bpp = ((colors * bpc) + 7) / 8;
    let row_bytes = ((columns * colors * bpc) + 7) / 8;
    if row_bytes == 0 {
        return data.to_vec();
    }

    if predictor == 2 {
        // TIFF Predictor 2 (horizontal differencing)
        let mut out = data.to_vec();
        for row in out.chunks_mut(row_bytes) {
            for i in bpp..row.len() {
                row[i] = row[i].wrapping_add(row[i - bpp]);
            }
        }
        return out;
    }

    if (10..=15).contains(&predictor) {
        // PNG predictors (1 filter tag byte per row)
        let stride = row_bytes + 1;
        let mut out = Vec::with_capacity(data.len());
        let mut prev_row = vec![0u8; row_bytes];
        for chunk in data.chunks(stride) {
            if chunk.len() < 2 {
                break;
            }
            let filter_type = chunk[0];
            let src = &chunk[1..];
            let mut cur = vec![0u8; src.len()];
            for i in 0..src.len() {
                let raw = src[i];
                let left = if i >= bpp { cur[i - bpp] } else { 0 };
                let up = prev_row.get(i).copied().unwrap_or(0);
                let up_left = if i >= bpp {
                    prev_row.get(i - bpp).copied().unwrap_or(0)
                } else {
                    0
                };
                cur[i] = match filter_type {
                    0 => raw,
                    1 => raw.wrapping_add(left),
                    2 => raw.wrapping_add(up),
                    3 => raw.wrapping_add(((left as u16 + up as u16) / 2) as u8),
                    4 => raw.wrapping_add(paeth(left, up, up_left)),
                    _ => raw,
                };
            }
            out.extend_from_slice(&cur);
            prev_row = cur;
        }
        return out;
    }

    data.to_vec()
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let (a, b, c) = (a as i32, b as i32, c as i32);
    let p = a + b - c;
    let pa = (p - a).abs();
    let pb = (p - b).abs();
    let pc = (p - c).abs();
    if pa <= pb && pa <= pc {
        a as u8
    } else if pb <= pc {
        b as u8
    } else {
        c as u8
    }
}

fn decode_ascii_hex(input: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut high: Option<u8> = None;
    for &b in input {
        if b == b'>' {
            break;
        }
        if is_pdf_ws(b) {
            continue;
        }
        if let Some(v) = hex_val(b) {
            match high {
                None => high = Some(v),
                Some(h) => {
                    out.push((h << 4) | v);
                    high = None;
                }
            }
        }
    }
    if let Some(h) = high {
        out.push(h << 4);
    }
    out
}

fn decode_ascii85(input: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut group = [0u32; 5];
    let mut count = 0usize;
    let mut i = 0;

    while i < input.len() {
        let b = input[i];
        i += 1;
        if b == b'~' {
            break;
        }
        if is_pdf_ws(b) {
            continue;
        }
        if b == b'z' && count == 0 {
            out.extend_from_slice(&[0, 0, 0, 0]);
            continue;
        }
        if (b'!'..=b'u').contains(&b) {
            group[count] = (b - b'!') as u32;
            count += 1;
            if count == 5 {
                let val = (((group[0] * 85 + group[1]) * 85 + group[2]) * 85 + group[3]) * 85
                    + group[4];
                out.extend_from_slice(&val.to_be_bytes());
                count = 0;
            }
        }
    }
    if count > 1 {
        for g in group.iter_mut().skip(count) {
            *g = 84;
        }
        let val =
            (((group[0] * 85 + group[1]) * 85 + group[2]) * 85 + group[3]) * 85 + group[4];
        let bytes = val.to_be_bytes();
        out.extend_from_slice(&bytes[..(count - 1)]);
    }
    out
}

fn decode_run_length(input: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < input.len() {
        let len = input[i];
        i += 1;
        if len == 128 {
            break;
        } else if len < 128 {
            let count = (len as usize) + 1;
            let end = (i + count).min(input.len());
            out.extend_from_slice(&input[i..end]);
            i = end;
        } else if i < input.len() {
            let count = 257 - (len as usize);
            let byte = input[i];
            i += 1;
            out.resize(out.len() + count, byte);
        }
    }
    out
}

// ============================================================================
// Matrix & Byte Utilities
// ============================================================================

fn multiply_matrix(m1: [f32; 6], m2: [f32; 6]) -> [f32; 6] {
    [
        m1[0] * m2[0] + m1[1] * m2[2],
        m1[0] * m2[1] + m1[1] * m2[3],
        m1[2] * m2[0] + m1[3] * m2[2],
        m1[2] * m2[1] + m1[3] * m2[3],
        m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
        m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
    ]
}

fn transform_point(m: [f32; 6], x: f32, y: f32) -> (f32, f32) {
    (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
}

fn arg_f32(args: &[PdfValue], idx: usize) -> Option<f32> {
    args.get(idx).and_then(PdfValue::as_f32)
}

fn args_matrix(args: &[PdfValue]) -> Option<[f32; 6]> {
    if args.len() < 6 {
        return None;
    }
    Some([
        args[0].as_f32()?,
        args[1].as_f32()?,
        args[2].as_f32()?,
        args[3].as_f32()?,
        args[4].as_f32()?,
        args[5].as_f32()?,
    ])
}

fn color_from_args(args: &[PdfValue]) -> Option<RgbColor> {
    let nums: Vec<f32> = args.iter().filter_map(PdfValue::as_f32).collect();
    match nums.len() {
        1 => Some(RgbColor::from_gray(nums[0])),
        3 => Some(RgbColor::new(nums[0], nums[1], nums[2])),
        4 => Some(RgbColor::from_cmyk(nums[0], nums[1], nums[2], nums[3])),
        _ => None,
    }
}

#[inline]
fn is_pdf_ws(b: u8) -> bool {
    matches!(b, 0x00 | 0x09 | 0x0A | 0x0C | 0x0D | 0x20)
}

#[inline]
fn is_pdf_delim(b: u8) -> bool {
    matches!(
        b,
        b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%'
    )
}

#[inline]
fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn rfind_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack.windows(needle.len()).rposition(|w| w == needle)
}
