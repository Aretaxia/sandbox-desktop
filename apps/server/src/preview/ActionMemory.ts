import type { PreviewAutomationLearnedTarget } from "@t3tools/contracts";

export const ACTION_MEMORY_MAX_SCOPES = 50;
export const ACTION_MEMORY_MAX_ENTRIES_PER_SCOPE = 40;
export const ACTION_MEMORY_MAX_CONSECUTIVE_MISSES = 2;
export const ACTION_MEMORY_DEFAULT_LIST_LIMIT = 15;

export interface ActionMemoryTarget {
  readonly locator?: string | undefined;
  readonly selector?: string | undefined;
}

export interface ActionMemoryEntry {
  readonly label: string;
  readonly target: ActionMemoryTarget;
  readonly hits: number;
  readonly consecutiveMisses: number;
  readonly updatedAt: number;
  readonly lastUsedAt: number;
}

interface ScopeBucket {
  lastUsedAt: number;
  readonly entries: Map<string, ActionMemoryEntry>;
}

export interface ActionMemoryOptions {
  readonly maxScopes?: number;
  readonly maxEntriesPerScope?: number;
  readonly maxConsecutiveMisses?: number;
}

export function normalizeScopeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.origin.toLowerCase()}${pathname}`;
  } catch {
    return null;
  }
}

function normalizeLabelKey(rawLabel: string): string {
  return rawLabel.trim().replace(/\s+/g, " ").toLowerCase();
}

function compactTarget(target: ActionMemoryTarget): ActionMemoryTarget | null {
  const locator = target.locator?.trim();
  const selector = target.selector?.trim();
  if (!locator && !selector) return null;
  return {
    ...(locator ? { locator } : {}),
    ...(selector ? { selector } : {}),
  };
}

export class ActionMemory {
  private readonly scopes = new Map<string, ScopeBucket>();
  private readonly maxScopes: number;
  private readonly maxEntriesPerScope: number;
  private readonly maxConsecutiveMisses: number;
  private tick = 0;

  constructor(options?: ActionMemoryOptions) {
    this.maxScopes = options?.maxScopes ?? ACTION_MEMORY_MAX_SCOPES;
    this.maxEntriesPerScope = options?.maxEntriesPerScope ?? ACTION_MEMORY_MAX_ENTRIES_PER_SCOPE;
    this.maxConsecutiveMisses =
      options?.maxConsecutiveMisses ?? ACTION_MEMORY_MAX_CONSECUTIVE_MISSES;
  }

  private nextTick(): number {
    this.tick += 1;
    return this.tick;
  }

  private evictExcessEntries(bucket: ScopeBucket): void {
    if (bucket.entries.size <= this.maxEntriesPerScope) return;
    const sorted = [...bucket.entries.entries()].toSorted(
      ([, left], [, right]) => left.lastUsedAt - right.lastUsedAt || left.hits - right.hits,
    );
    const toRemove = sorted.length - this.maxEntriesPerScope;
    for (let index = 0; index < toRemove; index += 1) {
      bucket.entries.delete(sorted[index]![0]);
    }
  }

  private evictExcessScopes(): void {
    if (this.scopes.size <= this.maxScopes) return;
    const sorted = [...this.scopes.entries()].toSorted(
      ([, left], [, right]) => left.lastUsedAt - right.lastUsedAt,
    );
    const toRemove = sorted.length - this.maxScopes;
    for (let index = 0; index < toRemove; index += 1) {
      this.scopes.delete(sorted[index]![0]);
    }
  }

  recordOutcome(
    url: string,
    label: string,
    target: ActionMemoryTarget,
    ok: boolean,
  ): ActionMemoryEntry | null {
    const scope = normalizeScopeUrl(url);
    const labelKey = normalizeLabelKey(label);
    const normalizedTarget = compactTarget(target);
    if (!scope || !labelKey || !normalizedTarget) return null;

    if (ok) {
      const now = this.nextTick();
      let bucket = this.scopes.get(scope);
      if (!bucket) {
        bucket = { lastUsedAt: now, entries: new Map() };
        this.scopes.set(scope, bucket);
      }
      const existing = bucket.entries.get(labelKey);
      const entry: ActionMemoryEntry = {
        label: label.trim(),
        target: normalizedTarget,
        hits: existing ? existing.hits + 1 : 1,
        consecutiveMisses: 0,
        updatedAt: now,
        lastUsedAt: now,
      };
      bucket.entries.set(labelKey, entry);
      bucket.lastUsedAt = now;
      this.evictExcessEntries(bucket);
      this.evictExcessScopes();
      return entry;
    }

    const bucket = this.scopes.get(scope);
    const existing = bucket?.entries.get(labelKey);
    if (!bucket || !existing) return null;

    const nextMisses = existing.consecutiveMisses + 1;
    if (nextMisses >= this.maxConsecutiveMisses) {
      bucket.entries.delete(labelKey);
      if (bucket.entries.size === 0) {
        this.scopes.delete(scope);
      }
      return null;
    }

    const now = this.nextTick();
    const updated: ActionMemoryEntry = {
      ...existing,
      consecutiveMisses: nextMisses,
      lastUsedAt: now,
    };
    bucket.entries.set(labelKey, updated);
    bucket.lastUsedAt = now;
    return updated;
  }

  listForUrl(
    url: string,
    limit = ACTION_MEMORY_DEFAULT_LIST_LIMIT,
  ): ReadonlyArray<PreviewAutomationLearnedTarget> {
    const scope = normalizeScopeUrl(url);
    if (!scope || limit <= 0) return [];
    const bucket = this.scopes.get(scope);
    if (!bucket) return [];
    return [...bucket.entries.values()]
      .toSorted((left, right) => right.hits - left.hits || right.lastUsedAt - left.lastUsedAt)
      .slice(0, limit)
      .map((entry) => ({
        label: entry.label,
        ...(entry.target.locator !== undefined ? { locator: entry.target.locator } : {}),
        ...(entry.target.selector !== undefined ? { selector: entry.target.selector } : {}),
        hits: entry.hits,
      }));
  }

  clear(): void {
    this.scopes.clear();
  }
}
