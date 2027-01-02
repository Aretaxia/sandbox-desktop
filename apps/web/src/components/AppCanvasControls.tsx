import type { InstalledExtension } from "@t3tools/contracts/extensions";
import {
  AppWindowIcon,
  ExternalLinkIcon,
  HomeIcon,
  PanelRightIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { T, useGT } from "gt-react";
import { type ReactNode } from "react";

import { isElectron } from "../env";
import {
  openAppSideChat,
  openStandaloneAppWindow,
  setAppCustomizationPanelOpen,
  setWorkspaceMode,
  useAppCustomization,
} from "../extensions/extensionRuntime";
import { useSyncExtensionToLinkedMachines } from "../extensions/useSyncExtensionToLinkedMachines";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { toastManager } from "./ui/toast";

export function AppCanvasControls({
  extension,
  appLabel,
  browserOpen,
  onToggleBrowser,
  onCloseBrowser,
  leadingControls,
}: {
  readonly extension: InstalledExtension | undefined;
  readonly appLabel: string;
  readonly browserOpen?: boolean;
  readonly onToggleBrowser?: () => void;
  readonly onCloseBrowser?: () => void;
  readonly leadingControls?: ReactNode;
}) {
  const gt = useGT();
  const customizationSession = useAppCustomization(extension?.manifest.id);
  const chatPanelOpen = Boolean(customizationSession?.panelOpen && !browserOpen);
  const toggleChatPanel = () => {
    if (!extension) return;
    if (chatPanelOpen) {
      setAppCustomizationPanelOpen(extension.manifest.id, false);
      return;
    }
    if (browserOpen) onCloseBrowser?.();
    openAppSideChat(extension.manifest.id, appLabel);
  };
  const { linkedTargets, syncingExtensionId, syncExtension } = useSyncExtensionToLinkedMachines();
  const isSyncing = extension !== undefined && syncingExtensionId === extension.manifest.id;
  const canAddToDock =
    isElectron &&
    window.desktopBridge?.getClientPlatform?.() === "darwin" &&
    typeof window.desktopBridge?.installAppDockLauncher === "function";

  const handleAddToDock = async () => {
    if (!extension || !window.desktopBridge?.installAppDockLauncher) return;
    const url = new URL(window.location.href);
    url.searchParams.set("app", extension.manifest.id);
    url.searchParams.set("standalone", "1");
    try {
      await window.desktopBridge.installAppDockLauncher({
        extensionId: extension.manifest.id,
        appName: appLabel,
        appUrl: url.toString(),
      });
      toastManager.add({
        type: "success",
        title: gt`Added to Applications`,
        description: gt`Created ${{ app: appLabel }}.app in ~/Applications. Drag it onto your Dock.`,
      });
    } catch (cause) {
      toastManager.add({
        type: "error",
        title: gt`Could not add to Dock`,
        description: cause instanceof Error ? cause.message : gt`Failed to create Dock launcher.`,
      });
    }
  };

  return (
    <div
      data-sandbox-app-controls=""
      className="pointer-events-none absolute right-3 top-3 z-20 flex items-center [-webkit-app-region:no-drag]"
    >
      <div className="pointer-events-auto flex h-8 items-center gap-0.5 rounded-full border border-border/75 bg-background/90 px-1.5 shadow-sm backdrop-blur-md">
        {leadingControls}
        {extension ? (
          <>
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant={chatPanelOpen ? "secondary" : "ghost"}
                  aria-label={
                    chatPanelOpen ? gt`Hide side chat` : gt`Customize ${{ app: appLabel }}`
                  }
                  aria-pressed={chatPanelOpen}
                  onClick={toggleChatPanel}
                />
              }
              label={chatPanelOpen ? gt`Hide side chat` : gt`Open side chat to use or customize`}
              side="bottom"
            >
              <SlidersHorizontalIcon className="size-3.5" />
              <T>Customize</T>
            </SharedTooltipTrigger>
            <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border/70" />
          </>
        ) : null}

        {extension && linkedTargets.length > 0 ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={isSyncing}
                aria-label={gt`Sync ${{ app: appLabel }} to linked machines`}
                onClick={() => void syncExtension(extension.manifest.id, appLabel)}
              />
            }
            label={gt`Sync ${{ app: appLabel }} to ${{ targets: linkedTargets.map((env) => env.label).join(", ") }}`}
            side="bottom"
          >
            <RefreshCwIcon className={`size-3.5 ${isSyncing ? "motion-safe:animate-spin" : ""}`} />
          </SharedTooltipTrigger>
        ) : null}

        {extension && canAddToDock ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Add ${{ app: appLabel }} to Dock`}
                onClick={() => void handleAddToDock()}
              />
            }
            label={gt`Add to Dock`}
            side="bottom"
          >
            <AppWindowIcon className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}

        {extension ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Open ${{ app: appLabel }} in window`}
                onClick={() => openStandaloneAppWindow(extension.manifest.id, appLabel)}
              />
            }
            label={gt`Open in window`}
            side="bottom"
          >
            <ExternalLinkIcon className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}

        {onToggleBrowser ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant={browserOpen ? "secondary" : "ghost"}
                aria-label={browserOpen ? gt`Hide browser pane` : gt`Open browser pane`}
                aria-pressed={browserOpen}
                onClick={onToggleBrowser}
              />
            }
            label={browserOpen ? gt`Hide browser` : gt`Open browser`}
            side="bottom"
          >
            <PanelRightIcon className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}

        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Back to Home`}
              onClick={() => setWorkspaceMode("code")}
            />
          }
          label={gt`Back to Home`}
          side="bottom"
        >
          <HomeIcon className="size-3.5" />
        </SharedTooltipTrigger>
      </div>
    </div>
  );
}
