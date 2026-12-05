import type { FileChange, ReadFile } from './files';

export type Planned = { ok: true; changes: FileChange[] } | { ok: false; reason: string };

export type PlanOne<A> = (read: ReadFile, ask: A) => Promise<Planned>;

const NOTHING_SELECTED = 'nothing selected';

export async function editMany<A>(read: ReadFile, asks: A[], planOne: PlanOne<A>): Promise<Planned> {
  if (!asks.length) {
    return { ok: false, reason: NOTHING_SELECTED };
  }

  const merged = new Map<string, FileChange>();
  const view: ReadFile = async (path) => merged.get(path)?.after ?? read(path);

  for (const ask of asks) {
    const out = await planOne(view, ask);
    if (!out.ok) {
      return out;
    }

    for (const change of out.changes) {
      merged.set(change.path, { ...change, before: merged.get(change.path)?.before ?? change.before });
    }
  }

  return { ok: true, changes: [...merged.values()] };
}
