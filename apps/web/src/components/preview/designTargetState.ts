export type DesignTargetKind = "app" | "artboard";

export interface DesignTargetState {
  readonly lastTarget: DesignTargetKind;
  readonly lastAppUrl: string | null;
  readonly lastArtboardId: string | null;
  readonly lastDevCommand: string | null;
  readonly lastDevPort: number | null;
}

const DESIGN_TARGET_STATE_PREFIX = "sandbox.design.target.v2.";
const LEGACY_DESIGN_TARGET_PREFIX = "sandbox.design.target.";

const EMPTY_TARGET_STATE: DesignTargetState = {
  lastTarget: "app",
  lastAppUrl: null,
  lastArtboardId: null,
  lastDevCommand: null,
  lastDevPort: null,
};

export function readDesignTargetState(scopeKey: string): DesignTargetState {
  try {
    const raw = window.localStorage.getItem(`${DESIGN_TARGET_STATE_PREFIX}${scopeKey}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DesignTargetState>;
      return {
        lastTarget: parsed.lastTarget === "artboard" ? "artboard" : "app",
        lastAppUrl: typeof parsed.lastAppUrl === "string" ? parsed.lastAppUrl : null,
        lastArtboardId: typeof parsed.lastArtboardId === "string" ? parsed.lastArtboardId : null,
        lastDevCommand: typeof parsed.lastDevCommand === "string" ? parsed.lastDevCommand : null,
        lastDevPort:
          typeof parsed.lastDevPort === "number" &&
          Number.isInteger(parsed.lastDevPort) &&
          parsed.lastDevPort > 0 &&
          parsed.lastDevPort <= 65535
            ? parsed.lastDevPort
            : null,
      };
    }
    const legacy = window.localStorage.getItem(`${LEGACY_DESIGN_TARGET_PREFIX}${scopeKey}`);
    if (legacy === "artboard" || legacy === "app") {
      return { ...EMPTY_TARGET_STATE, lastTarget: legacy };
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
  return EMPTY_TARGET_STATE;
}

export function writeDesignTargetState(
  scopeKey: string,
  patch: Partial<DesignTargetState>,
): DesignTargetState {
  const prev = readDesignTargetState(scopeKey);
  const next: DesignTargetState = {
    lastTarget: patch.lastTarget ?? prev.lastTarget,
    lastAppUrl: patch.lastAppUrl !== undefined ? patch.lastAppUrl : prev.lastAppUrl,
    lastArtboardId: patch.lastArtboardId !== undefined ? patch.lastArtboardId : prev.lastArtboardId,
    lastDevCommand: patch.lastDevCommand !== undefined ? patch.lastDevCommand : prev.lastDevCommand,
    lastDevPort: patch.lastDevPort !== undefined ? patch.lastDevPort : prev.lastDevPort,
  };
  try {
    window.localStorage.setItem(`${DESIGN_TARGET_STATE_PREFIX}${scopeKey}`, JSON.stringify(next));
    window.localStorage.setItem(`${LEGACY_DESIGN_TARGET_PREFIX}${scopeKey}`, next.lastTarget);
  } catch {
    // ignore storage errors in restricted contexts
  }
  return next;
}

function normalizeUrlDedupeKey(raw: string): string {
  try {
    const parsed = new URL(raw);
    const pathname =
      parsed.pathname !== "/" && parsed.pathname.endsWith("/")
        ? parsed.pathname.slice(0, -1)
        : parsed.pathname;
    const host =
      parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]"
        ? "localhost"
        : parsed.hostname;
    return `${parsed.protocol}//${host}${parsed.port ? `:${parsed.port}` : ""}${pathname}${parsed.search}`;
  } catch {
    return raw.trim();
  }
}

export function dedupeProjectRecentUrls(
  urls: ReadonlyArray<string | null | undefined>,
  limit = 3,
): ReadonlyArray<string> {
  const seen = new Set<string>();
  const out: Array<string> = [];
  for (const candidate of urls) {
    if (!candidate) continue;
    const trimmed = candidate.trim();
    if (!trimmed || trimmed.includes("/api/sandbox-design/artboard-file/")) continue;
    const key = normalizeUrlDedupeKey(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= limit) break;
  }
  return out;
}
