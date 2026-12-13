// @effect-diagnostics globalDate:off globalTimers:off - Isolated Electron guest preload runs outside the Effect runtime.
import { ipcRenderer } from "electron";
import type {
  DesktopPreviewDesignComputedStyles,
  DesktopPreviewDesignElementPayload,
  DesktopPreviewDesignLayerNode,
  DesktopPreviewDesignMutation,
  DesktopPreviewDesignPageEntry,
} from "@t3tools/contracts";

import {
  DESIGN_DRAG_COMMIT_CHANNEL,
  DESIGN_MODE_CHANNEL,
  DESIGN_RPC_CHANNEL,
  DESIGN_RPC_RESULT_CHANNEL,
  DESIGN_SELECTED_CHANNEL,
} from "./GuestProtocol.ts";
import { resolveDesignPickTarget } from "./DesignTargetPromotion.ts";
import { pageWorld } from "./PageWorldBridge.ts";
import { extractReactFiberInfo, type ReactFiberInfo } from "./ReactFiberInfo.ts";

const OVERLAY_ATTR = "data-t3code-design-overlay";
const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "LINK", "META", "NOSCRIPT", "HEAD", "BR", "HR"]);
const SKIP_CLASS_PREFIXES = [
  "spine-marketing__",
  "reader-feature__",
  "reader-stage__",
  "reader-social-",
  "reader-bookshare-stage__",
  "public-catalog-",
  "spine-download__",
  "spine-",
];

function humanizeToken(raw: string): string {
  if (!raw) return "";
  let s = raw.trim();
  for (const prefix of SKIP_CLASS_PREFIXES) {
    if (s.startsWith(prefix)) {
      s = s.slice(prefix.length);
      break;
    }
  }
  s = s.replace(/^[a-z0-9]+__/i, "");
  const words = s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return "";
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function elementTextPreview(el: Element, max = 56): string {
  const tag = el.tagName.toLowerCase();
  if (tag === "img") {
    const alt = (el.getAttribute("alt") || "").trim();
    if (alt) return alt.slice(0, max);
    const src = (el.getAttribute("src") || "").split("/").pop()?.split("?")[0] || "";
    return src.slice(0, max);
  }
  if (tag === "input" || tag === "textarea") {
    const val = (el.getAttribute("placeholder") || el.getAttribute("aria-label") || "").trim();
    return val.slice(0, max);
  }
  const direct = (el.textContent || "").replace(/\s+/g, " ").trim();
  if (!direct) return "";
  return direct.length > max ? `${direct.slice(0, max - 1)}…` : direct;
}

function getClassList(el: Element): string[] {
  return typeof el.className === "string"
    ? el.className
        .split(/\s+/)
        .map((c) => c.trim())
        .filter((c) => Boolean(c) && !c.includes(":"))
    : [];
}

function isWrapperElement(el: Element, tag: string, classes: string[], aria: string): boolean {
  if (aria) return false;
  if (tag !== "div" && tag !== "span") return false;
  if (el.id === "root" || el.id === "__next") return false;
  const directText = [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => (n.textContent || "").trim())
    .join("");
  if (directText.length > 0) return false;
  if (classes.length === 0) return true;
  const looksUtilityOnly = classes.every((c) =>
    /^(flex|grid|block|inline|relative|absolute|fixed|sticky|w-|h-|min-|max-|p-|px-|py-|pt-|pb-|pl-|pr-|m-|mx-|my-|mt-|mb-|ml-|mr-|gap-|items-|justify-|overflow-|rounded|border|bg-|text-|z-|inset-)/.test(
      c,
    ),
  );
  return looksUtilityOnly;
}

function classifyElement(el: Element): {
  readonly kind: NonNullable<DesktopPreviewDesignLayerNode["kind"]>;
  readonly displayName: string;
  readonly textPreview: string;
  readonly isWrapper: boolean;
} {
  const tag = el.tagName.toLowerCase();
  const classes = getClassList(el);
  const aria = (el.getAttribute("aria-label") || "").trim();
  const role = (el.getAttribute("role") || "").trim();
  const textPreview = elementTextPreview(el);
  const isWrapper = isWrapperElement(el, tag, classes, aria);

  if (el.id === "root" || el.id === "__next") {
    return { kind: "section", displayName: "App Root", textPreview: "", isWrapper: false };
  }
  if (tag === "nav" || role === "navigation") {
    return { kind: "nav", displayName: aria || "Navigation", textPreview: "", isWrapper: false };
  }
  if (tag === "header") {
    return { kind: "section", displayName: aria || "Header", textPreview: "", isWrapper: false };
  }
  if (tag === "footer") {
    return { kind: "footer", displayName: aria || "Footer", textPreview: "", isWrapper: false };
  }
  if (tag === "main") {
    return {
      kind: "section",
      displayName: aria || "Main Content",
      textPreview: "",
      isWrapper: false,
    };
  }
  if (/^h[1-6]$/.test(tag)) {
    return { kind: "heading", displayName: "Heading", textPreview, isWrapper: false };
  }
  if (tag === "button" || role === "button") {
    return {
      kind: "button",
      displayName: "Button",
      textPreview: textPreview || aria,
      isWrapper: false,
    };
  }
  if (tag === "a") {
    return {
      kind: "link",
      displayName: "Link",
      textPreview: textPreview || aria,
      isWrapper: false,
    };
  }
  if (tag === "img" || tag === "picture") {
    return { kind: "image", displayName: "Image", textPreview, isWrapper: false };
  }
  if (tag === "svg") {
    return { kind: "icon", displayName: aria || "Icon", textPreview: "", isWrapper: false };
  }
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return { kind: "input", displayName: "Input", textPreview, isWrapper: false };
  }
  if (tag === "ul" || tag === "ol") {
    return { kind: "container", displayName: aria || "List", textPreview: "", isWrapper: false };
  }
  if (tag === "li") {
    return { kind: "container", displayName: "List Item", textPreview, isWrapper: false };
  }
  if (tag === "p" || tag === "blockquote" || tag === "figcaption" || tag === "label") {
    return { kind: "text", displayName: "Text", textPreview, isWrapper: false };
  }
  if (tag === "span" && textPreview && el.children.length === 0) {
    return { kind: "text", displayName: "Text", textPreview, isWrapper: false };
  }
  if (tag === "section" || tag === "article") {
    const fromClass = classes.map(humanizeToken).find((n) => n && n.length >= 3);
    const fromId = el.id ? humanizeToken(el.id) : "";
    const name =
      aria ||
      (fromClass && /hero/i.test(fromClass) ? "Hero Section" : fromId || fromClass) ||
      (tag === "article" ? "Article" : "Section");
    return { kind: "section", displayName: name, textPreview: "", isWrapper: false };
  }
  const fromClass = classes.map(humanizeToken).find((n) => n && n.length >= 3);
  const fromId = el.id ? humanizeToken(el.id) : "";
  const label = aria || fromClass || fromId || "Group";
  return {
    kind: "container",
    displayName: label,
    textPreview: el.children.length === 0 ? textPreview : "",
    isWrapper,
  };
}

function buildSelector(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur.nodeType === Node.ELEMENT_NODE && parts.length < 6) {
    let seg = cur.tagName.toLowerCase();
    if (cur.id) {
      seg += `#${CSS.escape(cur.id)}`;
      parts.unshift(seg);
      break;
    }
    const cls = getClassList(cur).slice(0, 2);
    if (cls.length) seg += `.${cls.map((c) => CSS.escape(c)).join(".")}`;
    const parent: Element | null = cur.parentElement;
    if (parent) {
      const sameTag = [...parent.children].filter((child) => child.tagName === cur!.tagName);
      if (sameTag.length > 1) {
        const idx = sameTag.indexOf(cur) + 1;
        if (idx > 0) seg += `:nth-of-type(${idx})`;
      }
    }
    parts.unshift(seg);
    cur = parent;
  }
  return parts.join(" > ");
}

let colorProbeCtx: CanvasRenderingContext2D | null | undefined;

function cssColorToHex(raw: string): string {
  if (!raw || raw === "transparent") return "transparent";
  const m = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (m) {
    const alpha = m[4] !== undefined ? Number(m[4]) : 1;
    if (alpha === 0) return "transparent";
    const hex = [m[1], m[2], m[3]]
      .map((n) =>
        Math.max(0, Math.min(255, Number(n)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
    return `#${hex}`;
  }
  try {
    if (colorProbeCtx === undefined) {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      colorProbeCtx = c.getContext("2d", { willReadFrequently: true });
    }
    if (colorProbeCtx) {
      colorProbeCtx.clearRect(0, 0, 1, 1);
      colorProbeCtx.fillStyle = "rgba(0, 0, 0, 0)";
      colorProbeCtx.fillStyle = raw;
      colorProbeCtx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = colorProbeCtx.getImageData(0, 0, 1, 1).data;
      if (a === 0) return "transparent";
      return `#${[r, g, b].map((n) => (n ?? 0).toString(16).padStart(2, "0")).join("")}`;
    }
  } catch {}
  return raw;
}

function rgbToHex(raw: string): string {
  return cssColorToHex(raw);
}

function parseTransformValues(
  el: Element,
  computedTransform: string,
): { readonly x: number; readonly y: number; readonly scale: number; readonly rotate: number } {
  const inlineTransform = el instanceof HTMLElement ? el.style.transform : "";
  if (inlineTransform && inlineTransform !== "none") {
    let x = 0;
    let y = 0;
    let scale = 100;
    let rotate = 0;
    const tm = inlineTransform.match(/translate\(\s*([-\d.]+)px(?:,\s*([-\d.]+)px)?\s*\)/i);
    if (tm) {
      x = Math.round(Number.parseFloat(tm[1] || "0")) || 0;
      y = Math.round(Number.parseFloat(tm[2] || "0")) || 0;
    }
    const sm = inlineTransform.match(/scale\(\s*([-\d.]+)\s*\)/i);
    if (sm) {
      const s = Number.parseFloat(sm[1] || "1");
      if (Number.isFinite(s)) scale = Math.round(s * 100);
    }
    const rm = inlineTransform.match(/rotate\(\s*([-\d.]+)deg\s*\)/i);
    if (rm) {
      const r = Number.parseFloat(rm[1] || "0");
      if (Number.isFinite(r)) rotate = Math.round(r);
    }
    return { x, y, scale, rotate };
  }
  if (!computedTransform || computedTransform === "none") {
    return { x: 0, y: 0, scale: 100, rotate: 0 };
  }
  const m2d = computedTransform.match(/^matrix\(([^)]+)\)$/);
  if (m2d) {
    const nums = m2d[1]!.split(",").map((v) => Number(v.trim()));
    return {
      x: Math.round(nums[4] || 0),
      y: Math.round(nums[5] || 0),
      scale: Math.round(Math.hypot(nums[0] || 0, nums[1] || 0) * 100) || 100,
      rotate: Math.round((Math.atan2(nums[1] || 0, nums[0] || 1) * 180) / Math.PI) || 0,
    };
  }
  const m3d = computedTransform.match(/^matrix3d\(([^)]+)\)$/);
  if (m3d) {
    const nums = m3d[1]!.split(",").map((v) => Number(v.trim()));
    return {
      x: Math.round(nums[12] || 0),
      y: Math.round(nums[13] || 0),
      scale: 100,
      rotate: 0,
    };
  }
  return { x: 0, y: 0, scale: 100, rotate: 0 };
}

function isElementHidden(el: Element): boolean {
  return (
    el.getAttribute("data-sandbox-hidden") === "true" ||
    (el instanceof HTMLElement && el.style.display === "none") ||
    el.classList.contains("hidden") ||
    window.getComputedStyle(el).display === "none"
  );
}

function readComputedStyles(el: Element): DesktopPreviewDesignComputedStyles {
  const cs = window.getComputedStyle(el);
  const tr = parseTransformValues(el, cs.transform);
  const roundPx = (v: string) => {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) ? `${Math.round(n)}px` : v;
  };
  const fontSizePx = Number.parseFloat(cs.fontSize || "16") || 16;
  let lineHeight = "normal";
  if (cs.lineHeight && cs.lineHeight !== "normal") {
    const lhPx = Number.parseFloat(cs.lineHeight);
    if (Number.isFinite(lhPx) && fontSizePx > 0) {
      lineHeight = String(Number((lhPx / fontSizePx).toFixed(2)));
    }
  }
  let letterSpacing = "0em";
  if (cs.letterSpacing && cs.letterSpacing !== "normal") {
    const lsPx = Number.parseFloat(cs.letterSpacing);
    if (Number.isFinite(lsPx) && fontSizePx > 0) {
      letterSpacing = `${Number((lsPx / fontSizePx).toFixed(3))}em`;
    }
  }
  let gridColumns: number | undefined;
  if (cs.display.includes("grid") && cs.gridTemplateColumns && cs.gridTemplateColumns !== "none") {
    const cols = cs.gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length;
    if (cols >= 1) gridColumns = cols;
  }
  return {
    display: cs.display || "block",
    flexDirection: cs.flexDirection || "row",
    flexWrap: cs.flexWrap || "nowrap",
    alignItems: cs.alignItems || "stretch",
    justifyContent: cs.justifyContent || "flex-start",
    ...(gridColumns !== undefined ? { gridColumns } : {}),
    fontFamily: cs.fontFamily || "",
    fontSize: roundPx(cs.fontSize),
    fontWeight: cs.fontWeight,
    lineHeight,
    letterSpacing,
    textAlign: cs.textAlign || "left",
    color: rgbToHex(cs.color),
    backgroundColor: rgbToHex(cs.backgroundColor),
    padding: roundPx(cs.paddingTop),
    paddingX: roundPx(cs.paddingLeft),
    paddingY: roundPx(cs.paddingTop),
    margin: roundPx(cs.marginTop),
    marginX: roundPx(cs.marginLeft),
    marginY: roundPx(cs.marginTop),
    gap: cs.gap && cs.gap !== "normal" ? roundPx(cs.gap) : "0px",
    borderRadius: roundPx(cs.borderTopLeftRadius),
    borderWidth: cs.borderTopStyle === "none" ? "0px" : roundPx(cs.borderTopWidth || "0px"),
    borderColor: rgbToHex(cs.borderTopColor),
    boxShadow: cs.boxShadow || "none",
    opacity: String(Number(Number.parseFloat(cs.opacity || "1").toFixed(2))),
    width: el instanceof HTMLElement && el.style.width ? el.style.width : "auto",
    height: el instanceof HTMLElement && el.style.height ? el.style.height : "auto",
    position: cs.position || "static",
    overflow: cs.overflow || "visible",
    objectFit: cs.objectFit || "fill",
    translateX: tr.x,
    translateY: tr.y,
    scale: tr.scale,
    rotate: tr.rotate,
  };
}

function readReactFiberInfo(el: Element): ReactFiberInfo {
  try {
    const fromPage = pageWorld?.reactFiberInfo?.(el);
    if (fromPage && typeof fromPage === "object") {
      const componentName =
        typeof fromPage.componentName === "string" && fromPage.componentName.trim()
          ? fromPage.componentName.trim()
          : null;
      const rawSource = fromPage.source;
      const source =
        rawSource &&
        typeof rawSource === "object" &&
        typeof rawSource.file === "string" &&
        rawSource.file.trim() &&
        typeof rawSource.line === "number" &&
        Number.isFinite(rawSource.line) &&
        rawSource.line >= 1
          ? {
              file: rawSource.file.trim(),
              line: Math.floor(rawSource.line),
              col:
                typeof rawSource.col === "number" &&
                Number.isFinite(rawSource.col) &&
                rawSource.col >= 1
                  ? Math.floor(rawSource.col)
                  : 1,
            }
          : null;
      if (componentName || source) {
        return { componentName, source };
      }
    }
  } catch {}
  return extractReactFiberInfo(el);
}

function buildElementPayload(el: Element): DesktopPreviewDesignElementPayload {
  const tag = el.tagName.toLowerCase();
  const cls = getClassList(el).slice(0, 2);
  const info = classifyElement(el);
  const reactInfo = readReactFiberInfo(el);
  const rawLabel = cls.length ? `${tag}.${cls[0]}` : el.id ? `${tag}#${el.id}` : tag;
  const selector = buildSelector(el);
  const rawText =
    el instanceof HTMLElement && typeof el.innerText === "string" && el.innerText.trim()
      ? el.innerText
      : el.textContent || "";
  const textContent = rawText.replace(/\s+/g, " ").trim().slice(0, 240);
  const alt = (el.getAttribute("alt") || "").trim().slice(0, 240);
  return {
    label: rawLabel,
    displayName: info.displayName,
    kind: info.kind,
    tagName: tag,
    componentName: reactInfo.componentName,
    className: typeof el.className === "string" ? el.className : null,
    alt: alt || null,
    textContent: textContent || null,
    selector,
    breadcrumb: selector.split(" > ").filter(Boolean),
    source: reactInfo.source,
    computedStyles: readComputedStyles(el),
  };
}

function inspectDesignLayers(): {
  readonly layers: ReadonlyArray<DesktopPreviewDesignLayerNode>;
  readonly pages: ReadonlyArray<DesktopPreviewDesignPageEntry>;
} {
  let count = 0;
  const MAX_NODES = 220;
  const MAX_DEPTH = 8;

  const walk = (el: Element, depth: number): DesktopPreviewDesignLayerNode | null => {
    if (count >= MAX_NODES || depth > MAX_DEPTH) return null;
    if (SKIP_TAGS.has(el.tagName) || el.hasAttribute(OVERLAY_ATTR)) return null;
    count += 1;
    const tag = el.tagName.toLowerCase();
    const cls = getClassList(el);
    const label = el.id ? `${tag}#${el.id}` : cls[0] ? `${tag}.${cls[0]}` : tag;
    const info = classifyElement(el);
    const children: DesktopPreviewDesignLayerNode[] = [];
    for (const child of el.children) {
      const node = walk(child, depth + 1);
      if (node) children.push(node);
    }
    return {
      id: `n-${count}`,
      label,
      tag,
      displayName: info.displayName,
      kind: info.kind,
      ...(info.textPreview ? { textPreview: info.textPreview } : {}),
      isWrapper: info.isWrapper,
      tagName: tag,
      selector: buildSelector(el),
      ...(children.length > 0 ? { children } : {}),
    };
  };

  const root =
    document.getElementById("root") ?? document.getElementById("__next") ?? document.body;
  const layers: DesktopPreviewDesignLayerNode[] = [];
  if (root) {
    const walked = walk(root, 0);
    if (walked) layers.push(walked);
  }

  const seen = new Set<string>();
  const pages: DesktopPreviewDesignPageEntry[] = [];
  const currentPath = window.location.pathname || "/";
  seen.add(currentPath);
  pages.push({ path: currentPath, label: currentPath === "/" ? "Home" : currentPath });
  for (const anchor of document.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href") || "";
    if (!href.startsWith("/") || href.startsWith("//") || seen.has(href)) continue;
    seen.add(href);
    const label = (anchor.textContent || "").trim().slice(0, 32) || href;
    pages.push({ path: href, label });
    if (pages.length >= 24) break;
  }
  return { layers, pages };
}

let designActive = false;
let designDragMode: "blocks" | "freeform" = "blocks";
let overlayHost: HTMLDivElement | null = null;
let hoverBoxEl: HTMLDivElement | null = null;
let hoverLabelEl: HTMLSpanElement | null = null;
let selectBoxEl: HTMLDivElement | null = null;
let selectLabelEl: HTMLSpanElement | null = null;
let parentBoundsEl: HTMLDivElement | null = null;
let parentBadgeEl: HTMLSpanElement | null = null;
let dropLineEl: HTMLDivElement | null = null;

let hoveredEl: Element | null = null;
let selectedEl: Element | null = null;
let selectedSelector: string | null = null;
let syncRafId: number | null = null;
let rootResizeObserver: ResizeObserver | null = null;
let selectedResizeObserver: ResizeObserver | null = null;
let domMutationObserver: MutationObserver | null = null;

function setSelectedElement(el: Element | null, nextSelector?: string | null): void {
  selectedResizeObserver?.disconnect();
  selectedEl = el;
  selectedSelector = el ? (nextSelector ?? buildSelector(el)) : null;
  if (designActive && el && el.isConnected && selectedResizeObserver) {
    try {
      selectedResizeObserver.observe(el);
    } catch {}
  }
}

interface CachedBlockSibling {
  readonly el: Element;
  readonly index: number;
  readonly rect: DOMRect;
}

const DYNAMIC_LIST_BLOCKED_REASON =
  "This element is rendered inside a repeated list (.map()), so reordering it in JSX cannot be saved automatically. You can still restyle it here, or ask AI to reorder the list data.";

type ResolvedBlockDrop =
  | {
      readonly kind: "sibling";
      readonly slot: number;
      readonly toIndex: number;
    }
  | {
      readonly kind: "cross";
      readonly anchor: Element;
      readonly place: "before" | "after" | "inside";
      readonly axis: "x" | "y";
    };

let dragState:
  | {
      readonly kind: "freeform";
      readonly el: HTMLElement;
      readonly startX: number;
      readonly startY: number;
      readonly baseTx: number;
      readonly baseTy: number;
      dragging: boolean;
      lastTx: number;
      lastTy: number;
      readonly previousHtml?: string | undefined;
    }
  | {
      readonly kind: "blocks";
      readonly el: HTMLElement;
      readonly parent: HTMLElement;
      readonly parentRect: DOMRect;
      readonly siblings: ReadonlyArray<CachedBlockSibling>;
      readonly fromIndex: number;
      readonly axis: "x" | "y";
      readonly isDynamic: boolean;
      readonly startX: number;
      readonly startY: number;
      readonly savedOpacity: string;
      dragging: boolean;
      targetSlot: number;
      toIndex: number;
      dropTarget: ResolvedBlockDrop | null;
      readonly previousHtml?: string | undefined;
    }
  | null = null;

function serializeArtboardDocumentHtml(): string | undefined {
  if (!document.querySelector('[data-sandbox-artboard="true"]')) return undefined;
  const clone = document.documentElement.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(`[${OVERLAY_ATTR}]`).forEach((node) => node.remove());
  return `<!doctype html>\n${clone.outerHTML}`;
}

function ensureOverlayHost(): void {
  if (overlayHost && overlayHost.isConnected) return;
  const host = document.createElement("div");
  host.setAttribute(OVERLAY_ATTR, "1");
  host.style.cssText =
    "position:fixed;inset:0;pointer-events:none;z-index:2147483645;contain:layout style;";
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    .box { position:fixed; box-sizing:border-box; pointer-events:none; border-radius:2px; display:none; }
    .hover { border:1px dashed #38bdf8; background:rgba(56,189,248,0.08); }
    .select { border:2px solid #3b82f6; background:rgba(59,130,246,0.10); }
    .parent-bounds { position:fixed; box-sizing:border-box; pointer-events:none; border:1.5px dashed rgba(99,102,241,0.55); background:rgba(99,102,241,0.04); border-radius:4px; display:none; }
    .parent-bounds.inside { border:2px dashed #3b82f6; background:rgba(59,130,246,0.12); }
    .parent-bounds .badge { background:#4f46e5; }
    .parent-bounds.inside .badge { background:#2563eb; }
    .drop-line { position:fixed; pointer-events:none; background:#3b82f6; border-radius:2px; box-shadow:0 0 0 1px rgba(255,255,255,0.75); display:none; }
    .badge { position:absolute; top:-18px; left:0; max-width:210px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; border-radius:2px; padding:1px 5px; font:500 10px/14px ui-monospace,SFMono-Regular,Menlo,monospace; color:#fff; }
    .hover .badge { background:#0284c7; }
    .select .badge { background:#2563eb; }
  `;
  const pBounds = document.createElement("div");
  pBounds.className = "parent-bounds";
  const pBadge = document.createElement("span");
  pBadge.className = "badge";
  pBounds.appendChild(pBadge);

  const dLine = document.createElement("div");
  dLine.className = "drop-line";

  const hBox = document.createElement("div");
  hBox.className = "box hover";
  const hLabel = document.createElement("span");
  hLabel.className = "badge";
  hBox.appendChild(hLabel);

  const sBox = document.createElement("div");
  sBox.className = "box select";
  const sLabel = document.createElement("span");
  sLabel.className = "badge";
  sBox.appendChild(sLabel);

  shadow.append(style, pBounds, hBox, sBox, dLine);
  (document.documentElement || document.body).appendChild(host);
  overlayHost = host;
  hoverBoxEl = hBox;
  hoverLabelEl = hLabel;
  selectBoxEl = sBox;
  selectLabelEl = sLabel;
  parentBoundsEl = pBounds;
  parentBadgeEl = pBadge;
  dropLineEl = dLine;
}

function hideBlockDragOverlays(): void {
  if (parentBoundsEl) {
    parentBoundsEl.style.display = "none";
    parentBoundsEl.classList.remove("inside");
  }
  if (parentBadgeEl) parentBadgeEl.textContent = "";
  if (dropLineEl) dropLineEl.style.display = "none";
}

function detectContainerAxis(
  parent: HTMLElement,
  siblings: ReadonlyArray<CachedBlockSibling>,
): "x" | "y" {
  const cs = window.getComputedStyle(parent);
  if (cs.display.includes("flex")) {
    return cs.flexDirection.startsWith("row") ? "x" : "y";
  }
  if (siblings.length >= 2) {
    const first = siblings[0]!.rect;
    const second = siblings[1]!.rect;
    const dx = Math.abs(second.left + second.width / 2 - (first.left + first.width / 2));
    const dy = Math.abs(second.top + second.height / 2 - (first.top + first.height / 2));
    return dx > dy ? "x" : "y";
  }
  return "y";
}

function detectDynamicSiblings(siblings: ReadonlyArray<CachedBlockSibling>): boolean {
  if (siblings.length < 2) return false;
  const seen = new Set<string>();
  for (const sib of siblings) {
    const info = readReactFiberInfo(sib.el);
    if (!info.source) continue;
    const key = `${info.source.file}:${info.source.line}:${info.source.col}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  return false;
}

function computeDropSlot(
  siblings: ReadonlyArray<CachedBlockSibling>,
  axis: "x" | "y",
  clientX: number,
  clientY: number,
): number {
  for (let i = 0; i < siblings.length; i += 1) {
    const r = siblings[i]!.rect;
    const mid = axis === "x" ? r.left + r.width / 2 : r.top + r.height / 2;
    const pos = axis === "x" ? clientX : clientY;
    if (pos < mid) return i;
  }
  return siblings.length;
}

function renderBlockDragOverlays(
  parentRect: DOMRect,
  siblings: ReadonlyArray<CachedBlockSibling>,
  axis: "x" | "y",
  slot: number,
): void {
  if (!parentBoundsEl || !dropLineEl) return;
  syncOverlayHostZoom();
  const hostZoom = readCssZoom(overlayHost);

  parentBoundsEl.classList.remove("inside");
  parentBoundsEl.style.display = "block";
  parentBoundsEl.style.left = `${parentRect.left / hostZoom}px`;
  parentBoundsEl.style.top = `${parentRect.top / hostZoom}px`;
  parentBoundsEl.style.width = `${Math.max(2, parentRect.width / hostZoom)}px`;
  parentBoundsEl.style.height = `${Math.max(2, parentRect.height / hostZoom)}px`;
  if (parentBadgeEl) {
    parentBadgeEl.textContent = "";
  }

  if (siblings.length === 0) {
    dropLineEl.style.display = "none";
    return;
  }

  const prev = slot > 0 ? siblings[slot - 1]!.rect : null;
  const next = slot < siblings.length ? siblings[slot]!.rect : null;
  dropLineEl.style.display = "block";
  if (axis === "x") {
    const x =
      prev && next
        ? (prev.right + next.left) / 2
        : next
          ? next.left - 2
          : prev
            ? prev.right + 2
            : parentRect.left;
    const refRect = next ?? prev ?? parentRect;
    dropLineEl.style.left = `${(x - 1) / hostZoom}px`;
    dropLineEl.style.top = `${refRect.top / hostZoom}px`;
    dropLineEl.style.width = `${Math.max(2, 2 / hostZoom)}px`;
    dropLineEl.style.height = `${Math.max(12, refRect.height / hostZoom)}px`;
  } else {
    const y =
      prev && next
        ? (prev.bottom + next.top) / 2
        : next
          ? next.top - 2
          : prev
            ? prev.bottom + 2
            : parentRect.top;
    const refRect = next ?? prev ?? parentRect;
    dropLineEl.style.left = `${refRect.left / hostZoom}px`;
    dropLineEl.style.top = `${(y - 1) / hostZoom}px`;
    dropLineEl.style.width = `${Math.max(12, refRect.width / hostZoom)}px`;
    dropLineEl.style.height = `${Math.max(2, 2 / hostZoom)}px`;
  }
}

function readCssZoom(el: Element | null): number {
  if (!el) return 1;
  const nativeZoom = (el as Element & { readonly currentCSSZoom?: number }).currentCSSZoom;
  if (typeof nativeZoom === "number" && Number.isFinite(nativeZoom) && nativeZoom > 0) {
    return nativeZoom;
  }
  try {
    const parsed = Number.parseFloat(window.getComputedStyle(el).zoom || "1");
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  } catch {}
  return 1;
}

function readArtboardTransformScale(el: Element | null): number {
  if (!el) return 1;
  try {
    const artboard = el.closest('[data-sandbox-artboard="true"]');
    if (!(artboard instanceof HTMLElement) || artboard.offsetWidth <= 0) return 1;
    const rect = artboard.getBoundingClientRect();
    const artboardZoom = readCssZoom(artboard);
    const scale = rect.width / (artboard.offsetWidth * artboardZoom);
    return Number.isFinite(scale) && scale > 0.05 && scale < 10 ? scale : 1;
  } catch {
    return 1;
  }
}

function readElementEffectiveScale(el: Element | null): number {
  return readCssZoom(el) * readArtboardTransformScale(el);
}

function syncOverlayHostZoom(): void {
  if (!overlayHost) return;
  const parentZoom = readCssZoom(overlayHost.parentElement ?? document.documentElement);
  overlayHost.style.zoom = parentZoom !== 1 ? String(1 / parentZoom) : "";
}

function positionBox(
  box: HTMLDivElement | null,
  labelEl: HTMLSpanElement | null,
  el: Element | null,
): void {
  if (!box || !labelEl) return;
  if (!el || !el.isConnected) {
    box.style.display = "none";
    return;
  }
  const rect = el.getBoundingClientRect();
  const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
  const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
  if (
    rect.width <= 0 ||
    rect.height <= 0 ||
    rect.bottom <= 0 ||
    rect.top >= viewportHeight ||
    rect.right <= 0 ||
    rect.left >= viewportWidth
  ) {
    box.style.display = "none";
    return;
  }
  syncOverlayHostZoom();
  const hostZoom = readCssZoom(overlayHost);
  box.style.display = "block";
  box.style.left = `${rect.left / hostZoom}px`;
  box.style.top = `${rect.top / hostZoom}px`;
  box.style.width = `${Math.max(2, rect.width / hostZoom)}px`;
  box.style.height = `${Math.max(2, rect.height / hostZoom)}px`;
  labelEl.style.top = rect.top < 20 ? "2px" : "-18px";
  const info = classifyElement(el);
  labelEl.textContent = info.displayName;
}

function syncOverlayBoxesNow(): void {
  if (!designActive) return;
  ensureOverlayHost();
  positionBox(hoverBoxEl, hoverLabelEl, hoveredEl === selectedEl ? null : hoveredEl);
  positionBox(selectBoxEl, selectLabelEl, selectedEl);
}

function scheduleOverlaySync(): void {
  if (syncRafId !== null) return;
  syncRafId = window.requestAnimationFrame(() => {
    syncRafId = null;
    syncOverlayBoxesNow();
  });
}

function elementAtPointRaw(clientX: number, clientY: number): Element | null {
  const raw = document.elementFromPoint(clientX, clientY);
  if (!raw || raw.closest(`[${OVERLAY_ATTR}]`)) return null;
  if (raw === document.documentElement || raw === document.body) return null;
  return raw;
}

function elementAtPoint(clientX: number, clientY: number, drillDown = false): Element | null {
  const raw = elementAtPointRaw(clientX, clientY);
  return resolveDesignPickTarget(raw, {
    drillDown,
    currentSelected: selectedEl,
  });
}

function isPointInsideElement(el: Element, x: number, y: number): boolean {
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

let inlineEditState: {
  readonly el: HTMLElement;
  readonly initialText: string;
  readonly prevContentEditable: string | null;
  readonly prevOutline: string;
  readonly prevCursor: string;
  readonly previousHtml?: string | undefined;
} | null = null;

const INLINE_TEXT_TAGS = new Set([
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "P",
  "SPAN",
  "A",
  "BUTTON",
  "LABEL",
  "LI",
  "STRONG",
  "EM",
  "SMALL",
  "B",
  "I",
]);

function isInlineEditableTextElement(el: Element): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.hasAttribute("data-sandbox-artboard") || el.hasAttribute("data-sandbox-artboard-canvas")) {
    return false;
  }
  if (INLINE_TEXT_TAGS.has(el.tagName)) return true;
  return (
    el.children.length === 0 &&
    typeof el.textContent === "string" &&
    el.textContent.trim().length > 0 &&
    el.textContent.trim().length <= 240
  );
}

function finishInlineTextEdit(commit: boolean): void {
  const current = inlineEditState;
  if (!current) return;
  inlineEditState = null;
  current.el.removeEventListener("keydown", onInlineEditKeyDown, true);
  current.el.removeEventListener("blur", onInlineEditBlur, true);
  if (current.prevContentEditable === null) {
    current.el.removeAttribute("contenteditable");
  } else {
    current.el.setAttribute("contenteditable", current.prevContentEditable);
  }
  current.el.style.outline = current.prevOutline;
  current.el.style.cursor = current.prevCursor;
  if (!commit) {
    current.el.textContent = current.initialText;
    scheduleOverlaySync();
    return;
  }
  const nextText = (current.el.textContent ?? "").trim();
  if (nextText === current.initialText) {
    scheduleOverlaySync();
    return;
  }
  setSelectedElement(current.el);
  scheduleOverlaySync();
  const documentHtml = serializeArtboardDocumentHtml();
  ipcRenderer.send(DESIGN_DRAG_COMMIT_CHANNEL, {
    kind: "text",
    selector: buildSelector(current.el),
    translateX: 0,
    translateY: 0,
    ...(current.previousHtml ? { previousHtml: current.previousHtml } : {}),
    ...(documentHtml ? { documentHtml } : {}),
    element: buildElementPayload(current.el),
  });
}

function onInlineEditBlur(): void {
  finishInlineTextEdit(true);
}

function onInlineEditKeyDown(event: KeyboardEvent): void {
  if (!inlineEditState) return;
  event.stopPropagation();
  if (event.key === "Escape") {
    event.preventDefault();
    finishInlineTextEdit(false);
    return;
  }
  const isSingleLine = inlineEditState.el.tagName !== "P";
  if (event.key === "Enter" && (isSingleLine || event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    finishInlineTextEdit(true);
  }
}

function startInlineTextEdit(el: HTMLElement): void {
  if (inlineEditState?.el === el) return;
  if (inlineEditState) finishInlineTextEdit(true);
  const previousHtml = serializeArtboardDocumentHtml();
  const initialText = el.textContent ?? "";
  const prevContentEditable = el.getAttribute("contenteditable");
  const prevOutline = el.style.outline;
  const prevCursor = el.style.cursor;
  inlineEditState = {
    el,
    initialText,
    prevContentEditable,
    prevOutline,
    prevCursor,
    previousHtml,
  };
  el.setAttribute("contenteditable", "true");
  el.style.outline = "none";
  el.style.cursor = "text";
  el.addEventListener("keydown", onInlineEditKeyDown, true);
  el.addEventListener("blur", onInlineEditBlur, true);
  el.focus();
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  } catch {
    // ignore selection errors
  }
  scheduleOverlaySync();
}

function resolveBlockDragDrop(
  drag: Extract<NonNullable<typeof dragState>, { readonly kind: "blocks" }>,
  clientX: number,
  clientY: number,
): ResolvedBlockDrop | null {
  const hits = document.elementsFromPoint(clientX, clientY);
  const hit = hits.find(
    (node) =>
      node instanceof Element &&
      !node.closest(`[${OVERLAY_ATTR}]`) &&
      node.tagName !== "HTML" &&
      !SKIP_TAGS.has(node.tagName) &&
      node !== drag.el &&
      !drag.el.contains(node),
  );
  if (!hit) {
    if (drag.siblings.length > 1) {
      const slot = computeDropSlot(drag.siblings, drag.axis, clientX, clientY);
      const toIndex = slot > drag.fromIndex ? slot - 1 : slot;
      return { kind: "sibling", slot, toIndex };
    }
    return null;
  }

  const isVisualChild = (node: Element) =>
    !SKIP_TAGS.has(node.tagName) && !node.hasAttribute(OVERLAY_ATTR) && node !== drag.el;

  const axisOf = (container: Element | null): "x" | "y" => {
    if (!(container instanceof HTMLElement)) return "y";
    const cs = window.getComputedStyle(container);
    if (cs.display.includes("flex")) {
      return cs.flexDirection.startsWith("row") ? "x" : "y";
    }
    const kids = [...container.children].filter(isVisualChild);
    if (kids.length >= 2) {
      const a = kids[0]!.getBoundingClientRect();
      const b = kids[1]!.getBoundingClientRect();
      return Math.abs(b.left + b.width / 2 - (a.left + a.width / 2)) >
        Math.abs(b.top + b.height / 2 - (a.top + a.height / 2))
        ? "x"
        : "y";
    }
    return "y";
  };

  if (hit === drag.parent) {
    if (drag.siblings.length > 1) {
      const slot = computeDropSlot(drag.siblings, drag.axis, clientX, clientY);
      const toIndex = slot > drag.fromIndex ? slot - 1 : slot;
      return { kind: "sibling", slot, toIndex };
    }
    return null;
  }

  if (hit === document.body) {
    return { kind: "cross", anchor: document.body, place: "inside", axis: "y" };
  }

  const rect = hit.getBoundingClientRect();
  const isSibling = hit.parentElement === drag.parent;

  if (isSibling) {
    if (LEGO_CONTAINER_TAGS.has(hit.tagName)) {
      const kids = [...hit.children].filter(isVisualChild);
      const dim = drag.axis === "x" ? rect.width : rect.height;
      const edgePad = kids.length === 0 ? Math.min(10, dim * 0.15) : Math.min(18, dim * 0.25);
      const insideInterior =
        dim >= 24 &&
        (drag.axis === "x"
          ? clientX >= rect.left + edgePad && clientX <= rect.right - edgePad
          : clientY >= rect.top + edgePad && clientY <= rect.bottom - edgePad);
      if (insideInterior) {
        return { kind: "cross", anchor: hit, place: "inside", axis: axisOf(hit) };
      }
    }
    if (drag.siblings.length > 1) {
      const slot = computeDropSlot(drag.siblings, drag.axis, clientX, clientY);
      const toIndex = slot > drag.fromIndex ? slot - 1 : slot;
      return { kind: "sibling", slot, toIndex };
    }
    return null;
  }

  const parentAxis = axisOf(hit.parentElement);
  if (LEGO_CONTAINER_TAGS.has(hit.tagName)) {
    const kids = [...hit.children].filter(isVisualChild);
    if (kids.length === 0) {
      return { kind: "cross", anchor: hit, place: "inside", axis: axisOf(hit) };
    }
    const dim = parentAxis === "x" ? rect.width : rect.height;
    const edgePad = Math.min(16, dim * 0.22);
    const insideInterior =
      dim >= 24 &&
      (parentAxis === "x"
        ? clientX >= rect.left + edgePad && clientX <= rect.right - edgePad
        : clientY >= rect.top + edgePad && clientY <= rect.bottom - edgePad);
    if (insideInterior) {
      return { kind: "cross", anchor: hit, place: "inside", axis: axisOf(hit) };
    }
  }

  const place: "before" | "after" =
    parentAxis === "x"
      ? clientX < rect.left + rect.width / 2
        ? "before"
        : "after"
      : clientY < rect.top + rect.height / 2
        ? "before"
        : "after";

  if (hit.parentElement === drag.parent) {
    if (place === "before" && drag.el.nextElementSibling === hit) return null;
    if (place === "after" && drag.el.previousElementSibling === hit) return null;
  }

  return { kind: "cross", anchor: hit, place, axis: parentAxis };
}

function renderCrossContainerDropOverlays(
  anchor: Element,
  place: "before" | "after" | "inside",
  axis: "x" | "y",
  draggedEl: Element,
): void {
  if (!parentBoundsEl || !dropLineEl) return;
  syncOverlayHostZoom();
  const hostZoom = readCssZoom(overlayHost);
  const rect = anchor.getBoundingClientRect();
  const anchorLabel = classifyElement(anchor).displayName;

  if (place === "inside") {
    parentBoundsEl.classList.add("inside");
    parentBoundsEl.style.display = "block";
    parentBoundsEl.style.left = `${rect.left / hostZoom}px`;
    parentBoundsEl.style.top = `${rect.top / hostZoom}px`;
    parentBoundsEl.style.width = `${Math.max(2, rect.width / hostZoom)}px`;
    parentBoundsEl.style.height = `${Math.max(2, rect.height / hostZoom)}px`;
    if (parentBadgeEl) {
      parentBadgeEl.style.top = rect.top < 20 ? "2px" : "-18px";
      parentBadgeEl.textContent = `Inside ${anchorLabel}`;
    }

    const visualChildren = [...anchor.children].filter(
      (child) =>
        !SKIP_TAGS.has(child.tagName) && !child.hasAttribute(OVERLAY_ATTR) && child !== draggedEl,
    );
    const lastChild = visualChildren.at(-1);
    if (lastChild) {
      const lastRect = lastChild.getBoundingClientRect();
      dropLineEl.style.display = "block";
      if (axis === "x") {
        dropLineEl.style.left = `${(lastRect.right + 2) / hostZoom}px`;
        dropLineEl.style.top = `${lastRect.top / hostZoom}px`;
        dropLineEl.style.width = `${Math.max(2, 2.5 / hostZoom)}px`;
        dropLineEl.style.height = `${Math.max(12, lastRect.height / hostZoom)}px`;
      } else {
        dropLineEl.style.left = `${lastRect.left / hostZoom}px`;
        dropLineEl.style.top = `${(lastRect.bottom + 2) / hostZoom}px`;
        dropLineEl.style.width = `${Math.max(12, lastRect.width / hostZoom)}px`;
        dropLineEl.style.height = `${Math.max(2, 2.5 / hostZoom)}px`;
      }
    } else {
      dropLineEl.style.display = "none";
    }
    return;
  }

  parentBoundsEl.classList.remove("inside");
  const containerRect = anchor.parentElement?.getBoundingClientRect();
  if (containerRect) {
    parentBoundsEl.style.display = "block";
    parentBoundsEl.style.left = `${containerRect.left / hostZoom}px`;
    parentBoundsEl.style.top = `${containerRect.top / hostZoom}px`;
    parentBoundsEl.style.width = `${Math.max(2, containerRect.width / hostZoom)}px`;
    parentBoundsEl.style.height = `${Math.max(2, containerRect.height / hostZoom)}px`;
    if (parentBadgeEl) {
      parentBadgeEl.style.top = containerRect.top < 20 ? "2px" : "-18px";
      parentBadgeEl.textContent = `${place === "before" ? "Before" : "After"} ${anchorLabel}`;
    }
  } else {
    parentBoundsEl.style.display = "none";
  }

  dropLineEl.style.display = "block";
  if (axis === "x") {
    const x = place === "before" ? rect.left - 1 : rect.right + 1;
    dropLineEl.style.left = `${x / hostZoom}px`;
    dropLineEl.style.top = `${rect.top / hostZoom}px`;
    dropLineEl.style.width = `${Math.max(2, 2.5 / hostZoom)}px`;
    dropLineEl.style.height = `${Math.max(12, rect.height / hostZoom)}px`;
  } else {
    const y = place === "before" ? rect.top - 1 : rect.bottom + 1;
    dropLineEl.style.left = `${rect.left / hostZoom}px`;
    dropLineEl.style.top = `${y / hostZoom}px`;
    dropLineEl.style.width = `${Math.max(12, rect.width / hostZoom)}px`;
    dropLineEl.style.height = `${Math.max(2, 2.5 / hostZoom)}px`;
  }
}

function onPointerMove(event: PointerEvent): void {
  if (!designActive) return;
  if (inlineEditState) return;
  if (dragState) {
    const dx = event.clientX - dragState.startX;
    const dy = event.clientY - dragState.startY;
    if (dragState.dragging || Math.hypot(dx, dy) > 5) {
      if (!dragState.dragging && dragState.kind === "blocks") {
        dragState.el.style.opacity = "0.45";
      }
      dragState.dragging = true;
      if (dragState.kind === "blocks") {
        if (!dragState.isDynamic) {
          const drop = resolveBlockDragDrop(dragState, event.clientX, event.clientY);
          dragState.dropTarget = drop;
          if (drop?.kind === "sibling") {
            dragState.targetSlot = drop.slot;
            dragState.toIndex = drop.toIndex;
            renderBlockDragOverlays(
              dragState.parentRect,
              dragState.siblings,
              dragState.axis,
              drop.slot,
            );
          } else if (drop?.kind === "cross") {
            renderCrossContainerDropOverlays(drop.anchor, drop.place, drop.axis, dragState.el);
          } else {
            hideBlockDragOverlays();
          }
        }
        hoveredEl = null;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const elZoom = readElementEffectiveScale(dragState.el);
      const nextTx = Math.round(dragState.baseTx + dx / elZoom);
      const nextTy = Math.round(dragState.baseTy + dy / elZoom);
      dragState.lastTx = nextTx;
      dragState.lastTy = nextTy;
      if (window.getComputedStyle(dragState.el).display === "inline") {
        dragState.el.style.display = "inline-block";
      }
      dragState.el.style.transform = `translate(${nextTx}px, ${nextTy}px)`;
      hoveredEl = null;
      scheduleOverlaySync();
      event.preventDefault();
      event.stopPropagation();
    }
    return;
  }
  const hit = elementAtPoint(event.clientX, event.clientY);
  if (hit !== hoveredEl) {
    hoveredEl = hit;
    scheduleOverlaySync();
  }
}

function onPointerDown(event: PointerEvent): void {
  if (!designActive || event.button !== 0) return;
  if (inlineEditState) {
    const targetNode = event.target;
    if (targetNode instanceof Node && inlineEditState.el.contains(targetNode)) {
      return;
    }
    finishInlineTextEdit(true);
  }
  event.preventDefault();
  event.stopPropagation();

  if (event.detail >= 2) {
    dragState = null;
    hideBlockDragOverlays();
    const innerHit =
      selectedEl &&
      selectedEl.isConnected &&
      isPointInsideElement(selectedEl, event.clientX, event.clientY) &&
      isInlineEditableTextElement(selectedEl)
        ? selectedEl
        : elementAtPoint(event.clientX, event.clientY, true);
    if (innerHit) {
      setSelectedElement(innerHit);
      hoveredEl = null;
      scheduleOverlaySync();
      ipcRenderer.send(DESIGN_SELECTED_CHANNEL, buildElementPayload(innerHit));
      if (isInlineEditableTextElement(innerHit)) {
        startInlineTextEdit(innerHit);
      }
    }
    return;
  }

  if (
    selectedEl &&
    selectedEl.isConnected &&
    selectedEl instanceof HTMLElement &&
    isPointInsideElement(selectedEl, event.clientX, event.clientY)
  ) {
    if (designDragMode === "blocks") {
      const parent = selectedEl.parentElement;
      if (parent) {
        const visualChildren = [...parent.children].filter(
          (child) => !SKIP_TAGS.has(child.tagName) && !child.hasAttribute(OVERLAY_ATTR),
        );
        const siblings: CachedBlockSibling[] = visualChildren.map((el, index) => ({
          el,
          index,
          rect: el.getBoundingClientRect(),
        }));
        const fromIndex = siblings.findIndex((s) => s.el === selectedEl);
        if (fromIndex >= 0) {
          dragState = {
            kind: "blocks",
            el: selectedEl,
            parent,
            parentRect: parent.getBoundingClientRect(),
            siblings,
            fromIndex,
            axis: detectContainerAxis(parent, siblings),
            isDynamic: detectDynamicSiblings(siblings),
            startX: event.clientX,
            startY: event.clientY,
            savedOpacity: selectedEl.style.opacity,
            dragging: false,
            targetSlot: fromIndex,
            toIndex: fromIndex,
            dropTarget: null,
            previousHtml: serializeArtboardDocumentHtml(),
          };
          return;
        }
      }
    }
    const current = parseTransformValues(selectedEl, window.getComputedStyle(selectedEl).transform);
    dragState = {
      kind: "freeform",
      el: selectedEl,
      startX: event.clientX,
      startY: event.clientY,
      baseTx: current.x,
      baseTy: current.y,
      dragging: false,
      lastTx: current.x,
      lastTy: current.y,
      previousHtml: serializeArtboardDocumentHtml(),
    };
    return;
  }

  const hit = elementAtPoint(event.clientX, event.clientY);
  if (hit) {
    setSelectedElement(hit);
    hoveredEl = null;
    scheduleOverlaySync();
    ipcRenderer.send(DESIGN_SELECTED_CHANNEL, buildElementPayload(hit));
  }
}

function reorderVisualChild(parent: Element, el: Element, toIndex: number): void {
  const visualChildren = [...parent.children].filter(
    (child) => !SKIP_TAGS.has(child.tagName) && !child.hasAttribute(OVERLAY_ATTR),
  );
  const fromIndex = visualChildren.indexOf(el);
  if (fromIndex < 0 || toIndex < 0 || toIndex >= visualChildren.length || fromIndex === toIndex) {
    return;
  }
  const target = visualChildren[toIndex]!;
  if (toIndex < fromIndex) {
    parent.insertBefore(el, target);
  } else {
    parent.insertBefore(el, target.nextElementSibling);
  }
}

function moveElementInDom(
  el: Element,
  anchor: Element,
  place: "before" | "after" | "inside",
): boolean {
  if (anchor === el || el.contains(anchor)) return false;
  if (place === "inside") {
    anchor.appendChild(el);
    return true;
  }
  const targetParent = anchor.parentElement;
  if (!targetParent) return false;
  if (place === "before") {
    targetParent.insertBefore(el, anchor);
  } else {
    targetParent.insertBefore(el, anchor.nextElementSibling);
  }
  return true;
}

function onPointerUp(event: PointerEvent): void {
  if (!designActive) return;
  if (inlineEditState) {
    const targetNode = event.target;
    if (targetNode instanceof Node && inlineEditState.el.contains(targetNode)) {
      return;
    }
  }
  if (!dragState) return;
  const finished = dragState;
  dragState = null;
  hideBlockDragOverlays();
  if (finished.kind === "blocks") {
    finished.el.style.opacity = finished.savedOpacity;
  }
  event.preventDefault();
  event.stopPropagation();

  if (finished.dragging) {
    if (finished.kind === "blocks") {
      if (finished.isDynamic) {
        ipcRenderer.send(DESIGN_DRAG_COMMIT_CHANNEL, {
          kind: "reorder-blocked",
          selector: buildSelector(finished.el),
          translateX: 0,
          translateY: 0,
          fromIndex: finished.fromIndex,
          toIndex: finished.toIndex,
          blockedReason: DYNAMIC_LIST_BLOCKED_REASON,
          element: buildElementPayload(finished.el),
        });
        return;
      }
      const drop = finished.dropTarget;
      if (drop?.kind === "cross") {
        const preMovePayload = buildElementPayload(finished.el);
        const targetPayload = buildElementPayload(drop.anchor);
        const previousParentSelector = buildSelector(finished.parent);
        if (moveElementInDom(finished.el, drop.anchor, drop.place)) {
          setSelectedElement(finished.el);
          scheduleOverlaySync();
          const documentHtml = serializeArtboardDocumentHtml();
          ipcRenderer.send(DESIGN_DRAG_COMMIT_CHANNEL, {
            kind: "move",
            selector: preMovePayload.selector,
            translateX: 0,
            translateY: 0,
            fromIndex: finished.fromIndex,
            place: drop.place,
            targetSelector: targetPayload.selector,
            targetElement: targetPayload,
            previousParentSelector,
            ...(finished.previousHtml ? { previousHtml: finished.previousHtml } : {}),
            ...(documentHtml ? { documentHtml } : {}),
            element: {
              ...preMovePayload,
              selector: buildSelector(finished.el),
            },
          });
        }
        return;
      }
      if (drop?.kind === "sibling" && drop.toIndex !== finished.fromIndex) {
        const preMovePayload = buildElementPayload(finished.el);
        reorderVisualChild(finished.parent, finished.el, drop.toIndex);
        scheduleOverlaySync();
        const documentHtml = serializeArtboardDocumentHtml();
        ipcRenderer.send(DESIGN_DRAG_COMMIT_CHANNEL, {
          kind: "reorder",
          selector: preMovePayload.selector,
          translateX: 0,
          translateY: 0,
          fromIndex: finished.fromIndex,
          toIndex: drop.toIndex,
          ...(finished.previousHtml ? { previousHtml: finished.previousHtml } : {}),
          ...(documentHtml ? { documentHtml } : {}),
          element: {
            ...preMovePayload,
            selector: buildSelector(finished.el),
          },
        });
      }
      return;
    }
    scheduleOverlaySync();
    if (finished.lastTx !== finished.baseTx || finished.lastTy !== finished.baseTy) {
      const documentHtml = serializeArtboardDocumentHtml();
      ipcRenderer.send(DESIGN_DRAG_COMMIT_CHANNEL, {
        kind: "translate",
        selector: buildSelector(finished.el),
        translateX: finished.lastTx,
        translateY: finished.lastTy,
        ...(finished.previousHtml ? { previousHtml: finished.previousHtml } : {}),
        ...(documentHtml ? { documentHtml } : {}),
        element: buildElementPayload(finished.el),
      });
    }
    return;
  }

  const hit = elementAtPoint(event.clientX, event.clientY);
  if (hit && hit !== selectedEl) {
    setSelectedElement(hit);
    hoveredEl = null;
    scheduleOverlaySync();
    ipcRenderer.send(DESIGN_SELECTED_CHANNEL, buildElementPayload(hit));
  }
}

function onClickCapture(event: MouseEvent): void {
  if (!designActive) return;
  if (
    inlineEditState &&
    event.target instanceof Node &&
    inlineEditState.el.contains(event.target)
  ) {
    event.stopPropagation();
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function onDoubleClickCapture(event: MouseEvent): void {
  if (!designActive) return;
  if (
    inlineEditState &&
    event.target instanceof Node &&
    inlineEditState.el.contains(event.target)
  ) {
    event.stopPropagation();
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function cancelActiveDrag(): void {
  if (!dragState) return;
  if (dragState.kind === "blocks") {
    dragState.el.style.opacity = dragState.savedOpacity;
  }
  dragState = null;
  hideBlockDragOverlays();
  syncOverlayBoxesNow();
}

function onScrollChange(): void {
  if (!designActive) return;
  hoveredEl = null;
  scheduleOverlaySync();
}

function onViewportChange(): void {
  if (!designActive) return;
  scheduleOverlaySync();
}

function recordTouchesPageDom(record: MutationRecord): boolean {
  return !(record.target instanceof Element && record.target.closest(`[${OVERLAY_ATTR}]`));
}

function setDesignModeActive(active: boolean): void {
  if (designActive === active) return;
  designActive = active;
  if (active) {
    ensureOverlayHost();
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", cancelActiveDrag, true);
    window.addEventListener("blur", cancelActiveDrag);
    window.addEventListener("click", onClickCapture, true);
    window.addEventListener("dblclick", onDoubleClickCapture, true);
    window.addEventListener("scroll", onScrollChange, { capture: true, passive: true });
    window.addEventListener("resize", onViewportChange, { passive: true });
    window.visualViewport?.addEventListener("resize", onViewportChange, { passive: true });
    window.visualViewport?.addEventListener("scroll", onScrollChange, { passive: true });
    if (typeof ResizeObserver !== "undefined" && document.documentElement) {
      rootResizeObserver = new ResizeObserver(onViewportChange);
      rootResizeObserver.observe(document.documentElement);
      selectedResizeObserver = new ResizeObserver(onViewportChange);
      if (selectedEl?.isConnected) {
        try {
          selectedResizeObserver.observe(selectedEl);
        } catch {}
      }
    }
    if (typeof MutationObserver !== "undefined" && document.body) {
      domMutationObserver = new MutationObserver((records) => {
        if (!designActive || !records.some(recordTouchesPageDom)) return;
        if (selectedEl && !selectedEl.isConnected && selectedSelector) {
          try {
            const reResolved = document.querySelector(selectedSelector);
            setSelectedElement(reResolved, selectedSelector);
          } catch {
            setSelectedElement(null);
          }
        }
        if (selectedEl || hoveredEl) {
          scheduleOverlaySync();
        }
      });
      domMutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
    }
    if (selectedEl && !selectedEl.isConnected) {
      setSelectedElement(null);
    }
    syncOverlayBoxesNow();
  } else {
    window.removeEventListener("pointermove", onPointerMove, true);
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", cancelActiveDrag, true);
    window.removeEventListener("blur", cancelActiveDrag);
    window.removeEventListener("click", onClickCapture, true);
    window.removeEventListener("dblclick", onDoubleClickCapture, true);
    window.removeEventListener("scroll", onScrollChange, true);
    window.removeEventListener("resize", onViewportChange);
    window.visualViewport?.removeEventListener("resize", onViewportChange);
    window.visualViewport?.removeEventListener("scroll", onScrollChange);
    rootResizeObserver?.disconnect();
    rootResizeObserver = null;
    selectedResizeObserver?.disconnect();
    selectedResizeObserver = null;
    domMutationObserver?.disconnect();
    domMutationObserver = null;
    if (syncRafId !== null) {
      window.cancelAnimationFrame(syncRafId);
      syncRafId = null;
    }
    if (inlineEditState) {
      finishInlineTextEdit(false);
    }
    dragState = null;
    hoveredEl = null;
    if (selectedEl && !selectedEl.isConnected) {
      setSelectedElement(null);
    }
    overlayHost?.remove();
    overlayHost = null;
    hoverBoxEl = null;
    hoverLabelEl = null;
    selectBoxEl = null;
    selectLabelEl = null;
    parentBoundsEl = null;
    parentBadgeEl = null;
    dropLineEl = null;
  }
}

const LEGO_CONTAINER_TAGS = new Set([
  "BODY",
  "MAIN",
  "SECTION",
  "ARTICLE",
  "DIV",
  "HEADER",
  "FOOTER",
  "ASIDE",
  "NAV",
  "UL",
  "OL",
  "FORM",
]);

function resolveLegoDropTarget(
  dropX: number,
  dropY: number,
): {
  readonly anchor: Element;
  readonly place: "before" | "after" | "inside";
  readonly axis: "x" | "y";
} | null {
  const clientX = Math.max(0, Math.min(window.innerWidth - 1, dropX * window.innerWidth));
  const clientY = Math.max(0, Math.min(window.innerHeight - 1, dropY * window.innerHeight));
  const hits = document.elementsFromPoint(clientX, clientY);
  const hit = hits.find(
    (node) =>
      node instanceof Element &&
      !node.closest(`[${OVERLAY_ATTR}]`) &&
      node.tagName !== "HTML" &&
      !SKIP_TAGS.has(node.tagName),
  );
  if (!hit) return null;

  const rect = hit.getBoundingClientRect();
  const parent = hit.parentElement;
  const parentCs = parent ? window.getComputedStyle(parent) : null;
  const isHorizontalParent = Boolean(
    parentCs &&
    (parentCs.display.includes("flex") || parentCs.display.includes("inline-flex")) &&
    (parentCs.flexDirection === "row" || parentCs.flexDirection === "row-reverse"),
  );
  const axis: "x" | "y" = isHorizontalParent ? "x" : "y";

  if (LEGO_CONTAINER_TAGS.has(hit.tagName)) {
    const visualChildren = [...hit.children].filter(
      (child) => !SKIP_TAGS.has(child.tagName) && !child.hasAttribute(OVERLAY_ATTR),
    );
    if (hit === document.body || visualChildren.length === 0) {
      return { anchor: hit, place: "inside", axis };
    }
    const padY = Math.min(16, rect.height * 0.2);
    if (clientY >= rect.top + padY && clientY <= rect.bottom - padY) {
      return { anchor: hit, place: "inside", axis };
    }
  }

  const place: "before" | "after" =
    axis === "x"
      ? clientX < rect.left + rect.width / 2
        ? "before"
        : "after"
      : clientY < rect.top + rect.height / 2
        ? "before"
        : "after";

  return { anchor: hit, place, axis };
}

function renderLegoDropIndicator(dropX: number, dropY: number): string | null {
  ensureOverlayHost();
  const resolved = resolveLegoDropTarget(dropX, dropY);
  if (!resolved || !parentBoundsEl || !dropLineEl) {
    hideBlockDragOverlays();
    return null;
  }
  syncOverlayHostZoom();
  const hostZoom = readCssZoom(overlayHost);
  const { anchor, place, axis } = resolved;
  const rect = anchor.getBoundingClientRect();

  if (place === "inside") {
    parentBoundsEl.style.display = "block";
    parentBoundsEl.style.left = `${rect.left / hostZoom}px`;
    parentBoundsEl.style.top = `${rect.top / hostZoom}px`;
    parentBoundsEl.style.width = `${Math.max(2, rect.width / hostZoom)}px`;
    parentBoundsEl.style.height = `${Math.max(2, rect.height / hostZoom)}px`;
    dropLineEl.style.display = "none";
  } else {
    const parentRect = anchor.parentElement?.getBoundingClientRect();
    if (parentRect) {
      parentBoundsEl.style.display = "block";
      parentBoundsEl.style.left = `${parentRect.left / hostZoom}px`;
      parentBoundsEl.style.top = `${parentRect.top / hostZoom}px`;
      parentBoundsEl.style.width = `${Math.max(2, parentRect.width / hostZoom)}px`;
      parentBoundsEl.style.height = `${Math.max(2, parentRect.height / hostZoom)}px`;
    } else {
      parentBoundsEl.style.display = "none";
    }
    dropLineEl.style.display = "block";
    if (axis === "x") {
      const x = place === "before" ? rect.left - 1 : rect.right + 1;
      dropLineEl.style.left = `${x / hostZoom}px`;
      dropLineEl.style.top = `${rect.top / hostZoom}px`;
      dropLineEl.style.width = "2px";
      dropLineEl.style.height = `${Math.max(4, rect.height / hostZoom)}px`;
    } else {
      const y = place === "before" ? rect.top - 1 : rect.bottom + 1;
      dropLineEl.style.left = `${rect.left / hostZoom}px`;
      dropLineEl.style.top = `${y / hostZoom}px`;
      dropLineEl.style.width = `${Math.max(4, rect.width / hostZoom)}px`;
      dropLineEl.style.height = "2px";
    }
  }
  return buildSelector(anchor);
}

function insertIntoDesignDom(
  mutation: DesktopPreviewDesignMutation,
  el: Element | null,
): {
  readonly inserted: Element | null;
  readonly anchor: Element | null;
} {
  const html = mutation.insertHtml?.trim() ?? "";
  if (!html) return { inserted: null, anchor: null };
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  const candidate = tpl.content.firstElementChild;
  if (!candidate || candidate.tagName === "SCRIPT") {
    return { inserted: null, anchor: null };
  }

  const artboard = document.querySelector('[data-sandbox-artboard="true"]');
  if (artboard instanceof HTMLElement) {
    if (window.getComputedStyle(artboard).position === "static") {
      artboard.style.setProperty("position", "relative");
    }
    const artRect = artboard.getBoundingClientRect();
    const rawScale = Number(artboard.getAttribute("data-artboard-scale") || "1");
    const scale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
    if (candidate instanceof HTMLElement) {
      let localX = Math.max(24, Math.round((artRect.width / scale) * 0.2));
      let localY = Math.max(24, Math.round((artRect.height / scale) * 0.25));
      if (typeof mutation.dropX === "number" && typeof mutation.dropY === "number") {
        const clientX = mutation.dropX * window.innerWidth;
        const clientY = mutation.dropY * window.innerHeight;
        localX = Math.max(
          16,
          Math.min(
            Math.round(artRect.width / scale - 80),
            Math.round((clientX - artRect.left) / scale - 60),
          ),
        );
        localY = Math.max(
          16,
          Math.min(
            Math.round(artRect.height / scale - 40),
            Math.round((clientY - artRect.top) / scale - 24),
          ),
        );
      } else {
        const existingCount = artboard.querySelectorAll('[data-sandbox-inserted="true"]').length;
        localX += (existingCount % 5) * 28;
        localY += (existingCount % 5) * 28;
      }
      candidate.setAttribute("data-sandbox-inserted", "true");
      candidate.style.setProperty("position", "absolute");
      candidate.style.setProperty("left", `${localX}px`);
      candidate.style.setProperty("top", `${localY}px`);
      candidate.style.setProperty("z-index", "5");
    }
    artboard.appendChild(candidate);
    return { inserted: candidate, anchor: artboard };
  }

  let anchor: Element | null = el;
  let resolvedPlace = mutation.place;
  if (typeof mutation.dropX === "number" && typeof mutation.dropY === "number") {
    const resolved = resolveLegoDropTarget(mutation.dropX, mutation.dropY);
    if (resolved) {
      anchor = resolved.anchor;
      if (!resolvedPlace) {
        resolvedPlace = resolved.place;
      }
    }
  }
  if (!anchor) {
    anchor = document.querySelector("main") ?? document.body;
  }
  if (!anchor) return { inserted: null, anchor: null };

  const place = resolvedPlace ?? "after";
  candidate.setAttribute("data-sandbox-inserted", "true");
  if (place === "before" && anchor.parentElement && anchor !== document.body) {
    anchor.parentElement.insertBefore(candidate, anchor);
  } else if (place === "inside" || anchor === document.body) {
    anchor.appendChild(candidate);
  } else if (anchor.parentElement) {
    anchor.parentElement.insertBefore(candidate, anchor.nextElementSibling);
  } else {
    document.body.appendChild(candidate);
  }
  return { inserted: candidate, anchor };
}

function applyMutation(mutation: DesktopPreviewDesignMutation): {
  readonly ok: boolean;
  readonly deleted?: boolean;
  readonly selector?: string | null;
  readonly breadcrumb?: ReadonlyArray<string> | null;
  readonly label?: string | null;
  readonly displayName?: string | null;
  readonly tagName?: string | null;
  readonly className?: string | null;
  readonly computedStyles?: DesktopPreviewDesignComputedStyles | null;
  readonly textContent?: string | null;
  readonly locked?: boolean;
  readonly hidden?: boolean;
  readonly previousHtml?: string;
  readonly documentHtml?: string;
} {
  let el: Element | null = null;
  if (mutation.selector) {
    try {
      el = document.querySelector(mutation.selector);
    } catch {
      el = null;
    }
  }
  if (mutation.kind === "preview-drop") {
    if (typeof mutation.dropX !== "number" || typeof mutation.dropY !== "number") {
      hideBlockDragOverlays();
      return { ok: false };
    }
    const selector = renderLegoDropIndicator(mutation.dropX, mutation.dropY);
    return { ok: Boolean(selector), selector };
  }
  if (mutation.kind === "clear-drop-preview") {
    hideBlockDragOverlays();
    return { ok: true };
  }
  if (mutation.kind === "insert") {
    const previousHtml = serializeArtboardDocumentHtml();
    const { inserted } = insertIntoDesignDom(mutation, el);
    if (!inserted) return { ok: false };
    const nextSelector = buildSelector(inserted);
    setSelectedElement(inserted, nextSelector);
    scheduleOverlaySync();
    const payload = buildElementPayload(inserted);
    const documentHtml = serializeArtboardDocumentHtml();
    return {
      ok: true,
      selector: nextSelector,
      label: payload.label,
      displayName: payload.displayName,
      tagName: payload.tagName,
      computedStyles: payload.computedStyles,
      textContent: payload.textContent,
      ...(previousHtml ? { previousHtml } : {}),
      ...(documentHtml ? { documentHtml } : {}),
    };
  }
  if (!el) return { ok: false };

  let targetEl: Element = el;
  const previousHtml = serializeArtboardDocumentHtml();
  if (mutation.kind === "css" && mutation.css && el instanceof HTMLElement) {
    if (mutation.css.transform !== undefined && window.getComputedStyle(el).display === "inline") {
      el.style.display = "inline-block";
    }
    for (const [prop, value] of Object.entries(mutation.css)) {
      if (value === "") {
        el.style.removeProperty(prop);
      } else {
        el.style.setProperty(prop, value);
      }
    }
  } else if (mutation.kind === "text" && typeof mutation.text === "string") {
    el.textContent = mutation.text;
  } else if (mutation.kind === "reorder-sibling" && el.parentElement) {
    const parent = el.parentElement;
    if (typeof mutation.toIndex === "number" && Number.isInteger(mutation.toIndex)) {
      reorderVisualChild(parent, el, mutation.toIndex);
    } else if (mutation.direction === "up" && el.previousElementSibling) {
      parent.insertBefore(el, el.previousElementSibling);
    } else if (mutation.direction === "down" && el.nextElementSibling) {
      parent.insertBefore(el.nextElementSibling, el);
    }
  } else if (mutation.kind === "move-element" && mutation.targetSelector) {
    let target: Element | null = null;
    try {
      target = document.querySelector(mutation.targetSelector);
    } catch {
      target = null;
    }
    if (!target || target === el || el.contains(target)) {
      return { ok: false };
    }
    if (
      mutation.place === "inside" &&
      typeof mutation.toIndex === "number" &&
      Number.isInteger(mutation.toIndex)
    ) {
      const visualChildren = [...target.children].filter(
        (child) =>
          !SKIP_TAGS.has(child.tagName) && !child.hasAttribute(OVERLAY_ATTR) && child !== el,
      );
      const refChild = visualChildren[mutation.toIndex] ?? null;
      target.insertBefore(el, refChild);
    } else if (!moveElementInDom(el, target, mutation.place ?? "inside")) {
      return { ok: false };
    }
  } else if (mutation.kind === "lock") {
    const nextLocked =
      typeof mutation.locked === "boolean"
        ? mutation.locked
        : el.getAttribute("data-sandbox-locked") !== "true";
    if (nextLocked) {
      el.setAttribute("data-sandbox-locked", "true");
    } else {
      el.removeAttribute("data-sandbox-locked");
    }
  } else if (mutation.kind === "hide" && el instanceof HTMLElement) {
    const nextHidden =
      typeof mutation.hidden === "boolean" ? mutation.hidden : !isElementHidden(el);
    if (nextHidden) {
      el.setAttribute("data-sandbox-hidden", "true");
      el.style.setProperty("display", "none", "important");
    } else {
      el.removeAttribute("data-sandbox-hidden");
      el.classList.remove("hidden");
      el.style.removeProperty("display");
      if (window.getComputedStyle(el).display === "none") {
        el.style.setProperty("display", "block", "important");
      }
    }
  } else if (mutation.kind === "duplicate" && el.parentElement) {
    const clone = el.cloneNode(true);
    if (clone instanceof HTMLElement || clone instanceof SVGElement) {
      if (clone.id) clone.removeAttribute("id");
      el.parentElement.insertBefore(clone, el.nextElementSibling);
      targetEl = clone;
    }
  } else if (mutation.kind === "delete") {
    if (
      el.tagName === "BODY" ||
      el.tagName === "HTML" ||
      el.getAttribute("data-sandbox-artboard") === "true"
    ) {
      return { ok: false };
    }
    el.remove();
    setSelectedElement(null);
    scheduleOverlaySync();
    const documentHtml = serializeArtboardDocumentHtml();
    return {
      ok: true,
      deleted: true,
      selector: null,
      ...(previousHtml ? { previousHtml } : {}),
      ...(documentHtml ? { documentHtml } : {}),
    };
  } else if (mutation.kind === "remove-class" && mutation.className?.trim()) {
    el.classList.remove(mutation.className.trim());
  }

  const nextSelector = buildSelector(targetEl);
  setSelectedElement(targetEl, nextSelector);
  scheduleOverlaySync();
  const nextText = (targetEl.textContent || "").replace(/\s+/g, " ").trim().slice(0, 240);
  const documentHtml = serializeArtboardDocumentHtml();
  return {
    ok: true,
    selector: nextSelector,
    breadcrumb: nextSelector.split(" > ").filter(Boolean),
    className: typeof targetEl.className === "string" ? targetEl.className : null,
    computedStyles: readComputedStyles(targetEl),
    textContent: nextText || null,
    locked: targetEl.getAttribute("data-sandbox-locked") === "true",
    hidden: isElementHidden(targetEl),
    ...(previousHtml ? { previousHtml } : {}),
    ...(documentHtml ? { documentHtml } : {}),
  };
}

ipcRenderer.on(DESIGN_MODE_CHANNEL, (_event, payload: unknown) => {
  if (typeof payload === "boolean") {
    setDesignModeActive(payload);
    return;
  }
  if (payload && typeof payload === "object") {
    const record = payload as { readonly active?: unknown; readonly dragMode?: unknown };
    if (record.dragMode === "blocks" || record.dragMode === "freeform") {
      designDragMode = record.dragMode;
    }
    setDesignModeActive(record.active === true);
  }
});

ipcRenderer.on(
  DESIGN_RPC_CHANNEL,
  (
    _event,
    request: {
      readonly requestId: string;
      readonly op: "get-layers" | "select" | "mutate";
      readonly selector?: string;
      readonly skipScroll?: boolean;
      readonly mutation?: DesktopPreviewDesignMutation;
    },
  ) => {
    try {
      if (request.op === "get-layers") {
        ipcRenderer.send(DESIGN_RPC_RESULT_CHANNEL, {
          requestId: request.requestId,
          ok: true,
          value: inspectDesignLayers(),
        });
        return;
      }
      if (request.op === "select") {
        let el: Element | null = null;
        try {
          el = request.selector ? document.querySelector(request.selector) : null;
        } catch {
          el = null;
        }
        if (el) {
          if (!request.skipScroll) {
            el.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
          setSelectedElement(el, request.selector ?? buildSelector(el));
          hoveredEl = null;
          if (designActive) {
            ensureOverlayHost();
            scheduleOverlaySync();
          }
          ipcRenderer.send(DESIGN_RPC_RESULT_CHANNEL, {
            requestId: request.requestId,
            ok: true,
            value: buildElementPayload(el),
          });
        } else {
          ipcRenderer.send(DESIGN_RPC_RESULT_CHANNEL, {
            requestId: request.requestId,
            ok: true,
            value: null,
          });
        }
        return;
      }
      if (request.op === "mutate" && request.mutation) {
        ipcRenderer.send(DESIGN_RPC_RESULT_CHANNEL, {
          requestId: request.requestId,
          ok: true,
          value: applyMutation(request.mutation),
        });
        return;
      }
      ipcRenderer.send(DESIGN_RPC_RESULT_CHANNEL, {
        requestId: request.requestId,
        ok: false,
      });
    } catch {
      ipcRenderer.send(DESIGN_RPC_RESULT_CHANNEL, {
        requestId: request.requestId,
        ok: false,
      });
    }
  },
);
