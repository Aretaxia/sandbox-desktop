import { ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useRef } from "react";

import { useThreadPreviewState } from "../previewStateStore";
import { usePrimaryEnvironmentId } from "../state/environments";
import { previewEnvironment } from "../state/preview";
import { useAtomCommand } from "../state/use-atom-command";
import { setBrowserTabPreviewId, type WorkspaceTab } from "../workspaceTabsStore";
import { openPreviewSession } from "./preview/openPreviewSession";
import { PreviewView } from "./preview/PreviewView";

const WORKSPACE_BROWSER_THREAD_ID = ThreadId.make("workspace-browser");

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
  const hasSession = tab.previewTabId ? Boolean(previewState.sessions[tab.previewTabId]) : false;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens a preview browser session once for a workspace browser tab URL
  useEffect(() => {
    if (!tab.url || hasSession) return;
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
  }, [hasSession, openPreview, tab.id, tab.url, threadRef]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <PreviewView threadRef={threadRef} tabId={tab.previewTabId ?? null} visible />
    </div>
  );
}
