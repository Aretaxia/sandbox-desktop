import type { LiveAt } from './class-patch';
import { dataSource, stringLiteral, type StringLiteral } from './data-source';
import type { FileChange, ReadFile } from './files';
import { escapedLiteral } from './literal-text';
import { literalChange } from './literal-text';
import { loopsAt } from './loop-array';
import { attributesOf, insertAttribute, removeAttribute, type Attribute } from './open-tag';
import { attributeFor, isCallback, spreads, syntaxOf, type Json, type Syntax } from './prop-syntax';
import { locateUsage, type Which } from './usage-tag';

export type PropsAsk = { component: string; usage: LiveAt; which?: Which; set: Record<string, Json>; remove: string[] };

export type Applied = { ok: true; change: FileChange; others: FileChange[]; cautions: string[]; skipped: string[] } | { ok: false; reason: string };

const NOT_WRITABLE = new Set(['children']);
const LOOP_CAUTION = 'the usage is rendered in a loop: every iteration shares it';
const SPREAD_CAUTION = 'the usage spreads props, which can override these';

const bound = (syntax: Syntax, attributes: Attribute[], prop: string) => attributes.filter((attribute) => syntax.bindings(prop).includes(attribute.name));

const replaced = (text: string, attribute: Attribute, fragment: string) => text.slice(0, attribute.start) + fragment + text.slice(attribute.end);

function written(text: string, start: number, syntax: Syntax, prop: string, fragment: string | null): { text: string; replacedExpression: boolean } {
  const [first, ...rest] = bound(syntax, attributesOf(text, start), prop);
  const expression = [first, ...rest].some((attribute) => attribute && syntax.expressionIn(attribute));
  const withoutRest = rest.reduceRight(removeAttribute, text);
  const open = attributesOf(withoutRest, start);
  const head = bound(syntax, open, prop)[0];
  if (fragment === null) {
    return { text: head ? removeAttribute(withoutRest, head) : withoutRest, replacedExpression: expression };
  }
  return { text: head ? replaced(withoutRest, head, fragment) : insertAttribute(withoutRest, start, fragment), replacedExpression: expression };
}

const expressionOf = (syntax: Syntax, attributes: Attribute[], prop: string) => bound(syntax, attributes, prop).find((attribute) => syntax.expressionIn(attribute));

type State = { text: string; tagAt: number; others: Map<string, FileChange> };

async function writeThrough(read: ReadFile, file: string, state: State, prop: string, expression: string, value: Json): Promise<State | { reason: string }> {
  const current: ReadFile = async (path) => (path === file ? state.text : (state.others.get(path)?.after ?? (await read(path))));
  const literal = typeof value === 'string' ? await stringLiteral(current, file, state.text, `{${expression}}`) : null;
  if (!literal || typeof value !== 'string') {
    const data = await dataSource(current, file, state.text, `{${expression}}`);
    const where = data ? ` (declared at ${data.at.file}:${data.at.line})` : '';
    return { reason: `${prop} is bound to \`${expression}\`${where}, which is not a string literal in the repo: change it where it comes from` };
  }

  const change = literalChange(literal, value);
  if (literal.path === file) {
    const delta = change.after.length - change.before.length;
    return { ...state, text: change.after, tagAt: literal.start < state.tagAt ? state.tagAt + delta : state.tagAt };
  }
  const before = state.others.get(literal.path)?.before ?? change.before;
  return { ...state, others: new Map(state.others).set(literal.path, { ...change, before }) };
}

export async function applyProps(read: ReadFile, ask: PropsAsk): Promise<Applied> {
  const syntax = syntaxOf(ask.usage.file);
  if (!syntax) {
    return { ok: false, reason: `${ask.usage.file}: apply to page works on React, Svelte, Vue and Astro files` };
  }

  const located = await locateUsage(read, ask.component, ask.usage, ask.which);
  if (!located.ok) {
    return located;
  }

  const { page, hidden, tagAt } = located.found;
  const cautions: string[] = [];
  const skipped: string[] = [];
  const plan = [...Object.entries(ask.set).map(([prop, value]) => ({ prop, value })), ...ask.remove.map((prop) => ({ prop, value: undefined }))];
  let state: State = { text: page, tagAt, others: new Map() };

  if (loopsAt(hidden, tagAt).length) {
    cautions.push(LOOP_CAUTION);
  }
  if (attributesOf(page, tagAt).some(spreads)) {
    cautions.push(SPREAD_CAUTION);
  }

  for (const { prop, value } of plan) {
    if (NOT_WRITABLE.has(prop) || isCallback(value)) {
      skipped.push(prop);
      continue;
    }
    const fragment = value === undefined ? null : attributeFor(syntax, prop, value);
    if (value !== undefined && fragment === null) {
      skipped.push(prop);
      continue;
    }
    const expression = expressionOf(syntax, attributesOf(state.text, state.tagAt), prop);
    if (expression && value !== undefined) {
      const through = await writeThrough(read, ask.usage.file, state, prop, expression.value ?? '', value);
      if ('reason' in through) {
        return { ok: false, reason: through.reason };
      }
      state = through;
      continue;
    }

    const next = written(state.text, state.tagAt, syntax, prop, fragment);
    next.replacedExpression && cautions.push(`${prop} comes from an expression and would be removed`);
    state = { ...state, text: next.text };
  }

  return { ok: true, change: { path: ask.usage.file, before: page, after: state.text }, others: [...state.others.values()], cautions, skipped };
}
