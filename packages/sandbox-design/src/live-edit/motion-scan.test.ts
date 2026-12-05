import { describe, expect, it } from "vite-plus/test";
import { scanMotion } from './motion-scan';
import { UseKind } from './motion-model';

const CSS = `
@keyframes pop {
  from { opacity: 0; transform: scale(0.8); }
  60% { transform: scale(1.1); }
  to { opacity: 1; transform: scale(1); }
}
.badge { animation: pop 0.8s ease-out 200ms both; }
.btn { transition: background-color 300ms ease, transform .2s linear 50ms; }
.slow { animation-name: pop; animation-duration: 2s; animation-delay: 1s; animation-timing-function: linear; }
.fade { transition-property: opacity; transition-duration: 150ms; }
`;

const SVELTE = `<p class="badge">x</p>\n<style>\n  @keyframes pop { from { opacity: 0; } to { opacity: 1; } }\n  .badge { animation: pop 1s; }\n</style>\n`;

const VUE = `<template><p class="badge" /></template>\n<style scoped>\n.badge { transition: opacity 400ms ease-in; }\n</style>\n`;

const TAILWIND = `export const A = () => (\n  <div className="animate-spin text-sm">x</div>\n);\nexport const B = () => <button className="transition duration-[350ms] delay-150 ease-out">y</button>;\n`;

const THEME = `@import "tailwindcss";\n@theme {\n  --animate-wiggle: wiggle 1s ease-in-out infinite;\n  @keyframes wiggle { 0%, 100% { rotate: -3deg; } 50% { rotate: 3deg; } }\n}\n`;

const CSS_KINDS = [UseKind.Animation, UseKind.Transition, UseKind.Transition, UseKind.Animation, UseKind.Transition];

const SOURCES: Record<string, { files: Record<string, string>; kinds: UseKind[] }> = {
  'plain css': { files: { 'src/a.css': CSS }, kinds: CSS_KINDS },
  'css module': { files: { 'src/a.module.css': CSS }, kinds: CSS_KINDS },
  'svelte style block': { files: { 'src/A.svelte': SVELTE }, kinds: [UseKind.Animation] },
  'vue style block': { files: { 'src/A.vue': VUE }, kinds: [UseKind.Transition] }
};

describe('scanMotion keyframes', () => {
  it('reads stops with offsets and declarations', () => {
    const { keyframes } = scanMotion({ 'src/a.css': CSS });

    expect(keyframes).toEqual([
      {
        name: 'pop',
        file: 'src/a.css',
        builtin: false,
        stops: [
          { offset: 0, decls: { opacity: '0', transform: 'scale(0.8)' } },
          { offset: 0.6, decls: { transform: 'scale(1.1)' } },
          { offset: 1, decls: { opacity: '1', transform: 'scale(1)' } }
        ]
      }
    ]);
  });

  it('splits a stop list into one stop per offset', () => {
    const { keyframes } = scanMotion({ 'src/t.css': THEME });
    const wiggle = keyframes.find((k) => k.name === 'wiggle')!;

    expect(wiggle.stops.map((s) => s.offset)).toEqual([0, 0.5, 1]);
    expect(wiggle.stops[0].decls).toEqual({ rotate: '-3deg' });
  });

  it('knows the Tailwind built-ins', () => {
    const { keyframes } = scanMotion({ 'src/B.tsx': TAILWIND });

    expect(keyframes.filter((k) => k.builtin).map((k) => k.name)).toEqual(expect.arrayContaining(['spin', 'ping', 'pulse', 'bounce']));
  });
});

describe('scanMotion uses by source kind', () => {
  for (const [kind, { files, kinds }] of Object.entries(SOURCES)) {
    it(`finds the uses in ${kind}`, () => {
      expect(scanMotion(files).uses.map((u) => u.kind)).toEqual(kinds);
    });
  }

  it('reads the animation shorthand', () => {
    const use = scanMotion({ 'src/a.css': CSS }).uses[0];

    expect(use).toMatchObject({ kind: UseKind.Animation, selector: '.badge', name: 'pop', timing: { duration: 800, delay: 200, easing: 'ease-out' } });
  });

  it('reads animation longhands', () => {
    const use = scanMotion({ 'src/a.css': CSS }).uses[3];

    expect(use).toMatchObject({ name: 'pop', timing: { duration: 2000, delay: 1000, easing: 'linear' } });
  });

  it('reads each transition of a shorthand list', () => {
    const [, first, second] = scanMotion({ 'src/a.css': CSS }).uses;

    expect(first).toMatchObject({ property: 'background-color', timing: { duration: 300, delay: 0, easing: 'ease' } });
    expect(second).toMatchObject({ property: 'transform', timing: { duration: 200, delay: 50, easing: 'linear' } });
  });

  it('reads transition longhands', () => {
    expect(scanMotion({ 'src/a.css': CSS }).uses[4]).toMatchObject({ property: 'opacity', timing: { duration: 150, delay: 0, easing: 'ease' } });
  });
});

describe('scanMotion tailwind', () => {
  it('reads animate-* from built-ins', () => {
    const use = scanMotion({ 'src/B.tsx': TAILWIND }).uses[0];

    expect(use).toMatchObject({ kind: UseKind.Tailwind, file: 'src/B.tsx', line: 2, animation: { name: 'spin', timing: { duration: 1000, easing: 'linear' }, iterations: 'infinite' }, transition: null });
  });

  it('reads duration, delay and ease classes with arbitrary values', () => {
    const use = scanMotion({ 'src/B.tsx': TAILWIND }).uses[1];

    expect(use).toMatchObject({ line: 4, animation: null, transition: { duration: 350, delay: 150, easing: 'ease-out' } });
  });

  it('resolves animate-* from an @theme animation variable', () => {
    const files = { 'src/t.css': THEME, 'src/C.tsx': '<div className="animate-wiggle" />' };
    const use = scanMotion(files).uses.find((u) => u.kind === UseKind.Tailwind);

    expect(use).toMatchObject({ animation: { name: 'wiggle', timing: { duration: 1000, easing: 'ease-in-out' }, iterations: 'infinite' } });
  });
});
