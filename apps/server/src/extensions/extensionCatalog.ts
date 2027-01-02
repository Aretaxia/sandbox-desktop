import {
  ExtensionCatalogDocument,
  type ExtensionCatalogDocumentEntry,
  type ExtensionCatalogEntry,
  type ExtensionCatalogOrigin,
  type ExtensionManifest,
  ExtensionOperationError,
  type ExtensionSource,
  SANDBOX_EXTENSION_SDK_VERSION,
} from "@t3tools/contracts/extensions";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as NodeURL from "node:url";

export const DEFAULT_SANDBOX_CATALOG_URL =
  "https://raw.githubusercontent.com/Aretaxia/sandbox-apps/catalog-dist/catalog.json";

const CATALOG_CACHE_TTL_MS = 60 * 1000;
const CATALOG_FETCH_TIMEOUT_MS = 5_000;
const MAX_CATALOG_BYTES = 2 * 1024 * 1024;
const CATALOG_CACHE_FILENAME = "extension-catalog-cache.json";

const CatalogCacheRecord = Schema.Struct({
  url: Schema.String,
  etag: Schema.optionalKey(Schema.String),
  fetchedAt: Schema.String,
  document: ExtensionCatalogDocument,
});
type CatalogCacheRecord = typeof CatalogCacheRecord.Type;

const decodeCatalogDocumentJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ExtensionCatalogDocument),
);
const decodeCatalogCacheJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(CatalogCacheRecord),
);
const encodeCatalogCacheJson = Schema.encodeEffect(Schema.fromJsonString(CatalogCacheRecord));

export interface ResolvedExtensionCatalog {
  readonly sdkVersion: string;
  readonly catalogSource: ExtensionCatalogOrigin;
  readonly fetchedAt?: string;
  readonly stale: boolean;
  readonly error?: string;
  readonly entries: ReadonlyArray<ExtensionCatalogEntry>;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function resolveRemoteUrlFromCatalogSource(
  source: ExtensionCatalogDocumentEntry["source"],
): string | undefined {
  switch (source.type) {
    case "tarball":
      return source.url;
    case "git":
      return source.subpath
        ? `https://github.com/${source.repo}/tree/${source.commitSha}/${source.subpath}`
        : `https://github.com/${source.repo}/tree/${source.commitSha}`;
    case "manifest":
      return source.manifestUrl;
    case "local":
      return undefined;
  }
}

export function toCatalogEntry(
  docEntry: ExtensionCatalogDocumentEntry,
  options?: {
    readonly localPath?: string;
    readonly manifestOverride?: ExtensionManifest;
  },
): ExtensionCatalogEntry {
  const manifest: ExtensionManifest = options?.manifestOverride ?? {
    id: docEntry.id,
    name: docEntry.name,
    version: docEntry.version,
    description: docEntry.description,
    ...(docEntry.author ? { author: docEntry.author.name } : {}),
    ...(docEntry.homepageUrl ? { homepage: docEntry.homepageUrl } : {}),
    ...(docEntry.category ? { category: docEntry.category } : {}),
    ...(docEntry.kind ? { kind: docEntry.kind } : {}),
    ...(docEntry.worksWith ? { worksWith: docEntry.worksWith } : {}),
    ...(docEntry.requiresExtensions ? { requiresExtensions: docEntry.requiresExtensions } : {}),
    ...(docEntry.badge ? { badge: docEntry.badge } : {}),
    ...(docEntry.starterPreset ? { starterPreset: docEntry.starterPreset } : {}),
    permissions: docEntry.permissions,
    slots: docEntry.slots ?? [],
    entry: {},
  };

  const localPath =
    options?.localPath ?? (docEntry.source.type === "local" ? docEntry.source.path : undefined);
  const remoteUrl = resolveRemoteUrlFromCatalogSource(docEntry.source);
  const source: ExtensionSource = {
    kind: "catalog",
    extensionId: docEntry.id,
  };

  return {
    manifest,
    source,
    builtInAvailable: Boolean(localPath || remoteUrl),
    ...(remoteUrl ? { remoteUrl } : {}),
    ...(localPath ? { localPath } : {}),
    highlights: docEntry.highlights ?? [],
    tier: docEntry.tier,
    ...(docEntry.featured !== undefined ? { featured: docEntry.featured } : {}),
    ...(docEntry.tagline ? { tagline: docEntry.tagline } : {}),
    ...(docEntry.author ? { author: docEntry.author } : {}),
    ...(docEntry.icon ? { icon: docEntry.icon } : {}),
    ...(docEntry.tags ? { tags: docEntry.tags } : {}),
    ...(docEntry.surfaces ? { surfaces: docEntry.surfaces } : {}),
    ...(docEntry.minSdkVersion ? { minSdkVersion: docEntry.minSdkVersion } : {}),
    ...(docEntry.maxSdkVersion ? { maxSdkVersion: docEntry.maxSdkVersion } : {}),
    ...(docEntry.homepageUrl ? { homepageUrl: docEntry.homepageUrl } : {}),
    ...(docEntry.repositoryUrl ? { repositoryUrl: docEntry.repositoryUrl } : {}),
    catalogSource: docEntry.source,
  };
}

export const resolveCatalogEntriesFromDocument = Effect.fnUntraced(function* (input: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly document: ExtensionCatalogDocument;
  readonly localCatalogDir?: string;
}) {
  const entries: Array<ExtensionCatalogEntry> = [];
  for (const docEntry of input.document.entries) {
    let localPath: string | undefined;
    if (input.localCatalogDir) {
      if (docEntry.source.type === "local") {
        const candidate = input.path.resolve(input.localCatalogDir, docEntry.source.path);
        const exists = yield* input.fs
          .exists(input.path.join(candidate, "sandbox-extension.json"))
          .pipe(Effect.orElseSucceed(() => false));
        if (exists) localPath = candidate;
      } else if (
        (docEntry.source.type === "git" || docEntry.source.type === "tarball") &&
        docEntry.source.subpath
      ) {
        const candidate = input.path.resolve(input.localCatalogDir, docEntry.source.subpath);
        const exists = yield* input.fs
          .exists(input.path.join(candidate, "sandbox-extension.json"))
          .pipe(Effect.orElseSucceed(() => false));
        if (exists) localPath = candidate;
      }
    }
    entries.push(toCatalogEntry(docEntry, localPath ? { localPath } : undefined));
  }
  return entries as ReadonlyArray<ExtensionCatalogEntry>;
});

export const loadExtensionCatalog = Effect.fnUntraced(function* (input: {
  readonly fs: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly httpClient: HttpClient.HttpClient;
  readonly stateDir: string;
  readonly overrideUrl?: string | undefined;
  readonly forceRefresh?: boolean | undefined;
  readonly devFallbackEntries?: ReadonlyArray<ExtensionCatalogEntry> | undefined;
}): Effect.fn.Return<ResolvedExtensionCatalog> {
  const cachePath = input.path.join(input.stateDir, CATALOG_CACHE_FILENAME);
  const writeCache = Effect.fnUntraced(function* (record: CatalogCacheRecord) {
    const encoded = yield* encodeCatalogCacheJson(record);
    yield* input.fs.makeDirectory(input.stateDir, { recursive: true });
    const nowMs = yield* Clock.currentTimeMillis;
    const tmpPath = `${cachePath}.tmp-${String(nowMs)}`;
    yield* input.fs.writeFileString(tmpPath, encoded);
    yield* input.fs.rename(tmpPath, cachePath);
  });

  const readCache = Effect.fnUntraced(function* () {
    const exists = yield* input.fs.exists(cachePath).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return null;
    const raw = yield* input.fs.readFileString(cachePath).pipe(Effect.orElseSucceed(() => ""));
    if (!raw.trim()) return null;
    const decoded = yield* decodeCatalogCacheJson(raw).pipe(Effect.option);
    return Option.isSome(decoded) ? decoded.value : null;
  });

  const override = input.overrideUrl?.trim();
  if (override && !isHttpUrl(override)) {
    const filePath = override.startsWith("file://")
      ? NodeURL.fileURLToPath(override)
      : input.path.resolve(override);
    const raw = yield* input.fs.readFileString(filePath).pipe(Effect.option);
    if (Option.isNone(raw)) {
      return {
        sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
        catalogSource: "offline-empty",
        stale: true,
        error: `Local catalog override file not found: ${filePath}`,
        entries: input.devFallbackEntries ?? [],
      };
    }
    const decoded = yield* decodeCatalogDocumentJson(raw.value).pipe(Effect.option);
    if (Option.isNone(decoded)) {
      return {
        sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
        catalogSource: "offline-empty",
        stale: true,
        error: `Invalid catalog JSON in override file: ${filePath}`,
        entries: input.devFallbackEntries ?? [],
      };
    }
    const entries = yield* resolveCatalogEntriesFromDocument({
      fs: input.fs,
      path: input.path,
      document: decoded.value,
      localCatalogDir: input.path.dirname(filePath),
    });
    const nowIso = DateTime.formatIso(yield* DateTime.now);
    return {
      sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
      catalogSource: "override",
      fetchedAt: nowIso,
      stale: false,
      entries,
    };
  }

  const targetUrl = override || DEFAULT_SANDBOX_CATALOG_URL;
  const nowMs = yield* Clock.currentTimeMillis;
  const cached = yield* readCache();
  if (cached && cached.url === targetUrl && !input.forceRefresh) {
    const ageMs = nowMs - Date.parse(cached.fetchedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < CATALOG_CACHE_TTL_MS) {
      const entries = yield* resolveCatalogEntriesFromDocument({
        fs: input.fs,
        path: input.path,
        document: cached.document,
      });
      return {
        sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
        catalogSource: "cache",
        fetchedAt: cached.fetchedAt,
        stale: false,
        entries,
      };
    }
  }

  const baseReq = input.forceRefresh
    ? HttpClientRequest.setHeader(HttpClientRequest.get(targetUrl), "Cache-Control", "no-cache")
    : HttpClientRequest.get(targetUrl);
  const req =
    cached && cached.url === targetUrl && cached.etag
      ? HttpClientRequest.setHeader(baseReq, "If-None-Match", cached.etag)
      : baseReq;

  const responseResult = yield* input.httpClient.execute(req).pipe(
    Effect.flatMap((response) =>
      Effect.gen(function* () {
        if (response.status === 304 && cached && cached.url === targetUrl) {
          const nowIso = DateTime.formatIso(yield* DateTime.now);
          yield* writeCache({
            ...cached,
            fetchedAt: nowIso,
          }).pipe(Effect.orElseSucceed(() => undefined));
          const entries = yield* resolveCatalogEntriesFromDocument({
            fs: input.fs,
            path: input.path,
            document: cached.document,
          });
          return {
            sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
            catalogSource: override ? ("override" as const) : ("remote" as const),
            fetchedAt: nowIso,
            stale: false,
            entries,
          } satisfies ResolvedExtensionCatalog;
        }
        if (response.status < 200 || response.status >= 300) {
          return yield* new ExtensionOperationError({
            reason: "download_failed",
            message: `Catalog HTTP ${String(response.status)}`,
          });
        }
        const buffer = yield* response.arrayBuffer;
        if (buffer.byteLength > MAX_CATALOG_BYTES) {
          return yield* new ExtensionOperationError({
            reason: "download_failed",
            message: "Catalog JSON exceeds 2 MiB size limit.",
          });
        }
        const text = new TextDecoder("utf-8").decode(buffer);
        const document = yield* decodeCatalogDocumentJson(text).pipe(
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "invalid_manifest",
                message: "Remote catalog JSON failed schema validation.",
                cause,
              }),
          ),
        );
        const nowIso = DateTime.formatIso(yield* DateTime.now);
        const etagHeader = response.headers["etag"];
        const etag = typeof etagHeader === "string" && etagHeader.trim() ? etagHeader : undefined;
        yield* writeCache({
          url: targetUrl,
          ...(etag ? { etag } : {}),
          fetchedAt: nowIso,
          document,
        }).pipe(Effect.orElseSucceed(() => undefined));
        const entries = yield* resolveCatalogEntriesFromDocument({
          fs: input.fs,
          path: input.path,
          document,
        });
        return {
          sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
          catalogSource: override ? ("override" as const) : ("remote" as const),
          fetchedAt: nowIso,
          stale: false,
          entries,
        } satisfies ResolvedExtensionCatalog;
      }),
    ),
    Effect.timeout(CATALOG_FETCH_TIMEOUT_MS),
    Effect.result,
  );

  if (Result.isSuccess(responseResult)) {
    return responseResult.success;
  }

  const failure = responseResult.failure;
  const errorMessage =
    failure instanceof Error ? failure.message : "Failed to fetch remote extension catalog.";

  if (cached && cached.url === targetUrl) {
    const entries = yield* resolveCatalogEntriesFromDocument({
      fs: input.fs,
      path: input.path,
      document: cached.document,
    });
    return {
      sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
      catalogSource: "cache",
      fetchedAt: cached.fetchedAt,
      stale: true,
      error: errorMessage,
      entries,
    };
  }

  if (input.devFallbackEntries && input.devFallbackEntries.length > 0) {
    return {
      sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
      catalogSource: "local-dev",
      stale: true,
      error: errorMessage,
      entries: input.devFallbackEntries,
    };
  }

  return {
    sdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
    catalogSource: "offline-empty",
    stale: true,
    error: errorMessage,
    entries: [],
  };
});
