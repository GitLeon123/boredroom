import { tokenizeFormula, type Token } from './lexer';
import {
  colLetterToIndex,
  parseA1,
  type CellAddress,
  type FormulaErrorCode,
  type RangeRef,
} from './types';

export type AstNode =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'error'; code: FormulaErrorCode }
  | { kind: 'missing' }
  | { kind: 'cell'; ref: CellAddress }
  | { kind: 'range'; ref: RangeRef }
  | { kind: 'name'; name: string }
  | { kind: 'unary'; op: '+' | '-'; operand: AstNode }
  | { kind: 'percent'; operand: AstNode }
  | { kind: 'binary'; op: string; left: AstNode; right: AstNode }
  | { kind: 'call'; name: string; args: AstNode[] };

export interface ParseResult {
  ast?: AstNode;
  error?: { code: FormulaErrorCode; message: string };
}

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(offset = 0): Token {
    return this.tokens[this.pos + offset] ?? this.tokens[this.tokens.length - 1];
  }

  private advance(): Token {
    const tok = this.peek();
    if (this.pos < this.tokens.length - 1) this.pos++;
    return tok;
  }

  private matchOp(...ops: string[]): string | null {
    const tok = this.peek();
    if (tok.kind === 'op' && ops.includes(tok.value)) {
      this.advance();
      return tok.value;
    }
    return null;
  }

  parse(): ParseResult {
    if (this.peek().kind === 'eof') {
      return { error: { code: '#VALUE!', message: 'Empty formula expression.' } };
    }
    try {
      const ast = this.parseComparison();
      if (this.peek().kind !== 'eof') {
        return {
          error: {
            code: '#VALUE!',
            message: `Unexpected token '${this.peek().value}'.`,
          },
        };
      }
      return { ast };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Syntax error in formula.';
      return { error: { code: '#VALUE!', message: msg } };
    }
  }

  // 1. Comparison: =, <>, !=, <, <=, >, >=
  private parseComparison(): AstNode {
    let left = this.parseConcat();
    while (true) {
      const op = this.matchOp('=', '<>', '!=', '<', '<=', '>', '>=');
      if (!op) break;
      const right = this.parseConcat();
      left = { kind: 'binary', op: op === '!=' ? '<>' : op, left, right };
    }
    return left;
  }

  // 2. Concatenation: &
  private parseConcat(): AstNode {
    let left = this.parseAdditive();
    while (this.matchOp('&')) {
      const right = this.parseAdditive();
      left = { kind: 'binary', op: '&', left, right };
    }
    return left;
  }

  // 3. Additive: +, -
  private parseAdditive(): AstNode {
    let left = this.parseMultiplicative();
    while (true) {
      const op = this.matchOp('+', '-');
      if (!op) break;
      const right = this.parseMultiplicative();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  // 4. Multiplicative: *, /
  private parseMultiplicative(): AstNode {
    let left = this.parseUnary();
    while (true) {
      const op = this.matchOp('*', '/');
      if (!op) break;
      const right = this.parseUnary();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  }

  // 5. Unary prefix: +, -
  private parseUnary(): AstNode {
    const op = this.matchOp('+', '-');
    if (op === '+' || op === '-') {
      const operand = this.parseUnary();
      return { kind: 'unary', op, operand };
    }
    return this.parsePower();
  }

  // 6. Exponentiation: ^ (right-associative, supports 2^-3)
  private parsePower(): AstNode {
    const base = this.parsePercent();
    if (this.matchOp('^')) {
      const exponent = this.parseUnary();
      return { kind: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  // 7. Postfix percent: %
  private parsePercent(): AstNode {
    let node = this.parsePrimary();
    while (this.peek().kind === 'percent') {
      this.advance();
      node = { kind: 'percent', operand: node };
    }
    return node;
  }

  // 8. Primary
  private parsePrimary(): AstNode {
    const tok = this.peek();

    if (tok.kind === 'number') {
      this.advance();
      const num = Number(tok.value);
      return Number.isFinite(num) ? { kind: 'number', value: num } : { kind: 'error', code: '#NUM!' };
    }

    if (tok.kind === 'string') {
      this.advance();
      return { kind: 'string', value: tok.value };
    }

    if (tok.kind === 'boolean') {
      this.advance();
      return { kind: 'boolean', value: tok.value === 'TRUE' };
    }

    if (tok.kind === 'error') {
      this.advance();
      return { kind: 'error', code: tok.value as FormulaErrorCode };
    }

    if (tok.kind === 'lparen') {
      this.advance();
      const expr = this.parseComparison();
      if (this.peek().kind !== 'rparen') {
        throw new Error('Missing closing parenthesis.');
      }
      this.advance();
      return expr;
    }

    // Sheet-qualified cell or range: Sheet2!A1 or 'Q4 Budget'!$B$2:$D$10
    if (tok.kind === 'sheetRef') {
      const sheet = this.advance().value;
      return this.parseRefAfterSheet(sheet);
    }

    // Identifier: function call, cell ref, range ref (A1:B10, A:A), or named range
    if (tok.kind === 'ident') {
      const identTok = this.advance();
      // Function call
      if (this.peek().kind === 'lparen') {
        return this.parseFunctionCall(identTok.value.toUpperCase());
      }

      // Column-only range like A:A or $A:$C
      if (this.peek().kind === 'colon') {
        const startAddr = parseA1(identTok.value);
        if (startAddr) {
          this.advance(); // consume ':'
          const endTok = this.peek();
          let endSheet: string | undefined;
          let endRaw: string;
          if (endTok.kind === 'sheetRef') {
            endSheet = this.advance().value;
            endRaw = this.advance().value;
          } else {
            endRaw = this.advance().value;
          }
          const endAddr = parseA1(endRaw);
          if (!endAddr) {
            return { kind: 'error', code: '#REF!' };
          }
          return {
            kind: 'range',
            ref: normalizeRange(endSheet, startAddr, endAddr),
          };
        }
        const startCol = parseColOnly(identTok.value);
        if (startCol !== null) {
          this.advance(); // consume ':'
          const endTok = this.advance();
          const endCol = parseColOnly(endTok.value);
          if (endCol !== null) {
            return {
              kind: 'range',
              ref: {
                start: { row: 0, col: Math.min(startCol.col, endCol.col), absCol: startCol.abs },
                end: { row: 999, col: Math.max(startCol.col, endCol.col), absCol: endCol.abs },
              },
            };
          }
        }
      }

      const addr = parseA1(identTok.value);
      if (addr) {
        return { kind: 'cell', ref: addr };
      }

      return { kind: 'name', name: identTok.value };
    }

    throw new Error(`Unexpected token '${tok.value || 'end of formula'}'.`);
  }

  private parseRefAfterSheet(sheet: string): AstNode {
    const firstTok = this.peek();
    if (firstTok.kind !== 'ident') {
      if (firstTok.kind === 'error') {
        this.advance();
        return { kind: 'error', code: '#REF!' };
      }
      throw new Error(`Expected cell reference after '${sheet}!'.`);
    }
    this.advance();
    const startAddr = parseA1(firstTok.value);
    if (this.peek().kind === 'colon') {
      this.advance(); // consume ':'
      if (this.peek().kind === 'sheetRef') {
        this.advance(); // ignore redundant sheet prefix on range end
      }
      const secondTok = this.advance();
      if (startAddr) {
        const endAddr = parseA1(secondTok.value);
        if (!endAddr) return { kind: 'error', code: '#REF!' };
        return { kind: 'range', ref: normalizeRange(sheet, startAddr, endAddr) };
      }
      const sc = parseColOnly(firstTok.value);
      const ec = parseColOnly(secondTok.value);
      if (sc && ec) {
        return {
          kind: 'range',
          ref: {
            sheet,
            start: { row: 0, col: Math.min(sc.col, ec.col), absCol: sc.abs },
            end: { row: 999, col: Math.max(sc.col, ec.col), absCol: ec.abs },
          },
        };
      }
      return { kind: 'error', code: '#REF!' };
    }
    if (!startAddr) {
      return { kind: 'error', code: '#REF!' };
    }
    return { kind: 'cell', ref: { ...startAddr, sheet } };
  }

  private parseFunctionCall(name: string): AstNode {
    this.advance(); // consume '('
    const args: AstNode[] = [];
    if (this.peek().kind === 'rparen') {
      this.advance();
      return { kind: 'call', name, args };
    }

    while (true) {
      if (this.peek().kind === 'comma') {
        args.push({ kind: 'missing' });
        this.advance();
        if (this.peek().kind === 'rparen') {
          args.push({ kind: 'missing' });
          this.advance();
          break;
        }
        continue;
      }
      if (this.peek().kind === 'rparen') {
        this.advance();
        break;
      }
      args.push(this.parseComparison());
      if (this.peek().kind === 'comma') {
        this.advance();
        if (this.peek().kind === 'rparen') {
          args.push({ kind: 'missing' });
          this.advance();
          break;
        }
      } else if (this.peek().kind === 'rparen') {
        this.advance();
        break;
      } else {
        throw new Error(`Expected ',' or ')' in call to ${name}.`);
      }
    }

    return { kind: 'call', name, args };
  }
}

function parseColOnly(raw: string): { col: number; abs: boolean } | null {
  const m = /^(\$?)([A-Za-z]{1,3})$/.exec(raw);
  if (!m) return null;
  const col = colLetterToIndex(m[2]);
  if (col < 0 || col > 16383) return null;
  return { col, abs: m[1] === '$' };
}

function normalizeRange(sheet: string | undefined, a: CellAddress, b: CellAddress): RangeRef {
  return {
    ...(sheet !== undefined ? { sheet } : {}),
    start: {
      row: Math.min(a.row, b.row),
      col: Math.min(a.col, b.col),
      absRow: a.absRow,
      absCol: a.absCol,
    },
    end: {
      row: Math.max(a.row, b.row),
      col: Math.max(a.col, b.col),
      absRow: b.absRow,
      absCol: b.absCol,
    },
  };
}

export function parseFormula(raw: string): ParseResult {
  const trimmed = raw.trim();
  const body = trimmed.startsWith('=') ? trimmed.slice(1) : trimmed;
  const tokens = tokenizeFormula(body);
  const parser = new Parser(tokens);
  return parser.parse();
}

export interface ExtractedRefs {
  cells: { sheet: string; row: number; col: number }[];
  ranges: { sheet: string; startRow: number; startCol: number; endRow: number; endCol: number }[];
  names: string[];
  functions: string[];
}

export function extractAstReferences(ast: AstNode, defaultSheet: string): ExtractedRefs {
  const cells: ExtractedRefs['cells'] = [];
  const ranges: ExtractedRefs['ranges'] = [];
  const names: string[] = [];
  const functions: string[] = [];

  const visit = (node: AstNode): void => {
    switch (node.kind) {
      case 'cell':
        cells.push({
          sheet: node.ref.sheet ?? defaultSheet,
          row: node.ref.row,
          col: node.ref.col,
        });
        break;
      case 'range':
        ranges.push({
          sheet: node.ref.sheet ?? defaultSheet,
          startRow: node.ref.start.row,
          startCol: node.ref.start.col,
          endRow: node.ref.end.row,
          endCol: node.ref.end.col,
        });
        break;
      case 'name':
        names.push(node.name);
        break;
      case 'unary':
      case 'percent':
        visit(node.operand);
        break;
      case 'binary':
        visit(node.left);
        visit(node.right);
        break;
      case 'call':
        functions.push(node.name);
        for (const arg of node.args) visit(arg);
        break;
      case 'number':
      case 'string':
      case 'boolean':
      case 'error':
      case 'missing':
        break;
    }
  };

  visit(ast);
  return { cells, ranges, names, functions };
}
