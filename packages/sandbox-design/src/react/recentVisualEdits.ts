export interface VisualEditEntry {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly summary: string;
  readonly timestamp: number;
}

const MAX_RECENT_EDITS = 10;
const recentEdits: VisualEditEntry[] = [];

export function recordVisualEdit(entry: Omit<VisualEditEntry, 'id' | 'timestamp'>): VisualEditEntry {
  const next: VisualEditEntry = {
    ...entry,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
  recentEdits.unshift(next);
  if (recentEdits.length > MAX_RECENT_EDITS) {
    recentEdits.length = MAX_RECENT_EDITS;
  }
  return next;
}

export function getRecentVisualEdits(): ReadonlyArray<VisualEditEntry> {
  return recentEdits;
}

export function clearRecentVisualEdits(): void {
  recentEdits.length = 0;
}

export function formatRecentVisualEditsContext(): string | null {
  if (recentEdits.length === 0) return null;
  const lines = recentEdits.map((e) => `- \`${e.file}:${e.line}\`: ${e.summary}`);
  return `Recent Visual Edits:\n${lines.join('\n')}`;
}
