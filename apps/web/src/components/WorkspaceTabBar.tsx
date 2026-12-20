import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useLocation, useRouter } from "@tanstack/react-router";
import { T, useGT } from "gt-react";
import {
  CompassIcon,
  ExternalLinkIcon,
  GlobeIcon,
  HomeIcon,
  LayoutGridIcon,
  MessageSquareIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { useEffect } from "react";

import { isElectron } from "../env";
import {
  isWorkspaceModeEnabled,
  openStandaloneAppWindow,
  setWorkspaceMode,
  useExtensionsRegistryState,
  useWorkspaceMode,
} from "../extensions/extensionRuntime";
import { useStartGeneralChat } from "../hooks/useStartGeneralChat";
import { cn } from "../lib/utils";
import { useSpacesStore } from "../spacesStore";
import { useThreadShell } from "../state/entities";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import { DevServersStatusPill } from "./DevServersStatusPill";
import { closeWorkspaceBrowserPreviewTabs } from "./WorkspaceBrowserTabView";
import {
  activateWorkspaceTab,
  clearPendingSpaceSwitch,
  closeWorkspaceTab,
  getPendingSpaceSwitch,
  upsertAndActivateWorkspaceTab,
  useWorkspaceTabsStore,
  type WorkspaceTab,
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

function TabIcon({ kind }: { readonly kind: WorkspaceTab["kind"] }) {
  if (kind === "home") return <HomeIcon className="size-3.5 shrink-0" />;
  if (kind === "app") return <LayoutGridIcon className="size-3.5 shrink-0" />;
  if (kind === "page") return <CompassIcon className="size-3.5 shrink-0" />;
  if (kind === "browser") return <GlobeIcon className="size-3.5 shrink-0" />;
  return <MessageSquareIcon className="size-3.5 shrink-0" />;
}

export function WorkspaceTabBar() {
  const gt = useGT();
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });
  const workspaceMode = useWorkspaceMode();
  const { installed } = useExtensionsRegistryState();
  const startGeneralChat = useStartGeneralChat();
  const tabs = useWorkspaceTabsStore((state) => state.tabs);
  const activeTabId = useWorkspaceTabsStore((state) => state.activeTabId);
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Syncs the active route and workspace mode into the top WorkspaceTabBar store.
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

  const handleSelectTab = (tab: WorkspaceTab) => {
    clearPendingSpaceSwitch();
    activateWorkspaceTab(tab.id);
    setWorkspaceMode(tab.workspaceMode);
    if (pathname !== tab.route) {
      void router.navigate({ to: tab.route });
    }
  };

  const handleCloseTab = (tabId: string) => {
    const closingTab = tabs.find((tab) => tab.id === tabId);
    const fallback = closeWorkspaceTab(tabId);
    if (
      closingTab &&
      !closingTab.pinned &&
      closingTab.kind === "browser" &&
      closingTab.previewTabId
    ) {
      closeWorkspaceBrowserPreviewTabs([closingTab.previewTabId]);
    }
    if (fallback) {
      handleSelectTab(fallback);
    }
  };

  return (
    <div
      data-slot="workspace-tab-bar"
      className={cn(
        "flex h-9 shrink-0 items-center gap-1 border-b border-border/60 bg-background/85 pr-2 select-none",
        isElectron && "drag-region",
        isElectron && "wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto px-1.5 [-webkit-app-region:no-drag] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              className={cn(
                "group flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs transition-colors",
                isActive
                  ? "bg-accent text-foreground shadow-2xs"
                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
              )}
            >
              <button
                type="button"
                onClick={() => handleSelectTab(tab)}
                className="flex max-w-44 cursor-pointer items-center gap-1.5 truncate text-left"
              >
                <TabIcon kind={tab.kind} />
                <span className="truncate">{tab.title}</span>
              </button>
              {tab.kind === "app" && tab.extensionId ? (
                <button
                  type="button"
                  aria-label={gt`Open in App Window`}
                  onClick={() => openStandaloneAppWindow(tab.extensionId!, tab.title)}
                  className="hidden cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-background/60 hover:text-foreground group-hover:inline-flex"
                >
                  <ExternalLinkIcon className="size-3" />
                </button>
              ) : null}
              {!tab.pinned ? (
                <button
                  type="button"
                  aria-label={gt`Close tab`}
                  onClick={() => handleCloseTab(tab.id)}
                  className={cn(
                    "cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-background/60 hover:text-foreground",
                    isActive ? "inline-flex" : "hidden group-hover:inline-flex",
                  )}
                >
                  <XIcon className="size-3" />
                </button>
              ) : null}
            </div>
          );
        })}
        <button
          type="button"
          aria-label={gt`New Chat`}
          onClick={() => void startGeneralChat()}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
        >
          <PlusIcon className="size-3.5" />
          <span className="sr-only">
            <T>New Chat</T>
          </span>
        </button>
      </div>
      <div className="ml-auto flex shrink-0 items-center pl-2 [-webkit-app-region:no-drag]">
        <DevServersStatusPill />
      </div>
    </div>
  );
}
