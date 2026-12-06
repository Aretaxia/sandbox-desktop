import { useSyncExternalStore } from "react";

export interface VisualEditEntry {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly summary: string;
  readonly timestamp: number;
}

const MAX_RECENT_EDITS = 10;
let recentEdits: ReadonlyArray<VisualEditEntry> = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recordVisualEdit(
  entry: Omit<VisualEditEntry, "id" | "timestamp">,
): VisualEditEntry {
  const next: VisualEditEntry = {
    ...entry,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
  recentEdits = [next, ...recentEdits].slice(0, MAX_RECENT_EDITS);
  emit();
  return next;
}

export function getRecentVisualEdits(): ReadonlyArray<VisualEditEntry> {
  return recentEdits;
}

export function useRecentVisualEdits(): ReadonlyArray<VisualEditEntry> {
  return useSyncExternalStore(subscribe, getRecentVisualEdits, getRecentVisualEdits);
}

export function clearRecentVisualEdits(): void {
  recentEdits = [];
  emit();
}

export function formatRecentVisualEditsContext(): string | null {
  if (recentEdits.length === 0) return null;
  const lines = recentEdits.map((e) => `- \`${e.file}:${e.line}\`: ${e.summary}`);
  return `Recent Visual Edits:\n${lines.join("\n")}`;
}
