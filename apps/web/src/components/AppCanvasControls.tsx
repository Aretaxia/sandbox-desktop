import type { InstalledExtension } from "@t3tools/contracts/extensions";
import {
  AppWindowIcon,
  ExternalLinkIcon,
  HomeIcon,
  MessageSquareIcon,
  PanelRightIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SendIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { T, useGT } from "gt-react";
import { type FormEvent, type KeyboardEvent, type ReactNode, useState } from "react";

import { isElectron } from "../env";
import {
  customizeExtensionFromHost,
  openStandaloneAppWindow,
  rollbackExtensionFromHost,
  setAppCustomizationPanelOpen,
  setWorkspaceMode,
  useAppCustomization,
} from "../extensions/extensionRuntime";
import { useSyncExtensionToLinkedMachines } from "../extensions/useSyncExtensionToLinkedMachines";
import { Button } from "./ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";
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
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [requestText, setRequestText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const customizationSession = useAppCustomization(extension?.manifest.id);
  const chatPanelOpen = Boolean(customizationSession?.panelOpen && !browserOpen);
  const toggleChatPanel = () => {
    if (!extension || !customizationSession) return;
    if (chatPanelOpen) {
      setAppCustomizationPanelOpen(extension.manifest.id, false);
      return;
    }
    if (browserOpen) onCloseBrowser?.();
    setAppCustomizationPanelOpen(extension.manifest.id, true);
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

  const handleRevert = async () => {
    if (!extension || reverting) return;
    setReverting(true);
    setFeedback(null);
    try {
      await rollbackExtensionFromHost(extension.manifest.id);
      setFeedback(gt`Restored previous version.`);
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : gt`No restore point available yet.`);
    } finally {
      setReverting(false);
    }
  };

  const submitCustomization = async () => {
    const trimmed = requestText.trim();
    if (!extension || !trimmed || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      if (browserOpen) onCloseBrowser?.();
      await customizeExtensionFromHost({
        extensionId: extension.manifest.id,
        appLabel,
        request: trimmed,
        prompt: `${trimmed}\n\n(Customize "${extension.manifest.name}" / ${extension.manifest.id} using sandbox_app_read and sandbox_app_edit with targeted edits. sandbox_app_edit saves a restore point, rebuilds, and hot-reloads automatically.)`,
      });
      setRequestText("");
      setPopoverOpen(false);
    } catch (cause) {
      setFeedback(cause instanceof Error ? cause.message : gt`Could not start customization.`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitCustomization();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitCustomization();
    }
  };

  return (
    <div
      data-sandbox-app-controls=""
      className="pointer-events-none absolute right-3 top-3 z-20 flex items-center [-webkit-app-region:no-drag]"
    >
      <div className="pointer-events-auto flex items-center gap-0.5 rounded-full border border-border/75 bg-background/85 px-1.5 py-0.5 shadow-xs backdrop-blur-md">
        {leadingControls}
        {extension ? (
          <Popover
            open={popoverOpen}
            onOpenChange={(open) => {
              setPopoverOpen(open);
              if (!open) setFeedback(null);
            }}
          >
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={gt`Customize ${{ app: appLabel }}`}
                />
              }
            >
              <SlidersHorizontalIcon className="size-3.5" />
              <T>Customize</T>
            </PopoverTrigger>
            <PopoverPopup align="end" width="md" padding="compact">
              <form onSubmit={handleSubmit} className="flex flex-col gap-2">
                <div className="text-xs font-medium text-foreground">
                  {gt`Customize ${{ app: appLabel }}`}
                </div>
                <textarea
                  rows={3}
                  value={requestText}
                  onChange={(event) => setRequestText(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={gt`Describe what to add or change…`}
                  aria-label={gt`Customization request`}
                  className="w-full resize-none rounded-lg border border-border/80 bg-background px-2.5 py-2 text-base text-foreground outline-hidden placeholder:text-muted-foreground focus:border-border focus:ring-1 focus:ring-inset focus:ring-ring/60 sm:text-xs"
                />
                <p
                  role="status"
                  aria-live="polite"
                  className={feedback ? "text-2xs text-muted-foreground" : "sr-only"}
                >
                  {feedback ?? ""}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={reverting}
                      onClick={() => void handleRevert()}
                    >
                      <RotateCcwIcon className="size-3" />
                      {reverting ? <T>Restoring…</T> : <T>Revert last change</T>}
                    </Button>
                    {linkedTargets.length > 0 ? (
                      <SharedTooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            disabled={isSyncing}
                            onClick={() => void syncExtension(extension.manifest.id, appLabel)}
                          />
                        }
                        label={gt`Sync ${{ app: appLabel }} to ${{ targets: linkedTargets.map((env) => env.label).join(", ") }}`}
                        side="bottom"
                      >
                        <RefreshCwIcon
                          className={`size-3 ${isSyncing ? "motion-safe:animate-spin" : ""}`}
                        />
                        {isSyncing ? <T>Syncing…</T> : <T>Sync to linked</T>}
                      </SharedTooltipTrigger>
                    ) : null}
                    {customizationSession ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => {
                          toggleChatPanel();
                          setPopoverOpen(false);
                        }}
                      >
                        <MessageSquareIcon className="size-3" />
                        {chatPanelOpen ? <T>Hide chat</T> : <T>View in chat</T>}
                      </Button>
                    ) : null}
                  </div>
                  <Button type="submit" size="xs" disabled={!requestText.trim() || submitting}>
                    <SendIcon className="size-3" />
                    <T>Send</T>
                  </Button>
                </div>
              </form>
            </PopoverPopup>
          </Popover>
        ) : null}

        {extension && customizationSession ? (
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant={chatPanelOpen ? "secondary" : "ghost"}
                aria-label={chatPanelOpen ? gt`Hide agent chat` : gt`View in chat`}
                aria-pressed={chatPanelOpen}
                onClick={toggleChatPanel}
              />
            }
            label={chatPanelOpen ? gt`Hide chat` : gt`View in chat`}
            side="bottom"
          >
            <MessageSquareIcon className="size-3.5" />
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
