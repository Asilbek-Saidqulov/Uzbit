import type { ComparePolicy } from '../types';

/**
 * Output comparison. Strict by default: nothing is accepted that the policy did not ask for.
 *
 *  - tokens : whitespace-separated tokens must be identical strings. Line breaks do not matter.
 *  - lines  : line by line. Trailing spaces and trailing blank lines are ignored; everything else must match.
 *  - float  : like tokens, but a token that is a plain decimal number on both sides may differ within a tolerance.
 *             Two integers are always compared exactly (BigInt), so answers above 2^53 stay exact.
 *  - json   : both sides are parsed as JSON and compared structurally (object key order is ignored).
 *             Numbers follow the same rule as float: integers exactly, anything else within the tolerance.
 */

export const DEFAULT_ABS_EPS = 1e-6;
export const DEFAULT_REL_EPS = 1e-9;

/** The policy used when a problem does not set one. */
export function defaultPolicy(mode: 'stdio' | 'function'): ComparePolicy {
  return mode === 'function' ? { kind: 'json' } : { kind: 'tokens' };
}

/* ---------------------------- numbers ---------------------------- */

const INT_RE = /^[+-]?\d+$/;
// Plain decimal, optional exponent. No hex, no "Infinity", no "NaN", no thousands separators.
const DEC_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function numbersEqual(a: string, b: string, abs: number, rel: number): boolean {
  if (a === b) return true;
  if (INT_RE.test(a) && INT_RE.test(b)) {
    try {
      return BigInt(a) === BigInt(b);
    } catch {
      return false;
    }
  }
  if (!DEC_RE.test(a) || !DEC_RE.test(b)) return false;
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return Math.abs(x - y) <= Math.max(abs, rel * Math.max(Math.abs(x), Math.abs(y)));
}

const isNumberToken = (t: string) => INT_RE.test(t) || DEC_RE.test(t);

/* ---------------------------- text modes ---------------------------- */

const lf = (s: string) => s.replace(/\r\n?/g, '\n');
const tokensOf = (s: string) => lf(s).split(/\s+/).filter((t) => t !== '');

function linesOf(s: string): string[] {
  const lines = lf(s).split('\n').map((l) => l.replace(/[ \t]+$/, ''));
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/* ---------------------------- JSON mode ---------------------------- */

type JNode =
  | { t: 'num'; v: string }
  | { t: 'str'; v: string }
  | { t: 'lit'; v: 'true' | 'false' | 'null' }
  | { t: 'arr'; v: JNode[] }
  | { t: 'obj'; v: Map<string, JNode> };

/** A small JSON parser that keeps number literals as text, so 10^18 + 1 is not rounded. Returns null on any error. */
function parseJson(src: string): JNode | null {
  let i = 0;
  const ws = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const fail = (): never => {
    throw new SyntaxError('bad json');
  };

  function value(): JNode {
    ws();
    const c = src[i];
    if (c === '{') {
      i++;
      const m = new Map<string, JNode>();
      ws();
      if (src[i] === '}') { i++; return { t: 'obj', v: m }; }
      for (;;) {
        ws();
        if (src[i] !== '"') fail();
        const k = string();
        ws();
        if (src[i++] !== ':') fail();
        if (m.has(k)) fail();
        m.set(k, value());
        ws();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === '}') { i++; return { t: 'obj', v: m }; }
        fail();
      }
    }
    if (c === '[') {
      i++;
      const a: JNode[] = [];
      ws();
      if (src[i] === ']') { i++; return { t: 'arr', v: a }; }
      for (;;) {
        a.push(value());
        ws();
        if (src[i] === ',') { i++; continue; }
        if (src[i] === ']') { i++; return { t: 'arr', v: a }; }
        fail();
      }
    }
    if (c === '"') return { t: 'str', v: string() };
    for (const lit of ['true', 'false', 'null'] as const) {
      if (src.startsWith(lit, i)) { i += lit.length; return { t: 'lit', v: lit }; }
    }
    const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(src.slice(i));
    if (!m) return fail();
    i += m[0].length;
    return { t: 'num', v: m[0] };
  }

  function string(): string {
    const start = i;
    i++; // opening quote
    while (i < src.length && src[i] !== '"') {
      if (src[i] === '\\') i++;
      i++;
    }
    if (src[i] !== '"') fail();
    i++;
    return JSON.parse(src.slice(start, i)) as string;
  }

  try {
    const v = value();
    ws();
    return i === src.length ? v : null;
  } catch {
    return null;
  }
}

function jsonEqual(a: JNode, b: JNode, abs: number, rel: number): boolean {
  if (a.t !== b.t) return false;
  switch (a.t) {
    case 'num':
      return numbersEqual(a.v, (b as typeof a).v, abs, rel);
    case 'str':
    case 'lit':
      return a.v === (b as typeof a).v;
    case 'arr': {
      const bv = (b as typeof a).v;
      return a.v.length === bv.length && a.v.every((x, k) => jsonEqual(x, bv[k], abs, rel));
    }
    case 'obj': {
      const bv = (b as typeof a).v;
      if (a.v.size !== bv.size) return false;
      for (const [k, x] of a.v) {
        const y = bv.get(k);
        if (!y || !jsonEqual(x, y, abs, rel)) return false;
      }
      return true;
    }
  }
}

/* ---------------------------- entry point ---------------------------- */

/** Compares a program's output with the expected output under `policy` (strict `tokens` when omitted). */
export function outputsMatch(actual: string, expected: string, policy: ComparePolicy = { kind: 'tokens' }): boolean {
  switch (policy.kind) {
    case 'tokens': {
      const a = tokensOf(actual);
      const e = tokensOf(expected);
      return a.length === e.length && a.every((t, i) => t === e[i]);
    }
    case 'lines': {
      const a = linesOf(actual);
      const e = linesOf(expected);
      return a.length === e.length && a.every((l, i) => l === e[i]);
    }
    case 'float': {
      const abs = policy.absEps ?? DEFAULT_ABS_EPS;
      const rel = policy.relEps ?? DEFAULT_REL_EPS;
      const a = tokensOf(actual);
      const e = tokensOf(expected);
      if (a.length !== e.length) return false;
      return a.every((t, i) => (isNumberToken(t) && isNumberToken(e[i]) ? numbersEqual(t, e[i], abs, rel) : t === e[i]));
    }
    case 'json': {
      const a = parseJson(actual.trim());
      const e = parseJson(expected.trim());
      if (!a || !e) return false;
      return jsonEqual(a, e, policy.absEps ?? DEFAULT_ABS_EPS, policy.relEps ?? DEFAULT_REL_EPS);
    }
  }
}
