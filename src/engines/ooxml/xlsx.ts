import JSZip from 'jszip';
import type {
  CellData,
  CellmateWorkbook,
  CellStyle,
  SpreadsheetSheet,
} from '@/core/models';
import { nowIso, uid } from '@/core/utils';
import { colIndexToLetter, parseA1 } from '@/engines/formulas/types';

// ---------------------------------------------------------------------------
// XML Escaping & Lightweight Pure-TS XML Helpers
// ---------------------------------------------------------------------------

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

function getAttr(tagAttrs: string, attrName: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${attrName}="([^"]*)"`, 'i');
  const m = re.exec(tagAttrs);
  return m ? xmlUnescape(m[1]) : undefined;
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  let clean = raw.replace(/[:\\/?*[\]]/g, ' ').trim() || 'Sheet';
  if (clean.length > 31) clean = clean.slice(0, 31).trim();
  let candidate = clean;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` ${counter++}`;
    candidate = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function normalizeArgb(hex?: string): string | undefined {
  if (!hex) return undefined;
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const exp = cleaned[0] + cleaned[0] + cleaned[1] + cleaned[1] + cleaned[2] + cleaned[2];
    return `FF${exp.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `FF${cleaned.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  return undefined;
}

function argbToHex(argb?: string): string | undefined {
  if (!argb) return undefined;
  const clean = argb.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{8}$/.test(clean)) return `#${clean.slice(2).toUpperCase()}`;
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toUpperCase()}`;
  return undefined;
}

// Built-in / custom Excel number formats
const NUM_FMT_MAP: Record<NonNullable<CellStyle['numberFormat']>, { id: number; code?: string }> = {
  general: { id: 0 },
  integer: { id: 3 }, // #,##0
  decimal2: { id: 4 }, // #,##0.00
  percent: { id: 10 }, // 0.00%
  date: { id: 14 }, // mm-dd-yy / yyyy-mm-dd
  currency: { id: 164, code: '$#,##0.00' },
};

// ---------------------------------------------------------------------------
// Export CellmateWorkbook -> Spec-Compliant Multi-Sheet .xlsx (JSZip)
// ---------------------------------------------------------------------------

export async function exportWorkbookToXlsx(
  workbook: CellmateWorkbook,
  evaluatedValues?: Map<string, string>,
): Promise<Uint8Array> {
  const zip = new JSZip();

  const sharedStrings: string[] = [];
  const sharedStringIndex = new Map<string, number>();
  const internString = (s: string): number => {
    const existing = sharedStringIndex.get(s);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(s);
    sharedStringIndex.set(s, idx);
    return idx;
  };

  // Style registries
  interface FontKey {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    size: number;
    color?: string;
  }
  const fonts: FontKey[] = [{ bold: false, italic: false, underline: false, strike: false, size: 11 }];
  const fontIndex = new Map<string, number>([['0|0|0|0|11|', 0]]);
  const getFontId = (style?: CellStyle): number => {
    const f: FontKey = {
      bold: Boolean(style?.bold),
      italic: Boolean(style?.italic),
      underline: Boolean(style?.underline),
      strike: Boolean(style?.strikethrough),
      size: style?.fontSize ?? 11,
      color: normalizeArgb(style?.textColor),
    };
    const key = `${f.bold ? 1 : 0}|${f.italic ? 1 : 0}|${f.underline ? 1 : 0}|${f.strike ? 1 : 0}|${f.size}|${f.color ?? ''}`;
    const existing = fontIndex.get(key);
    if (existing !== undefined) return existing;
    const id = fonts.length;
    fonts.push(f);
    fontIndex.set(key, id);
    return id;
  };

  // Excel requires fills[0]=none, fills[1]=gray125
  const fills: (string | null)[] = [null, '__gray125__'];
  const fillIndex = new Map<string, number>();
  const getFillId = (style?: CellStyle): number => {
    const argb = normalizeArgb(style?.bgColor);
    if (!argb) return 0;
    const existing = fillIndex.get(argb);
    if (existing !== undefined) return existing;
    const id = fills.length;
    fills.push(argb);
    fillIndex.set(argb, id);
    return id;
  };

  // Borders: 0=none, 1=all thin, 2=bottom thin
  const getBorderId = (style?: CellStyle): number => {
    if (style?.borderAll) return 1;
    if (style?.borderBottom) return 2;
    return 0;
  };

  interface XfRec {
    fontId: number;
    fillId: number;
    borderId: number;
    numFmtId: number;
    align?: 'left' | 'center' | 'right';
    wrapText: boolean;
  }
  const xfs: XfRec[] = [{ fontId: 0, fillId: 0, borderId: 0, numFmtId: 0, wrapText: false }];
  const xfIndex = new Map<string, number>([['0|0|0|0||0', 0]]);
  const getStyleId = (style?: CellStyle): number => {
    if (!style) return 0;
    const fontId = getFontId(style);
    const fillId = getFillId(style);
    const borderId = getBorderId(style);
    const numFmtId = NUM_FMT_MAP[style.numberFormat ?? 'general']?.id ?? 0;
    const align = style.align;
    const wrapText = Boolean(style.wrapText);
    const key = `${fontId}|${fillId}|${borderId}|${numFmtId}|${align ?? ''}|${wrapText ? 1 : 0}`;
    const existing = xfIndex.get(key);
    if (existing !== undefined) return existing;
    const id = xfs.length;
    xfs.push({ fontId, fillId, borderId, numFmtId, align, wrapText });
    xfIndex.set(key, id);
    return id;
  };

  const usedNames = new Set<string>();
  const sheets = workbook.sheets.length > 0 ? workbook.sheets : [];
  const sheetEntries: { sheet: SpreadsheetSheet; safeName: string; index: number }[] = sheets.map(
    (sheet, idx) => ({
      sheet,
      safeName: sanitizeSheetName(sheet.name, usedNames),
      index: idx + 1,
    }),
  );

  // Build each worksheet XML
  for (const entry of sheetEntries) {
    const { sheet, index } = entry;
    const isActive = index - 1 === workbook.activeSheet;

    // Group non-empty cells by 0-based row
    const rowsMap = new Map<number, { col: number; ref: string; data: CellData }[]>();
    for (const [rawRef, data] of Object.entries(sheet.cells)) {
      if (!data || (data.raw === '' && !data.style)) continue;
      const addr = parseA1(rawRef);
      if (!addr) continue;
      const list = rowsMap.get(addr.row) ?? [];
      list.push({ col: addr.col, ref: `${colIndexToLetter(addr.col)}${addr.row + 1}`, data });
      rowsMap.set(addr.row, list);
    }

    // Column widths (px -> Excel character width approx px / 7.5)
    const colWidthEntries = Object.entries(sheet.colWidths)
      .map(([k, w]) => ({ col: Number(k), width: Number(w) }))
      .filter((c) => Number.isFinite(c.col) && c.col >= 0 && Number.isFinite(c.width) && c.width > 0)
      .sort((a, b) => a.col - b.col);

    const colsXml =
      colWidthEntries.length > 0
        ? `<cols>${colWidthEntries
            .map((c) => {
              const excelW = Math.max(4, Math.min(120, Math.round((c.width / 7.5) * 100) / 100));
              return `<col min="${c.col + 1}" max="${c.col + 1}" width="${excelW}" customWidth="1"/>`;
            })
            .join('')}</cols>`
        : '';

    // Freeze panes
    const paneXml =
      sheet.freezeRows > 0 || sheet.freezeCols > 0
        ? `<sheetViews><sheetView workbookViewId="0"><pane${sheet.freezeCols > 0 ? ` xSplit="${sheet.freezeCols}"` : ''}${sheet.freezeRows > 0 ? ` ySplit="${sheet.freezeRows}"` : ''} topLeftCell="${colIndexToLetter(sheet.freezeCols)}${sheet.freezeRows + 1}" state="frozen"/></sheetView></sheetViews>`
        : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

    const sortedRowNums = Array.from(rowsMap.keys()).sort((a, b) => a - b);
    const sheetDataParts: string[] = [];

    for (const r of sortedRowNums) {
      const cells = rowsMap.get(r)!.sort((a, b) => a.col - b.col);
      const customH = sheet.rowHeights[r];
      const htAttr = customH && customH > 0 ? ` ht="${Math.round(customH * 0.75 * 10) / 10}" customHeight="1"` : '';
      const cellXmls: string[] = [];

      for (const { ref, data } of cells) {
        const sId = getStyleId(data.style);
        const sAttr = sId > 0 ? ` s="${sId}"` : '';
        const raw = data.raw;

        if (raw.trim().startsWith('=')) {
          const formulaBody = raw.trim().slice(1);
          const evalStr =
            evaluatedValues?.get(`${sheet.name}!${ref}`) ??
            (isActive ? evaluatedValues?.get(ref) : undefined);
          const cachedNum = evalStr !== undefined ? Number(evalStr.replace(/[$,%]/g, '')) : NaN;
          const vXml =
            evalStr !== undefined && Number.isFinite(cachedNum) && evalStr.trim() !== ''
              ? `<v>${cachedNum}</v>`
              : '';
          cellXmls.push(`<c r="${ref}"${sAttr}><f>${xmlEscape(formulaBody)}</f>${vXml}</c>`);
        } else if (raw === '') {
          cellXmls.push(`<c r="${ref}"${sAttr}/>`);
        } else {
          const trimmed = raw.trim();
          const up = trimmed.toUpperCase();
          if (up === 'TRUE' || up === 'FALSE') {
            cellXmls.push(`<c r="${ref}" t="b"${sAttr}><v>${up === 'TRUE' ? 1 : 0}</v></c>`);
          } else if (/^-?(\d+(\.\d+)?|\.\d+)$/.test(trimmed) && !raw.startsWith("'")) {
            cellXmls.push(`<c r="${ref}"${sAttr}><v>${trimmed}</v></c>`);
          } else {
            const text = raw.startsWith("'") ? raw.slice(1) : raw;
            const sstIdx = internString(text);
            cellXmls.push(`<c r="${ref}" t="s"${sAttr}><v>${sstIdx}</v></c>`);
          }
        }
      }

      sheetDataParts.push(`<row r="${r + 1}"${htAttr}>${cellXmls.join('')}</row>`);
    }

    const wsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${paneXml}
  ${colsXml}
  <sheetData>${sheetDataParts.join('')}</sheetData>
</worksheet>`;

    zip.file(`xl/worksheets/sheet${index}.xml`, wsXml);
  }

  // xl/sharedStrings.xml
  const sstXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">
  ${sharedStrings.map((s) => `<si><t xml:space="preserve">${xmlEscape(s)}</t></si>`).join('')}
</sst>`;
  zip.file('xl/sharedStrings.xml', sstXml);

  // xl/styles.xml
  const fontsXml = fonts
    .map(
      (f) =>
        `<font>${f.bold ? '<b/>' : ''}${f.italic ? '<i/>' : ''}${f.underline ? '<u/>' : ''}${f.strike ? '<strike/>' : ''}<sz val="${f.size}"/>${f.color ? `<color rgb="${f.color}"/>` : ''}<name val="Calibri"/></font>`,
    )
    .join('');

  const fillsXml = fills
    .map((fill) => {
      if (fill === null) return '<fill><patternFill patternType="none"/></fill>';
      if (fill === '__gray125__') return '<fill><patternFill patternType="gray125"/></fill>';
      return `<fill><patternFill patternType="solid"><fgColor rgb="${fill}"/><bgColor indexed="64"/></patternFill></fill>`;
    })
    .join('');

  const bordersXml = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left style="thin"><color rgb="FFD4D4D8"/></left><right style="thin"><color rgb="FFD4D4D8"/></right><top style="thin"><color rgb="FFD4D4D8"/></top><bottom style="thin"><color rgb="FFD4D4D8"/></bottom><diagonal/></border>',
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFA1A1AA"/></bottom><diagonal/></border>',
  ].join('');

  const xfsXml = xfs
    .map((xf) => {
      const hasAlign = Boolean(xf.align || xf.wrapText);
      const alignXml = hasAlign
        ? `<alignment${xf.align ? ` horizontal="${xf.align}"` : ''}${xf.wrapText ? ' wrapText="1"' : ''}/>`
        : '';
      return `<xf numFmtId="${xf.numFmtId}" fontId="${xf.fontId}" fillId="${xf.fillId}" borderId="${xf.borderId}" xfId="0"${xf.fontId ? ' applyFont="1"' : ''}${xf.fillId ? ' applyFill="1"' : ''}${xf.borderId ? ' applyBorder="1"' : ''}${xf.numFmtId ? ' applyNumberFormat="1"' : ''}${hasAlign ? ' applyAlignment="1"' : ''}>${alignXml}</xf>`;
    })
    .join('');

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="$#,##0.00"/></numFmts>
  <fonts count="${fonts.length}">${fontsXml}</fonts>
  <fills count="${fills.length}">${fillsXml}</fills>
  <borders count="3">${bordersXml}</borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${xfs.length}">${xfsXml}</cellXfs>
</styleSheet>`;
  zip.file('xl/styles.xml', stylesXml);

  // xl/workbook.xml
  const definedEntries = Object.entries(workbook.namedRanges ?? {});
  const definedNamesXml =
    definedEntries.length > 0
      ? `<definedNames>${definedEntries
          .map(([name, ref]) => `<definedName name="${xmlEscape(name)}">${xmlEscape(ref)}</definedName>`)
          .join('')}</definedNames>`
      : '';

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetEntries
    .map((s) => `<sheet name="${xmlEscape(s.safeName)}" sheetId="${s.index}" r:id="rId${s.index}"/>`)
    .join('')}</sheets>
  ${definedNamesXml}
</workbook>`;
  zip.file('xl/workbook.xml', workbookXml);

  // xl/_rels/workbook.xml.rels
  const wbRels = [
    ...sheetEntries.map(
      (s) =>
        `<Relationship Id="rId${s.index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.index}.xml"/>`,
    ),
    `<Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    `<Relationship Id="rId${sheetEntries.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
  ];
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels.join('')}</Relationships>`,
  );

  // _rels/.rels
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  );

  // [Content_Types].xml
  const overrides = [
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`,
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`,
    `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>`,
    ...sheetEntries.map(
      (s) =>
        `<Override PartName="/xl/worksheets/sheet${s.index}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    ),
  ];
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${overrides.join('')}
</Types>`,
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ---------------------------------------------------------------------------
// Import .xlsx -> CellmateWorkbook (Multi-Sheet, Formulas, Styles, Widths)
// ---------------------------------------------------------------------------

export async function importWorkbookFromXlsx(
  bytes: Uint8Array | ArrayBuffer,
  title = 'Imported Workbook',
): Promise<CellmateWorkbook> {
  const zip = await JSZip.loadAsync(bytes);

  // 1. Shared Strings
  const sharedStrings: string[] = [];
  const sstFile = zip.file('xl/sharedStrings.xml');
  if (sstFile) {
    const sstXml = await sstFile.async('text');
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m: RegExpExecArray | null;
    while ((m = siRe.exec(sstXml)) !== null) {
      const inner = m[1];
      const parts: string[] = [];
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tm: RegExpExecArray | null;
      while ((tm = tRe.exec(inner)) !== null) {
        parts.push(xmlUnescape(tm[1]));
      }
      sharedStrings.push(parts.join(''));
    }
  }

  // 2. Styles (fonts, fills, borders, numFmts, cellXfs)
  const stylesFile = zip.file('xl/styles.xml');
  const parsedStyles = stylesFile ? parseStylesXml(await stylesFile.async('text')) : [];

  // 3. Workbook relationships
  const relTargets = new Map<string, string>();
  const relsFile = zip.file('xl/_rels/workbook.xml.rels');
  if (relsFile) {
    const relsXml = await relsFile.async('text');
    const relRe = /<Relationship\b([^>]*)\/>/g;
    let rm: RegExpExecArray | null;
    while ((rm = relRe.exec(relsXml)) !== null) {
      const id = getAttr(rm[1], 'Id');
      const target = getAttr(rm[1], 'Target');
      if (id && target) {
        const cleanTarget = target.replace(/^\/?xl\//, '');
        relTargets.set(id, `xl/${cleanTarget}`);
      }
    }
  }

  // 4. Workbook sheets & definedNames
  const wbFile = zip.file('xl/workbook.xml');
  if (!wbFile) {
    throw new Error('Invalid XLSX archive: missing xl/workbook.xml.');
  }
  const wbXml = await wbFile.async('text');

  const namedRanges: Record<string, string> = {};
  const dnRe = /<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g;
  let dnm: RegExpExecArray | null;
  while ((dnm = dnRe.exec(wbXml)) !== null) {
    const name = getAttr(dnm[1], 'name');
    const ref = xmlUnescape(dnm[2]).trim();
    if (name && ref && !name.startsWith('_xlnm.')) {
      namedRanges[name] = ref;
    }
  }

  const sheetDefs: { name: string; path: string }[] = [];
  const sheetRe = /<sheet\b([^>]*?)\/>/g;
  let sm: RegExpExecArray | null;
  let sheetCounter = 1;
  while ((sm = sheetRe.exec(wbXml)) !== null) {
    const name = getAttr(sm[1], 'name') || `Sheet ${sheetCounter}`;
    const rId = getAttr(sm[1], 'r:id') ?? getAttr(sm[1], 'id');
    const path = (rId && relTargets.get(rId)) || `xl/worksheets/sheet${sheetCounter}.xml`;
    sheetDefs.push({ name, path });
    sheetCounter++;
  }

  const sheets: SpreadsheetSheet[] = [];
  for (const def of sheetDefs) {
    const wsFile = zip.file(def.path);
    const wsXml = wsFile ? await wsFile.async('text') : '';
    sheets.push(parseWorksheetXml(def.name, wsXml, sharedStrings, parsedStyles));
  }

  if (sheets.length === 0) {
    sheets.push({
      id: uid('sheet'),
      name: 'Sheet 1',
      rows: 100,
      cols: 26,
      freezeRows: 0,
      freezeCols: 0,
      cells: {},
      colWidths: {},
      rowHeights: {},
      conditionalRules: [],
      validations: {},
      charts: [],
    });
  }

  return {
    schemaVersion: 2,
    title: title.trim() || 'Imported Workbook',
    activeSheet: 0,
    namedRanges,
    sheets,
    updatedAt: nowIso(),
  };
}

function parseStylesXml(xml: string): CellStyle[] {
  const customNumFmts = new Map<number, string>();
  const nfRe = /<numFmt\b([^>]*)\/>/g;
  let m: RegExpExecArray | null;
  while ((m = nfRe.exec(xml)) !== null) {
    const id = Number(getAttr(m[1], 'numFmtId'));
    const code = getAttr(m[1], 'formatCode') ?? '';
    if (Number.isFinite(id)) customNumFmts.set(id, code);
  }

  // Fonts
  const fontsSection = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(xml)?.[1] ?? '';
  const fonts: Partial<CellStyle>[] = [];
  const fontRe = /<font\b[^>]*>([\s\S]*?)<\/font>/g;
  while ((m = fontRe.exec(fontsSection)) !== null) {
    const body = m[1];
    const bold = /<b(?:\s*\/|(?:\s+val="(?:1|true)")\s*\/?)>/i.test(body);
    const italic = /<i(?:\s*\/|(?:\s+val="(?:1|true)")\s*\/?)>/i.test(body);
    const underline = /<u(?:\s*\/|\s+val="(?!none)[^"]*"\s*\/?)>/i.test(body);
    const strikethrough = /<strike(?:\s*\/|\s+val="(?:1|true)"\s*\/?)>/i.test(body);
    const szMatch = /<sz\b[^>]*val="([^"]+)"/.exec(body);
    const colMatch = /<color\b[^>]*rgb="([^"]+)"/.exec(body);
    const fontStyle: Partial<CellStyle> = {};
    if (bold) fontStyle.bold = true;
    if (italic) fontStyle.italic = true;
    if (underline) fontStyle.underline = true;
    if (strikethrough) fontStyle.strikethrough = true;
    if (szMatch) {
      const sz = Number(szMatch[1]);
      if (Number.isFinite(sz) && sz !== 11) fontStyle.fontSize = sz;
    }
    if (colMatch) {
      const hex = argbToHex(colMatch[1]);
      if (hex) fontStyle.textColor = hex;
    }
    fonts.push(fontStyle);
  }

  // Fills
  const fillsSection = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(xml)?.[1] ?? '';
  const fills: (string | undefined)[] = [];
  const fillRe = /<fill\b[^>]*>([\s\S]*?)<\/fill>/g;
  while ((m = fillRe.exec(fillsSection)) !== null) {
    const body = m[1];
    if (/patternType="solid"/i.test(body)) {
      const fg = /<fgColor\b[^>]*rgb="([^"]+)"/.exec(body)?.[1];
      fills.push(argbToHex(fg));
    } else {
      fills.push(undefined);
    }
  }

  // Borders
  const bordersSection = /<borders\b[^>]*>([\s\S]*?)<\/borders>/.exec(xml)?.[1] ?? '';
  const borders: Partial<CellStyle>[] = [];
  const borderRe = /<border\b[^>]*>([\s\S]*?)<\/border>/g;
  while ((m = borderRe.exec(bordersSection)) !== null) {
    const body = m[1];
    const hasTop = /<top\b[^>]*style="/.test(body);
    const hasBottom = /<bottom\b[^>]*style="/.test(body);
    const hasLeft = /<left\b[^>]*style="/.test(body);
    const hasRight = /<right\b[^>]*style="/.test(body);
    if (hasTop && hasBottom && hasLeft && hasRight) borders.push({ borderAll: true });
    else if (hasBottom) borders.push({ borderBottom: true });
    else borders.push({});
  }

  // cellXfs
  const xfsSection = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? '';
  const styles: CellStyle[] = [];
  const xfRe = /<xf\b([^>]*?)(?:\/>|>([\s\S]*?)<\/xf>)/g;
  while ((m = xfRe.exec(xfsSection)) !== null) {
    const attrs = m[1];
    const inner = m[2] ?? '';
    const fontId = Number(getAttr(attrs, 'fontId') ?? 0);
    const fillId = Number(getAttr(attrs, 'fillId') ?? 0);
    const borderId = Number(getAttr(attrs, 'borderId') ?? 0);
    const numFmtId = Number(getAttr(attrs, 'numFmtId') ?? 0);

    const style: CellStyle = {
      ...(fonts[fontId] ?? {}),
      ...(borders[borderId] ?? {}),
    };
    if (fills[fillId]) style.bgColor = fills[fillId];

    const alignMatch = /<alignment\b([^>]*)\/>/.exec(inner);
    if (alignMatch) {
      const horiz = getAttr(alignMatch[1], 'horizontal');
      if (horiz === 'left' || horiz === 'center' || horiz === 'right') style.align = horiz;
      if (getAttr(alignMatch[1], 'wrapText') === '1') style.wrapText = true;
    }

    const fmt = mapExcelNumFmtId(numFmtId, customNumFmts.get(numFmtId));
    if (fmt && fmt !== 'general') style.numberFormat = fmt;

    styles.push(style);
  }

  return styles;
}

function mapExcelNumFmtId(
  id: number,
  customCode?: string,
): CellStyle['numberFormat'] | undefined {
  if (id === 0) return 'general';
  if (id === 1 || id === 3) return 'integer';
  if (id === 2 || id === 4) return 'decimal2';
  if (id === 9 || id === 10) return 'percent';
  if (id >= 14 && id <= 22) return 'date';
  if (customCode) {
    if (customCode.includes('$') || customCode.includes('€') || customCode.includes('£')) {
      return 'currency';
    }
    if (customCode.includes('%')) return 'percent';
    if (/[yYdD]/.test(customCode)) return 'date';
    if (customCode.includes('.00')) return 'decimal2';
  }
  return undefined;
}

function parseWorksheetXml(
  name: string,
  xml: string,
  sharedStrings: readonly string[],
  styles: readonly CellStyle[],
): SpreadsheetSheet {
  const cells: Record<string, CellData> = {};
  const colWidths: Record<number, number> = {};
  const rowHeights: Record<number, number> = {};
  let freezeRows = 0;
  let freezeCols = 0;
  let maxRow = 0;
  let maxCol = 0;

  // Freeze pane
  const paneMatch = /<pane\b([^>]*)\/>/.exec(xml);
  if (paneMatch) {
    const xSplit = Number(getAttr(paneMatch[1], 'xSplit') ?? 0);
    const ySplit = Number(getAttr(paneMatch[1], 'ySplit') ?? 0);
    if (Number.isFinite(xSplit) && xSplit > 0) freezeCols = Math.trunc(xSplit);
    if (Number.isFinite(ySplit) && ySplit > 0) freezeRows = Math.trunc(ySplit);
  }

  // Column widths
  const colRe = /<col\b([^>]*)\/>/g;
  let cm: RegExpExecArray | null;
  while ((cm = colRe.exec(xml)) !== null) {
    const min = Number(getAttr(cm[1], 'min'));
    const max = Number(getAttr(cm[1], 'max'));
    const width = Number(getAttr(cm[1], 'width'));
    if (Number.isFinite(min) && Number.isFinite(max) && Number.isFinite(width) && width > 0) {
      const px = Math.round(width * 7.5);
      for (let c = min - 1; c <= Math.min(max - 1, min + 50); c++) {
        if (c >= 0) colWidths[c] = px;
      }
    }
  }

  // Row heights
  const rowRe = /<row\b([^>]*)>/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(xml)) !== null) {
    const rNum = Number(getAttr(rm[1], 'r'));
    const ht = Number(getAttr(rm[1], 'ht'));
    if (Number.isFinite(rNum) && Number.isFinite(ht) && ht > 0) {
      rowHeights[rNum - 1] = Math.round(ht / 0.75);
    }
  }

  // Cells
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m: RegExpExecArray | null;
  while ((m = cellRe.exec(xml)) !== null) {
    const attrs = m[1];
    const body = m[2] ?? '';
    const ref = getAttr(attrs, 'r');
    if (!ref) continue;
    const addr = parseA1(ref);
    if (!addr) continue;
    if (addr.row > maxRow) maxRow = addr.row;
    if (addr.col > maxCol) maxCol = addr.col;

    const type = getAttr(attrs, 't');
    const styleIdx = Number(getAttr(attrs, 's') ?? -1);
    const style = styleIdx >= 0 && styles[styleIdx] && Object.keys(styles[styleIdx]).length > 0
      ? { ...styles[styleIdx] }
      : undefined;

    const fMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(body);
    const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);

    let raw = '';
    if (fMatch && fMatch[1].trim()) {
      const fBody = xmlUnescape(fMatch[1].trim());
      raw = fBody.startsWith('=') ? fBody : `=${fBody}`;
    } else if (type === 's' && vMatch) {
      const idx = Number(vMatch[1].trim());
      raw = sharedStrings[idx] ?? '';
    } else if (type === 'inlineStr') {
      const tParts: string[] = [];
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tm: RegExpExecArray | null;
      while ((tm = tRe.exec(body)) !== null) tParts.push(xmlUnescape(tm[1]));
      raw = tParts.join('');
    } else if (type === 'b' && vMatch) {
      raw = vMatch[1].trim() === '1' ? 'TRUE' : 'FALSE';
    } else if (vMatch) {
      raw = xmlUnescape(vMatch[1]);
    }

    if (raw !== '' || style) {
      cells[`${colIndexToLetter(addr.col)}${addr.row + 1}`] = {
        raw,
        ...(style ? { style } : {}),
      };
    }
  }

  return {
    id: uid('sheet'),
    name,
    rows: Math.max(100, maxRow + 20),
    cols: Math.max(26, maxCol + 6),
    freezeRows,
    freezeCols,
    cells,
    colWidths,
    rowHeights,
    conditionalRules: [],
    validations: {},
    charts: [],
  };
}
