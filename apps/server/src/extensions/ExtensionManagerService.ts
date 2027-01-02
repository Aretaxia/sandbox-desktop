import { expandHomePath } from "@t3tools/provider-core/server/pathExpansion";
import {
  checkExtensionCompatibility,
  type ExtensionCatalogEntry,
  type ExtensionId,
  ExtensionManifest,
  ExtensionOperationError,
  type ExtensionPermission,
  type ExtensionsCatalogInput,
  type ExtensionsCatalogResult,
  type ExtensionsListResult,
  type ExtensionSource,
  ExtensionTier,
  type InstalledExtension,
  SANDBOX_EXTENSION_SDK_VERSION,
} from "@t3tools/contracts/extensions";
import { loadExtensionCatalog } from "./extensionCatalog.ts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import { hostPreviewMimeTypeFromExtension } from "@t3tools/shared/filePreview";
import { fromJsonStringPretty } from "@t3tools/shared/schemaJson";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Mime from "effect/http/Mime";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ServerConfig from "../config.ts";
import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";
import { bundleExtensionSource, isSourceExtensionEntry } from "./extensionBundler.ts";

const MANIFEST_FILENAME = "sandbox-extension.json";
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const MAX_COPY_BYTES = 50 * 1024 * 1024;
const MAX_COPY_FILES = 2_000;
const MAX_EXTENSION_SNAPSHOTS = 20;
const CUSTOMIZATIONS_TRACKER_FILENAME = ".sandbox-customizations.json";

const CustomizationsTrackerSchema = Schema.Struct({
  customizedPaths: Schema.Array(Schema.String),
  baseHashes: Schema.Record(Schema.String, Schema.String),
});

const decodeCustomizationsTracker = Schema.decodeUnknownEffect(
  Schema.fromJsonString(CustomizationsTrackerSchema),
);
const encodeCustomizationsTracker = Schema.encodeEffect(
  fromJsonStringPretty(CustomizationsTrackerSchema),
);

async function sha256HexOfBytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
const SKIP_DIR_NAMES = new Set(["node_modules", ".git", ".DS_Store"]);
const HIGH_RISK_PERMISSIONS = new Set<ExtensionPermission>([
  "process.spawn",
  "workspace.write",
  "workspace.read",
  "network.fetch",
  "preview.bridge",
]);

export interface ExtensionFilePatch {
  readonly target: string;
  readonly replacement: string;
  readonly replaceAll?: boolean | undefined;
}

export interface ExtensionFileChange {
  readonly relativePath: string;
  readonly content?: string | undefined;
  readonly edits?: ReadonlyArray<ExtensionFilePatch> | undefined;
}

export function applyExtensionFilePatches(
  original: string,
  edits: ReadonlyArray<ExtensionFilePatch>,
  relativePath: string,
):
  | { readonly ok: true; readonly content: string }
  | { readonly ok: false; readonly error: string } {
  if (edits.length === 0) {
    return { ok: false, error: `No edits provided for "${relativePath}".` };
  }
  let content = original;
  for (let index = 0; index < edits.length; index += 1) {
    const patch = edits[index]!;
    if (!patch.target) {
      return {
        ok: false,
        error: `Edit #${index + 1} for "${relativePath}" has an empty target string.`,
      };
    }
    const firstIndex = content.indexOf(patch.target);
    if (firstIndex === -1) {
      return {
        ok: false,
        error: `Edit #${index + 1} target not found in "${relativePath}". Re-read the file and provide an exact target snippet.`,
      };
    }
    if (patch.replaceAll) {
      content = content.split(patch.target).join(patch.replacement);
    } else {
      const secondIndex = content.indexOf(patch.target, firstIndex + patch.target.length);
      if (secondIndex !== -1) {
        return {
          ok: false,
          error: `Edit #${index + 1} target matched multiple times in "${relativePath}". Include more surrounding lines or set replaceAll: true.`,
        };
      }
      content =
        content.slice(0, firstIndex) +
        patch.replacement +
        content.slice(firstIndex + patch.target.length);
    }
  }
  return { ok: true, content };
}

export const SANDBOX_DESIGN_EXTENSION_ID = "sandbox.design" as ExtensionId;

const InstalledExtensionsRecord = Schema.Struct({
  manifest: ExtensionManifest,
  enabled: Schema.Boolean,
  source: Schema.Union([
    Schema.Struct({ kind: Schema.Literal("catalog"), extensionId: ExtensionManifest.fields.id }),
    Schema.Struct({ kind: Schema.Literal("local"), path: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("url"), url: Schema.String }),
  ]),
  installedAt: Schema.String,
  updatedAt: Schema.String,
  assetBasePath: Schema.String,
  bundleSizeBytes: Schema.optionalKey(Schema.Int),
  malleable: Schema.optionalKey(Schema.Boolean),
  sourceRepo: Schema.optionalKey(Schema.String),
  sourceCommitSha: Schema.optionalKey(Schema.String),
  sourceIntegrity: Schema.optionalKey(Schema.String),
  catalogTier: Schema.optionalKey(ExtensionTier),
});

const ExtensionsStateFile = Schema.Struct({
  extensions: Schema.Array(InstalledExtensionsRecord),
});

const SnapshotMetaFile = Schema.Struct({
  id: Schema.String,
  createdAt: Schema.String,
  reason: Schema.String,
});

const StorageRecordSchema = Schema.Record(Schema.String, Schema.Unknown);

const decodeManifestJson = Schema.decodeUnknownEffect(Schema.fromJsonString(ExtensionManifest));
const encodeManifestJson = Schema.encodeEffect(fromJsonStringPretty(ExtensionManifest));
const decodeSnapshotMetaJson = Schema.decodeUnknownEffect(Schema.fromJsonString(SnapshotMetaFile));
const encodeSnapshotMetaJson = Schema.encodeEffect(fromJsonStringPretty(SnapshotMetaFile));
const decodeStorageJson = Schema.decodeUnknownEffect(Schema.fromJsonString(StorageRecordSchema));
const encodeStorageJson = Schema.encodeEffect(fromJsonStringPretty(StorageRecordSchema));
const decodeExtensionsStateJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ExtensionsStateFile),
);
const encodeExtensionsStateJson = Schema.encodeEffect(fromJsonStringPretty(ExtensionsStateFile));
const isExtensionOperationError = Schema.is(ExtensionOperationError);

export function normalizeExtensionRemoteUrl(rawUrl: string): {
  readonly downloadUrl: string;
  readonly kind: "manifest-json" | "tarball";
  readonly subpath?: string;
} {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are supported.");
  }
  if (parsed.pathname.endsWith(`/${MANIFEST_FILENAME}`) || parsed.pathname.endsWith(".json")) {
    return { downloadUrl: parsed.toString(), kind: "manifest-json" };
  }
  if (
    parsed.hostname === "github.com" &&
    !parsed.pathname.endsWith(".tar.gz") &&
    !parsed.pathname.endsWith(".tgz")
  ) {
    const parts = parsed.pathname
      .replace(/^\/+|\/+$/g, "")
      .replace(/\.git$/i, "")
      .split("/");
    if (parts.length >= 2 && parts[0] && parts[1]) {
      const owner = parts[0];
      const repo = parts[1];
      const branch = parts[2] === "tree" && parts[3] ? parts[3] : "HEAD";
      const subpath = parts[2] === "tree" && parts.length > 4 ? parts.slice(4).join("/") : "";
      return {
        downloadUrl: `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/tar.gz/${encodeURIComponent(branch)}`,
        kind: "tarball",
        ...(subpath ? { subpath } : {}),
      };
    }
  }
  return { downloadUrl: parsed.toString(), kind: "tarball" };
}

function validateSafeRelativeEntry(relativePath: string | undefined): boolean {
  if (!relativePath) return true;
  if (
    relativePath.includes("\0") ||
    relativePath.startsWith("/") ||
    relativePath.startsWith("\\") ||
    /^[a-zA-Z]:/.test(relativePath)
  ) {
    return false;
  }
  const segments = relativePath.split(/[\\/]/);
  return !segments.includes("..");
}

function mimeTypeForExtensionAsset(path: Path.Path, filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".mjs" || ext === ".js") return "text/javascript; charset=utf-8";
  if (ext === ".css") return "text/css; charset=utf-8";
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".svg") return "image/svg+xml";
  return (
    hostPreviewMimeTypeFromExtension(ext) ??
    Option.getOrElse(Mime.getType(filePath), () => "application/octet-stream")
  );
}

export class ExtensionManagerService extends Context.Service<
  ExtensionManagerService,
  {
    readonly listInstalled: () => Effect.Effect<ReadonlyArray<InstalledExtension>>;
    readonly getCatalog: (input?: ExtensionsCatalogInput) => Effect.Effect<ExtensionsCatalogResult>;
    readonly install: (input: {
      readonly source: ExtensionSource;
      readonly approvedPermissions?: ReadonlyArray<ExtensionPermission>;
    }) => Effect.Effect<
      {
        readonly extension: InstalledExtension;
        readonly extensions: ReadonlyArray<InstalledExtension>;
      },
      ExtensionOperationError
    >;
    readonly uninstall: (input: { readonly id: ExtensionId }) => Effect.Effect<
      {
        readonly removedId: ExtensionId;
        readonly extensions: ReadonlyArray<InstalledExtension>;
      },
      ExtensionOperationError
    >;
    readonly setEnabled: (input: {
      readonly id: ExtensionId;
      readonly enabled: boolean;
    }) => Effect.Effect<
      {
        readonly extension: InstalledExtension;
        readonly extensions: ReadonlyArray<InstalledExtension>;
      },
      ExtensionOperationError
    >;
    readonly rebuild: (input: { readonly id: ExtensionId }) => Effect.Effect<
      {
        readonly extension: InstalledExtension;
        readonly extensions: ReadonlyArray<InstalledExtension>;
        readonly compiledPath: string;
        readonly durationMs: number;
      },
      ExtensionOperationError
    >;
    readonly rollback: (input: {
      readonly id: ExtensionId;
      readonly snapshotId?: string | undefined;
    }) => Effect.Effect<
      {
        readonly extension: InstalledExtension;
        readonly extensions: ReadonlyArray<InstalledExtension>;
        readonly restoredSnapshotId: string;
      },
      ExtensionOperationError
    >;
    readonly listSnapshots: (input: { readonly id: ExtensionId }) => Effect.Effect<
      ReadonlyArray<{
        readonly id: string;
        readonly createdAt: string;
        readonly reason: string;
      }>,
      ExtensionOperationError
    >;
    readonly listFiles: (input: {
      readonly id: ExtensionId;
    }) => Effect.Effect<ReadonlyArray<string>, ExtensionOperationError>;
    readonly readFile: (input: {
      readonly id: ExtensionId;
      readonly relativePath: string;
    }) => Effect.Effect<string, ExtensionOperationError>;
    readonly editFile: (input: {
      readonly id: ExtensionId;
      readonly relativePath: string;
      readonly content?: string | undefined;
      readonly edits?: ReadonlyArray<ExtensionFilePatch> | undefined;
      readonly reason?: string | undefined;
    }) => Effect.Effect<
      {
        readonly extension: InstalledExtension;
        readonly snapshotId: string;
        readonly filesEdited: ReadonlyArray<string>;
        readonly compiledPath?: string | undefined;
        readonly durationMs?: number | undefined;
      },
      ExtensionOperationError
    >;
    readonly editFiles: (input: {
      readonly id: ExtensionId;
      readonly files: ReadonlyArray<ExtensionFileChange>;
      readonly reason?: string | undefined;
    }) => Effect.Effect<
      {
        readonly extension: InstalledExtension;
        readonly snapshotId: string;
        readonly filesEdited: ReadonlyArray<string>;
        readonly compiledPath?: string | undefined;
        readonly durationMs?: number | undefined;
      },
      ExtensionOperationError
    >;
    readonly exportSource: (input: { readonly id: ExtensionId }) => Effect.Effect<
      {
        readonly id: ExtensionId;
        readonly files: ReadonlyArray<{ readonly relativePath: string; readonly content: string }>;
        readonly totalBytes: number;
      },
      ExtensionOperationError
    >;
    readonly getStorage: (input: {
      readonly id: ExtensionId;
      readonly key?: string | undefined;
    }) => Effect.Effect<
      {
        readonly id: ExtensionId;
        readonly data: Record<string, unknown>;
      },
      ExtensionOperationError
    >;
    readonly setStorage: (input: {
      readonly id: ExtensionId;
      readonly key: string;
      readonly value: unknown;
    }) => Effect.Effect<
      {
        readonly id: ExtensionId;
        readonly data: Record<string, unknown>;
      },
      ExtensionOperationError
    >;
    readonly resolveAsset: (input: {
      readonly id: string;
      readonly version: string;
      readonly relativePath: string;
    }) => Effect.Effect<{ readonly filePath: string; readonly mimeType: string } | null>;
    readonly isExtensionEnabled: (id: ExtensionId) => boolean;
    readonly isToolEnabled: (toolName: string) => boolean;
    readonly changes: Stream.Stream<ExtensionsListResult>;
  }
>()("t3/extensions/ExtensionManagerService") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const architecture = yield* HostProcess.Architecture;
  const homeDirectory = yield* HostProcess.HomeDirectory;
  const env = yield* HostProcess.Environment;
  const random = yield* SecureRandom.SecureRandom;
  const httpClient = yield* HttpClient.HttpClient;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const stateFilePath = path.join(config.stateDir, "extensions.json");
  const extensionsRootDir = path.join(config.stateDir, "extensions");
  const snapshotsRootDir = path.join(config.stateDir, "extension-snapshots");
  const storageRootDir = path.join(config.stateDir, "extension-data");
  const writeSemaphore = yield* Semaphore.make(1);

  const findMonorepoExtensionDir = Effect.fnUntraced(function* (folderName: string) {
    const startDirs = [config.cwd, import.meta.dirname].filter(
      (value): value is string => typeof value === "string" && value.length > 0,
    );
    for (const startDir of startDirs) {
      let current = path.resolve(startDir);
      for (let depth = 0; depth < 7; depth++) {
        const candidate = path.join(current, "extensions", folderName);
        const manifestExists = yield* fs
          .exists(path.join(candidate, MANIFEST_FILENAME))
          .pipe(Effect.orElseSucceed(() => false));
        if (manifestExists) {
          return candidate;
        }
        const parent = path.dirname(current);
        if (parent === current) break;
        current = parent;
      }
    }
    return undefined;
  });

  const readPersistedState = Effect.fnUntraced(function* () {
    const exists = yield* fs.exists(stateFilePath).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return [] as ReadonlyArray<InstalledExtension>;
    const raw = yield* fs.readFileString(stateFilePath).pipe(Effect.orElseSucceed(() => ""));
    if (!raw.trim()) return [] as ReadonlyArray<InstalledExtension>;
    const decoded = yield* decodeExtensionsStateJson(raw).pipe(Effect.option);
    if (Option.isNone(decoded)) return [] as ReadonlyArray<InstalledExtension>;
    const verified: Array<InstalledExtension> = [];
    for (const item of decoded.value.extensions) {
      const installDir = path.join(extensionsRootDir, item.manifest.id, item.manifest.version);
      const manifestExists = yield* fs
        .exists(path.join(installDir, MANIFEST_FILENAME))
        .pipe(Effect.orElseSucceed(() => false));
      if (manifestExists) {
        verified.push(item as InstalledExtension);
      }
    }
    return verified;
  });

  const initialInstalled = yield* readPersistedState();
  const installedRef =
    yield* SubscriptionRef.make<ReadonlyArray<InstalledExtension>>(initialInstalled);

  let enabledExtensionsSet = new Set<string>(
    initialInstalled.filter((ext) => ext.enabled).map((ext) => ext.manifest.id),
  );
  let declaredExtensionTools = new Set<string>(
    initialInstalled.flatMap((ext) => ext.manifest.mcpTools ?? []),
  );
  let enabledExtensionTools = new Set<string>(
    initialInstalled.filter((ext) => ext.enabled).flatMap((ext) => ext.manifest.mcpTools ?? []),
  );

  const syncInMemoryIndices = (list: ReadonlyArray<InstalledExtension>) => {
    enabledExtensionsSet = new Set(list.filter((ext) => ext.enabled).map((ext) => ext.manifest.id));
    declaredExtensionTools = new Set(list.flatMap((ext) => ext.manifest.mcpTools ?? []));
    enabledExtensionTools = new Set(
      list.filter((ext) => ext.enabled).flatMap((ext) => ext.manifest.mcpTools ?? []),
    );
  };

  const persistState = Effect.fnUntraced(function* (list: ReadonlyArray<InstalledExtension>) {
    const encoded = yield* encodeExtensionsStateJson({
      extensions: list as ReadonlyArray<typeof InstalledExtensionsRecord.Type>,
    }).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "install_failed",
            message: "Could not serialize installed extensions registry.",
            cause,
          }),
      ),
    );
    yield* fs.makeDirectory(config.stateDir, { recursive: true }).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "install_failed",
            message: "Could not create extension state directory.",
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: stateFilePath,
      contents: encoded,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "install_failed",
            message: "Could not save installed extensions registry.",
            cause,
          }),
      ),
    );
    syncInMemoryIndices(list);
    yield* SubscriptionRef.set(installedRef, list);
  });

  const readManifestFromDir = Effect.fnUntraced(function* (dirPath: string) {
    const manifestPath = path.join(dirPath, MANIFEST_FILENAME);
    const exists = yield* fs.exists(manifestPath).pipe(Effect.orElseSucceed(() => false));
    if (!exists) {
      return yield* new ExtensionOperationError({
        reason: "invalid_manifest",
        message: `Missing ${MANIFEST_FILENAME} in extension package.`,
      });
    }
    const raw = yield* fs.readFileString(manifestPath).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "invalid_manifest",
            message: `Could not read ${MANIFEST_FILENAME}.`,
            cause,
          }),
      ),
    );
    const manifest = yield* decodeManifestJson(raw).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "invalid_manifest",
            message: `Invalid ${MANIFEST_FILENAME}: ${cause instanceof Error ? cause.message : String(cause)}`,
            cause,
          }),
      ),
    );
    if (
      !validateSafeRelativeEntry(manifest.entry.ui) ||
      !validateSafeRelativeEntry(manifest.entry.source) ||
      !validateSafeRelativeEntry(manifest.entry.css) ||
      !validateSafeRelativeEntry(manifest.entry.server)
    ) {
      return yield* new ExtensionOperationError({
        reason: "invalid_manifest",
        message: "Extension entry paths must stay inside the package directory.",
      });
    }
    const hasSourceEntry =
      Boolean(manifest.entry.source) || isSourceExtensionEntry(manifest.entry.ui);
    if (manifest.entry.source) {
      const sourceExists = yield* fs
        .exists(path.join(dirPath, manifest.entry.source))
        .pipe(Effect.orElseSucceed(() => false));
      if (!sourceExists) {
        return yield* new ExtensionOperationError({
          reason: "invalid_manifest",
          message: `Missing source entry file "${manifest.entry.source}".`,
        });
      }
    }
    if (manifest.entry.ui && !hasSourceEntry) {
      const uiExists = yield* fs
        .exists(path.join(dirPath, manifest.entry.ui))
        .pipe(Effect.orElseSucceed(() => false));
      if (!uiExists) {
        return yield* new ExtensionOperationError({
          reason: "invalid_manifest",
          message: `Missing UI entry file "${manifest.entry.ui}". Build the extension bundle first.`,
        });
      }
    }
    return manifest;
  });

  const copyDirectoryFiltered = Effect.fnUntraced(function* (sourceDir: string, targetDir: string) {
    const resolvedSource = yield* fs.realPath(sourceDir).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "not_found",
            message: `Could not resolve extension source directory: ${sourceDir}`,
            cause,
          }),
      ),
    );
    let totalBytes = 0;
    let totalFiles = 0;
    const queue: Array<readonly [src: string, dest: string]> = [[resolvedSource, targetDir]];

    const mapCopyError = (cause: unknown) =>
      isExtensionOperationError(cause)
        ? cause
        : new ExtensionOperationError({
            reason: "install_failed",
            message: `Failed copying extension directory: ${cause instanceof Error ? cause.message : String(cause)}`,
            cause,
          });

    while (queue.length > 0) {
      const [currentSrc, currentDest] = queue.shift()!;
      yield* fs.makeDirectory(currentDest, { recursive: true }).pipe(Effect.mapError(mapCopyError));
      const entries = yield* fs.readDirectory(currentSrc).pipe(Effect.mapError(mapCopyError));
      for (const entryName of entries) {
        if (SKIP_DIR_NAMES.has(entryName)) continue;
        const srcChild = path.join(currentSrc, entryName);
        const destChild = path.join(currentDest, entryName);
        const linkStat = yield* fs.stat(srcChild).pipe(Effect.option);
        if (Option.isNone(linkStat)) continue;
        const realChild = yield* fs.realPath(srcChild).pipe(Effect.option);
        if (Option.isNone(realChild) || !isWithinRoot(path, realChild.value, resolvedSource)) {
          continue;
        }
        if (linkStat.value.type === "Directory") {
          queue.push([srcChild, destChild]);
        } else if (linkStat.value.type === "File") {
          totalFiles += 1;
          if (totalFiles > MAX_COPY_FILES) {
            return yield* new ExtensionOperationError({
              reason: "install_failed",
              message: `Extension exceeds maximum file count (${MAX_COPY_FILES}).`,
            });
          }
          const bytes = yield* fs.readFile(srcChild).pipe(Effect.mapError(mapCopyError));
          totalBytes += bytes.byteLength;
          if (totalBytes > MAX_COPY_BYTES) {
            return yield* new ExtensionOperationError({
              reason: "install_failed",
              message: `Extension exceeds maximum package size (${Math.round(MAX_COPY_BYTES / (1024 * 1024))} MB).`,
            });
          }
          yield* fs.writeFile(destChild, bytes).pipe(Effect.mapError(mapCopyError));
        }
      }
    }
    return totalBytes;
  });

  const downloadBytes = Effect.fnUntraced(function* (urlString: string) {
    const response = yield* httpClient.execute(HttpClientRequest.get(urlString)).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "download_failed",
            message: `Failed to download extension from ${urlString}.`,
            cause,
          }),
      ),
    );
    const buffer = yield* response.arrayBuffer.pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "download_failed",
            message: `Failed reading response body from ${urlString}.`,
            cause,
          }),
      ),
    );
    if (buffer.byteLength > MAX_DOWNLOAD_BYTES) {
      return yield* new ExtensionOperationError({
        reason: "download_failed",
        message: `Remote extension archive exceeds ${Math.round(MAX_DOWNLOAD_BYTES / (1024 * 1024))} MB limit.`,
      });
    }
    return new Uint8Array(buffer);
  });

  const verifyArchiveIntegrity = Effect.fnUntraced(function* (
    bytes: Uint8Array,
    expectedIntegrity: string | undefined,
  ) {
    if (!expectedIntegrity) return;
    const trimmed = expectedIntegrity.trim();
    if (!trimmed.startsWith("sha256-")) {
      return yield* new ExtensionOperationError({
        reason: "integrity_mismatch",
        message: `Unsupported integrity algorithm: ${trimmed}`,
      });
    }
    const expectedDigest = trimmed.slice("sha256-".length);
    const digestBuffer = yield* Effect.tryPromise({
      try: () => crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
      catch: (cause) =>
        new ExtensionOperationError({
          reason: "integrity_mismatch",
          message: "Failed to compute SHA-256 digest.",
          cause,
        }),
    });
    const digestBytes = new Uint8Array(digestBuffer);
    const actualHex = Array.from(digestBytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const actualBase64 = Buffer.from(digestBytes).toString("base64");
    if (expectedDigest.toLowerCase() !== actualHex && expectedDigest !== actualBase64) {
      return yield* new ExtensionOperationError({
        reason: "integrity_mismatch",
        message: `Extension archive SHA-256 mismatch (expected ${trimmed}, got sha256-${actualHex}).`,
      });
    }
  });

  const stageFromRemoteUrl = Effect.fnUntraced(function* (
    rawUrl: string,
    stagingDir: string,
    options?: {
      readonly expectedIntegrity?: string;
      readonly subpathOverride?: string;
    },
  ) {
    const normalized = yield* Effect.try({
      try: () => normalizeExtensionRemoteUrl(rawUrl),
      catch: (cause) =>
        new ExtensionOperationError({
          reason: "invalid_source",
          message: cause instanceof Error ? cause.message : "Invalid extension URL.",
          cause,
        }),
    });

    yield* fs.makeDirectory(stagingDir, { recursive: true }).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "install_failed",
            message: "Could not create staging directory.",
            cause,
          }),
      ),
    );

    if (normalized.kind === "manifest-json") {
      const bytes = yield* downloadBytes(normalized.downloadUrl);
      const manifestRaw = new TextDecoder().decode(bytes);
      const manifest = yield* decodeManifestJson(manifestRaw).pipe(
        Effect.mapError(
          (cause) =>
            new ExtensionOperationError({
              reason: "invalid_manifest",
              message: "Remote manifest failed schema validation.",
              cause,
            }),
        ),
      );
      yield* fs.writeFileString(path.join(stagingDir, MANIFEST_FILENAME), manifestRaw).pipe(
        Effect.mapError(
          (cause) =>
            new ExtensionOperationError({
              reason: "install_failed",
              message: "Could not write remote manifest file.",
              cause,
            }),
        ),
      );
      const entryFiles = [
        manifest.entry.ui,
        manifest.entry.source,
        manifest.entry.css,
        manifest.entry.server,
      ].filter((value): value is string => value !== undefined && validateSafeRelativeEntry(value));
      let totalSize = bytes.byteLength;
      for (const rel of entryFiles) {
        const assetUrl = new URL(rel, normalized.downloadUrl).toString();
        const assetBytes = yield* downloadBytes(assetUrl);
        totalSize += assetBytes.byteLength;
        const target = path.join(stagingDir, rel);
        yield* fs.makeDirectory(path.dirname(target), { recursive: true }).pipe(
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "install_failed",
                message: `Could not create directory for ${rel}.`,
                cause,
              }),
          ),
        );
        yield* fs.writeFile(target, assetBytes).pipe(
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "install_failed",
                message: `Could not write downloaded asset ${rel}.`,
                cause,
              }),
          ),
        );
      }
      return { rootDir: stagingDir, totalBytes: totalSize };
    }

    const archiveBytes = yield* downloadBytes(normalized.downloadUrl);
    yield* verifyArchiveIntegrity(archiveBytes, options?.expectedIntegrity);
    const archivePath = path.join(stagingDir, "__download.tar.gz");
    const extractDir = path.join(stagingDir, "__extract");
    yield* fs.writeFile(archivePath, archiveBytes).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "archive_invalid",
            message: "Could not write downloaded archive.",
            cause,
          }),
      ),
    );
    yield* fs.makeDirectory(extractDir, { recursive: true }).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "archive_invalid",
            message: "Could not prepare archive extract directory.",
            cause,
          }),
      ),
    );

    const verboseListing = yield* spawner
      .string(
        ChildProcess.make("tar", ["-tvzf", archivePath], {
          env,
          stdin: "ignore",
          stderr: "pipe",
        }),
      )
      .pipe(
        Effect.mapError(
          (cause) =>
            new ExtensionOperationError({
              reason: "archive_invalid",
              message: "Could not inspect downloaded extension archive metadata.",
              cause,
            }),
        ),
      );

    for (const line of verboseListing.split(/\r?\n/)) {
      const trimmedLine = line.trim();
      if (!trimmedLine) continue;
      const entryType = trimmedLine[0];
      if (entryType !== "-" && entryType !== "d") {
        return yield* new ExtensionOperationError({
          reason: "archive_invalid",
          message: `Unsupported archive entry type (${entryType}) rejected: ${trimmedLine}`,
        });
      }
      if (trimmedLine.includes(" -> ") || trimmedLine.includes(" link to ")) {
        return yield* new ExtensionOperationError({
          reason: "archive_invalid",
          message: `Archive symlink or hardlink entry rejected: ${trimmedLine}`,
        });
      }
    }

    const listing = yield* spawner
      .string(
        ChildProcess.make("tar", ["-tzf", archivePath], {
          env,
          stdin: "ignore",
          stderr: "pipe",
        }),
      )
      .pipe(
        Effect.mapError(
          (cause) =>
            new ExtensionOperationError({
              reason: "archive_invalid",
              message: "Could not inspect downloaded extension archive.",
              cause,
            }),
        ),
      );

    for (const entry of listing.split(/\r?\n/)) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      if (
        trimmed.includes("\0") ||
        trimmed.startsWith("/") ||
        trimmed.startsWith("\\") ||
        /^[a-zA-Z]:/.test(trimmed) ||
        trimmed.split(/[\\/]/).includes("..")
      ) {
        return yield* new ExtensionOperationError({
          reason: "archive_invalid",
          message: `Unsafe archive entry path rejected: ${trimmed}`,
        });
      }
    }

    yield* spawner
      .exitCode(
        ChildProcess.make("tar", ["-xzf", archivePath, "-C", extractDir], {
          env,
          stdin: "ignore",
          stderr: "pipe",
        }),
      )
      .pipe(
        Effect.filterOrFail(
          (code) => code === 0,
          (code) =>
            new ExtensionOperationError({
              reason: "archive_invalid",
              message: `Failed extracting extension archive (tar exit code ${String(code)}).`,
            }),
        ),
        Effect.mapError((error) =>
          isExtensionOperationError(error)
            ? error
            : new ExtensionOperationError({
                reason: "archive_invalid",
                message: "tar extraction failed.",
                cause: error,
              }),
        ),
      );

    const resolveExtractedRoot = Effect.fnUntraced(function* () {
      const directManifestExists = yield* fs
        .exists(path.join(extractDir, MANIFEST_FILENAME))
        .pipe(Effect.orElseSucceed(() => false));
      let repoRoot: string | null = directManifestExists ? extractDir : null;
      if (repoRoot === null) {
        const topEntries = yield* fs
          .readDirectory(extractDir)
          .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>));
        for (const child of topEntries) {
          const candidate = path.join(extractDir, child);
          const stat = yield* fs.stat(candidate).pipe(Effect.option);
          if (Option.isSome(stat) && stat.value.type === "Directory") {
            repoRoot = candidate;
            break;
          }
        }
      }
      if (repoRoot === null) {
        return yield* new ExtensionOperationError({
          reason: "invalid_manifest",
          message: `Archive does not contain ${MANIFEST_FILENAME}.`,
        });
      }
      const effectiveSubpath = options?.subpathOverride ?? normalized.subpath;
      if (effectiveSubpath) {
        if (!validateSafeRelativeEntry(effectiveSubpath)) {
          return yield* new ExtensionOperationError({
            reason: "invalid_source",
            message: `Invalid repository subpath: ${effectiveSubpath}`,
          });
        }
        const subDir = path.resolve(repoRoot, effectiveSubpath);
        if (!isWithinRoot(path, subDir, repoRoot)) {
          return yield* new ExtensionOperationError({
            reason: "invalid_source",
            message: `Subpath escapes repository root: ${effectiveSubpath}`,
          });
        }
        const subManifestExists = yield* fs
          .exists(path.join(subDir, MANIFEST_FILENAME))
          .pipe(Effect.orElseSucceed(() => false));
        if (!subManifestExists) {
          return yield* new ExtensionOperationError({
            reason: "invalid_manifest",
            message: `Subpath "${effectiveSubpath}" does not contain ${MANIFEST_FILENAME}.`,
          });
        }
        return subDir;
      }
      const manifestExists = yield* fs
        .exists(path.join(repoRoot, MANIFEST_FILENAME))
        .pipe(Effect.orElseSucceed(() => false));
      if (!manifestExists) {
        return yield* new ExtensionOperationError({
          reason: "invalid_manifest",
          message: `Archive does not contain ${MANIFEST_FILENAME}.`,
        });
      }
      return repoRoot;
    });

    const rootDir = yield* resolveExtractedRoot();
    return { rootDir, totalBytes: archiveBytes.byteLength };
  });

  const buildDevFallbackEntries = Effect.fnUntraced(function* (): Effect.fn.Return<
    ReadonlyArray<ExtensionCatalogEntry>
  > {
    const monorepoDesignDir = yield* findMonorepoExtensionDir("sandbox-design");
    if (!monorepoDesignDir) {
      return [];
    }
    const loaded = yield* readManifestFromDir(monorepoDesignDir).pipe(Effect.option);
    if (Option.isNone(loaded)) {
      return [];
    }
    const manifest = loaded.value;
    const remoteDesignUrl = env.T3CODE_SANDBOX_DESIGN_EXTENSION_URL?.trim();
    return [
      {
        manifest,
        source: { kind: "catalog", extensionId: manifest.id },
        builtInAvailable: true,
        ...(remoteDesignUrl ? { remoteUrl: remoteDesignUrl } : {}),
        localPath: monorepoDesignDir,
        highlights: [
          "Visual canvas with interactive Fabric artboards & Prototype canvas",
          "Live React fiber tree inspection & visual-to-source edits",
          "Agent Design MCP tools enabled only while installed",
        ],
        tier: "official",
        featured: true,
        icon: "palette",
        tags: ["design", "visual-editor", "mcp"],
        surfaces: ["web", "desktop"],
        minSdkVersion: SANDBOX_EXTENSION_SDK_VERSION,
        catalogSource: { type: "local", path: monorepoDesignDir },
      },
    ];
  });

  const getCatalogImpl = Effect.fnUntraced(function* (
    input?: ExtensionsCatalogInput,
  ): Effect.fn.Return<ExtensionsCatalogResult> {
    const devFallbackEntries = yield* buildDevFallbackEntries();
    const overrideUrl = env.SANDBOX_CATALOG_URL?.trim() || env.T3CODE_EXTENSION_CATALOG_URL?.trim();
    const resolved = yield* loadExtensionCatalog({
      fs,
      path,
      httpClient,
      stateDir: config.stateDir,
      ...(overrideUrl ? { overrideUrl } : {}),
      ...(input?.forceRefresh !== undefined ? { forceRefresh: input.forceRefresh } : {}),
      devFallbackEntries,
    });
    return {
      entries: resolved.entries,
      sdkVersion: resolved.sdkVersion,
      catalogSource: resolved.catalogSource,
      ...(resolved.fetchedAt ? { fetchedAt: resolved.fetchedAt } : {}),
      stale: resolved.stale,
      ...(resolved.error ? { error: resolved.error } : {}),
    };
  });

  const resolveCatalogEntry = Effect.fnUntraced(function* (extensionId: ExtensionId) {
    let catalogResult = yield* getCatalogImpl();
    let entry = catalogResult.entries.find((item) => item.manifest.id === extensionId);
    if (!entry && catalogResult.catalogSource === "cache") {
      catalogResult = yield* getCatalogImpl({ forceRefresh: true });
      entry = catalogResult.entries.find((item) => item.manifest.id === extensionId);
    }
    if (!entry) {
      return yield* new ExtensionOperationError({
        reason: "not_found",
        message: `Catalog extension "${extensionId}" was not found.`,
      });
    }
    const compatibility = checkExtensionCompatibility(entry, SANDBOX_EXTENSION_SDK_VERSION);
    if (compatibility !== "compatible") {
      return yield* new ExtensionOperationError({
        reason: "incompatible_sdk",
        message:
          compatibility === "requires-sandbox-update"
            ? `Extension "${entry.manifest.name}" requires Sandbox SDK ${entry.minSdkVersion ?? "newer"} (current: ${SANDBOX_EXTENSION_SDK_VERSION}).`
            : `Extension "${entry.manifest.name}" is not compatible with Sandbox SDK ${SANDBOX_EXTENSION_SDK_VERSION}.`,
      });
    }
    if (entry.localPath) {
      return {
        catalogEntry: entry,
        source: { kind: "local" as const, path: entry.localPath },
      };
    }
    const cs = entry.catalogSource;
    if (cs?.type === "tarball") {
      return {
        catalogEntry: entry,
        source: {
          kind: "url" as const,
          url: cs.url,
          expectedIntegrity: cs.integrity,
          ...(cs.subpath ? { subpathOverride: cs.subpath } : {}),
        },
      };
    }
    if (cs?.type === "git") {
      const url = cs.subpath
        ? `https://github.com/${cs.repo}/tree/${cs.commitSha}/${cs.subpath}`
        : `https://github.com/${cs.repo}/tree/${cs.commitSha}`;
      return {
        catalogEntry: entry,
        source: {
          kind: "url" as const,
          url,
          ...(cs.integrity ? { expectedIntegrity: cs.integrity } : {}),
        },
      };
    }
    if (cs?.type === "manifest") {
      return {
        catalogEntry: entry,
        source: {
          kind: "url" as const,
          url: cs.manifestUrl,
          ...(cs.integrity ? { expectedIntegrity: cs.integrity } : {}),
        },
      };
    }
    if (entry.remoteUrl) {
      return {
        catalogEntry: entry,
        source: { kind: "url" as const, url: entry.remoteUrl },
      };
    }
    return yield* new ExtensionOperationError({
      reason: "not_found",
      message: `Extension "${extensionId}" bundle is not built or hosted yet. Run extension build or install from a URL/local folder.`,
    });
  });

  const resolveSourceAndOutEntries = (manifest: ExtensionManifest) => {
    const sourceEntry =
      manifest.entry.source ??
      (isSourceExtensionEntry(manifest.entry.ui) ? manifest.entry.ui : undefined);
    const outEntry =
      manifest.entry.ui && !isSourceExtensionEntry(manifest.entry.ui)
        ? manifest.entry.ui
        : "dist/ui.mjs";
    return { sourceEntry, outEntry };
  };

  const syncStandaloneCssIfNeeded = Effect.fnUntraced(function* (input: {
    readonly packageDir: string;
    readonly manifest: ExtensionManifest;
    readonly sourceEntry: string;
    readonly emittedPaths: ReadonlyArray<string>;
    readonly editedPaths?: ReadonlySet<string> | undefined;
  }) {
    const cssEntry = input.manifest.entry.css;
    if (!cssEntry) return;
    const cssOutPath = path.resolve(input.packageDir, cssEntry);
    if (input.emittedPaths.includes(cssOutPath)) return;
    const sourceCssEntry = path.join(path.dirname(input.sourceEntry), path.basename(cssEntry));
    const sourceCssPath = path.resolve(input.packageDir, sourceCssEntry);
    if (sourceCssPath === cssOutPath) return;
    const sourceCssExists = yield* fs.exists(sourceCssPath).pipe(Effect.orElseSucceed(() => false));
    if (!sourceCssExists) return;
    if (input.editedPaths) {
      const normalizedEdited = new Set(
        Array.from(input.editedPaths, (rel) => path.resolve(input.packageDir, rel)),
      );
      if (normalizedEdited.has(cssOutPath) && !normalizedEdited.has(sourceCssPath)) {
        return;
      }
    }
    const sourceCss = yield* fs.readFileString(sourceCssPath).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "build_failed",
            message: `Could not read extension stylesheet (${sourceCssEntry}).`,
            cause,
          }),
      ),
    );
    const outCssExists = yield* fs.exists(cssOutPath).pipe(Effect.orElseSucceed(() => false));
    if (outCssExists && /@import\s+["']tailwindcss\b/.test(sourceCss)) {
      return;
    }
    yield* fs.makeDirectory(path.dirname(cssOutPath), { recursive: true }).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "build_failed",
            message: `Could not prepare directory for extension stylesheet (${cssEntry}).`,
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: cssOutPath,
      contents: sourceCss,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "build_failed",
            message: `Could not update compiled extension stylesheet (${cssEntry}).`,
            cause,
          }),
      ),
    );
  });

  const compilePackageIfNeeded = Effect.fnUntraced(function* (
    packageDir: string,
    manifest: ExtensionManifest,
    forceCompile = false,
    editedPaths?: ReadonlySet<string>,
  ) {
    const { sourceEntry, outEntry } = resolveSourceAndOutEntries(manifest);
    if (!sourceEntry) {
      return {
        manifest,
        malleable: false,
        compiledPath: outEntry,
        durationMs: 0,
      };
    }
    const outFullPath = path.join(packageDir, outEntry);
    const outExists = yield* fs.exists(outFullPath).pipe(Effect.orElseSucceed(() => false));
    if (forceCompile || !outExists || isSourceExtensionEntry(manifest.entry.ui)) {
      const compiled = yield* bundleExtensionSource({
        path,
        packageDir,
        sourceRelativePath: sourceEntry,
        outRelativePath: outEntry,
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(HostProcess.Platform, platform),
        Effect.provideService(HostProcess.Architecture, architecture),
      );
      yield* syncStandaloneCssIfNeeded({
        packageDir,
        manifest,
        sourceEntry,
        emittedPaths: compiled.emittedPaths,
        editedPaths,
      });
      const updatedManifest: ExtensionManifest = {
        ...manifest,
        entry: {
          ...manifest.entry,
          source: sourceEntry,
          ui: outEntry,
        },
      };
      const manifestJson = yield* encodeManifestJson(updatedManifest).pipe(
        Effect.mapError(
          (cause) =>
            new ExtensionOperationError({
              reason: "build_failed",
              message: "Could not serialize updated extension manifest.",
              cause,
            }),
        ),
      );
      yield* fs.writeFileString(path.join(packageDir, MANIFEST_FILENAME), manifestJson).pipe(
        Effect.mapError(
          (cause) =>
            new ExtensionOperationError({
              reason: "build_failed",
              message: "Could not update compiled extension manifest.",
              cause,
            }),
        ),
      );
      return {
        manifest: updatedManifest,
        malleable: true,
        compiledPath: compiled.outputPath,
        durationMs: compiled.durationMs,
      };
    }
    return {
      manifest,
      malleable: true,
      compiledPath: outFullPath,
      durationMs: 0,
    };
  });

  const swapDirectoryAtomically = Effect.fnUntraced(function* (
    stagingDir: string,
    targetDir: string,
    reason: "install_failed" | "rollback_failed",
  ) {
    const targetExists = yield* fs.exists(targetDir).pipe(Effect.orElseSucceed(() => false));
    if (!targetExists) {
      yield* fs.rename(stagingDir, targetDir).pipe(
        Effect.mapError(
          (cause) =>
            new ExtensionOperationError({
              reason,
              message: `Could not activate extension package at ${targetDir}.`,
              cause,
            }),
        ),
      );
      return;
    }

    const backupDir = `${targetDir}.backup-${(yield* random.uuidV4()).slice(0, 8)}`;
    yield* fs.rename(targetDir, backupDir).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason,
            message: `Could not back up existing extension package at ${targetDir}.`,
            cause,
          }),
      ),
    );
    const swapped = yield* fs.rename(stagingDir, targetDir).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason,
            message: `Could not activate extension package at ${targetDir}.`,
            cause,
          }),
      ),
      Effect.result,
    );
    if (swapped._tag === "Failure") {
      yield* fs.rename(backupDir, targetDir).pipe(Effect.orElseSucceed(() => undefined));
      return yield* swapped.failure;
    }
    yield* fs.remove(backupDir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
  });

  const install = Effect.fn("ExtensionManagerService.install")(function* (input: {
    readonly source: ExtensionSource;
    readonly approvedPermissions?: ReadonlyArray<ExtensionPermission>;
  }) {
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(installedRef);
        const resolvedCatalog =
          input.source.kind === "catalog"
            ? yield* resolveCatalogEntry(input.source.extensionId)
            : null;
        const resolvedSource = resolvedCatalog ? resolvedCatalog.source : input.source;

        const nonce = yield* random.uuidV4();
        const stagingRoot = path.join(extensionsRootDir, `.staging-${nonce}`);

        const staged = yield* Effect.gen(function* () {
          let rawManifest: ExtensionManifest;
          let copiedBytes: number;
          if (resolvedSource.kind === "local") {
            const expanded = expandHomePath(resolvedSource.path.trim(), homeDirectory);
            const absPath = path.resolve(expanded);
            const stat = yield* fs.stat(absPath).pipe(
              Effect.mapError(
                (cause) =>
                  new ExtensionOperationError({
                    reason: "not_found",
                    message: `Local extension path does not exist: ${absPath}`,
                    cause,
                  }),
              ),
            );
            if (stat.type !== "Directory") {
              return yield* new ExtensionOperationError({
                reason: "invalid_source",
                message: `Local extension source must be a directory: ${absPath}`,
              });
            }
            rawManifest = yield* readManifestFromDir(absPath);
            yield* fs.makeDirectory(stagingRoot, { recursive: true }).pipe(
              Effect.mapError(
                (cause) =>
                  new ExtensionOperationError({
                    reason: "install_failed",
                    message: "Could not create extension staging folder.",
                    cause,
                  }),
              ),
            );
            copiedBytes = yield* copyDirectoryFiltered(absPath, stagingRoot);
          } else if (resolvedSource.kind === "url") {
            const expectedIntegrity =
              "expectedIntegrity" in resolvedSource &&
              typeof resolvedSource.expectedIntegrity === "string"
                ? resolvedSource.expectedIntegrity
                : undefined;
            const subpathOverride =
              "subpathOverride" in resolvedSource &&
              typeof resolvedSource.subpathOverride === "string"
                ? resolvedSource.subpathOverride
                : undefined;
            const remoteStaged = yield* stageFromRemoteUrl(resolvedSource.url, stagingRoot, {
              ...(expectedIntegrity ? { expectedIntegrity } : {}),
              ...(subpathOverride ? { subpathOverride } : {}),
            });
            rawManifest = yield* readManifestFromDir(remoteStaged.rootDir);
            const unpackedDir = path.join(extensionsRootDir, `.unpack-${nonce}`);
            copiedBytes = yield* copyDirectoryFiltered(remoteStaged.rootDir, unpackedDir);
            yield* fs
              .remove(stagingRoot, { recursive: true })
              .pipe(Effect.orElseSucceed(() => undefined));
            yield* fs.rename(unpackedDir, stagingRoot).pipe(
              Effect.mapError(
                (cause) =>
                  new ExtensionOperationError({
                    reason: "install_failed",
                    message: "Could not finalize unpacked remote extension.",
                    cause,
                  }),
              ),
            );
          } else {
            return yield* new ExtensionOperationError({
              reason: "invalid_source",
              message: "Unexpected nested catalog source.",
            });
          }

          if (resolvedCatalog) {
            const expected = resolvedCatalog.catalogEntry.manifest;
            if (rawManifest.id !== expected.id || rawManifest.version !== expected.version) {
              return yield* new ExtensionOperationError({
                reason: "invalid_manifest",
                message: `Downloaded manifest (${rawManifest.id}@${rawManifest.version}) does not match catalog entry (${expected.id}@${expected.version}).`,
              });
            }
          }

          if (input.approvedPermissions !== undefined) {
            const approvedSet = new Set(input.approvedPermissions);
            const unapproved = rawManifest.permissions.filter((perm) => !approvedSet.has(perm));
            if (unapproved.length > 0) {
              return yield* new ExtensionOperationError({
                reason: "permission_mismatch",
                message: `Extension "${rawManifest.name}" requests unapproved permissions: ${unapproved.join(", ")}`,
              });
            }
          } else {
            const unapprovedHighRisk = rawManifest.permissions.filter((perm) =>
              HIGH_RISK_PERMISSIONS.has(perm),
            );
            if (unapprovedHighRisk.length > 0) {
              return yield* new ExtensionOperationError({
                reason: "permission_mismatch",
                message: `Extension "${rawManifest.name}" requires explicit approval for sensitive permissions: ${unapprovedHighRisk.join(", ")}`,
              });
            }
          }

          const compiled = yield* compilePackageIfNeeded(stagingRoot, rawManifest, false);
          return {
            manifest: compiled.manifest,
            malleable: compiled.malleable,
            bundleSizeBytes: copiedBytes,
          };
        }).pipe(
          Effect.onError(() =>
            fs.remove(stagingRoot, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined)),
          ),
        );

        const extIdDir = path.join(extensionsRootDir, staged.manifest.id);
        const targetDir = path.join(extIdDir, staged.manifest.version);
        yield* fs.makeDirectory(extIdDir, { recursive: true }).pipe(
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "install_failed",
                message: `Could not create directory for ${staged.manifest.id}.`,
                cause,
              }),
          ),
        );

        const existing = current.find((item) => item.manifest.id === staged.manifest.id);
        let finalManifest = staged.manifest;
        let finalMalleable = staged.malleable;
        if (existing) {
          const existingDir = path.join(extIdDir, existing.manifest.version);
          const existingDirPresent = yield* fs
            .exists(existingDir)
            .pipe(Effect.orElseSucceed(() => false));
          if (existingDirPresent) {
            yield* saveSnapshotInternal(
              existing,
              existingDir,
              `Before update to v${staged.manifest.version}`,
            ).pipe(Effect.orElseSucceed(() => ""));

            const trackerPath = path.join(extIdDir, CUSTOMIZATIONS_TRACKER_FILENAME);
            const trackerRaw = yield* fs
              .readFileString(trackerPath)
              .pipe(Effect.orElseSucceed(() => ""));
            if (trackerRaw.trim()) {
              const decodedTracker = yield* decodeCustomizationsTracker(trackerRaw).pipe(
                Effect.option,
              );
              const tracker = Option.isSome(decodedTracker) ? decodedTracker.value : null;
              if (tracker && tracker.customizedPaths.length > 0) {
                const carryStaging = path.join(extensionsRootDir, `.carry-${nonce}`);
                const carriedResult = yield* Effect.gen(function* () {
                  yield* fs.makeDirectory(carryStaging, { recursive: true });
                  yield* copyDirectoryFiltered(stagingRoot, carryStaging);
                  let carriedAny = false;
                  const nextBaseHashes: Record<string, string> = { ...tracker.baseHashes };
                  for (const relPath of tracker.customizedPaths) {
                    const userFile = path.join(existingDir, relPath);
                    const userExists = yield* fs
                      .exists(userFile)
                      .pipe(Effect.orElseSucceed(() => false));
                    if (!userExists) continue;
                    const userBytes = yield* fs.readFile(userFile);
                    const destFile = path.join(carryStaging, relPath);
                    const destExists = yield* fs
                      .exists(destFile)
                      .pipe(Effect.orElseSucceed(() => false));
                    const baseHash = tracker.baseHashes[relPath];
                    if (!destExists) {
                      yield* fs.makeDirectory(path.dirname(destFile), { recursive: true });
                      yield* fs.writeFile(destFile, userBytes);
                      carriedAny = true;
                    } else {
                      const upstreamBytes = yield* fs.readFile(destFile);
                      const upstreamHash = yield* Effect.promise(() =>
                        sha256HexOfBytes(upstreamBytes),
                      );
                      if (baseHash && baseHash === upstreamHash) {
                        yield* fs.writeFile(destFile, userBytes);
                        carriedAny = true;
                      } else {
                        const backupFile = path.join(carryStaging, ".sandbox-user-backup", relPath);
                        yield* fs.makeDirectory(path.dirname(backupFile), { recursive: true });
                        yield* fs.writeFile(backupFile, userBytes);
                        nextBaseHashes[relPath] = upstreamHash;
                      }
                    }
                  }
                  if (!carriedAny) {
                    return null;
                  }
                  const recompiled = yield* compilePackageIfNeeded(
                    carryStaging,
                    staged.manifest,
                    false,
                  );
                  const encodedTracker = yield* encodeCustomizationsTracker({
                    customizedPaths: tracker.customizedPaths,
                    baseHashes: nextBaseHashes,
                  });
                  yield* fs
                    .writeFileString(trackerPath, encodedTracker)
                    .pipe(Effect.orElseSucceed(() => undefined));
                  return { carryStaging, recompiled };
                }).pipe(
                  Effect.catch(() =>
                    fs.remove(carryStaging, { recursive: true }).pipe(
                      Effect.orElseSucceed(() => undefined),
                      Effect.as(null),
                    ),
                  ),
                );
                if (carriedResult) {
                  yield* fs
                    .remove(stagingRoot, { recursive: true })
                    .pipe(Effect.orElseSucceed(() => undefined));
                  const renamed = yield* fs.rename(carriedResult.carryStaging, stagingRoot).pipe(
                    Effect.as(true),
                    Effect.orElseSucceed(() => false),
                  );
                  if (renamed) {
                    finalManifest = carriedResult.recompiled.manifest;
                    finalMalleable = carriedResult.recompiled.malleable;
                  }
                } else {
                  yield* fs
                    .remove(carryStaging, { recursive: true })
                    .pipe(Effect.orElseSucceed(() => undefined));
                }
              }
            }
          }
        }

        yield* swapDirectoryAtomically(stagingRoot, targetDir, "install_failed").pipe(
          Effect.onError(() =>
            fs.remove(stagingRoot, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined)),
          ),
        );

        const now = DateTime.formatIso(yield* DateTime.now);
        const catalogEntry = resolvedCatalog?.catalogEntry;
        const catalogSource = catalogEntry?.catalogSource;
        const sourceRepo =
          catalogSource?.type === "git" ? catalogSource.repo : catalogEntry?.repositoryUrl;
        const sourceCommitSha = catalogSource?.type === "git" ? catalogSource.commitSha : undefined;
        const sourceIntegrity =
          catalogSource && "integrity" in catalogSource ? catalogSource.integrity : undefined;
        const installedRecord: InstalledExtension = {
          manifest: finalManifest,
          enabled: true,
          source: input.source,
          installedAt: existing?.installedAt ?? now,
          updatedAt: now,
          assetBasePath: `/api/extensions/${encodeURIComponent(finalManifest.id)}/${encodeURIComponent(finalManifest.version)}`,
          bundleSizeBytes: staged.bundleSizeBytes,
          ...(finalMalleable ? { malleable: true } : {}),
          ...(sourceRepo ? { sourceRepo } : {}),
          ...(sourceCommitSha ? { sourceCommitSha } : {}),
          ...(sourceIntegrity ? { sourceIntegrity } : {}),
          ...(catalogEntry?.tier ? { catalogTier: catalogEntry.tier } : {}),
        };

        const nextList = [
          ...current.filter((item) => item.manifest.id !== finalManifest.id),
          installedRecord,
        ].toSorted((a, b) => a.manifest.name.localeCompare(b.manifest.name));

        yield* persistState(nextList);

        const versionEntries = yield* fs
          .readDirectory(extIdDir)
          .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>));
        for (const entry of versionEntries) {
          if (entry !== finalManifest.version && entry !== CUSTOMIZATIONS_TRACKER_FILENAME) {
            yield* fs
              .remove(path.join(extIdDir, entry), { recursive: true })
              .pipe(Effect.orElseSucceed(() => undefined));
          }
        }

        return { extension: installedRecord, extensions: nextList };
      }),
    );
  });

  const uninstall = Effect.fn("ExtensionManagerService.uninstall")(function* (input: {
    readonly id: ExtensionId;
  }) {
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(installedRef);
        const existing = current.find((item) => item.manifest.id === input.id);
        if (!existing) {
          return yield* new ExtensionOperationError({
            reason: "not_found",
            message: `Extension "${input.id}" is not installed.`,
          });
        }
        const nextList = current.filter((item) => item.manifest.id !== input.id);
        yield* persistState(nextList);
        const extDir = path.join(extensionsRootDir, input.id);
        const extSnapshotsDir = path.join(snapshotsRootDir, input.id);
        const extDataDir = path.join(storageRootDir, input.id);
        const extDataFile = path.join(storageRootDir, `${input.id}.json`);
        yield* fs.remove(extDir, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined));
        yield* fs
          .remove(extSnapshotsDir, { recursive: true })
          .pipe(Effect.orElseSucceed(() => undefined));
        yield* fs
          .remove(extDataDir, { recursive: true })
          .pipe(Effect.orElseSucceed(() => undefined));
        yield* fs
          .remove(extDataFile, { recursive: true })
          .pipe(Effect.orElseSucceed(() => undefined));
        return { removedId: input.id, extensions: nextList };
      }),
    );
  });

  const setEnabled = Effect.fn("ExtensionManagerService.setEnabled")(function* (input: {
    readonly id: ExtensionId;
    readonly enabled: boolean;
  }) {
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(installedRef);
        const existing = current.find((item) => item.manifest.id === input.id);
        if (!existing) {
          return yield* new ExtensionOperationError({
            reason: "not_found",
            message: `Extension "${input.id}" is not installed.`,
          });
        }
        const now = DateTime.formatIso(yield* DateTime.now);
        const updated: InstalledExtension = {
          ...existing,
          enabled: input.enabled,
          updatedAt: now,
        };
        const nextList = current.map((item) => (item.manifest.id === input.id ? updated : item));
        yield* persistState(nextList);
        return { extension: updated, extensions: nextList };
      }),
    );
  });

  const resolveAsset = Effect.fn("ExtensionManagerService.resolveAsset")(function* (input: {
    readonly id: string;
    readonly version: string;
    readonly relativePath: string;
  }) {
    const installed = yield* SubscriptionRef.get(installedRef);
    const match = installed.find(
      (item) =>
        item.manifest.id === input.id && item.manifest.version === input.version && item.enabled,
    );
    if (!match) return null;

    if (!validateSafeRelativeEntry(input.relativePath) || input.relativePath.length === 0) {
      return null;
    }

    const baseDir = path.resolve(extensionsRootDir, match.manifest.id, match.manifest.version);
    const candidate = path.resolve(baseDir, input.relativePath.replace(/^[/\\]+/, ""));
    if (!isWithinRoot(path, candidate, baseDir)) return null;

    const realCandidate = yield* fs.realPath(candidate).pipe(Effect.option);
    const realBase = yield* fs.realPath(baseDir).pipe(Effect.option);
    if (Option.isNone(realCandidate) || Option.isNone(realBase)) return null;
    if (!isWithinRoot(path, realCandidate.value, realBase.value)) return null;

    const stat = yield* fs.stat(realCandidate.value).pipe(Effect.option);
    if (Option.isNone(stat) || stat.value.type !== "File") return null;

    return {
      filePath: realCandidate.value,
      mimeType: mimeTypeForExtensionAsset(path, realCandidate.value),
    };
  });

  const snapshotMetaFile = "snapshot.json";

  const findInstalledOrFail = Effect.fnUntraced(function* (id: ExtensionId) {
    const current = yield* SubscriptionRef.get(installedRef);
    const existing = current.find((item) => item.manifest.id === id);
    if (!existing) {
      return yield* new ExtensionOperationError({
        reason: "not_found",
        message: `Extension "${id}" is not installed.`,
      });
    }
    const extDir = path.join(extensionsRootDir, existing.manifest.id, existing.manifest.version);
    return { existing, current, extDir };
  });

  const saveSnapshotInternal = Effect.fnUntraced(function* (
    existing: InstalledExtension,
    extDir: string,
    reason: string,
  ) {
    const nowMillis = yield* Clock.currentTimeMillis;
    const snapshotId = `${nowMillis}-${(yield* random.uuidV4()).slice(0, 8)}`;
    const snapshotDir = path.join(snapshotsRootDir, existing.manifest.id, snapshotId);
    const filesDir = path.join(snapshotDir, "files");
    yield* copyDirectoryFiltered(extDir, filesDir);
    const createdAt = DateTime.formatIso(yield* DateTime.now);
    const metaContents = yield* encodeSnapshotMetaJson({ id: snapshotId, createdAt, reason }).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "install_failed",
            message: "Could not serialize extension snapshot metadata.",
            cause,
          }),
      ),
    );
    yield* writeFileStringAtomically({
      filePath: path.join(snapshotDir, snapshotMetaFile),
      contents: metaContents,
    }).pipe(
      Effect.provideService(FileSystem.FileSystem, fs),
      Effect.provideService(Path.Path, path),
      Effect.provideService(HostProcess.Platform, platform),
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "install_failed",
            message: "Could not save extension snapshot metadata.",
            cause,
          }),
      ),
    );
    const extSnapshotsDir = path.join(snapshotsRootDir, existing.manifest.id);
    const entries = yield* fs
      .readDirectory(extSnapshotsDir)
      .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>));
    const sorted = entries.toSorted().toReversed();
    for (const stale of sorted.slice(MAX_EXTENSION_SNAPSHOTS)) {
      yield* fs
        .remove(path.join(extSnapshotsDir, stale), { recursive: true })
        .pipe(Effect.orElseSucceed(() => undefined));
    }
    return snapshotId;
  });

  const listSnapshotsInternal = Effect.fnUntraced(function* (id: ExtensionId) {
    const extSnapshotsDir = path.join(snapshotsRootDir, id);
    const exists = yield* fs.exists(extSnapshotsDir).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return [] as Array<{ id: string; createdAt: string; reason: string }>;
    const entries = yield* fs
      .readDirectory(extSnapshotsDir)
      .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>));
    const items: Array<{ id: string; createdAt: string; reason: string }> = [];
    for (const entry of entries) {
      const raw = yield* fs
        .readFileString(path.join(extSnapshotsDir, entry, snapshotMetaFile))
        .pipe(Effect.orElseSucceed(() => ""));
      if (!raw) continue;
      const decoded = yield* decodeSnapshotMetaJson(raw).pipe(Effect.option);
      if (Option.isSome(decoded)) {
        items.push({
          id: decoded.value.id,
          createdAt: decoded.value.createdAt,
          reason: decoded.value.reason,
        });
      }
    }
    return items.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  const rebuild = Effect.fn("ExtensionManagerService.rebuild")(function* (input: {
    readonly id: ExtensionId;
  }) {
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const { existing, current, extDir } = yield* findInstalledOrFail(input.id);
        const manifest = yield* readManifestFromDir(extDir);
        const compiled = yield* compilePackageIfNeeded(extDir, manifest, true);
        if (!compiled.malleable) {
          return yield* new ExtensionOperationError({
            reason: "build_failed",
            message: `Extension "${input.id}" does not declare a source entry to rebuild.`,
          });
        }
        const now = DateTime.formatIso(yield* DateTime.now);
        const updated: InstalledExtension = {
          ...existing,
          manifest: compiled.manifest,
          updatedAt: now,
          malleable: true,
        };
        const nextList = current.map((item) => (item.manifest.id === input.id ? updated : item));
        yield* persistState(nextList);
        return {
          extension: updated,
          extensions: nextList,
          compiledPath: compiled.compiledPath,
          durationMs: compiled.durationMs,
        };
      }),
    );
  });

  const rollback = Effect.fn("ExtensionManagerService.rollback")(function* (input: {
    readonly id: ExtensionId;
    readonly snapshotId?: string | undefined;
  }) {
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const { existing, current, extDir } = yield* findInstalledOrFail(input.id);
        const snapshots = yield* listSnapshotsInternal(input.id);
        const target = input.snapshotId
          ? snapshots.find((s) => s.id === input.snapshotId)
          : snapshots[0];
        if (!target) {
          return yield* new ExtensionOperationError({
            reason: "rollback_failed",
            message: input.snapshotId
              ? `Snapshot "${input.snapshotId}" was not found for "${input.id}".`
              : `No restore points available for "${input.id}".`,
          });
        }
        const snapshotFilesDir = path.join(snapshotsRootDir, input.id, target.id, "files");
        const exists = yield* fs.exists(snapshotFilesDir).pipe(Effect.orElseSucceed(() => false));
        if (!exists) {
          return yield* new ExtensionOperationError({
            reason: "rollback_failed",
            message: `Snapshot files missing for "${target.id}".`,
          });
        }
        const stagingRestore = path.join(
          extensionsRootDir,
          `.restore-${(yield* random.uuidV4()).slice(0, 8)}`,
        );
        const compiled = yield* Effect.gen(function* () {
          yield* copyDirectoryFiltered(snapshotFilesDir, stagingRestore);
          const manifest = yield* readManifestFromDir(stagingRestore);
          return yield* compilePackageIfNeeded(stagingRestore, manifest, false);
        }).pipe(
          Effect.onError(() =>
            fs
              .remove(stagingRestore, { recursive: true })
              .pipe(Effect.orElseSucceed(() => undefined)),
          ),
        );
        yield* saveSnapshotInternal(existing, extDir, `Before rollback to ${target.id}`);
        yield* swapDirectoryAtomically(stagingRestore, extDir, "rollback_failed").pipe(
          Effect.onError(() =>
            fs
              .remove(stagingRestore, { recursive: true })
              .pipe(Effect.orElseSucceed(() => undefined)),
          ),
        );
        const now = DateTime.formatIso(yield* DateTime.now);
        const updated: InstalledExtension = {
          ...existing,
          manifest: compiled.manifest,
          updatedAt: now,
          ...(compiled.malleable ? { malleable: true } : {}),
        };
        const nextList = current.map((item) => (item.manifest.id === input.id ? updated : item));
        yield* persistState(nextList);
        return {
          extension: updated,
          extensions: nextList,
          restoredSnapshotId: target.id,
        };
      }),
    );
  });

  const listSnapshots = Effect.fn("ExtensionManagerService.listSnapshots")(function* (input: {
    readonly id: ExtensionId;
  }) {
    yield* findInstalledOrFail(input.id);
    return yield* listSnapshotsInternal(input.id);
  });

  const listFiles = Effect.fn("ExtensionManagerService.listFiles")(function* (input: {
    readonly id: ExtensionId;
  }) {
    const { extDir } = yield* findInstalledOrFail(input.id);
    const resolvedBase = yield* fs.realPath(extDir).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "not_found",
            message: `Extension directory not found for "${input.id}".`,
            cause,
          }),
      ),
    );
    const collected: Array<string> = [];
    const queue: Array<string> = [resolvedBase];
    while (queue.length > 0 && collected.length < MAX_COPY_FILES) {
      const currentDir = queue.shift()!;
      const entries = yield* fs
        .readDirectory(currentDir)
        .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>));
      for (const name of entries) {
        if (SKIP_DIR_NAMES.has(name)) continue;
        const full = path.join(currentDir, name);
        const stat = yield* fs.stat(full).pipe(Effect.option);
        if (Option.isNone(stat)) continue;
        if (stat.value.type === "Directory") {
          queue.push(full);
        } else if (stat.value.type === "File") {
          collected.push(path.relative(resolvedBase, full).replace(/\\/g, "/"));
        }
      }
    }
    return collected.toSorted();
  });

  const readFile = Effect.fn("ExtensionManagerService.readFile")(function* (input: {
    readonly id: ExtensionId;
    readonly relativePath: string;
  }) {
    if (!validateSafeRelativeEntry(input.relativePath) || !input.relativePath.trim()) {
      return yield* new ExtensionOperationError({
        reason: "invalid_source",
        message: `Invalid relative path: ${input.relativePath}`,
      });
    }
    const { extDir } = yield* findInstalledOrFail(input.id);
    const base = path.resolve(extDir);
    const target = path.resolve(base, input.relativePath);
    if (!isWithinRoot(path, target, base)) {
      return yield* new ExtensionOperationError({
        reason: "invalid_source",
        message: `Path escapes extension directory: ${input.relativePath}`,
      });
    }
    return yield* fs.readFileString(target).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "not_found",
            message: `Could not read "${input.relativePath}" in "${input.id}".`,
            cause,
          }),
      ),
    );
  });

  const validateAndNormalizeEditPath = Effect.fnUntraced(function* (
    realBase: string,
    relativePath: string,
  ) {
    if (!validateSafeRelativeEntry(relativePath) || !relativePath.trim()) {
      return yield* new ExtensionOperationError({
        reason: "invalid_source",
        message: `Invalid relative path: ${relativePath}`,
      });
    }
    const target = path.resolve(realBase, relativePath);
    if (!isWithinRoot(path, target, realBase)) {
      return yield* new ExtensionOperationError({
        reason: "invalid_source",
        message: `Path escapes extension directory: ${relativePath}`,
      });
    }
    let ancestor = target;
    while (true) {
      const exists = yield* fs.exists(ancestor).pipe(Effect.orElseSucceed(() => false));
      if (exists) {
        const realAncestor = yield* fs.realPath(ancestor).pipe(
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "invalid_source",
                message: `Could not resolve path "${relativePath}".`,
                cause,
              }),
          ),
        );
        if (!isWithinRoot(path, realAncestor, realBase)) {
          return yield* new ExtensionOperationError({
            reason: "invalid_source",
            message: `Path escapes extension directory: ${relativePath}`,
          });
        }
        break;
      }
      const parent = path.dirname(ancestor);
      if (parent === ancestor) {
        return yield* new ExtensionOperationError({
          reason: "invalid_source",
          message: `Path escapes extension directory: ${relativePath}`,
        });
      }
      ancestor = parent;
    }
    return path.relative(realBase, target).replace(/\\/g, "/");
  });

  const validateManifestEdit = Effect.fnUntraced(function* (
    existing: InstalledExtension,
    nextContent: string,
  ) {
    const proposedManifest = yield* decodeManifestJson(nextContent).pipe(
      Effect.mapError(
        (cause) =>
          new ExtensionOperationError({
            reason: "invalid_manifest",
            message: `Invalid ${MANIFEST_FILENAME}: ${cause instanceof Error ? cause.message : String(cause)}`,
            cause,
          }),
      ),
    );
    if (proposedManifest.id !== existing.manifest.id) {
      return yield* new ExtensionOperationError({
        reason: "invalid_manifest",
        message: "Cannot change extension id via editFile.",
      });
    }
    const existingPerms = new Set(existing.manifest.permissions);
    const addedPerms = proposedManifest.permissions.filter((perm) => !existingPerms.has(perm));
    if (addedPerms.length > 0) {
      return yield* new ExtensionOperationError({
        reason: "permission_mismatch",
        message: `Cannot add permissions without re-approval: ${addedPerms.join(", ")}`,
      });
    }
    if (proposedManifest.entry.server !== existing.manifest.entry.server) {
      return yield* new ExtensionOperationError({
        reason: "permission_mismatch",
        message: "Cannot modify extension server entry without re-approval.",
      });
    }
  });

  const editFiles = Effect.fn("ExtensionManagerService.editFiles")(function* (input: {
    readonly id: ExtensionId;
    readonly files: ReadonlyArray<ExtensionFileChange>;
    readonly reason?: string | undefined;
  }) {
    if (input.files.length === 0) {
      return yield* new ExtensionOperationError({
        reason: "invalid_source",
        message: "At least one file change is required.",
      });
    }
    for (const file of input.files) {
      const hasContent = file.content !== undefined;
      const hasEdits = file.edits !== undefined && file.edits.length > 0;
      if (hasContent === hasEdits) {
        return yield* new ExtensionOperationError({
          reason: "invalid_source",
          message: `File "${file.relativePath}" must specify either "content" or non-empty "edits" (not both).`,
        });
      }
    }
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        const { existing, current, extDir } = yield* findInstalledOrFail(input.id);
        const base = path.resolve(extDir);
        const realBase = yield* fs.realPath(base).pipe(
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "not_found",
                message: `Extension directory not found for "${input.id}".`,
                cause,
              }),
          ),
        );
        const prepared: Array<{
          readonly normalizedRelPath: string;
          readonly relativePath: string;
          readonly content?: string | undefined;
          readonly edits?: ReadonlyArray<ExtensionFilePatch> | undefined;
        }> = [];
        for (const file of input.files) {
          const normalizedRelPath = yield* validateAndNormalizeEditPath(
            realBase,
            file.relativePath,
          );
          prepared.push({
            normalizedRelPath,
            relativePath: file.relativePath,
            content: file.content,
            edits: file.edits,
          });
        }
        const stagingEdit = path.join(
          extensionsRootDir,
          `.edit-${(yield* random.uuidV4()).slice(0, 8)}`,
        );
        const compiled = yield* Effect.gen(function* () {
          yield* copyDirectoryFiltered(extDir, stagingEdit);
          for (const change of prepared) {
            const stagedTarget = path.resolve(stagingEdit, change.normalizedRelPath);
            let nextContent: string;
            if (change.edits !== undefined) {
              const existingContent = yield* fs.readFileString(stagedTarget).pipe(
                Effect.mapError(
                  (cause) =>
                    new ExtensionOperationError({
                      reason: "not_found",
                      message: `Could not read "${change.relativePath}" to apply edits.`,
                      cause,
                    }),
                ),
              );
              const patched = applyExtensionFilePatches(
                existingContent,
                change.edits,
                change.relativePath,
              );
              if (!patched.ok) {
                return yield* new ExtensionOperationError({
                  reason: "invalid_source",
                  message: patched.error,
                });
              }
              nextContent = patched.content;
            } else {
              nextContent = change.content!;
            }
            if (change.normalizedRelPath === MANIFEST_FILENAME) {
              yield* validateManifestEdit(existing, nextContent);
            }
            yield* fs.makeDirectory(path.dirname(stagedTarget), { recursive: true }).pipe(
              Effect.mapError(
                (cause) =>
                  new ExtensionOperationError({
                    reason: "install_failed",
                    message: `Could not prepare directory for "${change.relativePath}".`,
                    cause,
                  }),
              ),
            );
            yield* writeFileStringAtomically({
              filePath: stagedTarget,
              contents: nextContent,
            }).pipe(
              Effect.provideService(FileSystem.FileSystem, fs),
              Effect.provideService(Path.Path, path),
              Effect.provideService(HostProcess.Platform, platform),
              Effect.mapError(
                (cause) =>
                  new ExtensionOperationError({
                    reason: "install_failed",
                    message: `Could not write "${change.relativePath}".`,
                    cause,
                  }),
              ),
            );
          }
          const manifest = yield* readManifestFromDir(stagingEdit);
          const editedPaths = new Set(prepared.map((entry) => entry.normalizedRelPath));
          return yield* compilePackageIfNeeded(stagingEdit, manifest, true, editedPaths);
        }).pipe(
          Effect.onError(() =>
            fs.remove(stagingEdit, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined)),
          ),
        );
        const filesEdited = Array.from(new Set(prepared.map((entry) => entry.normalizedRelPath)));
        const defaultReason =
          filesEdited.length === 1
            ? `Edit ${filesEdited[0]}`
            : `Edit ${filesEdited.length} files (${filesEdited.slice(0, 3).join(", ")}${filesEdited.length > 3 ? ", …" : ""})`;
        const trackerPath = path.join(
          extensionsRootDir,
          existing.manifest.id,
          CUSTOMIZATIONS_TRACKER_FILENAME,
        );
        yield* Effect.gen(function* () {
          const prevRaw = yield* fs
            .readFileString(trackerPath)
            .pipe(Effect.orElseSucceed(() => ""));
          const prevDecoded = prevRaw.trim()
            ? yield* decodeCustomizationsTracker(prevRaw).pipe(Effect.option)
            : Option.none();
          const prevPaths: ReadonlyArray<string> = Option.isSome(prevDecoded)
            ? prevDecoded.value.customizedPaths
            : [];
          const prevHashes: Record<string, string> = Option.isSome(prevDecoded)
            ? { ...prevDecoded.value.baseHashes }
            : {};
          const pathSet = new Set(prevPaths);
          for (const relPath of filesEdited) {
            pathSet.add(relPath);
            if (!(relPath in prevHashes)) {
              const preFile = path.join(extDir, relPath);
              const preExists = yield* fs.exists(preFile).pipe(Effect.orElseSucceed(() => false));
              if (preExists) {
                const preBytes = yield* fs.readFile(preFile);
                prevHashes[relPath] = yield* Effect.promise(() => sha256HexOfBytes(preBytes));
              } else {
                prevHashes[relPath] = "__new__";
              }
            }
          }
          const encodedTracker = yield* encodeCustomizationsTracker({
            customizedPaths: Array.from(pathSet),
            baseHashes: prevHashes,
          });
          yield* fs.writeFileString(trackerPath, encodedTracker);
        }).pipe(Effect.orElseSucceed(() => undefined));

        const snapshotId = yield* saveSnapshotInternal(
          existing,
          extDir,
          input.reason?.trim() || defaultReason,
        );
        yield* swapDirectoryAtomically(stagingEdit, extDir, "install_failed").pipe(
          Effect.onError(() =>
            fs.remove(stagingEdit, { recursive: true }).pipe(Effect.orElseSucceed(() => undefined)),
          ),
        );
        const now = DateTime.formatIso(yield* DateTime.now);
        const updated: InstalledExtension = {
          ...existing,
          manifest: compiled.manifest,
          updatedAt: now,
          ...(compiled.malleable ? { malleable: true } : {}),
        };
        const nextList = current.map((item) => (item.manifest.id === input.id ? updated : item));
        yield* persistState(nextList);
        return {
          extension: updated,
          snapshotId,
          filesEdited,
          ...(compiled.malleable
            ? { compiledPath: compiled.compiledPath, durationMs: compiled.durationMs }
            : {}),
        };
      }),
    );
  });

  const editFile = Effect.fn("ExtensionManagerService.editFile")(function* (input: {
    readonly id: ExtensionId;
    readonly relativePath: string;
    readonly content?: string | undefined;
    readonly edits?: ReadonlyArray<ExtensionFilePatch> | undefined;
    readonly reason?: string | undefined;
  }) {
    return yield* editFiles({
      id: input.id,
      files: [
        {
          relativePath: input.relativePath,
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.edits !== undefined ? { edits: input.edits } : {}),
        },
      ],
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
    });
  });

  const exportSource = Effect.fn("ExtensionManagerService.exportSource")(function* (input: {
    readonly id: ExtensionId;
  }) {
    const MAX_EXPORT_BYTES = 2 * 1024 * 1024;
    const BINARY_EXT_PATTERN =
      /\.(?:png|jpe?g|gif|webp|ico|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|zip|tar|gz|wasm|exe|dll|so|dylib|node|asar)$/i;
    const allFiles = yield* listFiles({ id: input.id });
    const exported: Array<{ readonly relativePath: string; readonly content: string }> = [];
    let totalBytes = 0;
    for (const rel of allFiles) {
      if (
        rel.startsWith("dist/") ||
        rel.startsWith("build/") ||
        rel.startsWith(".git/") ||
        BINARY_EXT_PATTERN.test(rel)
      ) {
        continue;
      }
      const content = yield* readFile({ id: input.id, relativePath: rel });
      const size = Buffer.byteLength(content, "utf8");
      if (totalBytes + size > MAX_EXPORT_BYTES) {
        return yield* new ExtensionOperationError({
          reason: "invalid_source",
          message: `Extension "${input.id}" source exceeds ${MAX_EXPORT_BYTES} byte sync limit.`,
        });
      }
      totalBytes += size;
      exported.push({ relativePath: rel, content });
    }
    return {
      id: input.id,
      files: exported,
      totalBytes,
    };
  });

  const readStorageFile = Effect.fnUntraced(function* (id: ExtensionId) {
    const filePath = path.join(storageRootDir, `${id}.json`);
    const exists = yield* fs.exists(filePath).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return {} as Record<string, unknown>;
    const raw = yield* fs.readFileString(filePath).pipe(Effect.orElseSucceed(() => ""));
    if (!raw.trim()) return {} as Record<string, unknown>;
    const decoded = yield* decodeStorageJson(raw).pipe(Effect.option);
    return Option.isSome(decoded)
      ? ({ ...decoded.value } as Record<string, unknown>)
      : ({} as Record<string, unknown>);
  });

  const getStorage = Effect.fn("ExtensionManagerService.getStorage")(function* (input: {
    readonly id: ExtensionId;
    readonly key?: string | undefined;
  }) {
    yield* findInstalledOrFail(input.id);
    const data = yield* readStorageFile(input.id);
    if (input.key !== undefined) {
      return {
        id: input.id,
        data: input.key in data ? { [input.key]: data[input.key] } : {},
      };
    }
    return { id: input.id, data };
  });

  const setStorage = Effect.fn("ExtensionManagerService.setStorage")(function* (input: {
    readonly id: ExtensionId;
    readonly key: string;
    readonly value: unknown;
  }) {
    return yield* writeSemaphore.withPermits(1)(
      Effect.gen(function* () {
        yield* findInstalledOrFail(input.id);
        const existingData = yield* readStorageFile(input.id);
        const nextData: Record<string, unknown> = { ...existingData };
        if (input.value === null || input.value === undefined) {
          delete nextData[input.key];
        } else {
          nextData[input.key] = input.value;
        }
        yield* fs.makeDirectory(storageRootDir, { recursive: true }).pipe(
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "storage_failed",
                message: "Could not create extension storage directory.",
                cause,
              }),
          ),
        );
        const serializedStorage = yield* encodeStorageJson(nextData).pipe(
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "storage_failed",
                message: "Could not serialize extension storage.",
                cause,
              }),
          ),
        );
        yield* writeFileStringAtomically({
          filePath: path.join(storageRootDir, `${input.id}.json`),
          contents: serializedStorage,
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
          Effect.provideService(HostProcess.Platform, platform),
          Effect.mapError(
            (cause) =>
              new ExtensionOperationError({
                reason: "storage_failed",
                message: "Could not save extension storage.",
                cause,
              }),
          ),
        );
        return { id: input.id, data: nextData };
      }),
    );
  });

  return ExtensionManagerService.of({
    listInstalled: Effect.fn("ExtensionManagerService.listInstalled")(() =>
      SubscriptionRef.get(installedRef),
    ),
    getCatalog: Effect.fn("ExtensionManagerService.getCatalog")((input?: ExtensionsCatalogInput) =>
      getCatalogImpl(input),
    ),
    install,
    uninstall,
    setEnabled,
    rebuild,
    rollback,
    listSnapshots,
    listFiles,
    readFile,
    editFile,
    editFiles,
    exportSource,
    getStorage,
    setStorage,
    resolveAsset,
    isExtensionEnabled: (id) => enabledExtensionsSet.has(id),
    isToolEnabled: (toolName) =>
      !declaredExtensionTools.has(toolName) || enabledExtensionTools.has(toolName),
    changes: SubscriptionRef.changes(installedRef).pipe(
      Stream.map((extensions) => ({ extensions })),
    ),
  });
});

export const ExtensionManagerServiceLayer = Layer.effect(ExtensionManagerService, make);
export const layer = ExtensionManagerServiceLayer;
