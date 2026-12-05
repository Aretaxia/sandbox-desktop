import { describe, expect, it } from "vite-plus/test";
import { editMany, type PlanOne } from './edit-many';
import type { ReadFile } from './files';

const FILES: Record<string, string> = { 'a.txt': 'one', 'b.txt': 'two' };
const read: ReadFile = async (path) => FILES[path] ?? null;

const append: PlanOne<{ path: string; add: string }> = async (view, ask) => {
  const before = (await view(ask.path)) ?? '';
  return { ok: true, changes: [{ path: ask.path, before, after: before + ask.add }] };
};

describe('editMany', () => {
  it('two edits in one file chain on each other', async () => {
    const out = await editMany(read, [{ path: 'a.txt', add: '-x' }, { path: 'a.txt', add: '-y' }], append);

    expect(out).toEqual({ ok: true, changes: [{ path: 'a.txt', before: 'one', after: 'one-x-y' }] });
  });

  it('edits of different files stay separate changes', async () => {
    const out = await editMany(read, [{ path: 'a.txt', add: '!' }, { path: 'b.txt', add: '?' }], append);

    expect(out).toEqual({
      ok: true,
      changes: [
        { path: 'a.txt', before: 'one', after: 'one!' },
        { path: 'b.txt', before: 'two', after: 'two?' }
      ]
    });
  });

  it('one refusal refuses the whole group', async () => {
    const plan: PlanOne<string> = async (view, path) => (path === 'b.txt' ? { ok: false, reason: 'b is locked' } : append(view, { path, add: '!' }));

    expect(await editMany(read, ['a.txt', 'b.txt'], plan)).toEqual({ ok: false, reason: 'b is locked' });
  });

  it('no asks is a refusal, not an empty group', async () => {
    expect(await editMany(read, [], append)).toEqual({ ok: false, reason: 'nothing selected' });
  });
});
