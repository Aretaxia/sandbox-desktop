import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { InstalledExtension } from "@t3tools/contracts/extensions";
import { T, useGT } from "gt-react";
import {
  DownloadIcon,
  HistoryIcon,
  MessageSquareIcon,
  PlusIcon,
  RotateCcwIcon,
  SendIcon,
  XIcon,
} from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

import { useComposerDraftStore } from "../composerDraftStore";
import {
  customizeExtensionFromHost,
  listAgentModelsFromHost,
  rollbackExtensionFromHost,
  selectAppSideChatThread,
  startNewAppSideChat,
  useAppSideChatHistory,
  type AppCustomizationSession,
  type SandboxAgentModelOption,
} from "../extensions/extensionRuntime";
import { readThreadShells } from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";
import ChatView from "./ChatView";
import { Button } from "./ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./ui/menu";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { toastManager } from "./ui/toast";

function getStarterPrompts(extensionId: string, appLabel: string): ReadonlyArray<string> {
  if (extensionId.includes("freewrite")) {
    return [
      "Add a subtle 500-word goal progress bar at the bottom",
      "Give the writing page a warmer sepia paper feel",
      "Reflect on my current draft and suggest 2 sharper angles",
    ];
  }
  if (extensionId === "sandbox.design") {
    return [
      "Add a wireframe outline toggle button to the LiveUI toolbar",
      "Add a quick padding & spacing preset bar to the inspector",
      "Add a contrast check badge for the selected text element",
    ];
  }
  if (extensionId.includes("designer")) {
    return [
      "Add a clean 3-column grid overlay toggle to the canvas",
      "Create a minimalist dark poster layout on the canvas",
      "Add quick preset aspect ratios for X and slides",
    ];
  }
  return [
    `Refine the layout and spacing of ${appLabel}`,
    `Add a keyboard shortcut cheatsheet to ${appLabel}`,
    `Help me work with my current item in ${appLabel}`,
  ];
}

function pickInitialModelOption(
  options: ReadonlyArray<SandboxAgentModelOption>,
  primaryEnvironmentId: EnvironmentId | null,
): SandboxAgentModelOption | null {
  if (options.length === 0) return null;
  const draftStore = useComposerDraftStore.getState();
  const stickySelection =
    draftStore.stickyActiveProvider !== null
      ? (draftStore.stickyModelSelectionByProvider[draftStore.stickyActiveProvider] ?? null)
      : null;

  if (stickySelection) {
    const exactSticky = options.find(
      (opt) => opt.instanceId === stickySelection.instanceId && opt.model === stickySelection.model,
    );
    if (exactSticky) return exactSticky;
    const sameProviderSticky = options.find((opt) => opt.instanceId === stickySelection.instanceId);
    if (sameProviderSticky) return sameProviderSticky;
  }

  if (primaryEnvironmentId) {
    const recentSelection =
      readThreadShells()
        .filter(
          (shell) =>
            shell.environmentId === primaryEnvironmentId &&
            shell.archivedAt === null &&
            shell.modelSelection !== null,
        )
        .toSorted((a, b) =>
          (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt),
        )[0]?.modelSelection ?? null;
    if (recentSelection) {
      const exactRecent = options.find(
        (opt) =>
          opt.instanceId === recentSelection.instanceId && opt.model === recentSelection.model,
      );
      if (exactRecent) return exactRecent;
      const sameProviderRecent = options.find(
        (opt) => opt.instanceId === recentSelection.instanceId,
      );
      if (sameProviderRecent) return sameProviderRecent;
    }
  }

  return options.find((opt) => opt.isDefault) ?? options[0] ?? null;
}

export function AppSideChatPanel({
  extension,
  session,
  onClose,
}: {
  readonly extension: InstalledExtension | undefined;
  readonly session: AppCustomizationSession;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const [draftText, setDraftText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [models, setModels] = useState<ReadonlyArray<SandboxAgentModelOption>>([]);
  const [selectedModelKey, setSelectedModelKey] = useState<string>("");
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const history = useAppSideChatHistory(session.extensionId);
  const exportSourceCmd = useAtomCommand(serverEnvironment.exportExtensionSource, {
    reportFailure: false,
  });

  const handleExportCustomVersion = async () => {
    if (!extension || !primaryEnvironmentId) return;
    const exported = await exportSourceCmd({
      environmentId: primaryEnvironmentId,
      input: { id: extension.manifest.id },
    });
    if (exported._tag !== "Success" || exported.value.files.length === 0) {
      toastManager.add({
        type: "error",
        title: gt`Could not export ${{ app: session.appLabel }}`,
        description: gt`No editable source files were found to export.`,
      });
      return;
    }
    const bundle = {
      schemaVersion: 1,
      id: extension.manifest.id,
      name: extension.manifest.name,
      version: extension.manifest.version,
      exportedAt: new Date().toISOString(),
      files: exported.value.files,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${extension.manifest.id}-v${extension.manifest.version}.sandbox-app.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toastManager.add({
      type: "success",
      title: gt`Exported ${{ app: session.appLabel }}`,
      description: gt`Saved ${{ count: String(exported.value.files.length) }} source files.`,
    });
  };

  const hasLiveThread = Boolean(session.environmentId && session.threadId);
  const starterPrompts = getStarterPrompts(session.extensionId, session.appLabel);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads available models once for the pre-thread side chat composer
  useEffect(() => {
    if (hasLiveThread) return;
    let cancelled = false;
    void listAgentModelsFromHost()
      .then((loaded) => {
        if (cancelled) return;
        setModels(loaded);
        const initial = pickInitialModelOption(loaded, primaryEnvironmentId);
        if (initial) {
          setSelectedModelKey(`${initial.instanceId}::${initial.model}`);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hasLiveThread, primaryEnvironmentId]);

  const selectedModel =
    models.find((opt) => `${opt.instanceId}::${opt.model}` === selectedModelKey) ?? null;

  const handleRevert = async () => {
    if (reverting) return;
    setReverting(true);
    try {
      await rollbackExtensionFromHost(session.extensionId);
    } catch (cause) {
      toastManager.add({
        type: "error",
        title: gt`Could not revert`,
        description: cause instanceof Error ? cause.message : gt`No restore point available yet.`,
      });
    } finally {
      setReverting(false);
    }
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await customizeExtensionFromHost({
        extensionId: session.extensionId,
        appLabel: session.appLabel,
        request: trimmed,
        prompt: trimmed,
        ...(selectedModel
          ? {
              modelSelection: {
                instanceId: selectedModel.instanceId,
                model: selectedModel.model,
              },
            }
          : {}),
      });
      setDraftText("");
    } catch (cause) {
      toastManager.add({
        type: "error",
        title: gt`Could not start side chat`,
        description: cause instanceof Error ? cause.message : gt`Please try again.`,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendMessage(draftText);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendMessage(draftText);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/95 px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate text-xs font-medium text-foreground">{session.appLabel}</span>
          {extension ? (
            <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 font-mono text-3xs text-muted-foreground">
              v{extension.manifest.version}
            </span>
          ) : (
            <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
              <T>Side chat</T>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {history.length > 0 ? (
            <Menu>
              <SharedTooltipTrigger
                label={gt`${{ app: session.appLabel }} chat history`}
                side="bottom"
                render={
                  <MenuTrigger
                    render={
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt`${{ app: session.appLabel }} chat history`}
                      >
                        <HistoryIcon className="size-3.5" />
                      </Button>
                    }
                  />
                }
              />
              <MenuPopup align="end" className="w-64">
                {history.map((item) => {
                  const isCurrent =
                    item.environmentId === session.environmentId &&
                    item.threadId === session.threadId;
                  return (
                    <MenuItem
                      key={`${item.environmentId}:${item.threadId}`}
                      onClick={() =>
                        selectAppSideChatThread(session.extensionId, session.appLabel, item)
                      }
                    >
                      <span
                        className={
                          isCurrent
                            ? "min-w-0 flex-1 truncate text-xs font-medium text-foreground"
                            : "min-w-0 flex-1 truncate text-xs"
                        }
                      >
                        {item.title}
                      </span>
                    </MenuItem>
                  );
                })}
              </MenuPopup>
            </Menu>
          ) : null}
          {hasLiveThread ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`New ${{ app: session.appLabel }} side chat`}
                  onClick={() => startNewAppSideChat(session.extensionId, session.appLabel)}
                />
              }
              label={gt`New side chat`}
              side="bottom"
            >
              <PlusIcon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          {extension ? (
            <Menu>
              <SharedTooltipTrigger
                label={gt`Revert or merge customizations`}
                side="bottom"
                render={
                  <MenuTrigger
                    render={
                      <Button type="button" size="xs" variant="ghost" disabled={reverting}>
                        <RotateCcwIcon className="size-3" />
                        <span>{reverting ? <T>Restoring…</T> : <T>Revert</T>}</span>
                      </Button>
                    }
                  />
                }
              />
              <MenuPopup align="end" className="w-60">
                <MenuItem onClick={() => void handleRevert()}>
                  <RotateCcwIcon className="size-3.5" />
                  <span>
                    <T>Undo last change</T>
                  </span>
                </MenuItem>
                <MenuItem
                  onClick={() =>
                    void sendMessage(
                      `Check if there are any backed-up customization files in .sandbox-user-backup/ for ${session.appLabel} and cleanly merge my previous customizations onto the latest version.`,
                    )
                  }
                >
                  <HistoryIcon className="size-3.5" />
                  <span>
                    <T>Re-apply after update</T>
                  </span>
                </MenuItem>
                <MenuItem onClick={() => void handleExportCustomVersion()}>
                  <DownloadIcon className="size-3.5" />
                  <span>
                    <T>Export my version</T>
                  </span>
                </MenuItem>
              </MenuPopup>
            </Menu>
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Close side chat`}
                onClick={onClose}
              />
            }
            label={gt`Close side chat`}
            side="bottom"
          >
            <XIcon className="size-3.5" />
          </SharedTooltipTrigger>
        </div>
      </div>

      {hasLiveThread ? (
        <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
          <ChatView
            environmentId={session.environmentId as EnvironmentId}
            threadId={session.threadId as ThreadId}
            routeKind="server"
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
          <div className="flex flex-1 flex-col justify-center gap-4 overflow-y-auto px-5 py-6">
            <div className="flex flex-col gap-1.5">
              <div className="text-sm font-medium text-foreground">
                {gt`Work with or customize ${{ app: session.appLabel }}`}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                <T>
                  Ask the agent to use this app with you, or describe a UI, color, or feature change
                  to hot-reload live right beside this chat.
                </T>
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setDraftText(prompt);
                    textareaRef.current?.focus();
                  }}
                  className="cursor-pointer rounded-lg border border-border/60 bg-card/50 px-3 py-2 text-left text-xs text-foreground/90 transition-colors hover:border-border hover:bg-accent/50 disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="shrink-0 border-t border-border/60 bg-background/95 p-3"
          >
            <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card/60 p-2.5 focus-within:border-ring/60">
              <textarea
                ref={textareaRef}
                rows={3}
                value={draftText}
                onChange={(event) => setDraftText(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={gt`Ask to use or customize ${{ app: session.appLabel }}…`}
                aria-label={gt`Side chat message`}
                disabled={submitting}
                className="w-full resize-none bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
              />
              <div className="flex items-center justify-between gap-2">
                {models.length > 0 ? (
                  <select
                    aria-label={gt`Model`}
                    value={selectedModelKey}
                    onChange={(event) => setSelectedModelKey(event.target.value)}
                    disabled={submitting}
                    className="h-7 max-w-[210px] truncate rounded-md border border-border/60 bg-background px-2 text-2xs text-foreground outline-none focus:border-ring"
                  >
                    {models.map((opt) => (
                      <option
                        key={`${opt.instanceId}::${opt.model}`}
                        value={`${opt.instanceId}::${opt.model}`}
                      >
                        {opt.providerName} · {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span />
                )}
                <Button type="submit" size="xs" disabled={!draftText.trim() || submitting}>
                  <SendIcon className="size-3" />
                  <span>{submitting ? <T>Sending…</T> : <T>Send</T>}</span>
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
