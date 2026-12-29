import { workspaceAreaProps } from "../lib/workspaceFocus";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { deadlineAfter } from "@t3tools/client-runtime/clock";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { isElectron } from "../env";
import { NoProjectsHero } from "../components/NoProjectsHero";
import { sortScopedProjectsForSidebar } from "../components/Sidebar.logic";
import { Button } from "../components/ui/button";
import { HostedEmptyState } from "../components/HostedEmptyState";
import { SandboxHome } from "../components/home/SandboxHome";
import { AppCanvasControls } from "../components/AppCanvasControls";
import { AppCustomizationOverlay } from "../components/AppCustomizationOverlay";
import ChatView from "../components/ChatView";
import { WorkspaceBrowserTabView } from "../components/WorkspaceBrowserTabView";
import { useWorkspaceTabsStore, type WorkspaceTab } from "../workspaceTabsStore";
import { ExtensionSlot, useExtensionSlotEntries } from "../extensions/ExtensionSlot";
import { useStandaloneAppTarget } from "../extensions/standaloneApp";
import {
  setAppCustomizationPanelOpen,
  setWorkspaceMode,
  useAppCustomization,
  useExtensionsRegistryState,
  useWorkspaceMode,
} from "../extensions/extensionRuntime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { XIcon } from "lucide-react";
import { usePrimarySettings } from "../hooks/useSettings";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { SidebarInset } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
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
  const activeCanvasExtensionId =
    workspaceMode !== "code" ? mainCanvasSlots[0]?.extensionId : undefined;
  const customizationSession = useAppCustomization(activeCanvasExtensionId);
  const gt = useGT();
  const router = useRouter();
  const [appBrowserSplitOpen, setAppBrowserSplitOpen] = useState(false);
  const [chatPanelWidth, setChatPanelWidth] = useState(440);
  const workspaceTabs = useWorkspaceTabsStore((state) => state.tabs);
  const splitBrowserTab: WorkspaceTab = workspaceTabs.find(
    (tab) => tab.kind === "browser" && !tab.sleeping,
  ) ??
    workspaceTabs.find((tab) => tab.kind === "browser") ?? {
      id: "app-split-browser",
      kind: "browser",
      title: gt`Browser`,
      route: "/",
      workspaceMode: "code",
    };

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
                browserOpen={appBrowserSplitOpen && !customizationSession?.panelOpen}
                onToggleBrowser={() => {
                  if (customizationSession?.panelOpen) {
                    setAppCustomizationPanelOpen(customizationSession.extensionId, false);
                  }
                  setAppBrowserSplitOpen((open) => !open);
                }}
              />
            ) : null}
          </div>
          {customizationSession?.panelOpen ? (
            <div
              className="relative flex min-h-0 max-w-[55%] shrink-0 flex-col overflow-hidden border-l border-border/70 bg-background"
              style={{ width: chatPanelWidth }}
            >
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={gt`Resize chat panel`}
                className="absolute inset-y-0 left-0 z-20 w-1.5 cursor-col-resize hover:bg-primary/25"
                onPointerDown={(event) => {
                  event.preventDefault();
                  const startX = event.clientX;
                  const startWidth = chatPanelWidth;
                  const onMove = (moveEvent: PointerEvent) => {
                    const nextWidth = Math.min(
                      680,
                      Math.max(320, startWidth + (startX - moveEvent.clientX)),
                    );
                    setChatPanelWidth(nextWidth);
                  };
                  const onUp = () => {
                    window.removeEventListener("pointermove", onMove);
                    window.removeEventListener("pointerup", onUp);
                  };
                  window.addEventListener("pointermove", onMove);
                  window.addEventListener("pointerup", onUp);
                }}
              />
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
            </div>
          ) : appBrowserSplitOpen ? (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border/70">
              <WorkspaceBrowserTabView tab={splitBrowserTab} />
            </div>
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

  const recentProjects = sortScopedProjectsForSidebar(
    projects.filter((project) => project.archivedAt == null),
    threads,
    "updated_at",
  );
  // Keep the primary's cached projects usable while it connects. If every
  // machine is offline, preserve the existing recency order.
  const availableProject = recentProjects.find(
    (project) =>
      connected.includes(project.environmentId) ||
      (starting && project.environmentId === primary?.environmentId),
  );
  const mostRecentProject =
    waitingForPrimary && !timedOut ? null : (availableProject ?? recentProjects[0] ?? null);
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
    void handleNewThread(projectRef, { replace: true })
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
