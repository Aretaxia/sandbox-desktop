import { describe, expect, it } from "vite-plus/test";
import { EASING_PRESETS, EasingKind, easingLabel, parseEasing, sampleEasing, serializeEasing, springEasing, withBezier } from './motion-easing';

const ROUND_TRIPS = [
  'linear',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'cubic-bezier(0.87, 0, 0.13, 1)',
  'cubic-bezier(0.34, 1.56, 0.64, 1)',
  'steps(4)',
  'steps(3, jump-start)',
  'linear(0, 0.5 25%, 1)'
];

describe('parseEasing and serializeEasing', () => {
  for (const text of ROUND_TRIPS) {
    it(`round trips ${text}`, () => {
      const parsed = parseEasing(text);

      expect(parsed).not.toBeNull();
      expect(serializeEasing(parsed!)).toBe(text);
    });
  }

  it('reads a cubic-bezier without spaces', () => {
    expect(parseEasing('cubic-bezier(0.2,0,0,1)')).toEqual({ kind: EasingKind.Bezier, x1: 0.2, y1: 0, x2: 0, y2: 1 });
  });

  it('reads steps with the default jump', () => {
    expect(parseEasing('steps(5)')).toEqual({ kind: EasingKind.Steps, count: 5, jump: 'jump-end' });
  });

  it('rejects text that is not an easing', () => {
    expect(parseEasing('bounce')).toBeNull();
    expect(parseEasing('cubic-bezier(1, 2)')).toBeNull();
  });

  it('trims long decimals', () => {
    expect(serializeEasing({ kind: EasingKind.Bezier, x1: 0.123456, y1: 0, x2: 0.5, y2: 1 })).toBe('cubic-bezier(0.123, 0, 0.5, 1)');
  });

  it('clamps the x handles to the 0 to 1 range', () => {
    expect(withBezier({ x1: -0.5, y1: 2, x2: 1.5, y2: -1 })).toEqual({ kind: EasingKind.Bezier, x1: 0, y1: 2, x2: 1, y2: -1 });
  });
});

describe('sampleEasing', () => {
  it('is linear for the linear keyword', () => {
    expect(sampleEasing(parseEasing('linear')!, 0.25)).toBeCloseTo(0.25);
  });

  it('starts at 0 and ends at 1 for every preset', () => {
    for (const preset of EASING_PRESETS) {
      expect(sampleEasing(preset.easing, 0)).toBeCloseTo(0, 2);
      expect(sampleEasing(preset.easing, 1)).toBeCloseTo(1, 2);
    }
  });

  it('is slower at the start for ease-in', () => {
    expect(sampleEasing(parseEasing('ease-in')!, 0.25)).toBeLessThan(0.25);
  });

  it('overshoots for a back curve', () => {
    expect(Math.max(...Array.from({ length: 21 }, (_, i) => sampleEasing(parseEasing('cubic-bezier(0.34, 1.56, 0.64, 1)')!, i / 20)))).toBeGreaterThan(1);
  });

  it('steps in jumps', () => {
    expect(sampleEasing(parseEasing('steps(4)')!, 0.3)).toBe(0.25);
  });

  it('interpolates linear() points', () => {
    expect(sampleEasing(parseEasing('linear(0, 1)')!, 0.5)).toBeCloseTo(0.5);
  });
});

describe('presets', () => {
  it('lists the named curves the editor offers', () => {
    expect(EASING_PRESETS.map((p) => p.id)).toEqual(['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'expo-in-out', 'back', 'steps', 'spring']);
  });

  it('serializes expo in-out and back to their curves', () => {
    const text = (id: string) => serializeEasing(EASING_PRESETS.find((p) => p.id === id)!.easing);

    expect(text('expo-in-out')).toBe('cubic-bezier(0.87, 0, 0.13, 1)');
    expect(text('back')).toBe('cubic-bezier(0.34, 1.56, 0.64, 1)');
  });

  it('builds a spring as a linear() that overshoots and settles', () => {
    const spring = springEasing();
    const peak = Math.max(...Array.from({ length: 41 }, (_, i) => sampleEasing(spring, i / 40)));

    expect(spring.kind).toBe(EasingKind.Linear);
    expect(peak).toBeGreaterThan(1);
    expect(sampleEasing(spring, 1)).toBeCloseTo(1, 2);
  });
});

describe('easingLabel', () => {
  const CASES: [string, string][] = [
    ['linear', 'Linear'],
    ['ease-in-out', 'Ease in out'],
    ['cubic-bezier(0.87, 0, 0.13, 1)', 'Expo in out'],
    ['cubic-bezier(0.34, 1.56, 0.64, 1)', 'Back'],
    ['cubic-bezier(0.2, 0.7, 0.3, 1)', 'Custom'],
    ['steps(4)', 'Steps'],
    ['steps(7, jump-start)', 'Steps 7'],
    ['not-an-easing', 'not-an-easing']
  ];

  for (const [text, label] of CASES) {
    it(`names ${text}`, () => {
      expect(easingLabel(text)).toBe(label);
    });
  }

  it('names the generated spring', () => {
    expect(easingLabel(serializeEasing(springEasing()))).toBe('Spring');
  });

  it('names any other linear() as custom', () => {
    expect(easingLabel('linear(0, 0.2, 1)')).toBe('Custom');
  });
});
