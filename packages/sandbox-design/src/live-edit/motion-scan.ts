import { blocksOf, declsOf, offsetsOf, entriesOf, maskComments, stylesOf, timingOf, walkKeyframes, walkRules, wordsOf, isTime, isEasing, parseTime, type Decl } from './motion-css';
import { DEFAULT_EASING, UseKind, type AnimationUse, type Keyframes, type MotionModel, type Stop, type Timing, type TransitionUse, type Use } from './motion-model';
import { TAILWIND_ANIMATIONS, TAILWIND_KEYFRAMES, animationOf, parseAnimation, tagsOf, transitionOf } from './motion-tailwind';

const MARKUP = new Set(['tsx', 'jsx', 'svelte', 'vue', 'html', 'astro']);
const TAILWIND_SIGNS = /@import\s+["']tailwindcss|@tailwind\b|@theme\b/;
const THEME_ANIMATION = /^--animate-([\w-]+)$/;
const extensionOf = (file: string) => file.slice(file.lastIndexOf('.') + 1);

function stopsOf(text: string, from: number, to: number): Stop[] {
  const stops = blocksOf(text, from, to).flatMap((b) => {
    const decls = Object.fromEntries(declsOf(text, b.open + 1, b.close).map((d) => [d.prop, d.value]));

    return offsetsOf(b.head).map((offset) => ({ offset, decls }));
  });

  return stops.sort((a, b) => a.offset - b.offset);
}

function keyframesIn(file: string, text: string): Keyframes[] {
  const found: Keyframes[] = [];
  walkKeyframes(text, (block, name) => found.push({ name, file, builtin: false, stops: stopsOf(text, block.open + 1, block.close) }));

  return found;
}

const longhand = (decls: Decl[], prop: string) => decls.find((d) => d.prop === prop)?.value;

function animationUses(file: string, selector: string, decls: Decl[]): AnimationUse[] {
  const shorthand = decls.filter((d) => d.prop === 'animation').flatMap((d) => entriesOf(d.value));
  const fromShorthand = shorthand.flatMap((entry) => {
    const parsed = parseAnimation(entry);

    return parsed ? [{ kind: UseKind.Animation as const, file, selector, name: parsed.name, timing: parsed.timing, iterations: parsed.iterations }] : [];
  });
  const name = longhand(decls, 'animation-name');
  if (!name || name === 'none') {
    return fromShorthand;
  }
  const timing: Timing = {
    duration: parseTime(longhand(decls, 'animation-duration') ?? ''),
    delay: parseTime(longhand(decls, 'animation-delay') ?? ''),
    easing: longhand(decls, 'animation-timing-function') ?? DEFAULT_EASING
  };

  return [...fromShorthand, { kind: UseKind.Animation, file, selector, name, timing, iterations: longhand(decls, 'animation-iteration-count') ?? '1' }];
}

function transitionUses(file: string, selector: string, decls: Decl[]): TransitionUse[] {
  const shorthand = decls.filter((d) => d.prop === 'transition').flatMap((d) => entriesOf(d.value));
  const fromShorthand = shorthand.flatMap((entry) => {
    const words = wordsOf(entry);
    const property = words.find((w) => !isTime(w) && !isEasing(w));

    return property && property !== 'none' ? [{ kind: UseKind.Transition as const, file, selector, property, timing: timingOf(words) }] : [];
  });
  const property = longhand(decls, 'transition-property');
  if (!property || property === 'none') {
    return fromShorthand;
  }
  const timing: Timing = {
    duration: parseTime(longhand(decls, 'transition-duration') ?? ''),
    delay: parseTime(longhand(decls, 'transition-delay') ?? ''),
    easing: longhand(decls, 'transition-timing-function') ?? DEFAULT_EASING
  };

  return [...fromShorthand, ...entriesOf(property).map((p) => ({ kind: UseKind.Transition as const, file, selector, property: p, timing }))];
}

function cssIn(file: string, text: string, theme: Record<string, string>): { keyframes: Keyframes[]; uses: Use[] } {
  const keyframes: Keyframes[] = [];
  const uses: Use[] = [];

  for (const segment of stylesOf(file, text)) {
    const css = maskComments(segment.text);
    keyframes.push(...keyframesIn(file, css));
    walkRules(css, (block) => {
      const decls = declsOf(css, block.open + 1, block.close);
      for (const d of decls) {
        const name = THEME_ANIMATION.exec(d.prop)?.[1];
        if (name) {
          theme[name] = d.value;
        }
      }
      uses.push(...animationUses(file, block.head, decls), ...transitionUses(file, block.head, decls));
    });
  }

  return { keyframes, uses };
}

export function scanMotion(files: Record<string, string>): MotionModel {
  const theme: Record<string, string> = { ...TAILWIND_ANIMATIONS };
  const keyframes: Keyframes[] = [];
  const cssUses: Use[] = [];
  const tailwindUses: Use[] = [];
  let tailwind = false;

  for (const [file, text] of Object.entries(files)) {
    const css = cssIn(file, text, theme);
    keyframes.push(...css.keyframes);
    cssUses.push(...css.uses);
    tailwind ||= TAILWIND_SIGNS.test(text);
  }

  for (const [file, text] of Object.entries(files)) {
    if (!MARKUP.has(extensionOf(file))) {
      continue;
    }
    for (const tag of tagsOf(text)) {
      const tokens = tag.classes.split(/\s+/).filter((t) => t && !t.includes(':'));
      const animation = animationOf(tokens, theme);
      const transition = transitionOf(tokens);
      if (animation || transition) {
        tailwindUses.push({ kind: UseKind.Tailwind, file, line: tag.line, col: tag.col, animation, transition });
        tailwind = true;
      }
    }
  }

  return { keyframes: tailwind ? [...keyframes, ...TAILWIND_KEYFRAMES] : keyframes, uses: [...cssUses, ...tailwindUses] };
}
