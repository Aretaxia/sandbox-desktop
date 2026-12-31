import { workspaceAreaProps } from "../lib/workspaceFocus";
import { readNewThreadProjectRef } from "../lib/newThreadProject";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { deadlineAfter } from "@t3tools/client-runtime/clock";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { isElectron } from "../env";
import { NoProjectsHero } from "../components/NoProjectsHero";
import { Button } from "../components/ui/button";
import { HostedEmptyState } from "../components/HostedEmptyState";
import { SandboxHome } from "../components/home/SandboxHome";
import { AppCanvasControls } from "../components/AppCanvasControls";
import { AppCustomizationOverlay } from "../components/AppCustomizationOverlay";
import { ResizableRightPanel } from "../components/ResizableRightPanel";
import ChatView from "../components/ChatView";
import {
  closeSplitBrowser,
  openBrowserTab,
  openBrowserTabInSplit,
  useWorkspaceTabsStore,
} from "../workspaceTabsStore";
import {
  ExtensionSlot,
  ExtensionSlotBoundary,
  useExtensionSlotEntries,
} from "../extensions/ExtensionSlot";
import { useStandaloneAppTarget } from "../extensions/standaloneApp";
import {
  resolveActiveAddonSlotEntries,
  setActiveHostAppId,
  setAppCustomizationPanelOpen,
  setWorkspaceMode,
  useAppCustomization,
  useExtensionsRegistryState,
  useWorkspaceMode,
} from "../extensions/extensionRuntime";
import { getActiveSpace, useSpacesStore } from "../spacesStore";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { XIcon } from "lucide-react";
import { usePrimarySettings } from "../hooks/useSettings";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { pickHomeProject } from "../homeDraft";
import { useDeadlinePassed } from "../hooks/useDeadline";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import {
  readProject,
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useVisibleThreadShells,
} from "../state/entities";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironment,
} from "../state/environments";
import { expectsPrimaryEnvironment, useEnvironmentShellHasSnapshot } from "../state/shell";

const PRIMARY_STARTUP_TIMEOUT_MS = 5_000;

function ChatIndexRouteView() {
  const { authGateState } = Route.useRouteContext();
  const { environments, isReady } = useEnvironments();
  const homeViewMode = usePrimarySettings((settings) => settings.homeViewMode);
  const workspaceMode = useWorkspaceMode();
  const standaloneTarget = useStandaloneAppTarget();
  const { installed, activationErrors } = useExtensionsRegistryState();
  const standaloneExtension = standaloneTarget
    ? installed.find((ext) => ext.manifest.id === standaloneTarget.extensionId && ext.enabled)
    : undefined;
  const isMacDesktopStandalone =
    isElectron && window.desktopBridge?.getClientPlatform?.() === "darwin";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Syncs the OS window title with the standalone mini-app name.
  useEffect(() => {
    if (!standaloneTarget?.standalone || !standaloneExtension) {
      return;
    }
    const previousTitle = document.title;
    document.title = standaloneExtension.manifest.name;
    return () => {
      document.title = previousTitle;
    };
  }, [standaloneExtension, standaloneTarget?.standalone]);
  const mainCanvasSlots = useExtensionSlotEntries("main-canvas", workspaceMode);
  const sidebarSlots = useExtensionSlotEntries("sidebar", workspaceMode);
  const allAppToolbarSlots = useExtensionSlotEntries("app-toolbar");
  const allRightPanelSlots = useExtensionSlotEntries("right-panel");
  const activeSpace = useSpacesStore(getActiveSpace);
  const activeCanvasSlot = workspaceMode !== "code" ? mainCanvasSlots[0] : undefined;
  const activeCanvasExt = activeCanvasSlot
    ? installed.find((ext) => ext.manifest.id === activeCanvasSlot.extensionId)
    : undefined;
  const activeCanvasExtensionId = activeCanvasExt?.manifest.id;
  const addonToolbarSlots = resolveActiveAddonSlotEntries(
    allAppToolbarSlots,
    installed,
    activeCanvasExt,
    activeSpace.enabledAddons,
  );
  const addonRightPanelSlots = resolveActiveAddonSlotEntries(
    allRightPanelSlots,
    installed,
    activeCanvasExt,
    activeSpace.enabledAddons,
  );
  const [activeAddonPanelKey, setActiveAddonPanelKey] = useState<string | null>(null);
  const activeAddonRightPanelSlot = activeAddonPanelKey
    ? (addonRightPanelSlots.find(
        (slot) => `addon:${slot.extensionId}:${slot.id}` === activeAddonPanelKey,
      ) ?? null)
    : null;
  const customizationSession = useAppCustomization(activeCanvasExtensionId);
  const gt = useGT();
  const router = useRouter();
  const workspaceTabs = useWorkspaceTabsStore((state) => state.tabs);
  const splitBrowserTabId = useWorkspaceTabsStore((state) => state.splitBrowserTabId);
  const isSplitBrowserOpen = splitBrowserTabId !== null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks the active base app extension ID for add-ons subscribing via sdk.hostApp
  useEffect(() => {
    setActiveHostAppId(activeCanvasExtensionId ?? null);
    return () => {
      setActiveHostAppId(null);
    };
  }, [activeCanvasExtensionId]);

  if (authGateState.status === "hosted-static") {
    if (!isReady) return null;
    if (environments.length === 0) return <HostedEmptyState />;
  }

  if (standaloneTarget) {
    const targetExt = standaloneExtension;
    const canvasSlot =
      targetExt?.manifest.slots.find((slot) => slot.kind === "main-canvas") ??
      targetExt?.manifest.slots.find((slot) => slot.kind === "workspace-mode");
    if (targetExt && canvasSlot) {
      return (
        <SidebarInset className="flex h-dvh min-h-0 flex-col overflow-hidden overscroll-y-none">
          {standaloneTarget.standalone ? (
            <div
              className={`flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/85 pr-3 [-webkit-app-region:drag] ${isMacDesktopStandalone ? "pl-20" : "pl-3"}`}
            >
              <span className="truncate text-xs font-medium text-muted-foreground">
                {targetExt.manifest.name}
              </span>
              <Button
                size="xs"
                variant="ghost"
                className="[-webkit-app-region:no-drag]"
                onClick={() => {
                  if (isElectron && window.desktopBridge?.revealWindow) {
                    void window.desktopBridge.revealWindow().catch(() => undefined);
                    return;
                  }
                  setWorkspaceMode("code");
                  void router.navigate({ to: "/" });
                }}
              >
                <T>Open in Sandbox</T>
              </Button>
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-hidden">
            <ExtensionSlot kind="main-canvas" slotId={canvasSlot.id} />
          </div>
        </SidebarInset>
      );
    }
    return (
      <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-muted-foreground">
            <T>This app is not installed or enabled in Sandbox yet.</T>
          </p>
          <Button size="sm" onClick={() => void router.navigate({ to: "/discover" })}>
            <T>Open Discover</T>
          </Button>
        </div>
      </SidebarInset>
    );
  }

  if (workspaceMode !== "code") {
    if (mainCanvasSlots.length > 0) {
      const activeSlot = mainCanvasSlots[0];
      const activeExt = installed.find((ext) => ext.manifest.id === activeSlot?.extensionId);
      const appLabel = activeSlot?.label ?? activeExt?.manifest.name ?? workspaceMode;
      const showCustomizationPanel = Boolean(
        customizationSession?.panelOpen && !isSplitBrowserOpen,
      );
      const showAddonPanel = Boolean(
        activeAddonRightPanelSlot && !isSplitBrowserOpen && !showCustomizationPanel,
      );
      return (
        <SidebarInset className="flex h-dvh min-h-0 flex-row overflow-hidden overscroll-y-none">
          <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
            <ExtensionSlot kind="main-canvas" slotId={workspaceMode} />
            {customizationSession ? (
              <AppCustomizationOverlay session={customizationSession} />
            ) : null}
            {sidebarSlots.length === 0 ? (
              <AppCanvasControls
                extension={activeExt}
                appLabel={appLabel}
                leadingControls={
                  addonToolbarSlots.length > 0
                    ? addonToolbarSlots.map((entry) => {
                        const matchingPanel = addonRightPanelSlots.find(
                          (panel) => panel.extensionId === entry.extensionId,
                        );
                        const panelKey = matchingPanel
                          ? `addon:${matchingPanel.extensionId}:${matchingPanel.id}`
                          : null;
                        const panelOpen =
                          panelKey !== null && showAddonPanel && activeAddonPanelKey === panelKey;
                        const togglePanel = () => {
                          if (!panelKey) return;
                          if (panelOpen) {
                            setActiveAddonPanelKey(null);
                            return;
                          }
                          if (isSplitBrowserOpen) closeSplitBrowser();
                          if (customizationSession?.panelOpen) {
                            setAppCustomizationPanelOpen(customizationSession.extensionId, false);
                          }
                          setActiveAddonPanelKey(panelKey);
                        };
                        return (
                          <ExtensionSlotBoundary
                            key={`addon-toolbar:${entry.extensionId}:${entry.id}`}
                            extensionId={entry.extensionId}
                            kind="app-toolbar"
                          >
                            <Button
                              type="button"
                              size="xs"
                              variant={panelOpen ? "secondary" : "ghost"}
                              aria-pressed={panelOpen}
                              onClick={togglePanel}
                            >
                              {entry.label ??
                                entry.render({
                                  baseAppId: activeCanvasExtensionId ?? null,
                                  workspaceModeId: workspaceMode,
                                  panelOpen,
                                  togglePanel,
                                })}
                            </Button>
                          </ExtensionSlotBoundary>
                        );
                      })
                    : null
                }
                browserOpen={isSplitBrowserOpen}
                onCloseBrowser={closeSplitBrowser}
                onToggleBrowser={() => {
                  setActiveAddonPanelKey(null);
                  if (customizationSession?.panelOpen) {
                    setAppCustomizationPanelOpen(customizationSession.extensionId, false);
                  }
                  if (isSplitBrowserOpen) {
                    closeSplitBrowser();
                    return;
                  }
                  const existingTab =
                    workspaceTabs.find((tab) => tab.kind === "browser" && !tab.sleeping) ??
                    workspaceTabs.find((tab) => tab.kind === "browser");
                  const targetTab = existingTab ?? openBrowserTab({ activate: false });
                  openBrowserTabInSplit(targetTab.id);
                }}
              />
            ) : null}
          </div>
          {showCustomizationPanel && customizationSession ? (
            <ResizableRightPanel
              storageKey="sandbox:customize-chat-width:v1"
              defaultWidth={440}
              ariaLabel={gt`Resize chat panel`}
            >
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Close chat panel`}
                className="absolute right-2.5 top-2 z-20"
                onClick={() =>
                  setAppCustomizationPanelOpen(customizationSession.extensionId, false)
                }
              >
                <XIcon className="size-3.5" />
              </Button>
              <div className="min-h-0 flex-1 overflow-hidden">
                <ChatView
                  environmentId={customizationSession.environmentId as EnvironmentId}
                  threadId={customizationSession.threadId as ThreadId}
                  routeKind="server"
                />
              </div>
            </ResizableRightPanel>
          ) : null}
          {showAddonPanel && activeAddonRightPanelSlot ? (
            <ResizableRightPanel
              storageKey={`sandbox:addon-panel-width:${activeAddonRightPanelSlot.extensionId}:v1`}
              defaultWidth={320}
              ariaLabel={activeAddonRightPanelSlot.label ?? gt`Extension panel`}
            >
              <ExtensionSlotBoundary
                key={`addon-panel:${activeAddonRightPanelSlot.extensionId}:${activeAddonRightPanelSlot.id}`}
                extensionId={activeAddonRightPanelSlot.extensionId}
                kind="right-panel"
              >
                {activeAddonRightPanelSlot.render({
                  baseAppId: activeCanvasExtensionId ?? null,
                  workspaceModeId: workspaceMode,
                  onClose: () => setActiveAddonPanelKey(null),
                })}
              </ExtensionSlotBoundary>
            </ResizableRightPanel>
          ) : null}
        </SidebarInset>
      );
    }
    const pendingExtension = installed.find(
      (ext) =>
        ext.enabled &&
        ext.manifest.slots.some(
          (slot) => slot.kind === "workspace-mode" && slot.id === workspaceMode,
        ),
    );
    if (pendingExtension) {
      const activationError = activationErrors[pendingExtension.manifest.id];
      return (
        <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            {activationError ? (
              <>
                <p className="text-sm font-medium text-foreground">
                  <T>
                    Could not start <Var>{pendingExtension.manifest.name}</Var>
                  </T>
                </p>
                <p className="max-w-md font-mono text-xs text-muted-foreground">
                  {activationError}
                </p>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                <T>Loading workspace...</T>
              </p>
            )}
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setWorkspaceMode("code")}>
                <T>Back to Home</T>
              </Button>
              {activationError ? (
                <Button size="sm" onClick={() => void router.navigate({ to: "/discover" })}>
                  <T>Open Discover</T>
                </Button>
              ) : null}
            </div>
          </div>
        </SidebarInset>
      );
    }
  }

  if (homeViewMode === "sandbox-home") {
    return <SandboxHome />;
  }

  return <IndexDraftLanding />;
}

function IndexDraftLanding() {
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const primary = usePrimaryEnvironment();
  const primaryHasSnapshot = useEnvironmentShellHasSnapshot(primary?.environmentId ?? null);
  const connected = useConnectedEnvironmentIds();
  const handleNewThread = useNewThreadHandler();
  const router = useRouter();
  // Read at effect time; this page can stay mounted while the router is already navigating away.
  const isStillOnIndex = useEffectEvent(() => router.state.location.pathname === "/");
  const startedAttemptRef = useRef<number | null>(null);
  const [startState, setStartState] = useState({ failed: false, retryRequest: 0 });

  // A linked machine's cache can beat primary discovery. Bound the wait in case
  // discovery fails before the primary even has a connection state.
  const [deadline] = useState(() => deadlineAfter(PRIMARY_STARTUP_TIMEOUT_MS));
  const phase = primary?.connection.phase ?? "available";
  const starting = phase === "available" || phase === "connecting";
  const waitingForPrimary =
    !bootstrapped &&
    !primaryHasSnapshot &&
    (starting || phase === "connected") &&
    expectsPrimaryEnvironment();
  const timedOut = useDeadlinePassed(waitingForPrimary ? deadline : null);

  const homeProject = pickHomeProject({
    projects,
    threads,
    connectedEnvironmentIds: connected,
    primary,
  });
  const mostRecentProject = waitingForPrimary && !timedOut ? null : homeProject;
  const attempt = startState.retryRequest;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts a draft thread in the most recent project and navigates to it while still on the index
  useEffect(() => {
    // Starting a draft after the user has left would replace the page they picked.
    if (mostRecentProject === null || startedAttemptRef.current === attempt || !isStillOnIndex()) {
      return;
    }
    const projectRef = scopeProjectRef(mostRecentProject.environmentId, mostRecentProject.id);
    if (readProject(projectRef) === null) {
      return;
    }
    startedAttemptRef.current = attempt;
    void handleNewThread(readNewThreadProjectRef(projectRef), { replace: true })
      .then((opened) => {
        if (opened === null) {
          setStartState((state) => ({ ...state, retryRequest: state.retryRequest + 1 }));
        }
      })
      .catch(() => {
        setStartState((state) => ({ ...state, failed: true }));
      });
  }, [attempt, handleNewThread, mostRecentProject]);

  if (mostRecentProject !== null) {
    return startState.failed ? (
      <DraftStartError
        onRetry={() => {
          setStartState((state) => ({
            failed: false,
            retryRequest: state.retryRequest + 1,
          }));
        }}
      />
    ) : null;
  }
  // A pending environment cannot prove the workspace is empty.
  return bootstrapped ? <NoProjectsHero /> : null;
}

function DraftStartError({ onRetry }: { readonly onRetry: () => void }) {
  const gt = useGT();
  const contentArea = workspaceAreaProps("home", 1, gt({ context: "the home screen" })`Home`);
  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      {isElectron ? <WorkspacePageHeader electron /> : null}
      <Empty className="flex-1">
        <EmptyHeader className="max-w-md">
          <EmptyTitle>
            <T>Couldn’t start a new thread</T>
          </EmptyTitle>
          <EmptyDescription>
            <T>The project is still available. Try opening the draft again.</T>
          </EmptyDescription>
          <div className="mt-5 flex justify-center">
            <Button size="sm" onClick={onRetry}>
              <RefreshIcon size="md" />
              <T>Try again</T>
            </Button>
          </div>
        </EmptyHeader>
      </Empty>
    </SidebarInset>
  );
}

export const Route = createFileRoute("/_chat/")({
  component: ChatIndexRouteView,
});
