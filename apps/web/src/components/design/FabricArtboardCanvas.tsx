import {
  ActiveSelection,
  Canvas,
  Circle,
  Control,
  FabricImage,
  FabricObject,
  Group,
  Line,
  Point,
  Rect,
  Shadow,
  Textbox,
  filters,
  type TPointerEventInfo,
} from "fabric";
import {
  forwardRef,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useRef,
  useState,
  type DragEvent,
} from "react";
import {
  registerDesignArtboardAiContextProvider,
  type DesignAlignDirection,
  type DesignArtboardAiContext,
  type DesignArtboardSummary,
  type DesignElementComputedStyles,
  type DesignLayerActionKind,
  type DesignLayerKind,
  type DesignLayerNode,
  type DesignSelectedElement,
} from "@sandbox/design/react/designWorkspaceStore";
import type { DesignCanvasToolId, DesignShapeVariant } from "./DesignToolRail";
import { msg, T, useGT } from "gt-react";
import { m } from "~/i18n/messages";
import { observeResize } from "~/lib/observeResize";

const FABRIC_STATE_SCRIPT_RE =
  /<script\b[^>]*type=["']application\/json["'][^>]*data-sandbox-fabric-state[^>]*>([\s\S]*?)<\/script>/i;

const ARTBOARD_BG_SELECTOR = '[data-sandbox-artboard="true"]';
const CUSTOM_SERIALIZE_PROPS = [
  "sandboxId",
  "sandboxName",
  "sandboxLocked",
  "sandboxCornerRadius",
] as const;

interface SandboxFabricMeta {
  sandboxId?: string;
  sandboxName?: string;
  sandboxLocked?: boolean;
  sandboxCornerRadius?: number;
}

type SandboxFabricObject = FabricObject & SandboxFabricMeta;
type SandboxFabricImage = FabricImage & SandboxFabricMeta;

export interface FabricArtboardHandle {
  readonly insertText: (initialText?: string) => void;
  readonly insertShape: (variant?: DesignShapeVariant) => void;
  readonly insertImage: (
    imageSrc: string,
    dropPoint?: { readonly x: number; readonly y: number },
  ) => Promise<void>;
  readonly selectBackground: () => void;
  readonly selectLayer: (selector: string) => void;
  readonly clearSelection: () => void;
  readonly applyCss: (css: Record<string, string>) => void;
  readonly applyText: (nextText: string) => void;
  readonly replaceImage: (imageSrc: string, targetSelector?: string) => Promise<void>;
  readonly alignSelected: (direction: DesignAlignDirection) => void;
  readonly groupSelected: () => void;
  readonly ungroupSelected: () => void;
  readonly reorderLayer: (direction: "up" | "down") => void;
  readonly performLayerAction: (selector: string, action: DesignLayerActionKind) => void;
  readonly deleteSelected: () => void;
  readonly exportPng: () => string | null;
  readonly fitCanvas: () => void;
  readonly setZoomPreset: (preset: "fit" | "50" | "100" | "in" | "out") => void;
  readonly loadFromHtml: (html: string) => Promise<void>;
  readonly reloadIfChanged: (html: string) => Promise<boolean>;
  readonly getAiContext: () => DesignArtboardAiContext | null;
}

export interface FabricArtboardCanvasProps {
  readonly artboard: DesignArtboardSummary;
  readonly artboardUrl: string;
  readonly fetchCredentials: RequestCredentials;
  readonly fetchHeaders?: Record<string, string> | undefined;
  readonly activeTool: DesignCanvasToolId;
  readonly onSelectTool?: (tool: DesignCanvasToolId) => void;
  readonly onLayersChange: (layers: ReadonlyArray<DesignLayerNode>) => void;
  readonly onSelectionChange: (selected: DesignSelectedElement | null) => void;
  readonly onPersistHtml: (nextHtml: string, previousHtml: string, summary: string) => void;
}

function nextLayerId(): string {
  return `fb-${Math.random().toString(36).slice(2, 9)}`;
}

function resolveAccentColor(): string {
  if (typeof window === "undefined") return "#6366f1";
  const probe = document.createElement("span");
  probe.style.color = "var(--primary, #6366f1)";
  probe.style.display = "none";
  document.body.appendChild(probe);
  const resolved = window.getComputedStyle(probe).color;
  probe.remove();
  return resolved || "#6366f1";
}

function applySelectionTheme(obj: FabricObject, accent: string): void {
  obj.set({
    borderColor: accent,
    borderScaleFactor: 1,
    borderOpacityWhenMoving: 0.35,
    cornerColor: "#ffffff",
    cornerStrokeColor: accent,
    cornerStyle: "rect",
    cornerSize: 6,
    touchCornerSize: 16,
    transparentCorners: false,
    padding: 0,
  });

  // Replace the default tall rotation antenna with a sleek, compact floating rotation dot
  const baseMtr = obj.controls.mtr;
  if (baseMtr) {
    obj.controls = {
      ...obj.controls,
      mtr: new Control({
        x: 0,
        y: -0.5,
        offsetY: -18,
        cursorStyleHandler: baseMtr.cursorStyleHandler,
        actionHandler: baseMtr.actionHandler,
        actionName: baseMtr.actionName,
        withConnection: false,
        render: (ctx, left, top, _styleOverride, fabricObject) => {
          ctx.save();
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = fabricObject.cornerStrokeColor || accent;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.arc(left, top, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        },
      }),
    };
  }

  // Show only applicable transform handles per element type
  if (obj instanceof Textbox) {
    obj.setControlsVisibility({
      tl: true,
      tr: true,
      bl: true,
      br: true,
      ml: true,
      mr: true,
      mt: false,
      mb: false,
      mtr: true,
    });
  } else if (obj instanceof Line) {
    obj.setControlsVisibility({
      tl: false,
      tr: false,
      bl: false,
      br: false,
      mt: false,
      mb: false,
      ml: true,
      mr: true,
      mtr: true,
    });
  } else if (obj instanceof Circle) {
    obj.setControlsVisibility({
      tl: true,
      tr: true,
      bl: true,
      br: true,
      ml: false,
      mr: false,
      mt: false,
      mb: false,
      mtr: false,
    });
  } else {
    obj.setControlsVisibility({
      tl: true,
      tr: true,
      bl: true,
      br: true,
      ml: true,
      mr: true,
      mt: true,
      mb: true,
      mtr: true,
    });
  }
}

function ensureObjectMeta(obj: SandboxFabricObject): string {
  if (!obj.sandboxId) {
    obj.sandboxId = nextLayerId();
  }
  if (!obj.sandboxName) {
    const type = obj.type ?? "object";
    if (type === "textbox" || type === "i-text" || type === "text") {
      obj.sandboxName = "Text";
    } else if (type === "image") {
      obj.sandboxName = "Image";
    } else if (type === "circle") {
      obj.sandboxName = "Circle";
    } else if (type === "line") {
      obj.sandboxName = "Line";
    } else if (type === "rect") {
      obj.sandboxName = "Rectangle";
    } else {
      obj.sandboxName = "Layer";
    }
  }
  return obj.sandboxId;
}

function layerKindForObject(obj: SandboxFabricObject): DesignLayerKind {
  const type = obj.type ?? "";
  if (type === "textbox" || type === "i-text" || type === "text") return "text";
  if (type === "image") return "image";
  if (type === "circle" || type === "line" || type === "rect" || type === "path") return "icon";
  return "container";
}

function tagForObject(obj: SandboxFabricObject): string {
  const type = obj.type ?? "";
  if (type === "textbox" || type === "i-text" || type === "text") return "p";
  if (type === "image") return "img";
  return "div";
}

function objectToLayerNode(obj: SandboxFabricObject): DesignLayerNode {
  const id = ensureObjectMeta(obj);
  const text = obj instanceof Textbox ? obj.text : undefined;
  const label = obj.sandboxName ?? "Layer";
  const displayName = text ? text.slice(0, 28) : label;
  return {
    id,
    tag: tagForObject(obj),
    label,
    displayName,
    kind: layerKindForObject(obj),
    selector: id,
    textPreview: text ? text.slice(0, 80) : null,
    locked: Boolean(obj.sandboxLocked),
    hidden: obj.visible === false,
  };
}

function applyImageCornerRadius(img: SandboxFabricImage, radius: number): void {
  const clamped = Math.max(0, Math.round(radius));
  img.sandboxCornerRadius = clamped;
  if (clamped <= 0) {
    delete img.clipPath;
    return;
  }
  const scaleX = Math.max(0.01, Math.abs(img.scaleX ?? 1));
  const scaleY = Math.max(0.01, Math.abs(img.scaleY ?? 1));
  img.clipPath = new Rect({
    left: 0,
    top: 0,
    width: img.width,
    height: img.height,
    rx: clamped / scaleX,
    ry: clamped / scaleY,
    originX: "center",
    originY: "center",
  });
}

function readImageFilterValues(img: FabricImage): {
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
} {
  let brightness = 0;
  let contrast = 0;
  let saturation = 0;
  let blur = 0;
  for (const f of img.filters ?? []) {
    if (f instanceof filters.Brightness) {
      brightness = Math.round((f.brightness ?? 0) * 100);
    } else if (f instanceof filters.Contrast) {
      contrast = Math.round((f.contrast ?? 0) * 100);
    } else if (f instanceof filters.Saturation) {
      saturation = Math.round((f.saturation ?? 0) * 100);
    } else if (f instanceof filters.Blur) {
      blur = Math.round((f.blur ?? 0) * 100);
    }
  }
  return { brightness, contrast, saturation, blur };
}

function updateImageFilter(
  img: FabricImage,
  kind: "brightness" | "contrast" | "saturation" | "blur",
  pct: number,
): void {
  const existing = [...(img.filters ?? [])].filter((f) => {
    if (kind === "brightness") return !(f instanceof filters.Brightness);
    if (kind === "contrast") return !(f instanceof filters.Contrast);
    if (kind === "saturation") return !(f instanceof filters.Saturation);
    return !(f instanceof filters.Blur);
  });
  if (pct !== 0) {
    if (kind === "brightness") {
      existing.push(new filters.Brightness({ brightness: Math.max(-1, Math.min(1, pct / 100)) }));
    } else if (kind === "contrast") {
      existing.push(new filters.Contrast({ contrast: Math.max(-1, Math.min(1, pct / 100)) }));
    } else if (kind === "saturation") {
      existing.push(new filters.Saturation({ saturation: Math.max(-1, Math.min(1, pct / 100)) }));
    } else {
      existing.push(new filters.Blur({ blur: Math.max(0, Math.min(1, pct / 100)) }));
    }
  }
  img.filters = existing;
  img.applyFilters();
}

function blendModeFromComposite(op: string | undefined): string {
  if (op === "multiply" || op === "screen" || op === "overlay") return op;
  return "normal";
}

function compositeFromBlendMode(mode: string): GlobalCompositeOperation {
  if (mode === "multiply" || mode === "screen" || mode === "overlay") return mode;
  return "source-over";
}

function strokeStyleFromDashArray(
  dash: number[] | null | undefined,
): "solid" | "dashed" | "dotted" {
  if (!dash || dash.length === 0) return "solid";
  const first = dash[0] ?? 0;
  return first <= 4 ? "dotted" : "dashed";
}

function dashArrayFromStrokeStyle(style: string): number[] | null {
  if (style === "dashed") return [10, 6];
  if (style === "dotted") return [2, 4];
  return null;
}

function objectToSelectedElement(obj: SandboxFabricObject): DesignSelectedElement {
  if (obj instanceof ActiveSelection) {
    const items = obj.getObjects();
    const width = Math.round(obj.getScaledWidth());
    const height = Math.round(obj.getScaledHeight());
    const multiLabel = `${items.length} ${m(msg("Layers"))}`;
    return {
      source: null,
      label: multiLabel,
      displayName: multiLabel,
      tagName: "div",
      selector: "__multi__",
      isMultiSelect: true,
      selectedCount: items.length,
      computedStyles: {
        width: `${width}px`,
        height: `${height}px`,
        translateX: Math.round(obj.left ?? 0),
        translateY: Math.round(obj.top ?? 0),
        rotate: Math.round(obj.angle ?? 0),
        opacity: String(obj.opacity ?? 1),
        mixBlendMode: blendModeFromComposite(obj.globalCompositeOperation),
      },
      breadcrumb: ["Artboard", multiLabel],
    };
  }
  const id = ensureObjectMeta(obj);
  const isText = obj instanceof Textbox;
  const isImage = obj instanceof FabricImage;
  const isLine = obj instanceof Line;
  const isGroup = obj instanceof Group;
  const width = Math.round(obj.getScaledWidth());
  const height = Math.round(obj.getScaledHeight());
  const fillStr = typeof obj.fill === "string" ? obj.fill : undefined;
  const strokeStr = typeof obj.stroke === "string" ? obj.stroke : undefined;
  const imgFilters = isImage ? readImageFilterValues(obj) : null;
  const imgMeta = isImage ? (obj as SandboxFabricImage) : null;
  const imageRadius =
    imgMeta && typeof imgMeta.sandboxCornerRadius === "number"
      ? imgMeta.sandboxCornerRadius
      : undefined;
  const styles: DesignElementComputedStyles = {
    ...(isText && typeof obj.fontFamily === "string" && obj.fontFamily
      ? { fontFamily: obj.fontFamily }
      : {}),
    ...(isText && typeof obj.fontSize === "number"
      ? { fontSize: `${Math.round(obj.fontSize)}px` }
      : {}),
    ...(isText && obj.fontWeight !== undefined ? { fontWeight: String(obj.fontWeight) } : {}),
    ...(isText && typeof obj.textAlign === "string" ? { textAlign: obj.textAlign } : {}),
    ...(isText && typeof obj.lineHeight === "number" ? { lineHeight: String(obj.lineHeight) } : {}),
    ...(isText && typeof obj.charSpacing === "number"
      ? { letterSpacing: `${Number((obj.charSpacing / 1000).toFixed(3))}em` }
      : {}),
    ...(isText && fillStr ? { color: fillStr } : {}),
    ...(isText && typeof obj.textBackgroundColor === "string" && obj.textBackgroundColor
      ? { backgroundColor: obj.textBackgroundColor }
      : {}),
    ...(isLine && strokeStr ? { backgroundColor: strokeStr } : {}),
    ...(!isText && !isLine && fillStr ? { backgroundColor: fillStr } : {}),
    ...(strokeStr ? { borderColor: strokeStr } : {}),
    ...(typeof obj.strokeWidth === "number" && obj.strokeWidth > 0
      ? { borderWidth: `${Math.round(obj.strokeWidth)}px` }
      : {}),
    borderStyle: strokeStyleFromDashArray(obj.strokeDashArray),
    mixBlendMode: blendModeFromComposite(obj.globalCompositeOperation),
    ...(obj instanceof Rect && typeof obj.rx === "number"
      ? { borderRadius: `${Math.round(obj.rx)}px` }
      : imageRadius !== undefined
        ? { borderRadius: `${Math.round(imageRadius)}px` }
        : {}),
    ...(typeof obj.opacity === "number" ? { opacity: String(obj.opacity) } : {}),
    ...(obj.shadow instanceof Shadow
      ? {
          boxShadow: `${Math.round(obj.shadow.offsetX)}px ${Math.round(obj.shadow.offsetY)}px ${Math.round(obj.shadow.blur)}px ${obj.shadow.color}`,
        }
      : {}),
    ...(imgFilters
      ? {
          filterBrightness: imgFilters.brightness,
          filterContrast: imgFilters.contrast,
          filterSaturation: imgFilters.saturation,
          filterBlur: imgFilters.blur,
        }
      : {}),
    flipX: Boolean(obj.flipX),
    flipY: Boolean(obj.flipY),
    width: `${width}px`,
    height: `${height}px`,
    translateX: Math.round(obj.left ?? 0),
    translateY: Math.round(obj.top ?? 0),
    rotate: Math.round(obj.angle ?? 0),
  };
  return {
    source: null,
    label: obj.sandboxName ?? m(msg("Layer")),
    displayName: isText && obj.text ? obj.text.slice(0, 32) : (obj.sandboxName ?? m(msg("Layer"))),
    tagName: tagForObject(obj),
    selector: id,
    textContent: isText ? obj.text : null,
    imageSrc: isImage ? obj.getSrc() : null,
    locked: Boolean(obj.sandboxLocked),
    hidden: obj.visible === false,
    isGroup,
    computedStyles: styles,
    breadcrumb: ["Artboard", obj.sandboxName ?? "Layer"],
  };
}

function backgroundToSelectedElement(
  artboard: DesignArtboardSummary,
  bgColor: string,
): DesignSelectedElement {
  return {
    source: null,
    label: m(msg("Artboard Background")),
    displayName: artboard.title,
    tagName: "div",
    selector: ARTBOARD_BG_SELECTOR,
    computedStyles: {
      backgroundColor: bgColor,
      width: `${artboard.width}px`,
      height: `${artboard.height}px`,
    },
    breadcrumb: ["Artboard"],
  };
}

function parseShadowCss(raw: string): Shadow | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "none") return null;
  const match = trimmed.match(
    /^(-?\d+(?:\.\d+)?)(?:px)?\s+(-?\d+(?:\.\d+)?)(?:px)?\s+(\d+(?:\.\d+)?)(?:px)?\s+(.+)$/,
  );
  if (!match) {
    return new Shadow({ color: "rgba(0,0,0,0.18)", blur: 12, offsetX: 0, offsetY: 4 });
  }
  return new Shadow({
    offsetX: Number.parseFloat(match[1] ?? "0") || 0,
    offsetY: Number.parseFloat(match[2] ?? "0") || 0,
    blur: Number.parseFloat(match[3] ?? "0") || 0,
    color: (match[4] ?? "rgba(0,0,0,0.18)").trim(),
  });
}

function extractFabricStateFromHtml(html: string): Record<string, unknown> | null {
  const match = html.match(FABRIC_STATE_SCRIPT_RE);
  if (!match?.[1]) return null;
  try {
    const parsed = JSON.parse(match[1]) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function extractInitialImageSrcFromHtml(html: string): string | null {
  const match = html.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i);
  return match?.[1] ?? null;
}

function embedFabricStateInHtml(
  baseHtml: string,
  artboard: DesignArtboardSummary,
  serialized: Record<string, unknown>,
  bgColor: string,
): string {
  const safeJson = JSON.stringify(serialized).replace(/<\/script/gi, "<\\/script");
  const scriptTag = `<script type="application/json" data-sandbox-fabric-state>${safeJson}</script>`;
  if (baseHtml) {
    let updated = baseHtml
      .replace(/data-artboard-width=["']\d+["']/i, `data-artboard-width="${artboard.width}"`)
      .replace(/data-artboard-height=["']\d+["']/i, `data-artboard-height="${artboard.height}"`)
      .replace(
        /(<(?:main|div)\b[^>]*data-sandbox-artboard="true"[^>]*\bstyle=")([^"]*)(")/i,
        (_m, prefix: string, styleBody: string, suffix: string) => {
          const nextStyle = styleBody
            .replace(/\bwidth:\s*\d+(?:\.\d+)?px\s*;?/i, `width:${artboard.width}px;`)
            .replace(/\bheight:\s*\d+(?:\.\d+)?px\s*;?/i, `height:${artboard.height}px;`);
          return `${prefix}${nextStyle}${suffix}`;
        },
      );
    if (FABRIC_STATE_SCRIPT_RE.test(updated)) {
      return updated.replace(FABRIC_STATE_SCRIPT_RE, scriptTag);
    }
    if (/<\/body>/i.test(updated)) {
      return updated.replace(/<\/body>/i, `${scriptTag}\n</body>`);
    }
  }
  return `<!doctype html>
<html lang="en" data-artboard-width="${artboard.width}" data-artboard-height="${artboard.height}">
<head>
  <meta charset="utf-8" />
  <title>${artboard.title.replace(/</g, "&lt;")}</title>
</head>
<body style="margin:0;background:${bgColor};">
  <div data-sandbox-artboard="true" style="position:relative;width:${artboard.width}px;height:${artboard.height}px;background:${bgColor};overflow:hidden;"></div>
  ${scriptTag}
</body>
</html>`;
}

export const FabricArtboardCanvas = forwardRef<FabricArtboardHandle, FabricArtboardCanvasProps>(
  function FabricArtboardCanvas(
    {
      artboard,
      artboardUrl,
      fetchCredentials,
      fetchHeaders,
      activeTool,
      onSelectTool,
      onLayersChange,
      onSelectionChange,
      onPersistHtml,
    },
    ref,
  ) {
    const gt = useGT();
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasElRef = useRef<HTMLCanvasElement | null>(null);
    const fabricRef = useRef<Canvas | null>(null);
    const baseHtmlRef = useRef<string>("");
    const accentRef = useRef<string>("#6366f1");
    const isPanningRef = useRef(false);
    const spacePanRef = useRef(false);
    const activeToolRef = useRef<DesignCanvasToolId>(activeTool);
    activeToolRef.current = activeTool;
    const lastPanPointRef = useRef<{ x: number; y: number } | null>(null);
    const suppressPersistRef = useRef(false);
    const selectedBgRef = useRef(false);
    const isExportingRef = useRef(false);
    const hoveredObjRef = useRef<SandboxFabricObject | null>(null);
    const artboardSizeRef = useRef({ width: artboard.width, height: artboard.height });
    const loadedArtboardIdRef = useRef<string | null>(null);
    const snapGuidesRef = useRef<{ vertical: number[]; horizontal: number[] }>({
      vertical: [],
      horizontal: [],
    });
    const [zoomPct, setZoomPct] = useState(100);
    const [isDragOver, setIsDragOver] = useState(false);

    const syncLayers = useEffectEvent(() => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const objects = canvas.getObjects() as SandboxFabricObject[];
      // Top-most layer first in sidebar
      const nodes = [...objects].reverse().map(objectToLayerNode);
      onLayersChange(nodes);
    });

    const syncSelection = useEffectEvent(() => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject() as SandboxFabricObject | undefined;
      if (!active) {
        if (selectedBgRef.current) {
          const bg =
            typeof canvas.backgroundColor === "string" && canvas.backgroundColor
              ? canvas.backgroundColor
              : "#ffffff";
          onSelectionChange(backgroundToSelectedElement(artboard, bg));
        } else {
          onSelectionChange(null);
        }
        return;
      }
      selectedBgRef.current = false;
      onSelectionChange(objectToSelectedElement(active));
    });

    const persistCanvas = useEffectEvent((summary: string) => {
      if (suppressPersistRef.current) return;
      const canvas = fabricRef.current;
      if (!canvas) return;
      const previousHtml = baseHtmlRef.current;
      const bg =
        typeof canvas.backgroundColor === "string" && canvas.backgroundColor
          ? canvas.backgroundColor
          : "#ffffff";
      const serialized = canvas.toObject([...CUSTOM_SERIALIZE_PROPS]) as Record<string, unknown>;
      const nextHtml = embedFabricStateInHtml(previousHtml, artboard, serialized, bg);
      if (nextHtml === previousHtml) return;
      baseHtmlRef.current = nextHtml;
      onPersistHtml(nextHtml, previousHtml, summary);
    });

    const fitCanvasToContainer = useEffectEvent(() => {
      const canvas = fabricRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;
      const cw = Math.max(1, container.clientWidth);
      const ch = Math.max(1, container.clientHeight);
      const { width: abW, height: abH } = artboardSizeRef.current;
      canvas.setDimensions({ width: cw, height: ch });
      canvas.calcOffset();
      const padding = Math.max(16, Math.min(28, Math.round(Math.min(cw, ch) * 0.04)));
      const availW = Math.max(80, cw - padding * 2);
      const availH = Math.max(80, ch - padding * 2);
      const zoom = Math.max(0.05, Math.min(availW / abW, availH / abH, 2));
      const tx = Math.round((cw - abW * zoom) / 2);
      const ty = Math.round((ch - abH * zoom) / 2);
      canvas.setViewportTransform([zoom, 0, 0, zoom, tx, ty]);
      canvas.requestRenderAll();
      setZoomPct(Math.round(zoom * 100));
    });

    const createArtboardClipPath = (width: number, height: number) =>
      new Rect({
        left: 0,
        top: 0,
        width,
        height,
        originX: "left",
        originY: "top",
      });

    const loadHtmlIntoCanvas = useEffectEvent(async (html: string) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      suppressPersistRef.current = true;
      baseHtmlRef.current = html;
      try {
        const state = extractFabricStateFromHtml(html);
        canvas.clear();
        canvas.backgroundColor = "#ffffff";
        if (state) {
          await canvas.loadFromJSON(state);
          if (!canvas.backgroundColor || typeof canvas.backgroundColor !== "string") {
            canvas.backgroundColor = "#ffffff";
          }
          for (const rawObj of canvas.getObjects()) {
            const obj = rawObj as SandboxFabricObject;
            ensureObjectMeta(obj);
            applySelectionTheme(obj, accentRef.current);
            if (rawObj instanceof FabricImage) {
              const imgObj = rawObj as SandboxFabricImage;
              if (imgObj.filters && imgObj.filters.length > 0) {
                imgObj.applyFilters();
              }
              if (
                typeof imgObj.sandboxCornerRadius === "number" &&
                imgObj.sandboxCornerRadius > 0
              ) {
                applyImageCornerRadius(imgObj, imgObj.sandboxCornerRadius);
              }
            }
            if (obj.sandboxLocked) {
              obj.set({
                lockMovementX: true,
                lockMovementY: true,
                lockRotation: true,
                lockScalingX: true,
                lockScalingY: true,
                hasControls: false,
              });
            }
          }
        } else {
          const initialImg = extractInitialImageSrcFromHtml(html);
          if (initialImg) {
            try {
              const img = (await FabricImage.fromURL(initialImg, {
                crossOrigin: "anonymous",
              })) as SandboxFabricObject & FabricImage;
              const scale = Math.min(
                artboard.width / Math.max(1, img.width),
                artboard.height / Math.max(1, img.height),
              );
              img.set({
                left: (artboard.width - img.width * scale) / 2,
                top: (artboard.height - img.height * scale) / 2,
                originX: "left",
                originY: "top",
                scaleX: scale,
                scaleY: scale,
              });
              img.sandboxId = nextLayerId();
              img.sandboxName = "Image";
              applySelectionTheme(img, accentRef.current);
              canvas.add(img);
            } catch {
              // ignore broken initial image
            }
          }
        }
        // Always enforce artboard-aligned clipPath after loadFromJSON so old/resized states stay centered.
        artboardSizeRef.current = { width: artboard.width, height: artboard.height };
        loadedArtboardIdRef.current = artboard.id;
        canvas.clipPath = createArtboardClipPath(artboard.width, artboard.height);
        fitCanvasToContainer();
        syncLayers();
        syncSelection();
      } finally {
        suppressPersistRef.current = false;
      }
    });

    const findObjectById = (selector: string): SandboxFabricObject | null => {
      const canvas = fabricRef.current;
      if (!canvas) return null;
      const objects = canvas.getObjects() as SandboxFabricObject[];
      return objects.find((o) => o.sandboxId === selector) ?? null;
    };

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- initializes Fabric.js Canvas lifecycle and event listeners
    useEffect(() => {
      const canvasEl = canvasElRef.current;
      const container = containerRef.current;
      if (!canvasEl || !container) return;

      const accent = resolveAccentColor();
      accentRef.current = accent;

      const canvas = new Canvas(canvasEl, {
        width: Math.max(1, container.clientWidth),
        height: Math.max(1, container.clientHeight),
        backgroundColor: "#ffffff",
        preserveObjectStacking: true,
        selectionColor: "rgba(99, 102, 241, 0.08)",
        selectionBorderColor: accent,
        selectionLineWidth: 1,
      });
      fabricRef.current = canvas;

      artboardSizeRef.current = { width: artboard.width, height: artboard.height };
      canvas.clipPath = createArtboardClipPath(artboard.width, artboard.height);

      // Draw subtle artboard frame border and active snap guides on top of objects
      canvas.on("after:render", () => {
        if (isExportingRef.current) return;
        const ctx = canvas.getContext();
        const vpt = canvas.viewportTransform;
        if (!ctx || !vpt) return;
        const { width: abW, height: abH } = artboardSizeRef.current;
        const invScale = 1 / Math.max(0.1, vpt[0]);
        ctx.save();
        ctx.transform(vpt[0], vpt[1], vpt[2], vpt[3], vpt[4], vpt[5]);
        ctx.strokeStyle = "rgba(128, 128, 128, 0.35)";
        ctx.lineWidth = invScale;
        ctx.strokeRect(0, 0, abW, abH);

        // Subtle hover highlight on unselected layers
        const hovered = hoveredObjRef.current;
        if (hovered && hovered.visible !== false && canvas.getActiveObject() !== hovered) {
          const hW = hovered.getScaledWidth();
          const hH = hovered.getScaledHeight();
          const hOx = hovered.originX === "center" ? hW / 2 : hovered.originX === "right" ? hW : 0;
          const hOy = hovered.originY === "center" ? hH / 2 : hovered.originY === "bottom" ? hH : 0;
          ctx.save();
          ctx.globalAlpha = 0.55;
          ctx.strokeStyle = accentRef.current;
          ctx.lineWidth = invScale;
          ctx.strokeRect((hovered.left ?? 0) - hOx, (hovered.top ?? 0) - hOy, hW, hH);
          ctx.restore();
        }

        const guides = snapGuidesRef.current;
        if (guides.vertical.length > 0 || guides.horizontal.length > 0) {
          ctx.strokeStyle = accentRef.current;
          ctx.lineWidth = invScale;
          ctx.setLineDash([4 * invScale, 3 * invScale]);
          for (const x of guides.vertical) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, abH);
            ctx.stroke();
          }
          for (const y of guides.horizontal) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(abW, y);
            ctx.stroke();
          }
        }
        ctx.restore();
      });

      canvas.on("object:moving", (opt) => {
        const obj = opt.target as SandboxFabricObject | undefined;
        if (!obj) return;
        const { width: abW, height: abH } = artboardSizeRef.current;
        const threshold = 6 / Math.max(0.25, canvas.getZoom());
        const objW = obj.getScaledWidth();
        const objH = obj.getScaledHeight();
        const originOffsetX =
          obj.originX === "center" ? objW / 2 : obj.originX === "right" ? objW : 0;
        const originOffsetY =
          obj.originY === "center" ? objH / 2 : obj.originY === "bottom" ? objH : 0;
        const left = (obj.left ?? 0) - originOffsetX;
        const top = (obj.top ?? 0) - originOffsetY;
        const centerX = left + objW / 2;
        const centerY = top + objH / 2;
        const right = left + objW;
        const bottom = top + objH;

        const vTargets = [0, abW / 2, abW];
        const hTargets = [0, abH / 2, abH];
        for (const other of canvas.getObjects() as SandboxFabricObject[]) {
          if (other === obj || other.visible === false) continue;
          const oW = other.getScaledWidth();
          const oH = other.getScaledHeight();
          const oOx = other.originX === "center" ? oW / 2 : other.originX === "right" ? oW : 0;
          const oOy = other.originY === "center" ? oH / 2 : other.originY === "bottom" ? oH : 0;
          const oLeft = (other.left ?? 0) - oOx;
          const oTop = (other.top ?? 0) - oOy;
          vTargets.push(oLeft, oLeft + oW / 2, oLeft + oW);
          hTargets.push(oTop, oTop + oH / 2, oTop + oH);
        }

        const matchedV: number[] = [];
        let bestVDelta = threshold + 1;
        let snapLeft: number | null = null;
        let snapVGuide: number | null = null;
        for (const targetX of vTargets) {
          const candidates = [
            { delta: Math.abs(left - targetX), nextLeft: targetX },
            { delta: Math.abs(centerX - targetX), nextLeft: targetX - objW / 2 },
            { delta: Math.abs(right - targetX), nextLeft: targetX - objW },
          ];
          for (const c of candidates) {
            if (c.delta <= threshold && c.delta < bestVDelta) {
              bestVDelta = c.delta;
              snapLeft = c.nextLeft;
              snapVGuide = targetX;
            }
          }
        }
        if (snapLeft !== null && snapVGuide !== null) {
          obj.set("left", snapLeft + originOffsetX);
          matchedV.push(snapVGuide);
        }

        const matchedH: number[] = [];
        let bestHDelta = threshold + 1;
        let snapTop: number | null = null;
        let snapHGuide: number | null = null;
        for (const targetY of hTargets) {
          const candidates = [
            { delta: Math.abs(top - targetY), nextTop: targetY },
            { delta: Math.abs(centerY - targetY), nextTop: targetY - objH / 2 },
            { delta: Math.abs(bottom - targetY), nextTop: targetY - objH },
          ];
          for (const c of candidates) {
            if (c.delta <= threshold && c.delta < bestHDelta) {
              bestHDelta = c.delta;
              snapTop = c.nextTop;
              snapHGuide = targetY;
            }
          }
        }
        if (snapTop !== null && snapHGuide !== null) {
          obj.set("top", snapTop + originOffsetY);
          matchedH.push(snapHGuide);
        }

        snapGuidesRef.current = { vertical: matchedV, horizontal: matchedH };
      });

      const clearSnapGuides = () => {
        if (
          snapGuidesRef.current.vertical.length > 0 ||
          snapGuidesRef.current.horizontal.length > 0
        ) {
          snapGuidesRef.current = { vertical: [], horizontal: [] };
          canvas.requestRenderAll();
        }
      };

      const handleSelection = () => {
        syncSelection();
      };
      canvas.on("selection:created", handleSelection);
      canvas.on("selection:updated", handleSelection);
      canvas.on("selection:cleared", () => {
        if (!selectedBgRef.current) {
          onSelectionChange(null);
        }
      });

      canvas.on("object:modified", (opt) => {
        const target = opt.target as SandboxFabricObject | undefined;
        if (target instanceof FabricImage) {
          const imgTarget = target as SandboxFabricImage;
          if (
            typeof imgTarget.sandboxCornerRadius === "number" &&
            imgTarget.sandboxCornerRadius > 0
          ) {
            applyImageCornerRadius(imgTarget, imgTarget.sandboxCornerRadius);
          }
        }
        clearSnapGuides();
        syncLayers();
        syncSelection();
        persistCanvas("Modified layer");
      });

      canvas.on("text:changed", () => {
        syncLayers();
        syncSelection();
      });

      canvas.on("text:editing:exited", () => {
        syncLayers();
        syncSelection();
        persistCanvas("Edited text");
      });

      canvas.on("mouse:dblclick", (opt) => {
        if (canvas.defaultCursor === "grab") return;
        const target = (opt.target ?? canvas.getActiveObject()) as SandboxFabricObject | undefined;
        const isLocked = Boolean(target?.sandboxLocked);
        if (target instanceof Textbox && !isLocked && target.editable !== false) {
          if (!target.isEditing) {
            canvas.setActiveObject(target);
            target.enterEditing(opt.e as MouseEvent);
            target.selectAll();
            canvas.requestRenderAll();
          }
        }
      });

      canvas.on("mouse:wheel", (opt: TPointerEventInfo<WheelEvent>) => {
        const e = opt.e;
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        e.stopPropagation();
        let zoom = canvas.getZoom();
        zoom *= 0.999 ** e.deltaY;
        zoom = Math.max(0.1, Math.min(5, zoom));
        canvas.zoomToPoint(new Point(e.offsetX, e.offsetY), zoom);
        setZoomPct(Math.round(zoom * 100));
        canvas.requestRenderAll();
      });

      canvas.on("mouse:over", (opt) => {
        if (canvas.defaultCursor === "grab") return;
        const target = opt.target as SandboxFabricObject | undefined;
        if (target && !target.sandboxLocked && hoveredObjRef.current !== target) {
          hoveredObjRef.current = target;
          canvas.requestRenderAll();
        }
      });

      canvas.on("mouse:out", () => {
        if (hoveredObjRef.current) {
          hoveredObjRef.current = null;
          canvas.requestRenderAll();
        }
      });

      canvas.on("mouse:down", (opt) => {
        canvas.calcOffset();
        if (canvas.defaultCursor === "grab" || spacePanRef.current) {
          isPanningRef.current = true;
          canvas.defaultCursor = "grabbing";
          const e = opt.e as MouseEvent;
          lastPanPointRef.current = { x: e.clientX, y: e.clientY };
          return;
        }
        // Tapping empty space anywhere on canvas or pasteboard deselects active element or artboard background
        if (!opt.target) {
          hoveredObjRef.current = null;
          if (selectedBgRef.current || canvas.getActiveObject()) {
            selectedBgRef.current = false;
            canvas.discardActiveObject();
            canvas.requestRenderAll();
            onSelectionChange(null);
          }
        }
      });

      canvas.on("mouse:move", (opt) => {
        if (!isPanningRef.current || !lastPanPointRef.current) return;
        const e = opt.e as MouseEvent;
        const dx = e.clientX - lastPanPointRef.current.x;
        const dy = e.clientY - lastPanPointRef.current.y;
        lastPanPointRef.current = { x: e.clientX, y: e.clientY };
        canvas.relativePan(new Point(dx, dy));
        canvas.requestRenderAll();
      });

      canvas.on("mouse:up", () => {
        clearSnapGuides();
        if (isPanningRef.current) {
          isPanningRef.current = false;
          lastPanPointRef.current = null;
          canvas.defaultCursor =
            spacePanRef.current || activeToolRef.current === "hand" ? "grab" : "default";
        }
      });

      const rafFit = window.requestAnimationFrame(() => {
        fitCanvasToContainer();
      });
      const stopResize = observeResize(container, () => {
        fitCanvasToContainer();
      });

      return () => {
        window.cancelAnimationFrame(rafFit);
        stopResize();
        void canvas.dispose();
        fabricRef.current = null;
        loadedArtboardIdRef.current = null;
      };
    }, [artboard.id]);

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- adapts inner Fabric objects and clipPath when artboard dimensions change without wiping the canvas
    useEffect(() => {
      const canvas = fabricRef.current;
      if (!canvas || loadedArtboardIdRef.current !== artboard.id) {
        artboardSizeRef.current = { width: artboard.width, height: artboard.height };
        return;
      }
      const { width: prevW, height: prevH } = artboardSizeRef.current;
      const nextW = artboard.width;
      const nextH = artboard.height;
      if (prevW === nextW && prevH === nextH) return;

      artboardSizeRef.current = { width: nextW, height: nextH };
      const objects = canvas.getObjects() as SandboxFabricObject[];
      if (objects.length > 0 && prevW > 0 && prevH > 0) {
        const scale = Math.min(nextW / prevW, nextH / prevH);
        const offsetX = (nextW - prevW * scale) / 2;
        const offsetY = (nextH - prevH * scale) / 2;
        for (const obj of objects) {
          const nextLeft = Math.round((obj.left ?? 0) * scale + offsetX);
          const nextTop = Math.round((obj.top ?? 0) * scale + offsetY);
          if (obj instanceof Textbox) {
            obj.set({
              left: nextLeft,
              top: nextTop,
              width: Math.max(40, Math.round((obj.width ?? 200) * scale)),
              fontSize: Math.max(10, Math.round((obj.fontSize ?? 32) * scale)),
            });
          } else {
            obj.set({
              left: nextLeft,
              top: nextTop,
              scaleX: (obj.scaleX ?? 1) * scale,
              scaleY: (obj.scaleY ?? 1) * scale,
            });
          }
          obj.setCoords();
        }
      }
      canvas.clipPath = createArtboardClipPath(nextW, nextH);
      fitCanvasToContainer();
      syncLayers();
      syncSelection();
      persistCanvas(`Resized artboard to ${nextW}×${nextH}`);
    }, [artboard.id, artboard.width, artboard.height]);

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads persisted artboard HTML document into Fabric canvas when artboard URL changes
    useEffect(() => {
      let cancelled = false;
      void fetch(artboardUrl, {
        credentials: fetchCredentials,
        ...(fetchHeaders ? { headers: fetchHeaders } : {}),
      })
        .then((res) => (res.ok ? res.text() : ""))
        .then((html) => {
          if (cancelled) return;
          return loadHtmlIntoCanvas(html);
        })
        .catch(() => {
          if (!cancelled) {
            void loadHtmlIntoCanvas("");
          }
        });
      return () => {
        cancelled = true;
      };
    }, [artboardUrl, artboard.id]);

    const applyHandMode = useEffectEvent((isHand: boolean) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      canvas.selection = !isHand;
      canvas.defaultCursor = isHand ? "grab" : "default";
      canvas.setCursor(isHand ? "grab" : "default");
      canvas.forEachObject((obj) => {
        const meta = obj as SandboxFabricObject;
        obj.selectable = !isHand && !meta.sandboxLocked;
        obj.hoverCursor = isHand ? "grab" : meta.sandboxLocked ? "default" : "move";
      });
      if (isHand && !spacePanRef.current) {
        canvas.discardActiveObject();
      }
      canvas.requestRenderAll();
    });

    const insertImageAt = useEffectEvent(
      async (imageSrc: string, dropPoint?: { readonly x: number; readonly y: number }) => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        try {
          const img = (await FabricImage.fromURL(imageSrc, {
            crossOrigin: "anonymous",
          })) as SandboxFabricObject & FabricImage;
          const { width: abW, height: abH } = artboardSizeRef.current;
          const maxW = abW * 0.7;
          const maxH = abH * 0.7;
          const scale = Math.min(maxW / Math.max(1, img.width), maxH / Math.max(1, img.height), 1);
          const scaledW = img.width * scale;
          const scaledH = img.height * scale;
          const left = dropPoint
            ? Math.round(dropPoint.x - scaledW / 2)
            : Math.round((abW - scaledW) / 2);
          const top = dropPoint
            ? Math.round(dropPoint.y - scaledH / 2)
            : Math.round((abH - scaledH) / 2);
          img.set({
            left,
            top,
            originX: "left",
            originY: "top",
            scaleX: scale,
            scaleY: scale,
          });
          img.sandboxId = nextLayerId();
          img.sandboxName = "Image";
          applySelectionTheme(img, accentRef.current);
          canvas.add(img);
          canvas.setActiveObject(img);
          canvas.requestRenderAll();
          onSelectTool?.("select");
          syncLayers();
          syncSelection();
          persistCanvas("Inserted image");
        } catch {
          // ignore invalid image
        }
      },
    );

    const groupSelectedObjects = useEffectEvent(() => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject();
      if (!(active instanceof ActiveSelection)) return;
      const items = [...active.getObjects()] as SandboxFabricObject[];
      if (items.length < 2) return;
      canvas.discardActiveObject();
      for (const item of items) {
        canvas.remove(item);
      }
      const group = new Group(items) as SandboxFabricObject & Group;
      group.sandboxId = nextLayerId();
      group.sandboxName = "Group";
      applySelectionTheme(group, accentRef.current);
      canvas.add(group);
      canvas.setActiveObject(group);
      canvas.requestRenderAll();
      syncLayers();
      syncSelection();
      persistCanvas("Grouped layers");
    });

    const ungroupSelectedObjects = useEffectEvent(() => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject();
      if (!(active instanceof Group) || active instanceof ActiveSelection) return;
      const items = active.removeAll() as SandboxFabricObject[];
      canvas.remove(active);
      for (const item of items) {
        ensureObjectMeta(item);
        applySelectionTheme(item, accentRef.current);
        canvas.add(item);
      }
      if (items.length > 1) {
        const sel = new ActiveSelection(items, { canvas });
        canvas.setActiveObject(sel);
      } else if (items[0]) {
        canvas.setActiveObject(items[0]);
      }
      canvas.requestRenderAll();
      syncLayers();
      syncSelection();
      persistCanvas("Ungrouped layers");
    });

    const alignSelectedObjects = useEffectEvent((direction: DesignAlignDirection) => {
      const canvas = fabricRef.current;
      if (!canvas) return;
      const active = canvas.getActiveObject();
      if (!active) return;

      if (active instanceof ActiveSelection) {
        const items = [...active.getObjects()] as SandboxFabricObject[];
        if (items.length < 2) return;
        canvas.discardActiveObject();
        const rects = items.map((item) => ({ item, rect: item.getBoundingRect() }));
        const minLeft = Math.min(...rects.map((r) => r.rect.left));
        const maxRight = Math.max(...rects.map((r) => r.rect.left + r.rect.width));
        const minTop = Math.min(...rects.map((r) => r.rect.top));
        const maxBottom = Math.max(...rects.map((r) => r.rect.top + r.rect.height));
        const centerX = (minLeft + maxRight) / 2;
        const centerY = (minTop + maxBottom) / 2;

        for (const { item, rect } of rects) {
          if (item.sandboxLocked) continue;
          let dx = 0;
          let dy = 0;
          if (direction === "left") dx = minLeft - rect.left;
          else if (direction === "center-h") dx = centerX - (rect.left + rect.width / 2);
          else if (direction === "right") dx = maxRight - (rect.left + rect.width);
          else if (direction === "top") dy = minTop - rect.top;
          else if (direction === "center-v") dy = centerY - (rect.top + rect.height / 2);
          else if (direction === "bottom") dy = maxBottom - (rect.top + rect.height);
          item.set({
            left: Math.round((item.left ?? 0) + dx),
            top: Math.round((item.top ?? 0) + dy),
          });
          item.setCoords();
        }
        const nextSelection = new ActiveSelection(items, { canvas });
        canvas.setActiveObject(nextSelection);
      } else {
        const single = active as SandboxFabricObject;
        if (single.sandboxLocked) return;
        const { width: abW, height: abH } = artboardSizeRef.current;
        const rect = single.getBoundingRect();
        let dx = 0;
        let dy = 0;
        if (direction === "left") dx = -rect.left;
        else if (direction === "center-h") dx = abW / 2 - (rect.left + rect.width / 2);
        else if (direction === "right") dx = abW - (rect.left + rect.width);
        else if (direction === "top") dy = -rect.top;
        else if (direction === "center-v") dy = abH / 2 - (rect.top + rect.height / 2);
        else if (direction === "bottom") dy = abH - (rect.top + rect.height);
        single.set({
          left: Math.round((single.left ?? 0) + dx),
          top: Math.round((single.top ?? 0) + dy),
        });
        single.setCoords();
      }
      canvas.requestRenderAll();
      syncLayers();
      syncSelection();
      persistCanvas(`Aligned ${direction}`);
    });

    const buildAiContext = useEffectEvent((): DesignArtboardAiContext | null => {
      const canvas = fabricRef.current;
      if (!canvas) return null;
      const bg =
        typeof canvas.backgroundColor === "string" && canvas.backgroundColor
          ? canvas.backgroundColor
          : "#ffffff";
      const active = canvas.getActiveObject() as SandboxFabricObject | undefined;
      const selectedLayerId =
        active && !(active instanceof ActiveSelection) ? (active.sandboxId ?? null) : null;
      const selectedLayerKind = active
        ? active instanceof ActiveSelection
          ? "multi-selection"
          : layerKindForObject(active)
        : null;
      const selectedLayerBounds = active
        ? {
            left: Math.round(active.left ?? 0),
            top: Math.round(active.top ?? 0),
            width: Math.round(active.getScaledWidth()),
            height: Math.round(active.getScaledHeight()),
          }
        : null;
      const layers = (canvas.getObjects() as SandboxFabricObject[]).map((obj) => {
        const id = ensureObjectMeta(obj);
        const isImg = obj instanceof FabricImage;
        const isText = obj instanceof Textbox;
        const src = isImg ? obj.getSrc() : undefined;
        return {
          sandboxId: id,
          type: obj.type,
          sandboxName: obj.sandboxName ?? "Layer",
          left: Math.round(obj.left ?? 0),
          top: Math.round(obj.top ?? 0),
          width: Math.round(obj.getScaledWidth()),
          height: Math.round(obj.getScaledHeight()),
          angle: Math.round(obj.angle ?? 0),
          opacity: Number((obj.opacity ?? 1).toFixed(2)),
          mixBlendMode: blendModeFromComposite(obj.globalCompositeOperation),
          ...(typeof obj.fill === "string" && obj.fill ? { fill: obj.fill } : {}),
          ...(typeof obj.stroke === "string" && obj.stroke
            ? { stroke: obj.stroke, strokeWidth: obj.strokeWidth ?? 0 }
            : {}),
          ...(isText ? { text: obj.text, fontSize: obj.fontSize, fontFamily: obj.fontFamily } : {}),
          ...(isImg
            ? {
                imageSrc:
                  src && src.startsWith("data:")
                    ? `${src.slice(0, 48)}…(${src.length} chars)`
                    : src,
                cornerRadius: (obj as SandboxFabricImage).sandboxCornerRadius ?? 0,
                filters: readImageFilterValues(obj),
              }
            : {}),
          ...(obj.sandboxLocked ? { locked: true } : {}),
          ...(obj.visible === false ? { hidden: true } : {}),
        };
      });
      const summary = {
        artboard: {
          id: artboard.id,
          title: artboard.title,
          fileName: artboard.fileName,
          scope: artboard.scope,
          width: artboard.width,
          height: artboard.height,
          backgroundColor: bg,
        },
        selectedLayerId,
        layerCount: layers.length,
        layers,
      };
      return {
        fabricSummaryJson: JSON.stringify(summary),
        selectedLayerId,
        selectedLayerKind,
        selectedLayerBounds,
      };
    });

    const applyZoomPreset = useEffectEvent((preset: "fit" | "50" | "100" | "in" | "out") => {
      const canvas = fabricRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;
      if (preset === "fit") {
        fitCanvasToContainer();
        return;
      }
      const cw = Math.max(1, container.clientWidth);
      const ch = Math.max(1, container.clientHeight);
      const curZoom = canvas.getZoom();
      const nextZoom =
        preset === "50"
          ? 0.5
          : preset === "100"
            ? 1
            : preset === "in"
              ? Math.min(5, curZoom * 1.2)
              : Math.max(0.1, curZoom / 1.2);
      const { width: abW, height: abH } = artboardSizeRef.current;
      const tx = Math.round((cw - abW * nextZoom) / 2);
      const ty = Math.round((ch - abH * nextZoom) / 2);
      canvas.setViewportTransform([nextZoom, 0, 0, nextZoom, tx, ty]);
      canvas.requestRenderAll();
      setZoomPct(Math.round(nextZoom * 100));
    });

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers live Fabric artboard AI context provider while mounted
    useEffect(() => {
      return registerDesignArtboardAiContextProvider(() => buildAiContext());
    }, []);

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- toggles Fabric canvas selection/pan cursor based on active tool
    useEffect(() => {
      if (spacePanRef.current) return;
      applyHandMode(activeTool === "hand");
    }, [activeTool]);

    // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- handles Spacebar temporary pan, Cmd/Ctrl+G group/ungroup, paste images, Delete/Backspace, Escape, Arrow nudging, and Cmd/Ctrl+D duplicate
    useEffect(() => {
      const isEditableTarget = (target: EventTarget | null): boolean =>
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      const onKeyDown = (e: KeyboardEvent) => {
        if (isEditableTarget(e.target)) return;
        const canvas = fabricRef.current;
        if (!canvas) return;
        const active = canvas.getActiveObject() as SandboxFabricObject | undefined;
        if (active instanceof Textbox && active.isEditing) return;

        if (e.code === "Space" && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          if (!spacePanRef.current) {
            spacePanRef.current = true;
            applyHandMode(true);
          }
          return;
        }

        if (e.key === "Escape") {
          if (active || selectedBgRef.current) {
            e.preventDefault();
            e.stopImmediatePropagation();
            selectedBgRef.current = false;
            canvas.discardActiveObject();
            canvas.requestRenderAll();
            onSelectionChange(null);
          }
          return;
        }

        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "g") {
          if (e.shiftKey && active instanceof Group && !(active instanceof ActiveSelection)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            ungroupSelectedObjects();
            return;
          }
          if (!e.shiftKey && active instanceof ActiveSelection && active.getObjects().length >= 2) {
            e.preventDefault();
            e.stopImmediatePropagation();
            groupSelectedObjects();
            return;
          }
        }

        if (
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === "d" &&
          active &&
          !active.sandboxLocked
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          void active.clone([...CUSTOM_SERIALIZE_PROPS]).then((cloned) => {
            const copy = cloned as SandboxFabricObject;
            copy.sandboxId = nextLayerId();
            copy.sandboxName = `${active.sandboxName ?? "Layer"} Copy`;
            copy.set({
              left: (active.left ?? 0) + 20,
              top: (active.top ?? 0) + 20,
            });
            applySelectionTheme(copy, accentRef.current);
            canvas.add(copy);
            canvas.setActiveObject(copy);
            canvas.requestRenderAll();
            syncLayers();
            syncSelection();
            persistCanvas("Duplicated layer");
          });
          return;
        }

        if (
          active &&
          !active.sandboxLocked &&
          (e.key === "ArrowUp" ||
            e.key === "ArrowDown" ||
            e.key === "ArrowLeft" ||
            e.key === "ArrowRight")
        ) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
          const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
          active.set({
            left: Math.round((active.left ?? 0) + dx),
            top: Math.round((active.top ?? 0) + dy),
          });
          active.setCoords();
          canvas.requestRenderAll();
          syncSelection();
          persistCanvas("Moved layer");
          return;
        }

        if (e.key !== "Delete" && e.key !== "Backspace") return;
        if (!active) return;
        const activeObjects = canvas.getActiveObjects() as SandboxFabricObject[];
        const removable = activeObjects.filter((o) => !o.sandboxLocked);
        if (removable.length === 0) return;
        e.preventDefault();
        for (const obj of removable) {
          canvas.remove(obj);
        }
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        syncLayers();
        onSelectionChange(null);
        persistCanvas("Deleted layer");
      };

      const releaseSpacePan = () => {
        if (!spacePanRef.current) return;
        spacePanRef.current = false;
        isPanningRef.current = false;
        lastPanPointRef.current = null;
        applyHandMode(activeToolRef.current === "hand");
      };

      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === "Space") {
          releaseSpacePan();
        }
      };

      const onPaste = (e: ClipboardEvent) => {
        if (isEditableTarget(e.target)) return;
        const canvas = fabricRef.current;
        if (!canvas) return;
        const active = canvas.getActiveObject();
        if (active instanceof Textbox && active.isEditing) return;

        const items = e.clipboardData?.items;
        const imageFiles: File[] = [];
        if (items) {
          for (const item of Array.from(items)) {
            if (item.type.startsWith("image/")) {
              const file = item.getAsFile();
              if (file) imageFiles.push(file);
            }
          }
        }
        if (imageFiles.length === 0 && e.clipboardData?.files) {
          for (const file of Array.from(e.clipboardData.files)) {
            if (file.type.startsWith("image/")) imageFiles.push(file);
          }
        }
        if (imageFiles.length === 0) return;
        e.preventDefault();
        for (const file of imageFiles) {
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === "string") {
              void insertImageAt(reader.result);
            }
          };
          reader.readAsDataURL(file);
        }
      };

      window.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("keyup", onKeyUp, true);
      window.addEventListener("blur", releaseSpacePan);
      window.addEventListener("paste", onPaste);
      return () => {
        window.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("keyup", onKeyUp, true);
        window.removeEventListener("blur", releaseSpacePan);
        window.removeEventListener("paste", onPaste);
      };
    }, []);

    useImperativeHandle(ref, () => ({
      insertText: (initialText?: string) => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const tb = new Textbox(initialText ?? "Double-click to edit", {
          left: Math.round(artboard.width * 0.2),
          top: Math.round(artboard.height * 0.25),
          width: Math.min(480, Math.round(artboard.width * 0.6)),
          originX: "left",
          originY: "top",
          fontSize: 42,
          fontWeight: "600",
          fontFamily: "Inter, system-ui, sans-serif",
          fill: "#111827",
          lineHeight: 1.2,
          editable: true,
        }) as SandboxFabricObject & Textbox;
        tb.sandboxId = nextLayerId();
        tb.sandboxName = "Text";
        applySelectionTheme(tb, accentRef.current);
        canvas.add(tb);
        canvas.setActiveObject(tb);
        canvas.requestRenderAll();
        onSelectTool?.("select");
        syncLayers();
        syncSelection();
        persistCanvas("Added text");
      },

      insertShape: (variant: DesignShapeVariant = "shape-rect") => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const cx = Math.round(artboard.width / 2);
        const cy = Math.round(artboard.height / 2);
        let obj: SandboxFabricObject;
        if (variant === "shape-circle") {
          obj = new Circle({
            left: cx - 90,
            top: cy - 90,
            originX: "left",
            originY: "top",
            radius: 90,
            fill: accentRef.current,
          }) as SandboxFabricObject;
          obj.sandboxName = "Circle";
        } else if (variant === "shape-pill") {
          obj = new Rect({
            left: cx - 120,
            top: cy - 36,
            originX: "left",
            originY: "top",
            width: 240,
            height: 72,
            rx: 36,
            ry: 36,
            fill: accentRef.current,
          }) as SandboxFabricObject;
          obj.sandboxName = "Pill";
        } else if (variant === "shape-line") {
          obj = new Line([cx - 140, cy, cx + 140, cy], {
            originX: "left",
            originY: "top",
            stroke: "#111827",
            strokeWidth: 4,
          }) as SandboxFabricObject;
          obj.sandboxName = "Line";
        } else {
          obj = new Rect({
            left: cx - 120,
            top: cy - 80,
            originX: "left",
            originY: "top",
            width: 240,
            height: 160,
            rx: 12,
            ry: 12,
            fill: accentRef.current,
          }) as SandboxFabricObject;
          obj.sandboxName = "Rectangle";
        }
        obj.sandboxId = nextLayerId();
        applySelectionTheme(obj, accentRef.current);
        canvas.add(obj);
        canvas.setActiveObject(obj);
        canvas.requestRenderAll();
        onSelectTool?.("select");
        syncLayers();
        syncSelection();
        persistCanvas(`Added ${obj.sandboxName ?? "shape"}`);
      },

      insertImage: async (
        imageSrc: string,
        dropPoint?: { readonly x: number; readonly y: number },
      ) => {
        await insertImageAt(imageSrc, dropPoint);
      },

      selectBackground: () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        selectedBgRef.current = true;
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        const bg =
          typeof canvas.backgroundColor === "string" && canvas.backgroundColor
            ? canvas.backgroundColor
            : "#ffffff";
        onSelectionChange(backgroundToSelectedElement(artboard, bg));
      },

      selectLayer: (selector: string) => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        if (selector === ARTBOARD_BG_SELECTOR) {
          selectedBgRef.current = true;
          canvas.discardActiveObject();
          canvas.requestRenderAll();
          const bg =
            typeof canvas.backgroundColor === "string" && canvas.backgroundColor
              ? canvas.backgroundColor
              : "#ffffff";
          onSelectionChange(backgroundToSelectedElement(artboard, bg));
          return;
        }
        const obj = findObjectById(selector);
        if (!obj) return;
        selectedBgRef.current = false;
        canvas.setActiveObject(obj);
        canvas.requestRenderAll();
        syncSelection();
      },

      clearSelection: () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        selectedBgRef.current = false;
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        onSelectionChange(null);
      },

      applyCss: (rawCss: Record<string, string>) => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const css: Record<string, string> = {};
        for (const [key, value] of Object.entries(rawCss)) {
          css[key] = value;
          const camel = key.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
          css[camel] = value;
        }
        if (selectedBgRef.current) {
          const nextBg = css.backgroundColor ?? css.background;
          if (nextBg) {
            const resolvedBg = nextBg === "transparent" ? "#ffffff" : nextBg;
            canvas.backgroundColor = resolvedBg;
            canvas.requestRenderAll();
            onSelectionChange(backgroundToSelectedElement(artboard, resolvedBg));
            persistCanvas("Updated artboard background");
          }
          return;
        }
        const active = canvas.getActiveObject() as SandboxFabricObject | undefined;
        if (!active || active.sandboxLocked) return;

        const isText = active instanceof Textbox;
        const isLine = active instanceof Line;
        if (css.fontFamily !== undefined && isText) {
          active.set("fontFamily", css.fontFamily || "Inter, system-ui, sans-serif");
        }
        if (css.fontSize !== undefined && isText) {
          const n = Number.parseFloat(css.fontSize);
          if (Number.isFinite(n) && n > 0) active.set("fontSize", n);
        }
        if (css.fontWeight !== undefined && isText) {
          active.set("fontWeight", css.fontWeight);
        }
        if (css.textAlign !== undefined && isText) {
          active.set("textAlign", css.textAlign);
        }
        if (css.lineHeight !== undefined && isText) {
          const n = Number.parseFloat(css.lineHeight);
          if (Number.isFinite(n) && n > 0) active.set("lineHeight", n);
        }
        if (css.letterSpacing !== undefined && isText) {
          const n = Number.parseFloat(css.letterSpacing);
          if (Number.isFinite(n)) {
            active.set(
              "charSpacing",
              css.letterSpacing.endsWith("em") ? Math.round(n * 1000) : Math.round(n * 25),
            );
          }
        }
        if (css.color !== undefined && isText) {
          active.set("fill", css.color);
        }
        if (css.backgroundColor !== undefined) {
          const fillVal = css.backgroundColor === "transparent" ? "" : css.backgroundColor;
          if (isText) {
            active.set("textBackgroundColor", fillVal);
          } else if (isLine) {
            active.set("stroke", fillVal || "#111827");
          } else {
            active.set("fill", fillVal);
          }
        }
        if (css.borderColor !== undefined) {
          active.set("stroke", css.borderColor);
        }
        if (css.borderWidth !== undefined) {
          const n = Number.parseFloat(css.borderWidth);
          if (Number.isFinite(n) && n >= 0) active.set("strokeWidth", n);
        }
        if (css.borderStyle !== undefined) {
          active.set("strokeDashArray", dashArrayFromStrokeStyle(css.borderStyle));
        }
        if (css.mixBlendMode !== undefined) {
          active.set("globalCompositeOperation", compositeFromBlendMode(css.mixBlendMode));
        }
        if (css.borderRadius !== undefined) {
          const n = Number.parseFloat(css.borderRadius);
          if (Number.isFinite(n) && n >= 0) {
            if (active instanceof Rect) {
              active.set({ rx: n, ry: n });
            } else if (active instanceof FabricImage) {
              applyImageCornerRadius(active as SandboxFabricImage, n);
            }
          }
        }
        if (css.opacity !== undefined) {
          const n = Number.parseFloat(css.opacity);
          if (Number.isFinite(n)) active.set("opacity", Math.max(0, Math.min(1, n)));
        }
        if (css.boxShadow !== undefined) {
          active.set("shadow", parseShadowCss(css.boxShadow));
        }
        if (css.flipX !== undefined) {
          active.set("flipX", css.flipX === "true" || css.flipX === "1");
        }
        if (css.flipY !== undefined) {
          active.set("flipY", css.flipY === "true" || css.flipY === "1");
        }
        if (active instanceof FabricImage) {
          if (css.filterBrightness !== undefined) {
            const n = Number.parseFloat(css.filterBrightness);
            if (Number.isFinite(n)) updateImageFilter(active, "brightness", n);
          }
          if (css.filterContrast !== undefined) {
            const n = Number.parseFloat(css.filterContrast);
            if (Number.isFinite(n)) updateImageFilter(active, "contrast", n);
          }
          if (css.filterSaturation !== undefined) {
            const n = Number.parseFloat(css.filterSaturation);
            if (Number.isFinite(n)) updateImageFilter(active, "saturation", n);
          }
          if (css.filterBlur !== undefined) {
            const n = Number.parseFloat(css.filterBlur);
            if (Number.isFinite(n)) updateImageFilter(active, "blur", n);
          }
        }
        if (css.width !== undefined) {
          const n = Number.parseFloat(css.width);
          if (Number.isFinite(n) && n > 0) {
            if (isText) {
              active.set({ width: n, scaleX: 1 });
            } else if (active.width > 0) {
              active.set("scaleX", n / active.width);
            }
          }
        }
        if (css.height !== undefined) {
          const n = Number.parseFloat(css.height);
          if (Number.isFinite(n) && n > 0 && active.height > 0 && !isText) {
            active.set("scaleY", n / active.height);
          }
        }
        if (
          (css.width !== undefined || css.height !== undefined) &&
          active instanceof FabricImage
        ) {
          const imgActive = active as SandboxFabricImage;
          if (
            typeof imgActive.sandboxCornerRadius === "number" &&
            imgActive.sandboxCornerRadius > 0
          ) {
            applyImageCornerRadius(imgActive, imgActive.sandboxCornerRadius);
          }
        }
        if (css.left !== undefined) {
          const n = Number.parseFloat(css.left);
          if (Number.isFinite(n)) active.set("left", n);
        }
        if (css.top !== undefined) {
          const n = Number.parseFloat(css.top);
          if (Number.isFinite(n)) active.set("top", n);
        }
        if (css.transform !== undefined) {
          const rawTransform = css.transform.trim();
          if (!rawTransform) {
            active.set({ angle: 0, flipX: false, flipY: false });
          } else {
            const hasFlip = /scale[XY]\(\s*-1\s*\)/.test(rawTransform);
            if (hasFlip || rawTransform.includes("scaleX") || rawTransform.includes("scaleY")) {
              active.set("flipX", /scaleX\(\s*-1\s*\)/.test(rawTransform));
              active.set("flipY", /scaleY\(\s*-1\s*\)/.test(rawTransform));
            }
            const tMatch = rawTransform.match(
              /translate\(\s*(-?\d+(?:\.\d+)?)px\s*,\s*(-?\d+(?:\.\d+)?)px\s*\)/,
            );
            if (tMatch) {
              const tx = Number.parseFloat(tMatch[1] ?? "0");
              const ty = Number.parseFloat(tMatch[2] ?? "0");
              if (Number.isFinite(tx)) active.set("left", tx);
              if (Number.isFinite(ty)) active.set("top", ty);
            }
            const sMatch = rawTransform.match(/scale\(\s*(-?\d+(?:\.\d+)?)\s*\)/);
            if (sMatch) {
              const sc = Number.parseFloat(sMatch[1] ?? "1");
              if (Number.isFinite(sc) && sc > 0) {
                active.set({ scaleX: sc, scaleY: sc });
              }
            }
            const rMatch = rawTransform.match(/rotate\(\s*(-?\d+(?:\.\d+)?)deg\s*\)/);
            if (rMatch) {
              const deg = Number.parseFloat(rMatch[1] ?? "0");
              if (Number.isFinite(deg)) active.set("angle", deg);
            } else if (!hasFlip) {
              active.set("angle", 0);
            }
          }
        }

        active.setCoords();
        canvas.requestRenderAll();
        syncLayers();
        syncSelection();
        persistCanvas("Updated layer style");
      },

      applyText: (nextText: string) => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const active = canvas.getActiveObject();
        if (!(active instanceof Textbox)) return;
        active.set("text", nextText);
        canvas.requestRenderAll();
        syncLayers();
        syncSelection();
        persistCanvas("Updated text");
      },

      replaceImage: async (imageSrc: string, targetSelector?: string) => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const rawTarget = targetSelector
          ? findObjectById(targetSelector)
          : (canvas.getActiveObject() as SandboxFabricObject | undefined);
        if (!(rawTarget instanceof FabricImage)) return;
        const target = rawTarget as SandboxFabricObject & FabricImage;
        const prevScaledW = target.getScaledWidth();
        const prevScaledH = target.getScaledHeight();
        const prevCenter = target.getCenterPoint();
        const prevAngle = target.angle ?? 0;
        const prevFlipX = Boolean(target.flipX);
        const prevFlipY = Boolean(target.flipY);
        const prevRadius = target.sandboxCornerRadius ?? 0;
        try {
          await target.setSrc(imageSrc, { crossOrigin: "anonymous" });
          const newW = Math.max(1, target.width);
          const newH = Math.max(1, target.height);
          const prevAspect = prevScaledW / Math.max(1, prevScaledH);
          const nextAspect = newW / newH;
          if (Math.abs(prevAspect - nextAspect) / Math.max(0.01, prevAspect) <= 0.05) {
            target.set({
              scaleX: prevScaledW / newW,
              scaleY: prevScaledH / newH,
            });
          } else {
            const fitScale = Math.min(prevScaledW / newW, prevScaledH / newH);
            target.set({
              scaleX: fitScale,
              scaleY: fitScale,
            });
          }
          target.set({
            angle: prevAngle,
            flipX: prevFlipX,
            flipY: prevFlipY,
          });
          target.setPositionByOrigin(prevCenter, "center", "center");
          if (prevRadius > 0) {
            applyImageCornerRadius(target, prevRadius);
          }
          if (target.filters && target.filters.length > 0) {
            target.applyFilters();
          }
          target.setCoords();
          canvas.requestRenderAll();
          syncLayers();
          syncSelection();
          persistCanvas("Replaced image");
        } catch {
          // ignore
        }
      },

      alignSelected: (direction: DesignAlignDirection) => {
        alignSelectedObjects(direction);
      },

      groupSelected: () => {
        groupSelectedObjects();
      },

      ungroupSelected: () => {
        ungroupSelectedObjects();
      },

      reorderLayer: (direction: "up" | "down") => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const active = canvas.getActiveObject();
        if (!active) return;
        if (direction === "up") {
          canvas.bringObjectForward(active);
        } else {
          canvas.sendObjectBackwards(active);
        }
        canvas.requestRenderAll();
        syncLayers();
        persistCanvas(`Moved layer ${direction}`);
      },

      performLayerAction: (selector: string, action: DesignLayerActionKind) => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const obj = findObjectById(selector);
        if (!obj) return;
        if (action === "lock") {
          const nextLocked = !obj.sandboxLocked;
          obj.sandboxLocked = nextLocked;
          obj.set({
            lockMovementX: nextLocked,
            lockMovementY: nextLocked,
            lockRotation: nextLocked,
            lockScalingX: nextLocked,
            lockScalingY: nextLocked,
            hasControls: !nextLocked,
            selectable: !nextLocked,
          });
          canvas.requestRenderAll();
          syncLayers();
          syncSelection();
          persistCanvas(nextLocked ? "Locked layer" : "Unlocked layer");
        } else if (action === "hide") {
          const nextHidden = obj.visible !== false;
          obj.set("visible", !nextHidden);
          if (nextHidden && canvas.getActiveObject() === obj) {
            canvas.discardActiveObject();
          }
          canvas.requestRenderAll();
          syncLayers();
          syncSelection();
          persistCanvas(nextHidden ? "Hid layer" : "Showed layer");
        } else if (action === "duplicate") {
          void obj.clone([...CUSTOM_SERIALIZE_PROPS]).then((cloned) => {
            const copy = cloned as SandboxFabricObject;
            copy.sandboxId = nextLayerId();
            copy.sandboxName = `${obj.sandboxName ?? "Layer"} Copy`;
            copy.set({
              left: (obj.left ?? 0) + 24,
              top: (obj.top ?? 0) + 24,
            });
            applySelectionTheme(copy, accentRef.current);
            canvas.add(copy);
            canvas.setActiveObject(copy);
            canvas.requestRenderAll();
            syncLayers();
            syncSelection();
            persistCanvas("Duplicated layer");
          });
        } else if (action === "delete") {
          canvas.remove(obj);
          if (canvas.getActiveObject() === obj) {
            canvas.discardActiveObject();
          }
          canvas.requestRenderAll();
          syncLayers();
          syncSelection();
          persistCanvas("Deleted layer");
        }
      },

      deleteSelected: () => {
        const canvas = fabricRef.current;
        if (!canvas) return;
        const activeObjects = canvas.getActiveObjects() as SandboxFabricObject[];
        const removable = activeObjects.filter((o) => !o.sandboxLocked);
        if (removable.length === 0) return;
        for (const obj of removable) {
          canvas.remove(obj);
        }
        canvas.discardActiveObject();
        canvas.requestRenderAll();
        syncLayers();
        onSelectionChange(null);
        persistCanvas("Deleted layer");
      },

      exportPng: () => {
        const canvas = fabricRef.current;
        if (!canvas) return null;
        const prevW = canvas.getWidth();
        const prevH = canvas.getHeight();
        const prevVpt = [...(canvas.viewportTransform ?? [1, 0, 0, 1, 0, 0])] as [
          number,
          number,
          number,
          number,
          number,
          number,
        ];
        const prevActive = canvas.getActiveObject();
        isExportingRef.current = true;
        try {
          canvas.discardActiveObject();
          canvas.setDimensions(
            { width: artboard.width, height: artboard.height },
            { backstoreOnly: true },
          );
          canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
          canvas.renderAll();
          return canvas.toDataURL({
            format: "png",
            left: 0,
            top: 0,
            width: artboard.width,
            height: artboard.height,
            multiplier: 1,
          });
        } finally {
          isExportingRef.current = false;
          canvas.setDimensions({ width: prevW, height: prevH }, { backstoreOnly: true });
          canvas.setViewportTransform(prevVpt);
          if (prevActive) {
            canvas.setActiveObject(prevActive);
          }
          canvas.requestRenderAll();
        }
      },

      fitCanvas: () => {
        fitCanvasToContainer();
      },

      setZoomPreset: (preset: "fit" | "50" | "100" | "in" | "out") => {
        applyZoomPreset(preset);
      },

      loadFromHtml: async (html: string) => {
        await loadHtmlIntoCanvas(html);
      },

      reloadIfChanged: async (html: string) => {
        if (!html.trim() || html === baseHtmlRef.current) return false;
        const canvas = fabricRef.current;
        const active = canvas?.getActiveObject() as SandboxFabricObject | undefined;
        const prevSelectedId =
          active && !(active instanceof ActiveSelection) ? (active.sandboxId ?? null) : null;
        await loadHtmlIntoCanvas(html);
        if (prevSelectedId && fabricRef.current) {
          const restored = findObjectById(prevSelectedId);
          if (restored) {
            fabricRef.current.setActiveObject(restored);
            fabricRef.current.requestRenderAll();
            syncSelection();
          }
        }
        return true;
      },

      getAiContext: () => buildAiContext(),
    }));

    const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      if (!isDragOver) setIsDragOver(true);
    };

    const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setIsDragOver(false);
    };

    const handleDrop = (event: DragEvent<HTMLDivElement>) => {
      setIsDragOver(false);
      const files = Array.from(event.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
      if (files.length === 0) return;
      event.preventDefault();
      const canvas = fabricRef.current;
      let dropPoint: { x: number; y: number } | undefined;
      if (canvas && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const vpt = canvas.viewportTransform;
        if (vpt && vpt[0] > 0) {
          dropPoint = {
            x: (event.clientX - rect.left - vpt[4]) / vpt[0],
            y: (event.clientY - rect.top - vpt[5]) / vpt[3],
          };
        }
      }
      for (const file of files) {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            void insertImageAt(reader.result, dropPoint);
          }
        };
        reader.readAsDataURL(file);
      }
    };

    return (
      <div
        ref={containerRef}
        data-sandbox-fabric-artboard
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className="relative h-full w-full overflow-hidden bg-muted/40"
      >
        <canvas ref={canvasElRef} className="block" />
        {isDragOver ? (
          <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-primary/70 bg-primary/10 backdrop-blur-xs">
            <span className="rounded-lg bg-popover/95 px-3 py-1.5 text-xs font-medium text-foreground shadow-md">
              <T>Drop image to add to artboard</T>
            </span>
          </div>
        ) : null}
        <div
          data-sandbox-zoom-pill
          className="absolute right-2.5 bottom-2.5 z-10 flex items-center gap-0.5 rounded-lg border border-border/60 bg-popover/90 p-0.5 font-mono text-3xs text-muted-foreground shadow-sm backdrop-blur-sm"
        >
          <span className="px-1.5 opacity-80">
            {artboard.width}×{artboard.height}
          </span>
          <span className="h-3 w-px bg-border/60" />
          <button
            type="button"
            onClick={() => applyZoomPreset("50")}
            aria-label={gt`Zoom 50%`}
            className={`cursor-pointer rounded px-1.5 py-0.5 transition-colors hover:bg-accent/60 hover:text-foreground ${
              zoomPct === 50 ? "bg-accent text-foreground" : ""
            }`}
          >
            50%
          </button>
          <button
            type="button"
            onClick={() => applyZoomPreset("100")}
            aria-label={gt`Zoom 100%`}
            className={`cursor-pointer rounded px-1.5 py-0.5 transition-colors hover:bg-accent/60 hover:text-foreground ${
              zoomPct === 100 ? "bg-accent text-foreground" : ""
            }`}
          >
            100%
          </button>
          <button
            type="button"
            onClick={() => applyZoomPreset("fit")}
            aria-label={gt`Fit canvas`}
            className="cursor-pointer rounded px-1.5 py-0.5 transition-colors hover:bg-accent/60 hover:text-foreground"
          >
            <T>Fit</T>
          </button>
          <span className="h-3 w-px bg-border/60" />
          <span className="px-1.5 tabular-nums text-foreground/85">{zoomPct}%</span>
        </div>
      </div>
    );
  },
);
