import {
  createPreviewFramePainter,
  createPreviewStreamClient,
  previewStreamControlLabel,
  previewStreamModifiers,
  type PreviewStreamClient,
  type PreviewStreamControl,
  type PreviewStreamDownload,
  type PreviewStreamFileChooser,
  uploadPreviewStreamFiles,
  type PreviewStreamInput,
  type PreviewStreamMouseButton,
  type PreviewStreamPointer,
  type PreviewStreamSelectMenu,
  type PreviewStreamViewport,
  previewStreamHostSetupMessage,
} from "@t3tools/client-runtime/preview/server-browser-stream";
import type {
  EnvironmentId,
  PreviewStreamHostSetup,
  PreviewViewportSetting,
} from "@t3tools/contracts";
import {
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type Ref,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { msg, T, useGT, useMessages } from "gt-react";

import { AgentCursorMark } from "~/components/preview/AgentBrowserCursor";
import { CommandBlock } from "~/components/CommandBlock";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem } from "~/components/ui/menu";
import { toastManager } from "~/components/ui/toast";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { useStableCallback } from "~/hooks/useStableCallback";
import { m } from "~/i18n/messages";
import { cn } from "~/lib/utils";
import { refreshPreviewStreamAccess, usePreviewStreamAccess } from "~/state/previewStream";
import { observeResize } from "~/lib/observeResize";

export interface ServerBrowserHandle {
  readonly navigate: (url: string) => void;
  readonly history: (delta: -1 | 1) => void;
  readonly reload: (options?: { readonly ignoreCache?: boolean }) => void;
  readonly stopLoading: () => void;
  readonly viewport: (setting: PreviewViewportSetting) => void;
  readonly canvas: () => HTMLCanvasElement | null;
}

const RESIZE_THROTTLE_MS = 150;
// Shrink hysteresis avoids reconnecting the WS/CDP stream on small layout jitter.
const CAP_SHRINK_HYSTERESIS = 0.85;
// Reuse nearby probes when a slow link would return the tap's answer after it ends.
const PROBE_REUSE_PX = 24;
const PROBE_REUSE_MS = 10_000;
// Android keyboards report Backspace as text deletion, so keep a deletable sentinel.
const INPUT_SENTINEL = "\u200b";
const BACKSPACE = { key: "Backspace", code: "Backspace", keyCode: 8 } as const;
const DELETE = { key: "Delete", code: "Delete", keyCode: 46 } as const;
const COPY = { key: "c", code: "KeyC", keyCode: 67 } as const;
const CUT = { key: "x", code: "KeyX", keyCode: 88 } as const;
const CTRL = 2;
const MAX_UNAUTHORIZED_REFUSALS = 3;
const TAP_SLOP_PX = 8;
const MULTI_CLICK_MS = 500;
const MULTI_CLICK_SLOP_PX = 4;
const WHEEL_LINE_PX = 16;
// The server answers a new viewer with a still within seconds, so silence means Chromium is not painting.
const NO_FRAME_TIMEOUT_MS = 10_000;

const subscribeDocumentVisibility = (onStoreChange: () => void) => {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("visibilitychange", onStoreChange);
  return () => document.removeEventListener("visibilitychange", onStoreChange);
};
const getDocumentHidden = () => typeof document !== "undefined" && document.hidden;
const getServerDocumentHidden = () => false;

type MouseInput = Extract<PreviewStreamInput, { type: "mouse" }>;
type WheelInput = Extract<PreviewStreamInput, { type: "wheel" }>;

interface PagePoint {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

interface TouchGesture {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  lastX: number;
  lastY: number;
  panning: boolean;
}

interface TouchProbe {
  readonly x: number;
  readonly y: number;
  editable: boolean | null;
  answered: boolean;
  tapped: boolean;
}

interface DialogIdentity {
  readonly environmentId: EnvironmentId;
  readonly threadId: string;
  readonly tabId: string;
  readonly dialogId: string;
}

function sameDialogIdentity(left: DialogIdentity | null, right: DialogIdentity | null): boolean {
  if (!left || !right) return false;
  return (
    left.environmentId === right.environmentId &&
    left.threadId === right.threadId &&
    left.tabId === right.tabId &&
    left.dialogId === right.dialogId
  );
}

function sameUnidentifiedDialog(
  previous: PreviewStreamControl["dialog"],
  next: PreviewStreamControl["dialog"],
): boolean {
  if (!previous || !next) return false;
  return (
    previous.dialogId === undefined &&
    previous.authChallengeId === undefined &&
    next.dialogId === undefined &&
    next.authChallengeId === undefined &&
    previous.type === next.type &&
    previous.message === next.message &&
    previous.defaultValue === next.defaultValue
  );
}

const buttonOf = (button: number): PreviewStreamMouseButton =>
  button === 0 ? "left" : button === 1 ? "middle" : button === 2 ? "right" : "none";

const pressedButtonOf = (buttons: number): PreviewStreamMouseButton =>
  buttons & 1 ? "left" : buttons & 2 ? "right" : buttons & 4 ? "middle" : "none";

// Mouse thumb buttons: `button === 3` is Back, `button === 4` is Forward.
const historyDeltaOf = (button: number): -1 | 1 | null =>
  button === 3 ? -1 : button === 4 ? 1 : null;

/** Browsers may refuse a write that arrives after the key press; a toast button is a fresh gesture. */
async function copyPageText(text: string) {
  try {
    await writeTextToClipboard(text);
  } catch {
    const id = toastManager.add({
      type: "info",
      title: m(msg("The page copied text")),
      actionProps: {
        children: m(msg({ context: "verb, copies text to the clipboard" })`Copy`),
        onClick: () => {
          toastManager.close(id);
          void writeTextToClipboard(text).catch(() => undefined);
        },
      },
    });
  }
}

function offerDownload(download: PreviewStreamDownload) {
  const id = toastManager.add({
    type: "info",
    title: m(msg`Downloaded ${{ fileName: download.fileName }}`),
    actionProps: {
      children: m(msg({ context: "verb, saves a downloaded file" })`Save`),
      onClick: () => {
        toastManager.close(id);
        const anchor = document.createElement("a");
        anchor.href = download.url;
        anchor.download = download.fileName;
        anchor.click();
      },
    },
  });
}

export interface DesignNormalizedRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface DesignCrossContainerDropPreview {
  readonly containerRect: DesignNormalizedRect;
  readonly lineRect?: DesignNormalizedRect | null | undefined;
  readonly place: "before" | "after" | "inside";
  readonly label?: string | null | undefined;
}

export interface DesignSiblingLayout {
  readonly parentRect: DesignNormalizedRect;
  readonly axis: "x" | "y";
  readonly fromIndex: number;
  readonly isDynamic?: boolean | undefined;
  readonly siblings: ReadonlyArray<{
    readonly index: number;
    readonly rect: DesignNormalizedRect;
  }>;
}

const DYNAMIC_LIST_BLOCKED_REASON =
  "This element is rendered inside a repeated list (.map()), so reordering it in JSX cannot be saved automatically. You can still restyle it here, or ask AI to reorder the list data.";

function computeNormalizedDropSlot(
  layout: DesignSiblingLayout,
  point: { readonly x: number; readonly y: number },
): number {
  for (let i = 0; i < layout.siblings.length; i += 1) {
    const r = layout.siblings[i]!.rect;
    const mid = layout.axis === "x" ? r.left + r.width / 2 : r.top + r.height / 2;
    const pos = layout.axis === "x" ? point.x : point.y;
    if (pos < mid) return i;
  }
  return layout.siblings.length;
}

export function ServerBrowserSurface(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: string;
  readonly tabId: string;
  readonly visible: boolean;
  readonly followSize?: boolean;
  readonly controlPosition?: "top" | "bottom";
  readonly hideControlBar?: boolean;
  readonly onFirstFrame?: () => void;
  readonly onNoFrames?: () => void;
  readonly onViewport?: (viewport: PreviewStreamViewport) => void;
  readonly onControl?: (control: PreviewStreamControl | null) => void;
  readonly onPopup?: (tabId: string) => void;
  readonly onDesignClick?: (point: {
    readonly x: number;
    readonly y: number;
    readonly drillDown?: boolean;
  }) => void;
  readonly onDesignDeselect?: () => void;
  readonly onDesignDoubleClick?: (point: { readonly x: number; readonly y: number }) => void;
  readonly onDesignHover?: (point: { readonly x: number; readonly y: number } | null) => void;
  readonly onDesignDragEnd?: (delta: { readonly dx: number; readonly dy: number }) => void;
  readonly onDesignResizeEnd?: (next: { readonly width: number; readonly height: number }) => void;
  readonly designInlineTextEdit?: {
    readonly initialText: string;
    readonly onCommit: (nextText: string) => void;
    readonly onCancel: () => void;
  } | null;
  readonly onDesignBlockReorder?: (move: {
    readonly fromIndex: number;
    readonly toIndex: number;
  }) => void;
  readonly onDesignBlockDragMove?: (
    point: { readonly x: number; readonly y: number } | null,
  ) => void;
  readonly onDesignBlockMove?: (move: { readonly dropX: number; readonly dropY: number }) => void;
  readonly onDesignReorderBlocked?: (reason: string) => void;
  readonly onDesignDrop?: (payload: {
    readonly kind: string;
    readonly promptHint?: string;
    readonly dropX: number;
    readonly dropY: number;
  }) => void;
  readonly onDesignViewportChange?: () => void;
  readonly designDragMode?: "blocks" | "freeform";
  readonly designElementLocked?: boolean;
  readonly designSiblingLayout?: DesignSiblingLayout | null;
  readonly designCrossContainerDrop?: DesignCrossContainerDropPreview | null;
  readonly designHoverBox?: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    readonly label?: string | null;
  } | null;
  readonly designSelectedBox?: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    readonly label?: string | null;
  } | null;
  readonly className?: string;
  readonly pdfUrl?: string | null;
  readonly ref?: Ref<ServerBrowserHandle>;
}) {
  const {
    environmentId,
    threadId,
    tabId,
    visible,
    followSize = true,
    controlPosition = "top",
    hideControlBar = false,
    onFirstFrame,
    onNoFrames,
    onViewport,
    onControl,
    onPopup,
    onDesignClick,
    onDesignDeselect,
    onDesignDoubleClick,
    onDesignHover,
    onDesignDragEnd,
    onDesignResizeEnd,
    designInlineTextEdit = null,
    onDesignBlockReorder,
    onDesignBlockDragMove,
    onDesignBlockMove,
    onDesignReorderBlocked,
    onDesignDrop,
    onDesignViewportChange,
    designDragMode = "blocks",
    designElementLocked = false,
    designSiblingLayout = null,
    designCrossContainerDrop = null,
    designHoverBox,
    designSelectedBox,
    className,
    pdfUrl = null,
    ref,
  } = props;
  const gt = useGT();
  const resolve = useMessages();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const keySentRef = useRef(false);
  const clientRef = useRef<PreviewStreamClient | null>(null);
  const viewportRef = useRef<PreviewStreamViewport | null>(null);
  const sizeRef = useRef<{ width: number; height: number } | null>(null);
  const hasFrameRef = useRef(false);
  const controlRef = useRef<PreviewStreamControl | null>(null);
  // Persists across reconnects so an open dialog keeps its draft only for the same instance.
  const dialogIdentityRef = useRef<DialogIdentity | null>(null);
  const [control, setControl] = useState<PreviewStreamControl | null>(null);
  const [promptText, setPromptText] = useState("");
  const [password, setPassword] = useState("");
  const [fileChooser, setFileChooser] = useState<PreviewStreamFileChooser | null>(null);
  const [agentCursor, setAgentCursor] = useState<AgentCursorPlacement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectMenu, setSelectMenu] = useState<PreviewStreamSelectMenu | null>(null);
  const [uploadingChooser, setUploadingChooser] = useState<PreviewStreamFileChooser | null>(null);
  const fileChooserBusy = fileChooser !== null && uploadingChooser === fileChooser;
  const answerFileChooser = (files: ReadonlyArray<File>) => {
    const chooser = fileChooser;
    if (!chooser || fileChooserBusy) return;
    setUploadingChooser(chooser);
    // A rejected upload leaves the page's chooser open, so keep offering it until one succeeds.
    void uploadPreviewStreamFiles(chooser, files)
      .then(
        () => setFileChooser((current) => (current === chooser ? null : current)),
        (cause: unknown) =>
          toastManager.add({
            type: "error",
            title: gt`Could not send the files to the page`,
            description: thrownErrorMessage(cause, m) ?? undefined,
          }),
      )
      .finally(() => setUploadingChooser((current) => (current === chooser ? null : current)));
  };
  const unauthorizedRef = useRef(0);
  const [accessDenied, setAccessDenied] = useState(false);
  const connectedRef = useRef(false);
  const noFrameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const documentHidden = useSyncExternalStore(
    subscribeDocumentVisibility,
    getDocumentHidden,
    getServerDocumentHidden,
  );
  const access = usePreviewStreamAccess(environmentId, { retry: visible && !accessDenied });
  const [hostSetup, setHostSetup] = useState<PreviewStreamHostSetup | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const pendingMoveRef = useRef<MouseInput | null>(null);
  const pendingWheelRef = useRef<WheelInput | null>(null);
  const inputFrameRef = useRef<number | null>(null);
  const mouseButtonsRef = useRef(0);
  const mouseClicksRef = useRef({ left: 1, middle: 1, right: 1, none: 1 });
  const lastMousePointRef = useRef<{ x: number; y: number } | null>(null);
  const pressedKeysRef = useRef(new Map<string, { key: string; code: string; keyCode: number }>());
  const lastClickRef = useRef<{
    button: PreviewStreamMouseButton;
    time: number;
    x: number;
    y: number;
    count: number;
  } | null>(null);
  const touchRef = useRef<TouchGesture | null>(null);
  const probeRef = useRef<TouchProbe | null>(null);
  const lastProbeRef = useRef<{ x: number; y: number; editable: boolean; at: number } | null>(null);
  const designDragRef = useRef<{
    kind: "blocks" | "freeform";
    startClientX: number;
    startClientY: number;
    startPoint: { readonly x: number; readonly y: number } | null;
    canDrag: boolean;
    dragging: boolean;
    siblingLayout: DesignSiblingLayout | null;
    toIndex: number;
    crossContainerActive: boolean;
  } | null>(null);
  const [designDragOffset, setDesignDragOffset] = useState<{
    readonly x: number;
    readonly y: number;
  } | null>(null);
  const [designSnapGuides, setDesignSnapGuides] = useState<
    ReadonlyArray<{ readonly axis: "x" | "y"; readonly pos: number }>
  >([]);
  const [designResizePreview, setDesignResizePreview] = useState<{
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  } | null>(null);
  const designResizeRef = useRef<{
    corner: "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
    startClientX: number;
    startClientY: number;
    startLeft: number;
    startTop: number;
    startWidth: number;
    startHeight: number;
    boundsWidth: number;
    boundsHeight: number;
  } | null>(null);
  const [inlineDraftText, setInlineDraftText] = useState("");
  const [prevInlineTextEdit, setPrevInlineTextEdit] = useState(designInlineTextEdit);
  if (designInlineTextEdit !== prevInlineTextEdit) {
    setPrevInlineTextEdit(designInlineTextEdit);
    if (designInlineTextEdit) {
      setInlineDraftText(designInlineTextEdit.initialText);
    }
  }
  const inlineTextInputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastDesignDoubleClickAtRef = useRef(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focuses inline canvas text input when double-click editing opens
  useEffect(() => {
    if (!designInlineTextEdit) return;
    const rafId = requestAnimationFrame(() => {
      const el = inlineTextInputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    });
    return () => cancelAnimationFrame(rafId);
  }, [designInlineTextEdit]);
  const [designBlockDrop, setDesignBlockDrop] = useState<{
    readonly layout: DesignSiblingLayout;
    readonly slot: number;
  } | null>(null);
  const [designBlockDragCursor, setDesignBlockDragCursor] = useState<{
    readonly x: number;
    readonly y: number;
  } | null>(null);
  const [designPendingDrop, setDesignPendingDrop] = useState<{
    readonly anchorBox: typeof designSelectedBox;
    readonly x: number;
    readonly y: number;
  } | null>(null);
  const firstFrame = useEffectEvent(() => onFirstFrame?.());
  const [framesStalled, setFramesStalled] = useState(false);
  const syncNoFrameTimer = useEffectEvent((paused: boolean) => {
    if (noFrameTimerRef.current !== null) clearTimeout(noFrameTimerRef.current);
    noFrameTimerRef.current = null;
    if (paused || !connectedRef.current || hasFrameRef.current) return;
    noFrameTimerRef.current = setTimeout(() => {
      noFrameTimerRef.current = null;
      setFramesStalled(true);
      onNoFrames?.();
    }, NO_FRAME_TIMEOUT_MS);
  });
  const viewportChanged = useEffectEvent((viewport: PreviewStreamViewport) =>
    onViewport?.(viewport),
  );
  const controlChanged = useEffectEvent((next: PreviewStreamControl | null) => onControl?.(next));
  const popupOpened = useEffectEvent((popupTabId: string) => onPopup?.(popupTabId));
  // A ref, not state: a new cap goes to the open stream, since reconnecting drops control.
  // Bumping the generation reconnects with it when the stream cannot take it in place.
  const capRef = useRef<{ width: number; height: number } | null>(null);
  const [capGeneration, setCapGeneration] = useState(0);

  // Keep clearInput stable: a new identity reconnects the stream.
  const send = (input: PreviewStreamInput) => {
    clientRef.current?.send(input);
  };

  const clearInput = () => {
    if (inputFrameRef.current !== null) cancelAnimationFrame(inputFrameRef.current);
    inputFrameRef.current = null;
    pendingMoveRef.current = pendingWheelRef.current = null;
    mouseButtonsRef.current = 0;
    mouseClicksRef.current = { left: 1, middle: 1, right: 1, none: 1 };
    lastMousePointRef.current = null;
    lastClickRef.current = null;
    touchRef.current = probeRef.current = lastProbeRef.current = null;
    pressedKeysRef.current.clear();
    keySentRef.current = false;
    if (inputRef.current) inputRef.current.value = INPUT_SENTINEL;
    inputRef.current?.blur();
  };

  const flushInput = () => {
    if (inputFrameRef.current !== null) cancelAnimationFrame(inputFrameRef.current);
    inputFrameRef.current = null;
    const move = pendingMoveRef.current;
    const wheel = pendingWheelRef.current;
    pendingMoveRef.current = null;
    pendingWheelRef.current = null;
    if (move) send(move);
    if (wheel) send(wheel);
  };

  const releaseHeldKeys = () => {
    if (controlRef.current?.controller !== "you" || pressedKeysRef.current.size === 0) {
      pressedKeysRef.current.clear();
      return;
    }
    for (const { key, code, keyCode } of pressedKeysRef.current.values()) {
      send({ type: "key", action: "up", key, code, keyCode, modifiers: 0 });
    }
    pressedKeysRef.current.clear();
  };

  const releaseHeldInput = () => {
    if (controlRef.current?.controller !== "you") return;
    let buttons = mouseButtonsRef.current;
    if (buttons !== 0) {
      flushInput();
      const point = lastMousePointRef.current ?? { x: 0, y: 0 };
      mouseButtonsRef.current = 0;
      for (const bit of [1, 2, 4]) {
        if (!(buttons & bit)) continue;
        buttons ^= bit;
        const button = pressedButtonOf(bit);
        send({
          type: "mouse",
          action: "up",
          x: point.x,
          y: point.y,
          button,
          buttons,
          clickCount: mouseClicksRef.current[button],
          modifiers: 0,
        });
      }
    }
    releaseHeldKeys();
  };

  const scheduleFlush = () => {
    if (inputFrameRef.current === null) inputFrameRef.current = requestAnimationFrame(flushInput);
  };

  const queueWheel = (point: PagePoint, deltaX: number, deltaY: number, modifiers: number) => {
    const pending = pendingWheelRef.current;
    pendingWheelRef.current = {
      type: "wheel",
      x: point.x,
      y: point.y,
      deltaX: (pending?.deltaX ?? 0) + deltaX,
      deltaY: (pending?.deltaY ?? 0) + deltaY,
      modifiers,
    };
    scheduleFlush();
  };

  const [designCanvasBounds, setDesignCanvasBounds] = useState<{
    readonly offsetX: number;
    readonly offsetY: number;
    readonly width: number;
    readonly height: number;
  } | null>(null);

  const canvasImageBounds = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasFrameRef.current || !(canvas.width > 0 && canvas.height > 0)) return null;
    const rect = canvas.getBoundingClientRect();
    const fit = Math.min(rect.width / canvas.width, rect.height / canvas.height);
    const width = canvas.width * fit;
    const height = canvas.height * fit;
    if (!(width > 0 && height > 0)) return null;
    const offsetX = (rect.width - width) / 2;
    const offsetY = (rect.height - height) / 2;
    return { rect, offsetX, offsetY, width, height };
  };

  const syncDesignCanvasBounds = useEffectEvent(() => {
    const bounds = canvasImageBounds();
    if (!bounds) return null;
    setDesignCanvasBounds((prev) =>
      prev &&
      prev.offsetX === bounds.offsetX &&
      prev.offsetY === bounds.offsetY &&
      prev.width === bounds.width &&
      prev.height === bounds.height
        ? prev
        : {
            offsetX: bounds.offsetX,
            offsetY: bounds.offsetY,
            width: bounds.width,
            height: bounds.height,
          },
    );
    return bounds;
  });

  const designViewportSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const designViewportSyncLastRunRef = useRef(0);
  const designViewportChanged = useEffectEvent(() => onDesignViewportChange?.());
  const clearDesignHover = useEffectEvent(() => onDesignHover?.(null));
  const scheduleDesignViewportSync = useEffectEvent((delayMs = 100) => {
    syncDesignCanvasBounds();
    const now = performance.now();
    if (now - designViewportSyncLastRunRef.current >= delayMs) {
      designViewportSyncLastRunRef.current = now;
      designViewportChanged();
    }
    if (designViewportSyncTimerRef.current !== null) {
      clearTimeout(designViewportSyncTimerRef.current);
    }
    designViewportSyncTimerRef.current = setTimeout(() => {
      designViewportSyncTimerRef.current = null;
      designViewportSyncLastRunRef.current = performance.now();
      syncDesignCanvasBounds();
      designViewportChanged();
    }, delayMs);
  });

  const normalizedPagePoint = (clientX: number, clientY: number) => {
    const bounds = canvasImageBounds();
    if (!bounds) return null;
    setDesignCanvasBounds((prev) =>
      prev &&
      prev.offsetX === bounds.offsetX &&
      prev.offsetY === bounds.offsetY &&
      prev.width === bounds.width &&
      prev.height === bounds.height
        ? prev
        : {
            offsetX: bounds.offsetX,
            offsetY: bounds.offsetY,
            width: bounds.width,
            height: bounds.height,
          },
    );
    const nx = (clientX - bounds.rect.left - bounds.offsetX) / bounds.width;
    const ny = (clientY - bounds.rect.top - bounds.offsetY) / bounds.height;
    if (nx < 0 || ny < 0 || nx > 1 || ny > 1) return null;
    return { x: nx, y: ny };
  };

  const pagePoint = (
    clientX: number,
    clientY: number,
    clamp: boolean,
    requireControl = true,
  ): PagePoint | null => {
    const canvas = canvasRef.current;
    const viewport = viewportRef.current;
    if (
      !canvas ||
      !viewport ||
      !hasFrameRef.current ||
      (requireControl && controlRef.current?.controller !== "you")
    )
      return null;
    const rect = canvas.getBoundingClientRect();
    const fit = Math.min(rect.width / canvas.width, rect.height / canvas.height);
    const width = canvas.width * fit;
    const height = canvas.height * fit;
    if (!(width > 0 && height > 0)) return null;
    const scale = viewport.width / width;
    const x = (clientX - rect.left - (rect.width - width) / 2) * scale;
    const y = (clientY - rect.top - (rect.height - height) / 2) * (viewport.height / height);
    const inside = x >= 0 && y >= 0 && x <= viewport.width && y <= viewport.height;
    if (!inside && !clamp) return null;
    return {
      x: Math.min(Math.max(x, 0), viewport.width),
      y: Math.min(Math.max(y, 0), viewport.height),
      scale,
    };
  };

  const countClick = (button: PreviewStreamMouseButton, x: number, y: number, time: number) => {
    const last = lastClickRef.current;
    const count =
      last &&
      last.button === button &&
      time - last.time < MULTI_CLICK_MS &&
      Math.hypot(x - last.x, y - last.y) < MULTI_CLICK_SLOP_PX
        ? last.count + 1
        : 1;
    lastClickRef.current = { button, time, x, y, count };
    return count;
  };

  const focusInput = () => inputRef.current?.focus({ preventScroll: true });
  const focusAuthUsername = useStableCallback((field: HTMLInputElement | null) => {
    if (field && document.activeElement === inputRef.current) {
      field.focus({ preventScroll: true });
    }
  });

  useImperativeHandle(
    ref,
    () => ({
      navigate: (url) => send({ type: "navigate", url }),
      history: (delta) => send({ type: "history", delta }),
      reload: (options) =>
        send({ type: "reload", ...(options?.ignoreCache ? { ignoreCache: true } : {}) }),
      stopLoading: () => send({ type: "stopLoading" }),
      viewport: (setting) => send({ type: "viewport", setting }),
      canvas: () => (!pdfUrl && hasFrameRef.current ? canvasRef.current : null),
    }),
    [pdfUrl, send],
  );

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes the canvas container's size, sends resizes to the stream and updates the frame cap
  useEffect(() => {
    const element = canvasRef.current?.parentElement;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let capTimer: ReturnType<typeof setTimeout> | null = null;
    const updateCap = () => {
      capTimer = null;
      const size = sizeRef.current;
      if (!size) return;
      const ratio = window.devicePixelRatio || 1;
      const width = Math.max(1, Math.round(size.width * ratio));
      const height = Math.max(1, Math.round(size.height * ratio));
      const current = capRef.current;
      const nextWidth =
        current === null || width > current.width || width <= current.width * CAP_SHRINK_HYSTERESIS
          ? width
          : current.width;
      const nextHeight =
        current === null ||
        height > current.height ||
        height <= current.height * CAP_SHRINK_HYSTERESIS
          ? height
          : current.height;
      if (current?.width === nextWidth && current.height === nextHeight) return;
      capRef.current = { width: nextWidth, height: nextHeight };
      if (!clientRef.current?.setFrameCap(nextWidth, nextHeight)) {
        setCapGeneration((generation) => generation + 1);
      }
    };
    const measure = () => {
      timer = null;
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const size = { width: Math.round(rect.width), height: Math.round(rect.height) };
      const previous = sizeRef.current;
      if (previous?.width === size.width && previous.height === size.height) return;
      sizeRef.current = size;
      if (followSize) clientRef.current?.send({ type: "resize", ...size });
      scheduleDesignViewportSync(RESIZE_THROTTLE_MS);
      // Updating the cap restarts the screencast; wait until resizing settles.
      if (capTimer !== null) clearTimeout(capTimer);
      capTimer = setTimeout(updateCap, previous === null ? 0 : RESIZE_THROTTLE_MS * 2);
    };
    const stopObserving = observeResize(element, () => {
      syncDesignCanvasBounds();
      if (timer !== null) return;
      timer = setTimeout(measure, sizeRef.current === null ? 0 : RESIZE_THROTTLE_MS);
    });
    return () => {
      stopObserving();
      if (timer !== null) clearTimeout(timer);
      if (capTimer !== null) clearTimeout(capTimer);
    };
  }, [followSize]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- opens the preview stream client and paints its frames onto the canvas while visible
  useEffect(() => {
    const canvas = canvasRef.current;
    const cap = capRef.current;
    if (
      !visible ||
      accessDenied ||
      hostSetup ||
      unavailable !== null ||
      !access ||
      capGeneration === 0 ||
      !cap ||
      !canvas
    )
      return;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;
    const painter = createPreviewFramePainter(canvas, () => {
      if (!hasFrameRef.current) {
        hasFrameRef.current = true;
        syncNoFrameTimer(true);
        setFramesStalled(false);
        firstFrame();
      }
      syncDesignCanvasBounds();
    });
    const client = createPreviewStreamClient(
      {
        access,
        threadId,
        tabId,
        maxWidth: cap.width,
        maxHeight: cap.height,
        paused: getDocumentHidden(),
      },
      {
        onFrame: (jpeg) => {
          unauthorizedRef.current = 0;
          painter.paint(jpeg);
        },
        onProbe: (result) => {
          if (controlRef.current?.controller !== "you") return;
          lastProbeRef.current = { ...result, at: performance.now() };
          const probe = probeRef.current;
          if (!probe || probe.x !== result.x || probe.y !== result.y) return;
          probe.editable = result.editable;
          probe.answered = true;
          if (!probe.tapped) return;
          probeRef.current = null;
          if (result.editable) inputRef.current?.focus({ preventScroll: true });
          else inputRef.current?.blur();
        },
        onPointer: (pointer) => {
          const placed = placeAgentCursor(pointer, canvasRef.current, viewportRef.current);
          if (placed) setAgentCursor(placed);
        },
        onClipboard: (text) => void copyPageText(text),
        onDownload: offerDownload,
        onPopup: popupOpened,
        onFileChooser: setFileChooser,
        onSelectMenu: setSelectMenu,
        onViewport: (viewport) => {
          viewportRef.current = viewport;
          viewportChanged(viewport);
          scheduleDesignViewportSync(120);
        },
        onControl: (next) => {
          const previous = controlRef.current;
          controlRef.current = next;
          setControl(next);
          controlChanged(next);
          const instanceId = next.dialog?.dialogId ?? next.dialog?.authChallengeId;
          const nextDialogIdentity: DialogIdentity | null =
            next.dialog && instanceId
              ? {
                  environmentId,
                  threadId,
                  tabId,
                  dialogId: instanceId,
                }
              : null;
          const sameDialog =
            next.dialog === null
              ? dialogIdentityRef.current === null && (previous?.dialog ?? null) === null
              : nextDialogIdentity !== null
                ? sameDialogIdentity(dialogIdentityRef.current, nextDialogIdentity)
                : sameUnidentifiedDialog(previous?.dialog ?? null, next.dialog);
          if (!sameDialog) {
            dialogIdentityRef.current = nextDialogIdentity;
            setPromptText(next.dialog?.defaultValue ?? "");
            setPassword("");
          }
          if (next.controller !== "you") {
            setSelectMenu(null);
            clearInput();
          } else if (previous?.controller !== "you") {
            const size = sizeRef.current;
            if (followSize && size) client.send({ type: "resize", ...size });
          }
          if (next.controller !== previous?.controller) {
            scheduleDesignViewportSync(220);
          }
        },
        onConnectedChange: (connected) => {
          connectedRef.current = connected;
          if (connected) {
            syncNoFrameTimer(getDocumentHidden());
            return;
          }
          syncNoFrameTimer(true);
          setFileChooser(null);
          controlRef.current = null;
          setControl(null);
          controlChanged(null);
          clearInput();
        },
        onHostSetup: setHostSetup,
        onUnavailable: setUnavailable,
        onUnauthorized: () => {
          const refusals = ++unauthorizedRef.current;
          if (refusals >= MAX_UNAUTHORIZED_REFUSALS) {
            inputRef.current?.blur();
            setAccessDenied(true);
            return;
          }
          refreshTimer = setTimeout(
            () => refreshPreviewStreamAccess(environmentId),
            refusals === 1 ? 0 : 1_000 * 2 ** (refusals - 1),
          );
        },
      },
    );
    clientRef.current = client;
    return () => {
      painter.stop();
      connectedRef.current = false;
      syncNoFrameTimer(true);
      if (refreshTimer !== null) clearTimeout(refreshTimer);
      client.stop();
      if (clientRef.current === client) clientRef.current = null;
      controlRef.current = null;
      setControl(null);
      controlChanged(null);
      clearInput();
    };
  }, [
    access,
    accessDenied,
    capGeneration,
    clearInput,
    environmentId,
    followSize,
    hostSetup,
    tabId,
    threadId,
    unavailable,
    visible,
  ]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pauses frame streaming while the document is hidden without detaching viewer presence
  useEffect(() => {
    if (documentHidden) {
      releaseHeldInput();
      clearInput();
    }
    clientRef.current?.setPaused(documentHidden);
    syncNoFrameTimer(documentHidden);
  }, [clearInput, documentHidden, releaseHeldInput]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers a non-passive wheel listener on the canvas so it can stop the panel scrolling
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Registered natively: React's wheel listener is passive and cannot stop the panel scrolling.
    const onWheel = (event: WheelEvent) => {
      const point = pagePoint(event.clientX, event.clientY, false);
      if (!point) return;
      event.preventDefault();
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? WHEEL_LINE_PX
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? (viewportRef.current?.height ?? 0)
            : 1;
      queueWheel(point, event.deltaX * unit, event.deltaY * unit, previewStreamModifiers(event));
      clearDesignHover();
      setDesignPendingDrop(null);
      scheduleDesignViewportSync(120);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [pagePoint, queueWheel]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels pending input and viewport-sync timers when the component unmounts
  useEffect(
    () => () => {
      if (inputFrameRef.current !== null) cancelAnimationFrame(inputFrameRef.current);
      if (designViewportSyncTimerRef.current !== null) {
        clearTimeout(designViewportSyncTimerRef.current);
      }
    },
    [],
  );

  const handlePointer = (event: PointerEvent<HTMLCanvasElement>) => {
    if (onDesignClick && event.pointerType !== "touch") {
      if (event.type === "pointerdown" && event.button === 0) {
        const point = normalizedPagePoint(event.clientX, event.clientY);
        const inSelected = Boolean(
          point &&
          designSelectedBox &&
          point.x >= designSelectedBox.left &&
          point.x <= designSelectedBox.left + designSelectedBox.width &&
          point.y >= designSelectedBox.top &&
          point.y <= designSelectedBox.top + designSelectedBox.height,
        );
        const clickCount = countClick("left", event.clientX, event.clientY, event.timeStamp);
        const drillDown = clickCount >= 2;
        const wantsAltNudge = event.altKey && Boolean(onDesignDragEnd);
        const isBlocksDrag =
          !wantsAltNudge &&
          designDragMode === "blocks" &&
          (Boolean(onDesignBlockReorder) || Boolean(onDesignBlockMove)) &&
          (Boolean(designSiblingLayout) || Boolean(onDesignBlockMove));
        const canDrag =
          !drillDown &&
          !designElementLocked &&
          inSelected &&
          (isBlocksDrag || Boolean(onDesignDragEnd));
        designDragRef.current = {
          kind: isBlocksDrag ? "blocks" : "freeform",
          startClientX: event.clientX,
          startClientY: event.clientY,
          startPoint: point,
          canDrag,
          dragging: false,
          siblingLayout: isBlocksDrag ? designSiblingLayout : null,
          toIndex: isBlocksDrag && designSiblingLayout ? designSiblingLayout.fromIndex : 0,
          crossContainerActive: false,
        };
        if (canDrag) {
          event.currentTarget.setPointerCapture(event.pointerId);
        }
        if (drillDown) {
          designDragRef.current = null;
          setDesignPendingDrop(null);
          setDesignBlockDrop(null);
          if (point) {
            if (onDesignDoubleClick) {
              lastDesignDoubleClickAtRef.current = performance.now();
              onDesignDoubleClick(point);
            } else {
              onDesignClick({ ...point, drillDown: true });
            }
          }
        }
        return;
      }
      if (event.type === "pointermove") {
        const drag = designDragRef.current;
        if (drag?.canDrag) {
          const dx = event.clientX - drag.startClientX;
          const dy = event.clientY - drag.startClientY;
          if (drag.dragging || Math.hypot(dx, dy) > 5) {
            drag.dragging = true;
            if (drag.kind === "blocks") {
              const canvasRect = canvasRef.current?.getBoundingClientRect();
              if (canvasRect) {
                setDesignBlockDragCursor({
                  x: event.clientX - canvasRect.left,
                  y: event.clientY - canvasRect.top,
                });
              }
              const layout = drag.siblingLayout;
              const pt = normalizedPagePoint(event.clientX, event.clientY);
              if (pt && !layout?.isDynamic) {
                const insideParent = Boolean(
                  layout &&
                  layout.siblings.length > 1 &&
                  pt.x >= layout.parentRect.left - 0.005 &&
                  pt.x <= layout.parentRect.left + layout.parentRect.width + 0.005 &&
                  pt.y >= layout.parentRect.top - 0.005 &&
                  pt.y <= layout.parentRect.top + layout.parentRect.height + 0.005,
                );
                if (insideParent && layout) {
                  if (drag.crossContainerActive) {
                    drag.crossContainerActive = false;
                    onDesignBlockDragMove?.(null);
                  }
                  const slot = computeNormalizedDropSlot(layout, pt);
                  drag.toIndex = slot > layout.fromIndex ? slot - 1 : slot;
                  setDesignBlockDrop((prev) =>
                    prev && prev.layout === layout && prev.slot === slot ? prev : { layout, slot },
                  );
                } else if (onDesignBlockMove) {
                  drag.crossContainerActive = true;
                  setDesignBlockDrop(null);
                  onDesignBlockDragMove?.(pt);
                }
              }
              return;
            }
            const bounds = designCanvasBounds ?? canvasImageBounds();
            let snappedDx = dx;
            let snappedDy = dy;
            const activeGuides: Array<{ readonly axis: "x" | "y"; readonly pos: number }> = [];
            if (bounds && designSelectedBox && !event.altKey) {
              const snapThresh = 6;
              const candLeft = bounds.offsetX + designSelectedBox.left * bounds.width + dx;
              const candWidth = designSelectedBox.width * bounds.width;
              const candRight = candLeft + candWidth;
              const candCenterX = candLeft + candWidth / 2;
              const candTop = bounds.offsetY + designSelectedBox.top * bounds.height + dy;
              const candHeight = designSelectedBox.height * bounds.height;
              const candBottom = candTop + candHeight;
              const candCenterY = candTop + candHeight / 2;

              const xTargets = [0.5];
              const yTargets = [0.5];
              if (designSiblingLayout) {
                const pr = designSiblingLayout.parentRect;
                xTargets.push(pr.left, pr.left + pr.width / 2, pr.left + pr.width);
                yTargets.push(pr.top, pr.top + pr.height / 2, pr.top + pr.height);
                for (const sib of designSiblingLayout.siblings) {
                  if (sib.index === designSiblingLayout.fromIndex) continue;
                  xTargets.push(
                    sib.rect.left,
                    sib.rect.left + sib.rect.width / 2,
                    sib.rect.left + sib.rect.width,
                  );
                  yTargets.push(
                    sib.rect.top,
                    sib.rect.top + sib.rect.height / 2,
                    sib.rect.top + sib.rect.height,
                  );
                }
              }

              let bestXDiff = snapThresh + 1;
              let bestXDelta = 0;
              let bestXGuide: number | null = null;
              for (const normX of xTargets) {
                const targetPx = bounds.offsetX + normX * bounds.width;
                for (const edgePx of [candLeft, candCenterX, candRight]) {
                  const diff = targetPx - edgePx;
                  if (Math.abs(diff) < Math.abs(bestXDiff)) {
                    bestXDiff = diff;
                    bestXDelta = diff;
                    bestXGuide = normX;
                  }
                }
              }
              if (bestXGuide !== null) {
                snappedDx = Math.round(dx + bestXDelta);
                activeGuides.push({ axis: "x", pos: bestXGuide });
              }

              let bestYDiff = snapThresh + 1;
              let bestYDelta = 0;
              let bestYGuide: number | null = null;
              for (const normY of yTargets) {
                const targetPx = bounds.offsetY + normY * bounds.height;
                for (const edgePx of [candTop, candCenterY, candBottom]) {
                  const diff = targetPx - edgePx;
                  if (Math.abs(diff) < Math.abs(bestYDiff)) {
                    bestYDiff = diff;
                    bestYDelta = diff;
                    bestYGuide = normY;
                  }
                }
              }
              if (bestYGuide !== null) {
                snappedDy = Math.round(dy + bestYDelta);
                activeGuides.push({ axis: "y", pos: bestYGuide });
              }
            }
            setDesignSnapGuides(activeGuides);
            setDesignDragOffset({ x: snappedDx, y: snappedDy });
            return;
          }
        }
        onDesignHover?.(normalizedPagePoint(event.clientX, event.clientY));
        return;
      }
      if (event.type === "pointerup" || event.type === "pointercancel") {
        const drag = designDragRef.current;
        const lastOffset = designDragOffset;
        designDragRef.current = null;
        setDesignDragOffset(null);
        setDesignSnapGuides([]);
        setDesignBlockDrop(null);
        setDesignBlockDragCursor(null);
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        if (drag) {
          if (drag.kind === "blocks") {
            onDesignBlockDragMove?.(null);
          }
          if (drag.dragging && event.type === "pointerup") {
            if (drag.kind === "blocks") {
              if (drag.siblingLayout?.isDynamic) {
                onDesignReorderBlocked?.(DYNAMIC_LIST_BLOCKED_REASON);
              } else if (drag.crossContainerActive && onDesignBlockMove) {
                const pt = normalizedPagePoint(event.clientX, event.clientY);
                if (pt) {
                  onDesignBlockMove({ dropX: pt.x, dropY: pt.y });
                }
              } else if (drag.siblingLayout && drag.toIndex !== drag.siblingLayout.fromIndex) {
                onDesignBlockReorder?.({
                  fromIndex: drag.siblingLayout.fromIndex,
                  toIndex: drag.toIndex,
                });
              }
            } else if (drag.kind === "freeform" && onDesignDragEnd) {
              const bounds = designCanvasBounds ?? canvasImageBounds();
              if (bounds) {
                const clientDx = lastOffset ? lastOffset.x : event.clientX - drag.startClientX;
                const clientDy = lastOffset ? lastOffset.y : event.clientY - drag.startClientY;
                const pageW = viewportRef.current?.width ?? canvasRef.current?.width ?? 1280;
                const pageH = viewportRef.current?.height ?? canvasRef.current?.height ?? 800;
                const dxPx = Math.round((clientDx / bounds.width) * pageW);
                const dyPx = Math.round((clientDy / bounds.height) * pageH);
                if (dxPx !== 0 || dyPx !== 0) {
                  setDesignPendingDrop({
                    anchorBox: designSelectedBox,
                    x: clientDx,
                    y: clientDy,
                  });
                  onDesignDragEnd({ dx: dxPx, dy: dyPx });
                }
              }
            }
          } else if (!drag.dragging && event.type === "pointerup") {
            setDesignPendingDrop(null);
            if (drag.startPoint) {
              onDesignClick(drag.startPoint);
            } else {
              onDesignDeselect?.();
            }
          }
          return;
        }
      }
    }
    if (onDesignHover && event.pointerType !== "touch" && event.type === "pointermove") {
      onDesignHover(normalizedPagePoint(event.clientX, event.clientY));
      return;
    }
    if (controlRef.current?.controller !== "you") return;
    // Thumb buttons drive this tab's history in handleMouseUp, never the page.
    if (historyDeltaOf(event.button) !== null) return;
    const { type, pointerId, clientX, clientY } = event;
    const cancelled = type === "pointercancel";
    const touch = touchRef.current;
    if (cancelled && touch?.pointerId === pointerId) {
      touchRef.current = probeRef.current = null;
      return;
    }
    if (event.pointerType === "touch" && !cancelled) {
      const point = pagePoint(clientX, clientY, type === "pointermove");
      if (type === "pointerdown") {
        if (!event.isPrimary) return;
        touchRef.current = {
          pointerId,
          startX: clientX,
          startY: clientY,
          lastX: clientX,
          lastY: clientY,
          panning: false,
        };
        const last = lastProbeRef.current;
        const reusable =
          point &&
          last &&
          performance.now() - last.at < PROBE_REUSE_MS &&
          Math.hypot(point.x - last.x, point.y - last.y) < PROBE_REUSE_PX;
        probeRef.current = point
          ? {
              x: point.x,
              y: point.y,
              editable: reusable ? last.editable : null,
              answered: false,
              tapped: false,
            }
          : null;
        if (point) send({ type: "probe", x: point.x, y: point.y });
        return;
      }
      if (!touch || touch.pointerId !== pointerId) return;
      if (type === "pointermove") {
        if (
          !touch.panning &&
          Math.hypot(clientX - touch.startX, clientY - touch.startY) < TAP_SLOP_PX
        )
          return;
        touch.panning = true;
        if (point)
          queueWheel(
            point,
            (touch.lastX - clientX) * point.scale,
            (touch.lastY - clientY) * point.scale,
            0,
          );
        touch.lastX = clientX;
        touch.lastY = clientY;
        return;
      }
      touchRef.current = null;
      const probe = probeRef.current;
      if (touch.panning) {
        probeRef.current = null;
        return;
      }
      if (!point) return;
      // iOS requires focus during the tap; late probe replies only raise Android's keyboard.
      if (probe?.editable === true) focusInput();
      else if (probe?.editable === false) inputRef.current?.blur();
      if (probe && !probe.answered) probe.tapped = true;
      else probeRef.current = null;
      if (onDesignClick) {
        onDesignClick({ x: point.x, y: point.y });
        return;
      }
      flushInput();
      const clickCount = countClick("left", clientX, clientY, event.timeStamp);
      const at = { x: point.x, y: point.y, modifiers: 0 };
      send({ type: "mouse", action: "move", ...at, button: "none", buttons: 0, clickCount: 0 });
      send({ type: "mouse", action: "down", ...at, button: "left", buttons: 1, clickCount });
      send({ type: "mouse", action: "up", ...at, button: "left", buttons: 0, clickCount });
      return;
    }
    const previous = mouseButtonsRef.current;
    if ((cancelled || type === "pointerup") && previous === 0) return;
    if (cancelled || type === "pointerup")
      mouseButtonsRef.current = cancelled ? 0 : event.buttons & 7;
    const point = pagePoint(
      clientX,
      clientY,
      type !== "pointerdown" &&
        (cancelled || type === "pointerup" || previous !== 0 || event.buttons !== 0),
    );
    if (!point) return;
    lastMousePointRef.current = { x: point.x, y: point.y };
    const at = { x: point.x, y: point.y, modifiers: previewStreamModifiers(event) };
    const mouse = (action: "down" | "up", button: PreviewStreamMouseButton, buttons: number) => {
      if (action === "down")
        mouseClicksRef.current[button] = countClick(button, clientX, clientY, event.timeStamp);
      send({
        type: "mouse",
        action,
        ...at,
        button,
        buttons,
        clickCount: mouseClicksRef.current[button],
      });
    };
    if (type === "pointerdown") {
      focusInput();
      event.currentTarget.setPointerCapture(pointerId);
      flushInput();
      mouseButtonsRef.current = event.buttons & 7;
      mouse("down", buttonOf(event.button), event.buttons);
    } else if (type === "pointerup") {
      flushInput();
      mouse("up", buttonOf(event.button), event.buttons);
    } else {
      // Chords arrive as pointermove. Cancellation releases every held button.
      const next = cancelled ? 0 : event.buttons & 7;
      const changed = previous ^ next;
      if (previous !== 0 && changed !== 0) {
        flushInput();
        let buttons = previous;
        for (const bit of [1, 2, 4]) {
          if (!(changed & bit)) continue;
          buttons ^= bit;
          mouse(next & bit ? "down" : "up", pressedButtonOf(bit), buttons);
        }
        mouseButtonsRef.current = next;
      }
      if (cancelled) return;
      pendingMoveRef.current = {
        type: "mouse",
        action: "move",
        ...at,
        button: pressedButtonOf(event.buttons),
        buttons: event.buttons,
        clickCount: 0,
      };
      scheduleFlush();
    }
  };

  // Chromium runs a thumb button's back/forward on mouseup in this document, which
  // would move the app's router. Cancel it and send the press to the preview, as
  // the toolbar does.
  const handleMouseUp = (event: MouseEvent<HTMLDivElement>) => {
    const delta = historyDeltaOf(event.button);
    if (delta === null) return;
    event.preventDefault();
    send({ type: "history", delta });
  };

  const resetInput = (textarea: HTMLTextAreaElement) => {
    keySentRef.current = false;
    textarea.value = INPUT_SENTINEL;
    textarea.setSelectionRange(INPUT_SENTINEL.length, INPUT_SENTINEL.length);
  };

  const sendKeyPress = (
    key: typeof BACKSPACE | typeof DELETE | typeof COPY | typeof CUT,
    modifiers = 0,
  ) => {
    send({ type: "key", action: "down", ...key, modifiers });
    send({ type: "key", action: "up", ...key, modifiers });
  };

  // Edit menu Copy and Cut fire no key, so send the shortcut the server copies on.
  const handleClipboard = (key: typeof COPY | typeof CUT, event: ClipboardEvent) => {
    // Keep the sentinel off the clipboard.
    event.preventDefault();
    if (controlRef.current?.controller !== "you") return;
    sendKeyPress(key, CTRL);
  };

  const handleKey = (action: "down" | "up", event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (controlRef.current?.controller !== "you") return;
    keySentRef.current = false;
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.key === "Process" ||
      event.key === "Unidentified"
    ) {
      return;
    }
    if (event.key === "Escape" && event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      if (action === "down") event.currentTarget.blur();
      return;
    }
    const shortcut = event.ctrlKey || event.metaKey;
    if (shortcut && event.key.toLowerCase() === "v") return;
    if (event.shiftKey && event.key === "Insert") return;
    // Enter carries "\r" like Puppeteer's key table, so forms submit and textareas break lines.
    const text = shortcut
      ? undefined
      : [...event.key].length === 1
        ? event.key
        : event.key === "Enter"
          ? "\r"
          : undefined;
    const keyId = event.code || event.key;
    if (keyId) {
      if (action === "down") {
        pressedKeysRef.current.set(keyId, {
          key: event.key,
          code: event.code,
          keyCode: event.keyCode,
        });
      } else {
        pressedKeysRef.current.delete(keyId);
      }
    }
    send({
      type: "key",
      action,
      key: event.key,
      code: event.code,
      keyCode: event.keyCode,
      ...(action === "down" && text !== undefined ? { text } : {}),
      modifiers: previewStreamModifiers(event),
    });
    // Some Android keyboards edit the textarea even when keydown is prevented.
    keySentRef.current =
      action === "down" &&
      !shortcut &&
      (text !== undefined || event.key === "Backspace" || event.key === "Delete");
    // The key copies or cuts in the page, so stop the browser's own copy or cut repeating it.
    if (
      event.ctrlKey !== event.metaKey &&
      !event.altKey &&
      !event.shiftKey &&
      ["c", "x"].includes(event.key.toLowerCase())
    ) {
      event.preventDefault();
    }
    if (shortcut) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const handleInput = (event: FormEvent<HTMLTextAreaElement>) => {
    const native = event.nativeEvent;
    if (native instanceof InputEvent && native.isComposing) return;
    const textarea = event.currentTarget;
    const inputType = native instanceof InputEvent ? native.inputType : "";
    if (keySentRef.current) keySentRef.current = false;
    else if (inputType === "deleteContentBackward") sendKeyPress(BACKSPACE);
    else if (inputType === "deleteContentForward") sendKeyPress(DELETE);
    else {
      const text = textarea.value.replace(/^\u200b/, "");
      if (text) send({ type: "text", text });
    }
    resetInput(textarea);
  };

  return (
    <div
      className={cn("relative flex flex-col overflow-hidden", className)}
      data-server-browser-surface={tabId}
      onMouseUp={handleMouseUp}
    >
      {!hideControlBar ? (
        <div
          className={cn(
            "relative z-20 flex shrink-0 items-center justify-between gap-2 border-border bg-background px-2 py-1",
            controlPosition === "bottom" ? "order-last border-t" : "border-b",
          )}
        >
          <span role="status" className="text-xs text-muted-foreground">
            {previewStreamControlLabel(control, resolve)}
          </span>
          {control?.canOperate ? (
            <Button
              variant="outline"
              size="xs"
              disabled={control.controller === "another-viewer"}
              onClick={() =>
                send({ type: control.controller === "you" ? "releaseControl" : "takeControl" })
              }
            >
              {control.controller === "you" ? <T>Release control</T> : <T>Take control</T>}
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {pdfUrl ? (
          <embed
            src={pdfUrl}
            type="application/pdf"
            title={gt`PDF document`}
            className="absolute inset-0 z-10 size-full border-0"
          />
        ) : null}
        <canvas
          ref={canvasRef}
          className={cn(
            "block size-full touch-none object-contain",
            designDragOffset || designBlockDragCursor
              ? "cursor-grabbing"
              : onDesignClick && "cursor-crosshair",
          )}
          onPointerDown={handlePointer}
          onPointerMove={handlePointer}
          onPointerUp={handlePointer}
          onPointerCancel={handlePointer}
          onPointerLeave={() => onDesignHover?.(null)}
          onDoubleClick={(event) => {
            if (!onDesignDoubleClick || designInlineTextEdit) return;
            designDragRef.current = null;
            if (performance.now() - lastDesignDoubleClickAtRef.current < 350) return;
            const point = normalizedPagePoint(event.clientX, event.clientY);
            if (!point) return;
            lastDesignDoubleClickAtRef.current = performance.now();
            onDesignDoubleClick(point);
          }}
          onMouseDown={(event) => event.preventDefault()}
          onContextMenu={(event) => event.preventDefault()}
          onDragOver={(event) => {
            if (!onDesignDrop) return;
            if (!event.dataTransfer.types.includes("application/x-sandbox-insert")) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDrop={(event) => {
            if (!onDesignDrop) return;
            const raw = event.dataTransfer.getData("application/x-sandbox-insert");
            if (!raw) return;
            event.preventDefault();
            const point = normalizedPagePoint(event.clientX, event.clientY);
            if (!point) return;
            try {
              const parsed = JSON.parse(raw) as { kind?: unknown; promptHint?: unknown };
              if (typeof parsed.kind === "string") {
                onDesignDrop({
                  kind: parsed.kind,
                  ...(typeof parsed.promptHint === "string"
                    ? { promptHint: parsed.promptHint }
                    : {}),
                  dropX: point.x,
                  dropY: point.y,
                });
              }
            } catch {
              // ignore malformed drag payload
            }
          }}
        />
        {(designHoverBox || designSelectedBox) &&
          designCanvasBounds &&
          (() => {
            const bounds = designCanvasBounds;
            const renderBox = (
              box: {
                readonly left: number;
                readonly top: number;
                readonly width: number;
                readonly height: number;
                readonly label?: string | null;
              },
              kind: "hover" | "selected",
            ) => {
              const activeSelectedBox =
                kind === "selected" && designResizePreview ? designResizePreview : box;
              const left = bounds.offsetX + activeSelectedBox.left * bounds.width;
              const top = bounds.offsetY + activeSelectedBox.top * bounds.height;
              const width = Math.max(2, activeSelectedBox.width * bounds.width);
              const height = Math.max(2, activeSelectedBox.height * bounds.height);
              const showResizeHandles =
                kind === "selected" && !designElementLocked && Boolean(onDesignResizeEnd);
              return (
                <div
                  key={kind}
                  className={cn(
                    "pointer-events-none absolute rounded-xs transition-opacity",
                    kind === "selected"
                      ? designBlockDragCursor
                        ? "z-20 border-2 border-dashed border-primary/70 bg-primary/5 opacity-40"
                        : "z-20 border-2 border-primary bg-primary/10"
                      : "z-10 border border-dashed border-info bg-info/10",
                  )}
                  style={{
                    left,
                    top,
                    width,
                    height,
                    ...(kind === "selected" &&
                    (designDragOffset ||
                      (designPendingDrop && designPendingDrop.anchorBox === designSelectedBox))
                      ? {
                          transform: `translate(${(designDragOffset ?? designPendingDrop)!.x}px, ${(designDragOffset ?? designPendingDrop)!.y}px)`,
                        }
                      : {}),
                  }}
                >
                  {box.label ? (
                    <span
                      className={cn(
                        "absolute -top-5 left-0 max-w-52 truncate rounded-xs px-1.5 py-0.5 font-mono text-2xs leading-none shadow-xs",
                        kind === "selected"
                          ? "bg-primary text-primary-foreground"
                          : "bg-info text-info-foreground",
                      )}
                    >
                      {box.label}
                    </span>
                  ) : null}
                  {showResizeHandles
                    ? (
                        [
                          { id: "nw", cls: "-top-1 -left-1 cursor-nwse-resize" },
                          { id: "n", cls: "-top-1 left-1/2 -translate-x-1/2 cursor-ns-resize" },
                          { id: "ne", cls: "-top-1 -right-1 cursor-nesw-resize" },
                          { id: "e", cls: "top-1/2 -right-1 -translate-y-1/2 cursor-ew-resize" },
                          { id: "se", cls: "-bottom-1 -right-1 cursor-nwse-resize" },
                          {
                            id: "s",
                            cls: "-bottom-1 left-1/2 -translate-x-1/2 cursor-ns-resize",
                          },
                          { id: "sw", cls: "-bottom-1 -left-1 cursor-nesw-resize" },
                          { id: "w", cls: "top-1/2 -left-1 -translate-y-1/2 cursor-ew-resize" },
                        ] as const
                      ).map((handle) => (
                        <span
                          key={handle.id}
                          role="presentation"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            designResizeRef.current = {
                              corner: handle.id,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              startLeft: box.left,
                              startTop: box.top,
                              startWidth: box.width,
                              startHeight: box.height,
                              boundsWidth: bounds.width,
                              boundsHeight: bounds.height,
                            };
                          }}
                          onPointerMove={(e) => {
                            const r = designResizeRef.current;
                            if (!r || r.corner !== handle.id) return;
                            e.stopPropagation();
                            const dxNorm = (e.clientX - r.startClientX) / r.boundsWidth;
                            const dyNorm = (e.clientY - r.startClientY) / r.boundsHeight;
                            let nextLeft = r.startLeft;
                            let nextTop = r.startTop;
                            let nextWidth = r.startWidth;
                            let nextHeight = r.startHeight;
                            const minW = 16 / r.boundsWidth;
                            const minH = 16 / r.boundsHeight;
                            const hasEast = r.corner.includes("e");
                            const hasWest = r.corner.includes("w");
                            const hasSouth = r.corner.includes("s");
                            const hasNorth = r.corner.includes("n");
                            if (hasEast) {
                              nextWidth = Math.max(minW, r.startWidth + dxNorm);
                            } else if (hasWest) {
                              nextWidth = Math.max(minW, r.startWidth - dxNorm);
                              nextLeft = r.startLeft + (r.startWidth - nextWidth);
                            }
                            if (hasSouth) {
                              nextHeight = Math.max(minH, r.startHeight + dyNorm);
                            } else if (hasNorth) {
                              nextHeight = Math.max(minH, r.startHeight - dyNorm);
                              nextTop = r.startTop + (r.startHeight - nextHeight);
                            }
                            const isCorner = (hasEast || hasWest) && (hasNorth || hasSouth);
                            if (isCorner && e.shiftKey && r.startWidth > 0 && r.startHeight > 0) {
                              const aspect = r.startWidth / r.startHeight;
                              if (Math.abs(dxNorm) >= Math.abs(dyNorm)) {
                                const lockedH = Math.max(minH, nextWidth / aspect);
                                if (hasNorth) {
                                  nextTop = r.startTop + (r.startHeight - lockedH);
                                }
                                nextHeight = lockedH;
                              } else {
                                const lockedW = Math.max(minW, nextHeight * aspect);
                                if (hasWest) {
                                  nextLeft = r.startLeft + (r.startWidth - lockedW);
                                }
                                nextWidth = lockedW;
                              }
                            }
                            setDesignResizePreview({
                              left: nextLeft,
                              top: nextTop,
                              width: nextWidth,
                              height: nextHeight,
                            });
                          }}
                          onPointerUp={(e) => {
                            const r = designResizeRef.current;
                            if (!r || r.corner !== handle.id) return;
                            e.stopPropagation();
                            designResizeRef.current = null;
                            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                              e.currentTarget.releasePointerCapture(e.pointerId);
                            }
                            const finalPreview = designResizePreview;
                            setDesignResizePreview(null);
                            if (finalPreview && onDesignResizeEnd) {
                              const pageW =
                                viewportRef.current?.width ?? canvasRef.current?.width ?? 1280;
                              const pageH =
                                viewportRef.current?.height ?? canvasRef.current?.height ?? 800;
                              onDesignResizeEnd({
                                width: Math.round(finalPreview.width * pageW),
                                height: Math.round(finalPreview.height * pageH),
                              });
                            }
                          }}
                          onPointerCancel={() => {
                            designResizeRef.current = null;
                            setDesignResizePreview(null);
                          }}
                          className={cn(
                            "pointer-events-auto absolute size-2 rounded-xs border border-primary bg-primary-foreground shadow-xs",
                            handle.cls,
                          )}
                        />
                      ))
                    : null}
                  {kind === "selected" && designInlineTextEdit ? (
                    <textarea
                      ref={inlineTextInputRef}
                      data-sandbox-inline-text-editor
                      autoFocus
                      value={inlineDraftText}
                      onChange={(e) => setInlineDraftText(e.target.value)}
                      onPointerDown={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Escape") {
                          e.preventDefault();
                          designInlineTextEdit.onCancel();
                        } else if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          designInlineTextEdit.onCommit(inlineDraftText);
                        }
                      }}
                      onBlur={() => designInlineTextEdit.onCommit(inlineDraftText)}
                      className="pointer-events-auto absolute inset-0 z-40 size-full resize-none rounded-xs border-2 border-primary bg-background/95 px-2 py-1 text-xs leading-snug text-foreground shadow-md outline-none"
                    />
                  ) : null}
                </div>
              );
            };
            const renderSnapGuides = () =>
              designSnapGuides.map((guide) => (
                <div
                  key={`${guide.axis}:${guide.pos}`}
                  data-sandbox-snap-guide={guide.axis}
                  className="pointer-events-none absolute z-30 border-primary/80"
                  style={
                    guide.axis === "x"
                      ? {
                          left: bounds.offsetX + guide.pos * bounds.width,
                          top: bounds.offsetY,
                          width: 0,
                          height: bounds.height,
                          borderLeftWidth: 1,
                          borderLeftStyle: "dashed",
                        }
                      : {
                          left: bounds.offsetX,
                          top: bounds.offsetY + guide.pos * bounds.height,
                          width: bounds.width,
                          height: 0,
                          borderTopWidth: 1,
                          borderTopStyle: "dashed",
                        }
                  }
                />
              ));
            const renderBlockDropOverlay = () => {
              if (!designBlockDrop) return null;
              const { layout, slot } = designBlockDrop;
              const pr = layout.parentRect;
              const prev = slot > 0 ? layout.siblings[slot - 1]!.rect : null;
              const next = slot < layout.siblings.length ? layout.siblings[slot]!.rect : null;
              const refRect = next ?? prev ?? pr;

              let lineStyle: { left: number; top: number; width: number; height: number };
              if (layout.axis === "x") {
                const xNorm =
                  prev && next
                    ? (prev.left + prev.width + next.left) / 2
                    : next
                      ? next.left
                      : prev
                        ? prev.left + prev.width
                        : pr.left;
                lineStyle = {
                  left: bounds.offsetX + xNorm * bounds.width - 1,
                  top: bounds.offsetY + refRect.top * bounds.height,
                  width: 2,
                  height: Math.max(12, refRect.height * bounds.height),
                };
              } else {
                const yNorm =
                  prev && next
                    ? (prev.top + prev.height + next.top) / 2
                    : next
                      ? next.top
                      : prev
                        ? prev.top + prev.height
                        : pr.top;
                lineStyle = {
                  left: bounds.offsetX + refRect.left * bounds.width,
                  top: bounds.offsetY + yNorm * bounds.height - 1,
                  width: Math.max(12, refRect.width * bounds.width),
                  height: 2,
                };
              }

              return (
                <>
                  <div
                    data-design-parent-bounds
                    className="pointer-events-none absolute z-15 rounded border border-dashed border-primary/55 bg-primary/[0.04]"
                    style={{
                      left: bounds.offsetX + pr.left * bounds.width,
                      top: bounds.offsetY + pr.top * bounds.height,
                      width: Math.max(2, pr.width * bounds.width),
                      height: Math.max(2, pr.height * bounds.height),
                    }}
                  />
                  <div
                    data-design-drop-line
                    className="pointer-events-none absolute z-30 rounded-full bg-primary shadow-xs"
                    style={lineStyle}
                  />
                </>
              );
            };
            const renderCrossContainerDropOverlay = () => {
              if (!designCrossContainerDrop) return null;
              const { containerRect, lineRect, place, label } = designCrossContainerDrop;
              const isInside = place === "inside";
              return (
                <>
                  <div
                    data-design-cross-container-bounds
                    className={cn(
                      "pointer-events-none absolute z-15 rounded border-dashed",
                      isInside
                        ? "border-2 border-primary bg-primary/12"
                        : "border border-primary/55 bg-primary/[0.04]",
                    )}
                    style={{
                      left: bounds.offsetX + containerRect.left * bounds.width,
                      top: bounds.offsetY + containerRect.top * bounds.height,
                      width: Math.max(2, containerRect.width * bounds.width),
                      height: Math.max(2, containerRect.height * bounds.height),
                    }}
                  >
                    {label ? (
                      <span
                        className="absolute left-0 max-w-52 truncate rounded-xs bg-primary px-1.5 py-0.5 font-mono text-3xs leading-none font-medium text-primary-foreground shadow-xs"
                        style={{
                          top: containerRect.top * bounds.height < 20 ? 2 : -18,
                        }}
                      >
                        {label}
                      </span>
                    ) : null}
                  </div>
                  {lineRect ? (
                    <div
                      data-design-cross-drop-line
                      className="pointer-events-none absolute z-30 rounded-full bg-primary shadow-xs"
                      style={{
                        left: bounds.offsetX + lineRect.left * bounds.width,
                        top: bounds.offsetY + lineRect.top * bounds.height,
                        width: Math.max(2, lineRect.width * bounds.width),
                        height: Math.max(2, lineRect.height * bounds.height),
                      }}
                    />
                  ) : null}
                </>
              );
            };
            return (
              <>
                {renderBlockDropOverlay()}
                {renderCrossContainerDropOverlay()}
                {designBlockDragCursor ? (
                  <div
                    data-design-drag-ghost
                    className="pointer-events-none absolute z-30 max-w-44 truncate rounded-full bg-primary px-2 py-0.5 font-mono text-3xs font-medium text-primary-foreground shadow-sm"
                    style={{
                      left: designBlockDragCursor.x + 12,
                      top: designBlockDragCursor.y + 12,
                    }}
                  >
                    {gt`Moving ${{ label: designSelectedBox?.label || gt`Block` }}`}
                  </div>
                ) : null}
                {renderSnapGuides()}
                {designHoverBox ? renderBox(designHoverBox, "hover") : null}
                {designSelectedBox ? renderBox(designSelectedBox, "selected") : null}
              </>
            );
          })()}
        {!pdfUrl && agentCursor && control?.controller !== "you" ? (
          <AgentCursorMark
            {...agentCursor}
            controller={control?.controller === "agent" ? "agent" : "none"}
          />
        ) : null}
        {/* Pin top-left to avoid focus scrolling; 16px prevents iOS focus zoom. */}
        <textarea
          ref={inputRef}
          aria-label={gt`Browser page`}
          aria-description={gt`Press Shift+Escape to leave the browser page.`}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={pdfUrl !== null || control?.controller !== "you"}
          defaultValue={INPUT_SENTINEL}
          onFocus={(event) => resetInput(event.currentTarget)}
          onBlur={releaseHeldKeys}
          className="sr-only top-0 left-0 text-base"
          onKeyDown={(event) => handleKey("down", event)}
          onKeyUp={(event) => handleKey("up", event)}
          onInput={handleInput}
          onCompositionEnd={(event) => {
            const text = event.data.replace(/^\u200b/, "");
            if (text) send({ type: "text", text });
            resetInput(event.currentTarget);
          }}
          onCopy={(event) => handleClipboard(COPY, event)}
          onCut={(event) => handleClipboard(CUT, event)}
          onPaste={(event) => {
            event.preventDefault();
            const text = event.clipboardData.getData("text/plain");
            if (text) send({ type: "text", text });
          }}
        />
        {selectMenu && control?.controller === "you" ? (
          <Menu open modal={false} onOpenChange={(open) => !open && setSelectMenu(null)}>
            <MenuPopup
              anchor={() => selectMenuAnchor(selectMenu, canvasRef.current, viewportRef.current)}
              align="start"
              sideOffset={0}
              finalFocus={inputRef}
              aria-label={gt`Page select options`}
            >
              <MenuRadioGroup
                value={selectMenu.selectedIndex}
                onValueChange={(index: number) => {
                  setSelectMenu(null);
                  send({ type: "selectMenu", id: selectMenu.id, index });
                }}
              >
                {selectMenu.options
                  .map((option, index) => ({ ...option, index }))
                  .map((option) => (
                    <MenuRadioItem
                      key={option.index}
                      value={option.index}
                      disabled={option.disabled}
                      closeOnClick
                    >
                      {option.label}
                    </MenuRadioItem>
                  ))}
              </MenuRadioGroup>
            </MenuPopup>
          </Menu>
        ) : null}
        {visible && framesStalled && !pdfUrl && control?.dialog?.type !== "auth" ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background p-4 text-center">
            <p role="alert" className="max-w-sm text-sm text-muted-foreground">
              <T>
                The server's browser loaded this page but is not drawing it. Try reloading, or open
                the page in a browser on this computer.
              </T>
            </p>
          </div>
        ) : null}
        {fileChooser && control?.controller === "you" ? (
          <div
            className="absolute inset-x-2 top-2 z-10 flex flex-col gap-2 rounded-lg border border-border bg-background p-3 shadow-lg"
            role="dialog"
            aria-label={gt`Choose files for the page`}
          >
            <p className="text-sm">
              {fileChooser.multiple ? (
                <T>The page asks for files.</T>
              ) : (
                <T>The page asks for a file.</T>
              )}
            </p>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              multiple={fileChooser.multiple}
              accept={fileChooser.accept}
              onChange={(event) => {
                const files = [...(event.currentTarget.files ?? [])];
                event.currentTarget.value = "";
                if (files.length > 0) answerFileChooser(files);
              }}
            />
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={fileChooserBusy}
                onClick={() => answerFileChooser([])}
              >
                <T>Cancel</T>
              </Button>
              <Button
                size="sm"
                disabled={fileChooserBusy}
                onClick={() => fileInputRef.current?.click()}
              >
                {fileChooser.multiple ? <T>Choose files</T> : <T>Choose file</T>}
              </Button>
            </div>
          </div>
        ) : null}
        {control?.dialog ? (
          <div
            className="absolute inset-x-2 top-2 z-10 flex flex-col gap-2 rounded-lg border border-border bg-background p-3 shadow-lg"
            role="dialog"
            aria-label={gt`Browser dialog`}
          >
            <p className="break-words text-sm">{control.dialog.message}</p>
            {control.controller === "you" ? (
              <>
                {control.dialog.type === "prompt" ? (
                  <Input
                    aria-label={gt`Dialog response`}
                    value={promptText}
                    onChange={(event) => setPromptText(event.target.value)}
                  />
                ) : null}
                {control.dialog.type === "auth" ? (
                  <>
                    <Input
                      key={control.dialog.authChallengeId}
                      ref={focusAuthUsername}
                      aria-label={gt`Username`}
                      placeholder={gt`Username`}
                      autoComplete="off"
                      value={promptText}
                      onChange={(event) => setPromptText(event.target.value)}
                    />
                    <Input
                      aria-label={gt`Password`}
                      placeholder={gt`Password`}
                      type="password"
                      autoComplete="off"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </>
                ) : null}
                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      send({
                        type: "dialog",
                        accept: false,
                        authChallengeId: control.dialog?.authChallengeId,
                      })
                    }
                  >
                    <T>Dismiss</T>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      send({
                        type: "dialog",
                        accept: true,
                        ...(control.dialog?.type === "prompt" ? { promptText } : {}),
                        ...(control.dialog?.type === "auth"
                          ? {
                              authChallengeId: control.dialog.authChallengeId,
                              username: promptText,
                              password,
                            }
                          : {}),
                      })
                    }
                  >
                    <T>Accept</T>
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                <T>Take control to respond.</T>
              </p>
            )}
          </div>
        ) : null}
      </div>
      {visible && hostSetup ? (
        <div className="visible absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background p-4 text-center">
          <p role="alert" className="max-w-sm text-sm text-muted-foreground">
            {previewStreamHostSetupMessage(hostSetup, resolve)}
          </p>
          <CommandBlock command={hostSetup.command} className="w-full max-w-md text-left" />
          <Button variant="outline" size="sm" onClick={() => setHostSetup(null)}>
            <T>Try again</T>
          </Button>
        </div>
      ) : null}
      {visible && unavailable !== null ? (
        <div className="visible absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-background p-4 text-center">
          <p role="alert" className="max-w-sm text-sm text-muted-foreground">
            {unavailable}
          </p>
          <Button variant="outline" size="sm" onClick={() => setUnavailable(null)}>
            <T>Try again</T>
          </Button>
        </div>
      ) : null}
      {visible && accessDenied ? (
        // The page can be invisible beneath an empty or unreachable state; reconnect must remain reachable.
        <div className="visible absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-background p-3 text-center">
          <p role="alert" className="text-xs text-muted-foreground">
            <T>Browser connection was refused.</T>
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              unauthorizedRef.current = 0;
              setAccessDenied(false);
              refreshPreviewStreamAccess(environmentId);
            }}
          >
            <T>Reconnect</T>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function selectMenuAnchor(
  menu: PreviewStreamSelectMenu,
  canvas: HTMLCanvasElement | null,
  viewport: PreviewStreamViewport | null,
) {
  if (!canvas || !viewport || canvas.width < 1 || canvas.height < 1) return null;
  return {
    getBoundingClientRect: () => {
      const rect = canvas.getBoundingClientRect();
      const fit = Math.min(rect.width / canvas.width, rect.height / canvas.height);
      const scaleX = (canvas.width * fit) / viewport.width;
      const scaleY = (canvas.height * fit) / viewport.height;
      return DOMRect.fromRect({
        x: rect.left + (rect.width - canvas.width * fit) / 2 + menu.x * scaleX,
        y: rect.top + (rect.height - canvas.height * fit) / 2 + menu.y * scaleY,
        width: menu.width * scaleX,
        height: menu.height * scaleY,
      });
    },
  };
}

interface AgentCursorPlacement {
  readonly phase: PreviewStreamPointer["phase"];
  readonly sequence: number;
  readonly left: number;
  readonly top: number;
}

function placeAgentCursor(
  pointer: PreviewStreamPointer,
  canvas: HTMLCanvasElement | null,
  viewport: PreviewStreamViewport | null,
): AgentCursorPlacement | null {
  if (!canvas || !viewport || canvas.width < 1 || canvas.height < 1) return null;
  const box = { width: canvas.clientWidth, height: canvas.clientHeight };
  const fit = Math.min(box.width / canvas.width, box.height / canvas.height);
  const width = canvas.width * fit;
  const height = canvas.height * fit;
  return {
    phase: pointer.phase,
    sequence: pointer.sequence,
    left: (box.width - width) / 2 + (pointer.x * width) / viewport.width,
    top: (box.height - height) / 2 + (pointer.y * height) / viewport.height,
  };
}
