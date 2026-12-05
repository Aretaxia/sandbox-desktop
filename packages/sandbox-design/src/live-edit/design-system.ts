import { LIGHT, fromPage, parseSheets, type DeclAt, type Sheet } from './css-tokens';
import { Kind } from './design-kind';
import type { Planned } from './edit-many';
import type { ReadFile } from './files';
import { colourOf } from './token-colour';

export enum Rewrite {
  Css = 'css',
  Class = 'class',
  Token = 'token'
}

export { Kind };

export type Use = { file: string; line: number; col: number; text: string; rewrite: Rewrite; prefix: string; part: string };

export type Declaration = { raw: string; at: DeclAt };

export type Token = { name: string; raw: string; at: DeclAt; modes: Record<string, Declaration> };

export type Item = { id: string; kind: Kind; value: string; parts?: Record<string, string>; token?: Token; uses: Use[] };

export type DesignEdit = { id: string; value?: string; parts?: Record<string, string>; mode?: string; loads?: string };

const KIND_ORDER = [Kind.Colour, Kind.Font, Kind.TextStyle, Kind.Size, Kind.Radius, Kind.Spacing, Kind.Shadow, Kind.Other];

const TOKEN_KINDS: [string, Kind][] = [
  ['--color-', Kind.Colour],
  ['--radius', Kind.Radius],
  ['--shadow', Kind.Shadow],
  ['--font-', Kind.Font],
  ['--spacing', Kind.Spacing],
  ['--text-', Kind.Size]
];

const SIDES = ['', '-top', '-right', '-bottom', '-left'];

const CSS_KINDS: Record<string, Kind> = {
  color: Kind.Colour,
  'background-color': Kind.Colour,
  background: Kind.Colour,
  'border-color': Kind.Colour,
  'outline-color': Kind.Colour,
  fill: Kind.Colour,
  stroke: Kind.Colour,
  'font-family': Kind.Font,
  'border-radius': Kind.Radius,
  'box-shadow': Kind.Shadow,
  gap: Kind.Spacing,
  'row-gap': Kind.Spacing,
  'column-gap': Kind.Spacing,
  ...Object.fromEntries(SIDES.flatMap((side) => [[`padding${side}`, Kind.Spacing], [`margin${side}`, Kind.Spacing]]))
};

const STYLE_FILE = /\.(svelte|vue|astro)$/;
const SHEET_FILE = /\.css$/;
const STYLE_BLOCK = /<style[^>]*>([\s\S]*?)<\/style>/g;
const DECLARATION = /([\w-]+)\s*:\s*([^;{}]+)/g;
const COMMENT = /\/\*[\s\S]*?\*\//g;
const VAR_ONLY = /^var\(\s*(--[\w.-]+)\s*(?:,[^)]*)?\)$/;
const CLASS_ATTRIBUTE = /\b(?:class|className)\s*=\s*("[^"]*"|'[^']*'|\{[^}]*\}|`[^`]*`)/g;
const CLASS_TOKEN = /(?:[^\s"'`{}(),[]|\[[^\]]*\])+/g;
const VARIANTS = /^((?:(?:[\w-]+|\[[^\]]+\]):)*)(.*)$/;
const COLOUR_UTILITY = String.raw`(?:text|bg|border(?:-[trblxyse])?|fill|stroke|ring|outline|decoration|caret|accent|from|via|to|divide|placeholder)`;
const FONT_FAMILY_SPLIT = ',';
const DEFAULT_KEY = 'default';
const MISSING_ITEM = 'that style is no longer in the project';
const EMPTY_VALUE = 'nothing to write: the value is empty';
const NOTHING_CHANGES = 'nothing to change';

const blanked = (text: string) => text.replace(COMMENT, (c) => c.replace(/[^\n]/g, ' '));
const spaced = (value: string) => value.replace(/_/g, ' ').trim();
const underscored = (value: string) => value.trim().replace(/\s+/g, '_');
const squeezed = (value: string) => value.trim().replace(/\s+/g, ' ').replace(/,\s+/g, ',');
const unquoted = (value: string) => value.trim().replace(/^["']|["']$/g, '');

type Found = { kind: Kind; key: string; prefix: string; token: string | null };

type ClassRule = { re: RegExp; found: (m: RegExpMatchArray) => Found | null };

const colourKey = (raw: string) => colourOf(raw) ?? raw;

const CLASS_RULES: ClassRule[] = [
  {
    re: new RegExp(String.raw`^(${COLOUR_UTILITY})-\[(#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\([^\]]*\)|oklch\([^\]]*\))\]$`),
    found: (m) => ({ kind: Kind.Colour, key: colourKey(spaced(m[2])), prefix: `${m[1]}-`, token: null })
  },
  {
    re: new RegExp(String.raw`^(${COLOUR_UTILITY})-([a-z][\w-]*)$`),
    found: (m) => ({ kind: Kind.Colour, key: '', prefix: `${m[1]}-`, token: `--color-${m[2]}` })
  },
  {
    re: /^rounded(?:-(t|r|b|l|s|e|tl|tr|br|bl|ss|se|es|ee))?(?:-\[([^\]]+)\]|-([a-z0-9]+))?$/,
    found: (m) => ({ kind: Kind.Radius, key: m[2] ? spaced(m[2]) : (m[3] ?? DEFAULT_KEY), prefix: m[1] ? `rounded-${m[1]}-` : 'rounded-', token: m[3] ? `--radius-${m[3]}` : null })
  },
  {
    re: /^(-?)(p[xytrblse]?|m[xytrblse]?|gap(?:-[xy])?|space-[xy])-(?:(\d+(?:\.\d+)?)|\[([^\]]+)\])$/,
    found: (m) => ({ kind: Kind.Spacing, key: m[3] ?? squeezed(spaced(m[4])), prefix: `${m[1]}${m[2]}-`, token: null })
  },
  {
    re: /^shadow(?:-\[([^\]]+)\]|-([a-z0-9]+))?$/,
    found: (m) => (m[1] && colourOf(spaced(m[1])) ? null : { kind: Kind.Shadow, key: m[1] ? squeezed(spaced(m[1])) : (m[2] ?? DEFAULT_KEY), prefix: 'shadow-', token: m[2] ? `--shadow-${m[2]}` : null })
  },
  {
    re: /^font-\[(?:'([^']+)'|"([^"]+)"|([^\]'"]+))\]$/,
    found: (m) => {
      const family = m[1] ?? m[2] ?? m[3];
      return /^\d+$/.test(family) ? null : { kind: Kind.Font, key: spaced(family), prefix: 'font-', token: null };
    }
  },
  {
    re: /^font-([a-z][\w-]*)$/,
    found: (m) => ({ kind: Kind.Font, key: '', prefix: 'font-', token: `--font-${m[1]}` })
  }
];

const TEXT_PARTS: Record<string, { re: RegExp; prefix: string }> = {
  size: { re: /^text-(?:(xs|sm|base|lg|[2-9]?xl)|\[(\d*\.?\d+(?:px|rem|em))\])$/, prefix: 'text-' },
  weight: { re: /^font-(?:(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)|\[(\d{3})\])$/, prefix: 'font-' },
  leading: { re: /^leading-(?:(none|tight|snug|normal|relaxed|loose|\d+)|\[([^\]]+)\])$/, prefix: 'leading-' }
};

type Place = (offset: number) => { line: number; col: number };

function placer(text: string): Place {
  const starts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      starts.push(i + 1);
    }
  }
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (starts[mid] <= offset) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return { line: low + 1, col: offset - starts[low] + 1 };
  };
}

type Index = { tokens: Map<string, Item>; raw: Map<string, Item> };

const idOf = (kind: Kind, key: string) => `${kind}:${key}`;

function tokenItems(sheets: Sheet[]): Map<string, Item> {
  const items = new Map<string, Item>();
  const declared = parseSheets(sheets).declared.filter((d) => !fromPage(d.at.file));
  for (const d of declared.filter((d) => d.mode === LIGHT && !items.has(d.name))) {
    const kind = TOKEN_KINDS.find(([prefix]) => d.name.startsWith(prefix))?.[1] ?? (colourOf(d.raw) ? Kind.Colour : Kind.Other);
    items.set(d.name, { id: idOf(kind, d.name), kind, value: d.raw, token: { name: d.name, raw: d.raw, at: d.at, modes: {} }, uses: [] });
  }
  for (const d of declared) {
    const modes = items.get(d.name)?.token?.modes;
    if (modes) {
      modes[d.mode] ??= { raw: d.raw, at: d.at };
    }
  }
  return items;
}

function addUse(index: Index, found: Found, use: Use): void {
  const declared = found.token ? index.tokens.get(found.token) : undefined;
  if (declared) {
    declared.uses.push({ ...use, rewrite: Rewrite.Token });
    return;
  }
  if (!found.key) {
    return;
  }
  const id = idOf(found.kind, found.key);
  const item = index.raw.get(id) ?? { id, kind: found.kind, value: found.key, uses: [] };
  item.uses.push(use);
  index.raw.set(id, item);
}

type Source = { file: string; place: Place };

const useOf = (source: Source, offset: number, text: string, rewrite: Rewrite, prefix = '', part = ''): Use => ({ file: source.file, ...source.place(offset), text, rewrite, prefix, part });

function scanClasses(index: Index, source: Source, text: string): void {
  for (const attribute of text.matchAll(CLASS_ATTRIBUTE)) {
    const base = attribute.index! + attribute[0].length - attribute[1].length;
    const parts: Record<string, Use & { key: string }> = {};
    for (const token of attribute[1].matchAll(CLASS_TOKEN)) {
      const offset = base + token.index!;
      const [, variants, utility] = VARIANTS.exec(token[0])!;
      const rule = CLASS_RULES.map((r) => ({ r, m: r.re.exec(utility) })).find(({ m }) => m);
      const found = rule?.m ? rule.r.found(rule.m) : null;
      if (found) {
        addUse(index, { ...found, prefix: variants + found.prefix }, useOf(source, offset, token[0], Rewrite.Class, variants + found.prefix));
      }
      for (const [part, { re, prefix }] of Object.entries(TEXT_PARTS)) {
        const m = variants ? null : re.exec(utility);
        if (m) {
          parts[part] = { ...useOf(source, offset, token[0], Rewrite.Class, prefix, part), key: m[1] ?? m[2] };
        }
      }
    }
    addTextStyle(index, parts);
  }
}

function addTextStyle(index: Index, parts: Record<string, Use & { key: string }>): void {
  if (!parts.size && !parts.weight) {
    return;
  }
  const values = { size: parts.size?.key ?? '', weight: parts.weight?.key ?? '', leading: parts.leading?.key ?? '' };
  const id = idOf(Kind.TextStyle, `${values.size}/${values.weight}/${values.leading}`);
  const item: Item = index.raw.get(id) ?? { id, kind: Kind.TextStyle, value: `${values.size}/${values.weight}/${values.leading}`, parts: values, uses: [] };
  item.uses.push(...Object.values(parts).map(({ file, line, col, text, rewrite, prefix, part }) => ({ file, line, col, text, rewrite, prefix, part })));
  index.raw.set(id, item);
}

function stylesIn(path: string, text: string): { offset: number; css: string }[] {
  if (SHEET_FILE.test(path)) {
    return [{ offset: 0, css: text }];
  }
  return STYLE_FILE.test(path) ? [...text.matchAll(STYLE_BLOCK)].map((m) => ({ offset: m.index! + m[0].indexOf(m[1]), css: m[1] })) : [];
}

function cssValue(kind: Kind, value: string): { key: string; text: string; at: number } | null {
  if (kind === Kind.Colour) {
    return colourOf(value) ? { key: colourOf(value)!, text: value, at: 0 } : null;
  }
  if (kind === Kind.Font) {
    const family = unquoted(value.split(FONT_FAMILY_SPLIT)[0]);
    return family ? { key: family, text: family, at: value.indexOf(family) } : null;
  }
  return { key: squeezed(value), text: value, at: 0 };
}

function scanDeclarations(index: Index, source: Source, path: string, text: string): void {
  for (const { offset, css } of stylesIn(path, text)) {
    for (const m of blanked(css).matchAll(DECLARATION)) {
      const kind = CSS_KINDS[m[1]];
      const raw = m[2].trim();
      const start = offset + m.index! + m[0].indexOf(m[2]) + (m[2].length - m[2].trimStart().length);
      const token = VAR_ONLY.exec(raw)?.[1];
      if (token) {
        index.tokens.get(token)?.uses.push(useOf(source, start, raw, Rewrite.Token));
        continue;
      }
      const value = kind ? cssValue(kind, raw) : null;
      if (kind && value) {
        addUse(index, { kind, key: value.key, prefix: '', token: null }, useOf(source, start + value.at, value.text, Rewrite.Css));
      }
    }
  }
}

export function scanDesign(files: Sheet[]): Item[] {
  const index: Index = { tokens: tokenItems(files.filter((f) => SHEET_FILE.test(f.path))), raw: new Map() };
  for (const file of files) {
    const source = { file: file.path, place: placer(file.text) };
    scanDeclarations(index, source, file.path, file.text);
    scanClasses(index, source, file.text);
  }
  const all = [...index.tokens.values(), ...index.raw.values()];
  return all.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.uses.length - a.uses.length || a.id.localeCompare(b.id));
}

function offsetOf(text: string, line: number, col: number): number {
  let offset = 0;
  for (let i = 1; i < line; i++) {
    offset = text.indexOf('\n', offset) + 1;
  }
  return offset + col - 1;
}

type Splice = { offset: number; length: number; next: string };

const arbitrary = (prefix: string, value: string) => `${prefix}[${underscored(value)}]`;

const CLASS_TEXT: Record<Kind, (prefix: string, value: string) => string> = {
  [Kind.Font]: (prefix, value) => `${prefix}['${underscored(value)}']`,
  [Kind.TextStyle]: arbitrary,
  [Kind.Colour]: arbitrary,
  [Kind.Radius]: arbitrary,
  [Kind.Spacing]: arbitrary,
  [Kind.Shadow]: arbitrary,
  [Kind.Size]: arbitrary,
  [Kind.Other]: arbitrary
};

const spliced = (text: string, edits: Splice[]) => [...edits].sort((a, b) => b.offset - a.offset).reduce((out, e) => out.slice(0, e.offset) + e.next + out.slice(e.offset + e.length), text);

async function tokenPlan(read: ReadFile, token: Token, value: string, mode: string | undefined): Promise<Planned> {
  const { at: place } = (mode && token.modes[mode]) || token;
  const before = (await read(place.file)) ?? '';
  const at = offsetOf(before, place.line, place.column + 1);
  const colon = before.indexOf(':', at);
  const length = before.slice(colon + 1).search(/[;}]/);
  if (!before.startsWith(token.name, at) || colon < 0 || length < 0) {
    return { ok: false, reason: `${place.file} changed since the scan: reopen the panel` };
  }
  const old = before.slice(colon + 1, colon + 1 + length);
  const next = old.match(/^\s*/)![0] + value.trim() + old.match(/\s*$/)![0];
  return { ok: true, changes: [{ path: place.file, before, after: spliced(before, [{ offset: colon + 1, length, next }]) }] };
}

type Rewriting = { use: Use; value: string };

function rewritingOf(item: Item, edit: DesignEdit): Rewriting[] {
  return item.uses.flatMap((use) => {
    const value = use.part ? edit.parts?.[use.part] : edit.value;
    return use.rewrite !== Rewrite.Token && value !== undefined ? [{ use, value }] : [];
  });
}

async function rewritePlan(read: ReadFile, item: Item, rewriting: Rewriting[]): Promise<Planned> {
  const files = [...new Set(rewriting.map(({ use }) => use.file))].sort();
  const changes = [];
  for (const file of files) {
    const before = (await read(file)) ?? '';
    const edits: Splice[] = [];
    for (const { use, value } of rewriting.filter((r) => r.use.file === file)) {
      const offset = offsetOf(before, use.line, use.col);
      if (before.slice(offset, offset + use.text.length) !== use.text) {
        return { ok: false, reason: `${file} changed since the scan: reopen the panel` };
      }
      edits.push({ offset, length: use.text.length, next: use.rewrite === Rewrite.Class ? CLASS_TEXT[item.kind](use.prefix, value) : value.trim() });
    }
    changes.push({ path: file, before, after: spliced(before, edits) });
  }
  const moving = changes.filter((c) => c.before !== c.after);
  return moving.length ? { ok: true, changes: moving } : { ok: false, reason: NOTHING_CHANGES };
}

export async function planDesign(read: ReadFile, items: Item[], edit: DesignEdit): Promise<Planned> {
  const item = items.find((i) => i.id === edit.id);
  if (!item) {
    return { ok: false, reason: MISSING_ITEM };
  }
  const given = [edit.value, ...Object.values(edit.parts ?? {})].filter((v) => v !== undefined);
  if (!given.length || given.some((v) => !v!.trim())) {
    return { ok: false, reason: EMPTY_VALUE };
  }
  if (item.token) {
    return edit.value === undefined ? { ok: false, reason: EMPTY_VALUE } : tokenPlan(read, item.token, edit.value, edit.mode);
  }
  return rewritePlan(read, item, rewritingOf(item, edit));
}
