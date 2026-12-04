import { useMemo } from 'react';

interface Token {
  type: 'plain' | 'kw' | 'str' | 'num' | 'cmt' | 'fn';
  text: string;
}

const KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'const', 'let', 'var', 'function', 'return',
  'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'try', 'catch',
  'async', 'await', 'new', 'class', 'extends', 'interface', 'type', 'enum', 'true',
  'false', 'null', 'undefined', 'void', 'def', 'in', 'not', 'and', 'or', 'select',
  'where', 'group', 'order', 'by', 'as', 'join', 'on', 'public', 'private', 'readonly',
]);

function tokenizeLine(line: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < line.length) {
    // Line comments // or # or --
    if (
      (line[i] === '/' && line[i + 1] === '/') ||
      line[i] === '#' ||
      (line[i] === '-' && line[i + 1] === '-')
    ) {
      tokens.push({ type: 'cmt', text: line.slice(i) });
      break;
    }

    // Strings
    if (line[i] === '"' || line[i] === "'" || line[i] === '`') {
      const q = line[i];
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === q) {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ type: 'str', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/[A-Za-z_]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < line.length && /[0-9._]/.test(line[j])) j++;
      tokens.push({ type: 'num', text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Identifiers / keywords / function calls
    if (/[A-Za-z_$]/.test(line[i])) {
      let j = i + 1;
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (KEYWORDS.has(word.toLowerCase())) {
        tokens.push({ type: 'kw', text: word });
      } else if (line[j] === '(') {
        tokens.push({ type: 'fn', text: word });
      } else {
        tokens.push({ type: 'plain', text: word });
      }
      i = j;
      continue;
    }

    tokens.push({ type: 'plain', text: line[i] });
    i++;
  }
  return tokens;
}

export interface SlideCodeBlockProps {
  code: string;
  lang?: string;
  fontSize: number;
  isEditing?: boolean;
  onChange?: (next: string) => void;
  onBlur?: () => void;
}

export function SlideCodeBlock({
  code,
  lang = 'typescript',
  fontSize,
  isEditing = false,
  onChange,
  onBlur,
}: SlideCodeBlockProps) {
  const lines = useMemo(() => (code || '').split('\n').map(tokenizeLine), [code]);

  return (
    <div className="sw-code-window">
      <div className="sw-code-chrome">
        <span className="sw-code-dot sw-code-dot-red" />
        <span className="sw-code-dot sw-code-dot-amber" />
        <span className="sw-code-dot sw-code-dot-green" />
        <span className="sw-code-lang">{lang}</span>
      </div>
      {isEditing && onChange ? (
        <textarea
          className="sw-code-editor"
          style={{ fontSize }}
          value={code}
          autoFocus
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              onBlur?.();
            } else if (e.key === 'Tab') {
              e.preventDefault();
              const target = e.currentTarget;
              const start = target.selectionStart;
              const end = target.selectionEnd;
              const next = `${code.slice(0, start)}  ${code.slice(end)}`;
              onChange(next);
              requestAnimationFrame(() => {
                target.selectionStart = target.selectionEnd = start + 2;
              });
            }
          }}
        />
      ) : (
        <pre className="sw-code-pre" style={{ fontSize }}>
          {lines.map((lineTokens, lIdx) => (
            <div key={lIdx} className="sw-code-line">
              {lineTokens.length === 0 ? '\u00A0' : null}
              {lineTokens.map((tok, tIdx) => (
                <span key={tIdx} className={tok.type === 'plain' ? undefined : `sw-tok-${tok.type}`}>
                  {tok.text}
                </span>
              ))}
            </div>
          ))}
        </pre>
      )}
    </div>
  );
}
