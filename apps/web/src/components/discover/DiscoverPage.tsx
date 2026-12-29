import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  AuthSettingsWriteScope,
  checkExtensionCompatibility,
  type ExtensionCatalogEntry,
  type ExtensionPermission,
  type ExtensionSource,
  getExtensionUpdateState,
  type InstalledExtension,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useNavigate } from "@tanstack/react-router";
import {
  CheckCircle2Icon,
  CompassIcon,
  ExternalLinkIcon,
  FolderIcon,
  GlobeIcon,
  HammerIcon,
  PaletteIcon,
  PlugIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { useState } from "react";

import { openStandaloneAppWindow, setWorkspaceMode } from "../../extensions/extensionRuntime";
import { useSyncExtensionToLinkedMachines } from "../../extensions/useSyncExtensionToLinkedMachines";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";
import { toastManager } from "../ui/toast";

const PERMISSION_META: Readonly<
  Record<ExtensionPermission, { readonly label: string; readonly detail: string }>
> = {
  "ui.slots": {
    label: msg("UI Panels & Canvas"),
    detail: msg(
      "Mounts custom views in the sidebar, main canvas, home cards, and studio switcher.",
    ),
  },
  "workspace.read": {
    label: msg("Workspace Read"),
    detail: msg("Reads active project metadata, file lists, and open preview state."),
  },
  "workspace.write": {
    label: msg("Workspace Write"),
    detail: msg("Applies edits directly to files inside your active workspace."),
  },
  "preview.bridge": {
    label: msg("Live Preview Bridge"),
    detail: msg("Inspects live DOM/React trees and injects visual edit overlays in preview tabs."),
  },
  "mcp.tools": {
    label: msg("Agent MCP Tools"),
    detail: msg(
      "Registers specialized tools the AI agent can discover and invoke while installed.",
    ),
  },
  "shell.navigate": {
    label: msg("Navigation"),
    detail: msg("Switches active workspace views and opens extension panels."),
  },
  "network.fetch": {
    label: msg("Network Access"),
    detail: msg("Performs outbound HTTP requests via the host server extension runtime."),
  },
  "storage.local": {
    label: msg("Isolated Storage"),
    detail: msg("Stores extension preferences and local app data in an isolated namespace."),
  },
  "agent.context": {
    label: msg("Agent Instructions"),
    detail: msg("Provides extension-specific guidance to AI agents while enabled."),
  },
  "process.spawn": {
    label: msg("Background Process"),
    detail: msg("Runs managed dev servers or helper tools inside the active project."),
  },
};

function formatBytes(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sourceSummary(source: ExtensionSource, gt: ReturnType<typeof useGT>): string {
  switch (source.kind) {
    case "catalog":
      return gt`Official Catalog (${source.extensionId})`;
    case "local":
      return source.path;
    case "url":
      return source.url;
  }
}

export function DiscoverPage() {
  const gt = useGT();
  const formatMessage = useMessages();
  const navigate = useNavigate();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const canManageExtensions = useEnvironmentScope(primaryEnvironmentId, AuthSettingsWriteScope);

  const [forceCatalogRefresh, setForceCatalogRefresh] = useState(false);
  const catalogResult = useEnvironmentQuery(
    primaryEnvironmentId
      ? serverEnvironment.extensionsCatalog({
          environmentId: primaryEnvironmentId,
          input: forceCatalogRefresh ? { forceRefresh: true } : {},
        })
      : null,
    formatMessage,
  );
  const installedResult = useEnvironmentQuery(
    primaryEnvironmentId
      ? serverEnvironment.extensionsInstalled({ environmentId: primaryEnvironmentId, input: {} })
      : null,
    formatMessage,
  );

  const installCommand = useAtomCommand(serverEnvironment.installExtension, {
    reportFailure: false,
  });
  const uninstallCommand = useAtomCommand(serverEnvironment.uninstallExtension, {
    reportFailure: false,
  });
  const toggleCommand = useAtomCommand(serverEnvironment.setExtensionEnabled, {
    reportFailure: false,
  });
  const rollbackCommand = useAtomCommand(serverEnvironment.rollbackExtension, {
    reportFailure: false,
  });
  const { linkedTargets, syncingExtensionId, syncExtension } = useSyncExtensionToLinkedMachines();

  const [pendingReview, setPendingReview] = useState<ExtensionCatalogEntry | null>(null);
  const [customSourceKind, setCustomSourceKind] = useState<"url" | "local">("url");
  const [customSourceValue, setCustomSourceValue] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const catalogEntries: ReadonlyArray<ExtensionCatalogEntry> = catalogResult.data?.entries ?? [];
  const installedExtensions: ReadonlyArray<InstalledExtension> =
    installedResult.data?.extensions ?? [];

  const installedById = new Map<string, InstalledExtension>();
  for (const item of installedExtensions) {
    installedById.set(item.manifest.id, item);
  }
  const catalogIds = new Set(catalogEntries.map((entry) => entry.manifest.id));
  const customInstalled = installedExtensions.filter((item) => !catalogIds.has(item.manifest.id));

  const runInstall = async (
    source: ExtensionSource,
    label: string,
    approvedPermissions?: ReadonlyArray<ExtensionPermission>,
  ) => {
    if (!primaryEnvironmentId) return;
    setBusyId(label);
    const result = await installCommand({
      environmentId: primaryEnvironmentId,
      input: approvedPermissions ? { source, approvedPermissions } : { source },
    });
    setBusyId(null);
    setPendingReview(null);
    if (result._tag !== "Success") {
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: gt`Could not install extension`,
          description: thrownErrorMessage(failure, formatMessage) ?? gt`Install failed.`,
        });
      }
      return;
    }
    setCustomSourceValue("");
    toastManager.add({
      type: "success",
      title: gt`${result.value.extension.manifest.name} installed`,
      description: gt`v${result.value.extension.manifest.version} is now active in your workspace.`,
    });
  };

  const runUninstall = async (ext: InstalledExtension) => {
    if (!primaryEnvironmentId) return;
    setBusyId(ext.manifest.id);
    const result = await uninstallCommand({
      environmentId: primaryEnvironmentId,
      input: { id: ext.manifest.id },
    });
    setBusyId(null);
    if (result._tag !== "Success") {
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: gt`Could not uninstall ${ext.manifest.name}`,
          description: thrownErrorMessage(failure, formatMessage) ?? gt`Uninstall failed.`,
        });
      }
      return;
    }
    toastManager.add({
      type: "success",
      title: gt`${ext.manifest.name} removed`,
    });
  };

  const runToggle = async (ext: InstalledExtension) => {
    if (!primaryEnvironmentId) return;
    setBusyId(ext.manifest.id);
    const result = await toggleCommand({
      environmentId: primaryEnvironmentId,
      input: { id: ext.manifest.id, enabled: !ext.enabled },
    });
    setBusyId(null);
    if (result._tag !== "Success" && !isAtomCommandInterrupted(result)) {
      const failure = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Could not update ${ext.manifest.name}`,
        description: thrownErrorMessage(failure, formatMessage) ?? gt`Update failed.`,
      });
    }
  };

  const runRollback = async (ext: InstalledExtension) => {
    if (!primaryEnvironmentId) return;
    setBusyId(ext.manifest.id);
    const result = await rollbackCommand({
      environmentId: primaryEnvironmentId,
      input: { id: ext.manifest.id },
    });
    setBusyId(null);
    if (result._tag !== "Success") {
      if (!isAtomCommandInterrupted(result)) {
        const failure = squashAtomCommandFailure(result);
        toastManager.add({
          type: "error",
          title: gt`Could not revert ${ext.manifest.name}`,
          description:
            thrownErrorMessage(failure, formatMessage) ?? gt`No earlier snapshot available.`,
        });
      }
      return;
    }
    toastManager.add({
      type: "success",
      title: gt`${ext.manifest.name} reverted`,
      description: gt`Restored snapshot ${result.value.restoredSnapshotId}.`,
    });
  };

  const openExtensionWorkspace = (ext: InstalledExtension) => {
    const modeSlot = ext.manifest.slots.find((slot) => slot.kind === "workspace-mode");
    if (modeSlot) {
      setWorkspaceMode(modeSlot.id);
      void navigate({ to: "/" });
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <WorkspacePageHeader title={gt`Discover Extensions`} />
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-8">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-muted-foreground text-xs uppercase tracking-wider">
              <CompassIcon className="size-3.5" />
              <span>
                <T>Sandbox Extension Platform</T>
              </span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              <T>Add capabilities only when you need them</T>
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground">
              <T>
                Keep Base Sandbox minimal and fast, or install full applications like Design Mode
                and custom remote GitHub packages into your workspace.
              </T>
            </p>
          </div>

          <section className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <T>Featured Extensions</T>
              </h2>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  <T>
                    <Var>{installedExtensions.filter((e) => e.enabled).length}</Var> active
                  </T>
                </span>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    if (forceCatalogRefresh) {
                      catalogResult.refresh();
                    } else {
                      setForceCatalogRefresh(true);
                    }
                  }}
                  title={gt`Refresh remote extension catalog`}
                >
                  <RefreshCwIcon className="size-3.5" />
                  <span>
                    <T>Refresh</T>
                  </span>
                </Button>
              </div>
            </div>

            {catalogResult.data?.stale ? (
              <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                {catalogResult.data.catalogSource === "local-dev" ? (
                  <T>Showing local development catalog (remote catalog unavailable).</T>
                ) : catalogResult.data.catalogSource === "cache" ? (
                  <T>Showing cached catalog (offline or remote unavailable).</T>
                ) : (
                  <T>
                    Unable to reach the remote catalog. You can still install via URL or local
                    directory below.
                  </T>
                )}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {catalogEntries.map((entry) => {
                const installed = installedById.get(entry.manifest.id);
                const isBusy = busyId === entry.manifest.id;
                const modeSlot = entry.manifest.slots.find(
                  (slot) => slot.kind === "workspace-mode",
                );
                const sizeText = formatBytes(installed?.bundleSizeBytes);
                const compatibility = checkExtensionCompatibility(
                  entry,
                  catalogResult.data?.sdkVersion,
                );
                const updateState = getExtensionUpdateState(entry, installed);
                const tierLabel =
                  entry.tier === "official"
                    ? gt`Official`
                    : entry.tier === "verified"
                      ? gt`Verified`
                      : entry.tier === "community"
                        ? gt`Community`
                        : entry.manifest.badge;

                return (
                  <div
                    key={entry.manifest.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-xs"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            {entry.manifest.category === "design" ? (
                              <PaletteIcon className="size-4.5" />
                            ) : (
                              <PlugIcon className="size-4.5" />
                            )}
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold text-foreground">
                                {entry.manifest.name}
                              </h3>
                              {tierLabel ? <Badge variant="secondary">{tierLabel}</Badge> : null}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {entry.manifest.id} · v{entry.manifest.version}
                              {sizeText ? ` · ${sizeText}` : ""}
                            </p>
                          </div>
                        </div>
                        {installed ? (
                          <Badge variant={installed.enabled ? "default" : "outline"}>
                            {installed.enabled ? <T>Active</T> : <T>Disabled</T>}
                          </Badge>
                        ) : null}
                      </div>

                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {entry.manifest.description}
                      </p>

                      {entry.highlights.length > 0 ? (
                        <ul className="space-y-1.5 text-xs text-muted-foreground">
                          {entry.highlights.map((highlight) => (
                            <li key={highlight} className="flex items-start gap-1.5">
                              <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-success" />
                              <span>{highlight}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                      {!installed ? (
                        <Button
                          size="sm"
                          disabled={
                            !canManageExtensions ||
                            !entry.builtInAvailable ||
                            compatibility !== "compatible" ||
                            isBusy
                          }
                          onClick={() => setPendingReview(entry)}
                        >
                          {isBusy ? (
                            <T>Installing…</T>
                          ) : compatibility === "requires-sandbox-update" ? (
                            <T>
                              Requires Sandbox SDK <Var>{entry.minSdkVersion ?? "newer"}</Var>
                            </T>
                          ) : compatibility === "incompatible" ? (
                            <T>Incompatible</T>
                          ) : (
                            <T>Review & Install</T>
                          )}
                        </Button>
                      ) : (
                        <>
                          {modeSlot && installed.enabled ? (
                            <>
                              <Button size="sm" onClick={() => openExtensionWorkspace(installed)}>
                                <T>
                                  Open <Var>{entry.manifest.name}</Var>
                                </T>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  openStandaloneAppWindow(
                                    installed.manifest.id,
                                    entry.manifest.name,
                                  )
                                }
                                title={gt`Open in standalone app window`}
                              >
                                <ExternalLinkIcon className="size-3.5" />
                                <span>
                                  <T>App Window</T>
                                </span>
                              </Button>
                            </>
                          ) : null}
                          {updateState.hasUpdate ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={
                                !canManageExtensions || compatibility !== "compatible" || isBusy
                              }
                              onClick={() => {
                                if (
                                  updateState.addedPermissions.length === 0 &&
                                  !updateState.repoChanged
                                ) {
                                  void runInstall(
                                    entry.source,
                                    entry.manifest.id,
                                    entry.manifest.permissions,
                                  );
                                } else {
                                  setPendingReview(entry);
                                }
                              }}
                            >
                              {isBusy ? (
                                <T>Updating…</T>
                              ) : (
                                <T>
                                  Update to v<Var>{entry.manifest.version}</Var>
                                </T>
                              )}
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!canManageExtensions || isBusy}
                            onClick={() => void runToggle(installed)}
                          >
                            {installed.enabled ? <T>Disable</T> : <T>Enable</T>}
                          </Button>
                          {installed.malleable ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!canManageExtensions || isBusy}
                              onClick={() => void runRollback(installed)}
                              title={gt`Revert last AI customization`}
                            >
                              <T>Revert</T>
                            </Button>
                          ) : null}
                          {installed.malleable && linkedTargets.length > 0 ? (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={
                                !canManageExtensions ||
                                isBusy ||
                                syncingExtensionId === installed.manifest.id
                              }
                              onClick={() =>
                                void syncExtension(installed.manifest.id, entry.manifest.name)
                              }
                              title={gt`Sync ${{ app: entry.manifest.name }} to ${{ targets: linkedTargets.map((env) => env.label).join(", ") }}`}
                            >
                              <RefreshCwIcon
                                className={`size-3.5 ${syncingExtensionId === installed.manifest.id ? "animate-spin" : ""}`}
                              />
                              {syncingExtensionId === installed.manifest.id ? (
                                <T>Syncing…</T>
                              ) : (
                                <T>Sync</T>
                              )}
                            </Button>
                          ) : null}
                          {!updateState.hasUpdate ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={!canManageExtensions || isBusy}
                              onClick={() =>
                                void runInstall(
                                  entry.source,
                                  entry.manifest.id,
                                  entry.manifest.permissions,
                                )
                              }
                              title={gt`Reinstall app`}
                            >
                              <RefreshCwIcon className="size-3.5" />
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={!canManageExtensions || isBusy}
                            onClick={() => void runUninstall(installed)}
                            title={gt`Uninstall extension`}
                          >
                            <Trash2Icon className="size-3.5 text-destructive" />
                          </Button>
                        </>
                      )}
                      {!installed && !entry.builtInAvailable ? (
                        <span className="text-2xs text-muted-foreground">
                          <T>Bundle unavailable locally. Install via URL or local path below.</T>
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {customInstalled.length > 0 ? (
            <section className="space-y-3">
              <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <T>Installed Custom Extensions</T>
              </h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {customInstalled.map((ext) => {
                  const isBusy = busyId === ext.manifest.id;
                  const modeSlot = ext.manifest.slots.find(
                    (slot) => slot.kind === "workspace-mode",
                  );
                  return (
                    <div
                      key={ext.manifest.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-foreground">
                            {ext.manifest.name}
                          </span>
                          <Badge variant={ext.enabled ? "default" : "outline"}>
                            {ext.enabled ? <T>Active</T> : <T>Disabled</T>}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {ext.manifest.id} · v{ext.manifest.version}
                        </p>
                        <p className="text-xs text-muted-foreground">{ext.manifest.description}</p>
                        <p className="truncate text-2xs text-muted-foreground/80">
                          {sourceSummary(ext.source, gt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
                        {modeSlot && ext.enabled ? (
                          <Button size="sm" onClick={() => openExtensionWorkspace(ext)}>
                            <T>Open</T>
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!canManageExtensions || isBusy}
                          onClick={() => void runToggle(ext)}
                        >
                          {ext.enabled ? <T>Disable</T> : <T>Enable</T>}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!canManageExtensions || isBusy}
                          onClick={() => void runInstall(ext.source, ext.manifest.id)}
                          title={gt`Reload or update`}
                        >
                          <RefreshCwIcon className="size-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!canManageExtensions || isBusy}
                          onClick={() => void runUninstall(ext)}
                          title={gt`Uninstall`}
                        >
                          <Trash2Icon className="size-3.5 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="space-y-4 rounded-xl border border-border bg-card/60 p-5">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground">
                <T>Install from GitHub, URL, or Local Folder</T>
              </h2>
              <p className="text-xs text-muted-foreground">
                <T>
                  Install any Sandbox package containing a sandbox-extension.json manifest from a
                  GitHub repository URL, archive (.tar.gz), raw manifest URL, or built local
                  directory.
                </T>
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={customSourceKind === "url" ? "default" : "outline"}
                onClick={() => setCustomSourceKind("url")}
              >
                <GlobeIcon className="size-3.5" />
                <span>
                  <T>Remote URL / GitHub</T>
                </span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant={customSourceKind === "local" ? "default" : "outline"}
                onClick={() => setCustomSourceKind("local")}
              >
                <FolderIcon className="size-3.5" />
                <span>
                  <T>Local Directory</T>
                </span>
              </Button>
            </div>

            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                const trimmed = customSourceValue.trim();
                if (!trimmed) return;
                void runInstall(
                  customSourceKind === "url"
                    ? { kind: "url", url: trimmed }
                    : { kind: "local", path: trimmed },
                  "__custom__",
                );
              }}
            >
              <Input
                value={customSourceValue}
                onChange={(event) => setCustomSourceValue(event.target.value)}
                placeholder={
                  customSourceKind === "url"
                    ? gt`https://github.com/owner/repo or https://.../sandbox-extension.json`
                    : gt`/path/to/my-sandbox-extension`
                }
                disabled={!canManageExtensions || busyId === "__custom__"}
              />
              <Button
                type="submit"
                size="sm"
                disabled={
                  !canManageExtensions || !customSourceValue.trim() || busyId === "__custom__"
                }
              >
                {busyId === "__custom__" ? <T>Installing…</T> : <T>Install</T>}
              </Button>
            </form>
          </section>

          <section className="flex items-center justify-between rounded-xl border border-border/70 bg-muted/20 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <HammerIcon className="size-4 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">
                <T>
                  Base Build Mode is always built in for projects, code threads, diffs, and
                  terminals.
                </T>
              </span>
            </div>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setWorkspaceMode("code");
                void navigate({ to: "/" });
              }}
            >
              <T>Open Build Mode</T>
            </Button>
          </section>
        </div>
      </ScrollArea>

      <Dialog
        open={pendingReview !== null}
        onOpenChange={(open) => {
          if (!open) setPendingReview(null);
        }}
      >
        <DialogContent>
          {pendingReview ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  <T>
                    Install <Var>{pendingReview.manifest.name}</Var>
                  </T>
                </DialogTitle>
                <DialogDescription>
                  <T>
                    Review the capabilities and permissions requested by{" "}
                    <Var>{pendingReview.manifest.id}</Var> (v
                    <Var>{pendingReview.manifest.version}</Var>) before adding it to Base Sandbox.
                  </T>
                </DialogDescription>
              </DialogHeader>
              <DialogPanel>
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <ShieldAlertIcon className="size-4 text-warning" />
                    <span>
                      <T>Requested Permissions</T>
                    </span>
                  </div>
                  <div className="space-y-2">
                    {pendingReview.manifest.permissions.map((perm) => (
                      <div
                        key={perm}
                        className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2"
                      >
                        <div className="text-xs font-medium text-foreground">
                          {formatMessage(PERMISSION_META[perm].label)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {formatMessage(PERMISSION_META[perm].detail)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </DialogPanel>
              <DialogFooter>
                <DialogClose render={<Button size="sm" variant="ghost" />}>
                  <T>Cancel</T>
                </DialogClose>
                <Button
                  size="sm"
                  disabled={busyId === pendingReview.manifest.id}
                  onClick={() =>
                    void runInstall(
                      pendingReview.source,
                      pendingReview.manifest.id,
                      pendingReview.manifest.permissions,
                    )
                  }
                >
                  {busyId === pendingReview.manifest.id ? (
                    <T>Installing…</T>
                  ) : (
                    <T>Confirm & Install</T>
                  )}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
