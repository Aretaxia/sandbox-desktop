import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import * as Schema from "effect/Schema";
import {
  startTransition,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useLocation, useMatches, useRouter, type AnyRouter } from "@tanstack/react-router";
import { CompassIcon, HomeIcon, LayersIcon, MessageSquareIcon } from "lucide-react";

import { moveWorkspaceFocus, workspaceAreaProps } from "../lib/workspaceFocus";
import { isCommandPaletteOpen } from "../commandPaletteBus";
import { isElectron } from "../env";
import {
  releaseThreadUndoShortcut,
  threadUndoClaimsShortcut,
  undoLatestThreadAction,
} from "../hooks/showThreadUndoNotice";
import { getLocalStorageItem, removeLocalStorageItem } from "../hooks/useLocalStorage";
import {
  isRichTextBoldShortcut,
  isSidebarToggleShortcut,
  resolveShortcutCommand,
  shortcutLabelForCommand,
} from "../keybindings";
import { isEditableFocused } from "../lib/editableFocus";
import { isPreviewFocused } from "../lib/previewFocus";
import { isTerminalFocused } from "../lib/terminalFocus";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { navigateHistory } from "../navigationHistory";
import { isRightPanelOpen, selectActiveRightPanel, useRightPanelStore } from "../rightPanelStore";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { cn, isMacPlatform } from "../lib/utils";
import { readPagePanelRef } from "../state/pagePanel";
import { primaryServerKeybindingsAtom } from "../state/server";
import { useClientSettings, useEnvironmentIdentificationMode } from "../hooks/useSettings";
import {
  PanelAnimationSuppressionProvider,
  usePanelAnimationSettings,
  usePanelNavigationSuppression,
} from "../panelAnimations";
import { BackgroundThreadAnnouncer } from "./BackgroundThreadAnnouncer";
import { HistorySwipeNavigation } from "./HistorySwipeNavigation";
import { ExtensionSlot, useExtensionSlotEntries } from "../extensions/ExtensionSlot";
import { useStandaloneAppTarget } from "../extensions/standaloneApp";
import {
  getHostHook,
  getWorkspaceMode,
  setWorkspaceMode,
  useExtensionsRegistryState,
  useWorkspaceMode,
} from "../extensions/extensionRuntime";
import { RecentThreadSwitcher } from "./recentThreads/RecentThreadSwitcher";
import ThreadSidebar from "./Sidebar";
import { BUILTIN_SPACE_ROOM_IDS, BuiltinSpaceRoomsHost } from "./spaces/builtinSpaceRooms";
import { CustomizeSpaceDialogHost } from "./sidebar/CustomizeSpaceDialog";
import { SidebarBrandWidthProbe } from "./sidebar/SidebarChrome";
import { SidebarSpaceSwitcher } from "./sidebar/SidebarSpaceSwitcher";
import {
  isAppModalPage,
  isSidebarUtilityPage,
  useNavigateToMainApp,
} from "./sidebar/mainAppLocation";
import type { SidebarRouteReveal } from "./sidebar/routeReveal";
import { useSidebarStageBackdropVariant } from "./SidebarStageBackdrop";
import {
  closeWorkspaceBrowserPreviewTabs,
  WorkspaceBrowserTabView,
} from "./WorkspaceBrowserTabView";
import { PreviewPanelShell } from "./preview/PreviewPanelShell";
import { WorkspaceTabBar } from "./WorkspaceTabBar";
import { ensureDiscoverThemeById } from "./discover/discoverCatalogData";
import { useTheme } from "../hooks/useTheme";
import {
  getActiveSpace,
  GLOBAL_THEME_BACKUP_KEY,
  resolveSpaceLayout,
  useSpacesStore,
} from "../spacesStore";
import {
  closeSplitBrowser,
  closeWorkspaceTab,
  compactBrowserTabToSplit,
  expandSplitBrowserTab,
  rememberNonBrowserWorkspace,
  switchSpace,
  useWorkspaceTabsStore,
  type WorkspaceTab,
} from "../workspaceTabsStore";
import {
  clampThreadSidebarWidth,
  resolveInitialThreadSidebarWidth,
  resolveThreadSidebarMaximumWidth,
  resolveThreadSidebarMinimumWidth,
  THREAD_MAIN_CONTENT_MIN_WIDTH,
  THREAD_SIDEBAR_WIDTH_STORAGE_KEY,
} from "./threadSidebarWidth";
import {
  Sidebar,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useMobileSidebarSheetMounted,
  useSidebar,
  useSidebarVisibility,
} from "./ui/sidebar";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { registerCommands, registerMenuAction } from "../shortcuts/dispatcher";
import { resolveThreadRouteRef } from "../threadRoutes";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

const MACOS_TRAFFIC_LIGHTS_LEFT_INSET = "var(--desktop-window-controls-inset, 90px)";

function subscribeToViewportWidth(onChange: () => void): () => void {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
}

function readViewportWidth(): number {
  return window.innerWidth;
}

// Cache the synchronous fullscreen IPC read until subscription.
let windowFullscreenSnapshot: boolean | null = null;

function macosDesktopBridge() {
  if (!isMacPlatform(navigator.platform)) return null;
  return window.desktopBridge ?? null;
}

function subscribeToWindowFullscreen(onChange: () => void): () => void {
  const bridge = macosDesktopBridge();
  if (
    typeof bridge?.getWindowFullscreenState !== "function" ||
    typeof bridge.onWindowFullscreenStateChange !== "function"
  ) {
    return () => {};
  }
  const unsubscribe = bridge.onWindowFullscreenStateChange((fullscreen) => {
    windowFullscreenSnapshot = fullscreen;
    onChange();
  });
  // The window may have changed state between the first render and this subscription.
  windowFullscreenSnapshot = bridge.getWindowFullscreenState();
  return () => {
    unsubscribe();
    windowFullscreenSnapshot = null;
  };
}

function readWindowFullscreen(): boolean {
  if (windowFullscreenSnapshot === null) {
    const getWindowFullscreenState = macosDesktopBridge()?.getWindowFullscreenState;
    windowFullscreenSnapshot =
      typeof getWindowFullscreenState === "function" ? getWindowFullscreenState() : false;
  }
  return windowFullscreenSnapshot;
}

function readInitialThreadSidebarWidth(): number {
  try {
    return resolveInitialThreadSidebarWidth(
      getLocalStorageItem(THREAD_SIDEBAR_WIDTH_STORAGE_KEY, Schema.Finite),
    );
  } catch (error) {
    console.error("Could not read persisted thread sidebar width.", error);
    return resolveInitialThreadSidebarWidth(null);
  }
}

function readUsagePageOpen(router: AnyRouter) {
  return router.state.location.pathname === "/usage";
}

function isKeybindingCaptureTarget(event: KeyboardEvent) {
  return event.target instanceof HTMLElement && event.target.closest("[data-keybinding-capture]");
}

function readRoutePanelsOpen(router: AnyRouter) {
  const routeThreadRef = resolveThreadRouteRef(router.state.matches.at(-1)?.params ?? {});
  if (!routeThreadRef) {
    const rightPanelOpen = isRightPanelOpen(readPagePanelRef(router.state.location.pathname));
    return { terminalOpen: false, previewOpen: false, rightPanelOpen };
  }
  return {
    terminalOpen: selectThreadTerminalUiState(
      useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
      routeThreadRef,
    ).terminalOpen,
    previewOpen:
      selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, routeThreadRef) ===
      "preview",
    rightPanelOpen: isRightPanelOpen(routeThreadRef),
  };
}

function registerNavigationHistoryCommands(router: AnyRouter): () => void {
  return registerCommands(
    {
      "navigation.back": (event) => {
        event.preventDefault();
        event.stopPropagation();
        navigateHistory("back");
      },
      "navigation.forward": (event) => {
        event.preventDefault();
        event.stopPropagation();
        navigateHistory("forward");
      },
    },
    {
      capture: true,
      when: (event) => !isKeybindingCaptureTarget(event),
      context: () => ({
        ...readRoutePanelsOpen(router),
        usagePageOpen: readUsagePageOpen(router),
      }),
    },
  );
}

// Capture phase, so F6 also leaves widgets that swallow keys, such as the terminal.
function registerWorkspaceFocusCommands(router: AnyRouter): () => void {
  const move = (direction: 1 | -1) => (event: KeyboardEvent) => {
    if (event.isComposing) return false;
    // Inside a dialog the move is refused, but the key is still consumed.
    event.preventDefault();
    event.stopPropagation();
    moveWorkspaceFocus(direction);
  };
  const disposers = [
    registerCommands(
      { "workspace.focusNext": move(1), "workspace.focusPrevious": move(-1) },
      {
        capture: true,
        when: (event) => !isKeybindingCaptureTarget(event),
        context: () => readRoutePanelsOpen(router),
      },
    ),
    // A focused desktop browser forwards the keys; its renderer focus is stale.
    registerMenuAction("workspace.focusNext", () => moveWorkspaceFocus(1, "panel")),
    registerMenuAction("workspace.focusPrevious", () => moveWorkspaceFocus(-1, "panel")),
  ];
  return () => {
    for (const dispose of disposers) dispose();
  };
}

// Escape leaves the pull requests page when no scope (a selection, a dialog,
// a drag) claimed it, so it observes after every other scope.
function registerPullRequestsEscapeCommand(router: AnyRouter): () => void {
  return registerCommands(
    {},
    {
      observe: (event, consumed) => {
        if (consumed || event.repeat || event.isComposing || event.key !== "Escape") return;
        if (router.state.location.pathname !== "/pull-requests") return;
        event.preventDefault();
        const activeElement = document.activeElement;
        if (activeElement instanceof HTMLElement) activeElement.blur();
        if (router.state.location.state.__TSR_index !== 0) {
          navigateHistory("back");
          return;
        }
        void router.navigate({ to: "/" });
      },
    },
  );
}

const MODIFIER_KEYS = new Set(["Alt", "Control", "Meta", "Shift"]);

// A held key undoes once. Module state: undoing an archive navigates, and the
// hold must survive whatever that re-renders.
let heldUndoKey: string | null = null;

// Undoes the thread actions in the sidebar's notice. Settings and Usage own
// mod+z while open. Captured so mod+z reaches it before the composer's own
// undo handler consumes the key.
function registerThreadUndoCommands(
  router: AnyRouter,
  readSidebarVisible: () => boolean,
): () => void {
  const threadSidebarShown = () => !isAppModalPage(router.state.location.pathname);
  const unregister = registerCommands(
    {},
    {
      capture: true,
      when: threadSidebarShown,
      onKeyDown: (event) => {
        // Cancel a held key's repeats so they cannot fall through to the
        // editor's own undo, even after the last notice is gone.
        if (event.repeat) {
          if (event.code !== heldUndoKey) return false;
          event.preventDefault();
          event.stopPropagation();
          return true;
        }
        // A modifier tapped mid-hold leaves the held key repeating.
        if (!MODIFIER_KEYS.has(event.key)) heldUndoKey = null;
        const command = resolveShortcutCommand(
          event,
          appAtomRegistry.get(primaryServerKeybindingsAtom),
          {
            matchCommand: (candidate) => candidate === "thread.undo",
            readContext: () => ({
              terminalFocus: isTerminalFocused(),
              previewFocus: isPreviewFocused(),
              ...readRoutePanelsOpen(router),
              // A collapsed sidebar hides the notice, so text fields keep their own undo.
              editableFocus:
                isEditableFocused(event.target) &&
                !(readSidebarVisible() && threadUndoClaimsShortcut()),
              modelPickerOpen: isModelPickerOpen(),
            }),
          },
        );
        if (command !== "thread.undo") {
          if (!MODIFIER_KEYS.has(event.key)) releaseThreadUndoShortcut();
          return false;
        }
        if (isCommandPaletteOpen() || isModelPickerOpen()) return false;
        if (!undoLatestThreadAction()) return false;
        heldUndoKey = event.code;
        event.preventDefault();
        event.stopPropagation();
        return true;
      },
    },
  );
  // Pastes from a menu, dictation and drops edit text without a keypress.
  const onInput = () => {
    if (threadSidebarShown()) releaseThreadUndoShortcut();
  };
  window.addEventListener("input", onInput, true);
  return () => {
    unregister();
    window.removeEventListener("input", onInput, true);
  };
}

/** Keyboard and menu commands that live as long as the app shell. */
function registerAppShellCommands(router: AnyRouter, shellElement: Element): () => void {
  // The provider mirrors the visibility it renders onto its wrapper, so the
  // committed state is readable when a key arrives.
  const readSidebarVisible = () =>
    shellElement.closest('[data-slot="sidebar-wrapper"]')?.getAttribute("data-sidebar-state") ===
    "expanded";
  const disposers = [
    registerThreadUndoCommands(router, readSidebarVisible),
    registerNavigationHistoryCommands(router),
    registerWorkspaceFocusCommands(router),
    registerPullRequestsEscapeCommand(router),
    registerMenuAction("open-settings", () => {
      if (!/^\/settings(\/|$)/.test(router.state.location.pathname))
        void router.navigate({ to: "/settings" });
    }),
  ];
  return () => {
    for (const dispose of disposers) dispose();
  };
}

function SidebarControl({
  showSidebar,
  compactTopbar = false,
}: {
  readonly showSidebar: boolean;
  readonly compactTopbar?: boolean;
}) {
  const gt = useGT();
  const router = useRouter();
  const usagePageOpen = useLocation({ select: (location) => location.pathname === "/usage" });
  // Wrapped fills the window under the dialogs, where this control would sit on top of it.
  const wrappedOpen = useLocation({ select: (location) => location.pathname === "/wrapped" });
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { toggleSidebar } = useSidebar();
  const mobileSidebarSheetMounted = useMobileSidebarSheetMounted();
  const isSidebarVisible = useSidebarVisibility();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const stageBackdropVariant = useSidebarStageBackdropVariant(environmentIdentificationMode);
  const shortcutLabel = shortcutLabelForCommand(keybindings, "sidebar.toggle", {
    context: { usagePageOpen },
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keydown listener that toggles the sidebar on its shortcut
  useEffect(() => {
    // A hidden sidebar would still save the toggle, so the shortcut does nothing without one.
    if (!showSidebar) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("[data-keybinding-capture]")
      ) {
        return;
      }
      if (
        isRichTextBoldShortcut(event, window.getSelection()) &&
        event.target instanceof HTMLElement &&
        event.target.closest('[data-composer-rich-text="true"]')
      ) {
        // The rich-text composer claims Mod+B only to bold selected text;
        // the toggle stays available everywhere else.
        return;
      }
      if (
        !isSidebarToggleShortcut(event, keybindings, {
          readContext: () => ({
            terminalFocus: isTerminalFocused(),
            previewFocus: isPreviewFocused(),
            ...readRoutePanelsOpen(router),
            usagePageOpen,
          }),
        })
      )
        return;

      event.preventDefault();
      event.stopPropagation();
      toggleSidebar();
    };

    window.addEventListener("keydown", onKeyDown, true);
    const unsubscribe = window.desktopBridge?.onMenuAction((action) => {
      if (action === "sidebar.toggle") toggleSidebar();
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      unsubscribe?.();
    };
  }, [keybindings, router, showSidebar, toggleSidebar, usagePageOpen]);

  // The control lives as long as the shell, so it carries the shell's commands. Created
  // once so re-renders never re-register them.
  const [appShellCommandsRef] = useState(
    () => (node: HTMLDivElement | null) =>
      node === null ? undefined : registerAppShellCommands(router, node),
  );

  return (
    <div
      ref={appShellCommandsRef}
      className={cn(
        "pointer-events-none fixed left-[var(--workspace-controls-left)] top-[var(--workspace-controls-top)] z-50 flex items-center [-webkit-app-region:no-drag]",
        compactTopbar ? "h-9" : "h-[var(--workspace-topbar-height)]",
        (mobileSidebarSheetMounted || wrappedOpen) && "hidden",
      )}
      data-sidebar-control=""
    >
      {showSidebar ? (
        <SharedTooltipTrigger
          render={
            <SidebarTrigger
              variant={isSidebarVisible && stageBackdropVariant ? "media-navigation" : "ghost"}
              className={cn(
                "pointer-events-auto",
                isSidebarVisible && stageBackdropVariant && "relative top-auto translate-y-0",
              )}
              aria-label={gt`Toggle main sidebar`}
            />
          }
          label={
            shortcutLabel
              ? gt`Toggle main sidebar (${{ shortcut: shortcutLabel }})`
              : gt`Toggle main sidebar`
          }
          side="bottom"
        />
      ) : null}
    </div>
  );
}

export function AppSidebarLayout({
  children,
  showSidebar = true,
}: {
  children: ReactNode;
  showSidebar?: boolean;
}) {
  const gt = useGT();
  const router = useRouter();
  const navigateToMainApp = useNavigateToMainApp();
  const workspaceMode = useWorkspaceMode();
  const activeSpaceThemeId = useSpacesStore((state) => getActiveSpace(state).themeId);
  const { setTheme } = useTheme();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- applies per-Space theme override when switching Spaces and restores the backed-up global theme across reloads
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (activeSpaceThemeId) {
      if (window.localStorage.getItem(GLOBAL_THEME_BACKUP_KEY) === null) {
        const current = window.localStorage.getItem("t3code:theme") ?? "system";
        window.localStorage.setItem(GLOBAL_THEME_BACKUP_KEY, current);
      }
      const resolvedId = ensureDiscoverThemeById(activeSpaceThemeId);
      setTheme(resolvedId);
      return;
    }
    const backup = window.localStorage.getItem(GLOBAL_THEME_BACKUP_KEY);
    if (backup !== null) {
      window.localStorage.removeItem(GLOBAL_THEME_BACKUP_KEY);
      setTheme(backup);
    }
  }, [activeSpaceThemeId, setTheme]);
  const activeBrowserTab = useWorkspaceTabsStore((state) => {
    const active = state.tabs.find((tab) => tab.id === state.activeTabId);
    return active?.kind === "browser" ? active : null;
  });
  const splitBrowserTab = useWorkspaceTabsStore((state) => {
    if (!state.splitBrowserTabId) return null;
    return (
      state.tabs.find((tab) => tab.id === state.splitBrowserTabId && tab.kind === "browser") ?? null
    );
  });
  const splitBrowserHostedByThread = useWorkspaceTabsStore(
    (state) => state.splitBrowserHostCount > 0,
  );
  const externalSplitBrowserTab = splitBrowserHostedByThread ? null : splitBrowserTab;
  const activeBrowserTabId = activeBrowserTab?.id ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- navigates back to the root workspace route when a browser tab becomes active
  useEffect(() => {
    if (!activeBrowserTabId) return;
    if (getWorkspaceMode() !== "code") {
      setWorkspaceMode("code");
    }
    if (router.state.location.pathname !== "/") {
      void router.navigate({ to: "/" });
    }
  }, [activeBrowserTabId, router]);

  const handleCompactActiveBrowserTab = () => {
    if (!activeBrowserTab) return;
    const target = compactBrowserTabToSplit(activeBrowserTab.id);
    startTransition(() => {
      setWorkspaceMode(target.workspaceMode);
      if (router.state.location.pathname !== target.route) {
        void router.navigate({ to: target.route });
      }
    });
  };

  const handleExpandSplitBrowserTab = () => {
    const expanded = expandSplitBrowserTab();
    if (!expanded) return;
    startTransition(() => {
      setWorkspaceMode("code");
      if (router.state.location.pathname !== "/") {
        void router.navigate({ to: "/" });
      }
    });
  };

  const handleCloseBrowserTab = (targetTab: WorkspaceTab) => {
    const wasActive = activeBrowserTab?.id === targetTab.id;
    const fallback = closeWorkspaceTab(targetTab.id);
    if (targetTab.previewTabId) {
      closeWorkspaceBrowserPreviewTabs([targetTab.previewTabId]);
    }
    if (!wasActive || !fallback || fallback.kind === "browser") return;
    const lastWorkspace = useWorkspaceTabsStore.getState().lastNonBrowserWorkspace;
    const targetRoute =
      fallback.kind === "home" && lastWorkspace ? lastWorkspace.route : fallback.route;
    const targetMode =
      fallback.kind === "home" && lastWorkspace
        ? lastWorkspace.workspaceMode
        : fallback.workspaceMode;
    startTransition(() => {
      setWorkspaceMode(targetMode);
      if (router.state.location.pathname !== targetRoute) {
        void router.navigate({ to: targetRoute });
      }
    });
  };

  const handleCloseActiveBrowserTab = useEffectEvent(() => {
    if (!activeBrowserTab) return;
    handleCloseBrowserTab(activeBrowserTab);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the active full-width workspace browser tab on Cmd/Ctrl+W or desktop forwarded rightPanel.close menu action
  useEffect(() => {
    if (!activeBrowserTabId) return;
    const hasOpenDialog = () =>
      document.querySelector(
        '[role="dialog"], [role="alertdialog"], [data-slot="dialog-popup"]',
      ) !== null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        isCommandPaletteOpen() ||
        isModelPickerOpen() ||
        isKeybindingCaptureTarget(event) ||
        isTerminalFocused() ||
        hasOpenDialog()
      ) {
        return;
      }
      const mod = isMacPlatform(navigator.platform)
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (!mod || event.altKey || event.shiftKey || event.code !== "KeyW") return;
      if (isEditableFocused(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      handleCloseActiveBrowserTab();
    };
    window.addEventListener("keydown", onKeyDown, true);
    const unsubscribeMenu = window.desktopBridge?.onMenuAction((action) => {
      if (
        action === "rightPanel.close" &&
        !isCommandPaletteOpen() &&
        !isModelPickerOpen() &&
        !hasOpenDialog()
      ) {
        handleCloseActiveBrowserTab();
      }
    });
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      unsubscribeMenu?.();
    };
  }, [activeBrowserTabId]);
  const [peekSidebarMode, setPeekSidebarMode] = useState<string | null>(null);
  const sidebarPeekNav = peekSidebarMode === workspaceMode;
  const standaloneTarget = useStandaloneAppTarget();
  const designMode = workspaceMode === "design";
  const { installed: installedExtensions } = useExtensionsRegistryState();
  const activeSpace = useSpacesStore(getActiveSpace);
  const activeSpaceLayout = resolveSpaceLayout(activeSpace);
  const sidebarSlots = useExtensionSlotEntries("sidebar", workspaceMode);
  const isBuiltinSpaceRoom = BUILTIN_SPACE_ROOM_IDS.has(workspaceMode);
  const hasExtensionSidebar =
    workspaceMode !== "code" && !isBuiltinSpaceRoom && sidebarSlots.length > 0;
  const activeModeExtension =
    workspaceMode !== "code"
      ? installedExtensions.find((ext) =>
          ext.manifest.slots.some(
            (slot) => slot.kind === "workspace-mode" && slot.id === workspaceMode,
          ),
        )
      : undefined;
  const isImmersiveMode =
    activeSpaceLayout.autoTuckImmersive &&
    workspaceMode !== "code" &&
    (activeModeExtension?.manifest.immersiveSidebar === true || workspaceMode === "designer");
  const fullPreviewHook = getHostHook("design.isFullPreview");
  const designFullPreview = designMode && fullPreviewHook ? Boolean(fullPreviewHook()) : false;
  const effectiveShowSidebar =
    showSidebar && !standaloneTarget?.standalone && !(designMode && designFullPreview);

  const handleNavigateToMainApp = useEffectEvent(() => {
    void navigateToMainApp().catch(() => router.navigate({ to: "/" }));
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- global keyboard shortcuts (Cmd+1/2, Cmd+Shift+D) to switch Build and installed workspace modes
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        isCommandPaletteOpen() ||
        isModelPickerOpen() ||
        isKeybindingCaptureTarget(event) ||
        isTerminalFocused()
      ) {
        return;
      }
      const isMac = isMacPlatform(navigator.platform);
      const hasSpaceSwitchMod = isMac
        ? event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
        : event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
      if (hasSpaceSwitchMod && !isEditableFocused()) {
        const digitMatch = /^Digit([1-9])$/.exec(event.code);
        if (digitMatch) {
          const spaces = useSpacesStore.getState().spaces;
          if (spaces.length > 1) {
            const targetSpace = spaces[Number(digitMatch[1]) - 1];
            if (targetSpace) {
              event.preventDefault();
              event.stopPropagation();
              switchSpace(targetSpace.id, {
                navigate: (options) => router.navigate(options),
                setWorkspaceMode,
              });
              return;
            }
          }
        }
      }

      const hasSpaceCycleMod = isMac
        ? event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey
        : event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey;
      if (
        hasSpaceCycleMod &&
        (event.code === "ArrowLeft" || event.code === "ArrowRight") &&
        !isEditableFocused()
      ) {
        const { spaces, activeSpaceId } = useSpacesStore.getState();
        if (spaces.length >= 2) {
          const currentIndex = spaces.findIndex((space) => space.id === activeSpaceId);
          const baseIndex = currentIndex === -1 ? 0 : currentIndex;
          const delta = event.code === "ArrowRight" ? 1 : -1;
          const nextSpace = spaces[(baseIndex + delta + spaces.length) % spaces.length];
          if (nextSpace && nextSpace.id !== activeSpaceId) {
            event.preventDefault();
            event.stopPropagation();
            switchSpace(nextSpace.id, {
              navigate: (options) => router.navigate(options),
              setWorkspaceMode,
            });
            return;
          }
        }
      }

      const hasPrimaryMod = isMac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (!hasPrimaryMod) return;

      const pathname = router.state.location.pathname;
      const currentMode = getWorkspaceMode();

      const switchTo = (target: string) => {
        if (target !== "code" && target !== "build") {
          setWorkspaceMode(target);
          if (getWorkspaceMode() !== target) return;
        } else {
          setWorkspaceMode("code");
        }
        event.preventDefault();
        event.stopPropagation();
        startTransition(() => {
          if (isSidebarUtilityPage(pathname) || isAppModalPage(pathname)) {
            handleNavigateToMainApp();
          }
        });
      };

      if (event.shiftKey && !event.altKey && event.code === "KeyD" && !isEditableFocused()) {
        switchTo(currentMode === "design" ? "code" : "design");
        return;
      }

      if (!event.shiftKey && !event.altKey && !isEditableFocused()) {
        if (event.code === "Digit1") {
          switchTo("code");
        } else if (event.code === "Digit2") {
          switchTo("design");
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [router]);
  const [sidebarRouteReveal] = useState<SidebarRouteReveal>(() => ({
    observedKey: null,
    pendingKey: null,
  }));
  const { active: panelAnimationsActive, durationMs: panelAnimationDurationMs } =
    usePanelAnimationSettings();
  // The rendered route, not the location: a navigation moves the location one commit before
  // its route renders, and suppressing from there rendered the outgoing thread once more.
  const renderedPathname = useMatches({ select: (matches) => matches.at(-1)?.pathname ?? "" });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- remembers the last non-browser workspace route/mode so Compact to Side restores the user's chat or mini-app
  useEffect(() => {
    if (activeBrowserTabId || !renderedPathname) return;
    rememberNonBrowserWorkspace({ route: renderedPathname, workspaceMode });
  }, [activeBrowserTabId, renderedPathname, workspaceMode]);
  const panelAnimationsSuppressed = usePanelNavigationSuppression(
    renderedPathname,
    panelAnimationsActive,
  );
  const routePanelAnimationsActive = panelAnimationsActive && !panelAnimationsSuppressed;
  const isMacosDesktop = macosDesktopBridge() !== null;
  const [sidebarWidth, setSidebarWidth] = useState(readInitialThreadSidebarWidth);
  // A clamped drag may not change width, so viewport changes need a separate subscription.
  const viewportWidth = useSyncExternalStore(subscribeToViewportWidth, readViewportWidth);
  const [brandWidth, setBrandWidth] = useState(0);
  const interfaceFontSize = useClientSettings((settings) => settings.fontSizeInterface);
  const sidebarMinimumWidth = resolveThreadSidebarMinimumWidth(brandWidth, interfaceFontSize);
  const sidebarMaximumWidth = resolveThreadSidebarMaximumWidth(viewportWidth, sidebarMinimumWidth);
  const resetSidebarWidth = () => {
    try {
      removeLocalStorageItem(THREAD_SIDEBAR_WIDTH_STORAGE_KEY);
    } catch (error) {
      console.error("Could not clear persisted thread sidebar width.", error);
    }
    setSidebarWidth(resolveInitialThreadSidebarWidth(null));
  };
  const isWindowFullscreen = useSyncExternalStore(
    subscribeToWindowFullscreen,
    readWindowFullscreen,
  );
  const windowControlsInsetStyle = (
    isMacosDesktop && !isWindowFullscreen
      ? { "--workspace-controls-left": MACOS_TRAFFIC_LIGHTS_LEFT_INSET }
      : {}
  ) as CSSProperties;
  const sidebarProviderStyle = {
    "--sidebar-width": `${clampThreadSidebarWidth(sidebarWidth, sidebarMinimumWidth, sidebarMaximumWidth)}px`,
    "--panel-animation-duration": `${panelAnimationDurationMs}ms`,
    ...windowControlsInsetStyle,
  } as CSSProperties;
  const threadsLabel = gt`Threads`;
  const sidebarArea = workspaceAreaProps("sidebar", 0, threadsLabel);

  return (
    <PanelAnimationSuppressionProvider value={panelAnimationsSuppressed}>
      <SidebarProvider
        autoHide={designMode || hasExtensionSidebar || isImmersiveMode}
        className="h-dvh! min-h-0!"
        data-panel-animations={routePanelAnimationsActive ? "true" : "false"}
        data-window-fullscreen={isWindowFullscreen ? "" : undefined}
        storageKey="chat_thread_sidebar_open"
        style={sidebarProviderStyle}
      >
        {effectiveShowSidebar ? (
          <>
            <SidebarBrandWidthProbe isElectron={isElectron} onWidthChange={setBrandWidth} />
            <Sidebar
              side="left"
              collapsible="offcanvas"
              data-app-sidebar=""
              {...sidebarArea}
              role="navigation"
              aria-label={designMode ? gt`Design` : gt`Threads`}
              resizable={{
                collapseOnResize: true,
                maxWidth: sidebarMaximumWidth,
                minWidth: sidebarMinimumWidth,
                shouldAcceptWidth: ({ currentWidth, nextWidth, wrapper }) =>
                  nextWidth <= currentWidth ||
                  wrapper.clientWidth - nextWidth >= THREAD_MAIN_CONTENT_MIN_WIDTH,
                storageKey: THREAD_SIDEBAR_WIDTH_STORAGE_KEY,
                onResize: setSidebarWidth,
              }}
              style={windowControlsInsetStyle}
            >
              {hasExtensionSidebar ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div
                    className="flex h-[var(--workspace-topbar-height)] shrink-0 items-center gap-1 border-b border-border/50 pr-2 text-2xs"
                    style={{ paddingLeft: "var(--workspace-titlebar-content-left)" }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setWorkspaceMode("code");
                        void router.navigate({ to: "/" });
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                    >
                      <HomeIcon className="size-3" />
                      <span>{gt`Home`}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPeekSidebarMode((prev) =>
                          prev === workspaceMode ? null : workspaceMode,
                        )
                      }
                      className={cn(
                        "inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 transition-colors",
                        sidebarPeekNav
                          ? "bg-accent text-foreground"
                          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                      )}
                    >
                      {sidebarPeekNav ? (
                        <>
                          <LayersIcon className="size-3" />
                          <span>{gt`App Panel`}</span>
                        </>
                      ) : (
                        <>
                          <MessageSquareIcon className="size-3" />
                          <span>{gt`Chats & Apps`}</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setWorkspaceMode("code");
                        void router.navigate({ to: "/discover" });
                      }}
                      className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-1 text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
                      aria-label={gt`Discover Apps`}
                    >
                      <CompassIcon className="size-3" />
                    </button>
                  </div>
                  <div className="min-h-0 flex-1 overflow-hidden [&>*]:h-full! [&>*]:min-h-0!">
                    {sidebarPeekNav ? (
                      <ThreadSidebar routeReveal={sidebarRouteReveal} />
                    ) : (
                      <ExtensionSlot
                        kind="sidebar"
                        slotId={workspaceMode}
                        fallback={<ThreadSidebar routeReveal={sidebarRouteReveal} />}
                      />
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <ThreadSidebar routeReveal={sidebarRouteReveal} />
                </div>
              )}
              <SidebarSpaceSwitcher />
              <SidebarRail onDoubleClick={resetSidebarWidth} />
            </Sidebar>
          </>
        ) : null}
        {effectiveShowSidebar ? (
          <div className="flex h-dvh min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <WorkspaceTabBar />
            <div className="flex min-h-0 flex-1 flex-row overflow-hidden">
              {activeBrowserTab ? (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                  <WorkspaceBrowserTabView
                    tab={activeBrowserTab}
                    mode="full"
                    onCompactToSplit={handleCompactActiveBrowserTab}
                    onCloseTab={handleCloseBrowserTab}
                  />
                </div>
              ) : (
                <>
                  <div className="min-h-0 min-w-0 flex-1 overflow-hidden [&>*]:h-full! [&>*]:min-h-0!">
                    {children}
                  </div>
                  {externalSplitBrowserTab ? (
                    <PreviewPanelShell
                      mode="inline"
                      widthStorageKey="t3code:workspace-split-browser-width"
                    >
                      <WorkspaceBrowserTabView
                        tab={externalSplitBrowserTab}
                        mode="split"
                        onExpandToFull={handleExpandSplitBrowserTab}
                        onCloseSplit={closeSplitBrowser}
                      />
                    </PreviewPanelShell>
                  ) : null}
                </>
              )}
            </div>
          </div>
        ) : (
          children
        )}
        <BackgroundThreadAnnouncer />
        <RecentThreadSwitcher />
        <BuiltinSpaceRoomsHost />
        <CustomizeSpaceDialogHost />
        <SidebarControl showSidebar={effectiveShowSidebar} />
        {isElectron ? <HistorySwipeNavigation /> : null}
      </SidebarProvider>
    </PanelAnimationSuppressionProvider>
  );
}
