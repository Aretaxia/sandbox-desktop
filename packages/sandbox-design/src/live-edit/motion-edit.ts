import type { FileChange, ReadFile } from './files';
import { offsetOf } from './class-patch';
import { blocksOf, declsOf, entriesOf, isEasing, isTime, maskComments, offsetHead, offsetsOf, parseTime, stylesOf, walkKeyframes, walkRules, wordsOf, type Block, type Decl } from './motion-css';
import { UseKind, type AnimationUse, type TailwindUse, type TransitionUse, type Use } from './motion-model';
import { animateClass, easeClass, parseAnimation, speedClass, tagsOf } from './motion-tailwind';

export enum MotionOp {
  Keyframe = 'keyframe',
  MoveStop = 'move-stop',
  Timing = 'timing'
}

export enum TimingField {
  Duration = 'duration',
  Delay = 'delay',
  Easing = 'easing'
}

export enum TimingTarget {
  Animation = 'animation',
  Transition = 'transition'
}

export type MotionEdit =
  | { op: MotionOp.Keyframe; name: string; file: string; offset: number; prop: string; value: string }
  | { op: MotionOp.MoveStop; name: string; file: string; from: number; to: number }
  | { op: MotionOp.Timing; use: Use; field: TimingField; value: string; target?: TimingTarget };

export type MotionPlanned = { ok: true; changes: FileChange[] } | { ok: false; reason: string };

type Splice = { start: number; end: number; insert: string };

const INDENT = '  ';
const ZERO_TIME = '0s';

const refuse = (reason: string): MotionPlanned => ({ ok: false, reason });

const applied = (text: string, splices: Splice[]) => [...splices].sort((a, b) => b.start - a.start).reduce((t, s) => t.slice(0, s.start) + s.insert + t.slice(s.end), text);

const lineIndent = (text: string, at: number) => {
  const before = text.slice(text.lastIndexOf('\n', at - 1) + 1, at);

  return /^\s*$/.test(before) ? before : INDENT;
};

function headRange(masked: string, block: Block): { start: number; end: number } {
  const raw = masked.slice(block.headStart, block.open);
  const start = block.headStart + (raw.length - raw.trimStart().length);

  return { start, end: start + block.head.length };
}

function declSplice(css: string, body: Block, decls: Decl[], prop: string, value: string): Splice | null {
  const existing = decls.find((d) => d.prop === prop);
  if (existing && value) {
    return { start: existing.valueStart, end: existing.valueStart + existing.value.length, insert: value };
  }
  if (existing) {
    const end = css[existing.end] === ';' ? existing.end + 1 : existing.end;
    const lineStart = css.lastIndexOf('\n', existing.start) + 1;
    const alone = /^\s*$/.test(css.slice(lineStart, existing.start)) && /^[ \t]*\n/.test(css.slice(end));
    const lineEnd = css.indexOf('\n', end);

    return alone ? { start: lineStart, end: lineEnd + 1, insert: '' } : { start: existing.start, end, insert: '' };
  }
  if (!value) {
    return null;
  }

  const last = decls[decls.length - 1];
  const multiline = css.slice(body.open, body.close).includes('\n');
  if (!last) {
    return multiline ? { start: body.open + 1, end: body.open + 1, insert: `\n${lineIndent(css, body.close)}${INDENT}${prop}: ${value};` } : { start: body.open + 1, end: body.close, insert: ` ${prop}: ${value}; ` };
  }
  const after = css[last.end] === ';' ? last.end + 1 : last.end;
  const terminator = css[last.end] === ';' ? '' : ';';
  const insert = multiline ? `${terminator}\n${lineIndent(css, last.start)}${prop}: ${value};` : `${terminator} ${prop}: ${value};`;

  return { start: after, end: after, insert };
}

type Located = { segmentStart: number; css: string; masked: string };

async function segmentsOf(read: ReadFile, file: string): Promise<{ text: string; segments: Located[] } | null> {
  const text = await read(file);
  if (text === null) {
    return null;
  }

  return { text, segments: stylesOf(file, text).map((s) => ({ segmentStart: s.start, css: s.text, masked: maskComments(s.text) })) };
}

const spliced = (text: string, at: Located, splices: Splice[]) => text.slice(0, at.segmentStart) + applied(at.css, splices) + text.slice(at.segmentStart + at.css.length);

const changeOf = (file: string, before: string, after: string): MotionPlanned => ({ ok: true, changes: [{ path: file, before, after }] });

function keyframesOf(at: Located, name: string): Block | null {
  let found: Block | null = null;
  walkKeyframes(at.masked, (block, n) => {
    found = found ?? (n === name ? block : null);
  });

  return found;
}

async function planKeyframe(read: ReadFile, edit: Extract<MotionEdit, { op: MotionOp.Keyframe }>): Promise<MotionPlanned> {
  const home = await segmentsOf(read, edit.file);
  const at = home?.segments.find((s) => keyframesOf(s, edit.name));
  if (!home || !at) {
    return refuse(`${edit.file || 'built-in'}: @keyframes ${edit.name} is not in a file Feega can write`);
  }

  const rule = keyframesOf(at, edit.name)!;
  const stops = blocksOf(at.masked, rule.open + 1, rule.close);
  const stop = stops.find((b) => offsetsOf(b.head).includes(edit.offset));
  if (stop) {
    const splice = declSplice(at.css, stop, declsOf(at.masked, stop.open + 1, stop.close), edit.prop, edit.value);

    return changeOf(edit.file, home.text, spliced(home.text, at, splice ? [splice] : []));
  }
  if (!edit.value) {
    return changeOf(edit.file, home.text, home.text);
  }

  const next = stops.find((b) => Math.min(...offsetsOf(b.head)) > edit.offset);
  const position = next ? headRange(at.masked, next).start : rule.close;
  const indent = next ? lineIndent(at.css, position) : INDENT;
  const text = `${offsetHead(edit.offset)} { ${edit.prop}: ${edit.value}; }`;
  const insert = next ? `${text}\n${indent}` : `${INDENT}${text}\n`;

  return changeOf(edit.file, home.text, spliced(home.text, at, [{ start: position, end: position, insert }]));
}

async function planMove(read: ReadFile, edit: Extract<MotionEdit, { op: MotionOp.MoveStop }>): Promise<MotionPlanned> {
  const home = await segmentsOf(read, edit.file);
  const at = home?.segments.find((s) => keyframesOf(s, edit.name));
  if (!home || !at) {
    return refuse(`${edit.file || 'built-in'}: @keyframes ${edit.name} is not in a file Feega can write`);
  }

  const rule = keyframesOf(at, edit.name)!;
  const stop = blocksOf(at.masked, rule.open + 1, rule.close).find((b) => offsetsOf(b.head).includes(edit.from));
  if (!stop) {
    return refuse(`${edit.name}: no stop at ${offsetHead(edit.from)}`);
  }

  const range = headRange(at.masked, stop);
  const head = stop.head.split(',').map((h) => (offsetsOf(h)[0] === edit.from ? offsetHead(edit.to) : h.trim())).join(', ');

  return changeOf(edit.file, home.text, spliced(home.text, at, [{ start: range.start, end: range.end, insert: head }]));
}

function wordsWith(words: string[], field: TimingField, value: string): string[] {
  const times = words.flatMap((w, i) => (isTime(w) ? [i] : []));
  const easing = words.findIndex(isEasing);
  const out = [...words];

  if (field === TimingField.Duration) {
    return times.length ? (out.splice(times[0], 1, value), out) : [...out.slice(0, 1), value, ...out.slice(1)];
  }
  if (field === TimingField.Delay) {
    if (times.length > 1) {
      out.splice(times[1], 1, value);

      return out;
    }
    if (!times.length) {
      return [...out.slice(0, 1), ZERO_TIME, value, ...out.slice(1)];
    }
    const at = Math.max(times[0], easing) + 1;

    return [...out.slice(0, at), value, ...out.slice(at)];
  }
  if (easing >= 0) {
    out.splice(easing, 1, value);

    return out;
  }
  const at = (times[0] ?? 0) + 1;

  return [...out.slice(0, at), value, ...out.slice(at)];
}

type CssUse = AnimationUse | TransitionUse;

const SHORTHAND: Record<UseKind.Animation | UseKind.Transition, { prop: string; owns: (use: CssUse, entry: string) => boolean; longhand: Record<TimingField, string>; named: (use: CssUse, decls: Decl[]) => boolean }> = {
  [UseKind.Animation]: {
    prop: 'animation',
    owns: (use, entry) => parseAnimation(entry)?.name === (use as AnimationUse).name,
    longhand: { [TimingField.Duration]: 'animation-duration', [TimingField.Delay]: 'animation-delay', [TimingField.Easing]: 'animation-timing-function' },
    named: (use, decls) => decls.some((d) => d.prop === 'animation-name' && d.value === (use as AnimationUse).name)
  },
  [UseKind.Transition]: {
    prop: 'transition',
    owns: (use, entry) => wordsOf(entry).find((w) => !isTime(w) && !isEasing(w)) === (use as TransitionUse).property,
    longhand: { [TimingField.Duration]: 'transition-duration', [TimingField.Delay]: 'transition-delay', [TimingField.Easing]: 'transition-timing-function' },
    named: (use, decls) => decls.some((d) => d.prop === 'transition-property' && entriesOf(d.value).includes((use as TransitionUse).property))
  }
};

async function planCssTiming(read: ReadFile, use: CssUse, field: TimingField, value: string): Promise<MotionPlanned> {
  const home = await segmentsOf(read, use.file);
  if (!home) {
    return refuse(`${use.file}: cannot read the file`);
  }

  const kind = SHORTHAND[use.kind];
  for (const at of home.segments) {
    let planned: MotionPlanned | null = null;
    walkRules(at.masked, (rule) => {
      if (planned || rule.head !== use.selector) {
        return;
      }
      const decls = declsOf(at.masked, rule.open + 1, rule.close);
      const shorthand = decls.find((d) => d.prop === kind.prop && entriesOf(d.value).some((e) => kind.owns(use, e)));
      if (shorthand) {
        const entries = entriesOf(shorthand.value);
        const written = entries.map((e) => (kind.owns(use, e) ? wordsWith(wordsOf(e), field, value).join(' ') : e)).join(', ');
        planned = changeOf(use.file, home.text, spliced(home.text, at, [{ start: shorthand.valueStart, end: shorthand.valueStart + shorthand.value.length, insert: written }]));

        return;
      }
      if (kind.named(use, decls)) {
        const splice = declSplice(at.css, rule, decls, kind.longhand[field], value);
        planned = changeOf(use.file, home.text, spliced(home.text, at, splice ? [splice] : []));
      }
    });
    if (planned) {
      return planned;
    }
  }

  return refuse(`${use.file}: no rule ${use.selector} sets this ${use.kind}`);
}

const TAILWIND_FAMILY: Record<TimingField, RegExp> = {
  [TimingField.Duration]: /^duration-/,
  [TimingField.Delay]: /^delay-/,
  [TimingField.Easing]: /^ease-/
};

const TAILWIND_CLASS: Record<TimingField, (value: string) => string> = {
  [TimingField.Duration]: (value) => speedClass('duration', parseTime(value)),
  [TimingField.Delay]: (value) => speedClass('delay', parseTime(value)),
  [TimingField.Easing]: easeClass
};

function classesWith(classes: string, family: RegExp, next: string): string {
  const parts = classes.split(/(\s+)/);
  const index = parts.findIndex((p) => family.test(p));
  if (index < 0) {
    return `${classes} ${next}`;
  }
  parts[index] = next;

  return parts.join('');
}

async function planTailwindTiming(read: ReadFile, use: TailwindUse, field: TimingField, value: string, target?: TimingTarget): Promise<MotionPlanned> {
  const text = await read(use.file);
  const tag = text === null ? undefined : tagsOf(text).find((t) => t.line === use.line && t.col === use.col);
  if (text === null || !tag || offsetOf(text, use) !== tag.start) {
    return refuse(`${use.file}:${use.line}: the element is not where the page says`);
  }

  const aimed = target ?? (use.animation ? TimingTarget.Animation : TimingTarget.Transition);
  const classes = tag.classes;
  const rewritten =
    aimed === TimingTarget.Animation && use.animation
      ? classesWith(classes, /^animate-/, animateClass({ ...use.animation, timing: { ...use.animation.timing, [field]: field === TimingField.Easing ? value : parseTime(value) } }))
      : classesWith(classes, TAILWIND_FAMILY[field], TAILWIND_CLASS[field](value));

  return changeOf(use.file, text, text.slice(0, tag.classStart) + rewritten + text.slice(tag.classStart + classes.length));
}

async function planTiming(read: ReadFile, edit: Extract<MotionEdit, { op: MotionOp.Timing }>): Promise<MotionPlanned> {
  const { use, field, value, target } = edit;

  return use.kind === UseKind.Tailwind ? planTailwindTiming(read, use, field, value, target) : planCssTiming(read, use, field, value);
}

const PLANNERS: { [K in MotionOp]: (read: ReadFile, edit: Extract<MotionEdit, { op: K }>) => Promise<MotionPlanned> } = {
  [MotionOp.Keyframe]: planKeyframe,
  [MotionOp.MoveStop]: planMove,
  [MotionOp.Timing]: planTiming
};

export const planMotion = (read: ReadFile, edit: MotionEdit): Promise<MotionPlanned> => (PLANNERS[edit.op] as (read: ReadFile, edit: MotionEdit) => Promise<MotionPlanned>)(read, edit);
