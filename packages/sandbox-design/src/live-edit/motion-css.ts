import { DEFAULT_EASING, type Timing } from './motion-model';

export type Block = { head: string; headStart: number; open: number; close: number };

export type Decl = { prop: string; value: string; start: number; valueStart: number; end: number };

export type Segment = { start: number; text: string };

const COMMENT = /\/\*[\s\S]*?\*\//g;
const STYLE_BLOCK = /(<style[^>]*>)([\s\S]*?)(<\/style>)/g;
const STYLE_HOSTS = new Set(['svelte', 'vue', 'astro', 'html']);
const TIME = /^-?(?:\d*\.)?\d+(ms|s)$/;
const EASING_WORDS = new Set(['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end']);
const EASING_FUNCTION = /^(cubic-bezier|steps|linear)\(/;
const MS_PER_SECOND = 1000;
const PERCENT = 100;

export const maskComments = (text: string) => text.replace(COMMENT, (c) => ' '.repeat(c.length));

const extensionOf = (file: string) => file.slice(file.lastIndexOf('.') + 1);

export function stylesOf(file: string, text: string): Segment[] {
  if (extensionOf(file) === 'css') {
    return [{ start: 0, text }];
  }
  if (!STYLE_HOSTS.has(extensionOf(file))) {
    return [];
  }

  return [...text.matchAll(STYLE_BLOCK)].map((m) => ({ start: m.index! + m[1].length, text: m[2] }));
}

export function blocksOf(text: string, from = 0, to = text.length): Block[] {
  const blocks: Block[] = [];
  let depth = 0;
  let quote = '';
  let headStart = from;
  let open = -1;

  for (let i = from; i < to; i++) {
    const ch = text[i];
    if (quote) {
      quote = ch === quote ? '' : quote;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      open = depth === 0 ? i : open;
      depth++;
      continue;
    }
    if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0) {
        blocks.push({ head: text.slice(headStart, open).trim(), headStart, open, close: i });
        headStart = i + 1;
      }
      continue;
    }
    if (ch === ';' && depth === 0) {
      headStart = i + 1;
    }
  }

  return blocks;
}

export function declsOf(text: string, from: number, to: number): Decl[] {
  const decls: Decl[] = [];
  let depth = 0;
  let parens = 0;
  let start = from;

  for (let i = from; i <= to; i++) {
    const ch = i === to ? ';' : text[i];
    if (ch === '(') {
      parens++;
    }
    if (ch === ')') {
      parens--;
    }
    if (ch === '{') {
      depth++;
    }
    if (ch === '}') {
      depth--;
      if (depth === 0) {
        start = i + 1;
      }
      continue;
    }
    if (ch !== ';' || depth > 0 || parens > 0) {
      continue;
    }

    const raw = text.slice(start, i);
    const colon = raw.indexOf(':');
    const lead = raw.length - raw.trimStart().length;
    if (colon > 0 && !raw.includes('{')) {
      const prop = raw.slice(0, colon).trim();
      const valueRaw = raw.slice(colon + 1);
      const valueLead = valueRaw.length - valueRaw.trimStart().length;
      decls.push({ prop, value: valueRaw.trim(), start: start + lead, valueStart: start + colon + 1 + valueLead, end: i });
    }
    start = i + 1;
  }

  return decls;
}

export function splitTop(text: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let parens = 0;
  let current = '';

  for (const ch of text) {
    parens += ch === '(' ? 1 : ch === ')' ? -1 : 0;
    if (parens === 0 && separator.test(ch)) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);

  return parts;
}

export const wordsOf = (value: string) => splitTop(value.trim(), /\s/).filter(Boolean);

export const entriesOf = (value: string) => splitTop(value, /,/).map((e) => e.trim());

export const isTime = (token: string) => TIME.test(token);

export const isEasing = (token: string) => EASING_WORDS.has(token) || EASING_FUNCTION.test(token);

export function parseTime(token: string): number {
  const m = TIME.exec(token);
  if (!m) {
    return 0;
  }

  return Math.round(parseFloat(token) * (m[1] === 's' ? MS_PER_SECOND : 1));
}

export const formatTime = (ms: number) => `${ms}ms`;

export function timingOf(words: string[]): Timing {
  const times = words.filter(isTime);

  return { duration: parseTime(times[0] ?? ''), delay: parseTime(times[1] ?? ''), easing: words.find(isEasing) ?? DEFAULT_EASING };
}

export function walkRules(text: string, visit: (block: Block) => void, from = 0, to = text.length): void {
  for (const block of blocksOf(text, from, to)) {
    if (!block.head.startsWith('@') || block.head.startsWith('@theme')) {
      visit(block);
      continue;
    }
    if (!/^@keyframes\b/.test(block.head)) {
      walkRules(text, visit, block.open + 1, block.close);
    }
  }
}

export function walkKeyframes(text: string, visit: (block: Block, name: string) => void, from = 0, to = text.length): void {
  for (const block of blocksOf(text, from, to)) {
    const named = /^@(?:-webkit-)?keyframes\s+([\w-]+)/.exec(block.head);
    if (named) {
      visit(block, named[1]);
      continue;
    }
    if (block.head.startsWith('@')) {
      walkKeyframes(text, visit, block.open + 1, block.close);
    }
  }
}

export const offsetsOf = (head: string): number[] =>
  head.split(',').map((h) => h.trim()).map((h) => (h === 'from' ? 0 : h === 'to' ? 1 : parseFloat(h) / PERCENT)).filter((o) => !Number.isNaN(o));

export const offsetHead = (offset: number) => (offset === 0 ? 'from' : offset === 1 ? 'to' : `${Math.round(offset * PERCENT * 100) / 100}%`);
