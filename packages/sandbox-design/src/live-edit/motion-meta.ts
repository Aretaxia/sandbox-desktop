import { offsetHead } from './motion-css';
import { MotionOp, type MotionEdit } from './motion-edit';
import { UseKind, type Use } from './motion-model';

export type MotionMeta = { at: string; prop: string; value: string };

const USE_LABEL: Record<UseKind, (use: Use) => string> = {
  [UseKind.Animation]: (use) => `${(use as { selector: string }).selector} animation`,
  [UseKind.Transition]: (use) => `${(use as { selector: string }).selector} transition`,
  [UseKind.Tailwind]: (use) => `${use.file}:${(use as { line: number }).line}`
};

const META: { [K in MotionOp]: (edit: Extract<MotionEdit, { op: K }>) => MotionMeta } = {
  [MotionOp.Keyframe]: (edit) => ({ at: `@keyframes ${edit.name}`, prop: `${offsetHead(edit.offset)} ${edit.prop}`, value: edit.value }),
  [MotionOp.MoveStop]: (edit) => ({ at: `@keyframes ${edit.name}`, prop: offsetHead(edit.from), value: offsetHead(edit.to) }),
  [MotionOp.Timing]: (edit) => ({ at: USE_LABEL[edit.use.kind](edit.use), prop: edit.field, value: edit.value })
};

export const motionMeta = (edit: MotionEdit): MotionMeta => (META[edit.op] as (edit: MotionEdit) => MotionMeta)(edit);
