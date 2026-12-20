const STORAGE_KEY = "sandbox:computer-use:action-memory:v1";
const MAX_SCOPES = 50;
const MAX_ENTRIES_PER_SCOPE = 40;
const MAX_CONSECUTIVE_MISSES = 2;

export interface ActionMemoryTarget {
  readonly locator?: string | undefined;
  readonly selector?: string | undefined;
  readonly role?: string | undefined;
  readonly name?: string | undefined;
  readonly shortcut?: string | undefined;
  readonly hint?: string | undefined;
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
  entries: Record<string, ActionMemoryEntry>;
}

type PersistedMemory = Record<string, ScopeBucket>;

let memoryCache: PersistedMemory | null = null;

export function normalizeScopeKey(rawScope: string): string {
  const trimmed = rawScope.trim();
  if (trimmed.length === 0) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
      return `${parsed.origin.toLowerCase()}${pathname}`;
    } catch {
      // Fall through to plain normalization
    }
  }
  return trimmed.toLowerCase();
}

function normalizeLabelKey(rawLabel: string): string {
  return rawLabel.trim().replace(/\s+/g, " ").toLowerCase();
}

function readStorage(): PersistedMemory {
  if (memoryCache !== null) return memoryCache;
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        memoryCache = parsed as PersistedMemory;
        return memoryCache;
      }
    }
  } catch {
    // Storage unavailable or corrupted; fall back to in-memory cache
  }
  memoryCache = {};
  return memoryCache;
}

function writeStorage(store: PersistedMemory): void {
  memoryCache = store;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore SSR, private-mode, or quota errors
  }
}

function evictExcessEntries(bucket: ScopeBucket): void {
  const keys = Object.keys(bucket.entries);
  if (keys.length <= MAX_ENTRIES_PER_SCOPE) return;
  const sorted = keys.toSorted((leftKey, rightKey) => {
    const left = bucket.entries[leftKey]!;
    const right = bucket.entries[rightKey]!;
    return left.lastUsedAt - right.lastUsedAt || left.hits - right.hits;
  });
  const toRemove = sorted.length - MAX_ENTRIES_PER_SCOPE;
  for (let i = 0; i < toRemove; i += 1) {
    delete bucket.entries[sorted[i]!];
  }
}

function evictExcessScopes(store: PersistedMemory): void {
  const scopeKeys = Object.keys(store);
  if (scopeKeys.length <= MAX_SCOPES) return;
  const sorted = scopeKeys.toSorted(
    (leftKey, rightKey) => store[leftKey]!.lastUsedAt - store[rightKey]!.lastUsedAt,
  );
  const toRemove = sorted.length - MAX_SCOPES;
  for (let i = 0; i < toRemove; i += 1) {
    delete store[sorted[i]!];
  }
}

export function rememberTarget(
  scopeKey: string,
  label: string,
  target: ActionMemoryTarget,
): ActionMemoryEntry | null {
  const scope = normalizeScopeKey(scopeKey);
  const labelKey = normalizeLabelKey(label);
  if (!scope || !labelKey) return null;

  const store = readStorage();
  const now = Date.now();
  const bucket = store[scope] ?? { lastUsedAt: now, entries: {} };
  const existing = bucket.entries[labelKey];
  const entry: ActionMemoryEntry = {
    label: label.trim(),
    target: { ...target },
    hits: existing ? existing.hits : 0,
    consecutiveMisses: 0,
    updatedAt: now,
    lastUsedAt: now,
  };
  bucket.entries[labelKey] = entry;
  bucket.lastUsedAt = now;
  store[scope] = bucket;

  evictExcessEntries(bucket);
  evictExcessScopes(store);
  writeStorage(store);
  return entry;
}

export function lookupTarget(scopeKey: string, label: string): ActionMemoryEntry | null {
  const scope = normalizeScopeKey(scopeKey);
  const labelKey = normalizeLabelKey(label);
  if (!scope || !labelKey) return null;

  const store = readStorage();
  const entry = store[scope]?.entries[labelKey];
  return entry ?? null;
}

export function recordHit(scopeKey: string, label: string): ActionMemoryEntry | null {
  const scope = normalizeScopeKey(scopeKey);
  const labelKey = normalizeLabelKey(label);
  if (!scope || !labelKey) return null;

  const store = readStorage();
  const bucket = store[scope];
  const existing = bucket?.entries[labelKey];
  if (!bucket || !existing) return null;

  const now = Date.now();
  const updated: ActionMemoryEntry = {
    ...existing,
    hits: existing.hits + 1,
    consecutiveMisses: 0,
    lastUsedAt: now,
  };
  bucket.entries[labelKey] = updated;
  bucket.lastUsedAt = now;
  writeStorage(store);
  return updated;
}

export function recordMiss(scopeKey: string, label: string): ActionMemoryEntry | null {
  const scope = normalizeScopeKey(scopeKey);
  const labelKey = normalizeLabelKey(label);
  if (!scope || !labelKey) return null;

  const store = readStorage();
  const bucket = store[scope];
  const existing = bucket?.entries[labelKey];
  if (!bucket || !existing) return null;

  const nextMisses = existing.consecutiveMisses + 1;
  if (nextMisses >= MAX_CONSECUTIVE_MISSES) {
    delete bucket.entries[labelKey];
    if (Object.keys(bucket.entries).length === 0) {
      delete store[scope];
    }
    writeStorage(store);
    return null;
  }

  const now = Date.now();
  const updated: ActionMemoryEntry = {
    ...existing,
    consecutiveMisses: nextMisses,
    lastUsedAt: now,
  };
  bucket.entries[labelKey] = updated;
  bucket.lastUsedAt = now;
  writeStorage(store);
  return updated;
}

export function listScopeTargets(scopeKey: string): ReadonlyArray<ActionMemoryEntry> {
  const scope = normalizeScopeKey(scopeKey);
  if (!scope) return [];

  const store = readStorage();
  const bucket = store[scope];
  if (!bucket) return [];
  return Object.values(bucket.entries).toSorted(
    (left, right) => right.hits - left.hits || right.lastUsedAt - left.lastUsedAt,
  );
}

export function clearScope(scopeKey: string): void {
  const scope = normalizeScopeKey(scopeKey);
  if (!scope) return;

  const store = readStorage();
  if (!(scope in store)) return;
  delete store[scope];
  writeStorage(store);
}

export function resetActionMemoryForTest(): void {
  memoryCache = null;
  try {
    globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage access failures
  }
}
