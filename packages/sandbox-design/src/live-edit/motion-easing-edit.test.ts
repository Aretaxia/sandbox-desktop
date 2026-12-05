import { describe, expect, it } from "vite-plus/test";
import { MotionOp, TimingField, planMotion } from './motion-edit';
import { UseKind } from './motion-model';
import { scanMotion } from './motion-scan';

const files = (all: Record<string, string>) => async (path: string) => all[path] ?? null;

const CSS = `@keyframes pop {
  from { opacity: 0; }
  to { opacity: 1; }
}
.badge { animation: pop 0.8s ease-out 200ms both; }
.btn { transition: background-color 300ms ease; }
`;

const BEZIER = 'cubic-bezier(0.87, 0, 0.13, 1)';
const SEGMENT = 'animation-timing-function';
const THEME = '@import "tailwindcss";\n@theme {\n  --animate-wiggle: wiggle 1s ease-in-out infinite;\n  @keyframes wiggle {\n    0% { rotate: -3deg; }\n    50% { rotate: 3deg; }\n    100% { rotate: -3deg; }\n  }\n}\n';

const HOMES = [
  { name: 'plain css', path: 'a.css', text: CSS },
  { name: 'css module', path: 'a.module.css', text: CSS },
  { name: 'svelte style', path: 'A.svelte', text: `<p></p>\n<style>\n${CSS}</style>\n` },
  { name: 'vue style', path: 'A.vue', text: `<template><p /></template>\n<style scoped>\n${CSS}</style>\n` }
];

describe('segment curves', () => {
  for (const home of HOMES) {
    it(`writes a segment curve into the stop in ${home.name}`, async () => {
      const out = await planMotion(files({ [home.path]: home.text }), { op: MotionOp.Keyframe, name: 'pop', file: home.path, offset: 0, prop: SEGMENT, value: BEZIER });

      expect(out.ok && out.changes[0].after).toContain(`from { opacity: 0; ${SEGMENT}: ${BEZIER}; }`);
    });
  }

  it('replaces an existing segment curve', async () => {
    const text = '@keyframes pop {\n  from { opacity: 0; animation-timing-function: ease-in; }\n  to { opacity: 1; }\n}\n';
    const out = await planMotion(files({ 'a.css': text }), { op: MotionOp.Keyframe, name: 'pop', file: 'a.css', offset: 0, prop: SEGMENT, value: 'steps(4)' });

    expect(out.ok && out.changes[0].after).toContain('animation-timing-function: steps(4);');
  });

  it('removes a segment curve set to empty', async () => {
    const text = '@keyframes pop {\n  from {\n    opacity: 0;\n    animation-timing-function: ease-in;\n  }\n  to { opacity: 1; }\n}\n';
    const out = await planMotion(files({ 'a.css': text }), { op: MotionOp.Keyframe, name: 'pop', file: 'a.css', offset: 0, prop: SEGMENT, value: '' });

    expect(out.ok && out.changes[0].after).toBe('@keyframes pop {\n  from {\n    opacity: 0;\n  }\n  to { opacity: 1; }\n}\n');
  });

  it('writes a segment curve into theme keyframes', async () => {
    const out = await planMotion(files({ 't.css': THEME }), { op: MotionOp.Keyframe, name: 'wiggle', file: 't.css', offset: 0.5, prop: SEGMENT, value: BEZIER });

    expect(out.ok && out.changes[0].after).toContain(`50% { rotate: 3deg; ${SEGMENT}: ${BEZIER}; }`);
  });
});

describe('whole curves', () => {
  const CASES = [
    { name: 'a css animation', kind: UseKind.Animation, value: BEZIER, expect: `animation: pop 0.8s ${BEZIER} 200ms both;` },
    { name: 'a css transition', kind: UseKind.Transition, value: BEZIER, expect: `transition: background-color 300ms ${BEZIER};` },
    { name: 'steps on a css animation', kind: UseKind.Animation, value: 'steps(4, jump-start)', expect: 'animation: pop 0.8s steps(4, jump-start) 200ms both;' },
    { name: 'linear() on a css animation', kind: UseKind.Animation, value: 'linear(0, 0.5 25%, 1)', expect: 'animation: pop 0.8s linear(0, 0.5 25%, 1) 200ms both;' }
  ];

  for (const c of CASES) {
    it(`writes ${c.name}`, async () => {
      const use = scanMotion({ 'a.css': CSS }).uses.find((u) => u.kind === c.kind)!;
      const out = await planMotion(files({ 'a.css': CSS }), { op: MotionOp.Timing, use, field: TimingField.Easing, value: c.value });

      expect(out.ok && out.changes[0].after).toContain(c.expect);
    });
  }

  it('writes a bezier as an ease class on a tailwind transition', async () => {
    const text = '<a className="transition duration-300 ease-out">x</a>';
    const use = scanMotion({ 'B.tsx': text }).uses[0];
    const out = await planMotion(files({ 'B.tsx': text }), { op: MotionOp.Timing, use, field: TimingField.Easing, value: BEZIER });

    expect(out.ok && out.changes[0].after).toBe('<a className="transition duration-300 ease-[cubic-bezier(0.87,_0,_0.13,_1)]">x</a>');
  });

  it('writes a bezier inside the animate class of a tailwind animation', async () => {
    const text = '<div className="animate-spin">x</div>';
    const use = scanMotion({ 'B.tsx': text }).uses[0];
    const out = await planMotion(files({ 'B.tsx': text }), { op: MotionOp.Timing, use, field: TimingField.Easing, value: BEZIER });

    expect(out.ok && out.changes[0].after).toBe('<div className="animate-[spin_1000ms_cubic-bezier(0.87,_0,_0.13,_1)_infinite]">x</div>');
  });

  it('reads back the curve written on a tailwind animation', () => {
    const written = '<div className="animate-[spin_1000ms_cubic-bezier(0.87,_0,_0.13,_1)_infinite]">x</div>';

    expect(scanMotion({ 'B.tsx': written }).uses[0]).toMatchObject({ animation: { name: 'spin', timing: { duration: 1000, easing: BEZIER } } });
  });
});
