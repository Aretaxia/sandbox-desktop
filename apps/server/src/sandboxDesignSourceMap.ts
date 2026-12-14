// oxlint-disable effecttsgo/global-date, effecttsgo/global-fetch -- Best-effort loopback dev-server source map fetch with short TTL cache.
const VLQ_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const VLQ_LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < VLQ_CHARS.length; i += 1) {
  VLQ_LOOKUP[VLQ_CHARS.charCodeAt(i)] = i;
}

export interface RawSourceMapV3 {
  readonly version?: number;
  readonly sources?: ReadonlyArray<string | null>;
  readonly sourceRoot?: string;
  readonly mappings?: string;
}

export interface OriginalSourcePosition {
  readonly file: string | null;
  readonly line: number;
  readonly col: number;
}

function decodeVlqValue(mappings: string, index: number): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let pos = index;
  while (pos < mappings.length) {
    const code = mappings.charCodeAt(pos);
    const digit = code < 128 ? VLQ_LOOKUP[code]! : -1;
    if (digit < 0) return null;
    pos += 1;
    const continuation = (digit & 32) !== 0;
    result += (digit & 31) << shift;
    shift += 5;
    if (!continuation) {
      const negative = (result & 1) === 1;
      const magnitude = result >> 1;
      return { value: negative ? -magnitude : magnitude, next: pos };
    }
  }
  return null;
}

export function decodeSourceMapPosition(
  map: RawSourceMapV3,
  generatedLine1: number,
  generatedCol1: number,
): OriginalSourcePosition | null {
  if (
    typeof map.mappings !== "string" ||
    !map.mappings ||
    !Number.isFinite(generatedLine1) ||
    generatedLine1 < 1
  ) {
    return null;
  }

  const targetLine0 = Math.floor(generatedLine1) - 1;
  const targetCol0 = Math.max(0, Math.floor(generatedCol1 || 1) - 1);
  const mappings = map.mappings;
  const sources = map.sources ?? [];
  const sourceRoot = typeof map.sourceRoot === "string" ? map.sourceRoot : "";

  let line = 0;
  let pos = 0;
  let genCol = 0;
  let sourceIdx = 0;
  let origLine = 0;
  let origCol = 0;

  let bestSegment: {
    readonly genCol: number;
    readonly sourceIdx: number;
    readonly origLine: number;
    readonly origCol: number;
  } | null = null;
  let firstOnLine: {
    readonly genCol: number;
    readonly sourceIdx: number;
    readonly origLine: number;
    readonly origCol: number;
  } | null = null;

  while (pos < mappings.length && line <= targetLine0) {
    const ch = mappings.charCodeAt(pos);
    if (ch === 59) {
      // ';'
      if (line === targetLine0) break;
      line += 1;
      genCol = 0;
      pos += 1;
      continue;
    }
    if (ch === 44) {
      // ','
      pos += 1;
      continue;
    }

    const dGenCol = decodeVlqValue(mappings, pos);
    if (!dGenCol) break;
    genCol += dGenCol.value;
    pos = dGenCol.next;

    if (
      pos >= mappings.length ||
      mappings.charCodeAt(pos) === 44 ||
      mappings.charCodeAt(pos) === 59
    ) {
      continue;
    }

    const dSource = decodeVlqValue(mappings, pos);
    if (!dSource) break;
    sourceIdx += dSource.value;
    pos = dSource.next;

    const dOrigLine = decodeVlqValue(mappings, pos);
    if (!dOrigLine) break;
    origLine += dOrigLine.value;
    pos = dOrigLine.next;

    const dOrigCol = decodeVlqValue(mappings, pos);
    if (!dOrigCol) break;
    origCol += dOrigCol.value;
    pos = dOrigCol.next;

    if (
      pos < mappings.length &&
      mappings.charCodeAt(pos) !== 44 &&
      mappings.charCodeAt(pos) !== 59
    ) {
      // Optional name index (5th VLQ field)
      const dName = decodeVlqValue(mappings, pos);
      if (!dName) break;
      pos = dName.next;
    }

    if (line === targetLine0) {
      const seg = { genCol, sourceIdx, origLine, origCol };
      if (!firstOnLine) firstOnLine = seg;
      if (genCol <= targetCol0) {
        bestSegment = seg;
      } else if (bestSegment) {
        break;
      }
    }
  }

  const chosen = bestSegment ?? firstOnLine;
  if (!chosen || chosen.origLine < 0) return null;
  const rawSource = sources[chosen.sourceIdx] ?? null;
  const file =
    rawSource && sourceRoot
      ? `${sourceRoot.replace(/\/+$/, "")}/${rawSource.replace(/^\/+/, "")}`
      : rawSource;
  return {
    file,
    line: chosen.origLine + 1,
    col: Math.max(1, chosen.origCol + 1),
  };
}

export function extractSourceMapUrl(code: string): string | null {
  const matches = code.matchAll(
    /\/\/[#@]\s*sourceMappingURL=([^\s]+)|\/\*[#@]\s*sourceMappingURL=([^\s*]+)\s*\*\//g,
  );
  let last: string | null = null;
  for (const match of matches) {
    last = (match[1] ?? match[2] ?? "").trim() || last;
  }
  return last;
}

export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".localhost")
    );
  } catch {
    return false;
  }
}

interface CachedSourceMap {
  readonly expiresAt: number;
  readonly map: RawSourceMapV3 | null;
}

const SOURCE_MAP_CACHE_TTL_MS = 5_000;
const SOURCE_MAP_CACHE_MAX_ENTRIES = 40;
const sourceMapCache = new Map<string, CachedSourceMap>();

function parseDataSourceMap(url: string): RawSourceMapV3 | null {
  const commaIdx = url.indexOf(",");
  if (commaIdx < 0) return null;
  const header = url.slice(0, commaIdx).toLowerCase();
  const payload = url.slice(commaIdx + 1);
  try {
    const jsonText = header.includes(";base64")
      ? Buffer.from(payload, "base64").toString("utf8")
      : decodeURIComponent(payload);
    const parsed = JSON.parse(jsonText) as RawSourceMapV3;
    return parsed && typeof parsed.mappings === "string" ? parsed : null;
  } catch {
    return null;
  }
}

async function fetchModuleSourceMap(moduleUrl: string): Promise<RawSourceMapV3 | null> {
  const now = Date.now();
  const cached = sourceMapCache.get(moduleUrl);
  if (cached && cached.expiresAt > now) {
    return cached.map;
  }

  let resolvedMap: RawSourceMapV3 | null = null;
  try {
    const response = await fetch(moduleUrl, {
      signal: AbortSignal.timeout(1_500),
      headers: { Accept: "*/*" },
    });
    if (response.ok) {
      const code = await response.text();
      const mapUrl = extractSourceMapUrl(code);
      if (mapUrl) {
        if (mapUrl.startsWith("data:")) {
          resolvedMap = parseDataSourceMap(mapUrl);
        } else {
          const fullMapUrl = new URL(mapUrl, moduleUrl).toString();
          if (isLoopbackUrl(fullMapUrl)) {
            const mapRes = await fetch(fullMapUrl, {
              signal: AbortSignal.timeout(1_500),
              headers: { Accept: "application/json,*/*" },
            });
            if (mapRes.ok) {
              const parsed = (await mapRes.json()) as RawSourceMapV3;
              if (parsed && typeof parsed.mappings === "string") {
                resolvedMap = parsed;
              }
            }
          }
        }
      }
    }
  } catch {
    resolvedMap = null;
  }

  if (sourceMapCache.size >= SOURCE_MAP_CACHE_MAX_ENTRIES) {
    const firstKey = sourceMapCache.keys().next().value;
    if (firstKey !== undefined) sourceMapCache.delete(firstKey);
  }
  sourceMapCache.set(moduleUrl, {
    expiresAt: now + SOURCE_MAP_CACHE_TTL_MS,
    map: resolvedMap,
  });
  return resolvedMap;
}

export async function resolveViaDevServerSourceMap(
  previewUrl: string | undefined,
  reportedFile: string,
  generatedLine: number,
  generatedCol: number,
): Promise<OriginalSourcePosition | null> {
  if (!previewUrl || !isLoopbackUrl(previewUrl)) return null;
  let moduleUrl: string;
  if (/^https?:\/\//i.test(reportedFile)) {
    if (!isLoopbackUrl(reportedFile)) return null;
    moduleUrl = reportedFile;
  } else {
    const normalized = reportedFile.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized) return null;
    try {
      const origin = new URL(previewUrl).origin;
      moduleUrl = new URL(`/${normalized}`, origin).toString();
    } catch {
      return null;
    }
  }
  const map = await fetchModuleSourceMap(moduleUrl);
  if (!map) return null;
  return decodeSourceMapPosition(map, generatedLine, generatedCol);
}
