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

export interface ActionMemorySnapshot {
  readonly version: 1;
  readonly tick: number;
  readonly scopes: ReadonlyArray<{
    readonly scope: string;
    readonly lastUsedAt: number;
    readonly entries: ReadonlyArray<ActionMemoryEntry>;
  }>;
}

export interface ActionMemoryOptions {
  readonly maxScopes?: number;
  readonly maxEntriesPerScope?: number;
  readonly maxConsecutiveMisses?: number;
  readonly onChange?: (() => void) | undefined;
}

const UUID_SEGMENT_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEGMENT_PATTERN = /^\d+$/;

function normalizePathSegments(rawPath: string): string {
  const trimmed = rawPath.replace(/\/+$/, "") || "/";
  if (trimmed === "/") return "/";
  return trimmed
    .split("/")
    .map((segment) =>
      UUID_SEGMENT_PATTERN.test(segment) || NUMERIC_SEGMENT_PATTERN.test(segment) ? ":id" : segment,
    )
    .join("/");
}

export function normalizeScopeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const pathname = normalizePathSegments(parsed.pathname);
    if (parsed.hash.startsWith("#/")) {
      const hashRoute = parsed.hash.slice(1).split(/[?#]/, 1)[0] ?? "/";
      return `${parsed.origin.toLowerCase()}${pathname}#${normalizePathSegments(hashRoute)}`;
    }
    return `${parsed.origin.toLowerCase()}${pathname}`;
  } catch {
    return null;
  }
}

export function deriveActionTargetLabel(
  action: string,
  target: ActionMemoryTarget & { readonly label?: string | undefined },
): string {
  const explicit = target.label?.trim();
  if (explicit) return explicit;
  const raw = (target.locator ?? target.selector ?? "").trim();
  if (!raw) return action;
  const roleMatch = /^role=([a-z0-9_-]+)\s*\[\s*name\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(raw);
  if (roleMatch) {
    const role = roleMatch[1]!.toLowerCase();
    const name = (roleMatch[2] ?? roleMatch[3] ?? "").trim();
    if (name) return `${action} ${role} "${name}"`;
  }
  const textMatch = /^(?:text|label|placeholder)\s*=\s*(?:"([^"]+)"|'([^']+)'|(.+))$/i.exec(raw);
  if (textMatch) {
    const text = (textMatch[1] ?? textMatch[2] ?? textMatch[3] ?? "").trim();
    if (text) return `${action} "${text}"`;
  }
  const testIdMatch = /data-testid\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s\]]+))/i.exec(raw);
  if (testIdMatch) {
    const testId = (testIdMatch[1] ?? testIdMatch[2] ?? testIdMatch[3] ?? "").trim();
    if (testId) return `${action} ${testId}`;
  }
  return `${action}:${raw}`;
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
  private readonly onChange: (() => void) | undefined;
  private tick = 0;

  constructor(options?: ActionMemoryOptions) {
    this.maxScopes = options?.maxScopes ?? ACTION_MEMORY_MAX_SCOPES;
    this.maxEntriesPerScope = options?.maxEntriesPerScope ?? ACTION_MEMORY_MAX_ENTRIES_PER_SCOPE;
    this.maxConsecutiveMisses =
      options?.maxConsecutiveMisses ?? ACTION_MEMORY_MAX_CONSECUTIVE_MISSES;
    this.onChange = options?.onChange;
  }

  private emitChange(): void {
    this.onChange?.();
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
      this.emitChange();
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
      this.emitChange();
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
    this.emitChange();
    return updated;
  }

  resolveTarget(url: string, label: string): ActionMemoryTarget | null {
    const scope = normalizeScopeUrl(url);
    const labelKey = normalizeLabelKey(label);
    if (!scope || !labelKey) return null;
    const entry = this.scopes.get(scope)?.entries.get(labelKey);
    return entry ? { ...entry.target } : null;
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

  toSnapshot(): ActionMemorySnapshot {
    return {
      version: 1,
      tick: this.tick,
      scopes: [...this.scopes.entries()].map(([scope, bucket]) => ({
        scope,
        lastUsedAt: bucket.lastUsedAt,
        entries: [...bucket.entries.values()],
      })),
    };
  }

  loadSnapshot(raw: unknown): void {
    if (!raw || typeof raw !== "object") return;
    const candidate = raw as Partial<ActionMemorySnapshot>;
    if (candidate.version !== 1 || !Array.isArray(candidate.scopes)) return;
    this.scopes.clear();
    let maxTick =
      typeof candidate.tick === "number" && Number.isFinite(candidate.tick) ? candidate.tick : 0;
    for (const item of candidate.scopes) {
      if (!item || typeof item.scope !== "string" || !Array.isArray(item.entries)) continue;
      const normalizedScope = normalizeScopeUrl(item.scope);
      if (!normalizedScope) continue;
      const entries = new Map<string, ActionMemoryEntry>();
      let bucketLastUsed =
        typeof item.lastUsedAt === "number" && Number.isFinite(item.lastUsedAt)
          ? item.lastUsedAt
          : 0;
      for (const entry of item.entries) {
        if (!entry || typeof entry.label !== "string" || !entry.target) continue;
        const labelKey = normalizeLabelKey(entry.label);
        const target = compactTarget(entry.target);
        if (!labelKey || !target) continue;
        const hits = typeof entry.hits === "number" && Number.isFinite(entry.hits) ? entry.hits : 1;
        const consecutiveMisses =
          typeof entry.consecutiveMisses === "number" && Number.isFinite(entry.consecutiveMisses)
            ? entry.consecutiveMisses
            : 0;
        const updatedAt =
          typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt)
            ? entry.updatedAt
            : 0;
        const lastUsedAt =
          typeof entry.lastUsedAt === "number" && Number.isFinite(entry.lastUsedAt)
            ? entry.lastUsedAt
            : updatedAt;
        entries.set(labelKey, {
          label: entry.label.trim(),
          target,
          hits,
          consecutiveMisses,
          updatedAt,
          lastUsedAt,
        });
        if (lastUsedAt > bucketLastUsed) bucketLastUsed = lastUsedAt;
        if (lastUsedAt > maxTick) maxTick = lastUsedAt;
      }
      if (entries.size > 0) {
        const bucket: ScopeBucket = { lastUsedAt: bucketLastUsed, entries };
        this.evictExcessEntries(bucket);
        this.scopes.set(normalizedScope, bucket);
      }
    }
    this.evictExcessScopes();
    this.tick = maxTick;
  }

  clear(): void {
    this.scopes.clear();
    this.emitChange();
  }
}
