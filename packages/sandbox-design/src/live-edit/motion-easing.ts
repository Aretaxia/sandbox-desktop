export enum EasingKind {
  Keyword = 'keyword',
  Bezier = 'bezier',
  Steps = 'steps',
  Linear = 'linear'
}

export type Keyword = 'linear' | 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out';

export type Jump = 'jump-start' | 'jump-end' | 'jump-none' | 'jump-both';

export type LinearPoint = { value: number; at?: number };

export type Easing =
  | { kind: EasingKind.Keyword; name: Keyword }
  | { kind: EasingKind.Bezier; x1: number; y1: number; x2: number; y2: number }
  | { kind: EasingKind.Steps; count: number; jump: Jump }
  | { kind: EasingKind.Linear; points: LinearPoint[] };

export type Bezier = { x1: number; y1: number; x2: number; y2: number };

const KEYWORDS: Record<Keyword, Bezier | null> = {
  linear: null,
  ease: { x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 },
  'ease-in': { x1: 0.42, y1: 0, x2: 1, y2: 1 },
  'ease-out': { x1: 0, y1: 0, x2: 0.58, y2: 1 },
  'ease-in-out': { x1: 0.42, y1: 0, x2: 0.58, y2: 1 }
};

const JUMPS = new Set<string>(['jump-start', 'jump-end', 'jump-none', 'jump-both']);
const DECIMALS = 1000;
const PERCENT = 100;
const SOLVE_STEPS = 40;
const SPRING_SAMPLES = 24;
const SPRING_DECAY = 7;
const SPRING_FREQUENCY = 9;
const BEZIER_CALL = /^cubic-bezier\(([^)]*)\)$/;
const STEPS_CALL = /^steps\(([^)]*)\)$/;
const LINEAR_CALL = /^linear\(([^)]*)\)$/;

const num = (value: number) => String(Math.round(value * DECIMALS) / DECIMALS);

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export const withBezier = (b: Bezier): Easing => ({ kind: EasingKind.Bezier, x1: clamp01(b.x1), y1: b.y1, x2: clamp01(b.x2), y2: b.y2 });

export const keywordEasing = (name: Keyword): Easing => ({ kind: EasingKind.Keyword, name });

const numbers = (text: string) => text.split(',').map((p) => Number(p.trim()));

export function parseEasing(text: string): Easing | null {
  const value = text.trim();
  if (value in KEYWORDS) {
    return keywordEasing(value as Keyword);
  }

  const bezier = BEZIER_CALL.exec(value);
  if (bezier) {
    const [x1, y1, x2, y2] = numbers(bezier[1]);
    const parts = numbers(bezier[1]);

    return parts.length === 4 && parts.every(Number.isFinite) ? { kind: EasingKind.Bezier, x1, y1, x2, y2 } : null;
  }

  const steps = STEPS_CALL.exec(value);
  if (steps) {
    const [count, jump = 'jump-end'] = steps[1].split(',').map((p) => p.trim());

    return Number.isInteger(Number(count)) && Number(count) > 0 && JUMPS.has(jump) ? { kind: EasingKind.Steps, count: Number(count), jump: jump as Jump } : null;
  }

  const linear = LINEAR_CALL.exec(value);
  if (linear) {
    const points = linear[1].split(',').map((p) => p.trim().split(/\s+/));
    const parsed = points.map(([v, at]) => ({ value: Number(v), at: at === undefined ? undefined : parseFloat(at) / PERCENT }));

    return parsed.length >= 2 && parsed.every((p) => Number.isFinite(p.value) && (p.at === undefined || Number.isFinite(p.at))) ? { kind: EasingKind.Linear, points: parsed } : null;
  }

  return null;
}

export function serializeEasing(easing: Easing): string {
  if (easing.kind === EasingKind.Keyword) {
    return easing.name;
  }
  if (easing.kind === EasingKind.Bezier) {
    return `cubic-bezier(${[easing.x1, easing.y1, easing.x2, easing.y2].map(num).join(', ')})`;
  }
  if (easing.kind === EasingKind.Steps) {
    return easing.jump === 'jump-end' ? `steps(${easing.count})` : `steps(${easing.count}, ${easing.jump})`;
  }

  return `linear(${easing.points.map((p) => (p.at === undefined ? num(p.value) : `${num(p.value)} ${num(p.at * PERCENT)}%`)).join(', ')})`;
}

export function bezierOf(easing: Easing): Bezier | null {
  if (easing.kind === EasingKind.Bezier) {
    return easing;
  }

  return easing.kind === EasingKind.Keyword ? KEYWORDS[easing.name] : null;
}

function sampleBezier(b: Bezier, x: number): number {
  const at = (t: number, a: number, c: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * c + t * t * t;
  let low = 0;
  let high = 1;
  for (let i = 0; i < SOLVE_STEPS; i++) {
    const mid = (low + high) / 2;
    at(mid, b.x1, b.x2) < x ? (low = mid) : (high = mid);
  }

  return at((low + high) / 2, b.y1, b.y2);
}

function sampleSteps(easing: Extract<Easing, { kind: EasingKind.Steps }>, x: number): number {
  const { count, jump } = easing;
  if (jump === 'jump-start') {
    return Math.min(1, Math.ceil(x * count) / count);
  }
  if (jump === 'jump-none') {
    return Math.min(1, Math.floor(x * count) / Math.max(1, count - 1));
  }
  if (jump === 'jump-both') {
    return Math.min(1, (Math.floor(x * count) + 1) / (count + 1));
  }

  return Math.min(1, Math.floor(x * count) / count);
}

function positions(points: LinearPoint[]): number[] {
  const at = points.map((p, i) => p.at ?? (i === 0 ? 0 : i === points.length - 1 ? 1 : undefined));
  return at.map((value, i) => {
    if (value !== undefined) {
      return value;
    }
    const before = at.slice(0, i).reduceRight<number | undefined>((found, v, j) => found ?? (v === undefined ? undefined : j), undefined)!;
    const after = at.findIndex((v, j) => j > i && v !== undefined);

    return at[before]! + ((at[after]! - at[before]!) * (i - before)) / (after - before);
  });
}

function sampleLinear(points: LinearPoint[], x: number): number {
  const at = positions(points);
  const next = at.findIndex((p) => p >= x);
  if (next <= 0) {
    return points[Math.max(0, next)].value;
  }
  const span = at[next] - at[next - 1];

  return span === 0 ? points[next].value : points[next - 1].value + ((points[next].value - points[next - 1].value) * (x - at[next - 1])) / span;
}

export function sampleEasing(easing: Easing, x: number): number {
  if (easing.kind === EasingKind.Steps) {
    return sampleSteps(easing, x);
  }
  if (easing.kind === EasingKind.Linear) {
    return sampleLinear(easing.points, x);
  }

  const bezier = bezierOf(easing);

  return bezier ? sampleBezier(bezier, x) : x;
}

export function springEasing(): Easing {
  const points = Array.from({ length: SPRING_SAMPLES + 1 }, (_, i) => {
    const t = i / SPRING_SAMPLES;
    const value = i === SPRING_SAMPLES ? 1 : 1 - Math.exp(-SPRING_DECAY * t) * Math.cos(SPRING_FREQUENCY * t);

    return { value: Math.round(value * DECIMALS) / DECIMALS };
  });

  return { kind: EasingKind.Linear, points };
}

export type Preset = { id: string; label: string; easing: Easing };

export const EASING_PRESETS: Preset[] = [
  { id: 'linear', label: 'Linear', easing: keywordEasing('linear') },
  { id: 'ease', label: 'Ease', easing: keywordEasing('ease') },
  { id: 'ease-in', label: 'Ease in', easing: keywordEasing('ease-in') },
  { id: 'ease-out', label: 'Ease out', easing: keywordEasing('ease-out') },
  { id: 'ease-in-out', label: 'Ease in out', easing: keywordEasing('ease-in-out') },
  { id: 'expo-in-out', label: 'Expo in out', easing: withBezier({ x1: 0.87, y1: 0, x2: 0.13, y2: 1 }) },
  { id: 'back', label: 'Back', easing: withBezier({ x1: 0.34, y1: 1.56, x2: 0.64, y2: 1 }) },
  { id: 'steps', label: 'Steps', easing: { kind: EasingKind.Steps, count: 4, jump: 'jump-end' } },
  { id: 'spring', label: 'Spring', easing: springEasing() }
];

const CUSTOM_LABEL = 'Custom';
const DEFAULT_STEPS_LABEL = 4;

export function easingLabel(text: string): string {
  const parsed = parseEasing(text);
  if (!parsed) {
    return text;
  }

  const serialized = serializeEasing(parsed);
  const preset = EASING_PRESETS.find((p) => serializeEasing(p.easing) === serialized);
  if (preset) {
    return preset.label;
  }
  if (parsed.kind === EasingKind.Steps) {
    return parsed.count === DEFAULT_STEPS_LABEL ? 'Steps' : `Steps ${parsed.count}`;
  }

  return CUSTOM_LABEL;
}
