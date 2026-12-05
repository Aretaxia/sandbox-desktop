export enum UseKind {
  Animation = 'animation',
  Transition = 'transition',
  Tailwind = 'tailwind'
}

export type Timing = { duration: number; delay: number; easing: string };

export type Stop = { offset: number; decls: Record<string, string> };

export type Keyframes = { name: string; file: string; stops: Stop[]; builtin: boolean };

export type AnimationUse = { kind: UseKind.Animation; file: string; selector: string; name: string; timing: Timing; iterations: string };

export type TransitionUse = { kind: UseKind.Transition; file: string; selector: string; property: string; timing: Timing };

export type TailwindAnimation = { name: string; timing: Timing; iterations: string };

export type TailwindUse = { kind: UseKind.Tailwind; file: string; line: number; col: number; animation: TailwindAnimation | null; transition: Timing | null };

export type Use = AnimationUse | TransitionUse | TailwindUse;

export type MotionModel = { keyframes: Keyframes[]; uses: Use[] };

export const DEFAULT_EASING = 'ease';
