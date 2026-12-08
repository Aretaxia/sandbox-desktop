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

function rgbToHex(raw: string): string {
  const m = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return raw;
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

function parseTranslate(transform: string): { readonly x: number; readonly y: number } {
  if (!transform || transform === "none") return { x: 0, y: 0 };
  const m2d = transform.match(/^matrix\(([^)]+)\)$/);
  if (m2d) {
    const nums = m2d[1]!.split(",").map((v) => Number(v.trim()));
    return { x: Math.round(nums[4] || 0), y: Math.round(nums[5] || 0) };
  }
  const m3d = transform.match(/^matrix3d\(([^)]+)\)$/);
  if (m3d) {
    const nums = m3d[1]!.split(",").map((v) => Number(v.trim()));
    return { x: Math.round(nums[12] || 0), y: Math.round(nums[13] || 0) };
  }
  return { x: 0, y: 0 };
}

function readComputedStyles(el: Element): DesktopPreviewDesignComputedStyles {
  const cs = window.getComputedStyle(el);
  const tr = parseTranslate(cs.transform);
  const roundPx = (v: string) => {
    const n = Number.parseFloat(v);
    return Number.isFinite(n) ? `${Math.round(n)}px` : v;
  };
  return {
    fontSize: roundPx(cs.fontSize),
    fontWeight: cs.fontWeight,
    color: rgbToHex(cs.color),
    backgroundColor: rgbToHex(cs.backgroundColor),
    padding: roundPx(cs.paddingTop),
    margin: roundPx(cs.marginTop),
    gap: cs.gap && cs.gap !== "normal" ? roundPx(cs.gap) : "0px",
    borderRadius: roundPx(cs.borderTopLeftRadius),
    opacity: String(Number(Number.parseFloat(cs.opacity || "1").toFixed(2))),
    width: el instanceof HTMLElement && el.style.width ? el.style.width : "auto",
    height: el instanceof HTMLElement && el.style.height ? el.style.height : "auto",
    translateX: tr.x,
    translateY: tr.y,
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
let dropLineEl: HTMLDivElement | null = null;

let hoveredEl: Element | null = null;
let selectedEl: Element | null = null;
let syncRafId: number | null = null;
let rootResizeObserver: ResizeObserver | null = null;

interface CachedBlockSibling {
  readonly el: Element;
  readonly index: number;
  readonly rect: DOMRect;
}

const DYNAMIC_LIST_BLOCKED_REASON =
  "Dynamic list item: style freely here, or ask AI to change structure";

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
      dragging: boolean;
      targetSlot: number;
      toIndex: number;
    }
  | null = null;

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
    .drop-line { position:fixed; pointer-events:none; background:#3b82f6; border-radius:2px; box-shadow:0 0 0 1px rgba(255,255,255,0.65); display:none; }
    .badge { position:absolute; top:-18px; left:0; max-width:210px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; border-radius:2px; padding:1px 5px; font:500 10px/14px ui-monospace,SFMono-Regular,Menlo,monospace; color:#fff; }
    .hover .badge { background:#0284c7; }
    .select .badge { background:#2563eb; }
  `;
  const pBounds = document.createElement("div");
  pBounds.className = "parent-bounds";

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
  dropLineEl = dLine;
}

function hideBlockDragOverlays(): void {
  if (parentBoundsEl) parentBoundsEl.style.display = "none";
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

  parentBoundsEl.style.display = "block";
  parentBoundsEl.style.left = `${parentRect.left / hostZoom}px`;
  parentBoundsEl.style.top = `${parentRect.top / hostZoom}px`;
  parentBoundsEl.style.width = `${Math.max(2, parentRect.width / hostZoom)}px`;
  parentBoundsEl.style.height = `${Math.max(2, parentRect.height / hostZoom)}px`;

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

function onPointerMove(event: PointerEvent): void {
  if (!designActive) return;
  if (dragState) {
    const dx = event.clientX - dragState.startX;
    const dy = event.clientY - dragState.startY;
    if (dragState.dragging || Math.hypot(dx, dy) > 5) {
      dragState.dragging = true;
      if (dragState.kind === "blocks") {
        if (!dragState.isDynamic && dragState.siblings.length > 1) {
          const slot = computeDropSlot(
            dragState.siblings,
            dragState.axis,
            event.clientX,
            event.clientY,
          );
          dragState.targetSlot = slot;
          dragState.toIndex = slot > dragState.fromIndex ? slot - 1 : slot;
          renderBlockDragOverlays(dragState.parentRect, dragState.siblings, dragState.axis, slot);
        }
        hoveredEl = null;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const elZoom = readCssZoom(dragState.el);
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
  event.preventDefault();
  event.stopPropagation();

  if (event.detail >= 2) {
    dragState = null;
    hideBlockDragOverlays();
    const innerHit = elementAtPoint(event.clientX, event.clientY, true);
    if (innerHit) {
      selectedEl = innerHit;
      hoveredEl = null;
      scheduleOverlaySync();
      ipcRenderer.send(DESIGN_SELECTED_CHANNEL, buildElementPayload(innerHit));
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
            dragging: false,
            targetSlot: fromIndex,
            toIndex: fromIndex,
          };
          return;
        }
      }
    }
    const current = parseTranslate(window.getComputedStyle(selectedEl).transform);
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
    };
    return;
  }

  const hit = elementAtPoint(event.clientX, event.clientY);
  if (hit) {
    selectedEl = hit;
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

function onPointerUp(event: PointerEvent): void {
  if (!designActive || !dragState) return;
  const finished = dragState;
  dragState = null;
  hideBlockDragOverlays();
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
      if (finished.toIndex !== finished.fromIndex) {
        const preMovePayload = buildElementPayload(finished.el);
        reorderVisualChild(finished.parent, finished.el, finished.toIndex);
        scheduleOverlaySync();
        ipcRenderer.send(DESIGN_DRAG_COMMIT_CHANNEL, {
          kind: "reorder",
          selector: preMovePayload.selector,
          translateX: 0,
          translateY: 0,
          fromIndex: finished.fromIndex,
          toIndex: finished.toIndex,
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
      ipcRenderer.send(DESIGN_DRAG_COMMIT_CHANNEL, {
        kind: "translate",
        selector: buildSelector(finished.el),
        translateX: finished.lastTx,
        translateY: finished.lastTy,
        element: buildElementPayload(finished.el),
      });
    }
    return;
  }

  const hit = elementAtPoint(event.clientX, event.clientY);
  if (hit && hit !== selectedEl) {
    selectedEl = hit;
    hoveredEl = null;
    scheduleOverlaySync();
    ipcRenderer.send(DESIGN_SELECTED_CHANNEL, buildElementPayload(hit));
  }
}

function onClickCapture(event: MouseEvent): void {
  if (!designActive) return;
  event.preventDefault();
  event.stopPropagation();
}

function onDoubleClickCapture(event: MouseEvent): void {
  if (!designActive) return;
  event.preventDefault();
  event.stopPropagation();
}

function cancelActiveDrag(): void {
  if (!dragState) return;
  dragState = null;
  hideBlockDragOverlays();
  syncOverlayBoxesNow();
}

function onScrollChange(): void {
  if (!designActive) return;
  hoveredEl = null;
  syncOverlayBoxesNow();
}

function onViewportChange(): void {
  if (!designActive) return;
  syncOverlayBoxesNow();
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
    }
    if (selectedEl && !selectedEl.isConnected) {
      selectedEl = null;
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
    if (syncRafId !== null) {
      window.cancelAnimationFrame(syncRafId);
      syncRafId = null;
    }
    dragState = null;
    hoveredEl = null;
    if (selectedEl && !selectedEl.isConnected) {
      selectedEl = null;
    }
    overlayHost?.remove();
    overlayHost = null;
    hoverBoxEl = null;
    hoverLabelEl = null;
    selectBoxEl = null;
    selectLabelEl = null;
    parentBoundsEl = null;
    dropLineEl = null;
  }
}

function applyMutation(mutation: DesktopPreviewDesignMutation): {
  readonly ok: boolean;
  readonly selector?: string | null;
  readonly computedStyles?: DesktopPreviewDesignComputedStyles | null;
  readonly textContent?: string | null;
} {
  let el: Element | null = null;
  try {
    el = document.querySelector(mutation.selector);
  } catch {
    el = null;
  }
  if (!el) return { ok: false };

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
  }

  selectedEl = el;
  scheduleOverlaySync();
  const nextText = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 240);
  return {
    ok: true,
    selector: buildSelector(el),
    computedStyles: readComputedStyles(el),
    textContent: nextText || null,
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
          el.scrollIntoView({ block: "nearest", inline: "nearest" });
          selectedEl = el;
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
