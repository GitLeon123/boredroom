import JSZip from 'jszip';
import type { TypoDoc } from '@/core/models';
import { nowIso } from '@/core/utils';

export interface TipTapMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface TipTapNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: TipTapMark[];
  content?: TipTapNode[];
}

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnescape(text: string): string {
  return text
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

// ---------------------------------------------------------------------------
// Export TypoDoc (TipTap JSONContent) -> Spec-Compliant .docx (JSZip)
// ---------------------------------------------------------------------------

export async function exportTypoToDocx(doc: TypoDoc): Promise<Uint8Array> {
  const zip = new JSZip();
  const root = doc.content as unknown as TipTapNode | undefined;
  const blocks = Array.isArray(root?.content) ? root.content : [];

  const bodyParts: string[] = [];

  if (doc.title?.trim()) {
    bodyParts.push(
      `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">${xmlEscape(doc.title)}</w:t></w:r></w:p>`,
    );
  }
  if (doc.subtitle?.trim()) {
    bodyParts.push(
      `<w:p><w:pPr><w:pStyle w:val="Subtitle"/></w:pPr><w:r><w:rPr><w:color w:val="5C5B57"/></w:rPr><w:t xml:space="preserve">${xmlEscape(doc.subtitle)}</w:t></w:r></w:p>`,
    );
  }

  for (const node of blocks) {
    bodyParts.push(renderNodeToWordXml(node));
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:pPr><w:spacing w:after="160"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="48"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/>
    <w:pPr><w:spacing w:after="240"/></w:pPr>
    <w:rPr><w:sz w:val="24"/><w:color w:val="5C5B57"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:spacing w:before="280" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:pPr><w:spacing w:before="240" w:after="100"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="30"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="26"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Quote">
    <w:name w:val="Quote"/>
    <w:pPr>
      <w:pBdr><w:left w:val="single" w:sz="18" w:space="12" w:color="0071E3"/></w:pBdr>
      <w:ind w:left="360"/>
    </w:pPr>
    <w:rPr><w:i/><w:color w:val="5C5B57"/></w:rPr>
  </w:style>
</w:styles>`;

  const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;

  zip.file('word/document.xml', documentXml);
  zip.file('word/styles.xml', stylesXml);
  zip.file('word/numbering.xml', numberingXml);
  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>`,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  );
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`,
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

function renderInlineRuns(nodes: readonly TipTapNode[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  const runs: string[] = [];

  for (const child of nodes) {
    if (child.type === 'hardBreak') {
      runs.push('<w:r><w:br/></w:r>');
      continue;
    }
    if (child.type === 'text' && typeof child.text === 'string') {
      const marks = child.marks ?? [];
      const rPrParts: string[] = [];
      for (const mk of marks) {
        if (mk.type === 'bold') rPrParts.push('<w:b/>');
        else if (mk.type === 'italic') rPrParts.push('<w:i/>');
        else if (mk.type === 'underline') rPrParts.push('<w:u w:val="single"/>');
        else if (mk.type === 'strike') rPrParts.push('<w:strike/>');
        else if (mk.type === 'code') rPrParts.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>');
        else if (mk.type === 'textStyle' && typeof mk.attrs?.color === 'string') {
          const hex = mk.attrs.color.replace(/^#/, '').toUpperCase();
          if (/^[0-9A-F]{6}$/.test(hex)) rPrParts.push(`<w:color w:val="${hex}"/>`);
        }
      }
      const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
      runs.push(`<w:r>${rPr}<w:t xml:space="preserve">${xmlEscape(child.text)}</w:t></w:r>`);
    } else if (Array.isArray(child.content)) {
      runs.push(renderInlineRuns(child.content));
    }
  }

  return runs.join('');
}

function renderNodeToWordXml(node: TipTapNode): string {
  switch (node.type) {
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level ?? 1)));
      return `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr>${renderInlineRuns(node.content)}</w:p>`;
    }

    case 'paragraph': {
      const align = typeof node.attrs?.textAlign === 'string' ? node.attrs.textAlign : undefined;
      const jc = align && ['left', 'center', 'right'].includes(align) ? `<w:jc w:val="${align}"/>` : '';
      const pPr = jc ? `<w:pPr>${jc}</w:pPr>` : '';
      return `<w:p>${pPr}${renderInlineRuns(node.content)}</w:p>`;
    }

    case 'bulletList':
    case 'orderedList': {
      const numId = node.type === 'orderedList' ? 2 : 1;
      const items = node.content ?? [];
      return items
        .map((item) => {
          const inner = item.content?.[0]?.content ?? item.content;
          return `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr></w:pPr>${renderInlineRuns(inner)}</w:p>`;
        })
        .join('');
    }

    case 'taskList': {
      const items = node.content ?? [];
      return items
        .map((item) => {
          const prefix = item.attrs?.checked ? '[x] ' : '[ ] ';
          const inner = item.content?.[0]?.content ?? item.content;
          return `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(prefix)}</w:t></w:r>${renderInlineRuns(inner)}</w:p>`;
        })
        .join('');
    }

    case 'blockquote':
    case 'callout': {
      const paragraphs = node.content ?? [];
      if (paragraphs.length === 0) return '';
      return paragraphs
        .map(
          (p) =>
            `<w:p><w:pPr><w:pStyle w:val="Quote"/></w:pPr>${renderInlineRuns(p.content ?? [p])}</w:p>`,
        )
        .join('');
    }

    case 'codeBlock': {
      const text = (node.content ?? []).map((c) => c.text ?? '').join('');
      return text
        .split(/\r?\n/)
        .map(
          (line) =>
            `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F6F6F4"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`,
        )
        .join('');
    }

    case 'horizontalRule':
      return `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D4D4D8"/></w:pBdr></w:pPr></w:p>`;

    case 'table': {
      const rows = node.content ?? [];
      const rowsXml = rows
        .map((row) => {
          const cells = row.content ?? [];
          const cellsXml = cells
            .map((cell) => {
              const isHeader = cell.type === 'tableHeader';
              const shd = isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="F4F5F7"/>' : '';
              const paras = (cell.content ?? [{ type: 'paragraph', content: [] }])
                .map((p) => {
                  const inner = renderInlineRuns(p.content);
                  return `<w:p>${isHeader ? inner.replace(/<w:r>/g, '<w:r><w:rPr><w:b/></w:rPr>') : inner}</w:p>`;
                })
                .join('');
              return `<w:tc><w:tcPr>${shd}</w:tcPr>${paras}</w:tc>`;
            })
            .join('');
          return `<w:tr>${cellsXml}</w:tr>`;
        })
        .join('');
      return `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="D4D4D8"/><w:left w:val="single" w:sz="4" w:color="D4D4D8"/><w:bottom w:val="single" w:sz="4" w:color="D4D4D8"/><w:right w:val="single" w:sz="4" w:color="D4D4D8"/><w:insideH w:val="single" w:sz="4" w:color="E4E4E7"/><w:insideV w:val="single" w:sz="4" w:color="E4E4E7"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`;
    }

    default:
      return '';
  }
}

// ---------------------------------------------------------------------------
// Import .docx -> TypoDoc (TipTap JSONContent)
// ---------------------------------------------------------------------------

export async function importDocxToTypo(
  bytes: Uint8Array | ArrayBuffer,
  fallbackTitle = 'Imported Document',
): Promise<TypoDoc> {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX archive: missing word/document.xml.');
  }
  const docXml = await docFile.async('text');

  // Parse numbering.xml to map numId -> 'bullet' | 'ordered'
  const numFormats = new Map<string, 'bullet' | 'ordered'>();
  const numFile = zip.file('word/numbering.xml');
  if (numFile) {
    const numXml = await numFile.async('text');
    const abstractMap = new Map<string, 'bullet' | 'ordered'>();
    const absRe = /<w:abstractNum\b[^>]*w:abstractNumId="([^"]+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g;
    let am: RegExpExecArray | null;
    while ((am = absRe.exec(numXml)) !== null) {
      const fmt = /<w:numFmt\b[^>]*w:val="([^"]+)"/.exec(am[2])?.[1] ?? 'bullet';
      abstractMap.set(am[1], fmt === 'bullet' ? 'bullet' : 'ordered');
    }
    const numRe = /<w:num\b[^>]*w:numId="([^"]+)"[^>]*>([\s\S]*?)<\/w:num>/g;
    let nm: RegExpExecArray | null;
    while ((nm = numRe.exec(numXml)) !== null) {
      const absId = /<w:abstractNumId\b[^>]*w:val="([^"]+)"/.exec(nm[2])?.[1];
      if (absId && abstractMap.has(absId)) {
        numFormats.set(nm[1], abstractMap.get(absId)!);
      }
    }
  }

  const bodyMatch = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/.exec(docXml);
  const bodyXml = bodyMatch ? bodyMatch[1] : docXml;

  let title = fallbackTitle;
  let subtitle = '';
  const blocks: TipTapNode[] = [];

  // Tokenize top-level <w:p> and <w:tbl> blocks in document order
  const topBlocks = extractTopLevelWordBlocks(bodyXml);

  let pendingList: { kind: 'bulletList' | 'orderedList'; items: TipTapNode[] } | null = null;
  const flushList = () => {
    if (pendingList) {
      blocks.push({ type: pendingList.kind, content: pendingList.items });
      pendingList = null;
    }
  };

  for (const blk of topBlocks) {
    if (blk.kind === 'tbl') {
      flushList();
      const tableNode = parseWordTable(blk.xml);
      if (tableNode) blocks.push(tableNode);
      continue;
    }

    const pXml = blk.xml;
    const styleVal = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(pXml)?.[1] ?? '';
    const numId = /<w:numId\b[^>]*w:val="([^"]+)"/.exec(pXml)?.[1];
    const inline = parseWordRuns(pXml);
    const plain = inline.map((n) => n.text ?? '').join('').trim();

    if (styleVal === 'Title' && plain) {
      flushList();
      title = plain;
      continue;
    }
    if (styleVal === 'Subtitle' && plain) {
      flushList();
      subtitle = plain;
      continue;
    }

    if (numId) {
      const listKind = numFormats.get(numId) === 'ordered' ? 'orderedList' : 'bulletList';
      if (!pendingList || pendingList.kind !== listKind) {
        flushList();
        pendingList = { kind: listKind, items: [] };
      }
      pendingList.items.push({
        type: 'listItem',
        content: [{ type: 'paragraph', content: inline }],
      });
      continue;
    }

    flushList();

    const headingMatch = /^Heading([1-6])$/i.exec(styleVal);
    if (headingMatch) {
      const level = Math.min(3, Math.max(1, Number(headingMatch[1])));
      blocks.push({ type: 'heading', attrs: { level }, content: inline });
      continue;
    }

    if (styleVal === 'Quote' || styleVal === 'IntenseQuote') {
      blocks.push({
        type: 'blockquote',
        content: [{ type: 'paragraph', content: inline }],
      });
      continue;
    }

    if (inline.length > 0) {
      blocks.push({ type: 'paragraph', content: inline });
    }
  }

  flushList();

  return {
    schemaVersion: 2,
    title,
    subtitle,
    icon: 'file-text',
    content: {
      type: 'doc',
      content: blocks.length > 0 ? blocks : [{ type: 'paragraph', content: [] }],
    },
    comments: [],
    pageMode: true,
    fontFamily: 'sans',
    updatedAt: nowIso(),
  };
}

function extractTopLevelWordBlocks(bodyXml: string): { kind: 'p' | 'tbl'; xml: string }[] {
  const out: { kind: 'p' | 'tbl'; xml: string }[] = [];
  let i = 0;
  const len = bodyXml.length;

  while (i < len) {
    const nextP = bodyXml.indexOf('<w:p', i);
    const nextTbl = bodyXml.indexOf('<w:tbl', i);
    const candidates = [
      ...(nextP !== -1 ? [{ idx: nextP, kind: 'p' as const }] : []),
      ...(nextTbl !== -1 ? [{ idx: nextTbl, kind: 'tbl' as const }] : []),
    ].sort((a, b) => a.idx - b.idx);

    if (candidates.length === 0) break;
    const { idx, kind } = candidates[0];
    const tag = kind === 'p' ? 'w:p' : 'w:tbl';

    // Ensure exact tag name boundary (<w:p followed by whitespace, >, or /)
    const charAfter = bodyXml[idx + tag.length + 1];
    if (charAfter !== '>' && charAfter !== ' ' && charAfter !== '/' && charAfter !== '\n' && charAfter !== '\t') {
      i = idx + tag.length + 1;
      continue;
    }

    // Find matching closing tag accounting for nesting (e.g. nested tables)
    const openTagEnd = bodyXml.indexOf('>', idx);
    if (openTagEnd === -1) break;
    if (bodyXml[openTagEnd - 1] === '/') {
      out.push({ kind, xml: bodyXml.slice(idx, openTagEnd + 1) });
      i = openTagEnd + 1;
      continue;
    }

    let depth = 1;
    let cursor = openTagEnd + 1;
    const openRe = new RegExp(`<${tag}(?=[\\s/>])`, 'g');
    const closeToken = `</${tag}>`;

    while (depth > 0 && cursor < len) {
      const closeIdx = bodyXml.indexOf(closeToken, cursor);
      if (closeIdx === -1) {
        cursor = len;
        break;
      }
      openRe.lastIndex = cursor;
      const openMatch = openRe.exec(bodyXml);
      if (openMatch && openMatch.index < closeIdx) {
        const gt = bodyXml.indexOf('>', openMatch.index);
        if (gt !== -1 && bodyXml[gt - 1] !== '/') {
          depth++;
        }
        cursor = (gt === -1 ? openMatch.index : gt) + 1;
      } else {
        depth--;
        cursor = closeIdx + closeToken.length;
      }
    }

    out.push({ kind, xml: bodyXml.slice(idx, cursor) });
    i = cursor;
  }

  return out;
}

function parseWordRuns(pXml: string): TipTapNode[] {
  const nodes: TipTapNode[] = [];
  const runRe = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
  let m: RegExpExecArray | null;

  while ((m = runRe.exec(pXml)) !== null) {
    const rBody = m[1];
    if (/<w:br\b[^>]*\/>/.test(rBody)) {
      nodes.push({ type: 'hardBreak' });
    }
    const rPr = /<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/.exec(rBody)?.[1] ?? '';
    const marks: TipTapMark[] = [];
    if (/<w:b(?:\s*\/|\s+w:val="(?:1|true)"\s*\/?)>/.test(rPr)) marks.push({ type: 'bold' });
    if (/<w:i(?:\s*\/|\s+w:val="(?:1|true)"\s*\/?)>/.test(rPr)) marks.push({ type: 'italic' });
    if (/<w:u\b[^>]*w:val="(?!none)[^"]*"/.test(rPr)) marks.push({ type: 'underline' });
    if (/<w:strike(?:\s*\/|\s+w:val="(?:1|true)"\s*\/?)>/.test(rPr)) marks.push({ type: 'strike' });
    if (/Courier|Consolas|JetBrains Mono/i.test(rPr)) marks.push({ type: 'code' });

    const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let tm: RegExpExecArray | null;
    while ((tm = tRe.exec(rBody)) !== null) {
      const text = xmlUnescape(tm[1]);
      if (!text) continue;
      nodes.push({
        type: 'text',
        text,
        ...(marks.length > 0 ? { marks } : {}),
      });
    }
  }

  return nodes;
}

function parseWordTable(tblXml: string): TipTapNode | null {
  const rows: TipTapNode[] = [];
  const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
  let rm: RegExpExecArray | null;
  let rowIndex = 0;

  while ((rm = trRe.exec(tblXml)) !== null) {
    const cells: TipTapNode[] = [];
    const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
    let cm: RegExpExecArray | null;
    while ((cm = tcRe.exec(rm[1])) !== null) {
      const cellBody = cm[1];
      const paras: TipTapNode[] = [];
      const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
      let pm: RegExpExecArray | null;
      while ((pm = pRe.exec(cellBody)) !== null) {
        paras.push({ type: 'paragraph', content: parseWordRuns(pm[1]) });
      }
      const isHeader = rowIndex === 0 && /w:fill="F4F5F7"/i.test(cellBody);
      cells.push({
        type: isHeader ? 'tableHeader' : 'tableCell',
        content: paras.length > 0 ? paras : [{ type: 'paragraph', content: [] }],
      });
    }
    if (cells.length > 0) {
      rows.push({ type: 'tableRow', content: cells });
      rowIndex++;
    }
  }

  return rows.length > 0 ? { type: 'table', content: rows } : null;
}
