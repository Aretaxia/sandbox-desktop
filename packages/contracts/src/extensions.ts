import * as Schema from "effect/Schema";

import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const SANDBOX_EXTENSION_SDK_VERSION = "0.1.0";

export const ExtensionId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(128),
  Schema.isPattern(/^[a-z0-9][a-z0-9._-]*$/),
);
export type ExtensionId = typeof ExtensionId.Type;

export const ExtensionVersion = TrimmedNonEmptyString.check(Schema.isMaxLength(64));
export type ExtensionVersion = typeof ExtensionVersion.Type;

export const ExtensionPermission = Schema.Literals([
  "ui.slots",
  "workspace.read",
  "workspace.write",
  "preview.bridge",
  "mcp.tools",
  "shell.navigate",
  "network.fetch",
  "storage.local",
  "agent.context",
  "process.spawn",
]);
export type ExtensionPermission = typeof ExtensionPermission.Type;

export const ExtensionSlotKind = Schema.Literals([
  "workspace-mode",
  "sidebar",
  "main-canvas",
  "right-panel",
  "app-toolbar",
  "home-card",
  "preview-inspector",
]);
export type ExtensionSlotKind = typeof ExtensionSlotKind.Type;

export const ExtensionCategory = Schema.Literals([
  "design",
  "writing",
  "productivity",
  "developer-tools",
  "custom",
]);
export type ExtensionCategory = typeof ExtensionCategory.Type;

export const ExtensionKind = Schema.Literals(["app", "extension", "skill"]);
export type ExtensionKind = typeof ExtensionKind.Type;

export const ExtensionRole = Schema.Literals(["app", "addon"]);
export type ExtensionRole = typeof ExtensionRole.Type;

export const ExtensionStarterPreset = Schema.Literals(["build", "design", "personal", "blank"]);
export type ExtensionStarterPreset = typeof ExtensionStarterPreset.Type;

export const ExtensionTier = Schema.Literals(["official", "verified", "community"]);
export type ExtensionTier = typeof ExtensionTier.Type;

export const ExtensionSurface = Schema.Literals(["web", "desktop", "mobile"]);
export type ExtensionSurface = typeof ExtensionSurface.Type;

export const ExtensionCatalogOrigin = Schema.Literals([
  "remote",
  "override",
  "cache",
  "local-dev",
  "offline-empty",
]);
export type ExtensionCatalogOrigin = typeof ExtensionCatalogOrigin.Type;

export const ExtensionCatalogAuthor = Schema.Struct({
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  github: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(128))),
  url: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
});
export type ExtensionCatalogAuthor = typeof ExtensionCatalogAuthor.Type;

export const ExtensionCatalogSource = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("tarball"),
    url: TrimmedNonEmptyString,
    integrity: TrimmedNonEmptyString,
    subpath: Schema.optionalKey(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    type: Schema.Literal("git"),
    repo: TrimmedNonEmptyString,
    commitSha: TrimmedNonEmptyString.check(Schema.isPattern(/^[a-f0-9]{40}$/i)),
    ref: Schema.optionalKey(TrimmedNonEmptyString),
    subpath: Schema.optionalKey(TrimmedNonEmptyString),
    integrity: Schema.optionalKey(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    type: Schema.Literal("manifest"),
    manifestUrl: TrimmedNonEmptyString,
    integrity: Schema.optionalKey(TrimmedNonEmptyString),
  }),
  Schema.Struct({
    type: Schema.Literal("local"),
    path: TrimmedNonEmptyString,
  }),
]);
export type ExtensionCatalogSource = typeof ExtensionCatalogSource.Type;

export const ExtensionSlotDeclaration = Schema.Struct({
  kind: ExtensionSlotKind,
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  label: Schema.optionalKey(TrimmedNonEmptyString),
  description: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ExtensionSlotDeclaration = typeof ExtensionSlotDeclaration.Type;

export const ExtensionEntry = Schema.Struct({
  ui: Schema.optionalKey(TrimmedNonEmptyString),
  source: Schema.optionalKey(TrimmedNonEmptyString),
  css: Schema.optionalKey(TrimmedNonEmptyString),
  server: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ExtensionEntry = typeof ExtensionEntry.Type;

export const ExtensionManifestAction = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  title: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  description: TrimmedNonEmptyString.check(Schema.isMaxLength(512)),
  inputSchema: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  readOnly: Schema.optionalKey(Schema.Boolean),
  confirm: Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.String])),
  timeoutMs: Schema.optionalKey(
    Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(60_000)),
  ),
});
export type ExtensionManifestAction = typeof ExtensionManifestAction.Type;

export const ExtensionManifest = Schema.Struct({
  id: ExtensionId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  version: ExtensionVersion,
  description: TrimmedNonEmptyString.check(Schema.isMaxLength(512)),
  author: Schema.optionalKey(TrimmedNonEmptyString),
  homepage: Schema.optionalKey(TrimmedNonEmptyString),
  category: Schema.optionalKey(ExtensionCategory),
  kind: Schema.optionalKey(ExtensionKind),
  role: Schema.optionalKey(ExtensionRole),
  targets: Schema.optionalKey(
    Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(128))).check(
      Schema.isMaxLength(32),
    ),
  ),
  worksWith: Schema.optionalKey(
    Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(64))).check(Schema.isMaxLength(8)),
  ),
  requiresExtensions: Schema.optionalKey(Schema.Array(ExtensionId).check(Schema.isMaxLength(8))),
  badge: Schema.optionalKey(TrimmedNonEmptyString),
  starterPreset: Schema.optionalKey(ExtensionStarterPreset),
  immersiveSidebar: Schema.optionalKey(Schema.Boolean),
  permissions: Schema.Array(ExtensionPermission).check(Schema.isMaxLength(16)),
  slots: Schema.Array(ExtensionSlotDeclaration).check(Schema.isMaxLength(32)),
  mcpTools: Schema.optionalKey(
    Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(128))).check(
      Schema.isMaxLength(64),
    ),
  ),
  actions: Schema.optionalKey(Schema.Array(ExtensionManifestAction).check(Schema.isMaxLength(64))),
  agentInstructions: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(1024))),
  entry: ExtensionEntry,
});
export type ExtensionManifest = typeof ExtensionManifest.Type;

export const ExtensionSource = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("catalog"),
    extensionId: ExtensionId,
  }),
  Schema.Struct({
    kind: Schema.Literal("local"),
    path: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    kind: Schema.Literal("url"),
    url: TrimmedNonEmptyString,
  }),
]);
export type ExtensionSource = typeof ExtensionSource.Type;

export const InstalledExtension = Schema.Struct({
  manifest: ExtensionManifest,
  enabled: Schema.Boolean,
  source: ExtensionSource,
  installedAt: Schema.String,
  updatedAt: Schema.String,
  assetBasePath: TrimmedNonEmptyString,
  bundleSizeBytes: Schema.optionalKey(Schema.Int),
  malleable: Schema.optionalKey(Schema.Boolean),
  sourceRepo: Schema.optionalKey(TrimmedNonEmptyString),
  sourceCommitSha: Schema.optionalKey(TrimmedNonEmptyString),
  sourceIntegrity: Schema.optionalKey(TrimmedNonEmptyString),
  catalogTier: Schema.optionalKey(ExtensionTier),
});
export type InstalledExtension = typeof InstalledExtension.Type;

export const ExtensionCatalogDocumentEntry = Schema.Struct({
  id: ExtensionId,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  tagline: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(256))),
  description: TrimmedNonEmptyString.check(Schema.isMaxLength(512)),
  version: ExtensionVersion,
  tier: ExtensionTier,
  featured: Schema.optionalKey(Schema.Boolean),
  author: Schema.optionalKey(ExtensionCatalogAuthor),
  icon: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(512))),
  category: Schema.optionalKey(ExtensionCategory),
  kind: Schema.optionalKey(ExtensionKind),
  role: Schema.optionalKey(ExtensionRole),
  targets: Schema.optionalKey(
    Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(128))).check(
      Schema.isMaxLength(32),
    ),
  ),
  worksWith: Schema.optionalKey(
    Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(64))).check(Schema.isMaxLength(8)),
  ),
  requiresExtensions: Schema.optionalKey(Schema.Array(ExtensionId).check(Schema.isMaxLength(8))),
  badge: Schema.optionalKey(TrimmedNonEmptyString),
  starterPreset: Schema.optionalKey(ExtensionStarterPreset),
  tags: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString).check(Schema.isMaxLength(16))),
  surfaces: Schema.optionalKey(Schema.Array(ExtensionSurface).check(Schema.isMaxLength(8))),
  minSdkVersion: Schema.optionalKey(ExtensionVersion),
  maxSdkVersion: Schema.optionalKey(ExtensionVersion),
  permissions: Schema.Array(ExtensionPermission).check(Schema.isMaxLength(16)),
  slots: Schema.optionalKey(Schema.Array(ExtensionSlotDeclaration).check(Schema.isMaxLength(32))),
  highlights: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString).check(Schema.isMaxLength(12))),
  homepageUrl: Schema.optionalKey(TrimmedNonEmptyString),
  repositoryUrl: Schema.optionalKey(TrimmedNonEmptyString),
  source: ExtensionCatalogSource,
});
export type ExtensionCatalogDocumentEntry = typeof ExtensionCatalogDocumentEntry.Type;

export const ExtensionCatalogDocument = Schema.Struct({
  schemaVersion: Schema.Literal(1),
  generatedAt: Schema.String,
  entries: Schema.Array(ExtensionCatalogDocumentEntry),
});
export type ExtensionCatalogDocument = typeof ExtensionCatalogDocument.Type;

export const ExtensionCatalogEntry = Schema.Struct({
  manifest: ExtensionManifest,
  source: ExtensionSource,
  builtInAvailable: Schema.Boolean,
  remoteUrl: Schema.optionalKey(TrimmedNonEmptyString),
  localPath: Schema.optionalKey(TrimmedNonEmptyString),
  highlights: Schema.Array(TrimmedNonEmptyString).check(Schema.isMaxLength(12)),
  tier: Schema.optionalKey(ExtensionTier),
  featured: Schema.optionalKey(Schema.Boolean),
  tagline: Schema.optionalKey(TrimmedNonEmptyString),
  author: Schema.optionalKey(ExtensionCatalogAuthor),
  icon: Schema.optionalKey(TrimmedNonEmptyString),
  tags: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString).check(Schema.isMaxLength(16))),
  surfaces: Schema.optionalKey(Schema.Array(ExtensionSurface).check(Schema.isMaxLength(8))),
  minSdkVersion: Schema.optionalKey(ExtensionVersion),
  maxSdkVersion: Schema.optionalKey(ExtensionVersion),
  homepageUrl: Schema.optionalKey(TrimmedNonEmptyString),
  repositoryUrl: Schema.optionalKey(TrimmedNonEmptyString),
  catalogSource: Schema.optionalKey(ExtensionCatalogSource),
});
export type ExtensionCatalogEntry = typeof ExtensionCatalogEntry.Type;

export const ExtensionsListResult = Schema.Struct({
  extensions: Schema.Array(InstalledExtension),
});
export type ExtensionsListResult = typeof ExtensionsListResult.Type;

export const ExtensionsCatalogInput = Schema.Struct({
  forceRefresh: Schema.optionalKey(Schema.Boolean),
});
export type ExtensionsCatalogInput = typeof ExtensionsCatalogInput.Type;

export const ExtensionsCatalogResult = Schema.Struct({
  entries: Schema.Array(ExtensionCatalogEntry),
  sdkVersion: Schema.optionalKey(ExtensionVersion),
  catalogSource: Schema.optionalKey(ExtensionCatalogOrigin),
  fetchedAt: Schema.optionalKey(Schema.String),
  stale: Schema.optionalKey(Schema.Boolean),
  error: Schema.optionalKey(Schema.String),
});
export type ExtensionsCatalogResult = typeof ExtensionsCatalogResult.Type;

export const ExtensionInstallInput = Schema.Struct({
  source: ExtensionSource,
  approvedPermissions: Schema.optionalKey(
    Schema.Array(ExtensionPermission).check(Schema.isMaxLength(16)),
  ),
});
export type ExtensionInstallInput = typeof ExtensionInstallInput.Type;

export const ExtensionInstallResult = Schema.Struct({
  extension: InstalledExtension,
  extensions: Schema.Array(InstalledExtension),
});
export type ExtensionInstallResult = typeof ExtensionInstallResult.Type;

export const ExtensionUninstallInput = Schema.Struct({
  id: ExtensionId,
});
export type ExtensionUninstallInput = typeof ExtensionUninstallInput.Type;

export const ExtensionUninstallResult = Schema.Struct({
  removedId: ExtensionId,
  extensions: Schema.Array(InstalledExtension),
});
export type ExtensionUninstallResult = typeof ExtensionUninstallResult.Type;

export const ExtensionSetEnabledInput = Schema.Struct({
  id: ExtensionId,
  enabled: Schema.Boolean,
});
export type ExtensionSetEnabledInput = typeof ExtensionSetEnabledInput.Type;

export const ExtensionSetEnabledResult = Schema.Struct({
  extension: InstalledExtension,
  extensions: Schema.Array(InstalledExtension),
});
export type ExtensionSetEnabledResult = typeof ExtensionSetEnabledResult.Type;

export const ExtensionRebuildInput = Schema.Struct({
  id: ExtensionId,
});
export type ExtensionRebuildInput = typeof ExtensionRebuildInput.Type;

export const ExtensionRebuildResult = Schema.Struct({
  extension: InstalledExtension,
  extensions: Schema.Array(InstalledExtension),
  compiledPath: TrimmedNonEmptyString,
  durationMs: Schema.Number,
});
export type ExtensionRebuildResult = typeof ExtensionRebuildResult.Type;

export const ExtensionRollbackInput = Schema.Struct({
  id: ExtensionId,
  snapshotId: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ExtensionRollbackInput = typeof ExtensionRollbackInput.Type;

export const ExtensionRollbackResult = Schema.Struct({
  extension: InstalledExtension,
  extensions: Schema.Array(InstalledExtension),
  restoredSnapshotId: TrimmedNonEmptyString,
});
export type ExtensionRollbackResult = typeof ExtensionRollbackResult.Type;

export const ExtensionSourceFile = Schema.Struct({
  relativePath: TrimmedNonEmptyString,
  content: Schema.String,
});
export type ExtensionSourceFile = typeof ExtensionSourceFile.Type;

export const ExtensionExportSourceInput = Schema.Struct({
  id: ExtensionId,
});
export type ExtensionExportSourceInput = typeof ExtensionExportSourceInput.Type;

export const ExtensionExportSourceResult = Schema.Struct({
  id: ExtensionId,
  files: Schema.Array(ExtensionSourceFile),
  totalBytes: Schema.Int,
});
export type ExtensionExportSourceResult = typeof ExtensionExportSourceResult.Type;

export const ExtensionApplySourceInput = Schema.Struct({
  id: ExtensionId,
  files: Schema.Array(ExtensionSourceFile).check(Schema.isMinLength(1)),
  reason: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ExtensionApplySourceInput = typeof ExtensionApplySourceInput.Type;

export const ExtensionApplySourceResult = Schema.Struct({
  extension: InstalledExtension,
  snapshotId: TrimmedNonEmptyString,
  filesEdited: Schema.Array(TrimmedNonEmptyString),
  compiledPath: Schema.optionalKey(Schema.String),
  durationMs: Schema.optionalKey(Schema.Number),
});
export type ExtensionApplySourceResult = typeof ExtensionApplySourceResult.Type;

export const ExtensionStorageGetInput = Schema.Struct({
  id: ExtensionId,
  key: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ExtensionStorageGetInput = typeof ExtensionStorageGetInput.Type;

export const ExtensionStorageGetResult = Schema.Struct({
  id: ExtensionId,
  data: Schema.Record(Schema.String, Schema.Unknown),
});
export type ExtensionStorageGetResult = typeof ExtensionStorageGetResult.Type;

export const ExtensionStorageSetInput = Schema.Struct({
  id: ExtensionId,
  key: TrimmedNonEmptyString,
  value: Schema.Unknown,
});
export type ExtensionStorageSetInput = typeof ExtensionStorageSetInput.Type;

export const ExtensionStorageSetResult = Schema.Struct({
  id: ExtensionId,
  data: Schema.Record(Schema.String, Schema.Unknown),
});
export type ExtensionStorageSetResult = typeof ExtensionStorageSetResult.Type;

export const AppActionSummary = Schema.Struct({
  qualifiedId: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  extensionId: ExtensionId,
  title: Schema.String,
  description: Schema.String,
  inputSchema: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  readOnly: Schema.optionalKey(Schema.Boolean),
  confirm: Schema.optionalKey(Schema.Union([Schema.Boolean, Schema.String])),
  timeoutMs: Schema.optionalKey(
    Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(60_000)),
  ),
  status: Schema.optionalKey(Schema.Literals(["live", "inactive"])),
});
export type AppActionSummary = typeof AppActionSummary.Type;

export const AppActionInvokeInput = Schema.Struct({
  qualifiedId: TrimmedNonEmptyString.check(Schema.isMaxLength(256)),
  input: Schema.optionalKey(Schema.Unknown),
  timeoutMs: Schema.optionalKey(
    Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(60_000)),
  ),
});
export type AppActionInvokeInput = typeof AppActionInvokeInput.Type;

export const AppActionInvokeResult = Schema.Struct({
  ok: Schema.Boolean,
  result: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(Schema.String),
  durationMs: Schema.Number,
});
export type AppActionInvokeResult = typeof AppActionInvokeResult.Type;

export const AppActionsConnectInput = Schema.Struct({
  clientId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  actions: Schema.Array(AppActionSummary).check(Schema.isMaxLength(256)),
  focused: Schema.optionalKey(Schema.Boolean),
  lastActiveAt: Schema.optionalKey(Schema.Number),
});
export type AppActionsConnectInput = typeof AppActionsConnectInput.Type;

export const AppActionsSyncInput = Schema.Struct({
  clientId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  connectionId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  actions: Schema.Array(AppActionSummary).check(Schema.isMaxLength(256)),
  focused: Schema.optionalKey(Schema.Boolean),
  lastActiveAt: Schema.optionalKey(Schema.Number),
});
export type AppActionsSyncInput = typeof AppActionsSyncInput.Type;

export const AppActionInvokeResponseInput = Schema.Struct({
  clientId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  connectionId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  requestId: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  ok: Schema.Boolean,
  result: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(Schema.String),
  durationMs: Schema.Number,
});
export type AppActionInvokeResponseInput = typeof AppActionInvokeResponseInput.Type;

export const AppActionsStreamEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("connected"),
    connectionId: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    type: Schema.Literal("invoke"),
    connectionId: TrimmedNonEmptyString,
    requestId: TrimmedNonEmptyString,
    qualifiedId: TrimmedNonEmptyString,
    input: Schema.optionalKey(Schema.Unknown),
    timeoutMs: Schema.optionalKey(
      Schema.Int.check(Schema.isGreaterThan(0), Schema.isLessThanOrEqualTo(60_000)),
    ),
  }),
  Schema.Struct({
    type: Schema.Literal("wake"),
    connectionId: TrimmedNonEmptyString,
    extensionId: ExtensionId,
    qualifiedId: TrimmedNonEmptyString,
  }),
]);
export type AppActionsStreamEvent = typeof AppActionsStreamEvent.Type;

export const ExtensionOperationErrorReason = Schema.Literals([
  "invalid_source",
  "invalid_manifest",
  "not_found",
  "download_failed",
  "archive_invalid",
  "integrity_mismatch",
  "permission_mismatch",
  "incompatible_sdk",
  "install_failed",
  "uninstall_failed",
  "build_failed",
  "rollback_failed",
  "storage_failed",
]);
export type ExtensionOperationErrorReason = typeof ExtensionOperationErrorReason.Type;

export class ExtensionOperationError extends Schema.TaggedError<ExtensionOperationError>()(
  "ExtensionOperationError",
  {
    reason: ExtensionOperationErrorReason,
    message: Schema.String,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {}

function parseSemverTuple(version: string): [number, number, number] | null {
  const cleaned = version.trim().replace(/^v/i, "").split(/[-+]/)[0] ?? "";
  const parts = cleaned.split(".");
  if (parts.length < 1 || parts.length > 3) return null;
  const nums = [0, 1, 2].map((index) => {
    const raw = parts[index] ?? "0";
    if (!/^\d+$/.test(raw)) return Number.NaN;
    return Number.parseInt(raw, 10);
  });
  if (nums.some((value) => Number.isNaN(value))) return null;
  return [nums[0]!, nums[1]!, nums[2]!];
}

export function compareExtensionSemver(a: string, b: string): number {
  const pa = parseSemverTuple(a);
  const pb = parseSemverTuple(b);
  if (!pa || !pb) {
    return a.localeCompare(b);
  }
  for (let i = 0; i < 3; i++) {
    const diff = pa[i]! - pb[i]!;
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export type ExtensionCompatibilityStatus =
  | "compatible"
  | "requires-sandbox-update"
  | "incompatible";

export function checkExtensionCompatibility(
  entry: {
    readonly minSdkVersion?: string | undefined;
    readonly maxSdkVersion?: string | undefined;
  },
  sdkVersion: string = SANDBOX_EXTENSION_SDK_VERSION,
): ExtensionCompatibilityStatus {
  if (entry.minSdkVersion && compareExtensionSemver(sdkVersion, entry.minSdkVersion) < 0) {
    return "requires-sandbox-update";
  }
  if (entry.maxSdkVersion && compareExtensionSemver(sdkVersion, entry.maxSdkVersion) > 0) {
    return "incompatible";
  }
  return "compatible";
}

export interface ExtensionUpdateState {
  readonly hasUpdate: boolean;
  readonly addedPermissions: ReadonlyArray<ExtensionPermission>;
  readonly repoChanged: boolean;
}

export function getExtensionUpdateState(
  entry: Pick<ExtensionCatalogEntry, "manifest" | "repositoryUrl" | "catalogSource">,
  installed: InstalledExtension | undefined,
): ExtensionUpdateState {
  if (!installed) {
    return { hasUpdate: false, addedPermissions: [], repoChanged: false };
  }
  const hasUpdate = compareExtensionSemver(entry.manifest.version, installed.manifest.version) > 0;
  const currentPermissions = new Set(installed.manifest.permissions);
  const addedPermissions = entry.manifest.permissions.filter(
    (permission) => !currentPermissions.has(permission),
  );
  const nextRepo =
    entry.catalogSource?.type === "git" ? entry.catalogSource.repo : entry.repositoryUrl;
  const repoChanged = Boolean(
    installed.sourceRepo && nextRepo && installed.sourceRepo !== nextRepo,
  );
  return { hasUpdate, addedPermissions, repoChanged };
}

export function isExtensionAddonCompatible(
  addon: Pick<ExtensionManifest, "id" | "role" | "targets"> &
    Partial<Pick<ExtensionManifest, "kind" | "worksWith">>,
  baseApp: Pick<ExtensionManifest, "id" | "category">,
): boolean {
  const isAddon =
    addon.role === "addon" || (addon.role === undefined && addon.kind === "extension");
  if (!isAddon) return false;
  if (addon.id === baseApp.id) return false;
  const targets = addon.targets && addon.targets.length > 0 ? addon.targets : addon.worksWith;
  if (!targets || targets.length === 0) return false;
  for (const target of targets) {
    if (target === "*" || target === baseApp.id) return true;
    if (target.startsWith("category:") && baseApp.category === target.slice("category:".length)) {
      return true;
    }
  }
  return false;
}

export function resolveExtensionKind(
  manifest: Pick<ExtensionManifest, "id" | "kind" | "slots"> &
    Partial<Pick<ExtensionManifest, "role">>,
): ExtensionKind {
  if (manifest.kind) return manifest.kind;
  if (manifest.role === "addon") return "extension";
  if (manifest.role === "app") return "app";
  if (manifest.id === "sandbox.design") return "extension";
  const hasAppCanvas = manifest.slots.some(
    (slot) => slot.kind === "main-canvas" || slot.kind === "workspace-mode",
  );
  return hasAppCanvas ? "app" : "extension";
}

export function resolveExtensionWorksWith(
  manifest: Pick<ExtensionManifest, "id" | "worksWith"> &
    Partial<Pick<ExtensionManifest, "targets">>,
): ReadonlyArray<string> {
  if (manifest.worksWith && manifest.worksWith.length > 0) {
    return manifest.worksWith;
  }
  if (manifest.targets && manifest.targets.length > 0) {
    return manifest.targets;
  }
  if (manifest.id === "sandbox.design") {
    return ["Build Mode", "Browser Preview"];
  }
  return [];
}
