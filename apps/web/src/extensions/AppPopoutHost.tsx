import { useRouter } from "@tanstack/react-router";
import { T } from "gt-react";
import { useEffect } from "react";
import { createPortal } from "react-dom";

import { Button } from "../components/ui/button";
import { PortalContainerContext } from "../components/ui/portal-container";
import { SharedTooltipProvider } from "../components/ui/shared-tooltip";
import { isElectron } from "../env";
import { OwnerWindowContext } from "../lib/ownerWindow";
import {
  type AppPopout,
  closeAllAppPopouts,
  closeAppPopout,
  setAppPopoutTitle,
  useAppPopoutStore,
} from "./appPopoutStore";
import { setWorkspaceMode, useExtensionsRegistryState } from "./extensionRuntime";
import { ExtensionSlot } from "./ExtensionSlot";

function AppPopoutWindow(props: { readonly popout: AppPopout }) {
  const { popout } = props;
  const router = useRouter();
  const { installed } = useExtensionsRegistryState();
  const targetExt = installed.find((ext) => ext.manifest.id === popout.extensionId && ext.enabled);
  const canvasSlot =
    targetExt?.manifest.slots.find((slot) => slot.kind === "main-canvas") ??
    targetExt?.manifest.slots.find((slot) => slot.kind === "workspace-mode");
  const title = targetExt?.manifest.name ?? popout.title;
  const isMacDesktop = isElectron && window.desktopBridge?.getClientPlatform?.() === "darwin";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Syncs the native pop-out window title with the mini-app name.
  useEffect(() => {
    setAppPopoutTitle(popout.extensionId, title);
  }, [popout.extensionId, title]);

  return createPortal(
    <OwnerWindowContext value={popout.window}>
      <PortalContainerContext value={popout.popups}>
        <SharedTooltipProvider>
          <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground">
            <div
              className={`flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/85 pr-3 [-webkit-app-region:drag] ${isMacDesktop ? "pl-20" : "pl-3"}`}
            >
              <span className="truncate text-xs font-medium text-muted-foreground">{title}</span>
              <div className="flex items-center gap-1.5 [-webkit-app-region:no-drag]">
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    if (canvasSlot) {
                      setWorkspaceMode(canvasSlot.id);
                    }
                    void router.navigate({ to: "/" });
                    closeAppPopout(popout.extensionId);
                    void window.desktopBridge?.revealWindow().catch(() => undefined);
                  }}
                >
                  <T>Open in Sandbox</T>
                </Button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              {targetExt && canvasSlot ? (
                <ExtensionSlot kind="main-canvas" slotId={canvasSlot.id} />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-sm text-muted-foreground">
                    <T>This app is not installed or enabled in Sandbox.</T>
                  </p>
                  <Button size="sm" onClick={() => closeAppPopout(popout.extensionId)}>
                    <T>Close</T>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </SharedTooltipProvider>
      </PortalContainerContext>
    </OwnerWindowContext>,
    popout.content,
  );
}

/** Hosts all popped-out mini-app windows via React Portals into lightweight `about:blank` windows. */
export function AppPopoutHost() {
  const popouts = useAppPopoutStore((state) => state.popouts);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Closes child app popout windows when the host unmounts.
  useEffect(() => closeAllAppPopouts, []);

  return (
    <>
      {popouts.map((popout) => (
        <AppPopoutWindow key={popout.name} popout={popout} />
      ))}
    </>
  );
}
