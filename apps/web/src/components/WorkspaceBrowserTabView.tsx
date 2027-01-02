import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import type { MergedProjectDevServer } from "@t3tools/client-runtime/preview/dev-servers";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  isPreviewUrlNormalizationError,
  resolveAddressBarInput,
  resolveSearchUrlTemplate,
} from "@t3tools/shared/preview";
import { T, useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  LayersIcon,
  Loader2Icon,
  Maximize2Icon,
  PanelRightIcon,
  PinIcon,
  PinOffIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import {
  createContext,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { previewRuntimeTabId } from "../browser/previewRuntimeTabId";
import { getSearchEngineBrandLabel } from "../browser/searchEngineLabels";
import { isCommandPaletteOpen } from "../commandPaletteBus";
import {
  isWorkspaceModeEnabled,
  requestWorkspaceModeWithHandoff,
  useExtensionsRegistryState,
} from "../extensions/extensionRuntime";
import { getClientSettings, useClientSettings } from "../hooks/useSettings";
import { cn, isMacPlatform } from "../lib/utils";
import { isModelPickerOpen } from "../modelPickerVisibility";
import { previewNavStatus, useThreadPreviewState } from "../previewStateStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  deriveWebAppId,
  getActiveSpace,
  pinWebAppToActiveSpace,
  unpinWebAppFromActiveSpace,
  useSpacesStore,
} from "../spacesStore";
import { readProjects } from "../state/entities";
import { usePrimaryEnvironmentId } from "../state/environments";
import { previewEnvironment } from "../state/preview";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { useAtomCommand } from "../state/use-atom-command";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import {
  activateWorkspaceTab,
  closeWorkspaceTab,
  openBrowserTab,
  setBrowserTabPreviewId,
  updateBrowserTabMetadata,
  useWorkspaceTabsStore,
  type WorkspaceTab,
} from "../workspaceTabsStore";
import {
  DevServerSwitcherPopover,
  devServerStatusDotClass,
  devServerStatusLabel,
} from "./preview/DevServerSwitcherPopover";
import { openPreviewSession } from "./preview/openPreviewSession";
import { previewBridge } from "./preview/previewBridge";
import { PreviewView, type PreviewChromeRenderProps } from "./preview/PreviewView";
import { useProjectDevServers } from "./preview/useProjectDevServers";
import { resolveBrowserAddressInput, SiteFaviconBadge } from "./sidebar/SidebarAppVisuals";
import { Button } from "./ui/button";
import { RefreshIcon } from "./ui/refresh-icon";
import { ScrollArea } from "./ui/scroll-area";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { toastManager } from "./ui/toast";

export const WORKSPACE_BROWSER_THREAD_ID = ThreadId.make("workspace-browser");

const NOOP = () => {};

function isLocalPreviewUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
    const host = parsed.hostname.toLowerCase();
    return (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.endsWith(".local")
    );
  } catch {
    return false;
  }
}

function formatCompactAddress(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./i, "");
    if (!host) return trimmed;
    if (parsed.port) return `${host}:${parsed.port}`;
    return host;
  } catch {
    return trimmed;
  }
}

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
  onCloseTab,
}: {
  readonly tab: WorkspaceTab;
  readonly mode?: "full" | "split" | undefined;
  readonly onCompactToSplit?: (() => void) | undefined;
  readonly onExpandToFull?: (() => void) | undefined;
  readonly onCloseSplit?: (() => void) | undefined;
  readonly onCloseTab?: ((tab: WorkspaceTab) => void) | undefined;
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
      onCloseTab={onCloseTab}
    />
  );
}

function NewBrowserTabStartView({
  onOpenUrl,
}: {
  readonly onOpenUrl: (url: string, title?: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const activeSpace = useSpacesStore(getActiveSpace);
  const browserSearchEngine = useClientSettings((settings) => settings.browserSearchEngine);
  const searchEngineBrandLabel = getSearchEngineBrandLabel(browserSearchEngine);
  const [address, setAddress] = useState("");
  const { projectServers, otherPorts, busyProjectId, startAndResolveUrl, stop } =
    useProjectDevServers();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const resolved = resolveBrowserAddressInput(address);
    if (!resolved) return;
    onOpenUrl(resolved);
  };

  const handleOpenProjectServer = async (server: MergedProjectDevServer) => {
    if (server.status === "ready" && (server.requestedUrl || server.url)) {
      onOpenUrl(server.requestedUrl ?? server.url!, server.projectTitle);
      return;
    }
    try {
      const url = await startAndResolveUrl(server);
      onOpenUrl(url, server.projectTitle);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not start dev server`,
        description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
      });
    }
  };

  const handleStopProjectServer = async (server: MergedProjectDevServer) => {
    try {
      await stop(server.projectId);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not stop dev server`,
        description: thrownErrorMessage(error, messages) ?? gt`An error occurred.`,
      });
    }
  };

  return (
    <div className="scrollbar-gutter-both flex h-full min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto bg-background p-6">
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
            placeholder={
              searchEngineBrandLabel
                ? gt`Search ${{ engine: searchEngineBrandLabel }} or enter a URL (e.g. linear.app)…`
                : gt`Search the web or enter a URL (e.g. linear.app)…`
            }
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

        {projectServers.length > 0 ? (
          <div className="flex flex-col gap-2">
            <div className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/75">
              <T>Project dev servers</T>
            </div>
            <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60 bg-card/70">
              {projectServers.map((server) => {
                const isBusy = busyProjectId === server.projectId || server.status === "starting";
                const isRunning = server.status === "ready" || server.status === "starting";
                return (
                  <div
                    key={server.projectId}
                    className="flex items-center gap-2.5 px-3 py-2 transition-colors hover:bg-accent/40"
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenProjectServer(server)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left disabled:pointer-events-none disabled:opacity-60"
                    >
                      <span
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          devServerStatusDotClass(server.status),
                        )}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium text-foreground">
                            {server.projectTitle}
                          </span>
                          {server.port ? (
                            <span className="shrink-0 font-mono text-3xs text-muted-foreground">
                              :{server.port}
                            </span>
                          ) : null}
                        </div>
                        <div className="truncate text-3xs text-muted-foreground">
                          {devServerStatusLabel(server.status, messages)}
                          {server.script ? ` · ${server.script}` : ""}
                        </div>
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant={server.status === "ready" ? "secondary" : "outline"}
                        disabled={isBusy}
                        onClick={() => void handleOpenProjectServer(server)}
                      >
                        {isBusy ? (
                          <Loader2Icon className="size-3 animate-spin" />
                        ) : server.status === "ready" ? (
                          <T>Preview</T>
                        ) : (
                          <>
                            <PlayIcon className="size-2.5" />
                            <T>Wake &amp; Preview</T>
                          </>
                        )}
                      </Button>
                      {isRunning ? (
                        <SharedTooltipTrigger
                          render={
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost-muted"
                              disabled={busyProjectId === server.projectId}
                              aria-label={gt`Stop ${{ project: server.projectTitle }}`}
                              onClick={() => void handleStopProjectServer(server)}
                            />
                          }
                          label={gt`Stop server`}
                        >
                          <SquareIcon className="size-3" />
                        </SharedTooltipTrigger>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {otherPorts.length > 0 ? (
          <div className="flex flex-col gap-2">
            <div className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/75">
              <T>Other local ports</T>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {otherPorts.map((port) => (
                <button
                  key={`${port.host}:${port.port}`}
                  type="button"
                  onClick={() =>
                    onOpenUrl(port.requestedUrl, port.processName ?? `localhost:${port.port}`)
                  }
                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-border/60 bg-card/70 px-3 py-2 text-left transition-colors hover:border-border hover:bg-accent/50"
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-foreground">
                      {port.processName ?? gt`Local server`}
                    </div>
                    <div className="truncate font-mono text-3xs text-muted-foreground">
                      :{port.port}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function WorkspaceBrowserTopBar({
  tab,
  mode,
  liveUrl,
  liveTitle,
  addressInputRef,
  chrome,
  onSubmitAddress,
  onCloseTab,
  onCompactToSplit,
  onExpandToFull,
  onCloseSplit,
}: {
  readonly tab: WorkspaceTab;
  readonly mode: "full" | "split";
  readonly liveUrl: string | undefined;
  readonly liveTitle: string | undefined;
  readonly addressInputRef: RefObject<HTMLInputElement | null>;
  readonly chrome: PreviewChromeRenderProps | null;
  readonly onSubmitAddress: (rawInput: string) => void;
  readonly onCloseTab: (tab: WorkspaceTab) => void;
  readonly onCompactToSplit?: (() => void) | undefined;
  readonly onExpandToFull?: (() => void) | undefined;
  readonly onCloseSplit?: (() => void) | undefined;
}) {
  const gt = useGT();
  const activeSpace = useSpacesStore(getActiveSpace);
  const workspaceTabs = useWorkspaceTabsStore((state) => state.tabs);
  const { installed } = useExtensionsRegistryState();
  const { projectServers } = useProjectDevServers();
  const browserTabs = workspaceTabs.filter((entry) => entry.kind === "browser");
  const displayUrl = chrome?.url || liveUrl || tab.url || "";
  const [draft, setDraft] = useState(displayUrl);
  const [inputFocused, setInputFocused] = useState(false);
  const [editingActiveTab, setEditingActiveTab] = useState(false);

  const isMac = isMacPlatform(navigator.platform);
  const canOpenLiveUi =
    isLocalPreviewUrl(displayUrl) &&
    isWorkspaceModeEnabled("design") &&
    installed.some((ext) => ext.manifest.id === "sandbox.design" && ext.enabled);

  const handleOpenInLiveUi = () => {
    if (!displayUrl.trim()) return;
    let matchedWorkspaceRoot: string | undefined;
    try {
      const targetPort = Number(new URL(displayUrl).port || 0);
      if (targetPort > 0) {
        const matchedServer = projectServers.find((server) => server.port === targetPort);
        if (matchedServer) {
          matchedWorkspaceRoot = readProjects().find(
            (project) => project.id === matchedServer.projectId,
          )?.workspaceRoot;
        }
      }
    } catch {
      // Ignore invalid URL parse
    }
    requestWorkspaceModeWithHandoff("design", {
      url: displayUrl,
      ...(matchedWorkspaceRoot ? { workspaceRoot: matchedWorkspaceRoot } : {}),
    });
  };
  const currentWebAppId = displayUrl.trim() ? deriveWebAppId(displayUrl) : null;
  const isPinned =
    currentWebAppId !== null &&
    activeSpace.pinnedWebApps.some((entry) => entry.id === currentWebAppId);

  const canGoBack = chrome?.canGoBack ?? false;
  const canGoForward = chrome?.canGoForward ?? false;
  const loading = chrome?.loading ?? false;
  const refreshDisabled = chrome?.refreshDisabled ?? true;
  const inputDisabled = chrome?.inputDisabled ?? false;

  const beginInlineAddressEdit = () => {
    setDraft(displayUrl);
    setEditingActiveTab(true);
    setInputFocused(true);
    queueMicrotask(() => {
      addressInputRef.current?.focus();
      addressInputRef.current?.select();
    });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses the full-mode browser address bar on Cmd/Ctrl+L
  useEffect(() => {
    if (mode !== "full") return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        isCommandPaletteOpen() ||
        isModelPickerOpen()
      ) {
        return;
      }
      if (
        event.target instanceof HTMLElement &&
        event.target.closest("[data-keybinding-capture]")
      ) {
        return;
      }
      const mod = isMacPlatform(navigator.platform)
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (!mod || event.altKey || event.shiftKey || event.code !== "KeyL") return;
      event.preventDefault();
      event.stopPropagation();
      setDraft(displayUrl);
      setEditingActiveTab(true);
      setInputFocused(true);
      queueMicrotask(() => {
        addressInputRef.current?.focus();
        addressInputRef.current?.select();
      });
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [addressInputRef, displayUrl, mode]);

  const handleTogglePin = () => {
    if (!displayUrl.trim() || !currentWebAppId) return;
    if (isPinned) {
      unpinWebAppFromActiveSpace(currentWebAppId);
      toastManager.add({
        type: "success",
        title: gt`Unpinned from dock`,
      });
      return;
    }
    const pinned = pinWebAppToActiveSpace({
      url: displayUrl,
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

  const submitAddress = (event?: FormEvent | KeyboardEvent) => {
    event?.preventDefault();
    const next = draft.trim();
    if (next.length === 0) return;
    onSubmitAddress(next);
    setEditingActiveTab(false);
    setInputFocused(false);
    addressInputRef.current?.blur();
  };

  return (
    <div className="relative shrink-0">
      <div
        className={cn(
          "drag-region flex h-[var(--workspace-topbar-height)] shrink-0 items-center gap-1.5 border-b border-border/60 bg-background/95 wco:pr-(--workspace-native-controls-inset)",
          mode === "full" ? cn("px-2", COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS) : "px-1.5",
        )}
      >
        <div
          className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]"
          role="group"
          aria-label={gt`Navigation`}
        >
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={canGoBack && chrome ? chrome.onBack : NOOP}
                disabled={!canGoBack}
                aria-label={gt({ context: "browser navigation" })`Back`}
              />
            }
            label={
              <>
                <T context="browser navigation">Back</T>
              </>
            }
            side="bottom"
          >
            <ArrowLeftIcon className="size-3.5" />
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={canGoForward && chrome ? chrome.onForward : NOOP}
                disabled={!canGoForward}
                aria-label={gt({ context: "browser navigation" })`Forward`}
              />
            }
            label={
              <>
                <T context="browser navigation">Forward</T>
              </>
            }
            side="bottom"
          >
            <ArrowRightIcon className="size-3.5" />
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={
                  refreshDisabled || !chrome
                    ? NOOP
                    : loading
                      ? chrome.onStopLoading
                      : chrome.onRefresh
                }
                disabled={refreshDisabled}
                aria-label={loading ? gt({ context: "stop loading the page" })`Stop` : gt`Refresh`}
              />
            }
            label={loading ? gt({ context: "stop loading the page" })`Stop` : gt`Refresh`}
            side="bottom"
          >
            <RefreshIcon refreshing={loading} />
          </SharedTooltipTrigger>
        </div>

        {mode === "full" ? (
          <div className="flex h-full min-w-0 flex-1 items-center [-webkit-app-region:no-drag]">
            <ScrollArea
              scrollFade="horizontal"
              hideScrollbars
              focusRing={false}
              className="h-full min-w-0 flex-1"
            >
              <div
                className="flex h-full items-center gap-1 py-1 pr-1"
                role="tablist"
                aria-label={gt`Browser tabs`}
              >
                {browserTabs.map((entry) => {
                  const isActive = entry.id === tab.id;
                  const isEditingThisTab = isActive && editingActiveTab;
                  const entryUrl = isActive ? (liveUrl ?? entry.url) : entry.url;
                  const entryTitle = isActive ? (liveTitle ?? entry.title) : entry.title;
                  const compactHost = entryUrl ? formatCompactAddress(entryUrl) : "";
                  return (
                    <div
                      key={entry.id}
                      className={cn(
                        "group/browser-tab relative flex h-7 shrink-0 items-center rounded-md border transition-[width,max-width,border-color,background-color] duration-150",
                        isEditingThisTab
                          ? "w-[320px] max-w-[440px] border-ring/60 bg-background text-foreground shadow-xs lg:w-[380px]"
                          : isActive
                            ? "max-w-[240px] min-w-[110px] border-border/80 bg-card text-foreground shadow-2xs hover:border-border hover:bg-card/90"
                            : "max-w-[180px] min-w-[96px] border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                      )}
                    >
                      {isEditingThisTab ? (
                        <form
                          onSubmit={submitAddress}
                          className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2 pr-6"
                        >
                          <SiteFaviconBadge
                            url={entryUrl}
                            title={entryTitle}
                            size="row"
                            sleeping={entry.sleeping}
                          />
                          <input
                            ref={addressInputRef}
                            type="text"
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            onFocus={() => setInputFocused(true)}
                            onBlur={() => {
                              setInputFocused(false);
                              setEditingActiveTab(false);
                            }}
                            onKeyDown={(event) => {
                              if (event.nativeEvent.isComposing || event.keyCode === 229) {
                                if (event.key === "Enter") event.preventDefault();
                                return;
                              }
                              if (event.key === "Enter") submitAddress(event);
                              if (event.key === "Escape") {
                                event.preventDefault();
                                setDraft(displayUrl);
                                setEditingActiveTab(false);
                                setInputFocused(false);
                                addressInputRef.current?.blur();
                              }
                            }}
                            placeholder={gt`Search or enter URL`}
                            aria-label={gt`Search or enter URL`}
                            data-workspace-focus-default
                            data-preview-url-input
                            spellCheck={false}
                            disabled={inputDisabled}
                            className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/70"
                          />
                        </form>
                      ) : (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => {
                            if (isActive) {
                              beginInlineAddressEdit();
                              return;
                            }
                            setEditingActiveTab(false);
                            activateWorkspaceTab(entry.id);
                          }}
                          className={cn(
                            "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md pl-2 pr-6 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                            isActive ? "cursor-text" : "cursor-pointer",
                          )}
                        >
                          <SiteFaviconBadge
                            url={entryUrl}
                            title={entryTitle}
                            size="row"
                            sleeping={entry.sleeping}
                          />
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate",
                              isActive && "font-medium",
                              entry.sleeping && "opacity-70",
                            )}
                          >
                            {entryTitle}
                          </span>
                          {isActive && compactHost && compactHost !== entryTitle.toLowerCase() ? (
                            <span className="hidden max-w-[110px] shrink-0 truncate text-3xs text-muted-foreground/70 group-hover/browser-tab:inline">
                              {compactHost}
                            </span>
                          ) : null}
                        </button>
                      )}
                      <span
                        className={cn(
                          "absolute right-1 top-1/2 -translate-y-1/2 transition-opacity",
                          isActive
                            ? "opacity-70 hover:opacity-100"
                            : "opacity-0 group-hover/browser-tab:opacity-100 group-focus-within/browser-tab:opacity-100",
                        )}
                      >
                        <SharedTooltipTrigger
                          render={
                            <Button
                              type="button"
                              size="icon-micro"
                              variant="ghost-muted"
                              aria-label={gt`Close ${{ tab: entryTitle }}`}
                              onMouseDown={(event) => {
                                // Prevent blur/focus churn before closing the active tab.
                                event.preventDefault();
                              }}
                              onClick={(event) => {
                                event.stopPropagation();
                                setEditingActiveTab(false);
                                onCloseTab(entry);
                              }}
                            />
                          }
                          label={gt`Close tab`}
                          side="bottom"
                        >
                          <XIcon className="size-3" />
                        </SharedTooltipTrigger>
                      </span>
                    </div>
                  );
                })}
                <SharedTooltipTrigger
                  render={
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt`New browser tab`}
                      onClick={() => openBrowserTab()}
                    />
                  }
                  label={isMac ? gt`New tab (⌘T)` : gt`New tab (Ctrl+T)`}
                  side="bottom"
                >
                  <PlusIcon className="size-3.5" />
                </SharedTooltipTrigger>
              </div>
            </ScrollArea>
          </div>
        ) : (
          <form
            onSubmit={submitAddress}
            className={cn(
              "flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md border px-2 transition-[border-color,background-color] duration-150 [-webkit-app-region:no-drag]",
              inputFocused
                ? "border-ring/60 bg-background shadow-xs"
                : "border-border/60 bg-muted/40 hover:border-border hover:bg-muted/60",
            )}
          >
            <input
              ref={addressInputRef}
              type="text"
              value={inputFocused ? draft : formatCompactAddress(displayUrl)}
              onChange={(event) => setDraft(event.target.value)}
              onFocus={() => {
                setDraft(displayUrl);
                setInputFocused(true);
                queueMicrotask(() => addressInputRef.current?.select());
              }}
              onBlur={() => setInputFocused(false)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.keyCode === 229) {
                  if (event.key === "Enter") event.preventDefault();
                  return;
                }
                if (event.key === "Enter") submitAddress(event);
                if (event.key === "Escape") {
                  event.preventDefault();
                  setDraft(displayUrl);
                  addressInputRef.current?.blur();
                }
              }}
              placeholder={gt`Search or enter URL`}
              aria-label={gt`Search or enter URL`}
              data-workspace-focus-default
              data-preview-url-input
              spellCheck={false}
              disabled={inputDisabled}
              className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/70"
            />
          </form>
        )}

        {mode === "full" ? (
          <DevServerSwitcherPopover
            currentUrl={displayUrl}
            onOpenUrl={(url) => onSubmitAddress(url)}
            align="end"
          />
        ) : null}

        <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
          {canOpenLiveUi ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-label={gt`Edit this local preview in LiveUI`}
                  onClick={handleOpenInLiveUi}
                />
              }
              label={gt`Edit this page visually in LiveUI`}
              side="bottom"
            >
              <LayersIcon className="size-3.5" />
              <T>LiveUI</T>
            </SharedTooltipTrigger>
          ) : null}
          {displayUrl.trim() ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={isPinned ? gt`Unpin from dock` : gt`Pin site to dock`}
                  aria-pressed={isPinned}
                  onClick={handleTogglePin}
                />
              }
              label={isPinned ? gt`Unpin from dock` : gt`Pin to dock`}
              side="bottom"
            >
              {isPinned ? (
                <PinOffIcon className="size-3.5 text-primary" />
              ) : (
                <PinIcon className="size-3.5" />
              )}
            </SharedTooltipTrigger>
          ) : null}
          {mode === "full" && onCompactToSplit ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Move to side pane`}
                  onClick={onCompactToSplit}
                />
              }
              label={gt`Move to side pane`}
              side="bottom"
            >
              <PanelRightIcon className="size-3.5" />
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
          {mode === "full" ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Close active browser tab`}
                  onClick={() => onCloseTab(tab)}
                />
              }
              label={isMac ? gt`Close tab (⌘W)` : gt`Close tab (Ctrl+W)`}
              side="bottom"
            >
              <XIcon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          {mode === "split" && onCloseSplit ? (
            <SharedTooltipTrigger
              render={
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={gt`Hide side pane`}
                  onClick={onCloseSplit}
                />
              }
              label={gt`Hide side pane`}
              side="bottom"
            >
              <XIcon className="size-3.5" />
            </SharedTooltipTrigger>
          ) : null}
          {chrome?.moreMenu ?? null}
        </div>
      </div>
      <div
        aria-hidden
        data-loading={loading}
        className="preview-loading-progress pointer-events-none absolute bottom-0 left-0 z-10 h-0.5 w-full origin-left rounded-r-full bg-primary"
        style={{ boxShadow: "0 0 6px 1px var(--color-ring)" }}
      />
    </div>
  );
}

interface WorkspaceBrowserChromeContextValue {
  readonly tab: WorkspaceTab;
  readonly mode: "full" | "split";
  readonly liveUrl: string | undefined;
  readonly liveTitle: string | undefined;
  readonly addressInputRef: RefObject<HTMLInputElement | null>;
  readonly onSubmitDirectAddress: (rawInput: string) => void;
  readonly onCloseTab: (tab: WorkspaceTab) => void;
  readonly onCompactToSplit?: (() => void) | undefined;
  readonly onExpandToFull?: (() => void) | undefined;
  readonly onCloseSplit?: (() => void) | undefined;
}

const WorkspaceBrowserChromeContext = createContext<WorkspaceBrowserChromeContextValue | null>(
  null,
);

function WorkspaceBrowserPreviewChrome(chrome: PreviewChromeRenderProps) {
  const ctx = useContext(WorkspaceBrowserChromeContext);
  if (!ctx) return null;
  return (
    <WorkspaceBrowserTopBar
      tab={ctx.tab}
      mode={ctx.mode}
      liveUrl={ctx.liveUrl}
      liveTitle={ctx.liveTitle}
      addressInputRef={ctx.addressInputRef}
      chrome={chrome}
      onSubmitAddress={(rawInput) => {
        if (ctx.tab.previewTabId) {
          chrome.onSubmit(rawInput);
        } else {
          ctx.onSubmitDirectAddress(rawInput);
        }
      }}
      onCloseTab={ctx.onCloseTab}
      onCompactToSplit={ctx.onCompactToSplit}
      onExpandToFull={ctx.onExpandToFull}
      onCloseSplit={ctx.onCloseSplit}
    />
  );
}

function WorkspaceBrowserTabSurface({
  tab,
  threadRef,
  mode,
  onCompactToSplit,
  onExpandToFull,
  onCloseSplit,
  onCloseTab,
}: {
  readonly tab: WorkspaceTab;
  readonly threadRef: ScopedThreadRef;
  readonly mode: "full" | "split";
  readonly onCompactToSplit?: (() => void) | undefined;
  readonly onExpandToFull?: (() => void) | undefined;
  readonly onCloseSplit?: (() => void) | undefined;
  readonly onCloseTab?: ((tab: WorkspaceTab) => void) | undefined;
}) {
  const gt = useGT();
  const messages = useMessages();
  const previewState = useThreadPreviewState(threadRef);
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const openedKeyRef = useRef<string | null>(null);
  const handledNavigationRequestRef = useRef<number | undefined>(undefined);
  const session = tab.previewTabId ? previewState.sessions[tab.previewTabId] : undefined;
  const desktopOverlay = tab.previewTabId
    ? (previewState.desktopByTabId[tab.previewTabId] ?? null)
    : null;
  const hasSession = Boolean(session);
  const navStatus = session ? previewNavStatus(session, desktopOverlay) : undefined;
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens a preview browser session once for an awake workspace browser tab URL, or navigates an existing session only on explicit navigationRequestId
  useEffect(() => {
    if (!tab.url || tab.sleeping) return;
    if (hasSession && tab.previewTabId) {
      if (
        tab.navigationRequestId === undefined ||
        handledNavigationRequestRef.current === tab.navigationRequestId
      ) {
        return;
      }
      handledNavigationRequestRef.current = tab.navigationRequestId;
      if (!previewBridge) return;
      const runtimeTabId = previewRuntimeTabId(
        threadRef,
        previewState.serverEpoch,
        tab.previewTabId,
      );
      void previewBridge.navigate(runtimeTabId, tab.url).catch(() => {});
      return;
    }
    const key = `${threadRef.environmentId}:${tab.id}:${tab.url}`;
    if (openedKeyRef.current === key) return;
    openedKeyRef.current = key;
    void openPreviewSession({
      openPreview,
      threadRef,
      url: tab.url,
    }).then((result) => {
      if (result._tag === "Success") {
        handledNavigationRequestRef.current = tab.navigationRequestId;
        setBrowserTabPreviewId(tab.id, result.value.tabId);
      } else {
        openedKeyRef.current = null;
      }
    });
  }, [
    hasSession,
    openPreview,
    previewState.serverEpoch,
    tab.id,
    tab.navigationRequestId,
    tab.previewTabId,
    tab.sleeping,
    tab.url,
    threadRef,
  ]);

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

  const handleSubmitDirectAddress = (rawInput: string) => {
    try {
      const resolved = resolveAddressBarInput(
        rawInput,
        resolveSearchUrlTemplate(getClientSettings()),
      );
      handleOpenNewTabUrl(resolved);
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not open this address`,
        description: isPreviewUrlNormalizationError(error)
          ? gt`Enter an http or https URL.`
          : (thrownErrorMessage(error, messages) ?? gt`An error occurred.`),
      });
    }
  };

  const handleCloseBrowserTab = (targetTab: WorkspaceTab) => {
    if (onCloseTab) {
      onCloseTab(targetTab);
      return;
    }
    closeWorkspaceTab(targetTab.id);
    if (targetTab.previewTabId) {
      closeWorkspaceBrowserPreviewTabs([targetTab.previewTabId]);
    }
  };

  return (
    <div data-workspace-stage="" className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {!tab.url ? (
        <>
          <WorkspaceBrowserTopBar
            tab={tab}
            mode={mode}
            liveUrl={liveUrl}
            liveTitle={liveTitle}
            addressInputRef={addressInputRef}
            chrome={null}
            onSubmitAddress={handleSubmitDirectAddress}
            onCloseTab={handleCloseBrowserTab}
            onCompactToSplit={onCompactToSplit}
            onExpandToFull={onExpandToFull}
            onCloseSplit={onCloseSplit}
          />
          <NewBrowserTabStartView onOpenUrl={handleOpenNewTabUrl} />
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <WorkspaceBrowserChromeContext
            value={{
              tab,
              mode,
              liveUrl,
              liveTitle,
              addressInputRef,
              onSubmitDirectAddress: handleSubmitDirectAddress,
              onCloseTab: handleCloseBrowserTab,
              onCompactToSplit,
              onExpandToFull,
              onCloseSplit,
            }}
          >
            <PreviewView
              threadRef={threadRef}
              tabId={tab.previewTabId ?? null}
              visible
              hidePinAction
              urlInputRef={addressInputRef}
              chromeComponent={WorkspaceBrowserPreviewChrome}
            />
          </WorkspaceBrowserChromeContext>
        </div>
      )}
    </div>
  );
}
