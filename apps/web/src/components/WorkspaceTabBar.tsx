import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useEffect } from "react";

import {
  isWorkspaceModeEnabled,
  useExtensionsRegistryState,
  useWorkspaceMode,
} from "../extensions/extensionRuntime";
import { useSpacesStore } from "../spacesStore";
import { useThreadShell } from "../state/entities";
import { closeWorkspaceBrowserPreviewTabs } from "./WorkspaceBrowserTabView";
import {
  clearPendingSpaceSwitch,
  getPendingSpaceSwitch,
  sleepIdleBrowserTabs,
  upsertAndActivateWorkspaceTab,
  useWorkspaceTabsStore,
} from "../workspaceTabsStore";

function resolvePageLabel(pathname: string, gt: ReturnType<typeof useGT>): string | null {
  if (pathname === "/discover") return gt`Discover`;
  if (pathname === "/settings") return gt`Settings`;
  if (pathname === "/workflows") return gt`Workflows`;
  if (pathname === "/issues") return gt`Issues`;
  if (pathname === "/pull-requests") return gt`Pull Requests`;
  if (pathname === "/usage") return gt`Usage`;
  return null;
}

export function WorkspaceTabBar() {
  const gt = useGT();
  const pathname = useLocation({ select: (location) => location.pathname });
  const workspaceMode = useWorkspaceMode();
  const { installed } = useExtensionsRegistryState();
  const activeSpaceId = useSpacesStore((state) => state.activeSpaceId);

  const matchingSlot = installed
    .filter((ext) => ext.enabled)
    .flatMap((ext) =>
      ext.manifest.slots
        .filter((slot) => slot.kind === "workspace-mode" && slot.id === workspaceMode)
        .map((slot) => ({ ext, slot })),
    )[0];

  const threadMatch = pathname.match(/^\/([^/]+)\/([^/]+)$/);
  const activeThreadRef = threadMatch
    ? {
        environmentId: EnvironmentId.make(threadMatch[1]!),
        threadId: ThreadId.make(threadMatch[2]!),
      }
    : null;
  const activeThreadTitle = useThreadShell(activeThreadRef)?.title;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Periodically sleeps idle background browser tabs to reclaim webview memory.
  useEffect(() => {
    const interval = window.setInterval(
      () => {
        const sleptPreviewTabIds = sleepIdleBrowserTabs();
        if (sleptPreviewTabIds.length > 0) {
          closeWorkspaceBrowserPreviewTabs(sleptPreviewTabIds);
        }
      },
      5 * 60 * 1000,
    );
    return () => window.clearInterval(interval);
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Syncs the active route and workspace mode into the workspace tabs store.
  useEffect(() => {
    const pending = getPendingSpaceSwitch();
    if (pending !== null) {
      if (
        pending.spaceId !== activeSpaceId ||
        (pending.workspaceMode !== "code" && !isWorkspaceModeEnabled(pending.workspaceMode)) ||
        (pathname === pending.route && workspaceMode === pending.workspaceMode)
      ) {
        clearPendingSpaceSwitch();
      } else {
        return;
      }
    }

    if (pathname === "/" && workspaceMode === "code") {
      const currentState = useWorkspaceTabsStore.getState();
      const currentActive = currentState.tabs.find((tab) => tab.id === currentState.activeTabId);
      if (currentActive?.kind === "browser") {
        return;
      }
      upsertAndActivateWorkspaceTab({
        id: "home",
        kind: "home",
        title: gt`Home`,
        route: "/",
        workspaceMode: "code",
        pinned: true,
      });
      return;
    }

    if (pathname === "/" && workspaceMode !== "code") {
      const appLabel = matchingSlot?.slot.label ?? matchingSlot?.ext.manifest.name ?? workspaceMode;
      upsertAndActivateWorkspaceTab({
        id: `app:${workspaceMode}`,
        kind: "app",
        title: appLabel,
        route: "/",
        workspaceMode,
        ...(matchingSlot ? { extensionId: matchingSlot.ext.manifest.id } : {}),
      });
      return;
    }

    const pageLabel = resolvePageLabel(pathname, gt);
    if (pageLabel) {
      upsertAndActivateWorkspaceTab({
        id: `page:${pathname}`,
        kind: "page",
        title: pageLabel,
        route: pathname,
        workspaceMode: "code",
      });
      return;
    }

    upsertAndActivateWorkspaceTab({
      id: `chat:${pathname}`,
      kind: "chat",
      title: activeThreadTitle?.trim() || gt`Chat`,
      route: pathname,
      workspaceMode: "code",
    });
  }, [activeSpaceId, activeThreadTitle, gt, matchingSlot, pathname, workspaceMode]);

  // Arc-pure layout: tabs live in the sidebar ACTIVE layer, so this stays headless to sync active route/mode and sleep idle browser tabs.
  return null;
}
