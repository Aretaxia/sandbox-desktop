import { openTagEnd } from './class-patch';
import { entriesOf, isEasing, isTime, parseTime, wordsOf } from './motion-css';
import { DEFAULT_EASING, type Keyframes, type TailwindAnimation, type Timing } from './motion-model';

export type Tag = { start: number; end: number; line: number; col: number; classes: string; classStart: number };

const TAG_START = /<([a-zA-Z][\w.-]*)/g;
const CLASS_ATTR = /\s(?:class|className)=(?:"([^"{}]*)"|\{"([^"{}]*)"\})/;
const ANIMATION_KEYWORDS = new Set(['infinite', 'normal', 'reverse', 'alternate', 'alternate-reverse', 'none', 'forwards', 'backwards', 'both', 'running', 'paused']);
const ARBITRARY = /^(animate|duration|delay|ease)-\[(.+)\]$/;
const DEFAULT_TRANSITION: Timing = { duration: 150, delay: 0, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' };
const SPEEDS = [0, 75, 100, 150, 200, 300, 500, 700, 1000];
const EASE_TOKENS: Record<string, string> = { linear: 'linear', in: 'ease-in', out: 'ease-out', 'in-out': 'ease-in-out' };

export const TAILWIND_ANIMATIONS: Record<string, string> = {
  spin: 'spin 1s linear infinite',
  ping: 'ping 1s cubic-bezier(0, 0, 0.2, 1) infinite',
  pulse: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite',
  bounce: 'bounce 1s infinite'
};

const builtin = (name: string, stops: Keyframes['stops']): Keyframes => ({ name, file: '', stops, builtin: true });

export const TAILWIND_KEYFRAMES: Keyframes[] = [
  builtin('spin', [{ offset: 1, decls: { transform: 'rotate(360deg)' } }]),
  builtin('ping', [{ offset: 0.75, decls: { transform: 'scale(2)', opacity: '0' } }, { offset: 1, decls: { transform: 'scale(2)', opacity: '0' } }]),
  builtin('pulse', [{ offset: 0.5, decls: { opacity: '0.5' } }]),
  builtin('bounce', [{ offset: 0, decls: { transform: 'translateY(-25%)' } }, { offset: 0.5, decls: { transform: 'none' } }, { offset: 1, decls: { transform: 'translateY(-25%)' } }])
];

export const underscored = (value: string) => value.replace(/_/g, ' ');

export function parseAnimation(value: string): TailwindAnimation | null {
  const words = wordsOf(entriesOf(value)[0]);
  const name = words.find((w) => !isTime(w) && !isEasing(w) && !ANIMATION_KEYWORDS.has(w) && !/^\d+$/.test(w));
  if (!name) {
    return null;
  }
  const times = words.filter(isTime);
  const iterations = words.find((w) => w === 'infinite' || /^\d+$/.test(w)) ?? '1';

  return { name, iterations, timing: { duration: parseTime(times[0] ?? ''), delay: parseTime(times[1] ?? ''), easing: words.find(isEasing) ?? DEFAULT_EASING } };
}

export function tagsOf(text: string): Tag[] {
  const tags: Tag[] = [];
  const lines = text.split('\n');
  const lineStarts = lines.reduce<number[]>((all, l, i) => (all.push(i === 0 ? 0 : all[i - 1] + lines[i - 1].length + 1), all), []);

  for (const m of text.matchAll(TAG_START)) {
    const start = m.index!;
    const end = openTagEnd(text, start);
    if (end < 0) {
      continue;
    }
    const open = text.slice(start, end + 1);
    const attr = CLASS_ATTR.exec(open);
    if (!attr) {
      continue;
    }
    const classes = attr[1] ?? attr[2];
    const line = lineStarts.filter((s) => s <= start).length;
    tags.push({ start, end, line, col: start - lineStarts[line - 1] + 1, classes, classStart: start + attr.index + attr[0].indexOf(classes) });
  }

  return tags;
}

const speedOf = (family: string, tokens: string[]): number | null => {
  const found = tokens.find((t) => t.startsWith(`${family}-`));
  if (!found) {
    return null;
  }
  const arbitrary = ARBITRARY.exec(found);

  return arbitrary ? parseTime(arbitrary[2]) : Number(found.slice(family.length + 1));
};

const easeOf = (tokens: string[]): string | null => {
  const found = tokens.find((t) => t.startsWith('ease-'));
  const arbitrary = found ? ARBITRARY.exec(found) : null;

  return arbitrary ? underscored(arbitrary[2]) : (found ? (EASE_TOKENS[found.slice('ease-'.length)] ?? null) : null);
};

export function transitionOf(tokens: string[]): Timing | null {
  const timed = tokens.some((t) => /^(duration|delay|ease)-/.test(t));
  if (!tokens.some((t) => t === 'transition' || t.startsWith('transition-')) && !timed) {
    return null;
  }

  return { duration: speedOf('duration', tokens) ?? DEFAULT_TRANSITION.duration, delay: speedOf('delay', tokens) ?? DEFAULT_TRANSITION.delay, easing: easeOf(tokens) ?? DEFAULT_TRANSITION.easing };
}

export function animationOf(tokens: string[], theme: Record<string, string>): TailwindAnimation | null {
  const token = tokens.find((t) => t.startsWith('animate-'));
  if (!token) {
    return null;
  }
  const arbitrary = ARBITRARY.exec(token);

  return parseAnimation(arbitrary ? underscored(arbitrary[2]) : (theme[token.slice('animate-'.length)] ?? ''));
}

export const speedClass = (family: 'duration' | 'delay', ms: number) => (SPEEDS.includes(ms) ? `${family}-${ms}` : `${family}-[${ms}ms]`);

const EASE_CLASSES = Object.fromEntries(Object.entries(EASE_TOKENS).map(([token, easing]) => [easing, `ease-${token}`]));

export const easeClass = (easing: string) => EASE_CLASSES[easing] ?? `ease-[${easing.replace(/\s+/g, '_')}]`;

export const animateClass = (a: TailwindAnimation) => `animate-[${[a.name, `${a.timing.duration}ms`, a.timing.easing, a.timing.delay ? `${a.timing.delay}ms` : '', a.iterations === '1' ? '' : a.iterations].filter(Boolean).join(' ').replace(/\s+/g, '_')}]`;
