import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useRef } from "react";

import { useThreadPreviewState } from "../previewStateStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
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

export function WorkspaceBrowserTabView({ tab }: { readonly tab: WorkspaceTab }) {
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const threadRef: ScopedThreadRef | null = primaryEnvironmentId
    ? { environmentId: primaryEnvironmentId, threadId: WORKSPACE_BROWSER_THREAD_ID }
    : null;

  if (!threadRef) {
    return null;
  }

  return <WorkspaceBrowserTabSurface tab={tab} threadRef={threadRef} />;
}

function WorkspaceBrowserTabSurface({
  tab,
  threadRef,
}: {
  readonly tab: WorkspaceTab;
  readonly threadRef: ScopedThreadRef;
}) {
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

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <PreviewView threadRef={threadRef} tabId={tab.previewTabId ?? null} visible />
    </div>
  );
}
