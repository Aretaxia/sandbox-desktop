import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { m } from "~/i18n/messages";
import { useAtomValue } from "@effect/atom-react";
import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
} from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type {
  DesktopPreviewAnnotationVoiceConfig,
  DesktopPreviewScreenshotArtifact,
  EnvironmentId,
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
  PROVIDER_SEND_TURN_MAX_FILE_BYTES,
  type PreviewAdjustInput,
  type ProjectId,
} from "@t3tools/contracts";
import {
  normalizePreviewUrl,
  isPreviewUrlNormalizationError,
  resolveAddressBarInput,
  previewPdfAssetUrl,
  resolveSearchUrlTemplate,
} from "@t3tools/shared/preview";
import { PaletteIcon } from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { Suspense, lazy, useEffect, useEffectEvent, useRef, useState } from "react";
import { buildInsertSnippet } from "@sandbox/design/live-edit/insert-presets";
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
  clearDesignCanvasDocumentState,
  consumePendingDesignCreateArtboard,
  consumePendingDesignOpenArtboard,
  getDesignWorkspaceState,
  markDesignAiReviewReady,
  popDesignRedo,
  popDesignUndo,
  pushDesignEditHistory,
  recordDesignDiagnostic,
  requestDesignInspectorTab,
  requestDesignLayersRefresh,
  requestDesignPrompt,
  setDesignActiveArtboard,
  setDesignActiveHomeTargetKey,
  setDesignActiveLiveServerSummary,
  setDesignActiveUrl,
  setDesignArtboards,
  setDesignDragMode,
  setDesignFullPreview,
  setDesignHasActiveCanvas,
  setDesignHasProjectWorkspace,
  setDesignInteractionMode,
  setDesignInsertDrag,
  setDesignLayers,
  setDesignPages,
  setDesignReturnThreadRef,
  setDesignSelectedElement,
  setDesignWorkspaceMode,
  subscribeDesignCreateArtboard,
  subscribeDesignDecomposeLayers,
  subscribeDesignDeleteArtboard,
  subscribeDesignExportArtboard,
  subscribeDesignInsert,
  subscribeDesignLayerAction,
  subscribeDesignLayersRefresh,
  subscribeDesignNavigate,
  subscribeDesignOpenArtboard,
  subscribeDesignOpenLiveApp,
  subscribeDesignReturnHome,
  subscribeDesignReplaceImage,
  subscribeDesignSelectLayer,
  subscribeDesignSelectTarget,
  type DesignInsertOptions,
  type DesignSidebarTarget,
  useDesignActiveArtboard,
  useDesignAgentWorking,
  useDesignAiReview,
  useDesignArtboards,
  useDesignCanRedo,
  useDesignCanUndo,
  useDesignDiagnostics,
  useDesignDragMode,
  useDesignFullPreview,
  useDesignInsertDrag,
  useDesignInteractionMode,
  useDesignSelectedElement,
  useDesignWorkspaceMode,
  type DesignArtboardExportFormat,
  type DesignArtboardPresetId,
  type DesignArtboardScope,
  type DesignArtboardSummary,
  type DesignEditHistoryFile,
  type DesignElementComputedStyles,
  type DesignLayerActionKind,
  type DesignLayerNode,
  type DesignPageEntry,
  isDesignPrototypePreset,
} from "@sandbox/design/react/designWorkspaceStore";
import type {
  DesignViewportPreset,
  ManagedPreviewServerStatus,
} from "../design/DesignCanvasToolbar";
import type { DesignCanvasToolId } from "../design/DesignToolRail";
import type { DesignHomeTarget } from "../design/DesignHome";
import { readDesignTargetState, writeDesignTargetState } from "./designTargetState";
import { subscribeDesignEvents } from "./designEventsClient";

import type { FabricArtboardHandle } from "../design/FabricArtboardCanvas";
import type { PrototypeCanvasHandle } from "../design/PrototypeCanvas";

const FabricArtboardCanvas = lazy(() =>
  import("../design/FabricArtboardCanvas").then((mod) => ({
    default: mod.FabricArtboardCanvas,
  })),
);

const PrototypeCanvas = lazy(() =>
  import("../design/PrototypeCanvas").then((mod) => ({
    default: mod.PrototypeCanvas,
  })),
);

const DesignHome = lazy(() =>
  import("../design/DesignHome").then((mod) => ({ default: mod.DesignHome })),
);
const DesignToolRail = lazy(() =>
  import("../design/DesignToolRail").then((mod) => ({ default: mod.DesignToolRail })),
);
const DesignFloatingComposer = lazy(() =>
  import("../design/DesignFloatingComposer").then((mod) => ({
    default: mod.DesignFloatingComposer,
  })),
);

const DesignCanvasToolbar = lazy(() =>
  import("../design/DesignCanvasToolbar").then((mod) => ({ default: mod.DesignCanvasToolbar })),
);
const DesignRightPanel = lazy(() =>
  import("../design/DesignRightPanel").then((mod) => ({
    default: mod.DesignRightPanel,
  })),
);

import {
  BROWSER_HISTORY_MAX_ENTRIES_PER_PROJECT,
  recordVisitForThread,
  removeUrlForThread,
  useProjectRecentHistory,
  useThreadRecentHistory,
} from "~/browserHistoryStore";
import { useScratchProject } from "~/hooks/useScratchProject";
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
import { lockedViewportAspectRatio } from "~/browser/browserDeviceToolbarState";
import { BROWSER_DEVICE_TOOLBAR_HEIGHT } from "~/browser/browserViewportLayout";
import { useBrowserLayoutZoomFactor } from "~/browser/useBrowserLayoutZoomFactor";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { isBrowserSettingsReadError } from "~/browser/openFileInPreview";
import { PreviewFileNotShown, PreviewUnreachable } from "./PreviewUnreachable";
import type { MessageResolver } from "~/i18n/messages";
import { revealInFileExplorerLabel } from "./fileExplorerLabel";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { BrowserSurfaceSlot } from "~/browser/BrowserSurfaceSlot";
import {
  alternatePreviewRuntime,
  useDesktopLoadsLoopback,
  useRendersServerTabNatively,
} from "~/browser/previewRuntime";
import {
  ServerBrowserSurface,
  type DesignCrossContainerDropPreview,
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
  type SavedBrowserRecording,
  useActiveBrowserRecordingTabIds,
} from "~/browser/browserRecording";
import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { useComposerHandleContext } from "~/composerHandleContext";
import { fileAttachmentTooLargeMessage } from "@t3tools/client-runtime/state/attachments";
import { observeResize } from "~/lib/observeResize";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

type SavedCaptureArtifact = Pick<
  DesktopPreviewScreenshotArtifact | SavedBrowserRecording,
  "id" | "path" | "mimeType" | "sizeBytes"
> &
  Pick<SavedBrowserRecording, "blob">;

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

function measureImageDimensions(
  src: string,
): Promise<{ readonly width: number; readonly height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(null), 3000);
    img.onload = () => {
      window.clearTimeout(timer);
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      if (!(nw > 0 && nh > 0)) {
        resolve(null);
        return;
      }
      const maxDim = 2048;
      const minDim = 120;
      let width = nw;
      let height = nh;
      const largest = Math.max(width, height);
      if (largest > maxDim) {
        const scale = maxDim / largest;
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const smallest = Math.min(width, height);
      if (smallest < minDim) {
        const scale = minDim / smallest;
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      resolve({
        width: Math.max(120, Math.min(4096, width)),
        height: Math.max(120, Math.min(4096, height)),
      });
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

interface DesignApplyDiagnosticContext {
  readonly action?: string | undefined;
  readonly targetLabel?: string | null | undefined;
  readonly selector?: string | null | undefined;
  readonly at?: SourceLocation | null | undefined;
}

function formatDesignActionLabel(kind: unknown): string {
  switch (kind) {
    case "style":
      return m(msg("Style edit"));
    case "move":
    case "reorder-sibling":
      return m(msg("Drag & drop"));
    case "insert":
      return m(msg("Insert block"));
    case "text":
      return m(msg("Inline text"));
    case "remove-class":
      return m(msg("Remove class"));
    case "duplicate":
      return m(msg("Duplicate layer"));
    case "delete":
      return m(msg("Delete layer"));
    case "restore":
      return m(msg("Undo / Redo"));
    case "image":
      return m(msg("Image edit"));
    default:
      return m(msg("Design edit"));
  }
}

function formatShortFileLocation(file?: string | null, line?: number | null): string | null {
  if (!file) return null;
  const base = file.split(/[\\/]/).pop() || file;
  return typeof line === "number" && Number.isFinite(line) ? `${base}:${line}` : base;
}

function formatDesignDiagnosticDetails(input: {
  readonly targetLabel?: string | null | undefined;
  readonly selector?: string | null | undefined;
  readonly file?: string | null | undefined;
  readonly line?: number | null | undefined;
  readonly reason: string;
}): string {
  const parts: string[] = [];
  const target = input.targetLabel?.trim();
  const selector = input.selector?.trim();
  if (target && selector && target !== selector) {
    parts.push(`Target: ${target} (${selector})`);
  } else if (target || selector) {
    parts.push(`Target: ${target || selector}`);
  }
  const fileLoc = formatShortFileLocation(input.file, input.line);
  if (fileLoc) {
    parts.push(`File: ${fileLoc}`);
  }
  parts.push(`Reason: ${input.reason}`);
  return parts.join(" · ");
}

function postDesignApply(
  environmentHttpBaseUrl: string | null,
  body: Record<string, unknown>,
  onSuccess: (outcome: DesignApplyOutcome) => void,
  authHeaders?: Record<string, string>,
  onError?: (reason: string) => void,
  diagnosticContext?: DesignApplyDiagnosticContext,
): Promise<void> {
  const action = diagnosticContext?.action ?? formatDesignActionLabel(body.kind);
  const bodyTarget =
    body.target && typeof body.target === "object"
      ? (body.target as {
          readonly tagName?: string | null;
          readonly componentName?: string | null;
          readonly selector?: string | null;
        })
      : null;
  const bodyAt =
    body.at && typeof body.at === "object"
      ? (body.at as { readonly file?: string; readonly line?: number })
      : null;
  const targetLabel =
    diagnosticContext?.targetLabel ?? bodyTarget?.componentName ?? bodyTarget?.tagName ?? null;
  const fallbackSelector = diagnosticContext?.selector ?? bodyTarget?.selector ?? null;
  const fallbackFile = diagnosticContext?.at?.file ?? bodyAt?.file ?? null;
  const fallbackLine = diagnosticContext?.at?.line ?? bodyAt?.line ?? null;

  if (!environmentHttpBaseUrl) {
    const reason = m(
      msg("Not connected to the workspace server, so this edit stays in the live preview only."),
    );
    const description = formatDesignDiagnosticDetails({
      targetLabel,
      selector: fallbackSelector,
      file: fallbackFile,
      line: fallbackLine,
      reason,
    });
    recordDesignDiagnostic({
      source: "persist",
      status: "preview-only",
      action,
      targetLabel,
      selector: fallbackSelector,
      file: fallbackFile,
      line: fallbackLine,
      reason,
    });
    onError?.(`${action} (${m(msg("preview only"))}): ${description}`);
    toastManager.add({
      type: "warning",
      title: `${action}: ${m(msg("preview only"))}`,
      description,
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
      const resolvedFile = data?.resolvedAt?.file ?? data?.written?.[0] ?? fallbackFile;
      const resolvedLine = data?.resolvedAt?.line ?? fallbackLine;
      const resolvedSelector = data?.selector ?? fallbackSelector;

      if (!res.ok || !data?.ok) {
        const rawReason =
          data?.reason?.trim() ||
          (!res.ok
            ? `Workspace server returned HTTP ${res.status} while saving to disk.`
            : m(msg("Could not match this element to a writable source file.")));
        const previewOnly =
          data?.status === "unmatched" ||
          data?.status === "skipped" ||
          rawReason.startsWith("Applied live in preview");
        const description = formatDesignDiagnosticDetails({
          targetLabel,
          selector: resolvedSelector,
          file: resolvedFile,
          line: resolvedLine,
          reason: rawReason,
        });
        recordDesignDiagnostic({
          source: "persist",
          status: previewOnly ? "preview-only" : "failed",
          action,
          targetLabel,
          selector: resolvedSelector,
          file: resolvedFile,
          line: resolvedLine,
          reason: rawReason,
          detail: typeof body.kind === "string" ? body.kind : undefined,
        });
        const alertSummary = `${action} (${previewOnly ? m(msg("preview only")) : m(msg("save failed"))}): ${description}`;
        onError?.(alertSummary);
        toastManager.add({
          type: previewOnly ? "warning" : "error",
          title: previewOnly
            ? `${action}: ${m(msg("preview only"))}`
            : `${action}: ${m(msg("could not save to disk"))}`,
          description,
        });
        return;
      }
      const isCssFallback = data.status === "css-fallback" || data.mode === "css-fallback";
      if (isCssFallback) {
        const fallbackReason =
          data.fallbackReason?.trim() ||
          m(
            msg(
              "Static JSX match was unavailable, so styles were written to the fallback CSS file.",
            ),
          );
        const description = formatDesignDiagnosticDetails({
          targetLabel,
          selector: resolvedSelector,
          file: resolvedFile,
          line: resolvedLine,
          reason: fallbackReason,
        });
        recordDesignDiagnostic({
          source: "persist",
          status: "css-fallback",
          action,
          targetLabel,
          selector: resolvedSelector,
          file: resolvedFile,
          line: resolvedLine,
          reason: fallbackReason,
        });
        toastManager.add({
          type: "info",
          title: `${action}: ${m(msg("saved via CSS fallback"))}`,
          description,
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
      const reason =
        thrownErrorMessage(error) ??
        m(msg("Network request to the workspace server failed before saving."));
      const description = formatDesignDiagnosticDetails({
        targetLabel,
        selector: fallbackSelector,
        file: fallbackFile,
        line: fallbackLine,
        reason,
      });
      recordDesignDiagnostic({
        source: "persist",
        status: "failed",
        action,
        targetLabel,
        selector: fallbackSelector,
        file: fallbackFile,
        line: fallbackLine,
        reason,
      });
      onError?.(`${action} (${m(msg("save failed"))}): ${description}`);
      toastManager.add({
        type: "error",
        title: `${action}: ${m(msg("save failed"))}`,
        description,
      });
    }
  };
  designApplyQueue = designApplyQueue.then(run, run);
  return designApplyQueue;
}

function normalizeComputedStyles(
  styles:
    | {
        readonly display?: string | undefined;
        readonly flexDirection?: string | undefined;
        readonly flexWrap?: string | undefined;
        readonly alignItems?: string | undefined;
        readonly justifyContent?: string | undefined;
        readonly gridColumns?: number | undefined;
        readonly fontFamily?: string | undefined;
        readonly fontSize?: string | undefined;
        readonly fontWeight?: string | undefined;
        readonly lineHeight?: string | undefined;
        readonly letterSpacing?: string | undefined;
        readonly textAlign?: string | undefined;
        readonly color?: string | undefined;
        readonly backgroundColor?: string | undefined;
        readonly padding?: string | undefined;
        readonly paddingX?: string | undefined;
        readonly paddingY?: string | undefined;
        readonly margin?: string | undefined;
        readonly marginX?: string | undefined;
        readonly marginY?: string | undefined;
        readonly gap?: string | undefined;
        readonly borderRadius?: string | undefined;
        readonly borderWidth?: string | undefined;
        readonly borderColor?: string | undefined;
        readonly boxShadow?: string | undefined;
        readonly opacity?: string | undefined;
        readonly width?: string | undefined;
        readonly height?: string | undefined;
        readonly position?: string | undefined;
        readonly overflow?: string | undefined;
        readonly objectFit?: string | undefined;
        readonly translateX?: number | undefined;
        readonly translateY?: number | undefined;
        readonly scale?: number | undefined;
        readonly rotate?: number | undefined;
        readonly cssZoom?: number | undefined;
      }
    | null
    | undefined,
): DesignElementComputedStyles | null {
  if (!styles) return null;
  return {
    ...(styles.display !== undefined ? { display: styles.display } : {}),
    ...(styles.flexDirection !== undefined ? { flexDirection: styles.flexDirection } : {}),
    ...(styles.flexWrap !== undefined ? { flexWrap: styles.flexWrap } : {}),
    ...(styles.alignItems !== undefined ? { alignItems: styles.alignItems } : {}),
    ...(styles.justifyContent !== undefined ? { justifyContent: styles.justifyContent } : {}),
    ...(styles.gridColumns !== undefined ? { gridColumns: styles.gridColumns } : {}),
    ...(styles.fontFamily !== undefined ? { fontFamily: styles.fontFamily } : {}),
    ...(styles.fontSize !== undefined ? { fontSize: styles.fontSize } : {}),
    ...(styles.fontWeight !== undefined ? { fontWeight: styles.fontWeight } : {}),
    ...(styles.lineHeight !== undefined ? { lineHeight: styles.lineHeight } : {}),
    ...(styles.letterSpacing !== undefined ? { letterSpacing: styles.letterSpacing } : {}),
    ...(styles.textAlign !== undefined ? { textAlign: styles.textAlign } : {}),
    ...(styles.color !== undefined ? { color: styles.color } : {}),
    ...(styles.backgroundColor !== undefined ? { backgroundColor: styles.backgroundColor } : {}),
    ...(styles.padding !== undefined ? { padding: styles.padding } : {}),
    ...(styles.paddingX !== undefined ? { paddingX: styles.paddingX } : {}),
    ...(styles.paddingY !== undefined ? { paddingY: styles.paddingY } : {}),
    ...(styles.margin !== undefined ? { margin: styles.margin } : {}),
    ...(styles.marginX !== undefined ? { marginX: styles.marginX } : {}),
    ...(styles.marginY !== undefined ? { marginY: styles.marginY } : {}),
    ...(styles.gap !== undefined ? { gap: styles.gap } : {}),
    ...(styles.borderRadius !== undefined ? { borderRadius: styles.borderRadius } : {}),
    ...(styles.borderWidth !== undefined ? { borderWidth: styles.borderWidth } : {}),
    ...(styles.borderColor !== undefined ? { borderColor: styles.borderColor } : {}),
    ...(styles.boxShadow !== undefined ? { boxShadow: styles.boxShadow } : {}),
    ...(styles.opacity !== undefined ? { opacity: styles.opacity } : {}),
    ...(styles.width !== undefined ? { width: styles.width } : {}),
    ...(styles.height !== undefined ? { height: styles.height } : {}),
    ...(styles.position !== undefined ? { position: styles.position } : {}),
    ...(styles.overflow !== undefined ? { overflow: styles.overflow } : {}),
    ...(styles.objectFit !== undefined ? { objectFit: styles.objectFit } : {}),
    ...(styles.translateX !== undefined ? { translateX: styles.translateX } : {}),
    ...(styles.translateY !== undefined ? { translateY: styles.translateY } : {}),
    ...(styles.scale !== undefined ? { scale: styles.scale } : {}),
    ...(styles.rotate !== undefined ? { rotate: styles.rotate } : {}),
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
  const [activeCanvasTool, setActiveCanvasTool] = useState<DesignCanvasToolId>("select");
  const canUndo = useDesignCanUndo();
  const canRedo = useDesignCanRedo();
  const aiReview = useDesignAiReview();
  const agentWorking = useDesignAgentWorking();
  const artboards = useDesignArtboards();
  const selectedDesignElement = useDesignSelectedElement();
  const [selectedDesignSource, setSelectedDesignSource] = useState<SourceLocation | null>(null);
  const [designViewportPreset, setDesignViewportPreset] = useState<DesignViewportPreset>("fill");
  const [designGitDiff, setDesignGitDiff] = useState<string>("");
  const [designSaveError, setDesignSaveError] = useState<string | null>(null);
  const designDiagnostics = useDesignDiagnostics();
  const [showAiDiffPreview, setShowAiDiffPreview] = useState(false);
  const [managedServer, setManagedServer] = useState<{
    readonly status: ManagedPreviewServerStatus;
    readonly workspaceRoot: string;
    readonly url: string | null;
    readonly port: number | null;
    readonly command: string | null;
    readonly error: string | null;
  } | null>(null);
  const autoDisabledRootsRef = useRef<Set<string>>(new Set());
  const autoNavigatedServerUrlRef = useRef<string | null>(null);
  const [userRequestedServerStartRoot, setUserRequestedServerStartRoot] = useState<string | null>(
    null,
  );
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
  const setComposerPrompt = useComposerDraftStore((store) => store.setPrompt);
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
  const { scratchWorkspaceRootFor } = useScratchProject();
  const threadWorkspaceRoot =
    threadShell?.worktreePath ?? draftThread?.worktreePath ?? threadProject?.workspaceRoot ?? null;
  const currentThreadHomeScope = `${scopedThreadKey(threadRef)}:${threadWorkspaceRoot ?? ""}`;
  const [trackedThreadHomeScope, setTrackedThreadHomeScope] =
    useState<string>(currentThreadHomeScope);
  const [designHomeTargetOverride, setDesignHomeTargetOverride] = useState<DesignHomeTarget | null>(
    null,
  );
  if (trackedThreadHomeScope !== currentThreadHomeScope) {
    setTrackedThreadHomeScope(currentThreadHomeScope);
    setDesignHomeTargetOverride(null);
  }
  const threadIsScratch =
    threadProject !== null &&
    threadProject !== undefined &&
    isScratchProject(threadProject, scratchWorkspaceRootFor(threadProject.environmentId));
  const fallbackProjectTitle =
    threadProject?.title ?? threadWorkspaceRoot?.split("/").filter(Boolean).pop() ?? gt`Project`;
  const defaultDesignHomeTarget: DesignHomeTarget =
    threadWorkspaceRoot && threadProject && !threadIsScratch
      ? {
          kind: "project",
          projectKey: scopedProjectKey(
            scopeProjectRef(threadProject.environmentId, threadProject.id),
          ),
          environmentId: threadProject.environmentId,
          projectId: threadProject.id,
          workspaceRoot: threadWorkspaceRoot,
          title: threadProject.title,
        }
      : threadWorkspaceRoot && !threadIsScratch
        ? {
            kind: "project",
            projectKey: threadWorkspaceRoot,
            environmentId: threadRef.environmentId,
            projectId: threadShell?.projectId ?? draftThread?.projectId ?? ("default" as ProjectId),
            workspaceRoot: threadWorkspaceRoot,
            title: fallbackProjectTitle,
          }
        : {
            kind: "studio",
            projectKey: "__studio__",
            workspaceRoot: null,
            title: gt`Studio`,
          };
  const activeDesignHomeTarget = designHomeTargetOverride ?? defaultDesignHomeTarget;
  const effectiveDesignProject =
    useProject(
      activeDesignHomeTarget.kind === "project"
        ? {
            environmentId: activeDesignHomeTarget.environmentId,
            projectId: activeDesignHomeTarget.projectId,
          }
        : null,
    ) ?? threadProject;
  const projectRecentHistory = useProjectRecentHistory(effectiveDesignProject ?? null, 8);
  const activeWorkspaceRoot =
    designMode && designHomeTargetOverride !== null
      ? designHomeTargetOverride.workspaceRoot
      : threadWorkspaceRoot;
  const [trackedWorkspaceRoot, setTrackedWorkspaceRoot] = useState<string | null>(
    activeWorkspaceRoot,
  );
  if (trackedWorkspaceRoot !== activeWorkspaceRoot) {
    setTrackedWorkspaceRoot(activeWorkspaceRoot);
    setManagedServer(null);
    setUserRequestedServerStartRoot(null);
  }
  const designTargetScopeKey =
    activeDesignHomeTarget.kind === "studio"
      ? "__studio__"
      : (effectiveDesignProject?.id ?? activeDesignHomeTarget.projectId);
  const designTargetState = readDesignTargetState(designTargetScopeKey);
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
  const [serverAspectRatio, setServerAspectRatio] = useState<number | null>(null);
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
  const [forceDesignHome, setForceDesignHome] = useState(false);
  if (!designMode && forceDesignHome) {
    setForceDesignHome(false);
  }
  const fabricCanvasRef = useRef<FabricArtboardHandle | null>(null);
  const prototypeCanvasRef = useRef<PrototypeCanvasHandle | null>(null);
  const storeActiveArtboard = useDesignActiveArtboard();
  const urlResolvedArtboard = resolveArtboardFromUrl(url, artboards);
  const activeArtboard = storeActiveArtboard ?? urlResolvedArtboard;
  const showEmptyState =
    (!activeArtboard && navStatus._tag === "Idle") || (designMode && forceDesignHome);
  const serverStreamPending =
    isServerTab && !showEmptyState && !isUnreachable && serverStreamSettledTabId !== runtimeTabId;
  const controller = desktopOverlay?.controller ?? "none";
  const viewport = snapshot?.viewport ?? FILL_PREVIEW_VIEWPORT;
  const serverLockedAspectRatio = lockedViewportAspectRatio(serverAspectRatio, viewport);
  if (viewport._tag !== "fill" && serverLockedAspectRatio !== serverAspectRatio) {
    setServerAspectRatio(serverLockedAspectRatio);
  }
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
  const isArtboardDesignSession = () =>
    Boolean(activeArtboard ?? getDesignWorkspaceState().activeArtboard) ||
    (typeof url === "string" && url.includes("/api/sandbox-design/artboard-file/"));
  const effectiveDesignInteractionMode = activeArtboard ? "design" : designInteractionMode;
  const effectiveDesignDragMode = activeArtboard ? "freeform" : designDragMode;
  const designEditingActive =
    designMode && !designFullPreview && effectiveDesignInteractionMode === "design";

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs project workspace presence, active home target, and active artboard into shared Design store
  useEffect(() => {
    setDesignHasProjectWorkspace(Boolean(activeWorkspaceRoot));
    if (urlResolvedArtboard && !storeActiveArtboard) {
      setDesignActiveArtboard(urlResolvedArtboard);
    }
    setDesignHasActiveCanvas(designMode && !showEmptyState);
    setDesignActiveHomeTargetKey(designMode ? activeDesignHomeTarget.projectKey : null);
    setDesignActiveLiveServerSummary(
      designMode && activeWorkspaceRoot
        ? {
            workspaceRoot: activeWorkspaceRoot,
            status: managedServer?.status ?? "idle",
            url: managedServer?.url ?? null,
          }
        : null,
    );
    if (showEmptyState) {
      clearDesignCanvasDocumentState();
    }
  }, [
    activeDesignHomeTarget.projectKey,
    activeWorkspaceRoot,
    urlResolvedArtboard,
    storeActiveArtboard,
    designMode,
    managedServer?.status,
    managedServer?.url,
    showEmptyState,
  ]);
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
    if (result._tag === "Success") {
      useRightPanelStore.getState().openBrowser(threadRef, result.value.tabId);
    } else if (!isAtomCommandInterrupted(result)) {
      const error = squashAtomCommandFailure(result);
      if (isBrowserSettingsReadError(error)) {
        toastManager.add({
          type: "error",
          title: gt`Unable to open browser`,
          description: error.message,
        });
      }
    }
    if (result._tag === "Success") {
      useRightPanelStore.getState().openBrowser(threadRef, result.value.tabId);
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
    setForceDesignHome(false);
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
        // The desktop asks before leaving a page that blocks unload; the server asks only viewers.
        hardReload:
          nativeServerTab && previewBridge
            ? desktopCall(previewBridge.hardReload)
            : () => void adjustServerTab({ hardReload: true }),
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
    const maxBytes = "error" in limit ? 0 : limit.maxBytes;
    // Checked before reading so an oversized recording never crosses IPC, whatever the chat takes.
    const readableBytes = Math.min(maxBytes, PROVIDER_SEND_TURN_MAX_FILE_BYTES);
    let file: File;
    if (artifact.sizeBytes <= readableBytes) {
      const bytes = await bridge.readArtifact(artifact.id, readableBytes);
      file = new File([bytes as Uint8Array<ArrayBuffer>], name, { type: artifact.mimeType });
    } else {
      const draftKey = composerRef?.current?.getAttachmentTargetKey();
      // The capture is already a file on this machine, so an agent that may read it gets its path.
      const byPath = composerRef?.current?.attachLocalFilePathToThread(
        captureThreadRef,
        artifact.path,
      );
      if (!byPath) return wrongChat;
      if (await byPath) return null;
      // Any other agent gets an upload of the recorder's bytes, where the route takes the size.
      if (artifact.blob === undefined || artifact.sizeBytes > maxBytes) {
        return "error" in limit
          ? limit.error
          : fileAttachmentTooLargeMessage(name, artifact.blob ? maxBytes : readableBytes, m);
      }
      if (composerRef?.current?.getAttachmentTargetKey() !== draftKey) return wrongChat;
      file = new File([artifact.blob], name, { type: artifact.mimeType });
    }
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
  const view = useOwnerWindow();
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
    const unsubscribeAction = subscribePreviewAction((action) => onPreviewAction(action), view);
    // A focused page swallows its own keydowns, so the desktop forwards these
    // shortcuts from the guest as menu actions instead. The guest is in the main window.
    const unsubscribeMenu = (view === window ? window.desktopBridge : undefined)?.onMenuAction(
      (action) => {
        if (action === "preview.focusUrl") onPreviewAction("focus-url");
        if (action === "preview.zoomIn") onPreviewAction("zoom-in");
        if (action === "preview.zoomOut") onPreviewAction("zoom-out");
        if (action === "preview.resetZoom") onPreviewAction("reset-zoom");
        if (action === "preview.find") onPreviewAction("find");
      },
    );
    return () => {
      unsubscribeAction();
      unsubscribeMenu?.();
    };
  }, [visible, view]);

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
    setForceDesignHome(false);
    writeDesignTargetState(designTargetScopeKey, {
      lastTarget: "artboard",
      lastArtboardId: artboard.id,
    });
    setDesignActiveArtboard(artboard);
  });

  const createAndOpenArtboard = useEffectEvent(
    async (input: {
      readonly scope?: DesignArtboardScope;
      readonly preset?: DesignArtboardPresetId;
      readonly title?: string;
      readonly width?: number;
      readonly height?: number;
      readonly initialImageSrc?: string;
      readonly initialHtml?: string;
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
      let resolvedWidth = input.width;
      let resolvedHeight = input.height;
      let resolvedPreset = input.preset;
      if (
        input.initialImageSrc &&
        (typeof resolvedWidth !== "number" || typeof resolvedHeight !== "number")
      ) {
        const measured = await measureImageDimensions(input.initialImageSrc);
        if (measured) {
          resolvedWidth = measured.width;
          resolvedHeight = measured.height;
          resolvedPreset = "custom";
        }
      }
      const res = await fetch(
        designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards"),
        designFetchInit(
          {
            scope: resolvedScope,
            ...(resolvedScope === "project" && activeWorkspaceRoot
              ? { workspaceRoot: activeWorkspaceRoot }
              : {}),
            ...(resolvedPreset ? { preset: resolvedPreset } : {}),
            ...(input.title ? { title: input.title } : {}),
            ...(typeof resolvedWidth === "number" ? { width: resolvedWidth } : {}),
            ...(typeof resolvedHeight === "number" ? { height: resolvedHeight } : {}),
            ...(input.initialImageSrc ? { initialImageSrc: input.initialImageSrc } : {}),
            ...(input.initialHtml ? { initialHtml: input.initialHtml } : {}),
          },
          designAuthHeaders,
        ),
      ).catch(() => null);
      if (!res) {
        setCreatingArtboard(false);
        toastManager.add({
          type: "error",
          title: gt`Could not create artboard`,
          description: gt`Please try again.`,
        });
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        artboard?: DesignArtboardSummary;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.artboard) {
        setCreatingArtboard(false);
        toastManager.add({
          type: "error",
          title: gt`Could not create artboard`,
          description: data?.error ?? gt`Please try again.`,
        });
        return;
      }
      await refreshDesignArtboards().catch(() => undefined);
      setCreatingArtboard(false);
      openArtboard(data.artboard);
    },
  );

  const handleConvertImageToEditableLayers = useEffectEvent((cleanPlate: boolean) => {
    const current = getDesignWorkspaceState();
    const artboard = current.activeArtboard;
    if (!artboard) return;
    const selected = current.selectedElement ?? selectedDesignElement;
    const imageTargetLine = selected?.imageSrc
      ? `Target image src: ${selected.imageSrc}`
      : "Target: the source raster image currently displayed inside this artboard.";
    const scopeNote =
      artboard.scope === "project" && activeWorkspaceRoot
        ? `scope: "project", workspaceRoot: ${JSON.stringify(activeWorkspaceRoot)}`
        : `scope: "studio"`;
    const prompt = [
      `[Convert raster image into editable layers in artboard ${artboard.fileName} (${scopeNote}, canvas ${artboard.width}x${artboard.height})]`,
      imageTargetLine,
      `cleanPlate: ${cleanPlate ? "true" : "false"}`,
      "Inspect this image/artboard carefully, then call the MCP tool `sandbox_design_decompose_image` with:",
      `- fileName: ${JSON.stringify(artboard.fileName)}, ${scopeNote}, cleanPlate: ${cleanPlate ? "true" : "false"}`,
      `- layers: structured background/card shapes (type: "shape") and editable typography (type: "text" with exact text, fontSize, fontWeight, fontFamily, color, align, lineHeight) in canvas pixel coordinates`,
      "- regions: bounding boxes (x, y, width, height, optional id/alt/fit) for any photo, portrait, illustration, product shot, or logo regions to crop into independent movable <img> layers",
      "Preserve exact typography hierarchy and crisp cropped visual regions so the user can move, resize, and edit every layer directly on the canvas.",
    ].join("\n");
    beginDesignAiReview("Convert to Editable Layers", "");
    setShowAiDiffPreview(false);
    requestDesignPrompt(prompt);
  });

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

  const pendingArtboardSaveRef = useRef<Promise<void>>(Promise.resolve());

  const saveArtboardHtmlContent = useEffectEvent(
    async (artboard: DesignArtboardSummary, html: string) => {
      if (!environmentHttpBaseUrl) return;
      const run = async () => {
        try {
          const res = await fetch(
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
          );
          if (!res.ok) {
            const errorBody = (await res.json().catch(() => null)) as {
              error?: string;
              reason?: string;
            } | null;
            const reason =
              errorBody?.error?.trim() ||
              errorBody?.reason?.trim() ||
              `Workspace server returned HTTP ${res.status} while writing artboard HTML to disk.`;
            const description = formatDesignDiagnosticDetails({
              targetLabel: artboard.title,
              file: artboard.fileName,
              reason,
            });
            setDesignSaveError(gt`Artboard save (failed): ${{ description }}`);
            recordDesignDiagnostic({
              source: "artboard",
              status: "failed",
              action: "Artboard save",
              targetLabel: artboard.title,
              file: artboard.fileName,
              reason,
            });
            toastManager.add({
              type: "error",
              title: gt`Artboard save: could not write to disk`,
              description,
            });
          }
        } catch (error) {
          const reason =
            error instanceof Error && error.message
              ? error.message
              : gt`Connection to the workspace server was interrupted before saving.`;
          const description = formatDesignDiagnosticDetails({
            targetLabel: artboard.title,
            file: artboard.fileName,
            reason,
          });
          setDesignSaveError(gt`Artboard save (failed): ${{ description }}`);
          recordDesignDiagnostic({
            source: "artboard",
            status: "failed",
            action: "Artboard save",
            targetLabel: artboard.title,
            file: artboard.fileName,
            reason,
          });
          toastManager.add({
            type: "error",
            title: gt`Artboard save: failed`,
            description,
          });
        }
      };
      const chained = pendingArtboardSaveRef.current.then(run, run);
      pendingArtboardSaveRef.current = chained;
      await chained;
    },
  );

  const exportActiveArtboard = useEffectEvent(async (format: DesignArtboardExportFormat) => {
    const target = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    if (!environmentHttpBaseUrl || !target) return;
    if (format === "png" && fabricCanvasRef.current) {
      const dataUrl = fabricCanvasRef.current.exportPng();
      if (dataUrl) {
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = `${target.slug || "artboard"}.png`;
        link.click();
        return;
      }
    }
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
        const reason =
          data?.error?.trim() ||
          `Server returned HTTP ${res.status} while exporting artboard as ${format.toUpperCase()}.`;
        const description = formatDesignDiagnosticDetails({
          targetLabel: target.title,
          file: target.fileName,
          reason,
        });
        recordDesignDiagnostic({
          source: "artboard",
          status: "failed",
          action: "Artboard export",
          targetLabel: target.title,
          file: target.fileName,
          reason,
        });
        toastManager.add({
          type: "error",
          title: gt`Artboard export: failed`,
          description,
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
    } catch (error) {
      const reason =
        error instanceof Error && error.message
          ? error.message
          : gt`Unexpected error while exporting artboard.`;
      const description = formatDesignDiagnosticDetails({
        targetLabel: target.title,
        file: target.fileName,
        reason,
      });
      recordDesignDiagnostic({
        source: "artboard",
        status: "failed",
        action: "Artboard export",
        targetLabel: target.title,
        file: target.fileName,
        reason,
      });
      toastManager.add({
        type: "error",
        title: gt`Artboard export: failed`,
        description,
      });
    }
  });

  const openManagedServerUrl = useEffectEvent((targetUrl: string) => {
    setForceDesignHome(false);
    setDesignActiveArtboard(null);
    setUserRequestedServerStartRoot(null);
    writeDesignTargetState(designTargetScopeKey, {
      lastTarget: "app",
      lastAppUrl: targetUrl,
    });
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
          if (data.server.status === "running" && data.server.url) {
            writeDesignTargetState(designTargetScopeKey, {
              lastAppUrl: data.server.url,
              ...(data.server.command ? { lastDevCommand: data.server.command } : {}),
              ...(typeof data.server.port === "number" ? { lastDevPort: data.server.port } : {}),
            });
          }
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
      setUserRequestedServerStartRoot(null);
    } else {
      autoDisabledRootsRef.current.delete(activeWorkspaceRoot);
      setUserRequestedServerStartRoot(navigateOnReady ? activeWorkspaceRoot : null);
      writeDesignTargetState(designTargetScopeKey, { lastTarget: "app" });
    }
    const resolvedCommand =
      command ?? (action !== "stop" ? (designTargetState.lastDevCommand ?? undefined) : undefined);
    void callDesignPreviewServer(action, resolvedCommand, navigateOnReady);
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
    if (managedServer?.status !== "starting" || !activeWorkspaceRoot) return;
    const timer = setInterval(() => {
      void callDesignPreviewServer("status", undefined, true);
    }, 700);
    return () => clearInterval(timer);
  }, [managedServer?.status, activeWorkspaceRoot]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- resolves artboard metadata in Build mode if an artboard URL is already open
  useEffect(() => {
    if (designMode || !environmentHttpBaseUrl || activeArtboard !== null) return;
    if (!url.includes("/api/sandbox-design/artboard-file/")) return;
    void refreshDesignArtboards();
  }, [designMode, environmentHttpBaseUrl, activeArtboard, url]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- connects immediately if a project dev server is already running and user did not prefer artboards
  useEffect(() => {
    if (!designMode || forceDesignHome || managedServer?.status !== "running" || !managedServer.url)
      return;
    if (!showEmptyState && navStatus._tag !== "LoadFailed") return;
    if (readDesignTargetState(designTargetScopeKey).lastTarget === "artboard") return;
    if (designHomeTargetOverride !== null && userRequestedServerStartRoot !== activeWorkspaceRoot) {
      return;
    }
    if (autoNavigatedServerUrlRef.current === managedServer.url) return;
    autoNavigatedServerUrlRef.current = managedServer.url;
    openManagedServerUrl(managedServer.url);
  }, [
    activeWorkspaceRoot,
    designMode,
    designHomeTargetOverride,
    forceDesignHome,
    managedServer?.status,
    managedServer?.url,
    showEmptyState,
    navStatus._tag,
    designTargetScopeKey,
    userRequestedServerStartRoot,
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

  const handleSidebarOpenLiveApp = useEffectEvent((nextTarget: DesignHomeTarget) => {
    setDesignHomeTargetOverride(nextTarget);
    if (nextTarget.kind !== "project") return;
    if (
      nextTarget.workspaceRoot === activeWorkspaceRoot &&
      managedServer?.status === "running" &&
      managedServer.url
    ) {
      openManagedServerUrl(managedServer.url);
    } else {
      handleUserServerAction("ensure", undefined, true);
    }
  });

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
    const pendingOpen = consumePendingDesignOpenArtboard();
    if (pendingOpen) {
      void Promise.resolve().then(() => {
        openArtboard(pendingOpen);
      });
    }
    const unsubDelete = subscribeDesignDeleteArtboard((artboard) => {
      void deleteArtboardItem(artboard);
    });
    const unsubExport = subscribeDesignExportArtboard((format) => {
      void exportActiveArtboard(format);
    });
    const unsubDecompose = subscribeDesignDecomposeLayers(({ cleanPlate }) => {
      handleConvertImageToEditableLayers(cleanPlate);
    });
    const toDesignHomeTarget = (target: DesignSidebarTarget): DesignHomeTarget =>
      target.kind === "studio"
        ? target
        : {
            kind: "project",
            projectKey: target.projectKey,
            environmentId: target.environmentId as EnvironmentId,
            projectId: target.projectId as ProjectId,
            workspaceRoot: target.workspaceRoot,
            title: target.title,
          };
    const unsubSelectTarget = subscribeDesignSelectTarget((target) => {
      setDesignHomeTargetOverride(toDesignHomeTarget(target));
    });
    const unsubOpenLiveApp = subscribeDesignOpenLiveApp((target) => {
      handleSidebarOpenLiveApp(toDesignHomeTarget(target));
    });
    return () => {
      unsubCreate();
      unsubOpen();
      unsubDelete();
      unsubExport();
      unsubDecompose();
      unsubSelectTarget();
      unsubOpenLiveApp();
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

  const activeInsertDrag = useDesignInsertDrag();
  const [insertDragPos, setInsertDragPos] = useState<{
    readonly x: number;
    readonly y: number;
  } | null>(null);
  const [inlineTextEdit, setInlineTextEdit] = useState<{
    readonly selector: string;
    readonly initialText: string;
  } | null>(null);

  const prevAgentWorkingRef = useRef(agentWorking);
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
  const [designCrossContainerDrop, setDesignCrossContainerDrop] =
    useState<DesignCrossContainerDropPreview | null>(null);
  const blockDragPreviewTimerRef = useRef<number>(0);
  const blockDragPreviewTrailingRef = useRef<number | null>(null);
  const blockDragPreviewPendingRef = useRef<{ readonly x: number; readonly y: number } | null>(
    null,
  );
  const blockDragPreviewSeqRef = useRef<number>(0);

  const pickRequestSeqRef = useRef(0);

  const clearDesignSelection = useEffectEvent(() => {
    pickRequestSeqRef.current += 1;
    blockDragPreviewSeqRef.current += 1;
    blockDragPreviewPendingRef.current = null;
    if (blockDragPreviewTrailingRef.current !== null) {
      window.clearTimeout(blockDragPreviewTrailingRef.current);
      blockDragPreviewTrailingRef.current = null;
    }
    if (activeArtboard && (fabricCanvasRef.current || prototypeCanvasRef.current)) {
      fabricCanvasRef.current?.clearSelection();
      prototypeCanvasRef.current?.clearSelection();
    }
    setInlineTextEdit(null);
    setSelectedDesignSource(null);
    setDesignHoverBox(null);
    setDesignSelectedBox(null);
    setDesignSelectedSiblingLayout(null);
    setDesignCrossContainerDrop(null);
    setDesignSelectedElement(null);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- lets Escape exit Full-Screen Live Preview or clear active element selection
  useEffect(() => {
    if (!designMode || showEmptyState) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (designFullPreview) {
        event.preventDefault();
        setDesignFullPreview(false);
        return;
      }
      if (inlineTextEdit) {
        event.preventDefault();
        setInlineTextEdit(null);
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (getDesignWorkspaceState().selectedElement) {
        event.preventDefault();
        clearDesignSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [designFullPreview, designMode, inlineTextEdit, showEmptyState]);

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
    setInlineTextEdit(null);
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
      const seq = ++pickRequestSeqRef.current;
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
          if (seq !== pickRequestSeqRef.current) return;
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            element?: ServerPickedDesignElement | null;
          } | null;
          if (seq !== pickRequestSeqRef.current) return;
          if (!data?.ok || !data.element) {
            clearDesignSelection();
            return;
          }
          const tag = data.element.tagName?.toLowerCase();
          if (tag === "html" || tag === "body") {
            clearDesignSelection();
            return;
          }
          if (
            isArtboardDesignSession() &&
            (data.element.selector === '[data-sandbox-artboard="true"]' ||
              data.element.selector === '[data-sandbox-artboard-canvas="true"]') &&
            activeCanvasTool !== "background"
          ) {
            clearDesignSelection();
            return;
          }
          applyPickedElement(data.element);
        })
        .catch(() => undefined);
    },
  );

  const isInlineEditableElement = (
    el:
      | {
          readonly selector?: string | null;
          readonly locked?: boolean;
          readonly tagName?: string | null;
          readonly textContent?: string | null;
        }
      | null
      | undefined,
  ): el is {
    readonly selector: string;
    readonly locked?: boolean;
    readonly tagName?: string | null;
    readonly textContent?: string | null;
  } => {
    if (!el?.selector || el.locked) return false;
    const tag = el.tagName?.toLowerCase() ?? "";
    const isTextTag =
      tag === "h1" ||
      tag === "h2" ||
      tag === "h3" ||
      tag === "h4" ||
      tag === "h5" ||
      tag === "h6" ||
      tag === "p" ||
      tag === "span" ||
      tag === "a" ||
      tag === "button" ||
      tag === "label" ||
      tag === "li";
    if (isTextTag) return true;
    return (
      typeof el.textContent === "string" &&
      el.textContent.trim().length > 0 &&
      el.textContent.trim().length <= 240
    );
  };

  const handleServerDesignDoubleClick = useEffectEvent(
    (point: { readonly x: number; readonly y: number }) => {
      const seq = ++pickRequestSeqRef.current;
      const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
      const inSelectedBox = Boolean(
        designSelectedBox &&
        point.x >= designSelectedBox.left &&
        point.x <= designSelectedBox.left + designSelectedBox.width &&
        point.y >= designSelectedBox.top &&
        point.y <= designSelectedBox.top + designSelectedBox.height,
      );
      if (inSelectedBox && isInlineEditableElement(el)) {
        setInlineTextEdit({
          selector: el.selector,
          initialText: el.textContent ?? el.label ?? "",
        });
        return;
      }
      if (!environmentHttpBaseUrl || !snapshot) return;
      void fetch(
        designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/pick"),
        designFetchInit(
          {
            threadId: threadRef.threadId,
            tabId: snapshot.tabId,
            x: point.x,
            y: point.y,
            drillDown: true,
          },
          designAuthHeaders,
        ),
      )
        .then(async (res) => {
          if (seq !== pickRequestSeqRef.current) return;
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            element?: ServerPickedDesignElement | null;
          } | null;
          if (seq !== pickRequestSeqRef.current) return;
          if (!data?.ok || !data.element) {
            clearDesignSelection();
            return;
          }
          const tag = data.element.tagName?.toLowerCase();
          if (tag === "html" || tag === "body") {
            clearDesignSelection();
            return;
          }
          if (
            isArtboardDesignSession() &&
            (data.element.selector === '[data-sandbox-artboard="true"]' ||
              data.element.selector === '[data-sandbox-artboard-canvas="true"]') &&
            activeCanvasTool !== "background"
          ) {
            clearDesignSelection();
            return;
          }
          applyPickedElement(data.element);
          if (isInlineEditableElement(data.element)) {
            setInlineTextEdit({
              selector: data.element.selector,
              initialText: data.element.textContent ?? data.element.label ?? "",
            });
          }
        })
        .catch(() => undefined);
    },
  );

  const returnToDesignHome = useEffectEvent(() => {
    clearDesignSelection();
    setDesignFullPreview(false);
    setDesignActiveArtboard(null);
    clearDesignCanvasDocumentState();
    autoNavigatedServerUrlRef.current = managedServer?.url ?? "__home__";
    setForceDesignHome(true);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to Design sidebar back-to-projects action
  useEffect(() => {
    return subscribeDesignReturnHome(() => {
      returnToDesignHome();
    });
  }, []);

  const handleServerDesignSelectLayer = useEffectEvent((selector: string) => {
    if (!selector) return;
    if (activeArtboard && (fabricCanvasRef.current || prototypeCanvasRef.current)) {
      fabricCanvasRef.current?.selectLayer(selector);
      prototypeCanvasRef.current?.selectLayer(selector);
      return;
    }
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

  const refreshDesignSelectionBox = useEffectEvent(
    (options?: { readonly waitForSettled?: boolean }) => {
      const selector = getDesignWorkspaceState().selectedElement?.selector;
      if (!selector) return;
      if (isNativeDesktopDesign) {
        if (!previewBridge?.design || !runtimeTabId) return;
        void previewBridge.design
          .selectElement(runtimeTabId, selector, { skipScroll: true })
          .then((element) => {
            if (getDesignWorkspaceState().selectedElement?.selector !== selector) return;
            if (!element) {
              setDesignSelectedElement(null);
              return;
            }
            const current = getDesignWorkspaceState().selectedElement;
            if (current) {
              setDesignSelectedElement({
                ...current,
                computedStyles: normalizeComputedStyles(element.computedStyles),
                ...(element.textContent !== undefined ? { textContent: element.textContent } : {}),
              });
            }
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
            skipScroll: true,
            ...(options?.waitForSettled ? { waitForSettled: true } : {}),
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
          if (getDesignWorkspaceState().selectedElement?.selector !== selector) return;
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
          const current = getDesignWorkspaceState().selectedElement;
          if (current && data.element.computedStyles) {
            setDesignSelectedElement({
              ...current,
              computedStyles: normalizeComputedStyles(data.element.computedStyles),
            });
          }
        })
        .catch(() => undefined);
    },
  );

  const handleServerDesignViewportChange = useEffectEvent(() => {
    if (isNativeDesktopDesign) return;
    refreshDesignSelectionBox();
  });

  const refreshDesignPreviewOnAgentDone = useEffectEvent(() => {
    markDesignAiReviewReady();
    refreshDesignDiff();
    void refreshDesignArtboards();
    if (!showEmptyState) {
      handleRefresh();
      setTimeout(() => {
        refreshDesignLayers();
        refreshDesignSelectionBox({ waitForSettled: true });
      }, 250);
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes artboard preview, layers, and diff immediately when agent finishes editing in Design mode
  useEffect(() => {
    const wasWorking = prevAgentWorkingRef.current;
    prevAgentWorkingRef.current = agentWorking;
    if (!wasWorking || agentWorking || !designMode) return;
    refreshDesignPreviewOnAgentDone();
  }, [agentWorking, designMode]);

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
        | "move-element"
        | "lock"
        | "hide"
        | "duplicate"
        | "delete"
        | "remove-class"
        | "image"
        | "insert";
      readonly css?: Record<string, string>;
      readonly text?: string;
      readonly className?: string;
      readonly direction?: "up" | "down";
      readonly toIndex?: number;
      readonly targetSelector?: string;
      readonly locked?: boolean;
      readonly hidden?: boolean;
      readonly imageSrc?: string;
      readonly insertKind?: string;
      readonly dropX?: number;
      readonly dropY?: number;
      readonly place?: "before" | "after" | "inside";
    },
    callbacks?: {
      readonly onInserted?: (anchor: {
        readonly selector: string | null;
        readonly tagName: string | null;
        readonly className: string | null;
        readonly text: string | null;
        readonly source: SourceLocation | null;
      }) => void;
      readonly onMoved?: (move: {
        readonly newSelector: string | null;
        readonly anchorSelector: string | null;
        readonly anchorTagName: string | null;
        readonly anchorComponentName: string | null;
        readonly anchorClassName: string | null;
        readonly anchorText: string | null;
        readonly anchorSource: SourceLocation | null;
        readonly place: "before" | "after" | "inside";
        readonly previousParentSelector: string | null;
      }) => void;
    },
  ) => {
    if (!selector && body.kind !== "insert") return;
    const targetSelector = selector ?? "";
    const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    const applyMutationResponse = (
      data: {
        readonly ok?: boolean;
        readonly deleted?: boolean;
        readonly selector?: string | null;
        readonly breadcrumb?: ReadonlyArray<string> | null;
        readonly label?: string | null;
        readonly displayName?: string | null;
        readonly tagName?: string | null;
        readonly className?: string | null;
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
        readonly anchorSelector?: string | null;
        readonly anchorTagName?: string | null;
        readonly anchorComponentName?: string | null;
        readonly anchorClassName?: string | null;
        readonly anchorText?: string | null;
        readonly anchorSource?: SourceLocation | null;
        readonly resolvedPlace?: "before" | "after" | "inside" | undefined;
        readonly previousParentSelector?: string | null;
        readonly previousHtml?: string;
        readonly documentHtml?: string;
      } | null,
    ) => {
      if (!data?.ok) return;
      if (data.documentHtml && currentArtboard) {
        void saveArtboardHtmlContent(currentArtboard, data.documentHtml);
        if (data.previousHtml && data.previousHtml !== data.documentHtml) {
          pushDesignEditHistory({
            summary: humanizeDesignChange(
              body.kind === "insert" ? `insert ${body.insertKind ?? "layer"}` : body.kind,
              data.displayName ?? data.label ?? null,
            ),
            files: [
              {
                path: `__artboard__:${currentArtboard.scope}:${currentArtboard.fileName}`,
                before: data.previousHtml,
                after: data.documentHtml,
              },
            ],
          });
        }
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
      if (body.kind === "insert") {
        setDesignSelectedElement({
          selector: data.selector ?? null,
          source: null,
          label: data.label ?? body.insertKind ?? gt`Inserted layer`,
          displayName: data.displayName ?? data.label ?? null,
          tagName: data.tagName ?? null,
          computedStyles: data.computedStyles ?? null,
          textContent: data.textContent ?? null,
          locked: false,
          hidden: false,
          imageSrc: data.imageSrc ?? null,
        });
        setTimeout(() => refreshDesignLayers(), 150);
        callbacks?.onInserted?.({
          selector: data.anchorSelector ?? null,
          tagName: data.anchorTagName ?? null,
          className: data.anchorClassName ?? null,
          text: data.anchorText ?? null,
          source: data.anchorSource ?? null,
        });
        return;
      }
      if (cur) {
        const nextBreadcrumb =
          data.breadcrumb && data.breadcrumb.length > 0
            ? data.breadcrumb
            : typeof data.selector === "string" && data.selector.length > 0
              ? data.selector.split(" > ").filter(Boolean)
              : undefined;
        setDesignSelectedElement({
          ...cur,
          ...(data.selector !== undefined ? { selector: data.selector } : {}),
          ...(nextBreadcrumb !== undefined ? { breadcrumb: nextBreadcrumb } : {}),
          ...(data.label !== undefined && data.label !== null ? { label: data.label } : {}),
          ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
          ...(data.tagName !== undefined ? { tagName: data.tagName } : {}),
          ...(data.className !== undefined ? { className: data.className } : {}),
          ...(data.computedStyles !== undefined ? { computedStyles: data.computedStyles } : {}),
          ...(data.textContent !== undefined ? { textContent: data.textContent } : {}),
          ...(data.locked !== undefined ? { locked: data.locked } : {}),
          ...(data.hidden !== undefined ? { hidden: data.hidden } : {}),
          ...(data.imageSrc !== undefined ? { imageSrc: data.imageSrc } : {}),
        });
      }
      if (body.kind === "move-element") {
        callbacks?.onMoved?.({
          newSelector: data.selector ?? null,
          anchorSelector: data.anchorSelector ?? null,
          anchorTagName: data.anchorTagName ?? null,
          anchorComponentName: data.anchorComponentName ?? null,
          anchorClassName: data.anchorClassName ?? null,
          anchorText: data.anchorText ?? null,
          anchorSource: data.anchorSource ?? null,
          place: data.resolvedPlace ?? body.place ?? "inside",
          previousParentSelector: data.previousParentSelector ?? null,
        });
      }
      if (
        body.kind === "reorder-sibling" ||
        body.kind === "move-element" ||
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
      (nativeKind === "css" ||
        nativeKind === "text" ||
        nativeKind === "reorder-sibling" ||
        nativeKind === "move-element" ||
        nativeKind === "lock" ||
        nativeKind === "hide" ||
        nativeKind === "duplicate" ||
        nativeKind === "delete" ||
        nativeKind === "remove-class" ||
        nativeKind === "insert")
    ) {
      const insertHtml =
        nativeKind === "insert"
          ? buildInsertSnippet(body.insertKind ?? "card", "html", {
              text: body.text,
              imageSrc: body.imageSrc,
            })
          : undefined;
      void previewBridge.design
        .mutateElement(runtimeTabId, {
          selector: targetSelector,
          ...body,
          kind: nativeKind,
          ...(insertHtml !== undefined ? { insertHtml } : {}),
        })
        .then((data) =>
          applyMutationResponse({
            ok: data.ok,
            ...(data.deleted !== undefined ? { deleted: data.deleted } : {}),
            ...(data.selector !== undefined ? { selector: data.selector } : {}),
            ...(data.breadcrumb !== undefined ? { breadcrumb: data.breadcrumb } : {}),
            ...(data.label !== undefined ? { label: data.label } : {}),
            ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
            ...(data.tagName !== undefined ? { tagName: data.tagName } : {}),
            ...(data.className !== undefined ? { className: data.className } : {}),
            ...(data.computedStyles !== undefined
              ? { computedStyles: normalizeComputedStyles(data.computedStyles) }
              : {}),
            ...(data.textContent !== undefined ? { textContent: data.textContent } : {}),
            ...(data.locked !== undefined ? { locked: data.locked } : {}),
            ...(data.hidden !== undefined ? { hidden: data.hidden } : {}),
            ...(data.previousHtml !== undefined ? { previousHtml: data.previousHtml } : {}),
            ...(data.documentHtml !== undefined ? { documentHtml: data.documentHtml } : {}),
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
          selector: targetSelector,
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
          reason?: string;
          deleted?: boolean;
          selector?: string | null;
          breadcrumb?: ReadonlyArray<string> | null;
          label?: string | null;
          displayName?: string | null;
          tagName?: string | null;
          className?: string | null;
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
          anchorSelector?: string | null;
          anchorTagName?: string | null;
          anchorComponentName?: string | null;
          anchorClassName?: string | null;
          anchorText?: string | null;
          anchorSource?: SourceLocation | null;
          resolvedPlace?: "before" | "after" | "inside" | undefined;
          previousParentSelector?: string | null;
          previousHtml?: string;
          documentHtml?: string;
        } | null;
        if (data && !data.ok && data.reason) {
          const action = formatDesignActionLabel(body.kind === "css" ? "style" : body.kind);
          const cur = getDesignWorkspaceState().selectedElement;
          recordDesignDiagnostic({
            source: "preview",
            status: "failed",
            action,
            targetLabel: cur?.displayName ?? cur?.label ?? cur?.tagName ?? null,
            selector: targetSelector,
            file: cur?.source?.file ?? null,
            line: cur?.source?.line ?? null,
            reason: data.reason,
          });
        }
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

  const notifyPreviewOnlyNoWorkspace = (context?: {
    readonly action?: string | undefined;
    readonly targetLabel?: string | null | undefined;
    readonly selector?: string | null | undefined;
    readonly at?: SourceLocation | null | undefined;
  }) => {
    const action = context?.action ?? "Design edit";
    const reason = gt`No project folder is open, so edits stay in the live preview only.`;
    const description = formatDesignDiagnosticDetails({
      targetLabel: context?.targetLabel,
      selector: context?.selector,
      file: context?.at?.file ?? null,
      line: context?.at?.line ?? null,
      reason,
    });
    recordDesignDiagnostic({
      source: "persist",
      status: "preview-only",
      action,
      targetLabel: context?.targetLabel,
      selector: context?.selector,
      file: context?.at?.file ?? null,
      line: context?.at?.line ?? null,
      reason,
    });
    setDesignSaveError(`${action} (${gt`preview only`}): ${description}`);
    toastManager.add({
      type: "warning",
      title: `${action}: ${gt`preview only`}`,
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
      setTimeout(() => {
        refreshDesignLayers();
        refreshDesignSelectionBox({ waitForSettled: true });
      }, 250);
    } else {
      setTimeout(() => refreshDesignSelectionBox({ waitForSettled: true }), 250);
    }
  };

  const handleNativeDesktopElementSelected = useEffectEvent(
    (element: Omit<ServerPickedDesignElement, "rect">) => {
      applyPickedElement({ ...element, rect: null });
    },
  );

  const handleDesignReorderBlocked = useEffectEvent(
    (
      reason: string,
      context?: {
        readonly targetLabel?: string | null | undefined;
        readonly selector?: string | null | undefined;
        readonly at?: SourceLocation | null | undefined;
      },
    ) => {
      const cur = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
      const targetLabel =
        context?.targetLabel ?? cur?.displayName ?? cur?.label ?? cur?.tagName ?? null;
      const selector = context?.selector ?? cur?.selector ?? null;
      const file = context?.at?.file ?? cur?.source?.file ?? null;
      const line = context?.at?.line ?? cur?.source?.line ?? null;
      const description = formatDesignDiagnosticDetails({
        targetLabel,
        selector,
        file,
        line,
        reason,
      });
      recordDesignDiagnostic({
        source: "preview",
        status: "blocked",
        action: "Drag & drop",
        targetLabel,
        selector,
        file,
        line,
        reason,
      });
      setDesignSaveError(gt`Drag & drop (blocked): ${{ description }}`);
      toastManager.add({
        type: "warning",
        title: gt`Drag & drop: blocked`,
        description,
      });
    },
  );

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
      if (isArtboardDesignSession()) {
        const elementLabel = el.displayName ?? el.label ?? undefined;
        recordVisualEdit({
          file:
            (activeArtboard ?? getDesignWorkspaceState().activeArtboard)?.fileName ?? "artboard",
          line: 1,
          summary,
          technicalSummary: summary,
          ...(elementLabel ? { elementLabel } : {}),
        });
        return;
      }
      if (!activeWorkspaceRoot) {
        notifyPreviewOnlyNoWorkspace({
          action: "Drag & drop",
          targetLabel: el.displayName ?? el.label ?? el.tagName ?? null,
          selector: el.selector ?? null,
          at,
        });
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
        {
          action: "Drag & drop",
          targetLabel: el.displayName ?? el.label ?? el.tagName ?? null,
          selector: el.selector ?? null,
          at,
        },
      );
    },
  );

  const applyDesignCrossContainerMove = useEffectEvent(
    (input: {
      readonly fromEl: NonNullable<ReturnType<typeof getDesignWorkspaceState>["selectedElement"]>;
      readonly toTarget: {
        readonly componentName?: string | null;
        readonly tagName: string;
        readonly className?: string | null;
        readonly alt?: string | null;
        readonly textPreview?: string | null;
        readonly selector?: string | null;
      };
      readonly toAt: SourceLocation | null;
      readonly place: "before" | "after" | "inside";
      readonly previousParentSelector?: string | null | undefined;
      readonly fromIndex?: number | undefined;
      readonly previousHtml?: string | undefined;
      readonly documentHtml?: string | undefined;
    }) => {
      const fromAt = input.fromEl.source ?? selectedDesignSource;
      setSelectedDesignSource(null);
      const summary = `move block ${input.place} ${input.toTarget.tagName}`;
      if (isArtboardDesignSession()) {
        const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
        if (input.documentHtml && currentArtboard) {
          void saveArtboardHtmlContent(currentArtboard, input.documentHtml);
          if (input.previousHtml && input.previousHtml !== input.documentHtml) {
            pushDesignEditHistory({
              summary: humanizeDesignChange(
                summary,
                input.fromEl.displayName ?? input.fromEl.label ?? input.fromEl.tagName ?? null,
              ),
              files: [
                {
                  path: `__artboard__:${currentArtboard.scope}:${currentArtboard.fileName}`,
                  before: input.previousHtml,
                  after: input.documentHtml,
                },
              ],
            });
          }
        }
        const elementLabel = input.fromEl.displayName ?? input.fromEl.label ?? undefined;
        recordVisualEdit({
          file: currentArtboard?.fileName ?? "artboard",
          line: 1,
          summary,
          technicalSummary: summary,
          ...(elementLabel ? { elementLabel } : {}),
        });
        return;
      }
      if (!activeWorkspaceRoot) {
        notifyPreviewOnlyNoWorkspace({
          action: "Drag & drop",
          targetLabel:
            input.fromEl.displayName ?? input.fromEl.label ?? input.fromEl.tagName ?? null,
          selector: input.fromEl.selector ?? null,
          at: fromAt,
        });
        return;
      }
      if (
        fromAt &&
        input.toAt &&
        fromAt.file === input.toAt.file &&
        fromAt.line === input.toAt.line &&
        fromAt.col === input.toAt.col
      ) {
        const reason =
          "Repeated component or same element: drag-and-drop cannot reorder instances from the same JSX tag. Ask AI to change structure.";
        const targetLabel =
          input.fromEl.displayName ?? input.fromEl.label ?? input.fromEl.tagName ?? null;
        if (input.fromEl.selector && input.previousParentSelector) {
          mutateDesignPreview(input.fromEl.selector, {
            kind: "move-element",
            targetSelector: input.previousParentSelector,
            place: "inside",
            ...(input.fromIndex !== undefined ? { toIndex: input.fromIndex } : {}),
          });
        }
        recordDesignDiagnostic({
          source: "persist",
          status: "preview-only",
          action: "Drag & drop",
          targetLabel,
          selector: input.fromEl.selector ?? null,
          file: fromAt.file,
          line: fromAt.line,
          reason,
        });
        setDesignSaveError(reason);
        toastManager.add({
          type: "warning",
          title: gt`Drag & drop: cannot reorder repeated component`,
          description: reason,
        });
        return;
      }
      postDesignApply(
        environmentHttpBaseUrl,
        {
          kind: "move",
          workspaceRoot: activeWorkspaceRoot,
          ...(url ? { previewUrl: url } : {}),
          ...(fromAt ? { from: { file: fromAt.file, line: fromAt.line, col: fromAt.col } } : {}),
          fromTarget: buildDesignTarget(input.fromEl),
          ...(input.toAt
            ? { to: { file: input.toAt.file, line: input.toAt.line, col: input.toAt.col } }
            : {}),
          toTarget: input.toTarget,
          place: input.place,
        },
        (outcome) =>
          recordDesignPersistOutcome(
            summary,
            fromAt,
            outcome,
            false,
            true,
            input.fromEl.displayName ?? input.fromEl.label ?? input.fromEl.tagName ?? null,
          ),
        designAuthHeaders,
        (reason) => {
          setDesignSaveError(reason);
          const currentSelector =
            getDesignWorkspaceState().selectedElement?.selector ?? input.fromEl.selector;
          if (currentSelector && input.previousParentSelector) {
            mutateDesignPreview(currentSelector, {
              kind: "move-element",
              targetSelector: input.previousParentSelector,
              place: "inside",
              ...(input.fromIndex !== undefined ? { toIndex: input.fromIndex } : {}),
            });
          }
        },
        {
          action: "Drag & drop",
          targetLabel:
            input.fromEl.displayName ?? input.fromEl.label ?? input.fromEl.tagName ?? null,
          selector: input.fromEl.selector ?? null,
          at: fromAt,
        },
      );
    },
  );

  const fetchServerDesignBlockDragPreview = useEffectEvent(
    (point: { readonly x: number; readonly y: number }) => {
      const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
      if (!el?.selector || !environmentHttpBaseUrl || !snapshot) return;
      blockDragPreviewTimerRef.current = performance.now();
      const seq = ++blockDragPreviewSeqRef.current;
      void fetch(
        designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/preview-edit"),
        designFetchInit(
          {
            threadId: threadRef.threadId,
            tabId: snapshot.tabId,
            selector: el.selector,
            kind: "preview-move-drop",
            dropX: point.x,
            dropY: point.y,
          },
          designAuthHeaders,
        ),
      )
        .then(async (res) => {
          if (!res.ok || blockDragPreviewSeqRef.current !== seq) return;
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            dropPreview?: DesignCrossContainerDropPreview | null;
          } | null;
          if (blockDragPreviewSeqRef.current !== seq) return;
          setDesignCrossContainerDrop(data?.ok ? (data.dropPreview ?? null) : null);
        })
        .catch(() => undefined);
    },
  );

  const handleServerDesignBlockDragMove = useEffectEvent(
    (point: { readonly x: number; readonly y: number } | null) => {
      if (!point) {
        blockDragPreviewSeqRef.current += 1;
        blockDragPreviewPendingRef.current = null;
        if (blockDragPreviewTrailingRef.current !== null) {
          window.clearTimeout(blockDragPreviewTrailingRef.current);
          blockDragPreviewTrailingRef.current = null;
        }
        setDesignCrossContainerDrop(null);
        return;
      }
      const elapsed = performance.now() - blockDragPreviewTimerRef.current;
      if (elapsed >= 75) {
        blockDragPreviewPendingRef.current = null;
        if (blockDragPreviewTrailingRef.current !== null) {
          window.clearTimeout(blockDragPreviewTrailingRef.current);
          blockDragPreviewTrailingRef.current = null;
        }
        fetchServerDesignBlockDragPreview(point);
        return;
      }
      blockDragPreviewPendingRef.current = point;
      if (blockDragPreviewTrailingRef.current === null) {
        blockDragPreviewTrailingRef.current = window.setTimeout(
          () => {
            blockDragPreviewTrailingRef.current = null;
            const pending = blockDragPreviewPendingRef.current;
            blockDragPreviewPendingRef.current = null;
            if (pending) {
              fetchServerDesignBlockDragPreview(pending);
            }
          },
          Math.max(10, 75 - elapsed),
        );
      }
    },
  );

  const handleServerDesignBlockMove = useEffectEvent(
    (move: { readonly dropX: number; readonly dropY: number }) => {
      blockDragPreviewSeqRef.current += 1;
      setDesignCrossContainerDrop(null);
      const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
      if (!el?.selector) return;
      const preMoveEl = { ...el };
      const fromIndex = designSelectedSiblingLayout?.fromIndex;
      mutateDesignPreview(
        el.selector,
        {
          kind: "move-element",
          dropX: move.dropX,
          dropY: move.dropY,
        },
        {
          onMoved: (moved) => {
            if (!moved.anchorTagName && !moved.anchorSelector) return;
            applyDesignCrossContainerMove({
              fromEl: preMoveEl,
              toTarget: {
                componentName: moved.anchorComponentName,
                tagName: moved.anchorTagName || "div",
                className: moved.anchorClassName,
                textPreview: moved.anchorText,
                selector: moved.anchorSelector,
              },
              toAt: moved.anchorSource,
              place: moved.place,
              previousParentSelector: moved.previousParentSelector,
              fromIndex,
            });
          },
        },
      );
    },
  );

  const handleNativeDesktopDragCommit = useEffectEvent(
    (payload: {
      readonly kind?: "translate" | "reorder" | "reorder-blocked" | "text" | "move" | undefined;
      readonly selector: string;
      readonly translateX: number;
      readonly translateY: number;
      readonly fromIndex?: number | undefined;
      readonly toIndex?: number | undefined;
      readonly place?: "before" | "after" | "inside" | undefined;
      readonly targetSelector?: string | undefined;
      readonly targetElement?: Omit<ServerPickedDesignElement, "rect"> | undefined;
      readonly previousParentSelector?: string | undefined;
      readonly blockedReason?: string | undefined;
      readonly previousHtml?: string | undefined;
      readonly documentHtml?: string | undefined;
      readonly element: Omit<ServerPickedDesignElement, "rect">;
    }) => {
      if (payload.kind === "reorder-blocked") {
        handleDesignReorderBlocked(
          payload.blockedReason ??
            gt`This element is rendered inside a repeated list (.map()), so reordering it in JSX cannot be saved automatically. You can still restyle it here, or ask AI to reorder the list data.`,
          {
            targetLabel:
              payload.element.displayName ?? payload.element.label ?? payload.element.tagName,
            selector: payload.selector,
            at: payload.element.source ?? null,
          },
        );
        return;
      }
      if (payload.kind === "move" && payload.targetElement && payload.place) {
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
        applyDesignCrossContainerMove({
          fromEl: preMoveTarget,
          toTarget: {
            componentName: payload.targetElement.componentName ?? null,
            tagName: payload.targetElement.tagName || "div",
            className: payload.targetElement.className ?? null,
            alt: payload.targetElement.alt ?? null,
            textPreview: payload.targetElement.textContent ?? null,
            selector: payload.targetSelector ?? payload.targetElement.selector ?? null,
          },
          toAt: payload.targetElement.source ?? null,
          place: payload.place,
          previousParentSelector: payload.previousParentSelector,
          fromIndex: payload.fromIndex,
          previousHtml: payload.previousHtml,
          documentHtml: payload.documentHtml,
        });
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
      if (payload.kind === "text") {
        applyPickedElement({ ...payload.element, rect: null });
        const el = getDesignWorkspaceState().selectedElement;
        if (!el) return;
        const nextText = payload.element.textContent ?? el.textContent ?? "";
        if (isArtboardDesignSession()) {
          const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
          if (payload.documentHtml && currentArtboard) {
            void saveArtboardHtmlContent(currentArtboard, payload.documentHtml);
            if (payload.previousHtml && payload.previousHtml !== payload.documentHtml) {
              pushDesignEditHistory({
                summary: humanizeDesignChange(
                  "text",
                  el.displayName ?? el.label ?? el.tagName ?? null,
                ),
                files: [
                  {
                    path: `__artboard__:${currentArtboard.scope}:${currentArtboard.fileName}`,
                    before: payload.previousHtml,
                    after: payload.documentHtml,
                  },
                ],
              });
            }
          }
          const elementLabel = el.displayName ?? el.label ?? undefined;
          recordVisualEdit({
            file: currentArtboard?.fileName ?? "artboard",
            line: 1,
            summary: `text: ${nextText.slice(0, 40)}`,
            technicalSummary: `text -> ${JSON.stringify(nextText.slice(0, 40))}`,
            ...(elementLabel ? { elementLabel } : {}),
          });
          setTimeout(() => refreshDesignLayers(), 120);
          return;
        }
        if (!activeWorkspaceRoot) {
          notifyPreviewOnlyNoWorkspace();
          return;
        }
        const at = el.source ?? selectedDesignSource;
        postDesignApply(
          environmentHttpBaseUrl,
          {
            kind: "text",
            workspaceRoot: activeWorkspaceRoot,
            ...(url ? { previewUrl: url } : {}),
            ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
            target: buildDesignTarget(el),
            text: nextText,
          },
          (outcome) =>
            recordDesignPersistOutcome(
              `text: ${nextText.slice(0, 40)}`,
              at,
              outcome,
              false,
              false,
              el.displayName ?? el.label ?? el.tagName ?? null,
            ),
          designAuthHeaders,
          setDesignSaveError,
        );
        return;
      }
      applyPickedElement({ ...payload.element, rect: null });
      const el = getDesignWorkspaceState().selectedElement;
      if (!el) return;
      if (isArtboardDesignSession()) {
        const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
        if (payload.documentHtml && currentArtboard) {
          void saveArtboardHtmlContent(currentArtboard, payload.documentHtml);
          if (payload.previousHtml && payload.previousHtml !== payload.documentHtml) {
            pushDesignEditHistory({
              summary: humanizeDesignChange(
                "move",
                el.displayName ?? el.label ?? el.tagName ?? null,
              ),
              files: [
                {
                  path: `__artboard__:${currentArtboard.scope}:${currentArtboard.fileName}`,
                  before: payload.previousHtml,
                  after: payload.documentHtml,
                },
              ],
            });
          }
        }
        const elementLabel = el.displayName ?? el.label ?? undefined;
        const summary = `move (${payload.translateX}px, ${payload.translateY}px)`;
        recordVisualEdit({
          file: currentArtboard?.fileName ?? "artboard",
          line: 1,
          summary,
          technicalSummary: summary,
          ...(elementLabel ? { elementLabel } : {}),
        });
        return;
      }
      if (!activeWorkspaceRoot) {
        notifyPreviewOnlyNoWorkspace({
          action: "Drag & drop",
          targetLabel: el.displayName ?? el.label ?? el.tagName ?? null,
          selector: el.selector ?? null,
          at: el.source ?? selectedDesignSource,
        });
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
        {
          action: "Drag & drop",
          targetLabel: el.displayName ?? el.label ?? el.tagName ?? null,
          selector: el.selector ?? null,
          at,
        },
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
    void designApi.setMode(runtimeTabId, true, effectiveDesignDragMode).catch(() => undefined);
  }, [designEditingActive, effectiveDesignDragMode, isNativeDesktopDesign, runtimeTabId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs native Electron webview Design overlay lifecycle and IPC events
  useEffect(() => {
    const designApi = previewBridge?.design;
    if (!isNativeDesktopDesign || !designApi || !runtimeTabId) return;
    const initialDragMode = getDesignWorkspaceState().activeArtboard
      ? "freeform"
      : getDesignWorkspaceState().dragMode;
    void designApi
      .setMode(runtimeTabId, designEditingActive, initialDragMode)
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
      const { targetElement, ...rest } = payload;
      handleNativeDesktopDragCommit({
        ...rest,
        element: {
          ...payload.element,
          computedStyles: normalizeComputedStyles(payload.element.computedStyles),
        },
        ...(targetElement
          ? {
              targetElement: {
                ...targetElement,
                computedStyles: normalizeComputedStyles(targetElement.computedStyles),
              },
            }
          : {}),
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
    if (activeArtboard && (fabricCanvasRef.current || prototypeCanvasRef.current)) {
      fabricCanvasRef.current?.applyCss(css);
      prototypeCanvasRef.current?.applyCss(css);
      const elementLabel = el.displayName ?? el.label ?? el.tagName ?? null;
      recordVisualEdit({
        file: activeArtboard.fileName,
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    mutateDesignPreview(el.selector, { kind: "css", css });
    const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    const elementLabel = el.displayName ?? el.label ?? el.tagName ?? null;
    if (isArtboardDesignSession()) {
      recordVisualEdit({
        file: currentArtboard?.fileName ?? "artboard",
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    const at = el.source ?? selectedDesignSource;
    if (!activeWorkspaceRoot) {
      notifyPreviewOnlyNoWorkspace({
        action: "Style edit",
        targetLabel: elementLabel,
        selector: el.selector ?? null,
        at,
      });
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
      {
        action: "Style edit",
        targetLabel: elementLabel,
        selector: el.selector ?? null,
        at,
      },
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
    if (activeArtboard && (fabricCanvasRef.current || prototypeCanvasRef.current)) {
      fabricCanvasRef.current?.applyText(nextText);
      prototypeCanvasRef.current?.applyText(nextText);
      const summary = `edit text -> "${nextText.slice(0, 40)}"`;
      const elementLabel = el.displayName ?? el.label ?? el.tagName ?? null;
      recordVisualEdit({
        file: activeArtboard.fileName,
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    mutateDesignPreview(el.selector, { kind: "text", text: nextText });
    const summary = `edit text -> "${nextText.slice(0, 40)}"`;
    const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    const elementLabel = el.displayName ?? el.label ?? el.tagName ?? null;
    if (isArtboardDesignSession()) {
      recordVisualEdit({
        file: currentArtboard?.fileName ?? "artboard",
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    const at = el.source ?? selectedDesignSource;
    if (!activeWorkspaceRoot) {
      notifyPreviewOnlyNoWorkspace({
        action: "Inline text",
        targetLabel: elementLabel,
        selector: el.selector ?? null,
        at,
      });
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
      {
        action: "Inline text",
        targetLabel: elementLabel,
        selector: el.selector ?? null,
        at,
      },
    );
  };

  const applyDesignRemoveClass = (token: string) => {
    const trimmed = token.trim();
    const el = selectedDesignElement;
    if (!el || !trimmed) return;
    const at = effectiveDesignSource;
    mutateDesignPreview(el.selector, { kind: "remove-class", className: trimmed });
    const summary = `remove-class -> ${trimmed}`;
    const elementLabel = el.displayName ?? el.label ?? undefined;
    if (isArtboardDesignSession()) {
      recordVisualEdit({
        file: (activeArtboard ?? getDesignWorkspaceState().activeArtboard)?.fileName ?? "artboard",
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    if (!activeWorkspaceRoot) {
      notifyPreviewOnlyNoWorkspace({
        action: "Remove class",
        targetLabel: elementLabel ?? el.tagName ?? null,
        selector: el.selector ?? null,
        at,
      });
      return;
    }
    postDesignApply(
      environmentHttpBaseUrl,
      {
        kind: "remove-class",
        workspaceRoot: activeWorkspaceRoot,
        ...(url ? { previewUrl: url } : {}),
        ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
        target: buildDesignTarget(el),
        className: trimmed,
      },
      (outcome) => recordDesignPersistOutcome(summary, at, outcome, false, false, elementLabel),
      designAuthHeaders,
      setDesignSaveError,
      {
        action: "Remove class",
        targetLabel: elementLabel ?? el.tagName ?? null,
        selector: el.selector ?? null,
        at,
      },
    );
  };

  const selectDesignParent = () => {
    const selector = selectedDesignElement?.selector;
    if (!selector || !selector.includes(" > ")) return;
    const parentSelector = selector.split(" > ").slice(0, -1).join(" > ").trim();
    if (!parentSelector) return;
    handleServerDesignSelectLayer(parentSelector);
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
    if (activeArtboard && (fabricCanvasRef.current || prototypeCanvasRef.current)) {
      fabricCanvasRef.current?.reorderLayer(direction);
      prototypeCanvasRef.current?.reorderLayer(direction);
      const summary = `reorder sibling ${direction}`;
      recordVisualEdit({
        file: activeArtboard.fileName,
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    mutateDesignPreview(el.selector, { kind: "reorder-sibling", direction });
    const summary = `reorder sibling ${direction}`;
    const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
    if (isArtboardDesignSession()) {
      recordVisualEdit({
        file: currentArtboard?.fileName ?? "artboard",
        line: 1,
        summary: humanizeDesignChange(summary, elementLabel),
        technicalSummary: summary,
        ...(elementLabel ? { elementLabel } : {}),
      });
      return;
    }
    if (!activeWorkspaceRoot) {
      notifyPreviewOnlyNoWorkspace({
        action: "Drag & drop",
        targetLabel: elementLabel,
        selector: el.selector ?? null,
        at,
      });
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
      {
        action: "Drag & drop",
        targetLabel: elementLabel,
        selector: el.selector ?? null,
        at,
      },
    );
  };

  const applyDesignLayerAction = useEffectEvent(
    (selector: string, action: DesignLayerActionKind) => {
      if (!selector) return;
      if (activeArtboard && (fabricCanvasRef.current || prototypeCanvasRef.current)) {
        fabricCanvasRef.current?.performLayerAction(selector, action);
        prototypeCanvasRef.current?.performLayerAction(selector, action);
        return;
      }
      const state = getDesignWorkspaceState();
      const findLayerBySelector = (
        nodes: ReadonlyArray<DesignLayerNode>,
      ): DesignLayerNode | null => {
        for (const node of nodes) {
          if (node.selector === selector) return node;
          if (node.children?.length) {
            const nested = findLayerBySelector(node.children);
            if (nested) return nested;
          }
        }
        return null;
      };
      const curSelected =
        state.selectedElement?.selector === selector ? state.selectedElement : null;
      const matchedLayer = curSelected ? null : findLayerBySelector(state.layers);
      const elementLabel =
        curSelected?.displayName ??
        curSelected?.label ??
        matchedLayer?.displayName ??
        matchedLayer?.label ??
        undefined;
      const at =
        curSelected?.source ??
        (curSelected ? selectedDesignSource : null) ??
        matchedLayer?.source ??
        null;
      const target = curSelected
        ? buildDesignTarget(curSelected)
        : matchedLayer
          ? {
              componentName: matchedLayer.componentName ?? null,
              tagName: matchedLayer.tag || "div",
              className: matchedLayer.className ?? null,
              alt: null,
              textPreview: matchedLayer.textPreview ?? null,
              selector: matchedLayer.selector ?? selector,
            }
          : {
              componentName: null,
              tagName: "div",
              className: null,
              alt: null,
              textPreview: null,
              selector,
            };

      if (action === "lock") {
        const nextLocked =
          curSelected !== null
            ? !curSelected.locked
            : matchedLayer !== null
              ? !matchedLayer.locked
              : undefined;
        mutateDesignPreview(selector, {
          kind: "lock",
          ...(nextLocked !== undefined ? { locked: nextLocked } : {}),
        });
        return;
      }

      if (action === "hide") {
        const currentlyHidden = curSelected?.hidden ?? matchedLayer?.hidden ?? false;
        const nextHidden = !currentlyHidden;
        mutateDesignPreview(selector, {
          kind: "hide",
          hidden: nextHidden,
        });
        if (isArtboardDesignSession()) {
          return;
        }
        if (!activeWorkspaceRoot) {
          notifyPreviewOnlyNoWorkspace({
            action: "Style edit",
            targetLabel: elementLabel ?? target.tagName,
            selector,
            at,
          });
          return;
        }
        const summary = nextHidden ? "hide element" : "show element";
        postDesignApply(
          environmentHttpBaseUrl,
          {
            kind: "style",
            workspaceRoot: activeWorkspaceRoot,
            ...(url ? { previewUrl: url } : {}),
            ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
            target,
            css: { display: nextHidden ? "none" : "" },
          },
          (outcome) => recordDesignPersistOutcome(summary, at, outcome, false, true, elementLabel),
          designAuthHeaders,
          setDesignSaveError,
          {
            action: "Style edit",
            targetLabel: elementLabel ?? target.tagName,
            selector,
            at,
          },
        );
        return;
      }

      if (action === "duplicate") {
        mutateDesignPreview(selector, { kind: "duplicate" });
        if (isArtboardDesignSession()) {
          return;
        }
        if (!activeWorkspaceRoot) {
          notifyPreviewOnlyNoWorkspace({
            action: "Duplicate layer",
            targetLabel: elementLabel ?? target.tagName,
            selector,
            at,
          });
          return;
        }
        postDesignApply(
          environmentHttpBaseUrl,
          {
            kind: "duplicate",
            workspaceRoot: activeWorkspaceRoot,
            ...(url ? { previewUrl: url } : {}),
            ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
            target,
          },
          (outcome) =>
            recordDesignPersistOutcome("duplicate element", at, outcome, false, true, elementLabel),
          designAuthHeaders,
          setDesignSaveError,
          {
            action: "Duplicate layer",
            targetLabel: elementLabel ?? target.tagName,
            selector,
            at,
          },
        );
        return;
      }

      if (action === "delete") {
        mutateDesignPreview(selector, { kind: "delete" });
        if (isArtboardDesignSession()) {
          return;
        }
        if (!activeWorkspaceRoot) {
          notifyPreviewOnlyNoWorkspace({
            action: "Delete layer",
            targetLabel: elementLabel ?? target.tagName,
            selector,
            at,
          });
          return;
        }
        postDesignApply(
          environmentHttpBaseUrl,
          {
            kind: "delete",
            workspaceRoot: activeWorkspaceRoot,
            ...(url ? { previewUrl: url } : {}),
            ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
            target,
          },
          (outcome) =>
            recordDesignPersistOutcome("delete element", at, outcome, false, true, elementLabel),
          designAuthHeaders,
          setDesignSaveError,
          {
            action: "Delete layer",
            targetLabel: elementLabel ?? target.tagName,
            selector,
            at,
          },
        );
      }
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to layer action triggers from DesignLeftSidebar and DesignInspectorBar
  useEffect(() => {
    return subscribeDesignLayerAction(applyDesignLayerAction);
  }, []);

  const insertDesignElement = useEffectEvent(
    (elementKind: string, _promptHint?: string, options?: DesignInsertOptions) => {
      if (!designMode || showEmptyState) return;
      if (activeArtboard && prototypeCanvasRef.current) {
        prototypeCanvasRef.current.insertBlock(
          elementKind,
          _promptHint,
          options?.imageSrc ? { imageSrc: options.imageSrc } : undefined,
        );
        setActiveCanvasTool("select");
        recordVisualEdit({
          file: activeArtboard.fileName,
          line: 1,
          summary: gt`Inserted ${{ kind: elementKind }}`,
          technicalSummary: `insert ${elementKind}`,
        });
        return;
      }
      if (activeArtboard && fabricCanvasRef.current) {
        if (
          elementKind === "heading" ||
          elementKind === "paragraph" ||
          elementKind === "text" ||
          elementKind === "badge"
        ) {
          fabricCanvasRef.current.insertText(options?.text);
        } else if (elementKind === "image" && options?.imageSrc) {
          void fabricCanvasRef.current.insertImage(options.imageSrc);
        } else if (
          elementKind === "shape-circle" ||
          elementKind === "shape-pill" ||
          elementKind === "shape-line" ||
          elementKind === "shape-rect"
        ) {
          fabricCanvasRef.current.insertShape(elementKind);
        } else {
          fabricCanvasRef.current.insertShape("shape-rect");
        }
        setActiveCanvasTool("select");
        recordVisualEdit({
          file: activeArtboard.fileName,
          line: 1,
          summary: gt`Inserted ${{ kind: elementKind }}`,
          technicalSummary: `insert ${elementKind}`,
        });
        return;
      }
      const currentEl = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
      const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
      const anchorSelector =
        currentEl?.selector ?? (currentArtboard ? '[data-sandbox-artboard="true"]' : "body");
      mutateDesignPreview(
        anchorSelector,
        {
          kind: "insert",
          insertKind: elementKind,
          ...(typeof options?.dropX === "number" ? { dropX: options.dropX } : {}),
          ...(typeof options?.dropY === "number" ? { dropY: options.dropY } : {}),
          ...(options?.place ? { place: options.place } : {}),
          ...(options?.text ? { text: options.text } : {}),
          ...(options?.imageSrc ? { imageSrc: options.imageSrc } : {}),
        },
        {
          onInserted: (anchor) => {
            setActiveCanvasTool("select");
            if (isArtboardDesignSession()) {
              recordVisualEdit({
                file: currentArtboard?.fileName ?? "artboard",
                line: 1,
                summary: gt`Inserted ${{ kind: elementKind }}`,
                technicalSummary: `insert ${elementKind}`,
              });
              return;
            }
            if (!activeWorkspaceRoot) {
              notifyPreviewOnlyNoWorkspace({
                action: "Insert block",
                targetLabel: elementKind,
                selector: anchor.selector ?? anchorSelector,
                at: anchor.source ?? currentEl?.source ?? selectedDesignSource,
              });
              return;
            }
            const at = anchor.source ?? currentEl?.source ?? selectedDesignSource;
            const target = anchor.tagName
              ? {
                  componentName: currentEl?.componentName ?? null,
                  tagName: anchor.tagName,
                  className: anchor.className ?? null,
                  alt: null,
                  textPreview: anchor.text ?? null,
                  selector: anchor.selector ?? anchorSelector,
                }
              : currentEl
                ? buildDesignTarget(currentEl)
                : {
                    componentName: null,
                    tagName: "div",
                    className: null,
                    alt: null,
                    textPreview: null,
                    selector: anchorSelector,
                  };
            postDesignApply(
              environmentHttpBaseUrl,
              {
                kind: "insert",
                workspaceRoot: activeWorkspaceRoot,
                ...(url ? { previewUrl: url } : {}),
                ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
                target,
                elementKind,
                place: options?.place ?? "after",
                ...(options?.text ? { text: options.text } : {}),
                ...(options?.imageSrc ? { imageSrc: options.imageSrc } : {}),
              },
              (outcome) =>
                recordDesignPersistOutcome(
                  `insert ${elementKind}`,
                  at ?? null,
                  outcome,
                  true,
                  true,
                  elementKind,
                ),
              designAuthHeaders,
              setDesignSaveError,
              {
                action: "Insert block",
                targetLabel: elementKind,
                selector: target.selector ?? anchorSelector,
                at: at ?? null,
              },
            );
          },
        },
      );
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to direct DOM + Insert requests from DesignLeftSidebar without invoking AI chat
  useEffect(() => {
    return subscribeDesignInsert((elementKind, promptHint, options) => {
      insertDesignElement(elementKind, promptHint, options);
    });
  }, []);

  const toNormalizedInsertDrop = useEffectEvent((clientX: number, clientY: number) => {
    const rect =
      (isServerTab
        ? serverSurfaceBoxRef.current
        : serverBodyRef.current
      )?.getBoundingClientRect() ?? null;
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    return {
      dropX: (clientX - rect.left) / rect.width,
      dropY: (clientY - rect.top) / rect.height,
    };
  });

  const clearNativeInsertDropPreview = useEffectEvent(() => {
    if (isNativeDesktopDesign && previewBridge?.design && runtimeTabId) {
      void previewBridge.design
        .mutateElement(runtimeTabId, { selector: "body", kind: "clear-drop-preview" })
        .catch(() => undefined);
    }
  });

  const previewNativeInsertDrop = useEffectEvent((clientX: number, clientY: number) => {
    const drop = toNormalizedInsertDrop(clientX, clientY);
    if (!isNativeDesktopDesign || !previewBridge?.design || !runtimeTabId) return;
    if (drop) {
      void previewBridge.design
        .mutateElement(runtimeTabId, {
          selector: "body",
          kind: "preview-drop",
          dropX: drop.dropX,
          dropY: drop.dropY,
        })
        .catch(() => undefined);
    } else {
      clearNativeInsertDropPreview();
    }
  });

  const commitInsertDrop = useEffectEvent(
    (
      clientX: number,
      clientY: number,
      drag: { readonly kind: string; readonly promptHint: string },
    ) => {
      const drop = toNormalizedInsertDrop(clientX, clientY);
      clearNativeInsertDropPreview();
      setDesignInsertDrag(null);
      setInsertDragPos(null);
      if (drop) {
        insertDesignElement(drag.kind, drag.promptHint, {
          dropX: drop.dropX,
          dropY: drop.dropY,
        });
      }
    },
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drives cross-surface pointer drag-to-insert over native Electron WebContentsView and ServerBrowserSurface
  useEffect(() => {
    if (!activeInsertDrag) return;
    let rafId = 0;
    let pendingPoint: { x: number; y: number } | null = null;

    const handleMove = (event: PointerEvent) => {
      pendingPoint = { x: event.clientX, y: event.clientY };
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (!pendingPoint) return;
        setInsertDragPos(pendingPoint);
        previewNativeInsertDrop(pendingPoint.x, pendingPoint.y);
      });
    };

    const handleUp = (event: PointerEvent) => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      commitInsertDrop(event.clientX, event.clientY, activeInsertDrag);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      clearNativeInsertDropPreview();
      setDesignInsertDrag(null);
      setInsertDragPos(null);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      clearNativeInsertDropPreview();
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeInsertDrag]);

  const applyDesignImageSrc = (imageSrc: string) => {
    if (activeArtboard && fabricCanvasRef.current) {
      void fabricCanvasRef.current.replaceImage(imageSrc);
      return;
    }
    const el = getDesignWorkspaceState().selectedElement ?? selectedDesignElement;
    if (!el?.selector) return;
    mutateDesignPreview(el.selector, { kind: "image", imageSrc });
    if (!isArtboardDesignSession()) {
      const at = el.source ?? selectedDesignSource;
      const targetLabel = el.displayName ?? el.label ?? el.tagName ?? null;
      if (!activeWorkspaceRoot) {
        notifyPreviewOnlyNoWorkspace({
          action: "Image edit",
          targetLabel,
          selector: el.selector,
          at,
        });
        return;
      }
      postDesignApply(
        environmentHttpBaseUrl,
        {
          kind: "image",
          workspaceRoot: activeWorkspaceRoot,
          ...(url ? { previewUrl: url } : {}),
          ...(at ? { at: { file: at.file, line: at.line, col: at.col } } : {}),
          target: buildDesignTarget(el),
          imageSrc,
        },
        (outcome) =>
          recordDesignPersistOutcome("update image source", at, outcome, false, true, targetLabel),
        designAuthHeaders,
        (reason) => {
          setDesignSaveError(reason);
        },
        {
          action: "Image edit",
          targetLabel,
          selector: el.selector,
          at,
        },
      );
    }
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
      const cssZoom =
        typeof el.computedStyles?.cssZoom === "number" && el.computedStyles.cssZoom > 0
          ? el.computedStyles.cssZoom
          : 1;
      const w = Math.max(12, Math.round(next.width / cssZoom));
      const h = Math.max(12, Math.round(next.height / cssZoom));
      applyDesignCss({ width: `${w}px`, height: `${h}px` }, `resize (${w}×${h}px)`);
    },
  );

  const applyArtboardViewportPreset = useEffectEvent(
    (preset: "fit" | "1:1" | "4:5" | "16:9" | "og" | "a4") => {
      if (tabId && runtimeTabId && viewport._tag !== "fill") {
        const target = { threadRef, tabId, runtimeTabId };
        if (isServerTab) {
          serverSurfaceRef.current?.viewport(FILL_PREVIEW_VIEWPORT);
        }
        void commitBrowserViewportChange(target, FILL_PREVIEW_VIEWPORT).catch(() => undefined);
      }
      if (preset === "fit") {
        fabricCanvasRef.current?.fitCanvas();
        prototypeCanvasRef.current?.fitCanvas();
        return;
      }
      const targetArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
      if (!targetArtboard || !environmentHttpBaseUrl) return;
      const presetDimensions =
        preset === "1:1"
          ? { width: 1080, height: 1080 }
          : preset === "4:5"
            ? { width: 1080, height: 1350 }
            : preset === "16:9"
              ? { width: 1920, height: 1080 }
              : preset === "og"
                ? { width: 1200, height: 630 }
                : { width: 794, height: 1123 };
      void pendingArtboardSaveRef.current
        .then(() =>
          fetch(
            designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards/resize"),
            designFetchInit(
              {
                scope: targetArtboard.scope,
                fileName: targetArtboard.fileName,
                preset,
                width: presetDimensions.width,
                height: presetDimensions.height,
                workspaceRoot: activeWorkspaceRoot ?? null,
              },
              designAuthHeaders,
            ),
          ),
        )
        .then(async (res) => {
          if (!res.ok) return;
          const data = (await res.json().catch(() => null)) as {
            readonly ok?: boolean;
            readonly artboard?: DesignArtboardSummary;
            readonly artboards?: ReadonlyArray<DesignArtboardSummary>;
          } | null;
          if (!data?.ok) return;
          if (data.artboards) {
            setDesignArtboards(data.artboards);
          } else if (data.artboard) {
            const resized = data.artboard;
            setDesignArtboards(
              getDesignWorkspaceState().artboards.map((item) =>
                item.id === resized.id ? resized : item,
              ),
            );
          }
          if (data.artboard) setDesignActiveArtboard(data.artboard);
          if (!fabricCanvasRef.current) {
            handleRefresh();
          }
        })
        .catch(() => undefined);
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
    queueMicrotask(() => {
      suppressOutboundDesignSyncRef.current = false;
    });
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
      if (
        activeArtboard &&
        environmentHttpBaseUrl &&
        (fabricCanvasRef.current || prototypeCanvasRef.current)
      ) {
        const targetUrl = designEndpointUrl(environmentHttpBaseUrl, activeArtboard.url);
        void fetch(targetUrl, {
          credentials: designCredentials(designAuthHeaders),
          ...(designAuthHeaders ? { headers: designAuthHeaders } : {}),
        })
          .then((res) => (res.ok ? res.text() : ""))
          .then((html) => {
            if (html) {
              void fabricCanvasRef.current?.reloadIfChanged(html);
              prototypeCanvasRef.current?.reloadIfChanged(html);
            }
          })
          .catch(() => undefined);
      }
    }
  });

  const prevAgentWorkingForArtboardRef = useRef(agentWorking);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reloads Fabric artboard from disk after AI agent completes an edit
  useEffect(() => {
    const wasWorking = prevAgentWorkingForArtboardRef.current;
    prevAgentWorkingForArtboardRef.current = agentWorking;
    if (!wasWorking || agentWorking || !activeArtboard || !environmentHttpBaseUrl) return;
    const targetUrl = designEndpointUrl(environmentHttpBaseUrl, activeArtboard.url);
    void fetch(targetUrl, {
      credentials: designCredentials(designAuthHeaders),
      ...(designAuthHeaders ? { headers: designAuthHeaders } : {}),
    })
      .then((res) => (res.ok ? res.text() : ""))
      .then((html) => {
        if (html) {
          void fabricCanvasRef.current?.reloadIfChanged(html);
          prototypeCanvasRef.current?.reloadIfChanged(html);
        }
      })
      .catch(() => undefined);
  }, [agentWorking, activeArtboard, environmentHttpBaseUrl, designAuthHeaders]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- routes in-place image replacement requests into the active FabricImage layer
  useEffect(() => {
    return subscribeDesignReplaceImage((imageSrc, selector) => {
      if (fabricCanvasRef.current) {
        void fabricCanvasRef.current.replaceImage(imageSrc, selector);
      }
    });
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to shared server-sent Design Mode control events from MCP tools
  useEffect(() => {
    if (!environmentHttpBaseUrl) return;
    return subscribeDesignEvents(
      {
        httpBaseUrl: environmentHttpBaseUrl,
        bearerToken: environmentBearerToken,
        threadId: threadRef.threadId,
      },
      applyInboundDesignState,
    );
  }, [environmentBearerToken, environmentHttpBaseUrl, threadRef.threadId]);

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
        !showEmptyState ? (
          <Suspense fallback={null}>
            <DesignCanvasToolbar
              url={url}
              activeViewport={activeDesignViewportPreset}
              activeViewportWidth={viewport._tag === "fill" ? null : viewport.width}
              canUndo={canUndo}
              canRedo={canRedo}
              agentWorking={agentWorking}
              managedServerStatus={managedServer?.status ?? "idle"}
              onReturnToHome={returnToDesignHome}
              onStartServer={
                activeWorkspaceRoot
                  ? () => {
                      handleUserServerAction("ensure", undefined, true);
                    }
                  : undefined
              }
              onRestartServer={
                activeWorkspaceRoot
                  ? () => {
                      handleUserServerAction("restart", undefined, true);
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
                if (prototypeCanvasRef.current) {
                  prototypeCanvasRef.current.undo();
                  return;
                }
                const entry = popDesignUndo();
                if (!entry) return;
                const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
                const artboardSnap = entry.files.find((f) => f.path.startsWith("__artboard__:"));
                if (artboardSnap && currentArtboard) {
                  void saveArtboardHtmlContent(currentArtboard, artboardSnap.before).then(() => {
                    if (fabricCanvasRef.current) {
                      void fabricCanvasRef.current.loadFromHtml(artboardSnap.before);
                    } else {
                      handleRefresh();
                    }
                  });
                  return;
                }
                if (!activeWorkspaceRoot) return;
                postDesignApply(
                  environmentHttpBaseUrl,
                  {
                    kind: "restore",
                    workspaceRoot: activeWorkspaceRoot,
                    files: entry.files.map((f) => ({ path: f.path, content: f.before })),
                  },
                  () => {
                    refreshDesignDiff();
                    setTimeout(() => {
                      refreshDesignLayers();
                      refreshDesignSelectionBox({ waitForSettled: true });
                    }, 250);
                  },
                  designAuthHeaders,
                );
              }}
              onRedo={() => {
                if (prototypeCanvasRef.current) {
                  prototypeCanvasRef.current.redo();
                  return;
                }
                const entry = popDesignRedo();
                if (!entry) return;
                const currentArtboard = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
                const artboardSnap = entry.files.find((f) => f.path.startsWith("__artboard__:"));
                if (artboardSnap && currentArtboard) {
                  void saveArtboardHtmlContent(currentArtboard, artboardSnap.after).then(() => {
                    if (fabricCanvasRef.current) {
                      void fabricCanvasRef.current.loadFromHtml(artboardSnap.after);
                    } else {
                      handleRefresh();
                    }
                  });
                  return;
                }
                if (!activeWorkspaceRoot) return;
                postDesignApply(
                  environmentHttpBaseUrl,
                  {
                    kind: "restore",
                    workspaceRoot: activeWorkspaceRoot,
                    files: entry.files.map((f) => ({ path: f.path, content: f.after })),
                  },
                  () => {
                    refreshDesignDiff();
                    setTimeout(() => {
                      refreshDesignLayers();
                      refreshDesignSelectionBox({ waitForSettled: true });
                    }, 250);
                  },
                  designAuthHeaders,
                );
              }}
            />
          </Suspense>
        ) : null
      ) : (
        <PreviewChromeRow
          url={url}
          artboardHeader={
            activeArtboard
              ? {
                  title: activeArtboard.title,
                  width: activeArtboard.width,
                  height: activeArtboard.height,
                  onFit: () => applyArtboardViewportPreset("fit"),
                }
              : undefined
          }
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
            moreMenuActions || (!showEmptyState && runtimeTabId !== null) ? (
              <div className="flex items-center gap-0.5">
                {!showEmptyState && runtimeTabId !== null ? (
                  <SharedTooltipTrigger
                    render={
                      <Button
                        variant="ghost-muted"
                        size="xs"
                        type="button"
                        onClick={() => {
                          setDesignReturnThreadRef(threadRef);
                          setDesignWorkspaceMode("design");
                        }}
                        aria-label={gt`Edit in Design`}
                      />
                    }
                    label={gt`Edit in Design`}
                  >
                    <PaletteIcon className="text-primary" />
                    <span className={activeArtboard ? "inline" : "hidden sm:inline"}>
                      {activeArtboard ? <T>Edit in Design</T> : <T>Design</T>}
                    </span>
                  </SharedTooltipTrigger>
                ) : null}
                {moreMenuActions ? (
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
                ) : null}
              </div>
            ) : null
          }
        />
      )}
      {designMode && !designFullPreview && !showEmptyState && aiReview.status !== "idle" ? (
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
          onClick={(event) => {
            if (designEditingActive && event.target === event.currentTarget) {
              clearDesignSelection();
            }
          }}
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col",
            designMode && !designFullPreview && !showEmptyState && "bg-muted/35 p-2.5",
          )}
        >
          <div
            onClick={(event) => {
              if (designEditingActive && event.target === event.currentTarget) {
                clearDesignSelection();
              }
            }}
            className="flex min-h-0 flex-1 gap-2"
          >
            {designMode && !designFullPreview && !showEmptyState && activeArtboard ? (
              <div
                onClick={(event) => {
                  if (designEditingActive && event.target === event.currentTarget) {
                    clearDesignSelection();
                  }
                }}
                className="relative z-30 flex shrink-0 items-start pt-0.5"
              >
                <Suspense fallback={null}>
                  <DesignToolRail
                    orientation="vertical"
                    activeTool={activeCanvasTool}
                    onSelectTool={setActiveCanvasTool}
                    onInsertText={() => insertDesignElement("heading")}
                    onInsertShape={(variant) => insertDesignElement(variant ?? "shape-rect")}
                    onInsertImage={(imageSrc) =>
                      insertDesignElement("image", undefined, { imageSrc })
                    }
                    onSelectBackground={() => {
                      handleServerDesignSelectLayer(
                        activeArtboard ? '[data-sandbox-artboard="true"]' : "body",
                      );
                    }}
                    hasSelection={Boolean(selectedDesignElement?.selector)}
                    onDeleteSelected={() => {
                      const selector = selectedDesignElement?.selector;
                      if (selector) applyDesignLayerAction(selector, "delete");
                    }}
                    onExportPng={() => void exportActiveArtboard("png")}
                    onFitCanvas={() => applyArtboardViewportPreset("fit")}
                    onNewArtboard={() => {
                      const current = activeArtboard ?? getDesignWorkspaceState().activeArtboard;
                      const isProto = isDesignPrototypePreset(current?.preset);
                      const initialHtml = isProto
                        ? prototypeCanvasRef.current?.getHtml()
                        : undefined;
                      void createAndOpenArtboard({
                        ...(current ? { scope: current.scope } : {}),
                        preset: isProto
                          ? (current?.preset as "desktop" | "tablet" | "mobile")
                          : "custom",
                        width: current?.width ?? 1080,
                        height: current?.height ?? 1080,
                        title: current ? gt`${current.title} Copy` : gt`Untitled Artboard`,
                        ...(initialHtml ? { initialHtml } : {}),
                      });
                    }}
                  />
                </Suspense>
              </div>
            ) : null}
            <div
              ref={serverBodyRef}
              onClick={(event) => {
                if (designEditingActive && event.target === event.currentTarget) {
                  clearDesignSelection();
                }
              }}
              className={cn(
                "relative min-h-0 flex-1 overflow-hidden",
                designMode &&
                  !designFullPreview &&
                  !showEmptyState &&
                  "rounded-xl border border-border/80 bg-background shadow-md",
              )}
            >
              {activeArtboard && !showEmptyState && environmentHttpBaseUrl ? (
                isDesignPrototypePreset(activeArtboard.preset) ? (
                  <Suspense fallback={null}>
                    <PrototypeCanvas
                      ref={prototypeCanvasRef}
                      artboard={activeArtboard}
                      artboardUrl={designEndpointUrl(environmentHttpBaseUrl, activeArtboard.url)}
                      fetchCredentials={designCredentials(designAuthHeaders)}
                      fetchHeaders={designAuthHeaders}
                      onLayersChange={(layers) => setDesignLayers(layers)}
                      onSelectionChange={(selected) => setDesignSelectedElement(selected)}
                      onPersistHtml={(nextHtml, previousHtml, summary, recordHistory = true) => {
                        if (recordHistory) {
                          pushDesignEditHistory({
                            summary,
                            files: [
                              {
                                path: `__artboard__:${activeArtboard.fileName}`,
                                before: previousHtml,
                                after: nextHtml,
                              },
                            ],
                          });
                        }
                        void saveArtboardHtmlContent(activeArtboard, nextHtml);
                      }}
                      onSendToBuild={(_protoHtml, protoArtboard) => {
                        const fileRef =
                          protoArtboard.scope === "project"
                            ? `.sandbox/design/${protoArtboard.fileName}`
                            : protoArtboard.fileName;
                        setComposerPrompt(
                          threadRef,
                          `Build the UI prototype "${protoArtboard.title}" saved at \`${fileRef}\` into the app using our existing components, layout tokens, and styling. Read the full HTML file first so nothing is missed.`,
                        );
                        setDesignWorkspaceMode("code");
                        toastManager.add({
                          type: "success",
                          title: gt`Prototype sent to Build`,
                          description: gt`Prompt is ready in the Build composer.`,
                        });
                      }}
                    />
                  </Suspense>
                ) : (
                  <Suspense fallback={null}>
                    <FabricArtboardCanvas
                      ref={fabricCanvasRef}
                      artboard={activeArtboard}
                      artboardUrl={designEndpointUrl(environmentHttpBaseUrl, activeArtboard.url)}
                      fetchCredentials={designCredentials(designAuthHeaders)}
                      fetchHeaders={designAuthHeaders}
                      activeTool={activeCanvasTool}
                      onSelectTool={setActiveCanvasTool}
                      onLayersChange={(layers) => setDesignLayers(layers)}
                      onSelectionChange={(selected) => setDesignSelectedElement(selected)}
                      onPersistHtml={(nextHtml, previousHtml, summary) => {
                        pushDesignEditHistory({
                          summary,
                          files: [
                            {
                              path: `__artboard__:${activeArtboard.fileName}`,
                              before: previousHtml,
                              after: nextHtml,
                            },
                          ],
                        });
                        void saveArtboardHtmlContent(activeArtboard, nextHtml);
                      }}
                    />
                  </Suspense>
                )
              ) : runtimeTabId && snapshot && isServerTab ? (
                <>
                  {viewport._tag !== "fill" && !showEmptyState && !isUnreachable ? (
                    <div className="absolute inset-x-0 top-0 z-10">
                      <BrowserDeviceToolbar
                        setting={viewport}
                        width={serverToolbarWidth}
                        aspectRatio={serverLockedAspectRatio}
                        onAspectRatioChange={setServerAspectRatio}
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
                      hideControlBar={showEmptyState || Boolean(activeArtboard) || designMode}
                      onFirstFrame={() => setServerStreamSettledTabId(runtimeTabId)}
                      onNoFrames={() => setServerStreamSettledTabId(runtimeTabId)}
                      onControl={(control) =>
                        setServerControlledTabId(
                          control?.controller === "you" ? runtimeTabId : null,
                        )
                      }
                      onPopup={(popupTabId) => showPreviewPopup(threadRef, popupTabId, "panel")}
                      {...(designEditingActive && environmentHttpBaseUrl
                        ? {
                            designDragMode: effectiveDesignDragMode,
                            designSiblingLayout: loading ? null : designSelectedSiblingLayout,
                            designCrossContainerDrop: loading ? null : designCrossContainerDrop,
                            designElementLocked: Boolean(selectedDesignElement?.locked),
                            onDesignClick: handleServerDesignClick,
                            onDesignDeselect: clearDesignSelection,
                            onDesignDoubleClick: handleServerDesignDoubleClick,
                            onDesignHover: handleServerDesignHover,
                            onDesignDragEnd: handleServerDesignDragEnd,
                            onDesignResizeEnd: handleServerDesignResizeEnd,
                            designInlineTextEdit: inlineTextEdit
                              ? {
                                  initialText: inlineTextEdit.initialText,
                                  onCommit: (nextText) => {
                                    setInlineTextEdit(null);
                                    if (nextText !== inlineTextEdit.initialText) {
                                      applyDesignText(nextText);
                                    }
                                  },
                                  onCancel: () => setInlineTextEdit(null),
                                }
                              : null,
                            onDesignBlockReorder: ({ fromIndex, toIndex }) =>
                              applyDesignBlockReorder(fromIndex, toIndex),
                            onDesignBlockDragMove: handleServerDesignBlockDragMove,
                            onDesignBlockMove: handleServerDesignBlockMove,
                            onDesignReorderBlocked: handleDesignReorderBlocked,
                            onDesignDrop: (drop) =>
                              insertDesignElement(drop.kind, drop.promptHint, {
                                dropX: drop.dropX,
                                dropY: drop.dropY,
                              }),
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
                  <Suspense fallback={null}>
                    <DesignHome
                      target={activeDesignHomeTarget}
                      onSelectTarget={(nextTarget) => {
                        setDesignHomeTargetOverride(nextTarget);
                      }}
                      onBackToBuild={() => setDesignWorkspaceMode("code")}
                      managedServer={managedServer}
                      lastAppUrl={designTargetState.lastAppUrl}
                      configuredUrls={configuredUrls}
                      projectRecentUrls={projectRecentHistory.map((entry) => entry.url)}
                      onOpenAppUrl={(targetUrl) => openManagedServerUrl(targetUrl)}
                      onServerAction={(action, command) =>
                        handleUserServerAction(action, command, true)
                      }
                      onCreateArtboard={(input) => void createAndOpenArtboard(input)}
                      creatingArtboard={creatingArtboard}
                    />
                  </Suspense>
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
              {!showEmptyState && navStatus._tag === "LoadFailed" && navStatus.download ? (
                <div className="absolute inset-0 z-10 bg-background">
                  <ServerTabFileNotShown
                    threadRef={threadRef}
                    tabId={snapshot?.tabId ?? ""}
                    url={navStatus.url}
                    download={navStatus.download}
                  />
                </div>
              ) : !showEmptyState && navStatus._tag === "LoadFailed" ? (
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
                                undefined,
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
            </div>
          </div>
          {designMode && !designFullPreview && !showEmptyState ? (
            <Suspense fallback={null}>
              <DesignFloatingComposer variant="docked" />
            </Suspense>
          ) : null}
          {designMode && !designFullPreview && !showEmptyState ? (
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
              <span className="flex shrink-0 items-center gap-2">
                {designDiagnostics.length > 0 ? (
                  <button
                    type="button"
                    data-sandbox-design-issues-badge
                    onClick={() => requestDesignInspectorTab("changes")}
                    className="inline-flex h-4 cursor-pointer items-center gap-1 rounded bg-destructive/15 px-1.5 font-sans text-3xs font-medium text-destructive transition-colors hover:bg-destructive/25"
                  >
                    <span>
                      <T>
                        Issues (<Var>{designDiagnostics.length}</Var>)
                      </T>
                    </span>
                  </button>
                ) : null}
                <span>
                  {activeArtboard
                    ? `${activeArtboard.width}×${activeArtboard.height}`
                    : viewport._tag === "fill"
                      ? gt`Fill`
                      : `${viewport.width}px`}
                  {" · "}
                  {gt`Auto-saved`}
                </span>
              </span>
            </div>
          ) : null}
        </div>
        {designMode && !designFullPreview && !showEmptyState ? (
          <Suspense fallback={null}>
            <DesignRightPanel
              inspectorProps={{
                selectedKey:
                  selectedDesignElement?.selector ?? selectedDesignElement?.label ?? null,
                selectedSource: effectiveDesignSource,
                selectedLabel: selectedDesignElement?.label ?? null,
                selectedDisplayName: selectedDesignElement?.displayName ?? null,
                selectedComponentName: selectedDesignElement?.componentName ?? null,
                selectedText: selectedDesignElement?.textContent ?? null,
                selectedStyles: selectedDesignElement?.computedStyles ?? null,
                selectedTagName: selectedDesignElement?.tagName ?? null,
                selectedClassName: selectedDesignElement?.className ?? null,
                selectedLocked: Boolean(selectedDesignElement?.locked),
                selectedHidden: Boolean(selectedDesignElement?.hidden),
                selectedImageSrc: selectedDesignElement?.imageSrc ?? null,
                selectedIsMultiSelect: Boolean(selectedDesignElement?.isMultiSelect),
                selectedIsGroup: Boolean(selectedDesignElement?.isGroup),
                isArtboard: Boolean(activeArtboard),
                artboardDimensions: activeArtboard
                  ? { width: activeArtboard.width, height: activeArtboard.height }
                  : null,
                ...(selectedDesignElement?.breadcrumb
                  ? { selectedBreadcrumb: selectedDesignElement.breadcrumb }
                  : {}),
                pickActive:
                  pickActive ||
                  (designMode &&
                    effectiveDesignInteractionMode === "design" &&
                    (isServerTab || isNativeDesktopDesign)),
                activeWorkspaceRoot,
                saveError: designSaveError,
                onDismissSaveError: () => setDesignSaveError(null),
                gitDiffSummary: designGitDiff || null,
                onRefreshDiff: refreshDesignDiff,
                onPickElement: () => {
                  if (previewBridge && tabId && !isServerTab && !isNativeDesktopDesign) {
                    handlePickElement();
                  } else {
                    setDesignInteractionMode("design");
                  }
                },
                onApplyCss: applyDesignCss,
                onApplyText: applyDesignText,
                onRemoveClass: applyDesignRemoveClass,
                ...(selectedDesignElement?.selector?.includes(" > ")
                  ? { onSelectParent: selectDesignParent }
                  : {}),
                onReorderSibling: applyDesignReorder,
                ...(activeArtboard
                  ? {
                      onAlign: (direction) => {
                        fabricCanvasRef.current?.alignSelected(direction);
                      },
                      onGroupSelected: () => {
                        fabricCanvasRef.current?.groupSelected();
                      },
                      onUngroupSelected: () => {
                        fabricCanvasRef.current?.ungroupSelected();
                      },
                    }
                  : {}),
                onLayerAction: (action) => {
                  const selector = selectedDesignElement?.selector;
                  if (selector) applyDesignLayerAction(selector, action);
                },
                onReplaceImage: applyDesignImageSrc,
                onConvertToEditableLayers: ({ cleanPlate }) => {
                  handleConvertImageToEditableLayers(cleanPlate);
                },
                onClose: () => {
                  setDesignWorkspaceMode("code");
                  useRightPanelStore.getState().setMaximized(threadRef, false);
                },
              }}
            />
          </Suspense>
        ) : null}
      </div>
      {activeInsertDrag && insertDragPos ? (
        <div
          className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-lg border border-primary/50 bg-popover/95 px-2.5 py-1 text-2xs font-medium text-foreground shadow-lg backdrop-blur-md"
          style={{ left: insertDragPos.x + 12, top: insertDragPos.y + 12 }}
        >
          <span className="size-1.5 rounded-full bg-primary" />
          <span>{activeInsertDrag.label}</span>
        </div>
      ) : null}
    </div>
  );
}
