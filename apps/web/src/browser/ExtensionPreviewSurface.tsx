import { ThreadId } from "@t3tools/contracts";
import type { ComponentProps } from "react";

import { useThreadPreviewState } from "../previewStateStore";

import { BrowserSurfaceSlot } from "./BrowserSurfaceSlot";
import { useRendersServerTabNatively } from "./previewRuntime";
import { previewRuntimeTabId } from "./previewRuntimeTabId";
import { ServerBrowserSurface } from "./ServerBrowserSurface";

export type ExtensionPreviewSurfaceProps = ComponentProps<typeof ServerBrowserSurface>;

/** Uses the native desktop webview for plain extension previews when hosted locally; keeps streamed surface when overlays/handles require it. */
export function ExtensionPreviewSurface(props: ExtensionPreviewSurfaceProps) {
  const threadRef = {
    environmentId: props.environmentId,
    threadId: ThreadId.make(props.threadId),
  };
  const previewState = useThreadPreviewState(threadRef);
  const snapshot = previewState.sessions[props.tabId] ?? null;
  const nativeServerTab = useRendersServerTabNatively(props.environmentId, snapshot);
  const hasNativeBridge = typeof window !== "undefined" && Boolean(window.desktopBridge?.preview);
  const useNativeSurface =
    nativeServerTab && hasNativeBridge && !props.interceptPointer && !props.overlay && !props.ref;

  if (useNativeSurface) {
    const runtimeTabId = previewRuntimeTabId(threadRef, previewState.serverEpoch, props.tabId);
    return (
      <BrowserSurfaceSlot
        tabId={runtimeTabId}
        visible={props.visible}
        {...(props.className === undefined ? {} : { className: props.className })}
      />
    );
  }

  return <ServerBrowserSurface {...props} />;
}
