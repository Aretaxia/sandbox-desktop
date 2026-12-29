import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  AuthSettingsWriteScope,
  checkExtensionCompatibility,
  type ExtensionCatalogEntry,
  type ExtensionKind,
  type ExtensionPermission,
  type ExtensionSource,
  getExtensionUpdateState,
  type InstalledExtension,
  resolveExtensionKind,
  resolveExtensionWorksWith,
} from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useNavigate } from "@tanstack/react-router";
import {
  AppWindowIcon,
  BadgeCheckIcon,
  BookOpenIcon,
  CheckCircle2Icon,
  CompassIcon,
  ExternalLinkIcon,
  FolderIcon,
  GlobeIcon,
  HammerIcon,
  LayoutGridIcon,
  LayersIcon,
  ListIcon,
  PaletteIcon,
  PlugIcon,
  RefreshCwIcon,
  SearchIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { useState } from "react";

import { openStandaloneAppWindow, setWorkspaceMode } from "../../extensions/extensionRuntime";
import { useSyncExtensionToLinkedMachines } from "../../extensions/useSyncExtensionToLinkedMachines";
import { useTheme } from "../../hooks/useTheme";
import { createSpace, getActiveSpace, updateSpace, useSpacesStore } from "../../spacesStore";
import { switchSpace } from "../../workspaceTabsStore";
import { AppSquircleIcon } from "../sidebar/SidebarAppVisuals";
import {
  buildTemplateSpaceConfig,
  ensureDiscoverThemeInstalled,
  OFFICIAL_DISCOVER_THEMES,
  OFFICIAL_SPACE_TEMPLATES,
  type DiscoverThemeEntry,
  type SpaceTemplateEntry,
} from "./discoverCatalogData";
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
  const [kindFilter, setKindFilter] = useState<"all" | ExtensionKind | "templates" | "themes">(
    "all",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"cards" | "list">("cards");
  const [officialOnly, setOfficialOnly] = useState(false);
  const [installedOnly, setInstalledOnly] = useState(false);
  const activeSpace = useSpacesStore(getActiveSpace);
  const { theme: activeGlobalTheme, setTheme } = useTheme();

  const catalogEntries: ReadonlyArray<ExtensionCatalogEntry> = catalogResult.data?.entries ?? [];
  const installedExtensions: ReadonlyArray<InstalledExtension> =
    installedResult.data?.extensions ?? [];

  const kindCounts = {
    all: catalogEntries.length,
    app: catalogEntries.filter((entry) => resolveExtensionKind(entry.manifest) === "app").length,
    extension: catalogEntries.filter(
      (entry) => resolveExtensionKind(entry.manifest) === "extension",
    ).length,
    skill: catalogEntries.filter((entry) => resolveExtensionKind(entry.manifest) === "skill")
      .length,
    templates: OFFICIAL_SPACE_TEMPLATES.length,
    themes: OFFICIAL_DISCOVER_THEMES.length,
  };
  const normalizedSearch = searchQuery.trim().toLowerCase();
  const matchesSearch = (parts: ReadonlyArray<string | undefined>) =>
    normalizedSearch.length === 0 ||
    parts.some((part) => typeof part === "string" && part.toLowerCase().includes(normalizedSearch));

  const showCatalogCards =
    kindFilter === "all" ||
    kindFilter === "app" ||
    kindFilter === "extension" ||
    kindFilter === "skill";
  const showTemplates = (kindFilter === "all" || kindFilter === "templates") && !installedOnly;
  const showThemes = (kindFilter === "all" || kindFilter === "themes") && !installedOnly;
  const filteredCatalogEntries = (
    kindFilter === "all"
      ? catalogEntries
      : showCatalogCards
        ? catalogEntries.filter((entry) => resolveExtensionKind(entry.manifest) === kindFilter)
        : []
  ).filter((entry) => {
    if (officialOnly && entry.tier !== "official") return false;
    if (installedOnly && !installedExtensions.some((e) => e.manifest.id === entry.manifest.id)) {
      return false;
    }
    return matchesSearch([
      entry.manifest.name,
      entry.manifest.id,
      entry.manifest.description,
      ...resolveExtensionWorksWith(entry.manifest),
    ]);
  });
  const filteredTemplates = showTemplates
    ? OFFICIAL_SPACE_TEMPLATES.filter((template) => {
        if (officialOnly && template.tier !== "official") return false;
        return matchesSearch([
          template.name,
          formatMessage(template.description),
          template.themeName,
          template.recommendedExtensionName,
        ]);
      })
    : [];
  const filteredThemes = showThemes
    ? OFFICIAL_DISCOVER_THEMES.filter((themeEntry) => {
        if (officialOnly && themeEntry.tier !== "official") return false;
        return matchesSearch([
          themeEntry.name,
          formatMessage(themeEntry.description),
          themeEntry.appearance,
        ]);
      })
    : [];
  const totalResultsCount =
    filteredCatalogEntries.length + filteredTemplates.length + filteredThemes.length;
  const activeHeading =
    kindFilter === "app"
      ? gt`Apps`
      : kindFilter === "extension"
        ? gt`Extensions`
        : kindFilter === "skill"
          ? gt`Skills`
          : kindFilter === "templates"
            ? gt`Space Templates`
            : kindFilter === "themes"
              ? gt`Themes`
              : gt`Discover`;

  const handleApplyThemeToSpace = (themeEntry: DiscoverThemeEntry) => {
    const installedId = ensureDiscoverThemeInstalled(themeEntry);
    updateSpace(activeSpace.id, {
      themeId: themeEntry.id === "default" ? undefined : installedId,
      accentColor: themeEntry.accentColor,
    });
    setTheme(installedId);
    toastManager.add({
      type: "success",
      title: gt`Applied ${{ theme: themeEntry.name }} to ${{ space: activeSpace.name }}`,
    });
  };

  const handleApplyThemeGlobally = (themeEntry: DiscoverThemeEntry) => {
    const installedId = ensureDiscoverThemeInstalled(themeEntry);
    updateSpace(activeSpace.id, { themeId: undefined });
    setTheme(installedId);
    toastManager.add({
      type: "success",
      title: gt`Applied ${{ theme: themeEntry.name }} globally`,
    });
  };

  const handleCreateSpaceFromTemplate = (template: SpaceTemplateEntry) => {
    const installedIds = new Set(
      installedExtensions.filter((ext) => ext.enabled).map((ext) => ext.manifest.id),
    );
    const installedThemeId = ensureDiscoverThemeInstalled(
      OFFICIAL_DISCOVER_THEMES.find((entry) => entry.id === template.themeId) ??
        OFFICIAL_DISCOVER_THEMES[0]!,
    );
    const { homeView, pinnedWebApps } = buildTemplateSpaceConfig(template, installedIds);
    const created = createSpace({
      name: template.name,
      icon: template.icon,
      accentColor: template.accentColor,
      themeId: installedThemeId,
      showCodeProjects: template.showCodeProjects,
      projectScope: template.showCodeProjects
        ? { kind: "all" }
        : { kind: "selected", projectKeys: [] },
      homeView,
      pinnedWebApps,
    });
    switchSpace(created.id, {
      navigate: (options) => navigate(options),
      setWorkspaceMode,
    });
    toastManager.add({
      type: "success",
      title: gt`Created ${{ name: created.name }} Space`,
      description:
        template.recommendedExtensionId && !installedIds.has(template.recommendedExtensionId)
          ? gt`Tip: install ${{ app: template.recommendedExtensionName ?? template.recommendedExtensionId }} in Discover to unlock its full start view.`
          : gt`Switched to your new Space with ${{ theme: template.themeName }}.`,
    });
  };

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
      <WorkspacePageHeader title={gt`Discover`} />
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-6">
          {/* Top centered Obsidian-style search bar */}
          <div className="flex items-center justify-center">
            <div className="flex h-10 w-full max-w-xl items-center gap-2.5 rounded-full border border-border/80 bg-card/85 px-4 shadow-xs transition-colors focus-within:border-ring/60">
              <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={gt`Search apps, extensions, skills, templates, and themes…`}
                aria-label={gt`Search Discover`}
                className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/75"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="cursor-pointer text-xs text-muted-foreground hover:text-foreground"
                >
                  <T>Clear</T>
                </button>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-8 md:grid-cols-[200px_1fr]">
            {/* Left Obsidian-style filter rail */}
            <aside className="flex flex-col gap-6">
              <div className="space-y-1.5">
                <div className="px-3 text-3xs font-medium uppercase tracking-wider text-muted-foreground/75">
                  <T>Type</T>
                </div>
                <nav className="flex flex-col gap-0.5" aria-label={gt`Discover categories`}>
                  {(
                    [
                      {
                        id: "all",
                        label: gt`All`,
                        count: kindCounts.all + kindCounts.templates + kindCounts.themes,
                        Icon: CompassIcon,
                      },
                      { id: "app", label: gt`Apps`, count: kindCounts.app, Icon: AppWindowIcon },
                      {
                        id: "extension",
                        label: gt`Extensions`,
                        count: kindCounts.extension,
                        Icon: PlugIcon,
                      },
                      {
                        id: "skill",
                        label: gt`Skills`,
                        count: kindCounts.skill,
                        Icon: BookOpenIcon,
                      },
                      {
                        id: "templates",
                        label: gt`Templates`,
                        count: kindCounts.templates,
                        Icon: LayersIcon,
                      },
                      {
                        id: "themes",
                        label: gt`Themes`,
                        count: kindCounts.themes,
                        Icon: PaletteIcon,
                      },
                    ] as const
                  ).map((tab) => {
                    const isSelected = kindFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setKindFilter(tab.id)}
                        className={
                          isSelected
                            ? "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full bg-primary px-3 text-left text-xs font-medium text-primary-foreground shadow-xs transition-colors"
                            : "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                        }
                      >
                        <tab.Icon className="size-3.5 shrink-0" />
                        <span className="flex-1 truncate">{tab.label}</span>
                        <span
                          className={
                            isSelected
                              ? "text-2xs text-primary-foreground/80"
                              : "text-2xs text-muted-foreground/70"
                          }
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="space-y-1.5">
                <div className="px-3 text-3xs font-medium uppercase tracking-wider text-muted-foreground/75">
                  <T>Filter</T>
                </div>
                <div className="flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => setOfficialOnly((prev) => !prev)}
                    className={
                      officialOnly
                        ? "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full bg-accent px-3 text-left text-xs font-medium text-foreground transition-colors"
                        : "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                    }
                  >
                    <BadgeCheckIcon className="size-3.5 shrink-0" />
                    <span className="flex-1 truncate">
                      <T>Official</T>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setInstalledOnly((prev) => !prev)}
                    className={
                      installedOnly
                        ? "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full bg-accent px-3 text-left text-xs font-medium text-foreground transition-colors"
                        : "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                    }
                  >
                    <CheckCircle2Icon className="size-3.5 shrink-0" />
                    <span className="flex-1 truncate">
                      <T>Installed</T>
                    </span>
                    <span className="text-2xs text-muted-foreground/70">
                      {installedExtensions.filter((e) => e.enabled).length}
                    </span>
                  </button>
                </div>
              </div>
            </aside>

            {/* Right Obsidian-style main results column */}
            <div className="flex min-w-0 flex-col gap-8">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                    {activeHeading}
                  </h1>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    <T>
                      <Var>{totalResultsCount}</Var> results
                    </T>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center rounded-lg border border-border/80 bg-card p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewMode("list")}
                      className={
                        viewMode === "list"
                          ? "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-medium text-foreground"
                          : "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground hover:text-foreground"
                      }
                    >
                      <ListIcon className="size-3.5" />
                      <span>
                        <T>List</T>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("cards")}
                      className={
                        viewMode === "cards"
                          ? "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-medium text-foreground"
                          : "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground hover:text-foreground"
                      }
                    >
                      <LayoutGridIcon className="size-3.5" />
                      <span>
                        <T>Cards</T>
                      </span>
                    </button>
                  </div>
                  <Button
                    size="xs"
                    variant="outline"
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

              <section className="space-y-4">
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

                {showCatalogCards && filteredCatalogEntries.length === 0 && kindFilter !== "all" ? (
                  <div className="rounded-xl border border-dashed border-border/70 bg-muted/20 p-6 text-center text-xs text-muted-foreground">
                    {kindFilter === "skill" ? (
                      <T>
                        No catalog skills published yet. Skills (SKILL.md playbooks) will appear
                        here as they are added to the catalog, or you can install one from a URL or
                        local folder below.
                      </T>
                    ) : (
                      <T>No items match this filter.</T>
                    )}
                  </div>
                ) : null}

                {showCatalogCards && filteredCatalogEntries.length > 0 ? (
                  <div
                    className={
                      viewMode === "cards"
                        ? "grid grid-cols-1 gap-3.5 sm:grid-cols-2"
                        : "flex flex-col gap-2.5"
                    }
                  >
                    {filteredCatalogEntries.map((entry) => {
                      const installed = installedById.get(entry.manifest.id);
                      const isBusy = busyId === entry.manifest.id;
                      const modeSlot = entry.manifest.slots.find(
                        (slot) => slot.kind === "workspace-mode",
                      );
                      const kind = resolveExtensionKind(entry.manifest);
                      const worksWith = resolveExtensionWorksWith(entry.manifest);
                      const requiredExtIds = entry.manifest.requiresExtensions ?? [];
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
                      const kindLabel =
                        kind === "app" ? gt`App` : kind === "skill" ? gt`Skill` : gt`Extension`;

                      return (
                        <div
                          key={entry.manifest.id}
                          className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-xs"
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2.5">
                                <AppSquircleIcon
                                  extensionId={entry.manifest.id}
                                  slotId={modeSlot?.id ?? entry.manifest.id}
                                  category={entry.manifest.category}
                                  size="dock"
                                />
                                <div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <h3 className="text-sm font-semibold text-foreground">
                                      {entry.manifest.name}
                                    </h3>
                                    <Badge variant="outline">{kindLabel}</Badge>
                                    {tierLabel ? (
                                      <Badge variant="secondary">{tierLabel}</Badge>
                                    ) : null}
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

                            {worksWith.length > 0 || requiredExtIds.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
                                {worksWith.length > 0 ? (
                                  <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5">
                                    <T>Works with:</T>
                                    <span className="font-medium text-foreground">
                                      {worksWith.join(" · ")}
                                    </span>
                                  </span>
                                ) : null}
                                {requiredExtIds.map((reqId) => {
                                  const reqInstalled = installedById.get(reqId);
                                  const reqReady = Boolean(reqInstalled?.enabled);
                                  const reqName =
                                    reqInstalled?.manifest.name ??
                                    catalogEntries.find((c) => c.manifest.id === reqId)?.manifest
                                      .name ??
                                    reqId;
                                  return (
                                    <span
                                      key={reqId}
                                      className={
                                        reqReady
                                          ? "inline-flex items-center gap-1 rounded-md border border-success/30 bg-success/10 px-2 py-0.5 text-success"
                                          : "inline-flex items-center gap-1 rounded-md border border-warning/30 bg-warning/10 px-2 py-0.5 text-warning"
                                      }
                                    >
                                      {reqReady ? (
                                        <T>
                                          Requires <Var>{reqName}</Var> (installed)
                                        </T>
                                      ) : (
                                        <T>
                                          Requires <Var>{reqName}</Var>
                                        </T>
                                      )}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : null}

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
                                    <Button
                                      size="sm"
                                      onClick={() => openExtensionWorkspace(installed)}
                                    >
                                      <T>
                                        Open <Var>{entry.manifest.name}</Var>
                                      </T>
                                    </Button>
                                    {kind === "app" ? (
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
                                    ) : null}
                                  </>
                                ) : null}
                                {updateState.hasUpdate ? (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={
                                      !canManageExtensions ||
                                      compatibility !== "compatible" ||
                                      isBusy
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
                                <T>
                                  Bundle unavailable locally. Install via URL or local path below.
                                </T>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </section>

              {showTemplates && filteredTemplates.length > 0 ? (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      <LayersIcon className="size-3.5" />
                      <span>
                        <T>Space Templates</T>
                      </span>
                    </h2>
                    <span className="text-xs text-muted-foreground">
                      <T>1-click ready-made workspaces</T>
                    </span>
                  </div>
                  <div
                    className={
                      viewMode === "cards"
                        ? "grid grid-cols-1 gap-3.5 sm:grid-cols-2"
                        : "flex flex-col gap-2.5"
                    }
                  >
                    {filteredTemplates.map((template) => {
                      const recInstalled = template.recommendedExtensionId
                        ? Boolean(installedById.get(template.recommendedExtensionId)?.enabled)
                        : true;
                      return (
                        <div
                          key={template.id}
                          className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-xs"
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2.5">
                                <span
                                  aria-hidden
                                  className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-white shadow-xs ring-1 ring-inset ring-white/20"
                                  style={{ backgroundColor: template.accentColor }}
                                >
                                  <LayersIcon className="size-4" />
                                </span>
                                <div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <h3 className="text-sm font-semibold text-foreground">
                                      {template.name}
                                    </h3>
                                    <Badge variant="outline">
                                      <T>Template</T>
                                    </Badge>
                                    <Badge variant="secondary">
                                      <T>Official</T>
                                    </Badge>
                                  </div>
                                  <p className="text-xs text-muted-foreground">
                                    <T>
                                      Theme: <Var>{template.themeName}</Var>
                                    </T>
                                  </p>
                                </div>
                              </div>
                            </div>

                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {formatMessage(template.description)}
                            </p>

                            <ul className="space-y-1.5 text-xs text-muted-foreground">
                              {template.highlights.map((highlight) => (
                                <li key={highlight} className="flex items-start gap-1.5">
                                  <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-success" />
                                  <span>{formatMessage(highlight)}</span>
                                </li>
                              ))}
                            </ul>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                            <Button
                              size="sm"
                              onClick={() => handleCreateSpaceFromTemplate(template)}
                            >
                              <T>Create Space</T>
                            </Button>
                            {template.recommendedExtensionName ? (
                              <span
                                className={
                                  recInstalled
                                    ? "text-2xs text-success"
                                    : "text-2xs text-muted-foreground"
                                }
                              >
                                {recInstalled ? (
                                  <T>
                                    <Var>{template.recommendedExtensionName}</Var> ready
                                  </T>
                                ) : (
                                  <T>
                                    Best with <Var>{template.recommendedExtensionName}</Var>
                                  </T>
                                )}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {showThemes && filteredThemes.length > 0 ? (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      <PaletteIcon className="size-3.5" />
                      <span>
                        <T>Themes</T>
                      </span>
                    </h2>
                    <span className="text-xs text-muted-foreground">
                      <T>
                        Apply globally or just to <Var>{activeSpace.name}</Var>
                      </T>
                    </span>
                  </div>
                  <div
                    className={
                      viewMode === "cards"
                        ? "grid grid-cols-1 gap-3.5 sm:grid-cols-2"
                        : "flex flex-col gap-2.5"
                    }
                  >
                    {filteredThemes.map((themeEntry) => {
                      const isAppliedToSpace =
                        activeSpace.themeId === themeEntry.id ||
                        (themeEntry.id === "default" && !activeSpace.themeId);
                      const isGlobalActive =
                        activeGlobalTheme === themeEntry.id ||
                        (themeEntry.id === "default" &&
                          (activeGlobalTheme === "system" ||
                            activeGlobalTheme === "light" ||
                            activeGlobalTheme === "dark"));
                      return (
                        <div
                          key={themeEntry.id}
                          className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-card p-5 shadow-xs"
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h3 className="text-sm font-semibold text-foreground">
                                    {themeEntry.name}
                                  </h3>
                                  <Badge variant="outline">
                                    {themeEntry.appearance === "adaptive" ? (
                                      <T>Light & Dark</T>
                                    ) : themeEntry.appearance === "light" ? (
                                      <T>Light</T>
                                    ) : (
                                      <T>Dark</T>
                                    )}
                                  </Badge>
                                  <Badge variant="secondary">
                                    <T>Official</T>
                                  </Badge>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                {themeEntry.swatches.map((hex) => (
                                  <span
                                    key={hex}
                                    aria-hidden
                                    className="size-4 rounded-full border border-border/70 shadow-xs"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </div>
                            </div>

                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {formatMessage(themeEntry.description)}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                            <Button
                              size="sm"
                              variant={isAppliedToSpace ? "secondary" : "default"}
                              onClick={() => handleApplyThemeToSpace(themeEntry)}
                            >
                              {isAppliedToSpace ? (
                                <T>Active on Space</T>
                              ) : (
                                <T>
                                  Apply to <Var>{activeSpace.name}</Var>
                                </T>
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleApplyThemeGlobally(themeEntry)}
                            >
                              {isGlobalActive && !activeSpace.themeId ? (
                                <T>Global Default</T>
                              ) : (
                                <T>Apply Globally</T>
                              )}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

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
                            <p className="text-xs text-muted-foreground">
                              {ext.manifest.description}
                            </p>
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
                      Install any Sandbox package containing a sandbox-extension.json manifest from
                      a GitHub repository URL, archive (.tar.gz), raw manifest URL, or built local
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
          </div>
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
