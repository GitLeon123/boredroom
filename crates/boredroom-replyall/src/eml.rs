//! Pure-Rust RFC 5322 `.eml` serializer and parser (no JS dependencies).
//! Supports header folding/unfolding, RFC 2047 UTF-8 encoded words, multipart/alternative
//! or multipart/mixed extraction, quoted-printable, and base64 bodies.

use base64::Engine;
use boredroom_core::{new_id, BoredError, EmailMessage, EmailThread, MailFolder};
use chrono::Utc;

/// Serialize an `EmailThread` into a standards-compliant RFC 5322 `.eml` string (`\r\n` endings).
pub fn thread_to_eml(thread: &EmailThread) -> String {
    let primary = thread.messages.last();
    let (from_header, to_list, cc_list, timestamp, primary_body) = match primary {
        Some(m) => (
            format_address(&m.from_name, &m.from_email),
            m.to.clone(),
            m.cc.clone(),
            m.timestamp.clone(),
            m.body.clone(),
        ),
        None => (
            "unknown@boredroom.local".to_string(),
            vec!["alex@boredroom.local".to_string()],
            Vec::new(),
            thread.updated_at.clone(),
            thread.snippet.clone(),
        ),
    };

    let mut out = String::new();
    push_header(&mut out, "From", &from_header);
    if !to_list.is_empty() {
        push_header(&mut out, "To", &to_list.join(", "));
    }
    if !cc_list.is_empty() {
        push_header(&mut out, "Cc", &cc_list.join(", "));
    }
    push_header(&mut out, "Subject", &thread.subject);
    let rfc_date = Utc::now().to_rfc2822();
    push_header(&mut out, "Date", &rfc_date);
    push_header(
        &mut out,
        "Message-ID",
        &format!("<{}@replyall.boredroom.local>", sanitize_msg_id(&thread.id)),
    );
    push_header(&mut out, "MIME-Version", "1.0");
    push_header(&mut out, "Content-Type", "text/plain; charset=\"UTF-8\"");
    push_header(&mut out, "Content-Transfer-Encoding", "8bit");
    if !timestamp.trim().is_empty() {
        push_header(&mut out, "X-Boredroom-Timestamp", &timestamp);
    }
    if !thread.labels.is_empty() {
        push_header(&mut out, "X-Boredroom-Labels", &thread.labels.join(", "));
    }
    out.push_str("\r\n");

    let mut body = primary_body;
    if thread.messages.len() > 1 {
        body.push_str("\n\n--- Earlier messages in thread ---\n");
        for earlier in thread.messages[..thread.messages.len() - 1].iter().rev() {
            body.push_str(&format!(
                "\nOn {}, {} <{}> wrote:\n",
                earlier.timestamp, earlier.from_name, earlier.from_email
            ));
            for line in earlier.body.lines() {
                body.push_str("> ");
                body.push_str(line);
                body.push('\n');
            }
        }
    }

    // Normalize body line endings to CRLF.
    let normalized = normalize_crlf(&body);
    out.push_str(&normalized);
    if !out.ends_with("\r\n") {
        out.push_str("\r\n");
    }
    out
}

/// Parse an RFC 5322 `.eml` document into an `EmailThread` ready for the Inbox.
pub fn parse_eml(raw: &str) -> Result<EmailThread, BoredError> {
    let trimmed = raw.trim_start_matches('\u{feff}');
    if trimmed.trim().is_empty() {
        return Err(BoredError::parse_failed(
            "The .eml file is empty.",
        ));
    }

    let (header_block, raw_body) = split_headers_and_body(trimmed);
    let headers = parse_headers(header_block);

    let from_raw = get_header(&headers, "from").unwrap_or_default();
    let subject_raw = get_header(&headers, "subject").unwrap_or_default();
    let to_raw = get_header(&headers, "to").unwrap_or_default();
    let cc_raw = get_header(&headers, "cc").unwrap_or_default();
    let date_raw = get_header(&headers, "x-boredroom-timestamp")
        .or_else(|| get_header(&headers, "date"))
        .unwrap_or_else(|| Utc::now().format("%b %d, %H:%M").to_string());
    let labels_raw = get_header(&headers, "x-boredroom-labels").unwrap_or_default();
    let content_type = get_header(&headers, "content-type")
        .unwrap_or_else(|| "text/plain; charset=utf-8".to_string());
    let transfer_encoding = get_header(&headers, "content-transfer-encoding").unwrap_or_default();

    let body = extract_body(raw_body, &content_type, &transfer_encoding);

    if from_raw.trim().is_empty() && subject_raw.trim().is_empty() && body.trim().is_empty() {
        return Err(BoredError::parse_failed(
            "Missing standard RFC 5322 headers (From / Subject) and message body.",
        ));
    }

    let (from_name, from_email) = parse_single_mailbox(&decode_rfc2047(&from_raw));
    let subject = {
        let decoded = decode_rfc2047(&subject_raw).trim().to_string();
        if decoded.is_empty() {
            "(No Subject)".to_string()
        } else {
            decoded
        }
    };

    let to = parse_address_list(&decode_rfc2047(&to_raw));
    let cc = parse_address_list(&decode_rfc2047(&cc_raw));
    let mut labels: Vec<String> = labels_raw
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if labels.is_empty() {
        labels.push("Imported".to_string());
    }

    let snippet = build_snippet(&body);
    let display_time = format_display_date(&date_raw);

    let msg = EmailMessage {
        id: new_id("msg"),
        from_name,
        from_email,
        to: if to.is_empty() {
            vec!["alex@boredroom.local".to_string()]
        } else {
            to
        },
        cc,
        timestamp: display_time.clone(),
        body,
        is_outgoing: false,
    };

    Ok(EmailThread {
        id: new_id("thr"),
        subject,
        snippet,
        folder: MailFolder::Inbox,
        labels,
        unread: true,
        starred: false,
        snoozed_until: None,
        attachments: Vec::new(),
        messages: vec![msg],
        updated_at: display_time,
    })
}

pub fn build_snippet(body: &str) -> String {
    let first = body
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with('>'))
        .unwrap_or("(No preview)");
    let chars: Vec<char> = first.chars().collect();
    if chars.len() > 110 {
        let cut: String = chars[..107].iter().collect();
        format!("{cut}...")
    } else {
        first.to_string()
    }
}

fn push_header(out: &mut String, name: &str, value: &str) {
    let clean_val = value.replace(['\r', '\n'], " ");
    out.push_str(name);
    out.push_str(": ");
    out.push_str(clean_val.trim());
    out.push_str("\r\n");
}

fn format_address(name: &str, email: &str) -> String {
    let clean_name = name.trim();
    let clean_email = email.trim();
    if clean_name.is_empty() || clean_name.eq_ignore_ascii_case(clean_email) {
        clean_email.to_string()
    } else if clean_name.contains([',', '"', ';', '<', '>']) {
        let escaped = clean_name.replace('\\', "\\\\").replace('"', "\\\"");
        format!("\"{escaped}\" <{clean_email}>")
    } else {
        format!("{clean_name} <{clean_email}>")
    }
}

fn sanitize_msg_id(id: &str) -> String {
    let clean: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '.')
        .collect();
    if clean.is_empty() {
        new_id("eml")
    } else {
        clean
    }
}

fn normalize_crlf(text: &str) -> String {
    let lf = text.replace("\r\n", "\n").replace('\r', "\n");
    lf.replace('\n', "\r\n")
}

fn split_headers_and_body(input: &str) -> (&str, &str) {
    if let Some(pos) = input.find("\r\n\r\n") {
        return (&input[..pos], &input[pos + 4..]);
    }
    if let Some(pos) = input.find("\n\n") {
        return (&input[..pos], &input[pos + 2..]);
    }
    // Check if the input even looks like headers (contains ':')
    if input.lines().next().is_some_and(|l| l.contains(':')) {
        (input, "")
    } else {
        ("", input)
    }
}

fn parse_headers(header_block: &str) -> Vec<(String, String)> {
    let mut unfolded: Vec<String> = Vec::new();
    for raw_line in header_block.lines() {
        let line = raw_line.trim_end_matches('\r');
        if (line.starts_with(' ') || line.starts_with('\t')) && !unfolded.is_empty() {
            if let Some(last) = unfolded.last_mut() {
                last.push(' ');
                last.push_str(line.trim());
            }
        } else if !line.trim().is_empty() {
            unfolded.push(line.to_string());
        }
    }

    let mut out = Vec::new();
    for line in unfolded {
        if let Some((name, val)) = line.split_once(':') {
            out.push((name.trim().to_ascii_lowercase(), val.trim().to_string()));
        }
    }
    out
}

fn get_header(headers: &[(String, String)], key: &str) -> Option<String> {
    let target = key.to_ascii_lowercase();
    headers
        .iter()
        .find(|(k, _)| k == &target)
        .map(|(_, v)| v.clone())
}

fn parse_single_mailbox(raw: &str) -> (String, String) {
    let s = raw.trim();
    if s.is_empty() {
        return ("Unknown Sender".into(), "unknown@boredroom.local".into());
    }
    if let (Some(lt), Some(gt)) = (s.rfind('<'), s.rfind('>')) {
        if lt < gt {
            let email = s[lt + 1..gt].trim().to_string();
            let name = s[..lt]
                .trim()
                .trim_matches('"')
                .replace("\\\"", "\"")
                .trim()
                .to_string();
            let display = if name.is_empty() {
                email
                    .split('@')
                    .next()
                    .unwrap_or("Sender")
                    .to_string()
            } else {
                name
            };
            return (display, email);
        }
    }
    let email = s.trim_matches('"').to_string();
    let display = email.split('@').next().unwrap_or(&email).to_string();
    (display, email)
}

pub fn parse_address_list(raw: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    for ch in raw.chars() {
        match ch {
            '"' => {
                in_quotes = !in_quotes;
                cur.push(ch);
            }
            ',' | ';' if !in_quotes => {
                let item = cur.trim();
                if !item.is_empty() {
                    parts.push(extract_email_only(item));
                }
                cur.clear();
            }
            _ => cur.push(ch),
        }
    }
    let tail = cur.trim();
    if !tail.is_empty() {
        parts.push(extract_email_only(tail));
    }
    parts
}

fn extract_email_only(token: &str) -> String {
    if let (Some(lt), Some(gt)) = (token.rfind('<'), token.rfind('>')) {
        if lt < gt {
            return token[lt + 1..gt].trim().to_string();
        }
    }
    token.trim().trim_matches('"').to_string()
}

fn extract_body(raw_body: &str, content_type: &str, transfer_encoding: &str) -> String {
    let ct_lower = content_type.to_ascii_lowercase();
    if ct_lower.starts_with("multipart/") {
        if let Some(boundary) = extract_param(content_type, "boundary") {
            let marker = format!("--{boundary}");
            let mut plain_candidate = None;
            let mut html_candidate = None;
            for part in raw_body.split(&marker).skip(1) {
                let part_trimmed = part.trim_start_matches(['\r', '\n']);
                if part_trimmed.starts_with("--") {
                    break;
                }
                let (p_hdrs_raw, p_body) = split_headers_and_body(part_trimmed);
                let p_hdrs = parse_headers(p_hdrs_raw);
                let p_ct = get_header(&p_hdrs, "content-type")
                    .unwrap_or_else(|| "text/plain".to_string());
                let p_enc = get_header(&p_hdrs, "content-transfer-encoding").unwrap_or_default();
                let decoded = extract_body(p_body.trim_end_matches(['\r', '\n']), &p_ct, &p_enc);
                let p_ct_low = p_ct.to_ascii_lowercase();
                if p_ct_low.contains("text/plain") && plain_candidate.is_none() {
                    plain_candidate = Some(decoded);
                } else if p_ct_low.contains("text/html") && html_candidate.is_none() {
                    html_candidate = Some(strip_html_tags(&decoded));
                }
            }
            if let Some(text) = plain_candidate.or(html_candidate) {
                return text;
            }
        }
    }

    let decoded = decode_transfer_encoding(raw_body, transfer_encoding);
    if ct_lower.contains("text/html") {
        strip_html_tags(&decoded)
    } else {
        decoded.replace("\r\n", "\n").trim_end().to_string()
    }
}

fn extract_param(header_val: &str, param_name: &str) -> Option<String> {
    let target = param_name.to_ascii_lowercase();
    for segment in header_val.split(';').skip(1) {
        if let Some((k, v)) = segment.split_once('=') {
            if k.trim().to_ascii_lowercase() == target {
                return Some(v.trim().trim_matches('"').to_string());
            }
        }
    }
    None
}

fn decode_transfer_encoding(body: &str, encoding: &str) -> String {
    match encoding.trim().to_ascii_lowercase().as_str() {
        "base64" => {
            let compact: String = body.chars().filter(|c| !c.is_whitespace()).collect();
            base64::engine::general_purpose::STANDARD
                .decode(compact.as_bytes())
                .ok()
                .and_then(|bytes| String::from_utf8(bytes).ok())
                .unwrap_or_else(|| body.to_string())
        }
        "quoted-printable" => decode_quoted_printable(body),
        _ => body.to_string(),
    }
}

fn decode_quoted_printable(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'=' {
            if i + 2 < bytes.len() && bytes[i + 1] == b'\r' && bytes[i + 2] == b'\n' {
                i += 3;
                continue;
            }
            if i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                i += 2;
                continue;
            }
            if i + 2 < bytes.len() {
                if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                    out.push((hi << 4) | lo);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Basic RFC 2047 decoder for `=?UTF-8?B?...?=` and `=?UTF-8?Q?...?=`.
fn decode_rfc2047(input: &str) -> String {
    let mut out = String::new();
    let mut rest = input;
    while let Some(start) = rest.find("=?") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        let Some(end) = after.find("?=") else {
            out.push_str(&rest[start..]);
            return out;
        };
        let token = &after[..end];
        let mut parts = token.splitn(3, '?');
        let (_charset, enc, payload) = match (parts.next(), parts.next(), parts.next()) {
            (Some(c), Some(e), Some(p)) => (c, e, p),
            _ => {
                out.push_str(&rest[start..start + 2 + end + 2]);
                rest = &after[end + 2..];
                continue;
            }
        };
        let decoded = match enc.to_ascii_uppercase().as_str() {
            "B" => base64::engine::general_purpose::STANDARD
                .decode(payload.as_bytes())
                .ok()
                .and_then(|b| String::from_utf8(b).ok())
                .unwrap_or_else(|| payload.to_string()),
            "Q" => decode_quoted_printable(&payload.replace('_', " ")),
            _ => payload.to_string(),
        };
        out.push_str(&decoded);
        rest = &after[end + 2..];
    }
    out.push_str(rest);
    out
}

fn strip_html_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .trim()
        .to_string()
}

fn format_display_date(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() <= 16 {
        return trimmed.to_string();
    }
    if let Ok(dt) = chrono::DateTime::parse_from_rfc2822(trimmed) {
        return dt.format("%b %d, %H:%M").to_string();
    }
    if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(trimmed) {
        return dt.format("%b %d, %H:%M").to_string();
    }
    trimmed.chars().take(16).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn eml_roundtrip_preserves_headers_body_and_labels() {
        let thread = EmailThread {
            id: "thr_test_42".into(),
            subject: "Q4 Coffee Budget & Synergy Review".into(),
            snippet: "Please approve the espresso upgrade.".into(),
            folder: MailFolder::Inbox,
            labels: vec!["Finance".into(), "Urgent".into()],
            unread: true,
            starred: false,
            snoozed_until: None,
            attachments: Vec::new(),
            updated_at: "10:15 AM".into(),
            messages: vec![EmailMessage {
                id: "msg_1".into(),
                from_name: "Morgan Chen (CFO)".into(),
                from_email: "morgan@boredroom.local".into(),
                to: vec![
                    "alex@boredroom.local".into(),
                    "priya@boredroom.local".into(),
                ],
                cc: vec!["finance@boredroom.local".into()],
                timestamp: "10:15 AM".into(),
                body: "Hi team,\n\nPlease approve the espresso upgrade before Friday.\n\nBest,\nMorgan".into(),
                is_outgoing: false,
            }],
        };

        let eml = thread_to_eml(&thread);
        assert!(eml.contains("From: Morgan Chen (CFO) <morgan@boredroom.local>\r\n"));
        assert!(eml.contains("Subject: Q4 Coffee Budget & Synergy Review\r\n"));
        assert!(eml.contains("Cc: finance@boredroom.local\r\n"));

        let parsed = parse_eml(&eml).expect("valid EML should parse cleanly");
        assert_eq!(parsed.subject, thread.subject);
        assert_eq!(parsed.labels, vec!["Finance", "Urgent"]);
        assert_eq!(parsed.messages.len(), 1);
        assert_eq!(parsed.messages[0].from_name, "Morgan Chen (CFO)");
        assert_eq!(parsed.messages[0].from_email, "morgan@boredroom.local");
        assert_eq!(
            parsed.messages[0].to,
            vec!["alex@boredroom.local", "priya@boredroom.local"]
        );
        assert_eq!(parsed.messages[0].cc, vec!["finance@boredroom.local"]);
        assert!(parsed.messages[0]
            .body
            .contains("Please approve the espresso upgrade"));
        assert_eq!(parsed.updated_at, "10:15 AM");
    }

    #[test]
    fn eml_parser_handles_folded_headers_multipart_and_qp() {
        let raw = "From: =?UTF-8?Q?Priya_Kapoor?= <priya@boredroom.local>\r\n\
To: alex@boredroom.local,\r\n \tjordan@boredroom.local\r\n\
Subject: =?UTF-8?B?S2l0Y2hlbiBCIEJhZ2Vscw==?=\r\n\
Content-Type: multipart/alternative; boundary=\"BOUND123\"\r\n\
\r\n\
--BOUND123\r\n\
Content-Type: text/plain; charset=\"UTF-8\"\r\n\
Content-Transfer-Encoding: quoted-printable\r\n\
\r\n\
Emergency=3A only cinnamon raisin left=21\r\n\
--BOUND123\r\n\
Content-Type: text/html; charset=\"UTF-8\"\r\n\
\r\n\
<p>Emergency: only cinnamon raisin left!</p>\r\n\
--BOUND123--\r\n";

        let parsed = parse_eml(raw).expect("multipart EML should parse");
        assert_eq!(parsed.subject, "Kitchen B Bagels");
        assert_eq!(parsed.messages[0].from_name, "Priya Kapoor");
        assert_eq!(
            parsed.messages[0].to,
            vec!["alex@boredroom.local", "jordan@boredroom.local"]
        );
        assert_eq!(
            parsed.messages[0].body,
            "Emergency: only cinnamon raisin left!"
        );
    }

    #[test]
    fn eml_parser_rejects_empty_input() {
        assert!(parse_eml("   \r\n ").is_err());
    }
}
