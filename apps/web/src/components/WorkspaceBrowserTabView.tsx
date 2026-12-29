import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import {
  ArrowRightIcon,
  Maximize2Icon,
  PanelRightIcon,
  PinIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { useThreadPreviewState } from "../previewStateStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { getActiveSpace, pinWebAppToActiveSpace, useSpacesStore } from "../spacesStore";
import { usePrimaryEnvironmentId } from "../state/environments";
import { previewEnvironment } from "../state/preview";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { useAtomCommand } from "../state/use-atom-command";
import {
  setBrowserTabPreviewId,
  updateBrowserTabMetadata,
  type WorkspaceTab,
} from "../workspaceTabsStore";
import { openPreviewSession } from "./preview/openPreviewSession";
import { PreviewView } from "./preview/PreviewView";
import { resolveBrowserAddressInput, SiteFaviconBadge } from "./sidebar/SidebarAppVisuals";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { toastManager } from "./ui/toast";

export const WORKSPACE_BROWSER_THREAD_ID = ThreadId.make("workspace-browser");

export function closeWorkspaceBrowserPreviewTabs(previewTabIds: ReadonlyArray<string>): void {
  if (previewTabIds.length === 0) return;
  const environmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
  if (!environmentId) return;
  for (const tabId of previewTabIds) {
    void runAtomCommand(
      appAtomRegistry,
      previewEnvironment.close,
      {
        environmentId,
        input: {
          threadId: WORKSPACE_BROWSER_THREAD_ID,
          tabId,
        },
      },
      { label: "workspace browser preview close", reportFailure: false, reportDefect: false },
    ).catch(() => {});
  }
}

export function WorkspaceBrowserTabView({
  tab,
  mode = "full",
  onCompactToSplit,
  onExpandToFull,
  onCloseSplit,
}: {
  readonly tab: WorkspaceTab;
  readonly mode?: "full" | "split" | undefined;
  readonly onCompactToSplit?: (() => void) | undefined;
  readonly onExpandToFull?: (() => void) | undefined;
  readonly onCloseSplit?: (() => void) | undefined;
}) {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const threadRef: ScopedThreadRef | null = primaryEnvironmentId
    ? { environmentId: primaryEnvironmentId, threadId: WORKSPACE_BROWSER_THREAD_ID }
    : null;

  if (!threadRef) {
    return null;
  }

  return (
    <WorkspaceBrowserTabSurface
      tab={tab}
      threadRef={threadRef}
      mode={mode}
      onCompactToSplit={onCompactToSplit}
      onExpandToFull={onExpandToFull}
      onCloseSplit={onCloseSplit}
    />
  );
}

function NewBrowserTabStartView({
  onOpenUrl,
}: {
  readonly onOpenUrl: (url: string, title?: string) => void;
}) {
  const gt = useGT();
  const activeSpace = useSpacesStore(getActiveSpace);
  const [address, setAddress] = useState("");

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const resolved = resolveBrowserAddressInput(address);
    if (!resolved) return;
    onOpenUrl(resolved);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center bg-background p-6">
      <div className="flex w-full max-w-lg flex-col gap-5">
        <div className="flex flex-col gap-1 text-center">
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            <T>New Browser Tab</T>
          </h2>
          <p className="text-xs text-muted-foreground">
            <T>Enter a URL or search query to open a live tab inside Sandbox.</T>
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex h-10 items-center gap-2 rounded-xl border border-border/80 bg-card px-3 shadow-xs transition-colors focus-within:border-ring/60"
        >
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <input
            type="text"
            autoFocus
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder={gt`Search Google or enter a URL (e.g. linear.app)…`}
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/70"
          />
          <Button type="submit" size="xs" variant="secondary" disabled={!address.trim()}>
            <ArrowRightIcon className="size-3.5" />
          </Button>
        </form>

        {activeSpace.pinnedWebApps.length > 0 ? (
          <div className="flex flex-col gap-2">
            <div className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/75">
              <T>Pinned in this Space</T>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {activeSpace.pinnedWebApps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => onOpenUrl(app.url, app.title)}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border/60 bg-card/70 px-3 py-2 text-left transition-colors hover:border-border hover:bg-accent/50"
                >
                  <SiteFaviconBadge url={app.url} title={app.title} size="row" />
                  <span className="truncate text-xs font-medium text-foreground">{app.title}</span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function WorkspaceBrowserTabSurface({
  tab,
  threadRef,
  mode,
  onCompactToSplit,
  onExpandToFull,
  onCloseSplit,
}: {
  readonly tab: WorkspaceTab;
  readonly threadRef: ScopedThreadRef;
  readonly mode: "full" | "split";
  readonly onCompactToSplit?: (() => void) | undefined;
  readonly onExpandToFull?: (() => void) | undefined;
  readonly onCloseSplit?: (() => void) | undefined;
}) {
  const gt = useGT();
  const previewState = useThreadPreviewState(threadRef);
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const openedKeyRef = useRef<string | null>(null);
  const session = tab.previewTabId ? previewState.sessions[tab.previewTabId] : undefined;
  const hasSession = Boolean(session);
  const navStatus = session?.navStatus;
  const liveTitle =
    navStatus && "title" in navStatus && typeof navStatus.title === "string"
      ? navStatus.title.trim() || undefined
      : undefined;
  const liveUrl =
    navStatus && "url" in navStatus && typeof navStatus.url === "string"
      ? navStatus.url.trim() || undefined
      : undefined;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs live preview session title and URL back into the workspace tab bar
  useEffect(() => {
    if (!liveTitle && !liveUrl) return;
    const nextTitle = liveTitle && liveTitle !== tab.title ? liveTitle : undefined;
    const nextUrl = liveUrl && liveUrl !== tab.url ? liveUrl : undefined;
    if (!nextTitle && !nextUrl) return;
    updateBrowserTabMetadata(tab.id, {
      ...(nextTitle ? { title: nextTitle } : {}),
      ...(nextUrl ? { url: nextUrl } : {}),
    });
  }, [liveTitle, liveUrl, tab.id, tab.title, tab.url]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens a preview browser session once for an awake workspace browser tab URL
  useEffect(() => {
    if (!tab.url || tab.sleeping || hasSession) return;
    const key = `${threadRef.environmentId}:${tab.id}:${tab.url}`;
    if (openedKeyRef.current === key) return;
    openedKeyRef.current = key;
    void openPreviewSession({
      openPreview,
      threadRef,
      url: tab.url,
    }).then((result) => {
      if (result._tag === "Success") {
        setBrowserTabPreviewId(tab.id, result.value.tabId);
      } else {
        openedKeyRef.current = null;
      }
    });
  }, [hasSession, openPreview, tab.id, tab.sleeping, tab.url, threadRef]);

  const handlePinCurrentSite = () => {
    const targetUrl = liveUrl ?? tab.url;
    if (!targetUrl) return;
    const pinned = pinWebAppToActiveSpace({
      url: targetUrl,
      title: liveTitle ?? tab.title,
    });
    if (pinned) {
      toastManager.add({
        type: "success",
        title: gt`Pinned to dock`,
        description: pinned.title,
      });
    }
  };

  const handleOpenNewTabUrl = (url: string, title?: string) => {
    let fallbackTitle = title;
    if (!fallbackTitle) {
      try {
        fallbackTitle = new URL(url).hostname.replace(/^www\./i, "");
      } catch {
        fallbackTitle = url;
      }
    }
    updateBrowserTabMetadata(tab.id, { url, title: fallbackTitle });
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="drag-region flex h-[var(--workspace-topbar-height)] shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/95 px-2.5 wco:pr-(--workspace-native-controls-inset)">
        <div className="flex min-w-0 items-center gap-2">
          <SiteFaviconBadge url={liveUrl ?? tab.url} title={liveTitle ?? tab.title} size="row" />
          <span className="truncate text-xs font-medium text-foreground">
            {liveTitle ?? tab.title}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
          {(liveUrl ?? tab.url) ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Pin site to dock`}
                  onClick={handlePinCurrentSite}
                />
              }
              label={gt`Pin to dock`}
              side="bottom"
            >
              <PinIcon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          {mode === "full" && onCompactToSplit ? (
            <SharedTooltipTrigger
              render={<Button type="button" size="xs" variant="ghost" onClick={onCompactToSplit} />}
              label={gt`Move this tab into the right side pane`}
              side="bottom"
            >
              <PanelRightIcon className="size-3.5" />
              <T>Compact to Side</T>
            </SharedTooltipTrigger>
          ) : null}
          {mode === "split" && onExpandToFull ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Expand browser tab`}
                  onClick={onExpandToFull}
                />
              }
              label={gt`Expand full-width`}
              side="bottom"
            >
              <Maximize2Icon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          {mode === "split" && onCloseSplit ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Close split browser pane`}
                  onClick={onCloseSplit}
                />
              }
              label={gt`Close side pane`}
              side="bottom"
            >
              <XIcon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
        </div>
      </div>

      {!tab.url ? (
        <NewBrowserTabStartView onOpenUrl={handleOpenNewTabUrl} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <PreviewView threadRef={threadRef} tabId={tab.previewTabId ?? null} visible />
        </div>
      )}
    </div>
  );
}
