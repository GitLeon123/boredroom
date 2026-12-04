import { nowIso, uid, type FormQuestion, type FormQuestionKind, type RedTapeForm } from '@/core';

const VALID_KINDS = new Set<FormQuestionKind>([
  'short_text',
  'long_text',
  'single_choice',
  'multi_choice',
  'dropdown',
  'rating',
  'nps',
  'yes_no',
  'date',
  'email',
  'number',
  'url',
  'file_upload',
  'matrix',
  'signature',
  'section_break',
]);

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deflateRawBytes(input: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  await writer.write(copy);
  await writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

async function inflateRawBytes(input: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  await writer.write(copy);
  await writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export async function encodeFormToHashPayload(form: RedTapeForm): Promise<string> {
  const shareable: RedTapeForm = {
    ...form,
    submissions: [],
  };
  const json = JSON.stringify(shareable);
  const utf8 = new TextEncoder().encode(json);

  if (typeof CompressionStream !== 'undefined') {
    try {
      const compressed = await deflateRawBytes(utf8);
      if (compressed.byteLength < utf8.byteLength) {
        return `d.${bytesToBase64Url(compressed)}`;
      }
    } catch {
      // Fallback to uncompressed encoding below
    }
  }

  return `u.${bytesToBase64Url(utf8)}`;
}

export function extractRedTapePayload(rawInput: string): string {
  const trimmed = rawInput.trim();
  const hashIdx = trimmed.indexOf('#redtape=');
  if (hashIdx >= 0) {
    return trimmed.slice(hashIdx + '#redtape='.length).trim();
  }
  if (trimmed.startsWith('redtape=')) {
    return trimmed.slice('redtape='.length).trim();
  }
  return trimmed;
}

export function normalizeIncomingForm(raw: unknown): RedTapeForm {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Shared payload does not contain a valid form object.');
  }
  const obj = raw as Record<string, unknown>;
  const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
  const questions: FormQuestion[] = rawQuestions.map((item) => {
    const q = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    let kindStr = typeof q.kind === 'string' ? q.kind : 'short_text';
    // Graceful normalization for older camel/pascal kind strings
    const legacyMap: Record<string, FormQuestionKind> = {
      ShortText: 'short_text',
      LongText: 'long_text',
      SingleChoice: 'single_choice',
      MultiChoice: 'multi_choice',
      Dropdown: 'dropdown',
      Rating: 'rating',
      YesNo: 'yes_no',
      Date: 'date',
      Email: 'email',
    };
    if (typeof q.extended_kind === 'string' && VALID_KINDS.has(q.extended_kind as FormQuestionKind)) {
      kindStr = q.extended_kind;
    } else if (kindStr in legacyMap) {
      kindStr = legacyMap[kindStr];
    }
    const kind: FormQuestionKind = VALID_KINDS.has(kindStr as FormQuestionKind)
      ? (kindStr as FormQuestionKind)
      : 'short_text';

    const options = Array.isArray(q.options)
      ? q.options.map((o) => String(o))
      : kind === 'yes_no'
        ? ['Yes', 'No']
        : [];

    const matrixColumns = Array.isArray(q.matrixColumns)
      ? q.matrixColumns.map((c) => String(c))
      : kind === 'matrix'
        ? ['Poor', 'Fair', 'Good', 'Great']
        : undefined;

    let conditions: FormQuestion['conditions'];
    if (Array.isArray(q.conditions)) {
      conditions = q.conditions
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          sourceQuestionId: String(c.sourceQuestionId ?? ''),
          operator: (typeof c.operator === 'string' ? c.operator : 'equals') as NonNullable<
            FormQuestion['conditions']
          >[number]['operator'],
          value: String(c.value ?? ''),
        }))
        .filter((c) => c.sourceQuestionId.length > 0);
    } else if (q.condition && typeof q.condition === 'object') {
      const legacyCond = q.condition as Record<string, unknown>;
      const src = String(legacyCond.source_question_id ?? legacyCond.sourceQuestionId ?? '');
      if (src) {
        conditions = [
          {
            sourceQuestionId: src,
            operator: 'equals',
            value: String(legacyCond.equals_value ?? legacyCond.value ?? ''),
          },
        ];
      }
    }

    return {
      id: typeof q.id === 'string' && q.id.trim() ? q.id : uid('q'),
      prompt: typeof q.prompt === 'string' ? q.prompt : '',
      kind,
      required: Boolean(q.required),
      options,
      matrixColumns,
      helperText:
        typeof q.helperText === 'string'
          ? q.helperText
          : typeof q.helper_text === 'string'
            ? q.helper_text
            : '',
      logicMode: q.logicMode === 'any' ? 'any' : 'all',
      ...(conditions && conditions.length > 0 ? { conditions } : {}),
    };
  });

  const accent =
    typeof obj.accentColor === 'string' && obj.accentColor.trim()
      ? obj.accentColor
      : typeof obj.accent_color === 'string' && obj.accent_color.trim()
        ? obj.accent_color
        : '#BE185D';

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id : uid('form'),
    title: typeof obj.title === 'string' && obj.title.trim() ? obj.title : 'Shared Form',
    description: typeof obj.description === 'string' ? obj.description : '',
    accentColor: accent,
    published: typeof obj.published === 'boolean' ? obj.published : true,
    presentationMode: obj.presentationMode === 'conversational' ? 'conversational' : 'classic',
    welcomeMessage: typeof obj.welcomeMessage === 'string' ? obj.welcomeMessage : undefined,
    thankYouMessage: typeof obj.thankYouMessage === 'string' ? obj.thankYouMessage : undefined,
    celebrateOnSubmit: typeof obj.celebrateOnSubmit === 'boolean' ? obj.celebrateOnSubmit : true,
    questions:
      questions.length > 0
        ? questions
        : [
            {
              id: uid('q'),
              prompt: '',
              kind: 'short_text',
              required: false,
              options: [],
              helperText: '',
            },
          ],
    submissions: [],
    updatedAt: nowIso(),
  };
}

export async function decodeFormFromHashPayload(rawInput: string): Promise<RedTapeForm> {
  const payload = extractRedTapePayload(rawInput);
  if (!payload) {
    throw new Error('Share link payload is empty.');
  }

  let jsonText: string;

  if (payload.startsWith('u.')) {
    const bytes = base64UrlToBytes(payload.slice(2));
    jsonText = new TextDecoder().decode(bytes);
  } else if (payload.startsWith('d.')) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser does not support DecompressionStream for compressed links.');
    }
    const bytes = base64UrlToBytes(payload.slice(2));
    const inflated = await inflateRawBytes(bytes);
    jsonText = new TextDecoder().decode(inflated);
  } else {
    // Unprefixed legacy payload: try deflate-raw first, then plain JSON bytes
    const bytes = base64UrlToBytes(payload);
    if (typeof DecompressionStream !== 'undefined') {
      try {
        const inflated = await inflateRawBytes(bytes);
        jsonText = new TextDecoder().decode(inflated);
      } catch {
        jsonText = new TextDecoder().decode(bytes);
      }
    } else {
      jsonText = new TextDecoder().decode(bytes);
    }
  }

  const parsed: unknown = JSON.parse(jsonText);
  return normalizeIncomingForm(parsed);
}

export function buildShareUrl(encodedPayload: string): string {
  if (typeof window === 'undefined') {
    return `#redtape=${encodedPayload}`;
  }
  return `${window.location.origin}${window.location.pathname}#redtape=${encodedPayload}`;
}
