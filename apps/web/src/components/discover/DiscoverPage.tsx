import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { AuthSettingsWriteScope } from "@t3tools/contracts/auth";
import {
  checkExtensionCompatibility,
  type ExtensionCatalogEntry,
  type ExtensionKind,
  type ExtensionPermission,
  type ExtensionSource,
  getExtensionUpdateState,
  type InstalledExtension,
  resolveExtensionKind,
  resolveExtensionWorksWith,
} from "@t3tools/contracts/extensions";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useNavigate } from "@tanstack/react-router";
import {
  ActivityIcon,
  AppWindowIcon,
  BadgeCheckIcon,
  BookOpenIcon,
  CheckCircle2Icon,
  CheckSquareIcon,
  ClockIcon,
  Code2Icon,
  CompassIcon,
  ExternalLinkIcon,
  FlaskConicalIcon,
  FolderIcon,
  GlobeIcon,
  HomeIcon,
  LayoutGridIcon,
  LayersIcon,
  ListIcon,
  NotebookPenIcon,
  PaletteIcon,
  PlugIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  ShieldAlertIcon,
  SlidersHorizontalIcon,
  StickyNoteIcon,
  TargetIcon,
  TimerIcon,
  Trash2Icon,
  UploadIcon,
  WrenchIcon,
} from "lucide-react";
import { msg, Plural, T, useGT, useMessages, Var } from "gt-react";
import { useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { openStandaloneAppWindow, setWorkspaceMode } from "../../extensions/extensionRuntime";
import { useSyncExtensionToLinkedMachines } from "../../extensions/useSyncExtensionToLinkedMachines";
import { useTheme } from "../../hooks/useTheme";
import {
  createSpace,
  deleteSavedSpaceTemplate,
  getActiveSpace,
  GLOBAL_THEME_BACKUP_KEY,
  importSpaceTemplateJson,
  resolveSpaceLayout,
  SPACE_LAYOUT_PRESETS,
  updateSpace,
  updateSpaceLayout,
  useSavedSpaceTemplatesStore,
  useSpacesStore,
  type SavedSpaceTemplate,
} from "../../spacesStore";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { switchSpace } from "../../workspaceTabsStore";
import { T3Wordmark } from "../T3Wordmark";
import { AppSquircleIcon } from "../sidebar/SidebarAppVisuals";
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
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import {
  buildTemplateSpaceConfig,
  ensureDiscoverThemeInstalled,
  isBuiltinSpaceRoomExtensionId,
  OFFICIAL_DISCOVER_THEMES,
  OFFICIAL_SPACE_TEMPLATES,
  OFFICIAL_STARTER_WIDGETS,
  type DiscoverThemeEntry,
  type SpaceTemplateEntry,
  type StarterWidgetCatalogEntry,
} from "./discoverCatalogData";

const PERMISSION_META: Record<
  ExtensionPermission,
  { readonly label: string; readonly detail: string }
> = {
  "ui.slots": {
    label: msg("Workspace UI slots"),
    detail: msg("Adds modes, panels, or home cards inside Base Sandbox."),
  },
  "workspace.read": {
    label: msg("Read workspace files"),
    detail: msg("Inspects files in the active project workspace."),
  },
  "workspace.write": {
    label: msg("Edit workspace files"),
    detail: msg("Applies source edits directly to your project files."),
  },
  "preview.bridge": {
    label: msg("Browser preview inspection"),
    detail: msg("Connects to the live embedded preview to inspect and edit DOM/React elements."),
  },
  "mcp.tools": {
    label: msg("Agent MCP tools"),
    detail: msg("Exposes specialized tools to coding agents while this extension is active."),
  },
  "shell.navigate": {
    label: msg("App navigation"),
    detail: msg("Switches between routes and workspace modes."),
  },
  "network.fetch": {
    label: msg("Network access"),
    detail: msg("Allows the extension to make outbound HTTP requests."),
  },
  "storage.local": {
    label: msg("Local storage"),
    detail: msg("Stores extension preferences and local state on this device."),
  },
  "agent.context": {
    label: msg("Agent prompt context"),
    detail: msg("Provides extension instructions to coding agents while active."),
  },
  "process.spawn": {
    label: msg("Background processes"),
    detail: msg("Spawns local helper processes inside your project workspace."),
  },
};

type DiscoverCategoryFilter = "all" | "writing" | "design" | "developer-tools" | "productivity";

type UnifiedDiscoverItem =
  | {
      readonly type: "catalog";
      readonly id: string;
      readonly name: string;
      readonly description: string;
      readonly kind: ExtensionKind;
      readonly category: DiscoverCategoryFilter;
      readonly official: boolean;
      readonly installed: boolean;
      readonly entry: ExtensionCatalogEntry;
      readonly installedExt: InstalledExtension | undefined;
    }
  | {
      readonly type: "template";
      readonly id: string;
      readonly name: string;
      readonly description: string;
      readonly kind: "templates";
      readonly category: DiscoverCategoryFilter;
      readonly official: boolean;
      readonly installed: boolean;
      readonly template: SpaceTemplateEntry;
    }
  | {
      readonly type: "widget";
      readonly id: string;
      readonly name: string;
      readonly description: string;
      readonly kind: "widgets";
      readonly category: DiscoverCategoryFilter;
      readonly official: boolean;
      readonly installed: boolean;
      readonly widget: StarterWidgetCatalogEntry;
    }
  | {
      readonly type: "saved-template";
      readonly id: string;
      readonly name: string;
      readonly description: string;
      readonly kind: "templates";
      readonly category: DiscoverCategoryFilter;
      readonly official: boolean;
      readonly installed: boolean;
      readonly savedTemplate: SavedSpaceTemplate;
    }
  | {
      readonly type: "theme";
      readonly id: string;
      readonly name: string;
      readonly description: string;
      readonly kind: "themes";
      readonly category: DiscoverCategoryFilter;
      readonly official: boolean;
      readonly installed: boolean;
      readonly themeEntry: DiscoverThemeEntry;
    };

function resolveCatalogCategory(entry: ExtensionCatalogEntry): DiscoverCategoryFilter {
  const id = entry.manifest.id.toLowerCase();
  if (id.includes("freewrite")) return "writing";
  if (entry.manifest.category === "design" || id.includes("design")) return "design";
  if (entry.manifest.category === "developer-tools") return "developer-tools";
  return "productivity";
}

function resolveTemplateCategory(template: SpaceTemplateEntry): DiscoverCategoryFilter {
  if (template.id.includes("writer")) return "writing";
  if (template.id.includes("designer")) return "design";
  if (template.id.includes("build")) return "developer-tools";
  return "productivity";
}

function ThemeSwatchSquircle({
  swatches,
}: {
  readonly swatches: readonly [string, string, string, string];
}) {
  return (
    <span
      aria-hidden
      className="grid size-10 shrink-0 grid-cols-2 grid-rows-2 overflow-hidden rounded-xl border border-border/70 shadow-xs"
    >
      <span style={{ backgroundColor: swatches[0] }} />
      <span style={{ backgroundColor: swatches[1] }} />
      <span style={{ backgroundColor: swatches[2] }} />
      <span style={{ backgroundColor: swatches[3] }} />
    </span>
  );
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

  const [selectedItem, setSelectedItem] = useState<UnifiedDiscoverItem | null>(null);
  const [customInstallOpen, setCustomInstallOpen] = useState(false);
  const [customSourceKind, setCustomSourceKind] = useState<"url" | "local">("url");
  const [customSourceValue, setCustomSourceValue] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<
    "all" | ExtensionKind | "templates" | "widgets" | "themes"
  >("all");
  const [categoryFilter, setCategoryFilter] = useState<DiscoverCategoryFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<"cards" | "list">("cards");
  const [sortBy, setSortBy] = useState<"featured" | "name">("featured");
  const [officialOnly, setOfficialOnly] = useState(false);
  const [installedOnly, setInstalledOnly] = useState(false);

  const activeSpace = useSpacesStore(getActiveSpace);
  const allSpaces = useSpacesStore((state) => state.spaces);
  const activeSpaceLayout = resolveSpaceLayout(activeSpace);
  const savedTemplates = useSavedSpaceTemplatesStore((state) => state.templates);
  const { theme: activeGlobalTheme, setTheme } = useTheme();

  const catalogEntries: ReadonlyArray<ExtensionCatalogEntry> = catalogResult.data?.entries ?? [];
  const installedExtensions: ReadonlyArray<InstalledExtension> =
    installedResult.data?.extensions ?? [];

  const installedById = new Map<string, InstalledExtension>();
  for (const item of installedExtensions) {
    installedById.set(item.manifest.id, item);
  }

  const allItems: ReadonlyArray<UnifiedDiscoverItem> = [
    ...catalogEntries.map((entry): UnifiedDiscoverItem => {
      const installedExt = installedById.get(entry.manifest.id);
      return {
        type: "catalog",
        id: entry.manifest.id,
        name: entry.manifest.name,
        description: entry.manifest.description,
        kind: resolveExtensionKind(entry.manifest),
        category: resolveCatalogCategory(entry),
        official: entry.tier === "official",
        installed: Boolean(installedExt?.enabled),
        entry,
        installedExt,
      };
    }),
    ...OFFICIAL_SPACE_TEMPLATES.map((template): UnifiedDiscoverItem => ({
      type: "template",
      id: template.id,
      name: template.name,
      description: formatMessage(template.description),
      kind: "templates",
      category: resolveTemplateCategory(template),
      official: template.tier === "official",
      installed: false,
      template,
    })),
    ...savedTemplates.map((savedTemplate): UnifiedDiscoverItem => ({
      type: "saved-template",
      id: savedTemplate.id,
      name: savedTemplate.name,
      description: savedTemplate.description,
      kind: "templates",
      category: savedTemplate.showCodeProjects ? "developer-tools" : "productivity",
      official: false,
      installed: false,
      savedTemplate,
    })),
    ...OFFICIAL_STARTER_WIDGETS.map((widget): UnifiedDiscoverItem => {
      const cardId = `widget:${widget.id}`;
      const isAdded =
        activeSpaceLayout.homeGrid.main.includes(cardId) ||
        activeSpaceLayout.homeGrid.side.includes(cardId) ||
        activeSpaceLayout.pinnedGlances.some((glance) => glance.widgetId === widget.id);
      return {
        type: "widget",
        id: widget.id,
        name: widget.name,
        description: formatMessage(widget.description),
        kind: "widgets",
        category: "productivity",
        official: true,
        installed: isAdded,
        widget,
      };
    }),
    ...OFFICIAL_DISCOVER_THEMES.map((themeEntry): UnifiedDiscoverItem => {
      const isApplied =
        activeSpace.themeId === themeEntry.id ||
        (themeEntry.id === "default" && !activeSpace.themeId);
      return {
        type: "theme",
        id: themeEntry.id,
        name: themeEntry.name,
        description: formatMessage(themeEntry.description),
        kind: "themes",
        category: "design",
        official: themeEntry.tier === "official",
        installed: isApplied,
        themeEntry,
      };
    }),
  ];

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredItems = allItems
    .filter((item) => {
      if (kindFilter !== "all" && item.kind !== kindFilter) return false;
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (officialOnly && !item.official) return false;
      if (installedOnly && !item.installed) return false;
      if (normalizedSearch.length > 0) {
        const haystack = [
          item.name,
          item.id,
          item.description,
          ...(item.type === "catalog" ? resolveExtensionWorksWith(item.entry.manifest) : []),
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(normalizedSearch)) return false;
      }
      return true;
    })
    .toSorted((left, right) => (sortBy === "name" ? left.name.localeCompare(right.name) : 0));

  const countByKind = (kind: "all" | ExtensionKind | "templates" | "widgets" | "themes") =>
    kind === "all" ? allItems.length : allItems.filter((item) => item.kind === kind).length;

  const countByCategory = (cat: DiscoverCategoryFilter) =>
    allItems.filter((item) => item.category === cat).length;

  const activeHeading =
    kindFilter === "app"
      ? gt`Apps`
      : kindFilter === "extension"
        ? gt`Extensions`
        : kindFilter === "skill"
          ? gt`Skills`
          : kindFilter === "templates"
            ? gt`Templates`
            : kindFilter === "widgets"
              ? gt`Widgets`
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
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(GLOBAL_THEME_BACKUP_KEY);
    }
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
    const presetLayout =
      template.layoutPresetId && template.layoutPresetId in SPACE_LAYOUT_PRESETS
        ? SPACE_LAYOUT_PRESETS[template.layoutPresetId]
        : undefined;
    const { homeView, pinnedWebApps } = buildTemplateSpaceConfig(template, installedIds);
    const created = createSpace({
      name: template.name,
      icon: template.icon,
      accentColor: template.accentColor,
      themeId: installedThemeId,
      primaryAppId:
        homeView.kind === "app" && template.recommendedExtensionId
          ? template.recommendedExtensionId
          : null,
      ...(template.layoutPresetId ? { templateId: template.layoutPresetId } : {}),
      ...(presetLayout ? { layout: presetLayout, defaultLayout: presetLayout } : {}),
      showCodeProjects: template.showCodeProjects,
      projectScope: template.showCodeProjects
        ? { kind: "all" }
        : { kind: "selected", projectKeys: [] },
      homeView,
      pinnedWebApps,
    });
    setSelectedItem(null);
    switchSpace(created.id, {
      navigate: (options) => navigate(options),
      setWorkspaceMode,
    });
    toastManager.add({
      type: "success",
      title: gt`Created ${{ name: created.name }} Space`,
      description:
        template.recommendedExtensionId &&
        !isBuiltinSpaceRoomExtensionId(template.recommendedExtensionId) &&
        !installedIds.has(template.recommendedExtensionId)
          ? gt`Tip: install ${{ app: template.recommendedExtensionName ?? template.recommendedExtensionId }} in Discover to unlock its full start view.`
          : gt`Switched to your new Space with ${{ theme: template.themeName }}.`,
    });
  };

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
    setCustomInstallOpen(false);
    setSelectedItem(null);
    toastManager.add({
      type: "success",
      title: gt`${result.value.extension.manifest.name} installed`,
      description: gt`v${result.value.extension.manifest.version} is now active in your workspace.`,
    });
  };

  const hasActiveFilters =
    kindFilter !== "all" ||
    categoryFilter !== "all" ||
    officialOnly ||
    installedOnly ||
    searchQuery.trim().length > 0;

  const clearFilters = () => {
    setKindFilter("all");
    setCategoryFilter("all");
    setOfficialOnly(false);
    setInstalledOnly(false);
    setSearchQuery("");
  };

  const runUninstall = async (ext: InstalledExtension) => {
    if (!primaryEnvironmentId || busyId !== null) return;
    const message = gt`Uninstall ${{ name: ext.manifest.name }}? Its extension files will be removed from this environment.`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive", initialFocus: "cancel" })) ??
      window.confirm(message);
    if (!confirmed) return;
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
    setSelectedItem(null);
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
      description: gt`Restored the previous version.`,
    });
  };

  const openExtensionWorkspace = (ext: InstalledExtension) => {
    const modeSlot = ext.manifest.slots.find((slot) => slot.kind === "workspace-mode");
    if (modeSlot) {
      setSelectedItem(null);
      setWorkspaceMode(modeSlot.id);
      void navigate({ to: "/" });
    }
  };

  const handleUseSavedTemplate = (template: SavedSpaceTemplate) => {
    const created = createSpace({
      name: template.name,
      icon: template.icon,
      accentColor: template.accentColor,
      themeId: template.themeId,
      showCodeProjects: template.showCodeProjects,
      primaryAppId: template.primaryAppId,
      enabledAddons: [...template.enabledAddons],
      projectScope: template.showCodeProjects
        ? { kind: "all" }
        : { kind: "selected", projectKeys: [] },
      pinnedWebApps: template.pinnedWebApps,
      homeView:
        template.primaryAppId === "sandbox.daily-focus"
          ? { kind: "app", workspaceMode: "daily-focus" }
          : template.primaryAppId === "sandbox.reading-room"
            ? { kind: "app", workspaceMode: "reading-room" }
            : { kind: "default" },
      layout: template.layout,
      defaultLayout: template.layout,
    });
    setSelectedItem(null);
    switchSpace(created.id, {
      navigate: (options) => navigate(options),
      setWorkspaceMode,
    });
    toastManager.add({
      type: "success",
      title: gt`Created ${{ name: created.name }} Space`,
    });
  };

  const handleAddStarterWidget = (
    widget: StarterWidgetCatalogEntry,
    placement: "home" | "glance",
  ) => {
    const cardId = `widget:${widget.id}`;
    if (placement === "glance") {
      const targetOtherSpace =
        widget.id === "cross-space-status"
          ? allSpaces.find((entry) => entry.id !== activeSpace.id)
          : undefined;
      updateSpaceLayout(activeSpace.id, {
        pinnedGlances: [
          ...activeSpaceLayout.pinnedGlances.filter((entry) => entry.widgetId !== widget.id),
          {
            id: `glance:${widget.id}`,
            kind:
              widget.id === "focus-timer"
                ? "focus-timer"
                : widget.id === "goal-ring"
                  ? "goal"
                  : widget.id === "cross-space-status"
                    ? "cross-space-status"
                    : "widget",
            label: targetOtherSpace ? targetOtherSpace.name : widget.name,
            ...(targetOtherSpace ? { spaceId: targetOtherSpace.id } : {}),
            widgetId: widget.id,
          },
        ],
      });
    } else {
      const targetColumn = widget.defaultPlacement;
      const current = activeSpaceLayout.homeGrid[targetColumn];
      if (!current.includes(cardId)) {
        updateSpaceLayout(activeSpace.id, {
          homeGrid: {
            ...activeSpaceLayout.homeGrid,
            [targetColumn]: [...current, cardId],
          },
        });
      }
    }
    toastManager.add({
      type: "success",
      title: gt`Added ${{ widget: widget.name }} to ${{ space: activeSpace.name }}`,
    });
  };

  const handleImportTemplateFile = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void file.text().then((text) => {
        const imported = importSpaceTemplateJson(text);
        toastManager.add(
          imported
            ? {
                type: "success",
                title: gt`Imported template "${imported.name}"`,
              }
            : {
                type: "error",
                title: gt`Could not import template JSON`,
              },
        );
      });
    };
    input.click();
  };

  const renderItemIcon = (item: UnifiedDiscoverItem) => {
    if (item.type === "theme") {
      return <ThemeSwatchSquircle swatches={item.themeEntry.swatches} />;
    }
    if (item.type === "widget") {
      const WidgetIcon =
        item.widget.id === "top3"
          ? CheckSquareIcon
          : item.widget.id === "quick-note"
            ? StickyNoteIcon
            : item.widget.id === "focus-timer"
              ? TimerIcon
              : item.widget.id === "goal-ring"
                ? TargetIcon
                : item.widget.id === "countdown"
                  ? ClockIcon
                  : ActivityIcon;
      return (
        <span
          aria-hidden
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary shadow-xs ring-1 ring-inset ring-primary/20"
        >
          <WidgetIcon className="size-4.5" strokeWidth={2} />
        </span>
      );
    }
    const renderTemplateGlyph = (iconName: string) => {
      switch (iconName) {
        case "code":
          return <Code2Icon className="size-4.5" strokeWidth={2.1} />;
        case "book":
          return <BookOpenIcon className="size-4.5" strokeWidth={2.1} />;
        case "palette":
          return <PaletteIcon className="size-4.5" strokeWidth={2.1} />;
        case "home":
          return <HomeIcon className="size-4.5" strokeWidth={2.1} />;
        case "flask":
          return <FlaskConicalIcon className="size-4.5" strokeWidth={2.1} />;
        default:
          return <LayersIcon className="size-4.5" strokeWidth={2.1} />;
      }
    };
    if (item.type === "saved-template") {
      return (
        <span
          aria-hidden
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs ring-1 ring-inset ring-white/20"
          style={{ backgroundColor: item.savedTemplate.accentColor ?? "#6366f1" }}
        >
          {renderTemplateGlyph(item.savedTemplate.icon)}
        </span>
      );
    }
    if (item.type === "template") {
      return (
        <span
          aria-hidden
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs ring-1 ring-inset ring-white/20"
          style={{ backgroundColor: item.template.accentColor }}
        >
          {renderTemplateGlyph(item.template.icon)}
        </span>
      );
    }
    const modeSlot = item.entry.manifest.slots.find((slot) => slot.kind === "workspace-mode");
    return (
      <AppSquircleIcon
        extensionId={item.entry.manifest.id}
        slotId={modeSlot?.id ?? item.entry.manifest.id}
        category={item.entry.manifest.category}
        size="dock"
        className="size-10 rounded-xl"
      />
    );
  };

  const activeCatalogDetail =
    selectedItem?.type === "catalog"
      ? {
          entry: selectedItem.entry,
          installed: installedById.get(selectedItem.entry.manifest.id),
          kind: selectedItem.kind,
        }
      : null;

  const updatableCatalogItems = allItems.filter(
    (item): item is Extract<UnifiedDiscoverItem, { readonly type: "catalog" }> =>
      item.type === "catalog" &&
      item.installedExt !== undefined &&
      getExtensionUpdateState(item.entry, item.installedExt).hasUpdate,
  );

  const handleUpdateAll = async () => {
    for (const item of updatableCatalogItems) {
      await runInstall(item.entry.source, item.entry.manifest.id, item.entry.manifest.permissions);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      {/* Top Obsidian-style bar */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border/50 px-6 py-2 sm:flex-nowrap sm:gap-4 sm:py-0">
        <div className="flex shrink-0 items-center gap-2">
          <T3Wordmark className="size-4 text-primary" aria-hidden />
          <span className="text-sm font-semibold tracking-tight text-foreground">
            <T>Sandbox</T>
          </span>
        </div>

        <div className="order-3 flex h-9 w-full items-center gap-2 rounded-full border border-border/75 bg-card/85 px-3.5 transition-colors focus-within:border-ring/60 focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/60 sm:order-none sm:max-w-lg">
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={gt`Search apps, extensions, skills, templates, and themes…`}
            aria-label={gt`Search Discover`}
            className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-hidden placeholder:text-muted-foreground/75 sm:text-xs"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="cursor-pointer rounded-sm text-2xs text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <T>Clear</T>
            </button>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button size="xs" variant="ghost" onClick={() => setCustomInstallOpen(true)}>
            <PlusIcon className="size-3.5" />
            <span>
              <T>Install custom</T>
            </span>
          </Button>
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={catalogResult.isPending}
                onClick={() => {
                  if (forceCatalogRefresh) {
                    catalogResult.refresh();
                  } else {
                    setForceCatalogRefresh(true);
                  }
                }}
                aria-label={gt`Refresh catalog`}
              />
            }
            label={gt`Refresh remote extension catalog`}
            side="bottom"
          >
            <RefreshCwIcon
              className={`size-3.5 ${catalogResult.isPending ? "motion-safe:animate-spin" : ""}`}
            />
          </SharedTooltipTrigger>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-8 px-6 py-7 md:grid-cols-[200px_1fr]">
          {/* Left Obsidian-style filter rail */}
          <aside className="flex flex-col gap-6">
            <div className="space-y-1.5">
              <div className="px-3 text-2xs font-medium uppercase tracking-wider text-muted-foreground/80">
                <T>Type</T>
              </div>
              <nav className="flex flex-col gap-0.5" aria-label={gt`Discover types`}>
                {(
                  [
                    { id: "all", label: gt`All`, Icon: CompassIcon },
                    { id: "app", label: gt`Apps`, Icon: AppWindowIcon },
                    { id: "extension", label: gt`Extensions`, Icon: PlugIcon },
                    { id: "skill", label: gt`Skills`, Icon: BookOpenIcon },
                    { id: "templates", label: gt`Templates`, Icon: LayersIcon },
                    { id: "widgets", label: gt`Widgets`, Icon: SlidersHorizontalIcon },
                    { id: "themes", label: gt`Themes`, Icon: PaletteIcon },
                  ] as const
                ).map((tab) => {
                  const isSelected = kindFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setKindFilter(tab.id)}
                      className={
                        isSelected
                          ? "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full bg-primary px-3 text-left text-xs font-medium text-primary-foreground shadow-xs outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          : "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-xs text-muted-foreground outline-hidden transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      }
                    >
                      <tab.Icon className="size-3.5 shrink-0" />
                      <span className="flex-1 truncate">{tab.label}</span>
                      <span
                        className={
                          isSelected
                            ? "tabular-nums text-2xs text-primary-foreground/80"
                            : "tabular-nums text-2xs text-muted-foreground/70"
                        }
                      >
                        {countByKind(tab.id)}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-1.5">
              <div className="px-3 text-2xs font-medium uppercase tracking-wider text-muted-foreground/80">
                <T>Categories</T>
              </div>
              <div className="flex flex-col gap-0.5">
                {(
                  [
                    { id: "writing", label: gt`Writing`, Icon: NotebookPenIcon },
                    { id: "design", label: gt`Design`, Icon: PaletteIcon },
                    { id: "developer-tools", label: gt`Developer`, Icon: Code2Icon },
                    { id: "productivity", label: gt`Productivity`, Icon: WrenchIcon },
                  ] as const
                ).map((cat) => {
                  const isSelected = categoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setCategoryFilter(isSelected ? "all" : cat.id)}
                      className={
                        isSelected
                          ? "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full bg-accent px-3 text-left text-xs font-medium text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          : "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-xs text-muted-foreground outline-hidden transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      }
                    >
                      <cat.Icon className="size-3.5 shrink-0" />
                      <span className="flex-1 truncate">{cat.label}</span>
                      <span className="tabular-nums text-2xs text-muted-foreground/70">
                        {countByCategory(cat.id)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="px-3 text-2xs font-medium uppercase tracking-wider text-muted-foreground/80">
                <T>Other</T>
              </div>
              <div className="flex flex-col gap-0.5">
                <button
                  type="button"
                  aria-pressed={officialOnly}
                  onClick={() => setOfficialOnly((prev) => !prev)}
                  className={
                    officialOnly
                      ? "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full bg-accent px-3 text-left text-xs font-medium text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      : "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-xs text-muted-foreground outline-hidden transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  }
                >
                  <BadgeCheckIcon className="size-3.5 shrink-0" />
                  <span className="flex-1 truncate">
                    <T>Official</T>
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={installedOnly}
                  onClick={() => setInstalledOnly((prev) => !prev)}
                  className={
                    installedOnly
                      ? "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full bg-accent px-3 text-left text-xs font-medium text-foreground outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      : "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-full px-3 text-left text-xs text-muted-foreground outline-hidden transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  }
                >
                  <CheckCircle2Icon className="size-3.5 shrink-0" />
                  <span className="flex-1 truncate">
                    <T>Installed</T>
                  </span>
                  <span className="tabular-nums text-2xs text-muted-foreground/70">
                    {allItems.filter((item) => item.installed).length}
                  </span>
                </button>
              </div>
            </div>
          </aside>

          {/* Right Obsidian-style main results grid */}
          <main className="flex min-w-0 flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                  {activeHeading}
                </h1>
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-0.5 tabular-nums text-xs text-muted-foreground"
                >
                  <T>
                    <Plural
                      n={filteredItems.length}
                      one={
                        <>
                          <Var>{filteredItems.length}</Var> result
                        </>
                      }
                    >
                      <Var>{filteredItems.length}</Var> results
                    </Plural>
                  </T>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label={gt`View mode`}
                  className="inline-flex items-center rounded-lg border border-border/80 bg-card p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={viewMode === "list"}
                    onClick={() => setViewMode("list")}
                    className={
                      viewMode === "list"
                        ? "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-medium text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        : "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    }
                  >
                    <ListIcon className="size-3.5" />
                    <span>
                      <T>List</T>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={viewMode === "cards"}
                    onClick={() => setViewMode("cards")}
                    className={
                      viewMode === "cards"
                        ? "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-accent px-2.5 text-xs font-medium text-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        : "inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    }
                  >
                    <LayoutGridIcon className="size-3.5" />
                    <span>
                      <T>Cards</T>
                    </span>
                  </button>
                </div>

                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={handleImportTemplateFile}
                >
                  <UploadIcon className="size-3.5" />
                  <T>Import template</T>
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setSortBy((prev) => (prev === "featured" ? "name" : "featured"))}
                >
                  {sortBy === "featured" ? <T>Featured</T> : <T>A–Z</T>}
                </Button>
              </div>
            </div>

            {updatableCatalogItems.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-foreground">
                    <T>
                      <Plural
                        n={updatableCatalogItems.length}
                        one={
                          <>
                            <Var>{updatableCatalogItems.length}</Var> app update available
                          </>
                        }
                      >
                        <Var>{updatableCatalogItems.length}</Var> app updates available
                      </Plural>
                    </T>
                  </span>
                  <span className="ml-2 text-muted-foreground">
                    <T>Your local customizations carry over automatically.</T>
                  </span>
                </div>
                <Button
                  type="button"
                  size="xs"
                  disabled={!canManageExtensions || busyId !== null}
                  onClick={() => void handleUpdateAll()}
                >
                  <RefreshCwIcon className="size-3" />
                  <T>Update all</T>
                </Button>
              </div>
            ) : null}

            {catalogResult.data?.stale ? (
              <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                {catalogResult.data.catalogSource === "local-dev" ? (
                  <T>Showing local development catalog (remote catalog unavailable).</T>
                ) : catalogResult.data.catalogSource === "cache" ? (
                  <T>Showing cached catalog (offline or remote unavailable).</T>
                ) : (
                  <T>
                    Unable to reach the remote catalog. Use Install custom above for custom
                    packages.
                  </T>
                )}
              </div>
            ) : null}

            {filteredItems.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border/70 bg-muted/20 p-8 text-center text-xs text-muted-foreground">
                <p>
                  {kindFilter === "skill" ? (
                    <T>
                      No catalog skills published yet. Skills (SKILL.md playbooks) will appear here
                      as they are added, or use Install custom above.
                    </T>
                  ) : (
                    <T>No items match your current filter.</T>
                  )}
                </p>
                {hasActiveFilters ? (
                  <Button type="button" size="xs" variant="outline" onClick={clearFilters}>
                    <T>Clear filters</T>
                  </Button>
                ) : null}
              </div>
            ) : (
              <div
                className={
                  viewMode === "cards"
                    ? "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
                    : "flex flex-col gap-2"
                }
              >
                {filteredItems.map((item) => {
                  const itemUpdate =
                    item.type === "catalog" && item.installedExt
                      ? getExtensionUpdateState(item.entry, item.installedExt)
                      : null;
                  return (
                    <button
                      key={`${item.type}:${item.id}`}
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className="group flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 bg-card/85 p-3.5 text-left outline-hidden transition-colors hover:border-border hover:bg-card focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      {renderItemIcon(item)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {item.name}
                          </span>
                          {item.official ? (
                            <BadgeCheckIcon
                              role="img"
                              className="size-3.5 shrink-0 text-muted-foreground/80"
                              aria-label={gt`Official`}
                            />
                          ) : null}
                          {itemUpdate?.hasUpdate ? (
                            <Badge size="sm" variant="default" className="ml-auto">
                              <RefreshCwIcon className="size-3" />
                              <span>
                                <T>Update</T>
                              </span>
                            </Badge>
                          ) : item.installed ? (
                            <Badge size="sm" variant="secondary" className="ml-auto">
                              <CheckCircle2Icon className="size-3 text-success" />
                              <span>
                                {item.type === "theme" ? <T>Active</T> : <T>Installed</T>}
                              </span>
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {item.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </main>
        </div>
      </ScrollArea>

      {/* Clean Item Detail Dialog */}
      <Dialog
        open={selectedItem !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedItem(null);
        }}
      >
        <DialogContent>
          {selectedItem ? (
            <>
              <DialogHeader>
                <div className="flex items-center gap-3">
                  {renderItemIcon(selectedItem)}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <DialogTitle>{selectedItem.name}</DialogTitle>
                      {selectedItem.official ? (
                        <Badge variant="secondary">
                          <T>Official</T>
                        </Badge>
                      ) : null}
                      {activeCatalogDetail?.installed ? (
                        <Badge variant="outline">
                          v{activeCatalogDetail.installed.manifest.version}
                        </Badge>
                      ) : null}
                    </div>
                    <DialogDescription>{selectedItem.description}</DialogDescription>
                  </div>
                </div>
              </DialogHeader>

              <DialogPanel>
                {activeCatalogDetail ? (
                  <div className="space-y-4">
                    {resolveExtensionWorksWith(activeCatalogDetail.entry.manifest).length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-muted-foreground">
                          <T>Works with:</T>
                        </span>
                        {resolveExtensionWorksWith(activeCatalogDetail.entry.manifest).map(
                          (target) => (
                            <Badge key={target} variant="outline">
                              {target}
                            </Badge>
                          ),
                        )}
                      </div>
                    ) : null}

                    {activeCatalogDetail.entry.highlights.length > 0 ? (
                      <ul className="space-y-1.5 text-xs text-muted-foreground">
                        {activeCatalogDetail.entry.highlights.map((highlight) => (
                          <li key={highlight} className="flex items-start gap-1.5">
                            <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-success" />
                            <span>{highlight}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {!activeCatalogDetail.installed &&
                    activeCatalogDetail.entry.manifest.permissions.length > 0 ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                          <ShieldAlertIcon className="size-3.5 text-warning" />
                          <span>
                            <T>Requested Permissions</T>
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {activeCatalogDetail.entry.manifest.permissions.map((perm) => (
                            <div
                              key={perm}
                              className="rounded-lg border border-border/70 bg-muted/30 px-3 py-1.5"
                            >
                              <div className="text-xs font-medium text-foreground">
                                {formatMessage(PERMISSION_META[perm].label)}
                              </div>
                              <div className="text-2xs text-muted-foreground">
                                {formatMessage(PERMISSION_META[perm].detail)}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : selectedItem.type === "template" ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <Badge variant="outline">
                        <T>
                          Theme: <Var>{selectedItem.template.themeName}</Var>
                        </T>
                      </Badge>
                      {selectedItem.template.recommendedExtensionName ? (
                        <Badge variant="outline">
                          <T>
                            Best with <Var>{selectedItem.template.recommendedExtensionName}</Var>
                          </T>
                        </Badge>
                      ) : null}
                    </div>
                    <ul className="space-y-1.5 text-xs text-muted-foreground">
                      {selectedItem.template.highlights.map((highlight) => (
                        <li key={highlight} className="flex items-start gap-1.5">
                          <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-success" />
                          <span>{formatMessage(highlight)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : selectedItem.type === "theme" ? (
                  <div className="flex items-center gap-2">
                    <span
                      className="h-8 flex-1 rounded-lg border border-border/70 shadow-xs"
                      style={{ backgroundColor: selectedItem.themeEntry.swatches[0] }}
                    />
                    <span
                      className="h-8 flex-1 rounded-lg border border-border/70 shadow-xs"
                      style={{ backgroundColor: selectedItem.themeEntry.swatches[1] }}
                    />
                    <span
                      className="h-8 flex-1 rounded-lg border border-border/70 shadow-xs"
                      style={{ backgroundColor: selectedItem.themeEntry.swatches[2] }}
                    />
                    <span
                      className="h-8 flex-1 rounded-lg border border-border/70 shadow-xs"
                      style={{ backgroundColor: selectedItem.themeEntry.swatches[3] }}
                    />
                  </div>
                ) : null}
              </DialogPanel>

              <DialogFooter>
                {activeCatalogDetail ? (
                  (() => {
                    const { entry, installed, kind } = activeCatalogDetail;
                    const isBusy = busyId === entry.manifest.id;
                    const modeSlot = entry.manifest.slots.find(
                      (slot) => slot.kind === "workspace-mode",
                    );
                    const compatibility = checkExtensionCompatibility(
                      entry,
                      catalogResult.data?.sdkVersion,
                    );
                    const updateState = getExtensionUpdateState(entry, installed);
                    if (!installed) {
                      return (
                        <>
                          <DialogClose render={<Button size="sm" variant="ghost" />}>
                            <T>Cancel</T>
                          </DialogClose>
                          <Button
                            size="sm"
                            disabled={
                              !canManageExtensions ||
                              !entry.builtInAvailable ||
                              compatibility !== "compatible" ||
                              isBusy
                            }
                            onClick={() =>
                              void runInstall(
                                entry.source,
                                entry.manifest.id,
                                entry.manifest.permissions,
                              )
                            }
                          >
                            {isBusy ? <T>Installing…</T> : <T>Install</T>}
                          </Button>
                        </>
                      );
                    }
                    return (
                      <div className="flex w-full flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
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
                            >
                              <RotateCcwIcon className="size-3.5" />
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
                            >
                              <RefreshCwIcon
                                className={`size-3.5 ${syncingExtensionId === installed.manifest.id ? "motion-safe:animate-spin" : ""}`}
                              />
                              {syncingExtensionId === installed.manifest.id ? (
                                <T>Syncing…</T>
                              ) : (
                                <T>Sync</T>
                              )}
                            </Button>
                          ) : null}
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            disabled={!canManageExtensions || isBusy}
                            onClick={() => void runUninstall(installed)}
                            aria-label={gt`Uninstall ${{ name: entry.manifest.name }}`}
                          >
                            <Trash2Icon className="size-3.5 text-destructive" />
                          </Button>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {updateState.hasUpdate ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={!canManageExtensions || isBusy}
                              onClick={() =>
                                void runInstall(
                                  entry.source,
                                  entry.manifest.id,
                                  entry.manifest.permissions,
                                )
                              }
                            >
                              <T>
                                Update to v<Var>{entry.manifest.version}</Var>
                              </T>
                            </Button>
                          ) : null}
                          {modeSlot && installed.enabled && kind === "app" ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                openStandaloneAppWindow(installed.manifest.id, entry.manifest.name)
                              }
                            >
                              <ExternalLinkIcon className="size-3.5" />
                              <T>Open in window</T>
                            </Button>
                          ) : null}
                          {modeSlot && installed.enabled ? (
                            <Button size="sm" onClick={() => openExtensionWorkspace(installed)}>
                              <T>Open</T>
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })()
                ) : selectedItem.type === "template" ? (
                  <>
                    <DialogClose render={<Button size="sm" variant="ghost" />}>
                      <T>Close</T>
                    </DialogClose>
                    <Button
                      size="sm"
                      onClick={() => handleCreateSpaceFromTemplate(selectedItem.template)}
                    >
                      <T>Create Space</T>
                    </Button>
                  </>
                ) : selectedItem.type === "theme" ? (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleApplyThemeGlobally(selectedItem.themeEntry)}
                    >
                      {activeGlobalTheme === selectedItem.themeEntry.id && !activeSpace.themeId ? (
                        <T>Global Default</T>
                      ) : (
                        <T>Apply Globally</T>
                      )}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleApplyThemeToSpace(selectedItem.themeEntry)}
                    >
                      <T>
                        Apply to <Var>{activeSpace.name}</Var>
                      </T>
                    </Button>
                  </>
                ) : selectedItem.type === "widget" ? (
                  <>
                    {selectedItem.widget.supportsGlance ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          handleAddStarterWidget(selectedItem.widget, "glance");
                          setSelectedItem(null);
                        }}
                      >
                        <T>Add to Sidebar Glance</T>
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      onClick={() => {
                        handleAddStarterWidget(selectedItem.widget, "home");
                        setSelectedItem(null);
                      }}
                    >
                      <T>Add to Home</T>
                    </Button>
                  </>
                ) : selectedItem.type === "saved-template" ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        deleteSavedSpaceTemplate(selectedItem.savedTemplate.id);
                        setSelectedItem(null);
                        toastManager.add({ type: "info", title: gt`Deleted template` });
                      }}
                    >
                      <Trash2Icon className="size-3.5" />
                      <T>Delete</T>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const json = JSON.stringify(selectedItem.savedTemplate, null, 2);
                        const blob = new Blob([json], { type: "application/json" });
                        const url = URL.createObjectURL(blob);
                        const anchor = document.createElement("a");
                        anchor.href = url;
                        anchor.download = `${selectedItem.savedTemplate.name.toLowerCase().replace(/[^a-z0-9]+/gu, "-") || "space-template"}.json`;
                        anchor.click();
                        setTimeout(() => URL.revokeObjectURL(url), 10_000);
                      }}
                    >
                      <T>Export JSON</T>
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleUseSavedTemplate(selectedItem.savedTemplate)}
                    >
                      <T>Create Space</T>
                    </Button>
                  </>
                ) : null}
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Install from URL / Local Directory Modal */}
      <Dialog open={customInstallOpen} onOpenChange={setCustomInstallOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <T>Install Custom App or Extension</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Install a community package directly from a GitHub repository, manifest URL, or
                local folder.
              </T>
            </DialogDescription>
          </DialogHeader>
          <form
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
            <DialogPanel>
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="xs"
                    aria-pressed={customSourceKind === "url"}
                    variant={customSourceKind === "url" ? "secondary" : "ghost"}
                    onClick={() => setCustomSourceKind("url")}
                  >
                    <GlobeIcon className="size-3.5" />
                    <span>
                      <T>URL / GitHub</T>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    aria-pressed={customSourceKind === "local"}
                    variant={customSourceKind === "local" ? "secondary" : "ghost"}
                    onClick={() => setCustomSourceKind("local")}
                  >
                    <FolderIcon className="size-3.5" />
                    <span>
                      <T>Local Directory</T>
                    </span>
                  </Button>
                </div>
                <Input
                  value={customSourceValue}
                  onChange={(event) => setCustomSourceValue(event.target.value)}
                  aria-label={
                    customSourceKind === "url"
                      ? gt`Extension repository or manifest URL`
                      : gt`Local extension directory path`
                  }
                  placeholder={
                    customSourceKind === "url"
                      ? gt`https://github.com/owner/repo or https://.../sandbox-extension.json`
                      : gt`/path/to/my-sandbox-extension`
                  }
                  disabled={!canManageExtensions || busyId === "__custom__"}
                />
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button size="sm" variant="ghost" />}>
                <T>Cancel</T>
              </DialogClose>
              <Button
                type="submit"
                size="sm"
                disabled={
                  !canManageExtensions || !customSourceValue.trim() || busyId === "__custom__"
                }
              >
                {busyId === "__custom__" ? <T>Installing…</T> : <T>Install</T>}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
