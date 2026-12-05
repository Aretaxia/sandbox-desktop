import { describe, expect, it } from "vite-plus/test";
import { planMotion, MotionOp, TimingField } from './motion-edit';
import { scanMotion } from './motion-scan';
import { UseKind } from './motion-model';

const files = (all: Record<string, string>) => async (path: string) => all[path] ?? null;

const CSS = `@keyframes pop {
  from { opacity: 0; }
  to { opacity: 1; }
}
.badge { animation: pop 0.8s ease-out 200ms both; }
.btn { transition: background-color 300ms ease; }
`;

const KEYFRAME_HOMES: Record<string, { path: string; text: string }> = {
  'plain css': { path: 'src/a.css', text: CSS },
  'css module': { path: 'src/a.module.css', text: CSS },
  'svelte style': { path: 'src/A.svelte', text: `<p class="badge"></p>\n<style>\n${CSS}</style>\n` },
  'vue style': { path: 'src/A.vue', text: `<template><p /></template>\n<style scoped>\n${CSS}</style>\n` }
};

describe('planMotion keyframe values per source kind', () => {
  for (const [kind, home] of Object.entries(KEYFRAME_HOMES)) {
    it(`replaces a declaration of a stop in ${kind}`, async () => {
      const out = await planMotion(files({ [home.path]: home.text }), { op: MotionOp.Keyframe, name: 'pop', file: home.path, offset: 0, prop: 'opacity', value: '0.25' });

      expect(out.ok && out.changes[0].after).toContain('from { opacity: 0.25; }');
      expect(out.ok && out.changes[0].after).toContain('to { opacity: 1; }');
    });
  }

  it('adds a declaration to a stop', async () => {
    const out = await planMotion(files({ 'a.css': CSS }), { op: MotionOp.Keyframe, name: 'pop', file: 'a.css', offset: 1, prop: 'transform', value: 'scale(1.2)' });

    expect(out.ok && out.changes[0].after).toContain('to { opacity: 1; transform: scale(1.2); }');
  });

  it('removes a declaration set to empty', async () => {
    const out = await planMotion(files({ 'a.css': CSS }), { op: MotionOp.Keyframe, name: 'pop', file: 'a.css', offset: 0, prop: 'opacity', value: '' });

    expect(out.ok && out.changes[0].after).toContain('from {  }');
  });

  it('adds a missing stop in order', async () => {
    const out = await planMotion(files({ 'a.css': CSS }), { op: MotionOp.Keyframe, name: 'pop', file: 'a.css', offset: 0.5, prop: 'opacity', value: '0.5' });

    const after = out.ok ? out.changes[0].after : '';
    expect(after.indexOf('50%')).toBeGreaterThan(after.indexOf('from'));
    expect(after.indexOf('50%')).toBeLessThan(after.indexOf('to {'));
  });

  it('moves a stop to a new offset', async () => {
    const out = await planMotion(files({ 'a.css': CSS }), { op: MotionOp.MoveStop, name: 'pop', file: 'a.css', from: 1, to: 0.8 });

    expect(out.ok && out.changes[0].after).toContain('80% { opacity: 1; }');
  });

  it('refuses a built-in keyframes rule', async () => {
    const out = await planMotion(files({}), { op: MotionOp.Keyframe, name: 'spin', file: '', offset: 1, prop: 'rotate', value: '1turn' });

    expect(out).toMatchObject({ ok: false });
  });

  it('refuses a keyframes rule that is not in the file', async () => {
    const out = await planMotion(files({ 'a.css': CSS }), { op: MotionOp.Keyframe, name: 'nope', file: 'a.css', offset: 1, prop: 'opacity', value: '1' });

    expect(out).toMatchObject({ ok: false });
  });
});

describe('planMotion timing per source kind', () => {
  const use = (text: string, path: string, kind: UseKind) => scanMotion({ [path]: text }).uses.find((u) => u.kind === kind)!;

  const CASES = [
    { name: 'animation shorthand in css', path: 'a.css', text: CSS, kind: UseKind.Animation, field: TimingField.Duration, value: '1200ms', expect: 'animation: pop 1200ms ease-out 200ms both;' },
    { name: 'animation delay in css', path: 'a.css', text: CSS, kind: UseKind.Animation, field: TimingField.Delay, value: '0ms', expect: 'animation: pop 0.8s ease-out 0ms both;' },
    { name: 'animation easing in css', path: 'a.css', text: CSS, kind: UseKind.Animation, field: TimingField.Easing, value: 'cubic-bezier(0.2, 0, 0, 1)', expect: 'animation: pop 0.8s cubic-bezier(0.2, 0, 0, 1) 200ms both;' },
    { name: 'animation shorthand in a svelte style block', path: 'A.svelte', text: `<p></p>\n<style>\n${CSS}</style>\n`, kind: UseKind.Animation, field: TimingField.Duration, value: '1s', expect: 'animation: pop 1s ease-out 200ms both;' },
    { name: 'transition shorthand in a css module', path: 'a.module.css', text: CSS, kind: UseKind.Transition, field: TimingField.Duration, value: '500ms', expect: 'transition: background-color 500ms ease;' },
    { name: 'transition delay added when missing', path: 'a.css', text: CSS, kind: UseKind.Transition, field: TimingField.Delay, value: '100ms', expect: 'transition: background-color 300ms ease 100ms;' }
  ];

  for (const c of CASES) {
    it(`writes ${c.name}`, async () => {
      const found = use(c.text, c.path, c.kind);
      const out = await planMotion(files({ [c.path]: c.text }), { op: MotionOp.Timing, use: found, field: c.field, value: c.value });

      expect(out.ok && out.changes[0].after).toContain(c.expect);
    });
  }

  it('writes an animation longhand in place', async () => {
    const text = '.a { animation-name: pop; animation-duration: 2s; }\n';
    const found = use(text, 'a.css', UseKind.Animation);
    const out = await planMotion(files({ 'a.css': text }), { op: MotionOp.Timing, use: found, field: TimingField.Duration, value: '3s' });

    expect(out.ok && out.changes[0].after).toBe('.a { animation-name: pop; animation-duration: 3s; }\n');
  });
});

describe('planMotion tailwind timing', () => {
  const JSX = 'export const B = () => (\n  <button className="transition duration-300 delay-150 ease-out">y</button>\n);\nexport const A = () => <div className="animate-spin text-sm">x</div>;\n';
  const found = (index: number) => scanMotion({ 'B.tsx': JSX }).uses.filter((u) => u.kind === UseKind.Tailwind)[index];

  const CASES = [
    { name: 'a token duration', index: 0, field: TimingField.Duration, value: '500ms', expect: 'duration-500' },
    { name: 'an arbitrary duration when no token fits', index: 0, field: TimingField.Duration, value: '350ms', expect: 'duration-[350ms]' },
    { name: 'a token delay', index: 0, field: TimingField.Delay, value: '0ms', expect: 'delay-0' },
    { name: 'an arbitrary delay', index: 0, field: TimingField.Delay, value: '420ms', expect: 'delay-[420ms]' },
    { name: 'an easing token', index: 0, field: TimingField.Easing, value: 'ease-in-out', expect: 'ease-in-out' },
    { name: 'an arbitrary easing', index: 0, field: TimingField.Easing, value: 'cubic-bezier(0.2,0,0,1)', expect: 'ease-[cubic-bezier(0.2,0,0,1)]' },
    { name: 'the animation as an arbitrary animate class', index: 1, field: TimingField.Duration, value: '700ms', expect: 'animate-[spin_700ms_linear_infinite]' }
  ];

  for (const c of CASES) {
    it(`writes ${c.name}`, async () => {
      const out = await planMotion(files({ 'B.tsx': JSX }), { op: MotionOp.Timing, use: found(c.index), field: c.field, value: c.value });

      expect(out.ok && out.changes[0].after).toContain(c.expect);
    });
  }

  it('keeps the other classes untouched', async () => {
    const out = await planMotion(files({ 'B.tsx': JSX }), { op: MotionOp.Timing, use: found(0), field: TimingField.Duration, value: '500ms' });

    expect(out.ok && out.changes[0].after).toContain('className="transition duration-500 delay-150 ease-out"');
  });

  it('adds a delay class when absent', async () => {
    const text = '<p className="transition">x</p>';
    const use = scanMotion({ 'B.tsx': text }).uses[0];
    const out = await planMotion(files({ 'B.tsx': text }), { op: MotionOp.Timing, use, field: TimingField.Delay, value: '150ms' });

    expect(out.ok && out.changes[0].after).toBe('<p className="transition delay-150">x</p>');
  });
});
