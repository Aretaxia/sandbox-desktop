import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";
import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type {
  DesktopPreviewAnnotationVoiceConfig,
  DesktopPreviewRecordingArtifact,
  DesktopPreviewScreenshotArtifact,
} from "@t3tools/contracts";
import { previewStreamDownloadUrl } from "@t3tools/client-runtime/preview/server-browser-stream";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  DEFAULT_BROWSER_PROFILE_ID,
  INCOGNITO_BROWSER_PROFILE_ID,
  FILL_PREVIEW_VIEWPORT,
  type PreviewAnnotationPayload,
  type SandboxDesignSessionState,
  type ScopedThreadRef,
  DEFAULT_PREVIEW_ZOOM_FACTOR,
  PREVIEW_ZOOM_LEVELS,
  type PreviewAdjustInput,
} from "@t3tools/contracts";
import {
  normalizePreviewUrl,
  isPreviewUrlNormalizationError,
  resolveAddressBarInput,
  previewPdfAssetUrl,
  resolveSearchUrlTemplate,
} from "@t3tools/shared/preview";
import { FileImageIcon, GlobeIcon, LayoutTemplateIcon, PlayIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { Suspense, lazy, useEffect, useEffectEvent, useRef, useState } from "react";
import {
  resolveElementSource,
  type SourceLocation,
} from "@sandbox/design/source-map/readSourceAttr";
import {
  clearRecentVisualEdits,
  formatRecentVisualEditsContext,
  humanizeDesignChange,
  recordVisualEdit,
} from "@sandbox/design/react/recentVisualEdits";
import {
  beginDesignAiReview,
  clearDesignAiReview,
  consumePendingDesignCreateArtboard,
  getDesignWorkspaceState,
  popDesignRedo,
  popDesignUndo,
  pushDesignEditHistory,
  requestDesignLayersRefresh,
  requestDesignPrompt,
  setDesignActiveArtboard,
  setDesignActiveUrl,
  setDesignArtboards,
  setDesignDragMode,
  setDesignFullPreview,
  setDesignHasProjectWorkspace,
  setDesignInteractionMode,
  setDesignLayers,
  setDesignPages,
  setDesignSelectedElement,
  setDesignWorkspaceMode,
  subscribeDesignCreateArtboard,
  subscribeDesignDeleteArtboard,
  subscribeDesignExportArtboard,
  subscribeDesignLayerAction,
  subscribeDesignLayersRefresh,
  subscribeDesignNavigate,
  subscribeDesignOpenArtboard,
  subscribeDesignSelectLayer,
  useDesignDragMode,
  useDesignFullPreview,
  useDesignInteractionMode,
  useDesignSelectedElement,
  useDesignWorkspaceMode,
  useDesignWorkspaceState,
  type DesignArtboardExportFormat,
  type DesignArtboardPresetId,
  type DesignArtboardScope,
  type DesignArtboardSummary,
  type DesignEditHistoryFile,
  type DesignElementComputedStyles,
  type DesignLayerActionKind,
  type DesignLayerNode,
  type DesignPageEntry,
} from "@sandbox/design/react/designWorkspaceStore";
import {
  DesignCanvasToolbar,
  type DesignViewportPreset,
  type ManagedPreviewServerStatus,
} from "../design/DesignCanvasToolbar";
import { DesignFloatingComposer } from "../design/DesignFloatingComposer";

const DesignInspectorBar = lazy(() => import("@sandbox/design/react/DesignInspectorBar"));

import {
  BROWSER_HISTORY_MAX_ENTRIES_PER_PROJECT,
  recordVisitForThread,
  removeUrlForThread,
  useThreadRecentHistory,
} from "~/browserHistoryStore";
import { type ComposerImageAttachment, useComposerDraftStore } from "~/composerDraftStore";
import { capturePreviewAnnotationScreenshot } from "~/lib/previewAnnotation";
import { readComposerImageBytes } from "../chat/composerAttachmentFiles";
import { ensureLocalApi } from "~/localApi";
import { getClientSettings } from "~/hooks/useSettings";
import {
  previewNavStatus,
  rememberPreviewUrl,
  updatePreviewServerSnapshot,
  useThreadPreviewState,
} from "~/previewStateStore";
import {
  resolveDiscoveredServerUrl,
  resolveExternalServerUrl,
} from "~/browser/browserTargetResolver";
import { useEnvironmentSupportsServerBrowser, useProject, useThreadShell } from "~/state/entities";
import {
  useEnvironment,
  useEnvironmentBearerToken,
  useEnvironmentHttpBaseUrl,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { previewEnvironment } from "~/state/preview";
import { usePreviewStreamAccess } from "~/state/previewStream";
import { useAtomCommand } from "~/state/use-atom-command";
import { browserMiniPlayerSource, usePreviewMiniPlayerStore } from "~/previewMiniPlayerStore";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { useRightPanelStore } from "~/rightPanelStore";

import { effectiveShortcutsForCommand, shortcutLabelForCommand } from "~/keybindings";
import { randomUUID } from "~/lib/utils";
import { primaryServerKeybindingsAtom } from "~/state/server";
import { PreviewAnnotationSpeech } from "./PreviewAnnotationSpeech";
import { previewBridge } from "./previewBridge";
import { subscribePreviewAction } from "./previewActionBus";
import { closePreviewSession } from "./closePreviewSession";
import { openPreviewSession } from "./openPreviewSession";
import { showPreviewPopup } from "./showPreviewPopup";
import { PreviewChromeRow } from "./PreviewChromeRow";
import { PreviewEmptyState } from "./PreviewEmptyState";
import { PreviewMoreMenu, type PreviewMoreMenuActions } from "./PreviewMoreMenu";
import { commitBrowserViewportChange } from "~/browser/browserViewportActions";
import { browserResponsiveViewportForToggle, useBrowserDefaults } from "~/browser/browserDefaults";
import { BrowserDeviceToolbar } from "~/browser/BrowserDeviceToolbar";
import { BROWSER_DEVICE_TOOLBAR_HEIGHT } from "~/browser/browserViewportLayout";
import { useBrowserLayoutZoomFactor } from "~/browser/useBrowserLayoutZoomFactor";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { isBrowserSettingsReadError } from "~/browser/openFileInPreview";
import { PreviewFileNotShown, PreviewUnreachable } from "./PreviewUnreachable";
import type { MessageResolver } from "~/i18n/messages";
import { revealInFileExplorerLabel } from "./fileExplorerLabel";
import { Badge } from "~/components/ui/badge";
import { BrowserSurfaceSlot } from "~/browser/BrowserSurfaceSlot";
import {
  alternatePreviewRuntime,
  useDesktopLoadsLoopback,
  useRendersServerTabNatively,
} from "~/browser/previewRuntime";
import {
  ServerBrowserSurface,
  type DesignSiblingLayout,
  type ServerBrowserHandle,
} from "~/browser/ServerBrowserSurface";
import { cn } from "~/lib/utils";
import { useBrowserSurfaceStore } from "~/browser/browserSurfaceStore";
import { usePreviewSession } from "./usePreviewSession";
import { ZoomIndicator } from "./ZoomIndicator";
import { AgentBrowserCursor } from "./AgentBrowserCursor";
import { PreviewFindBar } from "./PreviewFindBar";
import { designCredentials, designEndpointUrl, designFetchInit } from "./designFetch";
import {
  findActiveBrowserRecordingRuntimeTabId,
  isBrowserRecordingStartCancelledError,
  startBrowserRecording,
  stopBrowserRecording,
  useActiveBrowserRecordingTabIds,
} from "~/browser/browserRecording";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useComposerHandleContext } from "~/composerHandleContext";
import { fileAttachmentTooLargeMessage } from "@t3tools/client-runtime/state/attachments";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

type SavedCaptureArtifact = Pick<
  DesktopPreviewScreenshotArtifact | DesktopPreviewRecordingArtifact,
  "id" | "path" | "mimeType" | "sizeBytes"
>;

interface Props {
  threadRef: ScopedThreadRef;
  tabId?: string | null;
  configuredUrls?: ReadonlyArray<string> | undefined;
  visible: boolean;
  onSendAnnotation?: (
    annotation: PreviewAnnotationPayload,
    image: ComposerImageAttachment | null,
  ) => void;
}

function previewProfileName(
  profiles: ReadonlyArray<{ readonly id: string; readonly name: string }>,
  profileId: string,
  resolve: MessageResolver,
): string {
  return (
    profiles.find((profile) => profile.id === profileId)?.name ?? resolve(msg("Removed profile"))
  );
}

const localApi = typeof window === "undefined" ? null : ensureLocalApi();

function ServerTabFileNotShown(props: {
  readonly threadRef: ScopedThreadRef;
  readonly tabId: string;
  readonly url: string;
  readonly download: { readonly id: string; readonly fileName: string };
}) {
  const access = usePreviewStreamAccess(props.threadRef.environmentId);
  return (
    <PreviewFileNotShown
      url={props.url}
      fileName={props.download.fileName}
      downloadUrl={
        access
          ? previewStreamDownloadUrl(
              { access, threadId: props.threadRef.threadId, tabId: props.tabId },
              props.download.id,
            )
          : null
      }
      onOpen={() => void localApi?.shell.openExternal(props.url).catch(() => undefined)}
    />
  );
}

let designApplyQueue: Promise<void> = Promise.resolve();

interface DesignApplyOutcome {
  readonly status: "saved" | "css-fallback";
  readonly mode?: "jsx" | "css-fallback" | "text-fallback" | "restore";
  readonly written: ReadonlyArray<string>;
  readonly snapshots: ReadonlyArray<DesignEditHistoryFile>;
  readonly resolvedAt?: SourceLocation;
  readonly selector?: string;
  readonly fallbackReason?: string;
}

type DesignTargetPreference = "app" | "artboard";

const DESIGN_TARGET_STORAGE_PREFIX = "sandbox.design.target.";

function readDesignTargetPreference(scopeKey: string): DesignTargetPreference | null {
  try {
    const raw = window.localStorage.getItem(`${DESIGN_TARGET_STORAGE_PREFIX}${scopeKey}`);
    return raw === "app" || raw === "artboard" ? raw : null;
  } catch {
    return null;
  }
}

function writeDesignTargetPreference(scopeKey: string, target: DesignTargetPreference): void {
  try {
    window.localStorage.setItem(`${DESIGN_TARGET_STORAGE_PREFIX}${scopeKey}`, target);
  } catch {
    // ignore storage errors in restricted contexts
  }
}

function resolveArtboardFromUrl(
  url: string,
  artboards: ReadonlyArray<DesignArtboardSummary>,
): DesignArtboardSummary | null {
  if (!url) return null;
  try {
    const parsed = new URL(url, window.location.origin);
    const prefix = "/api/sandbox-design/artboard-file/";
    if (!parsed.pathname.startsWith(prefix)) return null;
    const rest = parsed.pathname.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash <= 0) return null;
    const scope = rest.slice(0, slash);
    const fileName = decodeURIComponent(rest.slice(slash + 1));
    return artboards.find((item) => item.scope === scope && item.fileName === fileName) ?? null;
  } catch {
    return null;
  }
}

function postDesignApply(
  environmentHttpBaseUrl: string | null,
  body: Record<string, unknown>,
  onSuccess: (outcome: DesignApplyOutcome) => void,
  authHeaders?: Record<string, string>,
  onError?: (reason: string) => void,
): Promise<void> {
  if (!environmentHttpBaseUrl) {
    const reason = m(msg("Preview environment is not connected to save changes."));
    onError?.(reason);
    toastManager.add({
      type: "warning",
      title: m(msg("Edit applied in preview only")),
      description: reason,
    });
    return Promise.resolve();
  }
  const run = async () => {
    try {
      const res = await fetch(
        designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/apply"),
        designFetchInit(body, authHeaders),
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        status?: "saved" | "css-fallback" | "unmatched" | "skipped";
        mode?: "jsx" | "css-fallback" | "text-fallback" | "restore";
        reason?: string;
        written?: ReadonlyArray<string>;
        snapshots?: ReadonlyArray<DesignEditHistoryFile>;
        resolvedAt?: SourceLocation;
        selector?: string;
        fallbackReason?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        const reason = data?.reason ?? m(msg("Could not apply design edit"));
        onError?.(reason);
        const previewOnly =
          data?.status === "unmatched" ||
          data?.status === "skipped" ||
          reason.startsWith("Applied live in preview");
        toastManager.add({
          type: previewOnly ? "warning" : "error",
          title: previewOnly
            ? m(msg("Edit applied in preview only"))
            : m(msg("Could not save design edit")),
          description: reason,
        });
        return;
      }
      const isCssFallback = data.status === "css-fallback" || data.mode === "css-fallback";
      if (isCssFallback) {
        const rawPath = data.resolvedAt?.file ?? data.written?.[0] ?? "";
        const fileName = rawPath.split(/[\\/]/).pop() || rawPath;
        const details = [fileName, data.selector, data.fallbackReason].filter(Boolean).join(" · ");
        toastManager.add({
          type: "info",
          title: m(msg("Saved via CSS fallback")),
          ...(details ? { description: details } : {}),
        });
      }
      onSuccess({
        status: isCssFallback ? "css-fallback" : "saved",
        ...(data.mode !== undefined ? { mode: data.mode } : {}),
        written: data.written ?? [],
        snapshots: data.snapshots ?? [],
        ...(data.resolvedAt !== undefined ? { resolvedAt: data.resolvedAt } : {}),
        ...(data.selector !== undefined ? { selector: data.selector } : {}),
        ...(data.fallbackReason !== undefined ? { fallbackReason: data.fallbackReason } : {}),
      });
    } catch (error) {
      const reason = thrownErrorMessage(error) ?? m(msg("Could not save design edit"));
      onError?.(reason);
      toastManager.add({
        type: "error",
        title: m(msg("Could not save design edit")),
        description: reason,
      });
    }
  };
  designApplyQueue = designApplyQueue.then(run, run);
  return designApplyQueue;
}

function normalizeComputedStyles(
  styles:
    | {
        readonly fontSize?: string | undefined;
        readonly fontWeight?: string | undefined;
        readonly color?: string | undefined;
        readonly backgroundColor?: string | undefined;
        readonly padding?: string | undefined;
        readonly margin?: string | undefined;
        readonly gap?: string | undefined;
        readonly borderRadius?: string | undefined;
        readonly opacity?: string | undefined;
        readonly width?: string | undefined;
        readonly height?: string | undefined;
        readonly translateX?: number | undefined;
        readonly translateY?: number | undefined;
        readonly cssZoom?: number | undefined;
      }
    | null
    | undefined,
): DesignElementComputedStyles | null {
  if (!styles) return null;
  return {
    ...(styles.fontSize !== undefined ? { fontSize: styles.fontSize } : {}),
    ...(styles.fontWeight !== undefined ? { fontWeight: styles.fontWeight } : {}),
    ...(styles.color !== undefined ? { color: styles.color } : {}),
    ...(styles.backgroundColor !== undefined ? { backgroundColor: styles.backgroundColor } : {}),
    ...(styles.padding !== undefined ? { padding: styles.padding } : {}),
    ...(styles.margin !== undefined ? { margin: styles.margin } : {}),
    ...(styles.gap !== undefined ? { gap: styles.gap } : {}),
    ...(styles.borderRadius !== undefined ? { borderRadius: styles.borderRadius } : {}),
    ...(styles.opacity !== undefined ? { opacity: styles.opacity } : {}),
    ...(styles.width !== undefined ? { width: styles.width } : {}),
    ...(styles.height !== undefined ? { height: styles.height } : {}),
    ...(styles.translateX !== undefined ? { translateX: styles.translateX } : {}),
    ...(styles.translateY !== undefined ? { translateY: styles.translateY } : {}),
    ...(styles.cssZoom !== undefined ? { cssZoom: styles.cssZoom } : {}),
  };
}

function focusPreviewWebview(runtimeTabId: string) {
  document
    .querySelector<HTMLElement>(`[data-preview-viewport="${CSS.escape(runtimeTabId)}"] webview`)
    ?.focus();
}

function focusPreviewPage(runtimeTabId: string) {
  const active = document.activeElement;
  if (
    active &&
    active !== document.body &&
    !active.closest("[data-preview-panel-mode], [data-browser-surface-overlay]")
  ) {
    return;
  }
  focusPreviewWebview(runtimeTabId);
}

export function PreviewView({
  threadRef,
  tabId: requestedTabId,
  configuredUrls,
  visible,
  onSendAnnotation,
}: Props) {
  const gt = useGT();
  const messages = useMessages();
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const [find, setFind] = useState<{ tabId: string; requestId: number } | null>(null);
  const [pickActive, setPickActive] = useState(false);
  const designMode = useDesignWorkspaceMode() === "design";
  const designInteractionMode = useDesignInteractionMode();
  const designDragMode = useDesignDragMode();
  const designFullPreview = useDesignFullPreview();
  const designEditingActive =
    designMode && !designFullPreview && designInteractionMode === "design";
  const { undoStack, redoStack, aiReview, agentWorking, artboards } = useDesignWorkspaceState();
  const selectedDesignElement = useDesignSelectedElement();
  const [selectedDesignSource, setSelectedDesignSource] = useState<SourceLocation | null>(null);
  const [designViewportPreset, setDesignViewportPreset] = useState<DesignViewportPreset>("fill");
  const [designGitDiff, setDesignGitDiff] = useState<string>("");
  const [showAiDiffPreview, setShowAiDiffPreview] = useState(false);
  const [managedServer, setManagedServer] = useState<{
    readonly status: ManagedPreviewServerStatus;
    readonly workspaceRoot: string;
    readonly url: string | null;
    readonly port: number | null;
    readonly command: string | null;
    readonly error: string | null;
  } | null>(null);
  const [customCommandDraft, setCustomCommandDraft] = useState("");
  const autoDisabledRootsRef = useRef<Set<string>>(new Set());
  const autoNavigatedServerUrlRef = useRef<string | null>(null);
  const effectiveDesignSource = selectedDesignElement?.source ?? selectedDesignSource;
  const canSendAnnotation =
    useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope) &&
    Boolean(onSendAnnotation);
  const activeRecordingTabIds = useActiveBrowserRecordingTabIds();
  const pickActiveRef = useRef<{ cancelled: boolean } | null>(null);
  const [annotationVoice, setAnnotationVoice] =
    useState<DesktopPreviewAnnotationVoiceConfig | null>(null);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const previewState = useThreadPreviewState(threadRef);
  const recentHistoryEntries = useThreadRecentHistory(
    threadRef,
    BROWSER_HISTORY_MAX_ENTRIES_PER_PROJECT,
  );
  const addPreviewAnnotation = useComposerDraftStore((store) => store.addPreviewAnnotation);
  const addImage = useComposerDraftStore((store) => store.addImage);
  const composerRef = useComposerHandleContext();
  const environmentHttpBaseUrl = useEnvironmentHttpBaseUrl(threadRef.environmentId);
  const environmentBearerToken = useEnvironmentBearerToken(threadRef.environmentId);
  const designAuthHeaders: Record<string, string> = environmentBearerToken
    ? { Authorization: ["Bearer", environmentBearerToken].join(" ") }
    : {};
  const threadShell = useThreadShell(threadRef);
  const draftThread = useComposerDraftStore((store) => store.getDraftSessionByRef(threadRef));
  const threadProject = useProject(
    threadShell
      ? { environmentId: threadRef.environmentId, projectId: threadShell.projectId }
      : draftThread
        ? { environmentId: threadRef.environmentId, projectId: draftThread.projectId }
        : null,
  );
  const activeWorkspaceRoot =
    threadShell?.worktreePath ?? draftThread?.worktreePath ?? threadProject?.workspaceRoot ?? null;
  const designTargetScopeKey =
    threadProject?.id ?? threadShell?.projectId ?? draftThread?.projectId ?? threadRef.threadId;
  const [creatingArtboard, setCreatingArtboard] = useState(false);
  const open = useAtomCommand(previewEnvironment.open);
  const closePreview = useAtomCommand(previewEnvironment.close, "preview close");
  const environmentLabel = useEnvironment(threadRef.environmentId)?.label ?? null;
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const serverBrowser = useEnvironmentSupportsServerBrowser(threadRef.environmentId);
  const desktopLoadsLoopback = useDesktopLoadsLoopback(threadRef.environmentId);
  const adjust = useAtomCommand(previewEnvironment.adjust, "preview appearance or zoom");

  usePreviewSession(threadRef);

  const tabId = requestedTabId ?? previewState.activeTabId;
  const runtimeTabId = tabId
    ? previewRuntimeTabId(threadRef, previewState.serverEpoch, tabId)
    : null;
  if (find !== null && find.tabId !== runtimeTabId) setFind(null);
  const recordingRuntimeTabId =
    tabId && runtimeTabId
      ? activeRecordingTabIds.has(runtimeTabId)
        ? runtimeTabId
        : findActiveBrowserRecordingRuntimeTabId(threadRef, tabId)
      : null;
  const snapshot = tabId ? (previewState.sessions[tabId] ?? null) : null;
  const nativeServerTab = useRendersServerTabNatively(threadRef.environmentId, snapshot);
  const isServerTab = snapshot?.runtime === "server" && !nativeServerTab;
  const serverOwnsRendering = snapshot?.runtime === "server";
  const serverSurfaceRef = useRef<ServerBrowserHandle | null>(null);
  const serverSurfaceBoxRef = useRef<HTMLDivElement | null>(null);
  const [serverAspectRatioLocked, setServerAspectRatioLocked] = useState(false);
  const [serverToolbarWidth, setServerToolbarWidth] = useState(0);
  const serverToolbarShown =
    snapshot?.runtime === "server" && (snapshot.viewport ?? FILL_PREVIEW_VIEWPORT)._tag !== "fill";
  const serverBodyRef = useRef<HTMLDivElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ResizeObserver on the server preview body sizes the viewport toolbar
  useEffect(() => {
    const element = serverBodyRef.current;
    if (!element || !serverToolbarShown) return;
    return observeResize(element, ([entry]) =>
      setServerToolbarWidth(Math.max(1, Math.round(entry?.contentRect.width ?? 0))),
    );
  }, [serverToolbarShown]);
  const [serverControlledTabId, setServerControlledTabId] = useState<string | null>(null);
  const serverInputDisabled = isServerTab && serverControlledTabId !== runtimeTabId;
  const [serverStreamSettledTabId, setServerStreamSettledTabId] = useState<string | null>(null);
  // A desktop page that mounted before its tab went headless leaves its stale state here.
  const desktopOverlay =
    tabId && !isServerTab ? (previewState.desktopByTabId[tabId] ?? null) : null;
  const layoutZoomFactor = useBrowserLayoutZoomFactor(desktopOverlay?.zoomFactor ?? 1);
  const navStatus = previewNavStatus(snapshot, desktopOverlay);
  const url = navStatus._tag === "Idle" ? "" : navStatus.url;
  const loading = desktopOverlay?.loading ?? navStatus._tag === "Loading";
  const canGoBack = desktopOverlay?.canGoBack ?? snapshot?.canGoBack ?? false;
  const canGoForward = desktopOverlay?.canGoForward ?? snapshot?.canGoForward ?? false;
  const refreshDisabled = navStatus._tag === "Idle";
  const isUnreachable = navStatus._tag === "LoadFailed";
  const showEmptyState = navStatus._tag === "Idle";
  const serverStreamPending =
    isServerTab && !showEmptyState && !isUnreachable && serverStreamSettledTabId !== runtimeTabId;
  const controller = desktopOverlay?.controller ?? "none";
  const viewport = snapshot?.viewport ?? FILL_PREVIEW_VIEWPORT;
  const activeDesignViewportPreset: DesignViewportPreset =
    viewport._tag === "fill"
      ? "fill"
      : viewport.width === 1280
        ? "desktop"
        : viewport.width === 768
          ? "tablet"
          : viewport.width === 390
            ? "mobile"
            : designViewportPreset;
  const activeArtboard = resolveArtboardFromUrl(url, artboards);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs project workspace presence and active artboard into shared Design store
  useEffect(() => {
    setDesignHasProjectWorkspace(Boolean(activeWorkspaceRoot));
    setDesignActiveArtboard(activeArtboard);
  }, [activeWorkspaceRoot, activeArtboard]);

  const browserDefaults = useBrowserDefaults();
  // IPC interprets undefined profile ids as all profiles.
  const activeProfileId = snapshot?.profileId ?? DEFAULT_BROWSER_PROFILE_ID;
  const activeProfileName = previewProfileName(browserDefaults.profiles, activeProfileId, messages);
  const panelRect = useBrowserSurfaceStore((state) =>
    runtimeTabId ? (state.byTabId[runtimeTabId]?.rect ?? null) : null,
  );

  /** Resolves to the profile of the tab that loaded the URL, or null when nothing opened. */
  const navigateToResolvedUrl = async (resolvedUrl: string) => {
    if (isServerTab && serverSurfaceRef.current) {
      if (serverInputDisabled) return null;
      serverSurfaceRef.current.navigate(resolvedUrl);
      rememberPreviewUrl(threadRef, resolvedUrl);
      return activeProfileId;
    }
    if (runtimeTabId && previewBridge) {
      await previewBridge.navigate(runtimeTabId, resolvedUrl);
      rememberPreviewUrl(threadRef, resolvedUrl);
      focusPreviewPage(runtimeTabId);
      return activeProfileId;
    }
    const result = await openPreviewSession({ openPreview: open, threadRef, url: resolvedUrl });
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      if (isBrowserSettingsReadError(error)) {
        toastManager.add({
          type: "error",
          title: gt`Unable to open browser`,
          description: error.message,
        });
      }
    }
    return result._tag === "Success"
      ? (result.value.profileId ?? DEFAULT_BROWSER_PROFILE_ID)
      : null;
  };

  // Incognito visits stay out of the project's persisted history.
  const isHistoryProfile = (profileId: string | null) =>
    profileId !== null && profileId !== INCOGNITO_BROWSER_PROFILE_ID;

  const handleSubmitUrl = async (next: string) => {
    try {
      const resolved = resolveAddressBarInput(next, resolveSearchUrlTemplate(getClientSettings()));
      if (isHistoryProfile(await navigateToResolvedUrl(resolved))) {
        recordVisitForThread(threadRef, resolved);
      }
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not open this address`,
        description: isPreviewUrlNormalizationError(error)
          ? gt`Enter an http or https URL.`
          : (thrownErrorMessage(error, m) ?? gt`An error occurred.`),
      });
    }
  };

  const handleOpenServerUrl = async (next: string) => {
    try {
      const resolved =
        isServerTab || !previewBridge
          ? normalizePreviewUrl(next)
          : resolveDiscoveredServerUrl(threadRef.environmentId, next);
      if (isHistoryProfile(await navigateToResolvedUrl(resolved))) {
        recordVisitForThread(threadRef, next);
      }
    } catch (error) {
      toastManager.add({
        type: "error",
        title: gt`Could not open this address`,
        description: isPreviewUrlNormalizationError(error)
          ? gt`Enter an http or https URL.`
          : (thrownErrorMessage(error, m) ?? gt`An error occurred.`),
      });
    }
  };

  const handleRefresh = () => {
    if (isServerTab) serverSurfaceRef.current?.reload();
    else if (previewBridge && runtimeTabId) void previewBridge.refresh(runtimeTabId);
  };

  const handleStopLoading = () => {
    if (isServerTab) serverSurfaceRef.current?.stopLoading();
    else if (previewBridge && runtimeTabId) void previewBridge.stopLoading(runtimeTabId);
  };

  const adjustServerTab = async (change: Omit<PreviewAdjustInput, "threadId" | "tabId">) => {
    if (!tabId) return;
    const result = await adjust({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId, tabId, ...change },
    });
    if (result._tag === "Failure") {
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Unable to change the browser tab`,
        description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
      });
      return;
    }
    updatePreviewServerSnapshot(threadRef, result.value);
  };

  const serverZoomFactor = snapshot?.zoomFactor ?? DEFAULT_PREVIEW_ZOOM_FACTOR;
  const stepServerZoom = (direction: -1 | 0 | 1) => {
    const index = PREVIEW_ZOOM_LEVELS.indexOf(serverZoomFactor);
    const next =
      direction === 0
        ? DEFAULT_PREVIEW_ZOOM_FACTOR
        : PREVIEW_ZOOM_LEVELS[
            Math.min(
              Math.max((index < 0 ? 7 : index) + direction, 0),
              PREVIEW_ZOOM_LEVELS.length - 1,
            )
          ]!;
    if (next !== serverZoomFactor) void adjustServerTab({ zoomFactor: next });
  };

  const canFindInPage =
    previewBridge !== null &&
    runtimeTabId !== null &&
    desktopOverlay !== null &&
    !isServerTab &&
    !showEmptyState &&
    !isUnreachable;
  const handleFind = () => {
    if (!canFindInPage) {
      toastManager.add({ type: "info", title: gt`Find on page isn't available for this page` });
      return;
    }
    setFind((previous) => ({ tabId: runtimeTabId, requestId: (previous?.requestId ?? 0) + 1 }));
  };

  // Otherwise focus falls to the body and the next find shortcut misses the preview.
  const closeFind = () => {
    setFind(null);
    if (runtimeTabId) focusPreviewPage(runtimeTabId);
  };

  const handleZoomIn = () => {
    if (serverOwnsRendering) stepServerZoom(1);
    else if (previewBridge && runtimeTabId) void previewBridge.zoomIn(runtimeTabId);
  };

  const handleZoomOut = () => {
    if (serverOwnsRendering) stepServerZoom(-1);
    else if (previewBridge && runtimeTabId) void previewBridge.zoomOut(runtimeTabId);
  };

  const handleResetZoom = () => {
    if (serverOwnsRendering) stepServerZoom(0);
    else if (previewBridge && runtimeTabId) void previewBridge.resetZoom(runtimeTabId);
  };

  const handleToggleDeviceToolbar = () => {
    if (!runtimeTabId || !tabId) return;
    const target = { threadRef, tabId, runtimeTabId };
    if (viewport._tag !== "fill") {
      void commitBrowserViewportChange(target, FILL_PREVIEW_VIEWPORT).catch(() => undefined);
      return;
    }

    void commitBrowserViewportChange(
      target,
      browserResponsiveViewportForToggle({
        defaults: browserDefaults,
        // Only BrowserSurfaceSlot publishes a store rect; streamed tabs measure their own box.
        panelRect: isServerTab
          ? (serverSurfaceBoxRef.current?.getBoundingClientRect() ?? null)
          : panelRect,
        zoomFactor: isServerTab ? serverZoomFactor : layoutZoomFactor,
      }),
    ).catch(() => undefined);
  };

  const handleBack = () => {
    if (isServerTab) serverSurfaceRef.current?.history(-1);
    else if (previewBridge && runtimeTabId) void previewBridge.goBack(runtimeTabId);
  };

  const handleForward = () => {
    if (isServerTab) serverSurfaceRef.current?.history(1);
    else if (previewBridge && runtimeTabId) void previewBridge.goForward(runtimeTabId);
  };

  const handleOpenInBrowser = () => {
    if (!localApi || !url) return;
    // A desktop tab's localhost is the environment's; the system browser needs its own route there.
    const externalUrl = isServerTab ? url : resolveExternalServerUrl(threadRef.environmentId, url);
    void localApi.shell.openExternal(externalUrl).catch(() => undefined);
  };

  const moveTarget = alternatePreviewRuntime(
    threadRef.environmentId,
    primaryEnvironmentId,
    serverBrowser,
    desktopLoadsLoopback,
    snapshot,
  );
  const moveLabel =
    moveTarget === "server"
      ? environmentLabel === null
        ? gt`Open in the environment's browser`
        : gt`Open in ${{ environment: environmentLabel }}'s browser`
      : gt`Open on this computer`;
  const handleMoveTab = async () => {
    if (!moveTarget || !tabId || !snapshot) return;
    const result = await openPreviewSession({
      openPreview: open,
      threadRef,
      ...(url
        ? {
            url:
              moveTarget === "desktop"
                ? resolveDiscoveredServerUrl(threadRef.environmentId, url)
                : url,
          }
        : {}),
      viewport,
      ...(snapshot.profileId === undefined ? {} : { profileId: snapshot.profileId }),
      runtime: moveTarget,
    });
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Unable to move the browser tab`,
        description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
      });
      return;
    }
    useRightPanelStore.getState().openBrowser(threadRef, result.value.tabId);
    await closePreviewSession({ closePreview, snapshot, tabId, threadRef });
  };

  const handlePictureInPicture = () => {
    if (!tabId) return;
    usePreviewMiniPlayerStore.getState().open(threadRef, browserMiniPlayerSource(tabId));
    useRightPanelStore.getState().close(threadRef);
  };

  const desktopCall = (op: ((tabId: string) => Promise<void>) | undefined) => () => {
    if (op && runtimeTabId) void op(runtimeTabId).catch(() => undefined);
  };
  const moreMenuActions: PreviewMoreMenuActions | null = serverOwnsRendering
    ? {
        hardReload: () => void adjustServerTab({ hardReload: true }),
        setColorScheme: (colorScheme) => void adjustServerTab({ colorScheme }),
        zoomIn: handleZoomIn,
        zoomOut: handleZoomOut,
        resetZoom: handleResetZoom,
        clearCookies: () => void adjustServerTab({ clear: "cookies" }),
        clearCache: () => void adjustServerTab({ clear: "cache" }),
        ...(nativeServerTab && previewBridge
          ? {
              openDevTools: desktopCall(previewBridge.openDevTools),
              toggleNativePictureInPicture: () => handleNativePictureInPicture(),
              ...(canFindInPage ? { find: handleFind } : {}),
            }
          : {}),
      }
    : previewBridge
      ? {
          hardReload: desktopCall(previewBridge.hardReload),
          setColorScheme: (colorScheme) => {
            if (runtimeTabId)
              void previewBridge?.setColorScheme(runtimeTabId, colorScheme).catch(() => undefined);
          },
          zoomIn: handleZoomIn,
          zoomOut: handleZoomOut,
          resetZoom: handleResetZoom,
          clearCookies: () =>
            void previewBridge
              ?.clearCookies(threadRef.environmentId, activeProfileId)
              .catch(() => undefined),
          clearCache: () =>
            void previewBridge
              ?.clearCache(threadRef.environmentId, activeProfileId)
              .catch(() => undefined),
          openDevTools: desktopCall(previewBridge.openDevTools),
          toggleNativePictureInPicture: () => handleNativePictureInPicture(),
          ...(canFindInPage ? { find: handleFind } : {}),
        }
      : null;

  const handleNativePictureInPicture = () => {
    if (!previewBridge || !runtimeTabId) return;
    const operation = desktopOverlay?.pictureInPicture
      ? previewBridge.pictureInPicture.close
      : previewBridge.pictureInPicture.open;
    void operation(runtimeTabId).catch((error) => {
      toastManager.add({
        type: "error",
        title: gt`Unable to update popped-out preview`,
        description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
      });
    });
  };

  /** Resolves with null once the composer has the capture, or why it could not be staged. */
  const attachArtifactToChat = async (
    bridge: NonNullable<typeof previewBridge>,
    captureThreadRef: ScopedThreadRef,
    artifact: SavedCaptureArtifact,
  ): Promise<string | null> => {
    const wrongChat = gt`Open the chat this capture came from and try again.`;
    const name = artifact.path.split(/[\\/]/).pop() || "capture";
    const limit = composerRef?.current?.attachmentLimitFor(captureThreadRef, {
      name,
      type: artifact.mimeType,
    });
    if (!limit) return wrongChat;
    if ("error" in limit) return limit.error;
    // Checked before reading so an oversized recording never crosses IPC.
    if (artifact.sizeBytes > limit.maxBytes) {
      return fileAttachmentTooLargeMessage(name, limit.maxBytes, m);
    }
    const bytes = await bridge.readArtifact(artifact.id, limit.maxBytes);
    const file = new File([bytes as Uint8Array<ArrayBuffer>], name, { type: artifact.mimeType });
    const staging = composerRef?.current?.attachFilesToThread(captureThreadRef, [file]);
    if (!staging) return wrongChat;
    // The composer reports why its intake declined the file; this only keeps the toast honest.
    return (await staging) ? null : gt`The chat isn't ready to accept input right now.`;
  };

  const showSavedCaptureToast = (
    bridge: NonNullable<typeof previewBridge>,
    captureThreadRef: ScopedThreadRef,
    kind: "screenshot" | "recording",
    artifact: SavedCaptureArtifact,
  ) => {
    const savedTitle = kind === "screenshot" ? gt`Screenshot saved` : gt`Recording saved`;
    let attaching = false;
    let pathCopied = false;
    // Changed only by an outcome; the Copy path label resets without touching it.
    let status: { type: "success" | "error"; title: string; description?: string } = {
      type: "success",
      title: savedTitle,
    };
    let toastId: ReturnType<typeof toastManager.add>;

    const captureToast = () =>
      stackedThreadToast({
        type: status.type,
        title: status.title,
        description: status.description,
        actionProps: {
          children: gt`Attach to chat`,
          disabled: attaching,
          onClick: attachToChat,
        },
        data: {
          threadRef: captureThreadRef,
          additionalActions: [
            {
              id: "copy-path",
              props: {
                children: pathCopied ? gt`Copied!` : gt`Copy path`,
                disabled: pathCopied,
                onClick: copyPath,
              },
            },
          ],
          secondaryActionProps: {
            children: revealInFileExplorerLabel(navigator.platform, messages),
            onClick: () => void bridge.revealArtifact(artifact.path),
          },
          secondaryActionVariant: "outline",
        },
      });
    const renderCaptureToast = () => toastManager.update(toastId, captureToast());
    const setCaptureStatus = (
      type: "success" | "error",
      title = savedTitle,
      description?: string,
    ) => {
      status = description === undefined ? { type, title } : { type, title, description };
      renderCaptureToast();
    };
    const failureDescription = (error: unknown) =>
      thrownErrorMessage(error, m) ?? gt`An error occurred.`;

    function attachToChat() {
      if (attaching) return;
      attaching = true;
      renderCaptureToast();
      void attachArtifactToChat(bridge, captureThreadRef, artifact).then(
        (failure) => {
          attaching = false;
          if (failure === null) setCaptureStatus("success");
          else setCaptureStatus("error", gt`Unable to add to chat`, failure);
        },
        (error) => {
          attaching = false;
          setCaptureStatus("error", gt`Unable to add to chat`, failureDescription(error));
        },
      );
    }

    function copyPath() {
      // A copy failure gets its own notice so it never replaces the attach result.
      const reportCopyFailure = (description: string) =>
        toastManager.add({
          type: "error",
          title:
            kind === "screenshot"
              ? gt`Unable to copy screenshot path`
              : gt`Unable to copy recording path`,
          description,
        });
      if (!navigator.clipboard?.writeText) {
        reportCopyFailure(gt`Clipboard API unavailable.`);
        return;
      }
      void navigator.clipboard.writeText(artifact.path).then(
        () => {
          pathCopied = true;
          renderCaptureToast();
          window.setTimeout(() => {
            pathCopied = false;
            renderCaptureToast();
          }, 2_000);
        },
        (error) => reportCopyFailure(failureDescription(error)),
      );
    }

    toastId = toastManager.add(captureToast());
  };

  const handleCapture = (record: boolean) => {
    if (!previewBridge || !runtimeTabId || !tabId) return;
    const bridge = previewBridge;
    const captureThreadRef = threadRef;
    if (recordingRuntimeTabId) {
      void stopBrowserRecording(recordingRuntimeTabId).then(
        (artifact) => {
          if (artifact) showSavedCaptureToast(bridge, captureThreadRef, "recording", artifact);
        },
        (error) => {
          toastManager.add({
            type: "error",
            title: gt`Unable to stop recording`,
            description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
          });
        },
      );
      return;
    }
    if (record) {
      void startBrowserRecording(runtimeTabId, threadRef, tabId).catch((error) => {
        const description = thrownErrorMessage(error, m) ?? gt`An error occurred.`;
        if (isBrowserRecordingStartCancelledError(error)) return;
        toastManager.add({
          type: "error",
          title: gt`Unable to start recording`,
          description,
        });
      });
      return;
    }
    void bridge.captureScreenshot(runtimeTabId).then(
      (artifact) => showSavedCaptureToast(bridge, captureThreadRef, "screenshot", artifact),
      (error) => {
        toastManager.add({
          type: "error",
          title: gt`Unable to capture screenshot`,
          description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
        });
      },
    );
  };

  const handlePickElement = () => {
    if (!previewBridge || !runtimeTabId) return;
    if (pickActiveRef.current) {
      pickActiveRef.current.cancelled = true;
      void previewBridge.cancelPickElement(runtimeTabId).catch(() => undefined);
      return;
    }
    // Capture app focus before main moves it into guest webContents.
    const previouslyFocused =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const pickRequest = { cancelled: false };
    let submitted = false;
    pickActiveRef.current = pickRequest;
    setPickActive(true);
    // The guest learns only the dictation chords, never the whole keybinding config.
    const voice: DesktopPreviewAnnotationVoiceConfig = {
      sessionId: randomUUID(),
      shortcuts: effectiveShortcutsForCommand(keybindings, "composer.dictation", {
        context: { previewFocus: true, previewOpen: true, editableFocus: true },
      }),
    };
    setAnnotationVoice(voice);
    const finishPick = () => {
      const isCurrentPick = pickActiveRef.current === pickRequest;
      if (isCurrentPick) {
        pickActiveRef.current = null;
        setPickActive(false);
        setAnnotationVoice(null);
      }
      if (
        (isCurrentPick || submitted) &&
        previouslyFocused &&
        previouslyFocused.isConnected &&
        typeof previouslyFocused.focus === "function"
      ) {
        try {
          previouslyFocused.focus({ preventScroll: true });
        } catch {}
      }
    };
    const bridge = previewBridge;
    void settlePromise(async () => {
      await bridge.setAnnotationSendEnabled(
        runtimeTabId,
        Boolean(onSendAnnotation) &&
          readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope),
      );
      if (pickRequest.cancelled) return;
      // Main's WebContents.focus() cannot move the embedder's DOM focus into a guest, so key
      // presses would stay in the app; only focusing the <webview> element hands them to the page.
      focusPreviewWebview(runtimeTabId);
      const result = await bridge.pickElement(runtimeTabId, voice);
      if (!result || pickRequest.cancelled) return;
      // The accepted pick must survive further clicks, tab changes, and unmount; stop cancellation here.
      if (pickActiveRef.current === pickRequest) {
        pickActiveRef.current = null;
        setPickActive(false);
        setAnnotationVoice(null);
        submitted = true;
      }
      const { annotation: picked, submission, screenshotFailed = false } = result;
      // Send annotations even if the optional crop fails or stalls; drop failed screenshots so prompts cannot
      // claim an attachment.
      const capture = capturePreviewAnnotationScreenshot(picked);
      const cropDropped = screenshotFailed || capture.status === "failed";
      const annotation = capture.status === "failed" ? { ...picked, screenshot: null } : picked;
      if (capture.status === "captured") await readComposerImageBytes(capture.file);
      addPreviewAnnotation(threadRef, annotation);
      const pickedEl = annotation.elements[0]?.element;
      if (pickedEl) {
        const resolved = resolveElementSource(null, pickedEl.source, pickedEl.stack);
        if (resolved) setSelectedDesignSource(resolved);
        const label = pickedEl.selector || pickedEl.tagName || "element";
        const breadcrumb = pickedEl.selector ? pickedEl.selector.split(" > ").slice(-3) : [];
        setDesignSelectedElement({
          source: resolved ?? null,
          label,
          tagName: pickedEl.tagName ?? null,
          ...(breadcrumb.length > 0 ? { breadcrumb } : {}),
        });
      }
      if (cropDropped) {
        toastManager.add(
          stackedThreadToast({
            type: "error",
            title: gt`Could not capture the picked element`,
            description: gt`The annotation was kept without the screenshot.`,
          }),
        );
      }
      const screenshotFile = capture.status === "captured" ? capture.file : null;
      const image =
        screenshotFile && annotation.screenshot
          ? ({
              type: "image",
              id: annotation.id,
              name: screenshotFile.name,
              mimeType: screenshotFile.type,
              sizeBytes: screenshotFile.size,
              previewUrl: annotation.screenshot.dataUrl,
              file: screenshotFile,
            } satisfies ComposerImageAttachment)
          : null;
      if (image) {
        addImage(threadRef, image);
      }
      if (
        submission === "send" &&
        readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)
      ) {
        onSendAnnotation?.(annotation, image);
      }
    }).then(finishPick);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the preview bridge whether an element pick may send annotations
  useEffect(() => {
    if (!pickActive || !previewBridge || !runtimeTabId) return;
    void previewBridge
      .setAnnotationSendEnabled(runtimeTabId, canSendAnnotation)
      .catch(() => undefined);
  }, [canSendAnnotation, pickActive, runtimeTabId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels an in-progress element pick on the preview bridge when the tab changes or on unmount
  useEffect(() => {
    return () => {
      if (!pickActiveRef.current) return;
      pickActiveRef.current.cancelled = true;
      pickActiveRef.current = null;
      if (previewBridge && runtimeTabId) {
        void previewBridge.cancelPickElement(runtimeTabId).catch(() => undefined);
      }
      setPickActive(false);
      setAnnotationVoice(null);
    };
  }, [runtimeTabId]);

  // Subscribe only while visible; ChatView always owns URL-aware toggle-panel handling.
  const onPreviewAction = useEffectEvent(
    (action: Parameters<Parameters<typeof subscribePreviewAction>[0]>[0]) => {
      switch (action) {
        case "refresh":
          handleRefresh();
          return;
        case "back":
          handleBack();
          return;
        case "forward":
          handleForward();
          return;
        case "focus-url":
          urlInputRef.current?.focus();
          return;
        case "zoom-in":
          handleZoomIn();
          return;
        case "zoom-out":
          handleZoomOut();
          return;
        case "reset-zoom":
          handleResetZoom();
          return;
        case "find":
          handleFind();
          return;
        case "toggle-panel":
          return;
      }
    },
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to preview and desktop menu actions while the view is visible
  useEffect(() => {
    if (!visible) return;
    const unsubscribeAction = subscribePreviewAction((action) => onPreviewAction(action));
    // A focused page swallows its own keydowns, so the desktop forwards these
    // shortcuts from the guest as menu actions instead.
    const unsubscribeMenu = window.desktopBridge?.onMenuAction((action) => {
      if (action === "preview.focusUrl") onPreviewAction("focus-url");
      if (action === "preview.zoomIn") onPreviewAction("zoom-in");
      if (action === "preview.zoomOut") onPreviewAction("zoom-out");
      if (action === "preview.resetZoom") onPreviewAction("reset-zoom");
      if (action === "preview.find") onPreviewAction("find");
    });
    return () => {
      unsubscribeAction();
      unsubscribeMenu?.();
    };
  }, [visible]);

  const desktopSlotShown = Boolean(
    runtimeTabId && snapshot && !isServerTab && !showEmptyState && previewBridge,
  );
  const pageOverlays = (
    <>
      {runtimeTabId &&
      desktopOverlay &&
      !showEmptyState &&
      !isUnreachable &&
      !activeRecordingTabIds.has(runtimeTabId) ? (
        <AgentBrowserCursor
          tabId={runtimeTabId}
          zoomFactor={layoutZoomFactor}
          controller={controller}
        />
      ) : null}
      {find && canFindInPage && find.tabId === runtimeTabId ? (
        <PreviewFindBar
          key={find.tabId}
          tabId={find.tabId}
          focusRequestId={find.requestId}
          onClose={closeFind}
        />
      ) : null}
    </>
  );

  const handleDesignNavigate = useEffectEvent((nextUrl: string) => {
    void handleSubmitUrl(nextUrl);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to external design sidebar navigation requests
  useEffect(() => {
    return subscribeDesignNavigate(handleDesignNavigate);
  }, []);

  const layersRetryRef = useRef<string | null>(null);

  const countLayerNodes = (nodes: ReadonlyArray<DesignLayerNode>): number => {
    let count = 0;
    for (const node of nodes) {
      count += 1;
      if (node.children) count += countLayerNodes(node.children);
      if (count >= 12) return count;
    }
    return count;
  };

  const isNativeDesktopDesign = Boolean(!isServerTab && previewBridge?.design && runtimeTabId);

  const applyLayersResult = (
    nextLayers: ReadonlyArray<DesignLayerNode>,
    nextPages?: ReadonlyArray<DesignPageEntry>,
  ) => {
    setDesignLayers(nextLayers);
    if (nextPages && nextPages.length > 0) {
      setDesignPages(nextPages);
    }
    const firstLabel = nextLayers[0]?.label ?? "";
    const childLabel = nextLayers[0]?.children?.[0]?.label ?? "";
    const looksLoading =
      firstLabel.includes("LoadingSpinner") ||
      childLabel.includes("LoadingSpinner") ||
      countLayerNodes(nextLayers) < 4;
    if (looksLoading && layersRetryRef.current !== url) {
      layersRetryRef.current = url;
      setTimeout(() => requestDesignLayersRefresh(), 1200);
    }
  };

  const refreshDesignLayers = useEffectEvent(() => {
    if (isNativeDesktopDesign && previewBridge?.design && runtimeTabId) {
      void previewBridge.design
        .getLayers(runtimeTabId)
        .then((data) => {
          applyLayersResult(data.layers, data.pages);
        })
        .catch(() => undefined);
      return;
    }
    if (!environmentHttpBaseUrl || !snapshot) return;
    void fetch(
      designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/layers"),
      designFetchInit(
        {
          threadId: threadRef.threadId,
          tabId: snapshot.tabId,
        },
        designAuthHeaders,
      ),
    )
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          layers?: ReadonlyArray<DesignLayerNode>;
          pages?: ReadonlyArray<DesignPageEntry>;
        } | null;
        if (!data?.ok) return;
        applyLayersResult(data.layers ?? [], data.pages);
      })
      .catch(() => undefined);
  });

  const refreshDesignDiff = useEffectEvent(() => {
    if (!environmentHttpBaseUrl || !activeWorkspaceRoot) return;
    void fetch(
      designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/diff"),
      designFetchInit({ workspaceRoot: activeWorkspaceRoot }, designAuthHeaders),
    )
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          diff?: string;
        } | null;
        if (data?.ok) {
          setDesignGitDiff(data.diff ?? "");
        }
      })
      .catch(() => undefined);
  });

  const refreshDesignArtboards = useEffectEvent(async () => {
    if (!environmentHttpBaseUrl) return;
    try {
      const qs = activeWorkspaceRoot
        ? `?workspaceRoot=${encodeURIComponent(activeWorkspaceRoot)}`
        : "";
      const res = await fetch(
        `${designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards")}${qs}`,
        {
          method: "GET",
          credentials: designCredentials(designAuthHeaders),
          headers: designAuthHeaders,
        },
      );
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        artboards?: ReadonlyArray<DesignArtboardSummary>;
      } | null;
      if (data?.ok && Array.isArray(data.artboards)) {
        setDesignArtboards(data.artboards);
      }
    } catch {
      // ignore transient network errors
    }
  });

  const openArtboard = useEffectEvent((artboard: DesignArtboardSummary) => {
    if (!environmentHttpBaseUrl) return;
    writeDesignTargetPreference(designTargetScopeKey, "artboard");
    setDesignActiveArtboard(artboard);
    const fullUrl = designEndpointUrl(environmentHttpBaseUrl, artboard.url);
    void handleOpenServerUrl(fullUrl);
  });

  const createAndOpenArtboard = useEffectEvent(
    async (input: {
      readonly scope?: DesignArtboardScope;
      readonly preset?: DesignArtboardPresetId;
      readonly title?: string;
      readonly width?: number;
      readonly height?: number;
      readonly initialImageSrc?: string;
    }) => {
      if (!environmentHttpBaseUrl) return;
      const resolvedScope: DesignArtboardScope =
        input.scope === "project" && activeWorkspaceRoot
          ? "project"
          : input.scope === "studio"
            ? "studio"
            : activeWorkspaceRoot && getDesignWorkspaceState().studioScope === "project"
              ? "project"
              : activeWorkspaceRoot
                ? "project"
                : "studio";
      setCreatingArtboard(true);
      try {
        const res = await fetch(
          designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards"),
          designFetchInit(
            {
              scope: resolvedScope,
              ...(resolvedScope === "project" && activeWorkspaceRoot
                ? { workspaceRoot: activeWorkspaceRoot }
                : {}),
              ...(input.preset ? { preset: input.preset } : {}),
              ...(input.title ? { title: input.title } : {}),
              ...(typeof input.width === "number" ? { width: input.width } : {}),
              ...(typeof input.height === "number" ? { height: input.height } : {}),
              ...(input.initialImageSrc ? { initialImageSrc: input.initialImageSrc } : {}),
            },
            designAuthHeaders,
          ),
        );
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          artboard?: DesignArtboardSummary;
          error?: string;
        } | null;
        if (!res.ok || !data?.ok || !data.artboard) {
          toastManager.add({
            type: "error",
            title: gt`Could not create artboard`,
            description: data?.error ?? gt`Please try again.`,
          });
          return;
        }
        await refreshDesignArtboards();
        openArtboard(data.artboard);
      } finally {
        setCreatingArtboard(false);
      }
    },
  );

  const deleteArtboardItem = useEffectEvent(async (artboard: DesignArtboardSummary) => {
    if (!environmentHttpBaseUrl) return;
    const res = await fetch(
      designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards/delete"),
      designFetchInit(
        {
          scope: artboard.scope,
          fileName: artboard.fileName,
          ...(artboard.scope === "project" && activeWorkspaceRoot
            ? { workspaceRoot: activeWorkspaceRoot }
            : {}),
        },
        designAuthHeaders,
      ),
    ).catch(() => null);
    if (!res?.ok) return;
    if (activeArtboard?.id === artboard.id) {
      setDesignActiveArtboard(null);
      if (tabId) {
        void closePreviewSession({ closePreview, snapshot, tabId, threadRef }).catch(
          () => undefined,
        );
      }
    }
    await refreshDesignArtboards();
  });

  const saveArtboardHtmlContent = useEffectEvent(
    async (artboard: DesignArtboardSummary, html: string) => {
      if (!environmentHttpBaseUrl) return;
      await fetch(
        designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards/save"),
        designFetchInit(
          {
            scope: artboard.scope,
            fileName: artboard.fileName,
            html,
            ...(artboard.scope === "project" && activeWorkspaceRoot
              ? { workspaceRoot: activeWorkspaceRoot }
              : {}),
          },
          designAuthHeaders,
        ),
      ).catch(() => undefined);
    },
  );

  const exportActiveArtboard = useEffectEvent(async (format: DesignArtboardExportFormat) => {
    const target = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    if (!environmentHttpBaseUrl || !target) return;
    try {
      const res = await fetch(
        designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards/export"),
        designFetchInit(
          {
            scope: target.scope,
            fileName: target.fileName,
            format,
            ...(target.scope === "project" && activeWorkspaceRoot
              ? { workspaceRoot: activeWorkspaceRoot }
              : {}),
          },
          designAuthHeaders,
        ),
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        mimeType?: string;
        fileName?: string;
        dataBase64?: string;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.dataBase64 || !data.fileName) {
        toastManager.add({
          type: "error",
          title: gt`Export failed`,
          description: data?.error ?? gt`Could not export this artboard.`,
        });
        return;
      }
      const binary = atob(data.dataBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: data.mimeType ?? "application/octet-stream" });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = data.fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      toastManager.add({
        type: "success",
        title: gt`Exported ${{ fileName: data.fileName }}`,
      });
    } catch {
      toastManager.add({ type: "error", title: gt`Export failed` });
    }
  });

  const openManagedServerUrl = useEffectEvent((targetUrl: string) => {
    writeDesignTargetPreference(designTargetScopeKey, "app");
    void handleOpenServerUrl(targetUrl);
  });

  const callDesignPreviewServer = useEffectEvent(
    async (
      action: "status" | "ensure" | "stop" | "restart",
      command?: string,
      navigateOnReady = false,
    ) => {
      if (!environmentHttpBaseUrl || !activeWorkspaceRoot) return;
      try {
        const res = await fetch(
          designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/preview-server"),
          designFetchInit(
            {
              action,
              workspaceRoot: activeWorkspaceRoot,
              ...(command ? { command } : {}),
            },
            designAuthHeaders,
          ),
        );
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          server?: {
            readonly status: ManagedPreviewServerStatus;
            readonly workspaceRoot: string;
            readonly url: string | null;
            readonly port: number | null;
            readonly command: string | null;
            readonly error: string | null;
          };
        } | null;
        if (data?.ok && data.server) {
          setManagedServer(data.server);
          if (navigateOnReady && data.server.status === "running" && data.server.url) {
            autoNavigatedServerUrlRef.current = data.server.url;
            openManagedServerUrl(data.server.url);
          }
        }
      } catch {
        // Ignore transient network errors while polling or fetching status.
      }
    },
  );

  const handleUserServerAction = (
    action: "ensure" | "stop" | "restart",
    command?: string,
    navigateOnReady = false,
  ) => {
    if (!activeWorkspaceRoot) return;
    autoNavigatedServerUrlRef.current = null;
    if (action === "stop") {
      autoDisabledRootsRef.current.add(activeWorkspaceRoot);
    } else {
      autoDisabledRootsRef.current.delete(activeWorkspaceRoot);
      writeDesignTargetPreference(designTargetScopeKey, "app");
    }
    void callDesignPreviewServer(action, command, navigateOnReady);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- checks preview server status and loads artboards on Design mode entry without booting a dev server
  useEffect(() => {
    if (!designMode || !environmentHttpBaseUrl) return;
    autoNavigatedServerUrlRef.current = null;
    void Promise.resolve().then(() => {
      void refreshDesignArtboards();
      if (activeWorkspaceRoot) {
        void callDesignPreviewServer("status");
      }
    });
  }, [designMode, environmentHttpBaseUrl, activeWorkspaceRoot]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls backend until an auto-started project dev server is listening
  useEffect(() => {
    if (!designMode || managedServer?.status !== "starting" || !activeWorkspaceRoot) return;
    const timer = setInterval(() => {
      void callDesignPreviewServer("status");
    }, 700);
    return () => clearInterval(timer);
  }, [designMode, managedServer?.status, activeWorkspaceRoot]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- connects immediately if a project dev server is already running and user did not prefer artboards
  useEffect(() => {
    if (!designMode || managedServer?.status !== "running" || !managedServer.url) return;
    if (!showEmptyState && navStatus._tag !== "LoadFailed") return;
    if (readDesignTargetPreference(designTargetScopeKey) === "artboard") return;
    if (autoNavigatedServerUrlRef.current === managedServer.url) return;
    autoNavigatedServerUrlRef.current = managedServer.url;
    openManagedServerUrl(managedServer.url);
  }, [
    designMode,
    managedServer?.status,
    managedServer?.url,
    showEmptyState,
    navStatus._tag,
    designTargetScopeKey,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches live git diff when Design mode opens or workspace changes
  useEffect(() => {
    if (!designMode || !activeWorkspaceRoot) return;
    refreshDesignDiff();
  }, [designMode, activeWorkspaceRoot]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches live DOM layers from server browser when preview finishes loading in Design mode
  useEffect(() => {
    if (!designMode || !snapshot || navStatus._tag !== "Success" || loading) return;
    refreshDesignLayers();
  }, [designMode, snapshot, navStatus._tag, loading]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to manual refresh trigger from DesignLeftSidebar
  useEffect(() => {
    return subscribeDesignLayersRefresh(refreshDesignLayers);
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to artboard & layer actions from sidebar, toolbar, and chat handoff
  useEffect(() => {
    const unsubCreate = subscribeDesignCreateArtboard((input) => {
      void createAndOpenArtboard(input);
    });
    const pending = consumePendingDesignCreateArtboard();
    if (pending) {
      void Promise.resolve().then(() => {
        void createAndOpenArtboard(pending);
      });
    }
    const unsubOpen = subscribeDesignOpenArtboard((artboard) => {
      openArtboard(artboard);
    });
    const unsubDelete = subscribeDesignDeleteArtboard((artboard) => {
      void deleteArtboardItem(artboard);
    });
    const unsubExport = subscribeDesignExportArtboard((format) => {
      void exportActiveArtboard(format);
    });
    return () => {
      unsubCreate();
      unsubOpen();
      unsubDelete();
      unsubExport();
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the server browser element highlight overlay when leaving Design interaction mode
  useEffect(() => {
    if (isNativeDesktopDesign) return;
    if (!environmentHttpBaseUrl || !snapshot) return;
    if (designEditingActive) return;
    void fetch(
      designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/pick"),
      designFetchInit(
        {
          threadId: threadRef.threadId,
          tabId: snapshot.tabId,
          x: -1,
          y: -1,
        },
        designAuthHeaders,
      ),
    ).catch(() => undefined);
  }, [
    designAuthHeaders,
    designEditingActive,
    environmentHttpBaseUrl,
    isNativeDesktopDesign,
    snapshot,
    threadRef.threadId,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets Escape exit Full-Screen Live Preview back to Design Mode
  useEffect(() => {
    if (!designMode || !designFullPreview) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setDesignFullPreview(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [designFullPreview, designMode]);

  const [designSaveError, setDesignSaveError] = useState<string | null>(null);
  const [designHoverBox, setDesignHoverBox] = useState<{
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    readonly label: string | null;
  } | null>(null);
  const [designSelectedBox, setDesignSelectedBox] = useState<{
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    readonly label: string | null;
  } | null>(null);
  const [designSelectedSiblingLayout, setDesignSelectedSiblingLayout] =
    useState<DesignSiblingLayout | null>(null);

  type ServerPickedDesignElement = {
    readonly label: string;
    readonly displayName?: string | null;
    readonly componentName?: string | null;
    readonly tagName: string;
    readonly className: string | null;
    readonly alt?: string | null | undefined;
    readonly selector: string | null;
    readonly source: SourceLocation | null;
    readonly breadcrumb: ReadonlyArray<string>;
    readonly textPreview?: string | null;
    readonly textContent?: string | null;
    readonly computedStyles?: DesignElementComputedStyles | null;
    readonly rect?: {
      readonly left: number;
      readonly top: number;
      readonly width: number;
      readonly height: number;
    } | null;
    readonly siblingLayout?: DesignSiblingLayout | null;
    readonly locked?: boolean;
    readonly hidden?: boolean;
    readonly imageSrc?: string | null;
  };

  const applyPickedElement = (el: ServerPickedDesignElement) => {
    setDesignSaveError(null);
    setSelectedDesignSource(el.source ?? null);
    setDesignHoverBox(null);
    setDesignSelectedBox(el.rect ? { ...el.rect, label: el.displayName ?? el.label } : null);
    setDesignSelectedSiblingLayout(el.siblingLayout ?? null);
    setDesignSelectedElement({
      source: el.source,
      label: el.label,
      displayName: el.displayName ?? null,
      componentName: el.componentName ?? null,
      textContent: el.textContent ?? null,
      computedStyles: el.computedStyles ?? null,
      tagName: el.tagName,
      className: el.className,
      alt: el.alt ?? null,
      selector: el.selector,
      ...(el.locked ? { locked: true } : {}),
      ...(el.hidden ? { hidden: true } : {}),
      ...(el.imageSrc !== undefined ? { imageSrc: el.imageSrc } : {}),
      ...(el.breadcrumb.length > 0 ? { breadcrumb: el.breadcrumb } : {}),
    });
  };

  const handleServerDesignClick = useEffectEvent(
    (point: { readonly x: number; readonly y: number; readonly drillDown?: boolean }) => {
      if (!environmentHttpBaseUrl || !snapshot) return;
      void fetch(
        designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/pick"),
        designFetchInit(
          {
            threadId: threadRef.threadId,
            tabId: snapshot.tabId,
            x: point.x,
            y: point.y,
            ...(point.drillDown ? { drillDown: true } : {}),
          },
          designAuthHeaders,
        ),
      )
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            element?: ServerPickedDesignElement | null;
          } | null;
          if (!data?.ok || !data.element) return;
          applyPickedElement(data.element);
        })
        .catch(() => undefined);
    },
  );

  const handleServerDesignSelectLayer = useEffectEvent((selector: string) => {
    if (!selector) return;
    if (isNativeDesktopDesign && previewBridge?.design && runtimeTabId) {
      void previewBridge.design
        .selectElement(runtimeTabId, selector)
        .then((element) => {
          if (!element) return;
          applyPickedElement({
            ...element,
            computedStyles: normalizeComputedStyles(element.computedStyles),
            rect: null,
          });
        })
        .catch(() => undefined);
      return;
    }
    if (!environmentHttpBaseUrl || !snapshot) return;
    void fetch(
      designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/select"),
      designFetchInit(
        {
          threadId: threadRef.threadId,
          tabId: snapshot.tabId,
          selector,
        },
        designAuthHeaders,
      ),
    )
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          element?: ServerPickedDesignElement | null;
        } | null;
        if (!data?.ok || !data.element) return;
        applyPickedElement(data.element);
      })
      .catch(() => undefined);
  });

  const handleServerDesignViewportChange = useEffectEvent(() => {
    if (isNativeDesktopDesign || !environmentHttpBaseUrl || !snapshot) return;
    const selector = getDesignWorkspaceState().selectedElement?.selector;
    if (!selector) return;
    void fetch(
      designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/select"),
      designFetchInit(
        {
          threadId: threadRef.threadId,
          tabId: snapshot.tabId,
          selector,
          skipScroll: true,
        },
        designAuthHeaders,
      ),
    )
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          element?: ServerPickedDesignElement | null;
        } | null;
        const currentSelector = getDesignWorkspaceState().selectedElement?.selector;
        if (currentSelector !== selector) return;
        if (!data?.ok || !data.element?.rect) {
          setDesignSelectedBox(null);
          setDesignSelectedSiblingLayout(null);
          return;
        }
        setDesignSelectedBox({
          ...data.element.rect,
          label: data.element.displayName ?? data.element.label,
        });
        setDesignSelectedSiblingLayout(data.element.siblingLayout ?? null);
      })
      .catch(() => undefined);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to layer-click selection requests from DesignLeftSidebar
  useEffect(() => {
    return subscribeDesignSelectLayer(handleServerDesignSelectLayer);
  }, []);

  const designHoverRef = useRef<{ lastSentAt: number; lastX: number; lastY: number }>({
    lastSentAt: 0,
    lastX: -1,
    lastY: -1,
  });

  const handleServerDesignHover = useEffectEvent(
    (point: { readonly x: number; readonly y: number } | null) => {
      if (!environmentHttpBaseUrl || !snapshot) return;
      const state = designHoverRef.current;
      if (!point) {
        state.lastX = -1;
        state.lastY = -1;
        setDesignHoverBox(null);
        return;
      }
      const now = performance.now();
      if (Math.abs(point.x - state.lastX) < 0.004 && Math.abs(point.y - state.lastY) < 0.004) {
        return;
      }
      if (now - state.lastSentAt < 50) return;
      state.lastX = point.x;
      state.lastY = point.y;
      state.lastSentAt = now;
      void fetch(
        designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/pick"),
        designFetchInit(
          {
            threadId: threadRef.threadId,
            tabId: snapshot.tabId,
            x: point.x,
            y: point.y,
            mode: "hover",
          },
          designAuthHeaders,
        ),
      )
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            element?: {
              label: string;
              rect?: {
                readonly left: number;
                readonly top: number;
                readonly width: number;
                readonly height: number;
              } | null;
            } | null;
          } | null;
          if (!data?.ok || !data.element?.rect) {
            setDesignHoverBox(null);
            return;
          }
          setDesignHoverBox({ ...data.element.rect, label: data.element.label });
        })
        .catch(() => undefined);
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs active preview URL to external design workspace store
  useEffect(() => {
    setDesignActiveUrl(url || null);
  }, [url]);

  const mutateDesignPreview = (
    selector: string | null | undefined,
    body: {
      readonly kind:
        | "css"
        | "text"
        | "reorder-sibling"
        | "lock"
        | "hide"
        | "duplicate"
        | "delete"
        | "image";
      readonly css?: Record<string, string>;
      readonly text?: string;
      readonly direction?: "up" | "down";
      readonly toIndex?: number;
      readonly locked?: boolean;
      readonly hidden?: boolean;
      readonly imageSrc?: string;
    },
  ) => {
    if (!selector) return;
    const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    const applyMutationResponse = (
      data: {
        readonly ok?: boolean;
        readonly deleted?: boolean;
        readonly selector?: string | null;
        readonly label?: string | null;
        readonly displayName?: string | null;
        readonly tagName?: string | null;
        readonly rect?: {
          readonly left: number;
          readonly top: number;
          readonly width: number;
          readonly height: number;
        } | null;
        readonly siblingLayout?: DesignSiblingLayout | null;
        readonly computedStyles?: DesignElementComputedStyles | null;
        readonly textContent?: string | null;
        readonly locked?: boolean;
        readonly hidden?: boolean;
        readonly imageSrc?: string | null;
        readonly documentHtml?: string;
      } | null,
    ) => {
      if (!data?.ok) return;
      if (data.documentHtml && currentArtboard) {
        void saveArtboardHtmlContent(currentArtboard, data.documentHtml);
      }
      if (data.deleted) {
        setDesignSelectedElement(null);
        setDesignSelectedBox(null);
        setDesignSelectedSiblingLayout(null);
        setTimeout(() => refreshDesignLayers(), 120);
        return;
      }
      const cur = getDesignWorkspaceState().selectedElement;
      if (data.rect) {
        setDesignSelectedBox((prev) => ({
          ...data.rect!,
          label:
            data.displayName ?? data.label ?? cur?.displayName ?? cur?.label ?? prev?.label ?? null,
        }));
      }
      if (data.siblingLayout !== undefined) {
        setDesignSelectedSiblingLayout(data.siblingLayout ?? null);
      }
      if (cur) {
        setDesignSelectedElement({
          ...cur,
          ...(data.selector !== undefined ? { selector: data.selector } : {}),
          ...(data.label !== undefined && data.label !== null ? { label: data.label } : {}),
          ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
          ...(data.tagName !== undefined ? { tagName: data.tagName } : {}),
          ...(data.computedStyles !== undefined ? { computedStyles: data.computedStyles } : {}),
          ...(data.textContent !== undefined ? { textContent: data.textContent } : {}),
          ...(data.locked !== undefined ? { locked: data.locked } : {}),
          ...(data.hidden !== undefined ? { hidden: data.hidden } : {}),
          ...(data.imageSrc !== undefined ? { imageSrc: data.imageSrc } : {}),
        });
      }
      if (
        body.kind === "reorder-sibling" ||
        body.kind === "duplicate" ||
        body.kind === "lock" ||
        body.kind === "hide"
      ) {
        setTimeout(() => refreshDesignLayers(), 150);
      }
    };

    const nativeKind = body.kind;
    if (
      isNativeDesktopDesign &&
      previewBridge?.design &&
      runtimeTabId &&
      (nativeKind === "css" || nativeKind === "text" || nativeKind === "reorder-sibling")
    ) {
      void previewBridge.design
        .mutateElement(runtimeTabId, { selector, ...body, kind: nativeKind })
        .then((data) =>
          applyMutationResponse({
            ok: data.ok,
            ...(data.selector !== undefined ? { selector: data.selector } : {}),
            ...(data.computedStyles !== undefined
              ? { computedStyles: normalizeComputedStyles(data.computedStyles) }
              : {}),
            ...(data.textContent !== undefined ? { textContent: data.textContent } : {}),
          }),
        )
        .catch(() => undefined);
      return;
    }

    if (!environmentHttpBaseUrl || !snapshot) return;
    void fetch(
      designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/preview-edit"),
      designFetchInit(
        {
          threadId: threadRef.threadId,
          tabId: snapshot.tabId,
          selector,
          ...body,
          ...(currentArtboard ? { captureHtml: true } : {}),
        },
        designAuthHeaders,
      ),
    )
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          deleted?: boolean;
          selector?: string | null;
          label?: string | null;
          displayName?: string | null;
          tagName?: string | null;
          rect?: {
            readonly left: number;
            readonly top: number;
            readonly width: number;
            readonly height: number;
          } | null;
          siblingLayout?: DesignSiblingLayout | null;
          computedStyles?: DesignElementComputedStyles | null;
          textContent?: string | null;
          locked?: boolean;
          hidden?: boolean;
          imageSrc?: string | null;
          documentHtml?: string;
        } | null;
        applyMutationResponse(data);
      })
      .catch(() => undefined);
  };

  const buildDesignTarget = (
    el: NonNullable<ReturnType<typeof getDesignWorkspaceState>["selectedElement"]>,
  ) => ({
    componentName: el.componentName ?? null,
    tagName: el.tagName || "div",
    className: el.className ?? null,
    alt: el.alt ?? null,
    textPreview: el.textContent ?? null,
    selector: el.selector ?? null,
  });

  const notifyPreviewOnlyNoWorkspace = () => {
    const description = gt`No workspace folder is linked to save changes to disk.`;
    setDesignSaveError(description);
    toastManager.add({
      type: "warning",
      title: gt`Edit applied in preview only`,
      description,
    });
  };

  const recordDesignPersistOutcome = (
    summary: string,
    fallbackAt: SourceLocation | null,
    outcome: DesignApplyOutcome,
    updateSource = true,
    refreshLayers = true,
    elementLabel?: string | null,
  ) => {
    setDesignSaveError(null);
    if (updateSource && outcome.resolvedAt && outcome.status !== "css-fallback") {
      setSelectedDesignSource(outcome.resolvedAt);
    }
    const readableSummary = humanizeDesignChange(summary, elementLabel);
    if (outcome.snapshots.length > 0) {
      pushDesignEditHistory({ summary: readableSummary, files: outcome.snapshots });
    }
    const at = outcome.resolvedAt ?? fallbackAt;
    recordVisualEdit({
      file: at?.file ?? "live-preview",
      line: at?.line ?? 1,
      summary: readableSummary,
      technicalSummary: summary,
      ...(elementLabel ? { elementLabel } : {}),
    });
    refreshDesignDiff();
    if (refreshLayers) {
      setTimeout(() => refreshDesignLayers(), 250);
    }
  };

  const handleNativeDesktopElementSelected = useEffectEvent(
    (element: Omit<ServerPickedDesignElement, "rect">) => {
      applyPickedElement({ ...element, rect: null });
    },
  );

  const handleDesignReorderBlocked = useEffectEvent((reason: string) => {
    setDesignSaveError(reason);
    toastManager.add({
      type: "info",
      title: reason,
    });
  });

  const applyDesignBlockReorder = useEffectEvent(
    (
      fromIndex: number,
      toIndex: number,
      preMoveElement?: ReturnType<typeof getDesignWorkspaceState>["selectedElement"],
      alreadyMutatedInPreview = false,
    ) => {
      const el =
        preMoveElement ?? getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
      if (!el || fromIndex === toIndex) return;
      const at = el.source ?? selectedDesignSource;
      setSelectedDesignSource(null);
      if (!alreadyMutatedInPreview) {
        mutateDesignPreview(el.selector, { kind: "reorder-sibling", toIndex });
      }
      const summary = `reorder block (${fromIndex + 1} -> ${toIndex + 1})`;
      if (activeArtboard || getDesignWorkspaceState().activeArtboard) {
        const elementLabel = el.displayName ?? el.label ?? undefined;
        recordVisualEdit({
          file: (activeArtboard ?? getDesignWorkspaceState().activeArtboard)!.fileName,
          line: 1,
          summary,
          technicalSummary: summary,
          ...(elementLabel ? { elementLabel } : {}),
        });
        return;
      }
      if (!activeWorkspaceRoot) {
        notifyPreviewOnlyNoWorkspace();
        return;
      }
      postDesignApply(
        environmentHttpBaseUrl,
        {
          kind: "reorder-sibling",
          workspaceRoot: activeWorkspaceRoot,
          ...(url ? { previewUrl: url } : {}),
          ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
          target: buildDesignTarget(el),
          fromIndex,
          toIndex,
        },
        (outcome) =>
          recordDesignPersistOutcome(
            summary,
            at,
            outcome,
            false,
            true,
            el.displayName ?? el.label ?? el.tagName ?? null,
          ),
        designAuthHeaders,
        (reason) => {
          setDesignSaveError(reason);
          const currentSelector =
            getDesignWorkspaceState().selectedElement?.selector ?? el.selector;
          if (currentSelector) {
            mutateDesignPreview(currentSelector, { kind: "reorder-sibling", toIndex: fromIndex });
          }
        },
      );
    },
  );

  const handleNativeDesktopDragCommit = useEffectEvent(
    (payload: {
      readonly kind?: "translate" | "reorder" | "reorder-blocked" | undefined;
      readonly selector: string;
      readonly translateX: number;
      readonly translateY: number;
      readonly fromIndex?: number | undefined;
      readonly toIndex?: number | undefined;
      readonly blockedReason?: string | undefined;
      readonly element: Omit<ServerPickedDesignElement, "rect">;
    }) => {
      if (payload.kind === "reorder-blocked") {
        handleDesignReorderBlocked(
          payload.blockedReason ??
            gt`Dynamic list item: style freely here, or ask AI to change structure`,
        );
        return;
      }
      if (
        payload.kind === "reorder" &&
        typeof payload.fromIndex === "number" &&
        typeof payload.toIndex === "number"
      ) {
        const preMoveTarget = {
          source: payload.element.source,
          label: payload.element.label,
          displayName: payload.element.displayName ?? null,
          componentName: payload.element.componentName ?? null,
          textContent: payload.element.textContent ?? null,
          computedStyles: payload.element.computedStyles ?? null,
          tagName: payload.element.tagName,
          className: payload.element.className,
          alt: payload.element.alt ?? null,
          selector: payload.selector,
          ...(payload.element.breadcrumb.length > 0
            ? { breadcrumb: payload.element.breadcrumb }
            : {}),
        };
        applyPickedElement({ ...payload.element, rect: null });
        applyDesignBlockReorder(payload.fromIndex, payload.toIndex, preMoveTarget, true);
        return;
      }
      applyPickedElement({ ...payload.element, rect: null });
      const el = getDesignWorkspaceState().selectedElement;
      if (!el) return;
      if (!activeWorkspaceRoot) {
        notifyPreviewOnlyNoWorkspace();
        return;
      }
      const summary = `move (${payload.translateX}px, ${payload.translateY}px)`;
      const at = el.source ?? selectedDesignSource;
      postDesignApply(
        environmentHttpBaseUrl,
        {
          kind: "style",
          workspaceRoot: activeWorkspaceRoot,
          ...(url ? { previewUrl: url } : {}),
          ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
          target: buildDesignTarget(el),
          css: {
            transform: `translate(${payload.translateX}px, ${payload.translateY}px)`,
            ...(payload.element.tagName === "span" || payload.element.tagName === "a"
              ? { display: "inline-block" }
              : {}),
          },
        },
        (outcome) =>
          recordDesignPersistOutcome(
            summary,
            at,
            outcome,
            true,
            false,
            el.displayName ?? el.label ?? el.tagName ?? null,
          ),
        designAuthHeaders,
        setDesignSaveError,
      );
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- re-syncs server-browser selection box when returning from Preview or Interact mode
  useEffect(() => {
    if (isNativeDesktopDesign || !designEditingActive) return;
    handleServerDesignViewportChange();
  }, [designEditingActive, isNativeDesktopDesign]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pushes Blocks/Freeform drag mode updates to native Electron webview without tearing down the selection overlay
  useEffect(() => {
    const designApi = previewBridge?.design;
    if (!isNativeDesktopDesign || !designApi || !runtimeTabId || !designEditingActive) return;
    void designApi.setMode(runtimeTabId, true, designDragMode).catch(() => undefined);
  }, [designDragMode, designEditingActive, isNativeDesktopDesign, runtimeTabId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs native Electron webview Design overlay lifecycle and IPC events
  useEffect(() => {
    const designApi = previewBridge?.design;
    if (!isNativeDesktopDesign || !designApi || !runtimeTabId) return;
    void designApi
      .setMode(runtimeTabId, designEditingActive, getDesignWorkspaceState().dragMode)
      .catch(() => undefined);
    if (!designEditingActive) return;
    const unsubSelected = designApi.onElementSelected((eventTabId, element) => {
      if (eventTabId !== runtimeTabId) return;
      handleNativeDesktopElementSelected({
        ...element,
        computedStyles: normalizeComputedStyles(element.computedStyles),
      });
    });
    const unsubDrag = designApi.onDragCommit((eventTabId, payload) => {
      if (eventTabId !== runtimeTabId) return;
      handleNativeDesktopDragCommit({
        ...payload,
        element: {
          ...payload.element,
          computedStyles: normalizeComputedStyles(payload.element.computedStyles),
        },
      });
    });
    return () => {
      unsubSelected();
      unsubDrag();
      void designApi
        .setMode(runtimeTabId, false, getDesignWorkspaceState().dragMode)
        .catch(() => undefined);
    };
  }, [designEditingActive, isNativeDesktopDesign, runtimeTabId]);

  const applyDesignCss = (css: Record<string, string>, summary: string) => {
    const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
    if (!el) {
      toastManager.add({ type: "info", title: gt`Click an element on the canvas first.` });
      return;
    }
    if (el.locked) {
      toastManager.add({ type: "info", title: gt`Layer is locked. Unlock it to edit.` });
      return;
    }
    mutateDesignPreview(el.selector, { kind: "css", css });
    const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    const elementLabel = el.displayName ?? el.label ?? el.tagName ?? null;
    if (currentArtboard) {
      recordVisualEdit({
        file: currentArtboard.fileName,
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    const at = el.source ?? selectedDesignSource;
    if (!activeWorkspaceRoot) {
      notifyPreviewOnlyNoWorkspace();
      return;
    }
    postDesignApply(
      environmentHttpBaseUrl,
      {
        kind: "style",
        workspaceRoot: activeWorkspaceRoot,
        ...(url ? { previewUrl: url } : {}),
        ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
        target: buildDesignTarget(el),
        css,
      },
      (outcome) => recordDesignPersistOutcome(summary, at, outcome, true, false, elementLabel),
      designAuthHeaders,
      setDesignSaveError,
    );
  };

  const applyDesignText = (nextText: string) => {
    const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
    if (!el) {
      toastManager.add({ type: "info", title: gt`Click an element on the canvas first.` });
      return;
    }
    if (el.locked) {
      toastManager.add({ type: "info", title: gt`Layer is locked. Unlock it to edit.` });
      return;
    }
    const previousText = el.textContent ?? null;
    mutateDesignPreview(el.selector, { kind: "text", text: nextText });
    const summary = `edit text -> "${nextText.slice(0, 40)}"`;
    const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    const elementLabel = el.displayName ?? el.label ?? el.tagName ?? null;
    if (currentArtboard) {
      recordVisualEdit({
        file: currentArtboard.fileName,
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    const at = el.source ?? selectedDesignSource;
    if (!activeWorkspaceRoot) {
      notifyPreviewOnlyNoWorkspace();
      return;
    }
    postDesignApply(
      environmentHttpBaseUrl,
      {
        kind: "text",
        workspaceRoot: activeWorkspaceRoot,
        ...(url ? { previewUrl: url } : {}),
        ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
        target: buildDesignTarget(el),
        value: nextText,
        ...(previousText ? { was: previousText } : {}),
      },
      (outcome) => recordDesignPersistOutcome(summary, at, outcome, false, true, elementLabel),
      designAuthHeaders,
      setDesignSaveError,
    );
  };

  const applyDesignReorder = (direction: "up" | "down") => {
    const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
    if (!el) {
      toastManager.add({ type: "info", title: gt`Click an element on the canvas first.` });
      return;
    }
    const at = el.source ?? selectedDesignSource;
    const elementLabel = el.displayName ?? el.label ?? el.tagName ?? null;
    setSelectedDesignSource(null);
    mutateDesignPreview(el.selector, { kind: "reorder-sibling", direction });
    const summary = `reorder sibling ${direction}`;
    const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    if (currentArtboard) {
      recordVisualEdit({
        file: currentArtboard.fileName,
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    if (!activeWorkspaceRoot) {
      notifyPreviewOnlyNoWorkspace();
      return;
    }
    postDesignApply(
      environmentHttpBaseUrl,
      {
        kind: "reorder-sibling",
        workspaceRoot: activeWorkspaceRoot,
        ...(url ? { previewUrl: url } : {}),
        ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
        target: buildDesignTarget(el),
        direction,
      },
      (outcome) => recordDesignPersistOutcome(summary, at, outcome, false, true, elementLabel),
      designAuthHeaders,
      setDesignSaveError,
    );
  };

  const applyDesignLayerAction = useEffectEvent(
    (selector: string, action: DesignLayerActionKind) => {
      if (!selector) return;
      if (action === "lock") {
        const cur = getDesignWorkspaceState().selectedElement;
        const nextLocked = cur?.selector === selector ? !cur.locked : undefined;
        mutateDesignPreview(selector, {
          kind: "lock",
          ...(nextLocked !== undefined ? { locked: nextLocked } : {}),
        });
      } else if (action === "hide") {
        const cur = getDesignWorkspaceState().selectedElement;
        const nextHidden = cur?.selector === selector ? !cur.hidden : undefined;
        mutateDesignPreview(selector, {
          kind: "hide",
          ...(nextHidden !== undefined ? { hidden: nextHidden } : {}),
        });
      } else if (action === "duplicate") {
        mutateDesignPreview(selector, { kind: "duplicate" });
      } else if (action === "delete") {
        mutateDesignPreview(selector, { kind: "delete" });
      }
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to layer action triggers from DesignLeftSidebar and DesignInspectorBar
  useEffect(() => {
    return subscribeDesignLayerAction(applyDesignLayerAction);
  }, []);

  const applyDesignImageSrc = (imageSrc: string) => {
    const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
    if (!el?.selector) return;
    mutateDesignPreview(el.selector, { kind: "image", imageSrc });
  };

  const handleRefineWithAi = () => {
    const current = getDesignWorkspaceState();
    const recentContext = formatRecentVisualEditsContext();
    if (recentContext) {
      clearRecentVisualEdits();
    }
    const targetLine = current.selectedElement?.source
      ? `Selected element: ${current.selectedElement.displayName ?? current.selectedElement.label ?? "element"} at ${current.selectedElement.source.file}:${current.selectedElement.source.line}`
      : current.selectedElement?.label
        ? `Selected element: ${current.selectedElement.label}`
        : "Scope: current page";
    const prompt = [
      `[Refine Design Mode layout, viewport: ${activeDesignViewportPreset}${url ? `, url: ${url}` : ""}]`,
      targetLine,
      recentContext,
      "Please refine and structure these visual edits cleanly into proper responsive layout containers (flex/grid alignment, consistent spacing, no broken overlap) while preserving the exact visual intent.",
    ]
      .filter(Boolean)
      .join("\n\n");
    beginDesignAiReview("Refine with AI", designGitDiff);
    setShowAiDiffPreview(false);
    requestDesignPrompt(prompt);
  };

  const handleServerDesignDragEnd = useEffectEvent(
    (delta: { readonly dx: number; readonly dy: number }) => {
      const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
      if (!el || el.locked) return;
      const cssZoom =
        typeof el.computedStyles?.cssZoom === "number" && el.computedStyles.cssZoom > 0
          ? el.computedStyles.cssZoom
          : 1;
      const nextX = (el.computedStyles?.translateX ?? 0) + Math.round(delta.dx / cssZoom);
      const nextY = (el.computedStyles?.translateY ?? 0) + Math.round(delta.dy / cssZoom);
      applyDesignCss(
        { transform: `translate(${nextX}px, ${nextY}px)` },
        `move (${nextX}px, ${nextY}px)`,
      );
    },
  );

  const handleServerDesignResizeEnd = useEffectEvent(
    (next: { readonly width: number; readonly height: number }) => {
      const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
      if (!el || el.locked) return;
      const w = Math.max(12, Math.round(next.width));
      const h = Math.max(12, Math.round(next.height));
      applyDesignCss({ width: `${w}px`, height: `${h}px` }, `resize (${w}×${h}px)`);
    },
  );

  const applyArtboardViewportPreset = useEffectEvent(
    (preset: "fit" | "1:1" | "4:5" | "16:9" | "a4") => {
      if (!tabId || !runtimeTabId) return;
      const target = { threadRef, tabId, runtimeTabId };
      const nextViewport =
        preset === "fit"
          ? FILL_PREVIEW_VIEWPORT
          : preset === "1:1"
            ? { _tag: "freeform" as const, width: 1080, height: 1080 }
            : preset === "4:5"
              ? { _tag: "freeform" as const, width: 1080, height: 1350 }
              : preset === "16:9"
                ? { _tag: "freeform" as const, width: 1920, height: 1080 }
                : { _tag: "freeform" as const, width: 794, height: 1123 };
      if (isServerTab) {
        serverSurfaceRef.current?.viewport(nextViewport);
      }
      void commitBrowserViewportChange(target, nextViewport).catch(() => undefined);
    },
  );

  const lastAppliedServerDesignVersionRef = useRef(0);
  const lastServerOutcomeAtRef = useRef<string | null>(null);
  const suppressOutboundDesignSyncRef = useRef(false);

  const applyDesignViewportPreset = useEffectEvent((preset: DesignViewportPreset) => {
    setDesignViewportPreset(preset);
    if (!tabId || !runtimeTabId) return;
    const target = { threadRef, tabId, runtimeTabId };
    const nextViewport =
      preset === "fill"
        ? FILL_PREVIEW_VIEWPORT
        : preset === "desktop"
          ? { _tag: "freeform" as const, width: 1280, height: 800 }
          : preset === "tablet"
            ? { _tag: "freeform" as const, width: 768, height: 1024 }
            : { _tag: "freeform" as const, width: 390, height: 844 };
    if (isServerTab) {
      serverSurfaceRef.current?.viewport(nextViewport);
    }
    void commitBrowserViewportChange(target, nextViewport).catch(() => undefined);
  });

  const applyInboundDesignState = useEffectEvent((incoming: SandboxDesignSessionState) => {
    if (incoming.version <= lastAppliedServerDesignVersionRef.current) return;
    lastAppliedServerDesignVersionRef.current = incoming.version;
    suppressOutboundDesignSyncRef.current = true;
    try {
      if (getDesignWorkspaceState().mode !== incoming.mode) {
        setDesignWorkspaceMode(incoming.mode);
      }
      if (getDesignWorkspaceState().dragMode !== incoming.dragMode) {
        setDesignDragMode(incoming.dragMode);
      }
      if (incoming.viewport !== activeDesignViewportPreset) {
        applyDesignViewportPreset(incoming.viewport);
      }
      const currentSelector = getDesignWorkspaceState().selectedElement?.selector ?? null;
      const nextSelector = incoming.selectedElement?.selector ?? null;
      if (nextSelector !== currentSelector) {
        if (incoming.selectedElement) {
          setDesignSelectedElement({
            label:
              incoming.selectedElement.componentName ??
              incoming.selectedElement.tagName ??
              incoming.selectedElement.selector,
            tagName: incoming.selectedElement.tagName,
            componentName: incoming.selectedElement.componentName ?? null,
            className: incoming.selectedElement.className ?? null,
            textContent: incoming.selectedElement.textPreview ?? null,
            selector: incoming.selectedElement.selector,
            source: incoming.selectedElement.source ?? null,
          });
        } else {
          setDesignSelectedElement(null);
        }
      }
      const nextOutcomeAt = incoming.lastOutcome?.updatedAt ?? null;
      if (nextOutcomeAt && nextOutcomeAt !== lastServerOutcomeAtRef.current) {
        lastServerOutcomeAtRef.current = nextOutcomeAt;
        refreshDesignDiff();
        setTimeout(() => refreshDesignLayers(), 200);
      }
    } finally {
      queueMicrotask(() => {
        suppressOutboundDesignSyncRef.current = false;
      });
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to server-sent Design Mode control events from MCP tools
  useEffect(() => {
    if (!environmentHttpBaseUrl) return;
    const controller = new AbortController();
    const eventsUrl = `${designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/events")}?threadId=${encodeURIComponent(threadRef.threadId)}`;
    void (async () => {
      try {
        const res = await fetch(eventsUrl, {
          method: "GET",
          credentials: designCredentials(designAuthHeaders),
          headers: designAuthHeaders,
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const dataLine = frame
              .split("\n")
              .find((line) => line.startsWith("data:"))
              ?.slice(5)
              .trim();
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine) as SandboxDesignSessionState;
              if (parsed && typeof parsed.version === "number") {
                applyInboundDesignState(parsed);
              }
            } catch {
              // Ignore malformed SSE frame.
            }
          }
        }
      } catch {
        // Ignore abort / disconnect errors.
      }
    })();
    return () => {
      controller.abort();
    };
  }, [designAuthHeaders, environmentHttpBaseUrl, threadRef.threadId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs local Design Mode UI state to server for sandbox_design_status
  useEffect(() => {
    if (!environmentHttpBaseUrl || suppressOutboundDesignSyncRef.current) return;
    const patch = {
      mode: designMode ? ("design" as const) : ("code" as const),
      dragMode: designDragMode,
      viewport: activeDesignViewportPreset,
      previewUrl: url || null,
      tabId: snapshot?.tabId ?? null,
      workspaceRoot: activeWorkspaceRoot ?? null,
      selectedElement:
        selectedDesignElement && selectedDesignElement.selector
          ? {
              selector: selectedDesignElement.selector,
              tagName: selectedDesignElement.tagName ?? "*",
              componentName: selectedDesignElement.componentName ?? null,
              className: selectedDesignElement.className ?? null,
              textPreview: selectedDesignElement.textContent ?? null,
              source: selectedDesignElement.source ?? null,
            }
          : null,
    };
    void fetch(
      designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/state"),
      designFetchInit({ threadId: threadRef.threadId, patch }, designAuthHeaders),
    )
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          state?: { version?: number };
        } | null;
        if (data?.ok && typeof data.state?.version === "number") {
          lastAppliedServerDesignVersionRef.current = Math.max(
            lastAppliedServerDesignVersionRef.current,
            data.state.version,
          );
        }
      })
      .catch(() => undefined);
  }, [
    activeDesignViewportPreset,
    activeWorkspaceRoot,
    designAuthHeaders,
    designDragMode,
    designMode,
    environmentHttpBaseUrl,
    selectedDesignElement,
    snapshot?.tabId,
    threadRef.threadId,
    url,
  ]);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-background"
      data-thread-key={scopedThreadKey(threadRef)}
      data-preview-view
    >
      {pickActive && runtimeTabId && annotationVoice ? (
        <PreviewAnnotationSpeech
          key={annotationVoice.sessionId}
          threadRef={threadRef}
          tabId={runtimeTabId}
          config={annotationVoice}
          keybindings={keybindings}
        />
      ) : null}
      {designMode ? (
        <DesignCanvasToolbar
          url={url}
          activeViewport={activeDesignViewportPreset}
          activeViewportWidth={viewport._tag === "fill" ? null : viewport.width}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          agentWorking={agentWorking}
          managedServerStatus={managedServer?.status ?? "idle"}
          onStartServer={
            activeWorkspaceRoot
              ? () => {
                  handleUserServerAction("ensure", customCommandDraft.trim() || undefined, true);
                }
              : undefined
          }
          onRestartServer={
            activeWorkspaceRoot
              ? () => {
                  handleUserServerAction("restart", customCommandDraft.trim() || undefined, true);
                }
              : undefined
          }
          onStopServer={
            activeWorkspaceRoot
              ? () => {
                  handleUserServerAction("stop");
                }
              : undefined
          }
          onNavigate={(next) => void handleSubmitUrl(next)}
          onReload={handleRefresh}
          onSelectViewport={(preset) => {
            applyDesignViewportPreset(preset);
          }}
          onSelectArtboardViewport={
            activeArtboard
              ? (preset) => {
                  applyArtboardViewportPreset(preset);
                }
              : undefined
          }
          onExportArtboard={
            activeArtboard
              ? (format) => {
                  void exportActiveArtboard(format);
                }
              : undefined
          }
          onRefineWithAi={handleRefineWithAi}
          onUndo={() => {
            const entry = popDesignUndo();
            if (!entry || !activeWorkspaceRoot) return;
            postDesignApply(
              environmentHttpBaseUrl,
              {
                kind: "restore",
                workspaceRoot: activeWorkspaceRoot,
                files: entry.files.map((f) => ({ path: f.path, content: f.before })),
              },
              () => {
                refreshDesignDiff();
                setTimeout(() => refreshDesignLayers(), 250);
                const sel = getDesignWorkspaceState().selectedElement?.selector;
                if (sel) setTimeout(() => handleServerDesignSelectLayer(sel), 350);
              },
              designAuthHeaders,
            );
          }}
          onRedo={() => {
            const entry = popDesignRedo();
            if (!entry || !activeWorkspaceRoot) return;
            postDesignApply(
              environmentHttpBaseUrl,
              {
                kind: "restore",
                workspaceRoot: activeWorkspaceRoot,
                files: entry.files.map((f) => ({ path: f.path, content: f.after })),
              },
              () => {
                refreshDesignDiff();
                setTimeout(() => refreshDesignLayers(), 250);
                const sel = getDesignWorkspaceState().selectedElement?.selector;
                if (sel) setTimeout(() => handleServerDesignSelectLayer(sel), 350);
              },
              designAuthHeaders,
            );
          }}
        />
      ) : (
        <PreviewChromeRow
          url={url}
          loading={loading || serverStreamPending}
          canGoBack={canGoBack && !serverInputDisabled}
          canGoForward={canGoForward && !serverInputDisabled}
          refreshDisabled={refreshDisabled || serverInputDisabled}
          inputDisabled={serverInputDisabled}
          urlInputRef={urlInputRef}
          onBack={handleBack}
          onForward={handleForward}
          onRefresh={handleRefresh}
          onStopLoading={handleStopLoading}
          onSubmit={(next) => void handleSubmitUrl(next)}
          onOpenInBrowser={tabId ? handleOpenInBrowser : undefined}
          onCapture={previewBridge && tabId && !isServerTab ? handleCapture : undefined}
          captureDisabled={!desktopOverlay || isUnreachable}
          recording={recordingRuntimeTabId !== null}
          onPictureInPicture={
            tabId && (isServerTab || previewBridge) ? handlePictureInPicture : undefined
          }
          pictureInPictureDisabled={
            isUnreachable || (!isServerTab && !desktopOverlay?.hasWebContents)
          }
          onPickElement={previewBridge && tabId && !isServerTab ? handlePickElement : undefined}
          pickActive={pickActive}
          pickDisabled={!tabId || isUnreachable}
          pickDisabledReason={
            isUnreachable
              ? gt`Page didn't load. Pick is unavailable until the page renders`
              : undefined
          }
          leadingActions={
            activeProfileId !== browserDefaults.profileId ? (
              <SharedTooltipTrigger
                render={<Badge variant="outline" className="max-w-28 shrink-0" />}
                label={activeProfileName}
              >
                <span className="truncate">{activeProfileName}</span>
              </SharedTooltipTrigger>
            ) : null
          }
          trailingActions={
            moreMenuActions ? (
              <PreviewMoreMenu
                enabled={
                  runtimeTabId !== null &&
                  (serverOwnsRendering || (desktopOverlay?.hasWebContents ?? false))
                }
                actions={moreMenuActions}
                {...(moveTarget
                  ? { move: { label: moveLabel, onMove: () => void handleMoveTab() } }
                  : {})}
                profileName={activeProfileName}
                findShortcutLabel={shortcutLabelForCommand(keybindings, "preview.find", {
                  context: { previewFocus: true },
                })}
                zoomFactor={
                  serverOwnsRendering ? serverZoomFactor : (desktopOverlay?.zoomFactor ?? 1)
                }
                colorScheme={
                  serverOwnsRendering
                    ? (snapshot?.colorScheme ?? "system")
                    : (desktopOverlay?.colorScheme ?? "system")
                }
                deviceToolbarVisible={viewport._tag !== "fill"}
                onToggleDeviceToolbar={handleToggleDeviceToolbar}
                nativePictureInPicture={desktopOverlay?.pictureInPicture ?? false}
              />
            ) : null
          }
        />
      )}
      {designMode && !designFullPreview && aiReview.status !== "idle" ? (
        <div
          data-sandbox-ai-review-banner
          className="flex flex-col border-b border-primary/30 bg-primary/8 px-3 py-1.5 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-medium text-foreground">
              {aiReview.status === "running"
                ? gt`AI is structuring your design (${{ label: aiReview.promptLabel ?? "prompt" }})…`
                : gt`AI changes applied (${{ label: aiReview.promptLabel ?? "prompt" }}): review before continuing`}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {aiReview.status === "ready" ? (
                <button
                  type="button"
                  onClick={() => {
                    refreshDesignDiff();
                    setShowAiDiffPreview((prev) => !prev);
                  }}
                  className="rounded border border-border bg-background px-2 py-0.5 text-2xs font-medium text-foreground hover:bg-muted"
                >
                  {showAiDiffPreview ? gt`Hide diff` : gt`Review diff`}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setShowAiDiffPreview(false);
                  clearDesignAiReview();
                }}
                className="rounded bg-primary px-2 py-0.5 text-2xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                {aiReview.status === "ready" ? gt`Keep` : gt`Dismiss`}
              </button>
            </div>
          </div>
          {showAiDiffPreview && aiReview.status === "ready" ? (
            <pre className="mt-1.5 max-h-44 overflow-auto rounded border border-border/70 bg-background/90 p-2 font-mono text-2xs leading-relaxed text-muted-foreground">
              {designGitDiff || gt`No git diff detected yet. Click Review diff again to refresh.`}
            </pre>
          ) : null}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col",
            designMode && !designFullPreview && "bg-muted/35 p-2.5",
          )}
        >
          <div
            ref={serverBodyRef}
            className={cn(
              "relative min-h-0 flex-1 overflow-hidden",
              designMode &&
                !designFullPreview &&
                "rounded-xl border border-border/80 bg-background shadow-md",
            )}
          >
            {runtimeTabId && snapshot && isServerTab ? (
              <>
                {viewport._tag !== "fill" && !showEmptyState && !isUnreachable ? (
                  <div className="absolute inset-x-0 top-0 z-10">
                    <BrowserDeviceToolbar
                      setting={viewport}
                      width={serverToolbarWidth}
                      aspectRatio={
                        serverAspectRatioLocked ? viewport.width / viewport.height : null
                      }
                      onAspectRatioChange={(ratio) => setServerAspectRatioLocked(ratio !== null)}
                      onChange={(setting) =>
                        commitBrowserViewportChange(
                          { threadRef, tabId: snapshot.tabId, runtimeTabId },
                          setting,
                        )
                      }
                    />
                  </div>
                ) : null}
                <div
                  ref={serverSurfaceBoxRef}
                  className={cn(
                    "absolute inset-x-0 bottom-0",
                    (showEmptyState || isUnreachable) && "invisible",
                  )}
                  style={{ top: viewport._tag !== "fill" ? BROWSER_DEVICE_TOOLBAR_HEIGHT : 0 }}
                >
                  <ServerBrowserSurface
                    key={runtimeTabId}
                    ref={serverSurfaceRef}
                    environmentId={threadRef.environmentId}
                    threadId={threadRef.threadId}
                    tabId={snapshot.tabId}
                    pdfUrl={
                      navStatus._tag === "Success"
                        ? previewPdfAssetUrl(url, environmentHttpBaseUrl)
                        : null
                    }
                    visible={visible}
                    onFirstFrame={() => setServerStreamSettledTabId(runtimeTabId)}
                    onNoFrames={() => setServerStreamSettledTabId(runtimeTabId)}
                    onControl={(control) =>
                      setServerControlledTabId(control?.controller === "you" ? runtimeTabId : null)
                    }
                    onPopup={(popupTabId) => showPreviewPopup(threadRef, popupTabId, "panel")}
                    {...(designEditingActive && environmentHttpBaseUrl
                      ? {
                          designDragMode,
                          designSiblingLayout: loading ? null : designSelectedSiblingLayout,
                          designElementLocked: Boolean(selectedDesignElement?.locked),
                          onDesignClick: handleServerDesignClick,
                          onDesignHover: handleServerDesignHover,
                          onDesignDragEnd: handleServerDesignDragEnd,
                          onDesignResizeEnd: handleServerDesignResizeEnd,
                          onDesignBlockReorder: ({ fromIndex, toIndex }) =>
                            applyDesignBlockReorder(fromIndex, toIndex),
                          onDesignReorderBlocked: handleDesignReorderBlocked,
                          onDesignViewportChange: handleServerDesignViewportChange,
                          designHoverBox: loading ? null : designHoverBox,
                          designSelectedBox: loading ? null : designSelectedBox,
                        }
                      : {})}
                    // Stays connected under the empty state so a URL picked there reaches the page.
                    className="absolute inset-0 h-full w-full"
                  />
                </div>
              </>
            ) : runtimeTabId && snapshot && !showEmptyState ? (
              previewBridge ? (
                <BrowserSurfaceSlot
                  key={runtimeTabId}
                  tabId={runtimeTabId}
                  visible={visible && !isUnreachable}
                  className="absolute inset-0 h-full w-full"
                >
                  {pageOverlays}
                </BrowserSurfaceSlot>
              ) : (
                <div className="flex h-full items-center justify-center p-8 text-center">
                  <p className="max-w-sm text-sm text-muted-foreground">
                    <T>This tab is open in the T3 Code desktop app.</T>
                  </p>
                </div>
              )
            ) : null}
            {showEmptyState ? (
              designMode ? (
                <div
                  data-sandbox-design-empty
                  className="flex h-full flex-col items-center justify-center gap-6 overflow-y-auto p-8 text-center scrollbar-gutter-both"
                >
                  {managedServer?.status === "starting" ? (
                    <div className="flex max-w-sm flex-col items-center gap-2">
                      <h2 className="text-sm font-semibold text-foreground">
                        <T>Starting your app preview…</T>
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        <T>
                          Launching this project’s dev server on its own local port so Design Mode
                          stays isolated.
                        </T>
                      </p>
                      {managedServer.command ? (
                        <code className="rounded-md border border-border/70 bg-muted/60 px-2.5 py-1 font-mono text-3xs text-muted-foreground">
                          {managedServer.command}
                        </code>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <div className="flex max-w-md flex-col gap-1">
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                          <T>What would you like to design?</T>
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          {activeWorkspaceRoot ? (
                            <T>
                              Open your live app to edit UI components, or create a standalone
                              artboard for posters and graphics.
                            </T>
                          ) : (
                            <T>
                              Create a blank artboard for posters, slides, or graphics in your
                              personal studio.
                            </T>
                          )}
                        </p>
                      </div>

                      <div
                        className={cn(
                          "grid w-full gap-3 text-left",
                          activeWorkspaceRoot
                            ? "max-w-xl grid-cols-1 sm:grid-cols-2"
                            : "max-w-sm grid-cols-1",
                        )}
                      >
                        {activeWorkspaceRoot ? (
                          <div className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-card/85 p-4 shadow-xs">
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center gap-2">
                                <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                  <GlobeIcon className="size-3.5" />
                                </span>
                                <span className="text-xs font-semibold text-foreground">
                                  <T>Live App</T>
                                </span>
                              </div>
                              <p className="text-2xs text-muted-foreground">
                                {managedServer?.error ? (
                                  managedServer.error
                                ) : (
                                  <T>Inspect and edit your running app’s components and routes.</T>
                                )}
                              </p>
                            </div>
                            {managedServer?.status === "error" ||
                            managedServer?.status === "no-script" ? (
                              <form
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  handleUserServerAction(
                                    "ensure",
                                    customCommandDraft.trim() || undefined,
                                    true,
                                  );
                                }}
                                className="flex items-center gap-1.5"
                              >
                                <input
                                  type="text"
                                  value={customCommandDraft}
                                  onChange={(event) => setCustomCommandDraft(event.target.value)}
                                  placeholder={gt`npm run dev`}
                                  aria-label={gt`Dev server command`}
                                  className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 font-mono text-2xs text-foreground outline-none focus:border-primary"
                                />
                                <button
                                  type="submit"
                                  className="h-8 shrink-0 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                                >
                                  <T>Start</T>
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  handleUserServerAction(
                                    "ensure",
                                    customCommandDraft.trim() || undefined,
                                    true,
                                  );
                                }}
                                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                              >
                                <PlayIcon className="size-3" />
                                <span>
                                  <T>Open live app</T>
                                </span>
                              </button>
                            )}
                          </div>
                        ) : null}

                        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-card/85 p-4 shadow-xs">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2">
                              <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                <LayoutTemplateIcon className="size-3.5" />
                              </span>
                              <span className="text-xs font-semibold text-foreground">
                                <T>Blank Artboard</T>
                              </span>
                            </div>
                            <p className="text-2xs text-muted-foreground">
                              <T>Self-contained HTML canvas with live reload and 1-click export.</T>
                            </p>
                          </div>
                          <div className="flex flex-col gap-2">
                            <button
                              type="button"
                              disabled={creatingArtboard}
                              onClick={() =>
                                void createAndOpenArtboard({
                                  scope: activeWorkspaceRoot ? "project" : "studio",
                                  preset: "4:5",
                                })
                              }
                              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/60 hover:bg-muted disabled:opacity-50"
                            >
                              <FileImageIcon className="size-3.5" />
                              <span>
                                <T>New artboard</T>
                              </span>
                            </button>
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  { id: "1:1", label: gt`1:1 Square` },
                                  { id: "4:5", label: gt`4:5 Poster` },
                                  { id: "16:9", label: gt`16:9 Slide` },
                                  { id: "og", label: gt`OG 1200×630` },
                                ] as const
                              ).map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  disabled={creatingArtboard}
                                  onClick={() =>
                                    void createAndOpenArtboard({
                                      scope: activeWorkspaceRoot ? "project" : "studio",
                                      preset: preset.id,
                                    })
                                  }
                                  className="rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 text-3xs font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:bg-muted hover:text-foreground disabled:opacity-50"
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      {artboards.length > 0 ||
                      (activeWorkspaceRoot &&
                        ((configuredUrls && configuredUrls.length > 0) ||
                          recentHistoryEntries.length > 0)) ? (
                        <div className="flex w-full max-w-xl flex-col items-center gap-2">
                          <span className="text-3xs font-medium tracking-wider text-muted-foreground uppercase">
                            <T>Recent</T>
                          </span>
                          <div className="flex flex-wrap justify-center gap-1.5">
                            {artboards.slice(0, 4).map((artboard) => (
                              <button
                                key={artboard.id}
                                type="button"
                                onClick={() => openArtboard(artboard)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-card/70 px-2.5 py-1 text-2xs text-foreground transition-colors hover:border-primary/60 hover:bg-muted"
                              >
                                <FileImageIcon className="size-3 text-muted-foreground" />
                                <span className="max-w-36 truncate">{artboard.title}</span>
                                <span className="font-mono text-3xs text-muted-foreground">
                                  {artboard.width}×{artboard.height}
                                </span>
                              </button>
                            ))}
                            {activeWorkspaceRoot
                              ? [
                                  ...(configuredUrls ?? []),
                                  ...recentHistoryEntries.map((entry) => entry.url),
                                ]
                                  .filter(
                                    (value, index, arr) =>
                                      arr.indexOf(value) === index &&
                                      !value.includes("/api/sandbox-design/artboard-file/"),
                                  )
                                  .slice(0, 3)
                                  .map((candidateUrl) => (
                                    <button
                                      key={candidateUrl}
                                      type="button"
                                      onClick={() => openManagedServerUrl(candidateUrl)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-card/70 px-2.5 py-1 font-mono text-2xs text-muted-foreground transition-colors hover:border-primary/60 hover:bg-muted hover:text-foreground"
                                    >
                                      <GlobeIcon className="size-3" />
                                      <span className="max-w-48 truncate">{candidateUrl}</span>
                                    </button>
                                  ))
                              : null}
                          </div>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ) : (
                <PreviewEmptyState
                  threadRef={threadRef}
                  environmentId={threadRef.environmentId}
                  configuredUrls={configuredUrls}
                  recentEntries={recentHistoryEntries}
                  onRemoveRecent={(url) => removeUrlForThread(threadRef, url)}
                  onOpenUrl={(next) => void handleOpenServerUrl(next)}
                />
              )
            ) : null}
            {snapshot && desktopOverlay ? (
              <ZoomIndicator zoomFactor={desktopOverlay.zoomFactor} />
            ) : null}
            {desktopSlotShown ? null : pageOverlays}
            {navStatus._tag === "LoadFailed" && navStatus.download ? (
              <div className="absolute inset-0 z-10 bg-background">
                <ServerTabFileNotShown
                  threadRef={threadRef}
                  tabId={snapshot?.tabId ?? ""}
                  url={navStatus.url}
                  download={navStatus.download}
                />
              </div>
            ) : navStatus._tag === "LoadFailed" ? (
              <div className="absolute inset-0 z-10 bg-background">
                {designMode ? (
                  <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
                    <h2 className="text-sm font-semibold text-foreground">
                      <T>App preview isn’t reachable yet</T>
                    </h2>
                    <p className="max-w-sm text-xs text-muted-foreground">
                      <T>
                        Start your local dev server or pick another route in the top bar, then
                        retry.
                      </T>
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRefresh}
                        className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                      >
                        <T>Retry connection</T>
                      </button>
                      {activeWorkspaceRoot && managedServer?.status !== "starting" ? (
                        <button
                          type="button"
                          onClick={() => {
                            handleUserServerAction(
                              managedServer?.status === "running" ? "restart" : "ensure",
                              customCommandDraft.trim() || undefined,
                              true,
                            );
                          }}
                          className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                        >
                          {managedServer?.status === "running" ? (
                            <T>Restart app server</T>
                          ) : (
                            <T>Start app server</T>
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <PreviewUnreachable
                    url={navStatus.url}
                    code={navStatus.code}
                    description={navStatus.description}
                    onReload={handleRefresh}
                    {...(moveTarget === "server"
                      ? { move: { label: moveLabel, onMove: () => void handleMoveTab() } }
                      : {})}
                  />
                )}
              </div>
            ) : null}
            {designMode && !designFullPreview ? <DesignFloatingComposer /> : null}
          </div>
          {designMode && !designFullPreview ? (
            <div
              data-sandbox-design-breadcrumb
              className="mt-2 flex h-6 shrink-0 items-center justify-between gap-3 rounded-lg border border-border/60 bg-card/85 px-2.5 font-mono text-3xs text-muted-foreground"
            >
              <span className="truncate">
                {selectedDesignElement?.breadcrumb && selectedDesignElement.breadcrumb.length > 0
                  ? selectedDesignElement.breadcrumb.join(" › ")
                  : (selectedDesignElement?.displayName ??
                    selectedDesignElement?.label ??
                    gt`Click any element on the canvas to inspect`)}
              </span>
              <span className="shrink-0">
                {viewport._tag === "fill" ? gt`Fill` : `${viewport.width}px`}
                {" · "}
                {gt`Auto-saved`}
              </span>
            </div>
          ) : null}
        </div>
        {designMode && !designFullPreview ? (
          <Suspense fallback={null}>
            <DesignInspectorBar
              selectedKey={selectedDesignElement?.selector ?? selectedDesignElement?.label ?? null}
              selectedSource={effectiveDesignSource}
              selectedLabel={selectedDesignElement?.label ?? null}
              selectedDisplayName={selectedDesignElement?.displayName ?? null}
              selectedComponentName={selectedDesignElement?.componentName ?? null}
              selectedText={selectedDesignElement?.textContent ?? null}
              selectedStyles={selectedDesignElement?.computedStyles ?? null}
              selectedTagName={selectedDesignElement?.tagName ?? null}
              selectedLocked={Boolean(selectedDesignElement?.locked)}
              selectedHidden={Boolean(selectedDesignElement?.hidden)}
              selectedImageSrc={selectedDesignElement?.imageSrc ?? null}
              {...(selectedDesignElement?.breadcrumb
                ? { selectedBreadcrumb: selectedDesignElement.breadcrumb }
                : {})}
              pickActive={
                pickActive ||
                (designMode &&
                  designInteractionMode === "design" &&
                  (isServerTab || isNativeDesktopDesign))
              }
              activeWorkspaceRoot={activeWorkspaceRoot}
              saveError={designSaveError}
              onDismissSaveError={() => setDesignSaveError(null)}
              gitDiffSummary={designGitDiff || null}
              onRefreshDiff={refreshDesignDiff}
              onPickElement={() => {
                if (previewBridge && tabId && !isServerTab && !isNativeDesktopDesign) {
                  handlePickElement();
                } else {
                  setDesignInteractionMode("design");
                }
              }}
              onApplyCss={applyDesignCss}
              onApplyText={applyDesignText}
              onReorderSibling={applyDesignReorder}
              onLayerAction={(action) => {
                const selector = selectedDesignElement?.selector;
                if (selector) applyDesignLayerAction(selector, action);
              }}
              onReplaceImage={applyDesignImageSrc}
              onClose={() => {
                setDesignWorkspaceMode("code");
                useRightPanelStore.getState().setMaximized(threadRef, false);
              }}
            />
          </Suspense>
        ) : null}
      </div>
    </div>
  );
}
