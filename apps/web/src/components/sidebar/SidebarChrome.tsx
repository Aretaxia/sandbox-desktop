import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CompassIcon,
  ExternalLinkIcon,
  GlobeIcon,
  HomeIcon,
  PanelRightIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  XIcon,
} from "lucide-react";
import { type FormEvent, useEffect, useEffectEvent, useState } from "react";
import { T, useGT, Var } from "gt-react";
import { memo, startTransition } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { resolveExtensionKind } from "@t3tools/contracts/extensions";
import { isCommandPaletteOpen, openCommandPalette } from "../../commandPaletteBus";
import { isEditableFocused } from "../../lib/editableFocus";
import { isTerminalFocused } from "../../lib/terminalFocus";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import {
  activateWorkspaceTab,
  closeWorkspaceTab,
  openBrowserTab,
  openBrowserTabInSplit,
  upsertAndActivateWorkspaceTab,
  useWorkspaceTabsStore,
  type WorkspaceTab,
} from "../../workspaceTabsStore";
import { closeWorkspaceBrowserPreviewTabs } from "../WorkspaceBrowserTabView";

import { ExtensionSlotBoundary, useExtensionSlotEntries } from "../../extensions/ExtensionSlot";
import {
  openStandaloneAppWindow,
  resolveActiveAddonSlotEntries,
  setWorkspaceMode,
  useExtensionSidebarProvider,
  useExtensionsRegistryState,
  useWorkspaceMode,
  type ExtensionSidebarItem,
} from "../../extensions/extensionRuntime";
import { useStandaloneAppTarget } from "../../extensions/standaloneApp";
import {
  addAppToActiveSpace,
  DEFAULT_SPACE_ID,
  deriveWebAppId,
  filterWorkspaceModeSlotsForSpace,
  getActiveSpace,
  isNonCodeSpace,
  openCustomizeSpaceDialog,
  pinWebAppToActiveSpace,
  removeAppFromActiveSpace,
  resolveSpaceLayout,
  unpinWebAppFromActiveSpace,
  updateSpaceLayout,
  useSpacesStore,
  type PinnedWebApp,
} from "../../spacesStore";
import { BUILTIN_SPACE_ROOM_IDS } from "../spaces/builtinSpaceRooms";
import { SpaceGlanceStrip } from "../home/SpaceWidgets";
import { AppSquircleIcon, normalizeBrowserInputUrl, SiteFaviconBadge } from "./SidebarAppVisuals";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { cn, isMacPlatform } from "../../lib/utils";
import { T3Wordmark } from "../T3Wordmark";
import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebarMobile,
} from "../ui/sidebar";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning } from "./SidebarUpdatePill";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const navigate = useNavigate();
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    environmentIdentificationMode,
  );
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;
  const spacesCount = useSpacesStore((state) => state.spaces.length);
  const activeSpace = useSpacesStore(getActiveSpace);
  const activeSpaceLayout = resolveSpaceLayout(activeSpace);
  const showActiveSpaceLabel = spacesCount > 1 && activeSpace.id !== DEFAULT_SPACE_ID;
  const omniShortcutLabel = isMacPlatform(navigator.platform) ? "⌘K" : "Ctrl+K";

  const { isMobile, setOpenMobile } = useSidebarMobile();

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  const handleHomeClick = () => {
    closeMobileSidebar();
    startTransition(() => {
      setWorkspaceMode("code");
      void navigate({ to: "/" });
    });
  };

  return (
    <div className="flex shrink-0 flex-col">
      <div
        className={cn(
          "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-2",
          isElectron && "drag-region",
        )}
      >
        {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
        <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
          <SidebarTrigger
            variant={backdropVariant ? "media-navigation" : "ghost"}
            className="relative top-auto translate-y-0"
            aria-label={gt`Toggle main sidebar`}
          />
        </div>
        <div className="relative z-10 flex h-8 min-w-0 flex-1 items-center gap-1.5 overflow-hidden py-0.5">
          <div className="flex min-w-0 items-center gap-1">
            <SidebarBrand
              compact={showActiveSpaceLabel}
              onBackdrop={backdropVariant !== null}
              onClick={handleHomeClick}
            />
            {showActiveSpaceLabel ? (
              <span
                className={cn(
                  "hidden min-w-0 items-center gap-1.5 truncate text-xs font-medium md:inline-flex",
                  backdropVariant ? "text-white/90" : "text-sidebar-foreground",
                )}
              >
                {activeSpace.accentColor ? (
                  <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: activeSpace.accentColor }}
                  />
                ) : null}
                <span className="truncate">{activeSpace.name}</span>
              </span>
            ) : null}
            {isElectron ? (
              <div className="hidden items-center md:flex">
                <HistoryNavigationButton direction="back" onBackdrop={backdropVariant !== null} />
                <HistoryNavigationButton
                  direction="forward"
                  onBackdrop={backdropVariant !== null}
                />
              </div>
            ) : null}
          </div>
          {pillLabel ? (
            <div className="ml-1 flex h-7 shrink-0 items-center">
              <Badge data-environment-identification="pill" size="sm" variant="secondary">
                {pillLabel}
              </Badge>
            </div>
          ) : null}
        </div>
        {activeSpaceLayout.omniBarMode === "button" ? (
          <div className="relative z-10 flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
            <SharedTooltipTrigger
              label={gt`Search & commands (${{ shortcut: omniShortcutLabel }})`}
              side="bottom"
              render={
                <button
                  type="button"
                  aria-label={gt`Search & commands`}
                  onClick={() => openCommandPalette()}
                  className={cn(
                    "inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-2xs font-medium transition-colors",
                    backdropVariant
                      ? "text-white/80 hover:bg-white/15 hover:text-white"
                      : "text-sidebar-muted-foreground hover:bg-accent/70 hover:text-sidebar-foreground",
                  )}
                >
                  <SearchIcon className="size-3 shrink-0" />
                  <span className="hidden sm:inline">{omniShortcutLabel}</span>
                </button>
              }
            />
          </div>
        ) : null}
      </div>
      <SidebarSandboxNav />
    </div>
  );
});

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <SidebarBrandMark onBackdrop={false} />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt`Go back` : gt`Go forward`;
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          aria-label={label}
          className={cn(
            "[-webkit-app-region:no-drag]",
            onBackdrop && "relative top-auto translate-y-0",
          )}
          disabled={!enabled}
          onClick={() => navigateHistory(direction)}
          size="icon-sm"
          variant={onBackdrop ? "media-navigation" : "ghost"}
        />
      }
      label={
        <>
          {label}
          {shortcutLabel ? ` (${shortcutLabel})` : ""}
        </>
      }
      side="bottom"
    >
      <Icon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

const MAX_VISIBLE_BROWSER_TABS = 8;
const MAX_VISIBLE_APP_RECENT_ITEMS = 4;

function ActiveAppRow({
  extensionId,
  slotId,
  category,
  label,
  isAppActive,
  defaultExpanded,
  pinned = false,
  onOpenApp,
  onCloseApp,
}: {
  readonly extensionId: string;
  readonly slotId: string;
  readonly category?: string | undefined;
  readonly label: string;
  readonly isAppActive: boolean;
  readonly defaultExpanded?: boolean;
  readonly pinned?: boolean;
  readonly onOpenApp: () => void;
  readonly onCloseApp: () => void;
}) {
  const gt = useGT();
  const provider = useExtensionSidebarProvider(extensionId, slotId);
  const [manualOverride, setManualOverride] = useState<{
    readonly forActive: boolean;
    readonly expanded: boolean;
  } | null>(null);
  const [items, setItems] = useState<ReadonlyArray<ExtensionSidebarItem>>([]);

  const expanded =
    manualOverride !== null && manualOverride.forActive === isAppActive
      ? manualOverride.expanded
      : (defaultExpanded ?? isAppActive);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches recent items from an extension's registered sidebar provider while expanded and subscribes to updates
  useEffect(() => {
    if (!provider || !expanded) {
      return;
    }
    let cancelled = false;
    const refresh = () => {
      void Promise.resolve(provider.listRecent())
        .then((next) => {
          if (!cancelled) setItems(next.slice(0, MAX_VISIBLE_APP_RECENT_ITEMS));
        })
        .catch(() => {
          if (!cancelled) setItems([]);
        });
    };
    refresh();
    const unsubscribe = provider.subscribe?.(refresh);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [provider, expanded]);

  const hasSubItems = Boolean(provider);

  return (
    <SidebarMenuItem>
      <div className="group/app-row relative flex items-center">
        <div className="min-w-0 flex-1">
          <SidebarMenuButton size="sm" isActive={isAppActive} onClick={onOpenApp}>
            <AppSquircleIcon
              extensionId={extensionId}
              slotId={slotId}
              category={category}
              size="row"
            />
            <span
              className={cn(
                "truncate",
                pinned
                  ? provider?.createItem
                    ? "pr-12"
                    : "pr-8"
                  : provider?.createItem
                    ? "pr-16"
                    : "pr-12",
              )}
            >
              <Var>{label}</Var>
            </span>
          </SidebarMenuButton>
        </div>
        <div className="pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 items-center opacity-0 transition-opacity group-hover/app-row:pointer-events-auto group-hover/app-row:opacity-100 group-focus-within/app-row:pointer-events-auto group-focus-within/app-row:opacity-100">
          {hasSubItems ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={expanded ? gt`Collapse` : gt`Expand`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setManualOverride({ forActive: isAppActive, expanded: !expanded });
                  }}
                />
              }
              label={expanded ? gt`Collapse` : gt`Expand`}
              side="right"
            >
              {expanded ? (
                <ChevronDownIcon className="size-3" />
              ) : (
                <ChevronRightIcon className="size-3" />
              )}
            </SharedTooltipTrigger>
          ) : null}
          {provider?.createItem ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={provider.createLabel ?? gt`New item in ${{ app: label }}`}
                  onClick={() => {
                    onOpenApp();
                    void provider.createItem?.();
                  }}
                />
              }
              label={provider.createLabel ?? gt`New`}
              side="right"
            >
              <PlusIcon className="size-3" />
            </SharedTooltipTrigger>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`Open ${{ app: label }} in window`}
                onClick={() => openStandaloneAppWindow(extensionId)}
              />
            }
            label={gt`Open in window`}
            side="right"
          >
            <ExternalLinkIcon className="size-3" />
          </SharedTooltipTrigger>
          {!pinned ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`Close ${{ app: label }}`}
                  onClick={onCloseApp}
                />
              }
              label={gt`Hide to dock`}
              side="right"
            >
              <XIcon className="size-3" />
            </SharedTooltipTrigger>
          ) : null}
        </div>
      </div>

      {hasSubItems && expanded && items.length > 0 ? (
        <div className="ml-3 mt-0.5 flex flex-col gap-0.5 border-l border-sidebar-border/55 pl-2.5">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onOpenApp();
                void provider?.openItem(item.id);
              }}
              className="flex h-6 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 text-left text-xs text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
            >
              <span className="truncate">{item.title}</span>
              {item.subtitle ? (
                <span className="shrink-0 text-3xs text-sidebar-muted-foreground/65">
                  {item.subtitle}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </SidebarMenuItem>
  );
}

function SidebarSandboxNav() {
  const gt = useGT();
  const navigate = useNavigate();
  const workspaceMode = useWorkspaceMode();
  const activeSpace = useSpacesStore(getActiveSpace);
  const layout = resolveSpaceLayout(activeSpace);
  const allWorkspaceModeSlots = useExtensionSlotEntries("workspace-mode");
  const workspaceModeSlots = filterWorkspaceModeSlotsForSpace(allWorkspaceModeSlots, activeSpace);
  const { installed } = useExtensionsRegistryState();
  const standaloneTarget = useStandaloneAppTarget();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const workspaceTabs = useWorkspaceTabsStore((state) => state.tabs);
  const activeTabId = useWorkspaceTabsStore((state) => state.activeTabId);
  const splitBrowserTabId = useWorkspaceTabsStore((state) => state.splitBrowserTabId);

  const [omniValue, setOmniValue] = useState("");
  const [tabsExpanded, setTabsExpanded] = useState(false);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [pinUrl, setPinUrl] = useState("");
  const [pinTitle, setPinTitle] = useState("");
  const [webAppMenu, setWebAppMenu] = useState<{
    readonly app: PinnedWebApp;
    readonly anchor: HTMLElement;
  } | null>(null);
  const [installedAppMenu, setInstalledAppMenu] = useState<{
    readonly extensionId: string;
    readonly slotId: string;
    readonly label: string;
    readonly anchor: HTMLElement;
  } | null>(null);
  const [browserTabMenu, setBrowserTabMenu] = useState<{
    readonly tab: WorkspaceTab;
    readonly anchor: HTMLElement;
  } | null>(null);

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  const primaryAppMode =
    isNonCodeSpace(activeSpace) && activeSpace.homeView.kind === "app"
      ? activeSpace.homeView.workspaceMode
      : null;
  const primaryAppSlot =
    primaryAppMode !== null
      ? (workspaceModeSlots.find((slot) => slot.id === primaryAppMode) ?? null)
      : null;
  const activeBuiltinRoomSlot =
    !primaryAppSlot && BUILTIN_SPACE_ROOM_IDS.has(workspaceMode)
      ? (workspaceModeSlots.find((slot) => slot.id === workspaceMode) ?? null)
      : null;
  const effectiveViewsSlot = primaryAppSlot ?? activeBuiltinRoomSlot;

  const openHome = () => {
    closeMobileSidebar();
    if (primaryAppSlot) {
      const ext = installed.find((entry) => entry.manifest.id === primaryAppSlot.extensionId);
      const label = primaryAppSlot.label ?? ext?.manifest.name ?? primaryAppSlot.id;
      openAppWorkspace(primaryAppSlot.id, label, primaryAppSlot.extensionId);
      return;
    }
    startTransition(() => {
      activateWorkspaceTab("home");
      setWorkspaceMode("code");
      if (pathname !== "/" || standaloneTarget !== null) {
        void navigate({ to: "/" });
      }
    });
  };

  const openDiscover = () => {
    closeMobileSidebar();
    void navigate({ to: "/discover" });
  };

  const openAppWorkspace = (slotId: string, label: string, extensionId: string) => {
    closeMobileSidebar();
    startTransition(() => {
      upsertAndActivateWorkspaceTab({
        id: `app:${slotId}`,
        kind: "app",
        title: label,
        route: "/",
        workspaceMode: slotId,
        extensionId,
      });
      setWorkspaceMode(slotId);
      if (pathname !== "/" || standaloneTarget !== null) {
        void navigate({ to: "/" });
      }
    });
  };

  const closeAppTab = (slotId: string) => {
    const tabId = `app:${slotId}`;
    const wasActiveMode = pathname === "/" && workspaceMode === slotId && standaloneTarget === null;
    closeWorkspaceTab(tabId);
    if (wasActiveMode) {
      startTransition(() => {
        setWorkspaceMode("code");
        void navigate({ to: "/" });
      });
    }
  };

  const activateBrowserTab = (tab: WorkspaceTab) => {
    closeMobileSidebar();
    startTransition(() => {
      activateWorkspaceTab(tab.id);
      setWorkspaceMode("code");
      if (pathname !== "/" || standaloneTarget !== null) {
        void navigate({ to: "/" });
      }
    });
  };

  const removeBrowserTab = (tab: WorkspaceTab) => {
    closeWorkspaceTab(tab.id);
    if (tab.previewTabId) {
      closeWorkspaceBrowserPreviewTabs([tab.previewTabId]);
    }
  };

  const clearAllBrowserTabs = () => {
    const previewTabIds: string[] = [];
    for (const tab of browserTabs) {
      closeWorkspaceTab(tab.id);
      if (tab.previewTabId) previewTabIds.push(tab.previewTabId);
    }
    if (previewTabIds.length > 0) {
      closeWorkspaceBrowserPreviewTabs(previewTabIds);
    }
    setTabsExpanded(false);
  };

  const handlePinWebsiteSubmit = (event: FormEvent) => {
    event.preventDefault();
    const pinned = pinWebAppToActiveSpace({
      url: pinUrl,
      title: pinTitle.trim() || undefined,
    });
    if (!pinned) return;
    setPinUrl("");
    setPinTitle("");
    setPinDialogOpen(false);
  };

  const isHomeActive =
    pathname === "/" &&
    workspaceMode === "code" &&
    standaloneTarget === null &&
    !workspaceTabs.some((tab) => tab.id === activeTabId && tab.kind === "browser");
  const omniShortcutLabel = isMacPlatform(navigator.platform) ? "⌘K" : "Ctrl+K";

  const openAppModeIds = new Set<string>();
  for (const tab of workspaceTabs) {
    if (tab.kind === "app") openAppModeIds.add(tab.workspaceMode);
  }
  if (workspaceMode !== "code" && standaloneTarget === null) {
    openAppModeIds.add(workspaceMode);
  }

  const allInstalledAppSlots = allWorkspaceModeSlots.filter((slot) => {
    const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
    return !ext || resolveExtensionKind(ext.manifest) === "app";
  });
  const dockAppSlots = workspaceModeSlots.filter((slot) => {
    const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
    return !ext || resolveExtensionKind(ext.manifest) === "app";
  });
  const hiddenAppSlots = allInstalledAppSlots.filter(
    (slot) =>
      activeSpace.appScope.kind === "selected" &&
      !activeSpace.appScope.extensionIds.includes(slot.extensionId),
  );
  const openAppSlots = workspaceModeSlots.filter(
    (slot) => openAppModeIds.has(slot.id) && slot.id !== primaryAppSlot?.id,
  );
  const allSidebarSlots = useExtensionSlotEntries("sidebar");
  const primaryAppExt = effectiveViewsSlot
    ? installed.find((entry) => entry.manifest.id === effectiveViewsSlot.extensionId)
    : undefined;
  const primarySidebarSlots = effectiveViewsSlot
    ? allSidebarSlots.filter(
        (entry) =>
          entry.extensionId === effectiveViewsSlot.extensionId &&
          (entry.id === effectiveViewsSlot.id || entry.id === "*"),
      )
    : [];
  const primaryAddonSidebarSlots = resolveActiveAddonSlotEntries(
    allSidebarSlots,
    installed,
    primaryAppExt,
    activeSpace.enabledAddons,
  );
  const customRoomSidebarSlots = [...primarySidebarSlots, ...primaryAddonSidebarSlots];
  const browserTabs = workspaceTabs.filter((tab) => tab.kind === "browser");
  const openWebAppIds = new Set<string>();
  for (const tab of browserTabs) {
    if (tab.url) openWebAppIds.add(deriveWebAppId(tab.url));
  }
  const activeBrowserTab = browserTabs.find((tab) => tab.id === activeTabId);
  const activeWebAppId = activeBrowserTab?.url ? deriveWebAppId(activeBrowserTab.url) : null;
  const pinnedWebApps = activeSpace.pinnedWebApps;
  const visibleDockApps = dockAppSlots.slice(0, 8);
  const visibleDockWebApps = pinnedWebApps.slice(0, 8);
  const showDockDivider = visibleDockApps.length > 0 && visibleDockWebApps.length > 0;
  const visibleBrowserTabs = tabsExpanded
    ? browserTabs
    : browserTabs.slice(0, MAX_VISIBLE_BROWSER_TABS);
  const hiddenBrowserTabs = browserTabs.slice(MAX_VISIBLE_BROWSER_TABS);
  const hiddenBrowserTabCount = hiddenBrowserTabs.length;
  const hiddenSleepingTabCount = hiddenBrowserTabs.filter((tab) => tab.sleeping).length;

  const openPinnedWebApp = (app: PinnedWebApp) => {
    closeMobileSidebar();
    const existingTab = browserTabs.find((tab) => tab.url && deriveWebAppId(tab.url) === app.id);
    if (existingTab) {
      activateBrowserTab(existingTab);
      return;
    }
    openBrowserTab({ url: app.url, title: app.title });
    startTransition(() => {
      setWorkspaceMode("code");
      if (pathname !== "/" || standaloneTarget !== null) {
        void navigate({ to: "/" });
      }
    });
  };

  const openNewBrowserTab = () => {
    closeMobileSidebar();
    openBrowserTab();
    startTransition(() => {
      setWorkspaceMode("code");
      if (pathname !== "/" || standaloneTarget !== null) {
        void navigate({ to: "/" });
      }
    });
  };

  const handleNewTabShortcut = useEffectEvent(() => {
    openNewBrowserTab();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds Ctrl/Cmd+T global shortcut to open a new browser tab
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        isCommandPaletteOpen() ||
        isModelPickerOpen() ||
        isTerminalFocused()
      ) {
        return;
      }
      const mod = isMacPlatform(navigator.platform)
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (!mod || event.altKey || event.shiftKey || event.code !== "KeyT") return;
      if (isEditableFocused(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      handleNewTabShortcut();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleOmniSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = omniValue.trim();
    if (!trimmed) {
      openCommandPalette();
      return;
    }
    const directUrl = normalizeBrowserInputUrl(trimmed);
    if (directUrl) {
      openBrowserTab({ url: directUrl });
      startTransition(() => {
        setWorkspaceMode("code");
        if (pathname !== "/" || standaloneTarget !== null) {
          void navigate({ to: "/" });
        }
      });
      setOmniValue("");
      closeMobileSidebar();
      return;
    }
    openCommandPalette({ query: trimmed });
    setOmniValue("");
  };

  const sectionOrder = layout.sidebarSections;
  const visibleGlances = layout.pinnedGlances;
  const showChatsDivider =
    layout.chatProminence !== "hidden" &&
    sectionOrder.some((entry) => entry.id === "chats" && entry.visible);

  const dockSectionNode = (
    <div
      key="section:dock"
      data-sidebar-dock=""
      className="flex flex-wrap items-center gap-1"
      aria-label={gt`Pinned apps`}
    >
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            aria-label={gt`Home`}
            aria-pressed={isHomeActive}
            onClick={openHome}
            className={cn(
              "relative flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all",
              isHomeActive
                ? "border-sidebar-border bg-accent/90 shadow-xs"
                : "border-sidebar-border/40 bg-accent/30 hover:border-sidebar-border/80 hover:bg-accent/60",
            )}
          />
        }
        label={gt`Home`}
        side="bottom"
      >
        <span
          aria-hidden
          className={cn(
            "inline-flex size-6.5 items-center justify-center rounded-lg shadow-xs ring-1 ring-inset",
            isHomeActive
              ? "bg-primary text-primary-foreground ring-white/20"
              : "bg-secondary text-sidebar-foreground ring-sidebar-border/60",
          )}
        >
          <HomeIcon className="size-3.5" strokeWidth={2.1} />
        </span>
        {isHomeActive ? (
          <span
            aria-hidden
            className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-primary"
          />
        ) : null}
      </SharedTooltipTrigger>

      {visibleDockApps.map((slot) => {
        const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
        const label = slot.label ?? ext?.manifest.name ?? slot.id;
        const isAppActive =
          pathname === "/" && workspaceMode === slot.id && standaloneTarget === null;
        const isAppOpen = openAppModeIds.has(slot.id);
        return (
          <SharedTooltipTrigger
            key={`dock:${slot.extensionId}:${slot.id}`}
            render={
              <button
                type="button"
                aria-label={label}
                aria-pressed={isAppActive}
                onClick={() => openAppWorkspace(slot.id, label, slot.extensionId)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setInstalledAppMenu({
                    extensionId: slot.extensionId,
                    slotId: slot.id,
                    label,
                    anchor: event.currentTarget,
                  });
                }}
                className={cn(
                  "relative flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all",
                  isAppActive
                    ? "border-sidebar-border bg-accent/90 shadow-xs"
                    : "border-sidebar-border/40 bg-accent/30 hover:border-sidebar-border/80 hover:bg-accent/60",
                )}
              />
            }
            label={label}
            side="bottom"
          >
            <AppSquircleIcon
              extensionId={slot.extensionId}
              slotId={slot.id}
              category={ext?.manifest.category}
              size="dock"
            />
            {isAppOpen ? (
              <span
                aria-hidden
                className={cn(
                  "absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full",
                  isAppActive ? "bg-primary" : "bg-sidebar-muted-foreground/70",
                )}
              />
            ) : null}
          </SharedTooltipTrigger>
        );
      })}
      {showDockDivider ? (
        <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-sidebar-border/60" />
      ) : null}
      {visibleDockWebApps.map((app) => {
        const isWebAppActive =
          pathname === "/" &&
          standaloneTarget === null &&
          workspaceMode === "code" &&
          activeWebAppId === app.id;
        const isWebAppOpen = openWebAppIds.has(app.id);
        return (
          <SharedTooltipTrigger
            key={`dock-web:${app.id}`}
            render={
              <button
                type="button"
                aria-label={app.title}
                aria-pressed={isWebAppActive}
                onClick={() => openPinnedWebApp(app)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setWebAppMenu({ app, anchor: event.currentTarget });
                }}
                className={cn(
                  "relative flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all",
                  isWebAppActive
                    ? "border-sidebar-border bg-accent/90 shadow-xs"
                    : "border-sidebar-border/40 bg-accent/30 hover:border-sidebar-border/80 hover:bg-accent/60",
                )}
              />
            }
            label={app.title}
            side="bottom"
          >
            <SiteFaviconBadge url={app.url} title={app.title} size="dock" />
            {isWebAppOpen ? (
              <span
                aria-hidden
                className={cn(
                  "absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full",
                  isWebAppActive ? "bg-primary" : "bg-sidebar-muted-foreground/70",
                )}
              />
            ) : null}
          </SharedTooltipTrigger>
        );
      })}
      <Menu>
        <SharedTooltipTrigger
          label={gt`Add to dock`}
          side="bottom"
          render={
            <MenuTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Add to dock`}
                  className="flex size-8.5 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-dashed border-sidebar-border/60 text-sidebar-muted-foreground/75 transition-colors hover:border-sidebar-border hover:bg-accent/40 hover:text-foreground"
                >
                  <PlusIcon className="size-3.5" />
                </button>
              }
            />
          }
        />
        <MenuPopup side="bottom" align="start">
          <MenuItem onClick={openDiscover}>
            <CompassIcon />
            <span>
              <T>Discover apps</T>
            </span>
          </MenuItem>
          <MenuItem onClick={() => setPinDialogOpen(true)}>
            <PinIcon />
            <span>
              <T>Pin website</T>
            </span>
          </MenuItem>
          <MenuItem onClick={openNewBrowserTab}>
            <GlobeIcon />
            <span>
              <T>New browser tab</T>
            </span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem onClick={() => openCustomizeSpaceDialog(activeSpace.id)}>
            <SlidersHorizontalIcon />
            <span>
              <T>Customize Space</T>
            </span>
          </MenuItem>
          {hiddenAppSlots.length > 0 ? (
            <>
              <MenuSeparator />
              {hiddenAppSlots.map((slot) => {
                const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
                const label = slot.label ?? ext?.manifest.name ?? slot.id;
                return (
                  <MenuItem
                    key={`restore-app:${slot.extensionId}:${slot.id}`}
                    onClick={() => addAppToActiveSpace(slot.extensionId)}
                  >
                    <AppSquircleIcon
                      extensionId={slot.extensionId}
                      slotId={slot.id}
                      category={ext?.manifest.category}
                      size="row"
                    />
                    <span>
                      <T>
                        Add <Var>{label}</Var>
                      </T>
                    </span>
                  </MenuItem>
                );
              })}
            </>
          ) : null}
        </MenuPopup>
      </Menu>
    </div>
  );

  const viewsSectionNode =
    effectiveViewsSlot && customRoomSidebarSlots.length > 0 ? (
      <div key="section:views" data-sidebar-room-works="" className="flex flex-col gap-1.5 pt-1">
        {customRoomSidebarSlots.map((entry) => {
          const ext = installed.find((item) => item.manifest.id === effectiveViewsSlot.extensionId);
          const label = effectiveViewsSlot.label ?? ext?.manifest.name ?? effectiveViewsSlot.id;
          return (
            <ExtensionSlotBoundary
              key={`room-sidebar:${entry.extensionId}:${entry.id}`}
              extensionId={entry.extensionId}
              kind="sidebar"
            >
              {entry.render({
                spaceId: activeSpace.id,
                spaceName: activeSpace.name,
                primaryAppId: effectiveViewsSlot.extensionId,
                workspaceModeId: effectiveViewsSlot.id,
                openPrimaryApp: () =>
                  openAppWorkspace(effectiveViewsSlot.id, label, effectiveViewsSlot.extensionId),
              })}
            </ExtensionSlotBoundary>
          );
        })}
      </div>
    ) : null;

  const viewsSectionVisibleInOrder = sectionOrder.some(
    (entry) => entry.id === "views" && entry.visible,
  );
  const glancesSectionNode =
    visibleGlances.length > 0 ? (
      <div
        key="section:glances"
        data-sidebar-glances=""
        className={cn(
          "flex flex-col gap-0.5 pt-1",
          viewsSectionNode &&
            (viewsSectionVisibleInOrder || activeBuiltinRoomSlot !== null) &&
            "mt-1 border-t border-sidebar-border/50 pt-2",
        )}
      >
        {visibleGlances.map((glance) => (
          <SpaceGlanceStrip
            key={glance.id}
            space={activeSpace}
            glance={glance}
            onRemove={() =>
              updateSpaceLayout(activeSpace.id, {
                pinnedGlances: layout.pinnedGlances.filter((entry) => entry.id !== glance.id),
              })
            }
          />
        ))}
      </div>
    ) : null;

  const openAppsSectionNode =
    openAppSlots.length > 0 ? (
      <div key="section:openApps" data-sidebar-active-apps="" className="flex flex-col gap-1 pt-1">
        <div className="px-2 text-3xs font-medium uppercase tracking-wider text-sidebar-muted-foreground/60">
          <T>Apps</T>
        </div>
        <SidebarMenu>
          {openAppSlots.map((slot) => {
            const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
            const label = slot.label ?? ext?.manifest.name ?? slot.id;
            const isAppActive =
              pathname === "/" && workspaceMode === slot.id && standaloneTarget === null;
            return (
              <ActiveAppRow
                key={`active-app:${slot.extensionId}:${slot.id}`}
                extensionId={slot.extensionId}
                slotId={slot.id}
                category={ext?.manifest.category}
                label={label}
                isAppActive={isAppActive}
                onOpenApp={() => openAppWorkspace(slot.id, label, slot.extensionId)}
                onCloseApp={() => closeAppTab(slot.id)}
              />
            );
          })}
        </SidebarMenu>
      </div>
    ) : null;

  const tabsSectionNode =
    visibleBrowserTabs.length > 0 ? (
      <div
        key="section:tabs"
        data-sidebar-browser-tabs=""
        className="group/browser-tabs flex flex-col gap-1 pt-0.5"
      >
        <div className="flex items-center justify-between px-2">
          <span className="text-3xs font-medium uppercase tracking-wider text-sidebar-muted-foreground/60">
            <T>Tabs</T>
          </span>
          <div className="flex items-center gap-1">
            {browserTabs.length > 1 ? (
              <button
                type="button"
                onClick={clearAllBrowserTabs}
                className="cursor-pointer rounded px-1 py-0.5 text-3xs font-medium text-sidebar-muted-foreground/70 opacity-0 transition-opacity hover:bg-sidebar-row-hover hover:text-sidebar-foreground group-hover/browser-tabs:opacity-100 focus-visible:opacity-100"
              >
                <T>Clear tabs</T>
              </button>
            ) : null}
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`New browser tab`}
                  onClick={openNewBrowserTab}
                />
              }
              label={isMacPlatform(navigator.platform) ? gt`New tab (⌘T)` : gt`New tab (Ctrl+T)`}
              side="right"
            >
              <PlusIcon className="size-3" />
            </SharedTooltipTrigger>
          </div>
        </div>

        <SidebarMenu>
          {visibleBrowserTabs.map((tab) => {
            const isTabActive =
              pathname === "/" && standaloneTarget === null && activeTabId === tab.id;
            const isTabSplit = splitBrowserTabId === tab.id;
            return (
              <SidebarMenuItem key={`active-tab:${tab.id}`}>
                <div
                  className="group/tab-row relative flex items-center"
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setBrowserTabMenu({ tab, anchor: event.currentTarget });
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <SidebarMenuButton
                      size="sm"
                      isActive={isTabActive}
                      onClick={() => activateBrowserTab(tab)}
                    >
                      <SiteFaviconBadge
                        url={tab.url}
                        title={tab.title}
                        size="row"
                        sleeping={tab.sleeping}
                      />
                      <span
                        className={cn(
                          "truncate pr-11",
                          tab.sleeping && "text-sidebar-muted-foreground/70",
                        )}
                      >
                        <Var>{tab.title}</Var>
                      </span>
                      {isTabSplit ? (
                        <span className="ml-auto mr-10 shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-3xs font-medium text-primary">
                          <T>Split</T>
                        </span>
                      ) : null}
                    </SidebarMenuButton>
                  </div>
                  <span className="pointer-events-none absolute right-1 top-1/2 flex -translate-y-1/2 items-center opacity-0 transition-opacity group-hover/tab-row:pointer-events-auto group-hover/tab-row:opacity-100 group-focus-within/tab-row:pointer-events-auto group-focus-within/tab-row:opacity-100">
                    <SharedTooltipTrigger
                      render={
                        <Button
                          type="button"
                          size="icon-micro"
                          variant="ghost-muted"
                          aria-label={gt`Open ${{ tab: tab.title }} in split pane`}
                          onClick={() => openBrowserTabInSplit(tab.id)}
                        />
                      }
                      label={gt`Open in split`}
                      side="right"
                    >
                      <PanelRightIcon className="size-3" />
                    </SharedTooltipTrigger>
                    <SharedTooltipTrigger
                      render={
                        <Button
                          type="button"
                          size="icon-micro"
                          variant="ghost-muted"
                          aria-label={gt`Close ${{ tab: tab.title }}`}
                          onClick={() => removeBrowserTab(tab)}
                        />
                      }
                      label={gt`Close tab`}
                      side="right"
                    >
                      <XIcon className="size-3" />
                    </SharedTooltipTrigger>
                  </span>
                </div>
              </SidebarMenuItem>
            );
          })}

          {hiddenBrowserTabCount > 0 ? (
            <SidebarMenuItem>
              <button
                type="button"
                onClick={() => setTabsExpanded((prev) => !prev)}
                className="flex h-6 w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-2xs text-sidebar-muted-foreground/80 transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
              >
                {tabsExpanded ? (
                  <ChevronDownIcon className="size-3 shrink-0" />
                ) : (
                  <ChevronRightIcon className="size-3 shrink-0" />
                )}
                <span>
                  {tabsExpanded ? (
                    <T>Show fewer tabs</T>
                  ) : hiddenSleepingTabCount > 0 ? (
                    gt`${{ count: String(hiddenBrowserTabCount) }} more tabs (${{ sleeping: String(hiddenSleepingTabCount) }} sleeping)`
                  ) : (
                    gt`${{ count: String(hiddenBrowserTabCount) }} more tabs`
                  )}
                </span>
              </button>
            </SidebarMenuItem>
          ) : null}
        </SidebarMenu>
      </div>
    ) : null;

  const renderedSections = sectionOrder.flatMap((section) => {
    if (!section.visible) return [];
    switch (section.id) {
      case "dock":
        return [dockSectionNode];
      case "views":
        return viewsSectionNode ? [viewsSectionNode] : [];
      case "glances":
        return glancesSectionNode ? [glancesSectionNode] : [];
      case "tabs":
        return tabsSectionNode ? [tabsSectionNode] : [];
      case "openApps":
        return openAppsSectionNode ? [openAppsSectionNode] : [];
      case "projects":
      case "chats":
        return [];
    }
  });
  if (activeBuiltinRoomSlot && viewsSectionNode && !viewsSectionVisibleInOrder) {
    renderedSections.push(viewsSectionNode);
  }

  return (
    <div
      data-sandbox-primary-nav=""
      className="flex flex-col gap-2 px-2 pb-1.5 [-webkit-app-region:no-drag]"
    >
      {layout.omniBarMode === "inline" ? (
        <form
          onSubmit={handleOmniSubmit}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-sidebar-border/60 bg-accent/35 px-2.5 text-xs text-sidebar-foreground transition-colors focus-within:border-ring/50 focus-within:bg-accent/55 hover:border-sidebar-border"
        >
          <SearchIcon className="size-3.5 shrink-0 text-sidebar-muted-foreground/80" />
          <input
            type="text"
            value={omniValue}
            onChange={(event) => setOmniValue(event.target.value)}
            placeholder={gt`Search web, URL, or ask…`}
            aria-label={gt`Search web, enter URL, or ask`}
            className="min-w-0 flex-1 bg-transparent text-xs text-sidebar-foreground outline-none placeholder:text-sidebar-muted-foreground/70"
          />
          <kbd className="hidden shrink-0 rounded bg-background/55 px-1 py-0.5 text-3xs font-medium leading-none text-sidebar-muted-foreground/80 ring-1 ring-inset ring-sidebar-border/50 sm:inline">
            {omniShortcutLabel}
          </kbd>
        </form>
      ) : null}

      {renderedSections}

      <Dialog open={pinDialogOpen} onOpenChange={setPinDialogOpen}>
        <DialogPopup>
          <form onSubmit={handlePinWebsiteSubmit} className="flex flex-col">
            <DialogHeader>
              <DialogTitle>
                <T>Pin website</T>
              </DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="pin-website-url"
                  className="text-xs font-medium text-muted-foreground"
                >
                  <T>URL</T>
                </label>
                <Input
                  id="pin-website-url"
                  size="sm"
                  autoFocus
                  value={pinUrl}
                  onChange={(event) => setPinUrl(event.target.value)}
                  placeholder="https://linear.app"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="pin-website-title"
                  className="text-xs font-medium text-muted-foreground"
                >
                  <T>Label (optional)</T>
                </label>
                <Input
                  id="pin-website-title"
                  size="sm"
                  value={pinTitle}
                  onChange={(event) => setPinTitle(event.target.value)}
                  placeholder={gt`Linear`}
                />
              </div>
            </DialogPanel>
            <DialogFooter>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setPinDialogOpen(false)}
              >
                <T>Cancel</T>
              </Button>
              <Button type="submit" size="sm" disabled={pinUrl.trim().length === 0}>
                <T>Pin</T>
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      <Menu
        open={installedAppMenu !== null}
        onOpenChange={(open) => {
          if (!open) setInstalledAppMenu(null);
        }}
      >
        <MenuPopup anchor={installedAppMenu?.anchor ?? null} side="bottom" align="start">
          {installedAppMenu ? (
            <>
              <MenuItem
                onClick={() => {
                  const { slotId, label, extensionId } = installedAppMenu;
                  setInstalledAppMenu(null);
                  openAppWorkspace(slotId, label, extensionId);
                }}
              >
                <ExternalLinkIcon />
                <span>
                  <T>Open</T>
                </span>
              </MenuItem>
              <MenuItem
                onClick={() => {
                  const { extensionId } = installedAppMenu;
                  setInstalledAppMenu(null);
                  openStandaloneAppWindow(extensionId);
                }}
              >
                <PanelRightIcon />
                <span>
                  <T>Open in window</T>
                </span>
              </MenuItem>
              {openAppModeIds.has(installedAppMenu.slotId) ? (
                <MenuItem
                  onClick={() => {
                    const { slotId } = installedAppMenu;
                    setInstalledAppMenu(null);
                    closeAppTab(slotId);
                  }}
                >
                  <XIcon />
                  <span>
                    <T>Close</T>
                  </span>
                </MenuItem>
              ) : null}
              <MenuSeparator />
              <MenuItem
                onClick={() => {
                  const { extensionId, slotId } = installedAppMenu;
                  setInstalledAppMenu(null);
                  removeAppFromActiveSpace(
                    extensionId,
                    allInstalledAppSlots.map((slot) => slot.extensionId),
                  );
                  const openTab = workspaceTabs.find(
                    (tab) => tab.kind === "app" && tab.workspaceMode === slotId,
                  );
                  if (openTab) {
                    closeAppTab(openTab.id);
                  } else if (workspaceMode === slotId && standaloneTarget === null) {
                    startTransition(() => {
                      setWorkspaceMode("code");
                      void navigate({ to: "/" });
                    });
                  }
                }}
              >
                <PinOffIcon />
                <span>
                  <T>Remove from this space</T>
                </span>
              </MenuItem>
            </>
          ) : null}
        </MenuPopup>
      </Menu>

      <Menu
        open={webAppMenu !== null}
        onOpenChange={(open) => {
          if (!open) setWebAppMenu(null);
        }}
      >
        <MenuPopup anchor={webAppMenu?.anchor ?? null} side="bottom" align="start">
          {webAppMenu ? (
            <MenuItem
              onClick={() => {
                unpinWebAppFromActiveSpace(webAppMenu.app.id);
                setWebAppMenu(null);
              }}
            >
              <PinOffIcon />
              <span>
                <T>Unpin from dock</T>
              </span>
            </MenuItem>
          ) : null}
        </MenuPopup>
      </Menu>

      <Menu
        open={browserTabMenu !== null}
        onOpenChange={(open) => {
          if (!open) setBrowserTabMenu(null);
        }}
      >
        <MenuPopup anchor={browserTabMenu?.anchor ?? null} side="bottom" align="start">
          {browserTabMenu ? (
            <>
              <MenuItem
                onClick={() => {
                  openBrowserTabInSplit(browserTabMenu.tab.id);
                  setBrowserTabMenu(null);
                }}
              >
                <PanelRightIcon />
                <span>
                  <T>Open in split pane</T>
                </span>
              </MenuItem>
              {browserTabMenu.tab.url ? (
                <MenuItem
                  onClick={() => {
                    if (browserTabMenu.tab.url) {
                      pinWebAppToActiveSpace({
                        url: browserTabMenu.tab.url,
                        title: browserTabMenu.tab.title,
                      });
                    }
                    setBrowserTabMenu(null);
                  }}
                >
                  <PinIcon />
                  <span>
                    <T>Pin to dock</T>
                  </span>
                </MenuItem>
              ) : null}
              <MenuItem
                onClick={() => {
                  removeBrowserTab(browserTabMenu.tab);
                  setBrowserTabMenu(null);
                }}
              >
                <XIcon />
                <span>
                  <T>Close tab</T>
                </span>
              </MenuItem>
            </>
          ) : null}
        </MenuPopup>
      </Menu>

      {renderedSections.length > 0 && showChatsDivider ? (
        <div className="mx-1 mt-0.5 border-t border-sidebar-border/50" />
      ) : null}
    </div>
  );
}

export function SidebarBrand({
  compact = false,
  onBackdrop,
  onClick,
  className,
}: {
  compact?: boolean;
  onBackdrop: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const gt = useGT();
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={gt`Go to Sandbox Home`}
        className={cn(
          "relative z-10 ml-1 flex h-7 w-fit min-w-0 shrink-0 cursor-pointer items-center overflow-hidden rounded-md px-1.5 transition-colors hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring outline-hidden [-webkit-app-region:no-drag] md:ml-[var(--workspace-titlebar-content-left)]",
          onBackdrop ? "text-white hover:bg-white/15" : "text-foreground",
          className,
        )}
      >
        <SidebarBrandMark compact={compact} onBackdrop={onBackdrop} />
      </button>
    );
  }
  return (
    <span
      className={cn(
        "relative z-10 ml-1 flex h-7 w-fit min-w-0 shrink-0 items-center overflow-hidden rounded-md px-1.5 md:ml-[var(--workspace-titlebar-content-left)]",
        onBackdrop ? "text-white" : "text-foreground",
        className,
      )}
    >
      <SidebarBrandMark compact={compact} onBackdrop={onBackdrop} />
    </span>
  );
}

function SidebarBrandMark({
  compact = false,
  onBackdrop,
}: {
  compact?: boolean;
  onBackdrop: boolean;
}) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs leading-none tracking-tight">
      <T3Wordmark
        className={cn("size-3.5 shrink-0", onBackdrop ? "text-white" : "text-foreground")}
        aria-hidden
      />
      {!compact ? (
        <span
          className={cn(
            "truncate font-medium [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1",
            onBackdrop ? "text-white" : "text-foreground",
          )}
        >
          {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
          {"Sandbox"}
        </span>
      ) : null}
    </span>
  );
}

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  isElectron,
}: {
  isElectron: boolean;
}) {
  return (
    <div
      className={cn(
        "@container flex shrink-0 flex-col gap-1.5 px-2 pb-1.5 empty:hidden",
        isElectron && "drag-region",
      )}
    >
      <div className="flex flex-col gap-1.5 empty:hidden">
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
      </div>
      <div className="flex items-center justify-end gap-1 empty:hidden">
        <SidebarThreadUndoNotice />
        <SidebarHostPressureWarning />
      </div>
    </div>
  );
});
