import { offsetOf, openTagEnd, type LiveAt } from "./class-patch.ts";
import type { ReadFile } from "./files.ts";
import type { TextWritten } from "./literal-text.ts";

export const Place = {
  Before: "before",
  After: "after",
  Inside: "inside",
} as const;
export type Place = (typeof Place)[keyof typeof Place];

export type Span = { start: number; end: number };

const TAG_AT = /^<([a-zA-Z][\w.:-]*)/;
const TAG = /<(\/?)([a-zA-Z][\w.:-]*)/g;
const HIDDEN_BLOCK = /<(script|style)\b[\s\S]*?<\/\1>/g;
const EACH_OPEN = /\{#each\b/g;
const EACH_CLOSE = /\{\/each\}/g;
const MAP_CALL = /\.map\(/g;

export const hiddenOut = (text: string) =>
  text.replace(HIDDEN_BLOCK, (block) => block.replace(/[^\n]/g, " "));

export function spanOf(text: string, start: number): Span | null {
  const name = text.slice(start).match(TAG_AT)?.[1];
  const openEnd = name ? openTagEnd(text, start) : -1;
  if (!name || openEnd < 0) {
    return null;
  }
  if (text[openEnd - 1] === "/") {
    return { start, end: openEnd + 1 };
  }
  const same = new RegExp(`<(/?)${name.replace(/[.]/g, "\\.")}(?=[\\s/>])`, "g");
  same.lastIndex = openEnd + 1;
  let depth = 1;
  for (let m = same.exec(text); m; m = same.exec(text)) {
    const tagEnd = openTagEnd(text, m.index);
    const selfClosing = !m[1] && text[tagEnd - 1] === "/";
    depth += m[1] ? -1 : selfClosing ? 0 : 1;
    if (depth === 0) {
      return { start, end: tagEnd + 1 };
    }
  }
  return null;
}

export function parentOf(text: string, start: number): number {
  const stack: number[] = [];
  TAG.lastIndex = 0;
  for (let m = TAG.exec(text); m && m.index < start; m = TAG.exec(text)) {
    if (m[1]) {
      stack.pop();
      continue;
    }
    const end = openTagEnd(text, m.index);
    if (end > 0 && text[end - 1] !== "/") {
      stack.push(m.index);
    }
  }
  return stack.at(-1) ?? -1;
}

const unclosedMap = (between: string) =>
  [...between.matchAll(MAP_CALL)].some((call) => {
    const rest = between.slice(call.index + call[0].length);
    return [...rest].reduce((depth, ch) => depth + (ch === "(" ? 1 : ch === ")" ? -1 : 0), 1) > 0;
  });

export function repeated(text: string, parent: number, start: number): string | null {
  const between = text.slice(parent, start);
  const opened = (between.match(EACH_OPEN)?.length ?? 0) - (between.match(EACH_CLOSE)?.length ?? 0);
  if (opened > 0) {
    return "the element is rendered by an {#each} block: reorder the data instead, or use CSS order";
  }
  return unclosedMap(between)
    ? "the element is rendered by .map(): reorder the data instead, or use CSS order"
    : null;
}

export function lineSpan(text: string, span: Span): Span {
  const lineStart = text.lastIndexOf("\n", span.start - 1) + 1;
  const lineEnd = text.indexOf("\n", span.end);
  const whole =
    !text.slice(lineStart, span.start).trim() &&
    !text.slice(span.end, lineEnd < 0 ? text.length : lineEnd).trim();
  return whole ? { start: lineStart, end: lineEnd < 0 ? text.length : lineEnd + 1 } : span;
}

function findEnclosingExpression(
  text: string,
  parent: number,
  span: Span,
): { readonly exprStart: number; readonly exprEnd: number } | null {
  const rangeStart = parent >= 0 ? openTagEnd(text, parent) + 1 : 0;
  const braceStack: number[] = [];
  let quote: string | null = null;
  for (let i = rangeStart; i < span.start; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === "\\") {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
    } else if (ch === "{") {
      braceStack.push(i);
    } else if (ch === "}") {
      braceStack.pop();
    }
  }
  const exprStart = braceStack[0];
  if (exprStart === undefined) return null;

  let depth = 0;
  quote = null;
  for (let i = exprStart; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === "\\") {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return { exprStart, exprEnd: i };
      }
    }
  }
  return null;
}

type ResolvedSpan =
  | { readonly ok: true; readonly span: Span }
  | { readonly ok: false; readonly reason: string };

export function resolveMovableSpan(text: string, parent: number, span: Span): ResolvedSpan {
  const expr = findEnclosingExpression(text, parent, span);
  if (!expr) {
    return { ok: true, span };
  }
  let before = text.slice(expr.exprStart + 1, span.start).trim();
  let after = text.slice(span.end, expr.exprEnd).trim();
  while (before.endsWith("(") && after.startsWith(")")) {
    before = before.slice(0, -1).trim();
    after = after.slice(1).trim();
  }
  if (after === "" && /(?:&&|\|\||\?\?)$/.test(before)) {
    return { ok: true, span: { start: expr.exprStart, end: expr.exprEnd + 1 } };
  }
  return {
    ok: false,
    reason:
      "Element is inside a conditional expression: style freely here, or ask AI to change structure",
  };
}

export async function moveNode(
  read: ReadFile,
  from: LiveAt,
  to: LiveAt,
  place: Place,
): Promise<TextWritten> {
  const source = await read(from.file);
  if (source === null || from.file !== to.file) {
    return { ok: false, reason: "both elements must be in the same file" };
  }

  const text = hiddenOut(source);
  const rawMoving = spanOf(text, offsetOf(text, from));
  const rawTarget = spanOf(text, offsetOf(text, to));
  if (!rawMoving || !rawTarget) {
    return { ok: false, reason: `${from.file}: the elements are not where the page says` };
  }

  const parent = parentOf(text, rawMoving.start);
  if (parent !== parentOf(text, rawTarget.start)) {
    return { ok: false, reason: "only siblings in the same parent can be reordered" };
  }
  const why = repeated(text, parent, rawMoving.start) ?? repeated(text, parent, rawTarget.start);
  if (why) {
    return { ok: false, reason: why, at: from };
  }

  const moving = resolveMovableSpan(text, parent, rawMoving);
  if (!moving.ok) {
    return { ok: false, reason: moving.reason, at: from };
  }
  const target = resolveMovableSpan(text, parent, rawTarget);
  if (!target.ok) {
    return { ok: false, reason: target.reason, at: to };
  }

  const cut = lineSpan(source, moving.span);
  const piece = source.slice(cut.start, cut.end);
  const without = source.slice(0, cut.start) + source.slice(cut.end);
  const shift = (offset: number) => (offset > cut.start ? offset - (cut.end - cut.start) : offset);
  const anchor = lineSpan(source, target.span);
  const insertAt = shift(place === Place.Before ? anchor.start : anchor.end);
  const after = without.slice(0, insertAt) + piece + without.slice(insertAt);
  return { ok: true, change: { path: from.file, before: source, after } };
}

function collectDirectSiblings(text: string, parent: number): Span[] {
  const rangeStart = parent >= 0 ? openTagEnd(text, parent) + 1 : 0;
  const parentSpan = parent >= 0 ? spanOf(text, parent) : null;
  const rangeEnd = parentSpan ? parentSpan.end : text.length;

  const siblings: Span[] = [];
  const scan = new RegExp(TAG.source, "g");
  scan.lastIndex = rangeStart;
  for (let m = scan.exec(text); m && m.index < rangeEnd; m = scan.exec(text)) {
    if (m[1]) continue;
    const child = spanOf(text, m.index);
    if (!child) continue;
    if (parentOf(text, child.start) === parent) {
      siblings.push(child);
      scan.lastIndex = child.end;
    }
  }
  return siblings;
}

export async function reorderSibling(
  read: ReadFile,
  at: LiveAt,
  direction: "up" | "down",
): Promise<TextWritten> {
  const source = await read(at.file);
  if (source === null) {
    return { ok: false, reason: `${at.file}: cannot read the file` };
  }

  const text = hiddenOut(source);
  const rawMoving = spanOf(text, offsetOf(text, at));
  if (!rawMoving) {
    return { ok: false, reason: `${at.file}: the element is not where the page says` };
  }

  const parent = parentOf(text, rawMoving.start);
  const why = repeated(text, parent, rawMoving.start);
  if (why) {
    return { ok: false, reason: why, at };
  }

  const siblings = collectDirectSiblings(text, parent);
  const idx = siblings.findIndex((s) => s.start === rawMoving.start);
  const targetIdx = direction === "up" ? idx - 1 : idx + 1;
  const rawTarget = targetIdx >= 0 && targetIdx < siblings.length ? siblings[targetIdx] : undefined;
  if (idx < 0 || !rawTarget) {
    return {
      ok: false,
      reason:
        direction === "up"
          ? "Element is already first among siblings"
          : "Element is already last among siblings",
    };
  }

  const targetWhy = repeated(text, parent, rawTarget.start);
  if (targetWhy) {
    return { ok: false, reason: targetWhy, at };
  }

  const moving = resolveMovableSpan(text, parent, rawMoving);
  if (!moving.ok) {
    return { ok: false, reason: moving.reason, at };
  }
  const target = resolveMovableSpan(text, parent, rawTarget);
  if (!target.ok) {
    return { ok: false, reason: target.reason, at };
  }

  const cut = lineSpan(source, moving.span);
  const piece = source.slice(cut.start, cut.end);
  const without = source.slice(0, cut.start) + source.slice(cut.end);
  const shift = (offset: number) => (offset > cut.start ? offset - (cut.end - cut.start) : offset);
  const anchor = lineSpan(source, target.span);
  const insertAt = shift(direction === "up" ? anchor.start : anchor.end);
  const after = without.slice(0, insertAt) + piece + without.slice(insertAt);
  return { ok: true, change: { path: at.file, before: source, after } };
}

export async function reorderSiblingToIndex(
  read: ReadFile,
  at: LiveAt,
  toIndex: number,
  fromIndex?: number,
): Promise<TextWritten> {
  const source = await read(at.file);
  if (source === null) {
    return { ok: false, reason: `${at.file}: cannot read the file` };
  }

  const text = hiddenOut(source);
  const rawMoving = spanOf(text, offsetOf(text, at));
  if (!rawMoving) {
    return { ok: false, reason: `${at.file}: the element is not where the page says` };
  }

  const parent = parentOf(text, rawMoving.start);
  const why = repeated(text, parent, rawMoving.start);
  if (why) {
    return { ok: false, reason: why, at };
  }

  const siblings = collectDirectSiblings(text, parent);
  const idx = siblings.findIndex((s) => s.start === rawMoving.start);
  if (idx < 0) {
    return { ok: false, reason: `${at.file}: could not locate sibling list` };
  }

  const resolvedToIdx =
    fromIndex !== undefined && idx !== fromIndex ? idx + (toIndex - fromIndex) : toIndex;

  if (resolvedToIdx < 0 || resolvedToIdx >= siblings.length) {
    const parentSpan = parent >= 0 ? spanOf(text, parent) : null;
    const parentBody =
      parent >= 0 && parentSpan ? text.slice(openTagEnd(text, parent) + 1, parentSpan.end) : "";
    if (MAP_CALL.test(parentBody) || EACH_OPEN.test(parentBody)) {
      return {
        ok: false,
        reason: "the element is rendered by .map(): reorder the data instead, or use CSS order",
        at,
      };
    }
    return { ok: false, reason: "Target sibling index is out of range" };
  }

  if (resolvedToIdx === idx) {
    return { ok: false, reason: "Element is already at that position" };
  }

  const rawTarget = siblings[resolvedToIdx]!;
  const targetWhy = repeated(text, parent, rawTarget.start);
  if (targetWhy) {
    return { ok: false, reason: targetWhy, at };
  }

  const moving = resolveMovableSpan(text, parent, rawMoving);
  if (!moving.ok) {
    return { ok: false, reason: moving.reason, at };
  }
  const target = resolveMovableSpan(text, parent, rawTarget);
  if (!target.ok) {
    return { ok: false, reason: target.reason, at };
  }

  const cut = lineSpan(source, moving.span);
  const piece = source.slice(cut.start, cut.end);
  const without = source.slice(0, cut.start) + source.slice(cut.end);
  const shift = (offset: number) => (offset > cut.start ? offset - (cut.end - cut.start) : offset);
  const anchor = lineSpan(source, target.span);
  const insertAt = shift(resolvedToIdx < idx ? anchor.start : anchor.end);
  const after = without.slice(0, insertAt) + piece + without.slice(insertAt);
  return { ok: true, change: { path: at.file, before: source, after } };
}

function indentMultiline(raw: string, indent: string): string {
  return raw
    .trim()
    .split("\n")
    .map((line) => `${indent}${line}`)
    .join("\n");
}

export async function insertSnippetAt(
  read: ReadFile,
  at: LiveAt,
  snippet: string,
  place: Place = Place.After,
): Promise<TextWritten> {
  const source = await read(at.file);
  if (source === null) {
    return { ok: false, reason: `${at.file}: cannot read the file` };
  }

  const text = hiddenOut(source);
  const rawTarget = spanOf(text, offsetOf(text, at));
  if (!rawTarget) {
    return { ok: false, reason: `${at.file}: target element is not where the page says` };
  }

  const parent = parentOf(text, rawTarget.start);
  const why = parent >= 0 ? repeated(text, parent, rawTarget.start) : null;
  if (why) {
    return { ok: false, reason: why, at };
  }

  const lineStart = source.lastIndexOf("\n", rawTarget.start - 1) + 1;
  const baseIndent = source.slice(lineStart, rawTarget.start).match(/^[ \t]*/)?.[0] ?? "";

  if (place === Place.Inside) {
    const openEnd = openTagEnd(text, rawTarget.start);
    const selfClosing = openEnd >= 0 && text[openEnd - 1] === "/";
    if (openEnd >= 0 && !selfClosing) {
      const closeIdx = text.lastIndexOf("</", rawTarget.end - 1);
      if (closeIdx > openEnd) {
        const childIndent = `${baseIndent}  `;
        const formatted = indentMultiline(snippet, childIndent);
        const closeLineStart = source.lastIndexOf("\n", closeIdx - 1) + 1;
        const insertAt =
          source.slice(closeLineStart, closeIdx).trim() === "" ? closeLineStart : closeIdx;
        const piece =
          insertAt === closeLineStart ? `${formatted}\n` : `\n${formatted}\n${baseIndent}`;
        const after = source.slice(0, insertAt) + piece + source.slice(insertAt);
        return { ok: true, change: { path: at.file, before: source, after } };
      }
    }
  }

  const target =
    parent >= 0
      ? resolveMovableSpan(text, parent, rawTarget)
      : { ok: true as const, span: rawTarget };
  if (!target.ok) {
    return { ok: false, reason: target.reason, at };
  }

  const anchor = lineSpan(source, target.span);
  const formatted = indentMultiline(snippet, baseIndent);
  if (place === Place.Before) {
    const piece = `${formatted}\n`;
    const after = source.slice(0, anchor.start) + piece + source.slice(anchor.start);
    return { ok: true, change: { path: at.file, before: source, after } };
  }

  const endsWithNewline = anchor.end > 0 && source[anchor.end - 1] === "\n";
  const piece = endsWithNewline ? `${formatted}\n` : `\n${formatted}`;
  const after = source.slice(0, anchor.end) + piece + source.slice(anchor.end);
  return { ok: true, change: { path: at.file, before: source, after } };
}
