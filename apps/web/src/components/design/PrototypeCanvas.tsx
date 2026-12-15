import {
  forwardRef,
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  DesignArtboardSummary,
  DesignElementComputedStyles,
  DesignLayerActionKind,
  DesignLayerKind,
  DesignLayerNode,
  DesignSelectedElement,
} from "@sandbox/design/react/designWorkspaceStore";
import { T, useGT } from "gt-react";
import {
  HammerIcon,
  LayersIcon,
  MinusIcon,
  MonitorIcon,
  PlusIcon,
  Redo2Icon,
  RotateCcwIcon,
  SmartphoneIcon,
  TabletIcon,
  Undo2Icon,
} from "lucide-react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";

export type PrototypeViewportId = "desktop" | "tablet" | "mobile" | "all";

const VIEWPORT_WIDTHS: Record<Exclude<PrototypeViewportId, "all">, number> = {
  desktop: 1440,
  tablet: 768,
  mobile: 390,
};

const ALL_DEVICE_FRAMES: ReadonlyArray<{
  readonly id: Exclude<PrototypeViewportId, "all">;
  readonly label: string;
  readonly width: number;
}> = [
  { id: "desktop", label: "Desktop · 1440px", width: 1440 },
  { id: "tablet", label: "Tablet · 768px", width: 768 },
  { id: "mobile", label: "Mobile · 390px", width: 390 },
];

export interface PrototypeCanvasHandle {
  clearSelection: () => void;
  selectLayer: (selector: string) => void;
  applyCss: (css: Record<string, string>) => void;
  applyText: (nextText: string) => void;
  reorderLayer: (direction: "up" | "down") => void;
  performLayerAction: (selector: string, action: DesignLayerActionKind) => void;
  insertBlock: (
    kind: string,
    promptHint?: string,
    options?: { readonly imageSrc?: string },
  ) => void;
  reloadIfChanged: (nextHtml: string) => void;
  fitCanvas: () => void;
  undo: () => void;
  redo: () => void;
  getHtml: () => string;
}

export interface PrototypeCanvasProps {
  readonly artboard: DesignArtboardSummary;
  readonly artboardUrl: string;
  readonly fetchCredentials: RequestCredentials;
  readonly fetchHeaders?: Readonly<Record<string, string>> | undefined;
  readonly onLayersChange: (layers: ReadonlyArray<DesignLayerNode>) => void;
  readonly onSelectionChange: (selected: DesignSelectedElement | null) => void;
  readonly onPersistHtml: (
    nextHtml: string,
    previousHtml: string,
    summary: string,
    recordHistory?: boolean,
  ) => void;
  readonly onSendToBuild?: (html: string, artboard: DesignArtboardSummary) => void;
}

function stripRuntimeArtifacts(html: string): string {
  return html
    .replace(/<script\b[^>]*\bdata-sandbox-artboard-(?:reload|fit)\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/\n{3,}/g, "\n\n");
}

function initialViewportForPreset(preset: string): PrototypeViewportId {
  if (preset === "mobile") return "mobile";
  if (preset === "tablet") return "tablet";
  return "desktop";
}

function inferLayerKind(el: Element): DesignLayerKind {
  const tag = el.tagName.toLowerCase();
  if (tag === "section") return "section";
  if (tag === "nav" || tag === "header") return "nav";
  if (tag === "footer") return "footer";
  if (/^h[1-6]$/.test(tag)) return "heading";
  if (tag === "p" || tag === "span" || tag === "label") return "text";
  if (tag === "button") return "button";
  if (tag === "a") return "link";
  if (tag === "img") return "image";
  if (tag === "svg") return "icon";
  if (tag === "input" || tag === "textarea" || tag === "select") return "input";
  return "container";
}

function buildSelectorForElement(root: Element, el: Element): string {
  if (el === root) return '[data-sandbox-artboard="true"]';
  const parts: string[] = [];
  let current: Element | null = el;
  while (current && current !== root) {
    const parent: Element | null = current.parentElement;
    if (!parent) break;
    const tag = current.tagName.toLowerCase();
    let totalOfTag = 0;
    let indexOfTag = 0;
    for (const child of Array.from(parent.children)) {
      if (child.tagName.toLowerCase() === tag) {
        totalOfTag += 1;
        if (child === current) indexOfTag = totalOfTag;
      }
    }
    parts.unshift(totalOfTag > 1 ? `${tag}:nth-of-type(${indexOfTag})` : tag);
    current = parent;
  }
  return parts.join(" > ");
}

function collectLayers(rootEl: Element, parentSelector = "", depth = 0): DesignLayerNode[] {
  if (depth > 4) return [];
  const children = Array.from(rootEl.children).filter((child) => {
    const tag = child.tagName.toLowerCase();
    return tag !== "script" && tag !== "style";
  });
  const tagTotals = new Map<string, number>();
  for (const child of children) {
    const tag = child.tagName.toLowerCase();
    tagTotals.set(tag, (tagTotals.get(tag) ?? 0) + 1);
  }
  const tagSeen = new Map<string, number>();
  const nodes: DesignLayerNode[] = [];
  for (const child of children) {
    const tag = child.tagName.toLowerCase();
    const nextIndex = (tagSeen.get(tag) ?? 0) + 1;
    tagSeen.set(tag, nextIndex);
    const segment = (tagTotals.get(tag) ?? 1) > 1 ? `${tag}:nth-of-type(${nextIndex})` : tag;
    const selector = parentSelector ? `${parentSelector} > ${segment}` : segment;
    const text = child.textContent?.trim().replace(/\s+/g, " ") ?? "";
    const label =
      child.getAttribute("data-sandbox-block") ??
      (text.length > 0 && text.length <= 28 ? text : tag);
    nodes.push({
      id: selector,
      tag,
      label,
      kind: inferLayerKind(child),
      textPreview: text ? text.slice(0, 48) : null,
      selector,
      locked: child.getAttribute("data-sandbox-locked") === "true",
      hidden: child.getAttribute("data-sandbox-hidden") === "true",
      children: collectLayers(child, selector, depth + 1),
    });
  }
  return nodes;
}

function readComputedStyles(win: Window, el: HTMLElement): DesignElementComputedStyles {
  const cs = win.getComputedStyle(el);
  return {
    display: cs.display,
    flexDirection: cs.flexDirection,
    alignItems: cs.alignItems,
    justifyContent: cs.justifyContent,
    fontFamily: cs.fontFamily,
    fontSize: cs.fontSize,
    fontWeight: cs.fontWeight,
    lineHeight: cs.lineHeight,
    textAlign: cs.textAlign,
    color: cs.color,
    backgroundColor: cs.backgroundColor,
    padding: cs.padding,
    margin: cs.margin,
    gap: cs.gap,
    borderRadius: cs.borderRadius,
    borderWidth: cs.borderWidth,
    borderColor: cs.borderColor,
    opacity: cs.opacity,
    width: cs.width,
    height: cs.height,
  };
}

function escapeAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

function buildInsertMarkup(kind: string, options?: { readonly imageSrc?: string }): string {
  if (kind === "image" && options?.imageSrc) {
    return `<div data-sandbox-block="image" style="max-width:1040px;margin:0 auto;padding:24px;"><img src="${escapeAttr(options.imageSrc)}" alt="Inserted image" style="display:block;max-width:100%;height:auto;border-radius:10px;" /></div>`;
  }
  switch (kind) {
    case "heading":
      return `<h2 style="margin:0 0 12px;font-size:32px;line-height:1.15;letter-spacing:-0.02em;">Section Heading</h2>`;
    case "text":
    case "paragraph":
      return `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#4b5563;">Editable paragraph copy. Double-click to update text.</p>`;
    case "button":
      return `<a href="#action" style="display:inline-flex;align-items:center;padding:10px 18px;border-radius:8px;background:#111827;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">Button</a>`;
    case "shape-circle":
      return `<div data-sandbox-block="shape-circle" style="width:96px;height:96px;border-radius:9999px;background:#6366f1;margin:16px auto;"></div>`;
    case "shape-pill":
      return `<span data-sandbox-block="badge" style="display:inline-block;padding:6px 14px;border-radius:9999px;background:#eef2ff;color:#4f46e5;font-size:12px;font-weight:600;margin:12px 24px;">Badge</span>`;
    case "shape-line":
      return `<hr data-sandbox-block="divider" style="border:none;border-top:1px solid #e5e7eb;max-width:1040px;margin:24px auto;" />`;
    case "grid":
      return `<section data-sandbox-block="grid" style="max-width:1040px;margin:0 auto;padding:40px 24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:20px;"><div style="padding:20px;border:1px solid #e5e7eb;border-radius:10px;background:#f9fafb;"><h3 style="margin:0 0 6px;font-size:16px;">Card One</h3><p style="margin:0;font-size:14px;color:#6b7280;">Feature description</p></div><div style="padding:20px;border:1px solid #e5e7eb;border-radius:10px;background:#f9fafb;"><h3 style="margin:0 0 6px;font-size:16px;">Card Two</h3><p style="margin:0;font-size:14px;color:#6b7280;">Feature description</p></div><div style="padding:20px;border:1px solid #e5e7eb;border-radius:10px;background:#f9fafb;"><h3 style="margin:0 0 6px;font-size:16px;">Card Three</h3><p style="margin:0;font-size:14px;color:#6b7280;">Feature description</p></div></section>`;
    case "nav":
      return `<header data-sandbox-block="navbar" style="display:flex;align-items:center;justify-content:space-between;max-width:1040px;margin:0 auto;padding:18px 24px;border-bottom:1px solid #e5e7eb;"><strong>Brand</strong><nav style="display:flex;gap:20px;font-size:14px;color:#4b5563;"><span>Features</span><span>Pricing</span><span>About</span></nav></header>`;
    case "footer":
      return `<footer data-sandbox-block="footer" style="max-width:1040px;margin:0 auto;padding:32px 24px;border-top:1px solid #e5e7eb;display:flex;justify-content:space-between;font-size:13px;color:#6b7280;"><span>© 2026 Sandbox</span><span>Built in Design Mode</span></footer>`;
    case "stack":
      return `<div data-sandbox-block="stack" style="display:flex;gap:16px;flex-wrap:wrap;padding:24px;max-width:1040px;margin:0 auto;"><div style="flex:1;min-width:200px;padding:20px;border:1px solid #e5e7eb;border-radius:10px;">Item A</div><div style="flex:1;min-width:200px;padding:20px;border:1px solid #e5e7eb;border-radius:10px;">Item B</div></div>`;
    case "section":
    default:
      return `<section data-sandbox-block="section" style="max-width:1040px;margin:0 auto;padding:56px 24px;"><h2 style="margin:0 0 12px;font-size:28px;">New Section</h2><p style="margin:0;font-size:16px;line-height:1.6;color:#4b5563;">Double-click to edit this section or prompt the agent.</p></section>`;
  }
}

function serializeIframeDocument(doc: Document): string {
  const clone = doc.documentElement.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("[data-sandbox-proto-selected]").forEach((el) => {
    el.removeAttribute("data-sandbox-proto-selected");
  });
  clone.querySelectorAll("[data-sandbox-proto-hover]").forEach((el) => {
    el.removeAttribute("data-sandbox-proto-hover");
  });
  clone.querySelectorAll("[contenteditable]").forEach((el) => {
    el.removeAttribute("contenteditable");
  });
  clone.querySelector("style[data-sandbox-proto-overlay]")?.remove();
  return `<!doctype html>\n${clone.outerHTML}\n`;
}

function resolveTargetInRoot(root: HTMLElement, selector: string): HTMLElement | null {
  if (selector === '[data-sandbox-artboard="true"]') return root;
  return root.querySelector<HTMLElement>(selector);
}

const SINGLE_LINE_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "a", "button", "span"]);

export const PrototypeCanvas = forwardRef<PrototypeCanvasHandle, PrototypeCanvasProps>(
  function PrototypeCanvas(
    {
      artboard,
      artboardUrl,
      fetchCredentials,
      fetchHeaders,
      onLayersChange,
      onSelectionChange,
      onPersistHtml,
      onSendToBuild,
    },
    ref,
  ) {
    const gt = useGT();
    const stageRef = useRef<HTMLDivElement | null>(null);
    const iframeRef = useRef<HTMLIFrameElement | null>(null);
    const selectedSelectorRef = useRef<string | null>(null);
    const canvasWrapperRef = useRef<HTMLDivElement | null>(null);
    const htmlRef = useRef<string>("");

    const [iframeSrcDoc, setIframeSrcDoc] = useState<string>("");
    const [mirrorSrcDoc, setMirrorSrcDoc] = useState<string>("");
    const [loading, setLoading] = useState(true);
    const [viewport, setViewport] = useState<PrototypeViewportId>(() =>
      initialViewportForPreset(artboard.preset),
    );
    const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
      width: 960,
      height: 640,
    });
    const transformRef = useRef<{ x: number; y: number; scale: number }>({
      x: 32,
      y: 24,
      scale: 1,
    });
    const rafIdRef = useRef<number | null>(null);
    const zoomLabelTimerRef = useRef<number | null>(null);
    const willChangeTimerRef = useRef<number | null>(null);
    const mirrorSyncTimerRef = useRef<number | null>(null);
    const [zoomPct, setZoomPct] = useState<number>(100);
    const [spacePressed, setSpacePressed] = useState(false);
    const panDragRef = useRef<{
      startX: number;
      startY: number;
      originX: number;
      originY: number;
    } | null>(null);
    const hasInitializedFitRef = useRef(false);

    const pastRef = useRef<string[]>([]);
    const futureRef = useRef<string[]>([]);
    const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });

    const emitSelectionChange = useEffectEvent((selected: DesignSelectedElement | null) => {
      onSelectionChange(selected);
    });
    const emitLayersChange = useEffectEvent((layers: ReadonlyArray<DesignLayerNode>) => {
      onLayersChange(layers);
    });
    const emitPersistHtml = useEffectEvent(
      (nextHtml: string, previousHtml: string, summary: string, recordHistory = true) => {
        onPersistHtml(nextHtml, previousHtml, summary, recordHistory);
      },
    );

    const syncHistoryCounts = useCallback(() => {
      setHistoryCounts({ past: pastRef.current.length, future: futureRef.current.length });
    }, []);

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reset prototype editor state only when switching to a different artboard
    useEffect(() => {
      setViewport(initialViewportForPreset(artboard.preset));
      hasInitializedFitRef.current = false;
      pastRef.current = [];
      futureRef.current = [];
      syncHistoryCounts();
      selectedSelectorRef.current = null;
      emitSelectionChange(null);
    }, [artboard.id, artboard.preset, syncHistoryCounts]);

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch prototype HTML from server when artboardUrl changes
    useEffect(() => {
      let cancelled = false;
      setLoading(true);
      void fetch(artboardUrl, {
        method: "GET",
        credentials: fetchCredentials,
        ...(fetchHeaders ? { headers: fetchHeaders } : {}),
      })
        .then((res) => (res.ok ? res.text() : ""))
        .then((raw) => {
          if (cancelled) return;
          const cleaned = stripRuntimeArtifacts(raw);
          htmlRef.current = cleaned;
          setIframeSrcDoc(cleaned);
          setMirrorSrcDoc(cleaned);
          setLoading(false);
        })
        .catch(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }, [artboardUrl, fetchCredentials, fetchHeaders]);

    useEffect(() => {
      const node = stageRef.current;
      if (!node) return;
      return observeResize(node, ([entry]) => {
        if (!entry) return;
        setStageSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      });
    }, []);

    const commitHtmlMutation = useCallback(
      (
        nextHtml: string,
        prevHtml: string,
        summary: string,
        options: { readonly recordUndo?: boolean; readonly reloadPrimaryIframe?: boolean } = {},
      ) => {
        if (nextHtml === prevHtml) return;
        const { recordUndo = true, reloadPrimaryIframe = false } = options;
        if (recordUndo) {
          pastRef.current = [...pastRef.current.slice(-29), prevHtml];
          futureRef.current = [];
          syncHistoryCounts();
        }
        htmlRef.current = nextHtml;
        if (reloadPrimaryIframe) {
          setIframeSrcDoc(nextHtml);
          setMirrorSrcDoc(nextHtml);
        } else {
          if (mirrorSyncTimerRef.current !== null) {
            window.clearTimeout(mirrorSyncTimerRef.current);
          }
          mirrorSyncTimerRef.current = window.setTimeout(() => {
            mirrorSyncTimerRef.current = null;
            setMirrorSrcDoc(nextHtml);
          }, 320);
        }
        emitPersistHtml(nextHtml, prevHtml, summary, recordUndo);
      },
      [syncHistoryCounts],
    );

    const getDesignRoot = useCallback((): {
      doc: Document;
      win: Window;
      root: HTMLElement;
    } | null => {
      const iframe = iframeRef.current;
      const doc = iframe?.contentDocument;
      const win = iframe?.contentWindow;
      if (!doc || !win) return null;
      const root = doc.querySelector<HTMLElement>('[data-sandbox-artboard="true"]') ?? doc.body;
      if (!root) return null;
      return { doc, win, root };
    }, []);

    const selectElementByRef = useCallback(
      (selector: string | null) => {
        const ctx = getDesignRoot();
        if (!ctx) return;
        const { doc, win, root } = ctx;
        root.querySelectorAll("[data-sandbox-proto-selected]").forEach((el) => {
          el.removeAttribute("data-sandbox-proto-selected");
        });
        root.removeAttribute("data-sandbox-proto-selected");
        selectedSelectorRef.current = selector;
        if (!selector) {
          emitSelectionChange(null);
          return;
        }
        const target = resolveTargetInRoot(root, selector);
        if (!target) {
          emitSelectionChange(null);
          return;
        }
        target.setAttribute("data-sandbox-proto-selected", "true");
        emitSelectionChange({
          source: null,
          label: target.getAttribute("data-sandbox-block") ?? target.tagName.toLowerCase(),
          tagName: target.tagName.toLowerCase(),
          textContent: target.textContent ?? "",
          computedStyles: readComputedStyles(win, target),
          selector,
          locked: target.getAttribute("data-sandbox-locked") === "true",
          hidden: target.getAttribute("data-sandbox-hidden") === "true",
        });
        if (!doc.querySelector("style[data-sandbox-proto-overlay]")) {
          const style = doc.createElement("style");
          style.setAttribute("data-sandbox-proto-overlay", "true");
          style.textContent = `[data-sandbox-proto-hover="true"]{outline:1px dashed rgba(99,102,241,0.7) !important;outline-offset:1px;}[data-sandbox-proto-selected="true"]{outline:2px solid #6366f1 !important;outline-offset:2px;}`;
          doc.head.appendChild(style);
        }
      },
      [getDesignRoot],
    );

    const handleUndo = useCallback(() => {
      const prev = pastRef.current.at(-1);
      if (!prev) return;
      const current = htmlRef.current;
      pastRef.current = pastRef.current.slice(0, -1);
      futureRef.current = [current, ...futureRef.current.slice(0, 29)];
      syncHistoryCounts();
      htmlRef.current = prev;
      setIframeSrcDoc(prev);
      setMirrorSrcDoc(prev);
      emitPersistHtml(prev, current, gt`Undo prototype edit`, false);
    }, [gt, syncHistoryCounts]);

    const handleRedo = useCallback(() => {
      const next = futureRef.current[0];
      if (!next) return;
      const current = htmlRef.current;
      futureRef.current = futureRef.current.slice(1);
      pastRef.current = [...pastRef.current.slice(-29), current];
      syncHistoryCounts();
      htmlRef.current = next;
      setIframeSrcDoc(next);
      setMirrorSrcDoc(next);
      emitPersistHtml(next, current, gt`Redo prototype edit`, false);
    }, [gt, syncHistoryCounts]);

    const deleteSelectedElement = useCallback(() => {
      const selector = selectedSelectorRef.current;
      const ctx = getDesignRoot();
      if (!ctx || !selector || selector === '[data-sandbox-artboard="true"]') return;
      const target = resolveTargetInRoot(ctx.root, selector);
      if (!target || target.getAttribute("data-sandbox-locked") === "true") return;
      const prevHtml = htmlRef.current;
      target.remove();
      selectedSelectorRef.current = null;
      emitSelectionChange(null);
      const nextHtml = serializeIframeDocument(ctx.doc);
      emitLayersChange(collectLayers(ctx.root));
      commitHtmlMutation(nextHtml, prevHtml, gt`Delete prototype block`);
    }, [commitHtmlMutation, getDesignRoot, gt]);

    const applyStageTransform = useCallback((syncZoomImmediate = false) => {
      const { x, y, scale } = transformRef.current;
      if (canvasWrapperRef.current) {
        canvasWrapperRef.current.style.willChange = "transform";
        canvasWrapperRef.current.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
        if (willChangeTimerRef.current !== null) {
          window.clearTimeout(willChangeTimerRef.current);
        }
        willChangeTimerRef.current = window.setTimeout(() => {
          willChangeTimerRef.current = null;
          if (canvasWrapperRef.current) {
            canvasWrapperRef.current.style.willChange = "auto";
          }
        }, 160);
      }
      if (syncZoomImmediate) {
        setZoomPct(Math.round(scale * 100));
      } else {
        if (zoomLabelTimerRef.current !== null) {
          window.clearTimeout(zoomLabelTimerRef.current);
        }
        zoomLabelTimerRef.current = window.setTimeout(() => {
          zoomLabelTimerRef.current = null;
          setZoomPct(Math.round(transformRef.current.scale * 100));
        }, 100);
      }
    }, []);

    const scheduleStageTransform = useCallback(
      (syncZoomImmediate = false) => {
        if (rafIdRef.current !== null) return;
        rafIdRef.current = window.requestAnimationFrame(() => {
          rafIdRef.current = null;
          applyStageTransform(syncZoomImmediate);
        });
      },
      [applyStageTransform],
    );

    const zoomAroundPoint = useCallback(
      (nextScaleRaw: number, anchorX: number, anchorY: number, immediate = false) => {
        const prev = transformRef.current;
        const nextScale = Math.min(2, Math.max(0.15, nextScaleRaw));
        const ratio = nextScale / prev.scale;
        transformRef.current = {
          x: anchorX - (anchorX - prev.x) * ratio,
          y: anchorY - (anchorY - prev.y) * ratio,
          scale: nextScale,
        };
        if (immediate) {
          applyStageTransform(true);
        } else {
          scheduleStageTransform(false);
        }
      },
      [applyStageTransform, scheduleStageTransform],
    );

    const fitCanvasToStage = useCallback(
      (targetViewport: PrototypeViewportId = viewport) => {
        const contentW =
          targetViewport === "all" ? 1440 + 768 + 390 + 96 : VIEWPORT_WIDTHS[targetViewport];
        const availableW = Math.max(240, stageSize.width - 64);
        const fitScale = Math.min(1, Math.max(0.18, availableW / contentW));
        const scaledW = contentW * fitScale;
        const nextX = Math.max(24, Math.round((stageSize.width - scaledW) / 2));
        transformRef.current = { x: nextX, y: 24, scale: fitScale };
        applyStageTransform(true);
      },
      [applyStageTransform, stageSize.width, viewport],
    );

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- center and fit the infinite canvas once stage dimensions are measured
    useEffect(() => {
      if (hasInitializedFitRef.current || stageSize.width <= 0 || loading) return;
      hasInitializedFitRef.current = true;
      fitCanvasToStage(viewport);
    }, [fitCanvasToStage, loading, stageSize.width, viewport]);

    useEffect(() => {
      return () => {
        if (rafIdRef.current !== null) window.cancelAnimationFrame(rafIdRef.current);
        if (zoomLabelTimerRef.current !== null) window.clearTimeout(zoomLabelTimerRef.current);
        if (willChangeTimerRef.current !== null) window.clearTimeout(willChangeTimerRef.current);
        if (mirrorSyncTimerRef.current !== null) window.clearTimeout(mirrorSyncTimerRef.current);
      };
    }, []);

    const handleNativeWheel = useEffectEvent((event: WheelEvent, fromIframe = false) => {
      event.preventDefault();
      const stage = stageRef.current;
      if (!stage) return;
      if (event.ctrlKey || event.metaKey) {
        const stageRect = stage.getBoundingClientRect();
        let cursorX = event.clientX - stageRect.left;
        let cursorY = event.clientY - stageRect.top;
        if (fromIframe && iframeRef.current) {
          const frameRect = iframeRef.current.getBoundingClientRect();
          cursorX = frameRect.left - stageRect.left + event.clientX * transformRef.current.scale;
          cursorY = frameRect.top - stageRect.top + event.clientY * transformRef.current.scale;
        }
        const factor = Math.exp(-event.deltaY * 0.0025);
        zoomAroundPoint(transformRef.current.scale * factor, cursorX, cursorY, false);
      } else {
        const prev = transformRef.current;
        transformRef.current = {
          ...prev,
          x: prev.x - event.deltaX,
          y: prev.y - event.deltaY,
        };
        scheduleStageTransform(false);
      }
    });

    useEffect(() => {
      const node = stageRef.current;
      if (!node) return;
      const listener = (event: WheelEvent) => handleNativeWheel(event, false);
      node.addEventListener("wheel", listener, { passive: false });
      return () => node.removeEventListener("wheel", listener);
    }, []);

    const handleShortcutKeyDown = useEffectEvent((event: KeyboardEvent, doc: Document) => {
      const active = doc.activeElement as HTMLElement | null;
      const isEditing = Boolean(
        active &&
        (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable),
      );
      if (event.code === "Space" && !event.repeat && !isEditing) {
        event.preventDefault();
        setSpacePressed(true);
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && !isEditing) {
        if (
          selectedSelectorRef.current &&
          selectedSelectorRef.current !== '[data-sandbox-artboard="true"]'
        ) {
          event.preventDefault();
          deleteSelectedElement();
        }
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z" && !isEditing) {
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
      }
    });

    useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => handleShortcutKeyDown(event, document);
      const onKeyUp = (event: KeyboardEvent) => {
        if (event.code === "Space") {
          setSpacePressed(false);
          panDragRef.current = null;
        }
      };
      const onBlur = () => {
        setSpacePressed(false);
        panDragRef.current = null;
      };
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        clearSelection: () => selectElementByRef(null),
        selectLayer: (selector) => selectElementByRef(selector),
        applyCss: (css) => {
          const ctx = getDesignRoot();
          const selector = selectedSelectorRef.current;
          if (!ctx || !selector) return;
          const target = resolveTargetInRoot(ctx.root, selector);
          if (!target) return;
          const prevHtml = htmlRef.current;
          for (const [prop, val] of Object.entries(css)) {
            target.style.setProperty(
              prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`),
              val,
            );
          }
          const nextHtml = serializeIframeDocument(ctx.doc);
          commitHtmlMutation(nextHtml, prevHtml, gt`Update prototype style`);
        },
        applyText: (nextText) => {
          const ctx = getDesignRoot();
          const selector = selectedSelectorRef.current;
          if (!ctx || !selector) return;
          const target = resolveTargetInRoot(ctx.root, selector);
          if (!target) return;
          const prevHtml = htmlRef.current;
          target.textContent = nextText;
          const nextHtml = serializeIframeDocument(ctx.doc);
          emitLayersChange(collectLayers(ctx.root));
          commitHtmlMutation(nextHtml, prevHtml, gt`Edit prototype text`);
        },
        reorderLayer: (direction) => {
          const ctx = getDesignRoot();
          const selector = selectedSelectorRef.current;
          if (!ctx || !selector || selector === '[data-sandbox-artboard="true"]') return;
          const target = resolveTargetInRoot(ctx.root, selector);
          const parent = target?.parentElement;
          if (!target || !parent) return;
          const prevHtml = htmlRef.current;
          if (direction === "up" && target.previousElementSibling) {
            parent.insertBefore(target, target.previousElementSibling);
          } else if (direction === "down" && target.nextElementSibling) {
            parent.insertBefore(target.nextElementSibling, target);
          } else {
            return;
          }
          const nextSelector = buildSelectorForElement(ctx.root, target);
          selectedSelectorRef.current = nextSelector;
          const nextHtml = serializeIframeDocument(ctx.doc);
          emitLayersChange(collectLayers(ctx.root));
          selectElementByRef(nextSelector);
          commitHtmlMutation(nextHtml, prevHtml, gt`Reorder prototype block`);
        },
        performLayerAction: (selector, action) => {
          const ctx = getDesignRoot();
          if (!ctx) return;
          const target = resolveTargetInRoot(ctx.root, selector);
          if (!target) return;
          const prevHtml = htmlRef.current;
          if (action === "delete") {
            target.remove();
            selectedSelectorRef.current = null;
            emitSelectionChange(null);
          } else if (action === "duplicate") {
            const clone = target.cloneNode(true) as HTMLElement;
            clone.removeAttribute("data-sandbox-proto-selected");
            clone.removeAttribute("data-sandbox-proto-hover");
            target.after(clone);
          } else if (action === "hide") {
            const isHidden = target.getAttribute("data-sandbox-hidden") === "true";
            if (isHidden) target.removeAttribute("data-sandbox-hidden");
            else target.setAttribute("data-sandbox-hidden", "true");
          } else if (action === "lock") {
            const isLocked = target.getAttribute("data-sandbox-locked") === "true";
            if (isLocked) target.removeAttribute("data-sandbox-locked");
            else target.setAttribute("data-sandbox-locked", "true");
          }
          const nextHtml = serializeIframeDocument(ctx.doc);
          emitLayersChange(collectLayers(ctx.root));
          commitHtmlMutation(nextHtml, prevHtml, gt`Layer action`);
        },
        insertBlock: (kind, _promptHint, options) => {
          const ctx = getDesignRoot();
          if (!ctx) return;
          const prevHtml = htmlRef.current;
          ctx.root.insertAdjacentHTML("beforeend", buildInsertMarkup(kind, options));
          const nextHtml = serializeIframeDocument(ctx.doc);
          emitLayersChange(collectLayers(ctx.root));
          commitHtmlMutation(nextHtml, prevHtml, gt`Insert ${kind} block`);
        },
        reloadIfChanged: (nextHtml) => {
          const cleaned = stripRuntimeArtifacts(nextHtml);
          if (cleaned === htmlRef.current) return;
          htmlRef.current = cleaned;
          setIframeSrcDoc(cleaned);
          setMirrorSrcDoc(cleaned);
        },
        fitCanvas: () => fitCanvasToStage(viewport),
        undo: handleUndo,
        redo: handleRedo,
        getHtml: () => htmlRef.current,
      }),
      [
        commitHtmlMutation,
        fitCanvasToStage,
        getDesignRoot,
        gt,
        handleRedo,
        handleUndo,
        selectElementByRef,
        viewport,
      ],
    );

    const handleIframeLoad = useCallback(() => {
      const ctx = getDesignRoot();
      if (!ctx) return;
      const { doc, win, root } = ctx;
      emitLayersChange(collectLayers(root));

      if (!doc.querySelector("style[data-sandbox-proto-overlay]")) {
        const style = doc.createElement("style");
        style.setAttribute("data-sandbox-proto-overlay", "true");
        style.textContent = `[data-sandbox-proto-hover="true"]{outline:1px dashed rgba(99,102,241,0.7) !important;outline-offset:1px;}[data-sandbox-proto-selected="true"]{outline:2px solid #6366f1 !important;outline-offset:2px;}`;
        doc.head.appendChild(style);
      }

      if (selectedSelectorRef.current) {
        selectElementByRef(selectedSelectorRef.current);
      }

      win.addEventListener("wheel", (event) => handleNativeWheel(event, true), { passive: false });
      win.addEventListener("keydown", (event) => handleShortcutKeyDown(event, doc));
      win.addEventListener("keyup", (event) => {
        if (event.code === "Space") {
          setSpacePressed(false);
          panDragRef.current = null;
        }
      });

      let hoveredEl: HTMLElement | null = null;
      doc.addEventListener("mouseover", (event) => {
        const target = event.target as HTMLElement | null;
        if (hoveredEl && hoveredEl !== target) {
          hoveredEl.removeAttribute("data-sandbox-proto-hover");
        }
        if (target && target !== root && target !== doc.body && target !== doc.documentElement) {
          target.setAttribute("data-sandbox-proto-hover", "true");
          hoveredEl = target;
        } else {
          hoveredEl = null;
        }
      });
      doc.addEventListener("mouseout", () => {
        if (hoveredEl) {
          hoveredEl.removeAttribute("data-sandbox-proto-hover");
          hoveredEl = null;
        }
      });

      doc.addEventListener("click", (event) => {
        const target = event.target as HTMLElement | null;
        if (!target || target === doc.documentElement) {
          selectElementByRef(null);
          return;
        }
        if (target.tagName.toLowerCase() === "a") {
          event.preventDefault();
        }
        const selector =
          target === root || target === doc.body
            ? '[data-sandbox-artboard="true"]'
            : buildSelectorForElement(root, target);
        selectElementByRef(selector);
      });

      doc.addEventListener("dblclick", (event) => {
        const target = event.target as HTMLElement | null;
        if (!target || target === root || target === doc.body) return;
        if (target.getAttribute("data-sandbox-locked") === "true") return;
        const prevHtml = serializeIframeDocument(doc);
        const originalText = target.textContent ?? "";
        target.setAttribute("contenteditable", "true");
        target.focus();

        const cleanup = () => {
          target.removeAttribute("contenteditable");
          target.removeEventListener("blur", finishEdit);
          target.removeEventListener("keydown", onEditKeyDown);
        };

        const finishEdit = () => {
          cleanup();
          const nextHtml = serializeIframeDocument(doc);
          if (nextHtml !== prevHtml) {
            emitLayersChange(collectLayers(root));
            if (selectedSelectorRef.current) {
              selectElementByRef(selectedSelectorRef.current);
            }
            commitHtmlMutation(nextHtml, prevHtml, gt`Edit prototype text`);
          }
        };

        const onEditKeyDown = (keyEvent: KeyboardEvent) => {
          if (keyEvent.key === "Escape") {
            keyEvent.preventDefault();
            target.textContent = originalText;
            cleanup();
          } else if (
            keyEvent.key === "Enter" &&
            !keyEvent.shiftKey &&
            SINGLE_LINE_TAGS.has(target.tagName.toLowerCase())
          ) {
            keyEvent.preventDefault();
            target.blur();
          }
        };

        target.addEventListener("blur", finishEdit);
        target.addEventListener("keydown", onEditKeyDown);
      });
    }, [commitHtmlMutation, getDesignRoot, gt, selectElementByRef]);

    const totalContentWidth = useMemo(() => {
      if (viewport === "all") {
        return 1440 + 768 + 390 + 96;
      }
      return VIEWPORT_WIDTHS[viewport];
    }, [viewport]);

    const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
      const isBackground = event.target === event.currentTarget;
      if (!spacePressed && event.button !== 1 && !isBackground) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      panDragRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        originX: transformRef.current.x,
        originY: transformRef.current.y,
      };
    };

    const handleStagePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
      const drag = panDragRef.current;
      if (!drag) return;
      transformRef.current = {
        ...transformRef.current,
        x: drag.originX + (event.clientX - drag.startX),
        y: drag.originY + (event.clientY - drag.startY),
      };
      scheduleStageTransform(false);
    };

    const handleStagePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
      if (!panDragRef.current) return;
      panDragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    };

    const handleSwitchViewport = (nextViewport: PrototypeViewportId) => {
      const crossingAllBoundary = (viewport === "all") !== (nextViewport === "all");
      if (crossingAllBoundary && htmlRef.current) {
        setIframeSrcDoc(htmlRef.current);
        setMirrorSrcDoc(htmlRef.current);
      }
      setViewport(nextViewport);
      fitCanvasToStage(nextViewport);
    };

    const frameHeight = Math.max(artboard.height, 720);

    return (
      <div className="flex h-full min-h-0 flex-col bg-background">
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-sidebar/70 px-3 text-xs">
          <div className="flex items-center gap-1 rounded-md border border-border/60 bg-muted/40 p-0.5">
            {(
              [
                { id: "desktop", label: gt`Desktop`, icon: MonitorIcon },
                { id: "tablet", label: gt`Tablet`, icon: TabletIcon },
                { id: "mobile", label: gt`Mobile`, icon: SmartphoneIcon },
                { id: "all", label: gt`All Devices`, icon: LayersIcon },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSwitchViewport(item.id)}
                  className={cn(
                    "inline-flex h-6 items-center gap-1 rounded px-2 text-2xs font-medium transition-colors",
                    viewport === item.id
                      ? "bg-background text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-3" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-md border border-border/60 bg-muted/40 p-0.5 text-2xs">
              <button
                type="button"
                aria-label={gt`Zoom out`}
                onClick={() =>
                  zoomAroundPoint(
                    +(transformRef.current.scale - 0.15).toFixed(2),
                    stageSize.width / 2,
                    stageSize.height / 2,
                    true,
                  )
                }
                className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              >
                <MinusIcon className="size-3" />
              </button>
              <button
                type="button"
                onClick={() => fitCanvasToStage(viewport)}
                title={gt`Reset view to fit`}
                className="inline-flex h-5 items-center gap-1 rounded px-1.5 font-mono text-foreground hover:bg-background"
              >
                <span>{zoomPct}%</span>
                <RotateCcwIcon className="size-2.5 text-muted-foreground" />
              </button>
              <button
                type="button"
                aria-label={gt`Zoom in`}
                onClick={() =>
                  zoomAroundPoint(
                    +(transformRef.current.scale + 0.15).toFixed(2),
                    stageSize.width / 2,
                    stageSize.height / 2,
                    true,
                  )
                }
                className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
              >
                <PlusIcon className="size-3" />
              </button>
            </div>

            <div className="flex items-center gap-0.5">
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={historyCounts.past === 0}
                onClick={handleUndo}
                aria-label={gt`Undo`}
              >
                <Undo2Icon className="size-3.5" />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={historyCounts.future === 0}
                onClick={handleRedo}
                aria-label={gt`Redo`}
              >
                <Redo2Icon className="size-3.5" />
              </Button>
            </div>

            {onSendToBuild ? (
              <Button
                size="xs"
                variant="default"
                onClick={() => onSendToBuild(htmlRef.current, artboard)}
              >
                <HammerIcon className="size-3" />
                <span>
                  <T>Send to Build</T>
                </span>
              </Button>
            ) : null}
          </div>
        </div>

        <div
          ref={stageRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          className={cn(
            "relative min-h-0 flex-1 overflow-hidden select-none",
            spacePressed ? "cursor-grab active:cursor-grabbing" : "cursor-default",
          )}
          style={{
            backgroundImage:
              "radial-gradient(circle, color-mix(in oklab, var(--border) 45%, transparent) 1px, transparent 1px)",
            backgroundSize: "18px 18px",
          }}
        >
          {loading ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              <T>Loading prototype…</T>
            </div>
          ) : (
            <div
              ref={canvasWrapperRef}
              className="absolute top-0 left-0 origin-top-left"
              style={{
                width: totalContentWidth,
              }}
            >
              {viewport === "all" ? (
                <div className="flex items-start gap-12">
                  {ALL_DEVICE_FRAMES.map((frame, index) => (
                    <div key={frame.id} className="flex flex-col gap-2">
                      <div className="flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
                        <span>{frame.label}</span>
                        {index === 0 ? (
                          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-3xs font-semibold text-primary">
                            <T>Interactive</T>
                          </span>
                        ) : null}
                      </div>
                      <div
                        className="overflow-hidden rounded-lg border border-border/80 bg-white shadow-md"
                        style={{ width: frame.width, height: frameHeight }}
                      >
                        <iframe
                          ref={index === 0 ? iframeRef : undefined}
                          title={`${artboard.title} (${frame.id})`}
                          srcDoc={index === 0 ? iframeSrcDoc : mirrorSrcDoc}
                          sandbox="allow-same-origin"
                          onLoad={index === 0 ? handleIframeLoad : undefined}
                          className={cn(
                            "h-full w-full border-0 bg-white",
                            (spacePressed || index > 0) && "pointer-events-none",
                          )}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <div className="px-1 text-xs font-medium text-muted-foreground">
                    {artboard.title} · {VIEWPORT_WIDTHS[viewport]}px
                  </div>
                  <div
                    className="overflow-hidden rounded-lg border border-border/80 bg-white shadow-md"
                    style={{
                      width: VIEWPORT_WIDTHS[viewport],
                      height: frameHeight,
                    }}
                  >
                    <iframe
                      ref={iframeRef}
                      title={artboard.title}
                      srcDoc={iframeSrcDoc}
                      sandbox="allow-same-origin"
                      onLoad={handleIframeLoad}
                      className={cn(
                        "h-full w-full border-0 bg-white",
                        spacePressed && "pointer-events-none",
                      )}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  },
);
