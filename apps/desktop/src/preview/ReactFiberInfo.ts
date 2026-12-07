import type { DesktopPreviewDesignElementPayload } from "@t3tools/contracts";

export interface ReactFiberInfo {
  readonly componentName: string | null;
  readonly source: DesktopPreviewDesignElementPayload["source"];
}

interface DebugSourceLike {
  readonly fileName?: unknown;
  readonly lineNumber?: unknown;
  readonly columnNumber?: unknown;
}

interface FiberLike {
  readonly type?: unknown;
  readonly return?: FiberLike | null;
  readonly _debugOwner?: FiberLike | null;
  readonly _debugSource?: DebugSourceLike | null;
  readonly memoizedProps?: Record<string, unknown> | null;
}

const SKIP_COMPONENT_NAMES = new Set([
  "Anonymous",
  "BrowserRouter",
  "Component",
  "Consumer",
  "Context",
  "ContextConsumer",
  "ContextProvider",
  "DataRoutes",
  "ErrorBoundary",
  "ForwardRef",
  "Fragment",
  "HashRouter",
  "HydrationOverlay",
  "InnerLayoutRouter",
  "LoadableComponent",
  "Memo",
  "MemoryRouter",
  "NotFoundErrorBoundary",
  "OuterLayoutRouter",
  "Outlet",
  "Primitive",
  "Profiler",
  "Provider",
  "RedirectErrorBoundary",
  "RenderFromTemplateContext",
  "RenderedRoute",
  "Route",
  "Router",
  "RouterProvider",
  "Routes",
  "ScrollAndFocusHandler",
  "Slot",
  "SlotClone",
  "StrictMode",
  "Suspense",
  "Unknown",
]);

function parseSourceAttr(raw: string | null): DesktopPreviewDesignElementPayload["source"] {
  if (!raw) return null;
  const trimmed = raw.trim();
  const last = trimmed.lastIndexOf(":");
  if (last <= 0) return null;
  const prev = trimmed.lastIndexOf(":", last - 1);
  if (prev <= 0) return null;
  const file = trimmed.slice(0, prev);
  const line = Number.parseInt(trimmed.slice(prev + 1, last), 10);
  const col = Number.parseInt(trimmed.slice(last + 1), 10);
  if (!file || !Number.isFinite(line) || line < 1 || !Number.isFinite(col) || col < 1) {
    return null;
  }
  return { file, line, col };
}

function readDebugSource(fiber: FiberLike): DesktopPreviewDesignElementPayload["source"] {
  const src = fiber._debugSource;
  if (!src || typeof src !== "object") return null;
  const file = typeof src.fileName === "string" ? src.fileName.trim() : "";
  const line = typeof src.lineNumber === "number" ? src.lineNumber : Number.NaN;
  if (!file || !Number.isFinite(line) || line < 1) return null;
  const rawCol = typeof src.columnNumber === "number" ? src.columnNumber : 1;
  const col = Number.isFinite(rawCol) && rawCol >= 1 ? Math.floor(rawCol) : 1;
  return { file, line: Math.floor(line), col };
}

function extractRawTypeName(type: unknown): string | null {
  if (typeof type === "function") {
    const fn = type as { readonly displayName?: unknown; readonly name?: unknown };
    if (typeof fn.displayName === "string" && fn.displayName.trim()) {
      return fn.displayName.trim();
    }
    if (typeof fn.name === "string" && fn.name.trim()) {
      return fn.name.trim();
    }
    return null;
  }
  if (typeof type === "object" && type !== null) {
    const obj = type as {
      readonly displayName?: unknown;
      readonly render?: unknown;
      readonly type?: unknown;
    };
    if (typeof obj.displayName === "string" && obj.displayName.trim()) {
      return obj.displayName.trim();
    }
    if (obj.render !== undefined) return extractRawTypeName(obj.render);
    if (obj.type !== undefined && obj.type !== type) return extractRawTypeName(obj.type);
  }
  return null;
}

function cleanUserComponentName(raw: string | null): string | null {
  if (!raw) return null;
  let candidate = raw.trim();
  // Unwrap wrapper display names such as ForwardRef(Button) or Memo(MarketingImage).
  for (let i = 0; i < 3; i += 1) {
    const wrapped = candidate.match(/^(?:ForwardRef|Memo|React\.memo|React\.forwardRef)\((.+)\)$/);
    if (!wrapped?.[1]) break;
    candidate = wrapped[1].trim();
  }
  if (candidate.length < 2) return null;
  if (candidate.startsWith("_") || candidate.startsWith("$")) return null;
  if (!/^[A-Z][A-Za-z0-9_$.]*$/.test(candidate)) return null;
  if (SKIP_COMPONENT_NAMES.has(candidate)) return null;
  if (
    candidate.endsWith("Provider") ||
    candidate.endsWith("Consumer") ||
    candidate.endsWith("Context")
  ) {
    return null;
  }
  return candidate;
}

function sharesClassWithElement(el: Element, fiber: FiberLike): boolean {
  const elClass = typeof el.className === "string" ? el.className.trim() : "";
  if (!elClass) return false;
  const propClass = fiber.memoizedProps?.className;
  if (typeof propClass !== "string" || !propClass.trim()) return false;
  const elTokens = new Set(elClass.split(/\s+/).filter(Boolean));
  return propClass
    .split(/\s+/)
    .filter((tok) => tok.length >= 2)
    .some((tok) => elTokens.has(tok));
}

export function extractReactFiberInfo(el: Element): ReactFiberInfo {
  const attrSource = parseSourceAttr(
    el.getAttribute("data-sandbox-src") ?? el.getAttribute("data-feega-src"),
  );
  try {
    const keys = Object.keys(el);
    const fiberKey = keys.find(
      (k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"),
    );
    if (!fiberKey) {
      return { componentName: null, source: attrSource };
    }
    const hostFiber = (el as unknown as Record<string, unknown>)[fiberKey] as
      | FiberLike
      | null
      | undefined;
    if (!hostFiber || typeof hostFiber !== "object") {
      return { componentName: null, source: attrSource };
    }

    let source: DesktopPreviewDesignElementPayload["source"] =
      attrSource ?? readDebugSource(hostFiber);
    let componentName: string | null = null;

    const visited = new Set<FiberLike>([hostFiber]);
    let fiber: FiberLike | null | undefined = hostFiber._debugOwner ?? hostFiber.return;
    for (let step = 0; step < 24 && fiber && typeof fiber === "object"; step += 1) {
      if (visited.has(fiber)) break;
      visited.add(fiber);

      const candidateName = cleanUserComponentName(extractRawTypeName(fiber.type));
      if (!componentName && candidateName) {
        componentName = candidateName;
        // Prefer the callsite source when this wrapper component received the element's className.
        const ownerCallsite = readDebugSource(fiber);
        if (!attrSource && ownerCallsite && sharesClassWithElement(el, fiber)) {
          source = ownerCallsite;
        }
      }

      if (!source) {
        source = readDebugSource(fiber);
      }
      if (componentName && source) break;
      fiber = fiber._debugOwner ?? fiber.return;
    }

    return { componentName, source };
  } catch {
    return { componentName: null, source: attrSource };
  }
}
