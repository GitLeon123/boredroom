import type { EmailAttachment, EmailMessage, EmailThread } from '@/core/models';
import { nowIso, uid } from '@/core/utils';

// ---------------------------------------------------------------------------
// RFC 5322 + MIME Multipart .eml Serializer
// ---------------------------------------------------------------------------

export interface EmlAttachmentPayload extends EmailAttachment {
  /** Optional base64 content when embedding binary attachments */
  base64Data?: string;
}

export function serializeThreadToEml(
  thread: EmailThread,
  attachmentPayloads?: readonly EmlAttachmentPayload[],
): string {
  const latest = thread.messages[thread.messages.length - 1];
  if (!latest) {
    return serializeMessageToEml(
      {
        id: uid('msg'),
        fromName: 'You',
        fromEmail: 'you@local.workspace',
        to: [],
        cc: [],
        timestampIso: thread.updatedAt || nowIso(),
        bodyText: thread.snippet || '',
        isOutgoing: true,
      },
      thread.subject,
      thread.labels,
      attachmentPayloads ?? thread.attachments,
      { starred: thread.starred, folder: thread.folder },
    );
  }

  return serializeMessageToEml(
    latest,
    thread.subject,
    thread.labels,
    attachmentPayloads ?? thread.attachments,
    { starred: thread.starred, folder: thread.folder },
  );
}

export function serializeMessageToEml(
  msg: EmailMessage,
  subject: string,
  labels: readonly string[] = [],
  attachments: readonly EmlAttachmentPayload[] = [],
  meta: { starred?: boolean; folder?: string } = {},
): string {
  const dateObj = new Date(msg.timestampIso);
  const dateHeader = Number.isNaN(dateObj.getTime())
    ? new Date().toUTCString()
    : dateObj.toUTCString();
  const fromHeader = msg.fromName
    ? `${formatDisplayName(msg.fromName)} <${msg.fromEmail}>`
    : msg.fromEmail;
  const msgId = `<${msg.id}@boredroom.local>`;

  const headers: string[] = [
    `From: ${fromHeader}`,
    `To: ${msg.to.join(', ') || 'undisclosed-recipients:;'}`,
  ];
  if (msg.cc.length > 0) headers.push(`Cc: ${msg.cc.join(', ')}`);
  headers.push(`Subject: ${encodeHeaderIfNeeded(subject)}`);
  headers.push(`Date: ${dateHeader}`);
  headers.push(`Message-ID: ${msgId}`);
  headers.push('MIME-Version: 1.0');
  if (labels.length > 0) headers.push(`X-Boredroom-Labels: ${labels.join(', ')}`);
  if (meta.folder) headers.push(`X-Boredroom-Folder: ${meta.folder}`);
  if (meta.starred) headers.push('X-Boredroom-Starred: true');

  const hasHtml = Boolean(msg.bodyHtml && msg.bodyHtml.trim().length > 0);
  const hasAttachments = attachments.length > 0;

  if (!hasHtml && !hasAttachments) {
    headers.push('Content-Type: text/plain; charset="utf-8"');
    headers.push('Content-Transfer-Encoding: base64');
    return `${headers.join('\r\n')}\r\n\r\n${wrapBase64(encodeUtf8Base64(msg.bodyText))}`;
  }

  const altBoundary = `----=_BoredroomAlt_${msg.id.replace(/[^a-zA-Z0-9]/g, '')}`;
  const altBody = hasHtml
    ? [
        `--${altBoundary}`,
        'Content-Type: text/plain; charset="utf-8"',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(encodeUtf8Base64(msg.bodyText)),
        `--${altBoundary}`,
        'Content-Type: text/html; charset="utf-8"',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(encodeUtf8Base64(msg.bodyHtml!)),
        `--${altBoundary}--`,
      ].join('\r\n')
    : '';

  if (!hasAttachments) {
    headers.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`);
    return `${headers.join('\r\n')}\r\n\r\n${altBody}`;
  }

  const mixBoundary = `----=_BoredroomMix_${msg.id.replace(/[^a-zA-Z0-9]/g, '')}`;
  headers.push(`Content-Type: multipart/mixed; boundary="${mixBoundary}"`);

  const parts: string[] = [];
  if (hasHtml) {
    parts.push(
      [
        `--${mixBoundary}`,
        `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
        '',
        altBody,
      ].join('\r\n'),
    );
  } else {
    parts.push(
      [
        `--${mixBoundary}`,
        'Content-Type: text/plain; charset="utf-8"',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(encodeUtf8Base64(msg.bodyText)),
      ].join('\r\n'),
    );
  }

  for (const att of attachments) {
    const safeName = att.name.replace(/["\r\n]/g, '_');
    const data = att.base64Data ?? encodeUtf8Base64(`Attachment: ${att.name} (${att.sizeBytes} bytes)`);
    parts.push(
      [
        `--${mixBoundary}`,
        `Content-Type: ${att.mimeType || 'application/octet-stream'}; name="${safeName}"`,
        `Content-Disposition: attachment; filename="${safeName}"; size=${att.sizeBytes}`,
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(data),
      ].join('\r\n'),
    );
  }
  parts.push(`--${mixBoundary}--`);

  return `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}`;
}

// ---------------------------------------------------------------------------
// RFC 5322 + MIME Multipart .eml Parser
// ---------------------------------------------------------------------------

export function parseEmlToThread(rawEml: string): EmailThread {
  const { headers, body } = splitHeadersAndBody(rawEml);

  const fromParsed = parseAddress(decodeHeaderValue(headers.get('from') ?? 'unknown@local.workspace'));
  const to = parseAddressList(decodeHeaderValue(headers.get('to') ?? ''));
  const cc = parseAddressList(decodeHeaderValue(headers.get('cc') ?? ''));
  const subject = decodeHeaderValue(headers.get('subject') ?? '(No Subject)');
  const rawDate = headers.get('date');
  const parsedDate = rawDate ? new Date(rawDate) : new Date();
  const timestampIso = Number.isNaN(parsedDate.getTime()) ? nowIso() : parsedDate.toISOString();

  const rawLabels = headers.get('x-boredroom-labels') ?? '';
  const labels = rawLabels
    .split(',')
    .map((l) => l.trim())
    .filter(Boolean);
  const starred = (headers.get('x-boredroom-starred') ?? '').toLowerCase() === 'true';

  const extracted = { text: '', html: '', attachments: [] as EmailAttachment[] };
  parseMimeEntity(headers, body, extracted);

  const bodyText = extracted.text.trim() || stripHtmlToPlain(extracted.html);
  const snippet = bodyText.replace(/\s+/g, ' ').slice(0, 140);

  const message: EmailMessage = {
    id: uid('msg'),
    fromName: fromParsed.name,
    fromEmail: fromParsed.email,
    to,
    cc,
    timestampIso,
    bodyText,
    ...(extracted.html.trim() ? { bodyHtml: extracted.html.trim() } : {}),
    isOutgoing: false,
  };

  return {
    id: uid('thread'),
    subject,
    snippet,
    folder: 'inbox',
    category: 'important',
    labels,
    unread: true,
    starred,
    muted: false,
    attachments: extracted.attachments,
    messages: [message],
    updatedAt: timestampIso,
  };
}

function splitHeadersAndBody(raw: string): { headers: Map<string, string>; body: string } {
  const norm = raw.replace(/\r\n/g, '\n');
  const sepIdx = norm.indexOf('\n\n');
  const headerBlock = sepIdx === -1 ? norm : norm.slice(0, sepIdx);
  const body = sepIdx === -1 ? '' : norm.slice(sepIdx + 2);

  // Unfold folded header lines per RFC 5322
  const unfolded = headerBlock.replace(/\n[ \t]+/g, ' ');
  const headers = new Map<string, string>();

  for (const line of unfolded.split('\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (!headers.has(key)) headers.set(key, val);
  }

  return { headers, body };
}

function parseMimeEntity(
  headers: Map<string, string>,
  body: string,
  out: { text: string; html: string; attachments: EmailAttachment[] },
): void {
  const ct = headers.get('content-type') ?? 'text/plain; charset="utf-8"';
  const cd = headers.get('content-disposition') ?? '';
  const cte = (headers.get('content-transfer-encoding') ?? '7bit').toLowerCase().trim();
  const mimeType = ct.split(';')[0].trim().toLowerCase();

  if (mimeType.startsWith('multipart/')) {
    const boundary = extractParam(ct, 'boundary');
    if (!boundary) {
      out.text += body;
      return;
    }
    const delim = `--${boundary}`;
    const rawParts = body.split(delim);
    // Skip preamble (index 0) and stop at closing `--`
    for (let i = 1; i < rawParts.length; i++) {
      const part = rawParts[i];
      if (part.startsWith('--')) break;
      const trimmedPart = part.replace(/^\n/, '').replace(/\n$/, '');
      if (!trimmedPart.trim()) continue;
      const parsed = splitHeadersAndBody(trimmedPart);
      parseMimeEntity(parsed.headers, parsed.body, out);
    }
    return;
  }

  const isAttachment =
    cd.toLowerCase().startsWith('attachment') ||
    Boolean(extractParam(cd, 'filename')) ||
    (!mimeType.startsWith('text/') && Boolean(extractParam(ct, 'name')));

  if (isAttachment) {
    const filename =
      decodeHeaderValue(extractParam(cd, 'filename') ?? extractParam(ct, 'name') ?? 'attachment.bin');
    const explicitSize = Number(extractParam(cd, 'size'));
    const approxBytes = Number.isFinite(explicitSize) && explicitSize > 0
      ? explicitSize
      : cte === 'base64'
        ? Math.floor((body.replace(/\s+/g, '').length * 3) / 4)
        : body.length;
    out.attachments.push({
      name: filename,
      sizeBytes: Math.max(0, approxBytes),
      mimeType,
    });
    return;
  }

  const decoded = decodeBodyTransfer(body, cte);
  if (mimeType === 'text/html') {
    out.html = out.html ? `${out.html}\n${decoded}` : decoded;
  } else {
    out.text = out.text ? `${out.text}\n${decoded}` : decoded;
  }
}

function decodeBodyTransfer(body: string, cte: string): string {
  if (cte === 'base64') {
    return decodeUtf8Base64(body.replace(/\s+/g, ''));
  }
  if (cte === 'quoted-printable') {
    return decodeQuotedPrintable(body);
  }
  return body;
}

function decodeQuotedPrintable(input: string): string {
  const joined = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < joined.length; i++) {
    if (joined[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(joined.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(joined.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(joined.charCodeAt(i) & 0xff);
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
}

function extractParam(headerVal: string, paramName: string): string | undefined {
  const re = new RegExp(`${paramName}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i');
  const m = re.exec(headerVal);
  return m ? (m[1] ?? m[2]) : undefined;
}

function formatDisplayName(name: string): string {
  return /[",;<>@]/.test(name) ? `"${name.replace(/"/g, '\\"')}"` : name;
}

function encodeHeaderIfNeeded(val: string): string {
  if (/^[\x20-\x7E]*$/.test(val)) return val;
  return `=?UTF-8?B?${encodeUtf8Base64(val)}?=`;
}

function decodeHeaderValue(val: string): string {
  return val.replace(/=\?([^?]+)\?([BQ])\?([^?]+)\?=/gi, (_, _cs: string, enc: string, data: string) => {
    if (enc.toUpperCase() === 'B') return decodeUtf8Base64(data);
    return decodeQuotedPrintable(data.replace(/_/g, ' '));
  });
}

function parseAddress(raw: string): { name: string; email: string } {
  const m = /^(?:"?([^"<]*)"?\s*)?<([^>]+)>/.exec(raw.trim());
  if (m) {
    const email = m[2].trim();
    const name = m[1]?.trim() || email.split('@')[0];
    return { name, email };
  }
  const email = raw.trim();
  return { name: email.split('@')[0] || 'Unknown', email };
}

function parseAddressList(raw: string): string[] {
  if (!raw.trim() || raw.includes('undisclosed-recipients')) return [];
  return raw
    .split(',')
    .map((part) => parseAddress(part).email)
    .filter(Boolean);
}

function stripHtmlToPlain(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .trim();
}

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  if (typeof btoa === 'function') {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  return Buffer.from(bytes).toString('base64');
}

function decodeUtf8Base64(b64: string): string {
  try {
    let bytes: Uint8Array;
    if (typeof atob === 'function') {
      const bin = atob(b64);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = Uint8Array.from(Buffer.from(b64, 'base64'));
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return b64;
  }
}

function wrapBase64(b64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}
