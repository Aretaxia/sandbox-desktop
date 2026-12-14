import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import {
  buildDecomposedArtboardHtml,
  normalizeExternalHtmlAsArtboard,
  type DecomposedLayerInput,
} from "./sandboxDesignDecompose.ts";
import type {
  SandboxDesignSaveOutcome,
  SandboxDesignSessionState,
  SandboxDesignStatePatch,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  buildDevCommandFromPackageJson,
  detectPackageManagerFromFiles,
  extractLocalPreviewUrl,
  findAvailablePreviewPort,
  probeHttpServerReady,
  spawnPreviewDevProcess,
  stripAnsi,
  type ManagedPreviewServerSnapshot,
  type RunningPreviewProcess,
} from "./SandboxDesignPreviewServer.ts";

export class SandboxDesignWorkspaceLockError extends Schema.TaggedError<SandboxDesignWorkspaceLockError>()(
  "SandboxDesignWorkspaceLockError",
  {
    message: Schema.String,
  },
) {}

export class SandboxDesignArtboardError extends Schema.TaggedError<SandboxDesignArtboardError>()(
  "SandboxDesignArtboardError",
  {
    operation: Schema.String,
    reason: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {
  override get message(): string {
    return `Artboard ${this.operation} failed: ${this.reason}`;
  }
}

export type DesignArtboardScope = "project" | "studio";
export type DesignArtboardPresetId =
  | "1:1"
  | "4:5"
  | "16:9"
  | "og"
  | "a4"
  | "desktop"
  | "tablet"
  | "mobile"
  | "custom";

export interface DesignArtboardSummary {
  readonly id: string;
  readonly slug: string;
  readonly fileName: string;
  readonly format: "html" | "svg";
  readonly scope: DesignArtboardScope;
  readonly title: string;
  readonly preset: string;
  readonly width: number;
  readonly height: number;
  readonly updatedAt: string;
  readonly url: string;
}

export interface DesignAssetEntry {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly kind: "artboard" | "asset";
  readonly scope: DesignArtboardScope;
  readonly relativePath: string;
  readonly fullPath: string;
  readonly url: string;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

const ARTBOARD_PRESETS: Record<
  Exclude<DesignArtboardPresetId, "custom">,
  { readonly width: number; readonly height: number; readonly label: string }
> = {
  "1:1": { width: 1080, height: 1080, label: "1:1 Square" },
  "4:5": { width: 1080, height: 1350, label: "4:5 Poster" },
  "16:9": { width: 1920, height: 1080, label: "16:9 Slide" },
  og: { width: 1200, height: 630, label: "OG 1200×630" },
  a4: { width: 794, height: 1123, label: "A4 Print" },
  desktop: { width: 1440, height: 900, label: "Desktop 1440×900" },
  tablet: { width: 768, height: 1024, label: "Tablet 768×1024" },
  mobile: { width: 390, height: 844, label: "Mobile 390×844" },
};

const MAX_ACTIVE_MANAGED_SERVERS = 1;
const IDLE_MANAGED_PREVIEW_SERVER_TTL_MS = 10 * 60_000;
const MANAGED_PREVIEW_REAP_INTERVAL = Duration.minutes(1);

function sanitizeArtboardSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "untitled";
}

function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseArtboardMeta(
  content: string,
  fileName: string,
  format: "html" | "svg",
): {
  readonly title: string;
  readonly preset: string;
  readonly width: number;
  readonly height: number;
} {
  const baseSlug = fileName.replace(/\.(?:html|svg)$/i, "");
  const fallbackTitle = baseSlug.replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());

  if (format === "svg") {
    const widthMatch = /<svg[^>]*\bwidth=["']?(\d+(?:\.\d+)?)/i.exec(content);
    const heightMatch = /<svg[^>]*\bheight=["']?(\d+(?:\.\d+)?)/i.exec(content);
    const viewBoxMatch =
      /<svg[^>]*\bviewBox=["'][\d.\s-]+[\s,]+[\d.\s-]+[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/i.exec(
        content,
      );
    const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(content);
    const width = Math.round(Number(widthMatch?.[1] ?? viewBoxMatch?.[1] ?? 1080)) || 1080;
    const height = Math.round(Number(heightMatch?.[1] ?? viewBoxMatch?.[2] ?? 1080)) || 1080;
    return {
      title: titleMatch?.[1]?.trim() || fallbackTitle,
      preset: "custom",
      width,
      height,
    };
  }

  const widthMatch = /data-artboard-width=["'](\d+)["']/i.exec(content);
  const heightMatch = /data-artboard-height=["'](\d+)["']/i.exec(content);
  const presetMatch = /data-artboard-preset=["']([^"']+)["']/i.exec(content);
  const titleMatch = /<title[^>]*>([^<]+)<\/title>/i.exec(content);
  return {
    title: titleMatch?.[1]?.trim() || fallbackTitle,
    preset: presetMatch?.[1]?.trim() || "4:5",
    width: Number(widthMatch?.[1]) || 1080,
    height: Number(heightMatch?.[1]) || 1350,
  };
}

function buildStarterArtboardHtml(input: {
  readonly title: string;
  readonly preset: string;
  readonly width: number;
  readonly height: number;
  readonly initialImageSrc?: string | undefined;
}): string {
  const safeTitle = escapeHtmlText(input.title);
  const safePreset = escapeHtmlText(input.preset);
  if (input.preset === "desktop" || input.preset === "tablet" || input.preset === "mobile") {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      background: #ffffff;
      color: #111827;
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    [data-sandbox-hidden="true"] {
      display: none !important;
    }
  </style>
</head>
<body>
  <main
    data-sandbox-artboard="true"
    data-artboard-kind="prototype"
    data-artboard-preset="${safePreset}"
    data-artboard-width="${input.width}"
    data-artboard-height="${input.height}"
    style="min-height:100vh;width:100%;"
  >
    <section data-sandbox-block="hero" style="max-width:960px;margin:0 auto;padding:72px 24px;">
      <p style="margin:0 0 12px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#6366f1;">UI Prototype</p>
      <h1 style="margin:0 0 16px;font-size:44px;line-height:1.1;letter-spacing:-0.03em;">${safeTitle}</h1>
      <p style="margin:0 0 28px;font-size:17px;line-height:1.6;color:#4b5563;max-width:560px;">Double-click any text to edit inline, insert blocks from the left sidebar, or prompt the agent below.</p>
      <div style="display:flex;gap:12px;flex-wrap:wrap;">
        <a href="#get-started" style="display:inline-flex;align-items:center;padding:10px 18px;border-radius:8px;background:#111827;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;">Get Started</a>
        <a href="#learn-more" style="display:inline-flex;align-items:center;padding:10px 18px;border-radius:8px;border:1px solid #d1d5db;color:#111827;font-size:14px;font-weight:600;text-decoration:none;">Learn More</a>
      </div>
    </section>
  </main>
</body>
</html>
`;
  }
  const bodyContent = input.initialImageSrc
    ? `    <img
      src="${escapeHtmlText(input.initialImageSrc)}"
      alt="${safeTitle}"
      style="position:relative;display:block;width:100%;height:100%;object-fit:contain;"
    />`
    : `    <div data-sandbox-artboard-canvas="true" style="position:relative;width:100%;height:100%;box-sizing:border-box;"></div>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      background: #141416;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    [data-sandbox-hidden="true"] {
      display: none !important;
    }
  </style>
</head>
<body>
  <main
    data-sandbox-artboard="true"
    data-artboard-preset="${safePreset}"
    data-artboard-width="${input.width}"
    data-artboard-height="${input.height}"
    style="position:relative;width:${input.width}px;height:${input.height}px;overflow:hidden;background:#ffffff;box-shadow:0 20px 60px rgba(0,0,0,0.12);box-sizing:border-box;"
  >
${bodyContent}
  </main>
</body>
</html>
`;
}

function stripArtboardRuntimeArtifacts(html: string): string {
  return html
    .replace(/<script\b[^>]*\bdata-sandbox-artboard-(?:reload|fit)\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/\n{3,}/g, "\n\n");
}

function injectArtboardLiveReload(html: string, eventsUrl: string): string {
  const fitSnippet = `<script data-sandbox-artboard-fit>(function(){function f(){var e=document.querySelector('[data-sandbox-artboard="true"]');if(!e)return;var w=Number(e.getAttribute('data-artboard-width'))||e.offsetWidth||1080;var h=Number(e.getAttribute('data-artboard-height'))||e.offsetHeight||1350;var vw=window.innerWidth||document.documentElement.clientWidth||w;var vh=window.innerHeight||document.documentElement.clientHeight||h;var p=Math.min(48,Math.max(16,Math.round(Math.min(vw,vh)*0.05)));var s=Math.min(1,(vw-p)/w,(vh-p)/h);if(!(s>0&&Number.isFinite(s)))s=1;e.style.transformOrigin='center center';e.style.transform=s<1?'scale('+s.toFixed(4)+')':'';e.style.flexShrink='0';e.setAttribute('data-artboard-scale',s.toFixed(4));if(document.body){document.body.style.overflow='hidden';document.body.style.height='100vh';document.body.style.minHeight='100vh';}}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',f);else f();window.addEventListener('resize',f);window.__sandboxArtboardFit=f;if(typeof ResizeObserver!=='undefined'&&document.documentElement){new ResizeObserver(f).observe(document.documentElement);}})();</script>`;
  const reloadSnippet = `<script data-sandbox-artboard-reload>(function(){try{var es=new EventSource(${JSON.stringify(eventsUrl)});es.addEventListener("reload",function(){window.location.reload();});}catch(e){}})();</script>`;
  const snippet = `${fitSnippet}${reloadSnippet}`;
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${snippet}</body>`);
  }
  return `${html}\n${snippet}`;
}

export interface SandboxDesignStateEvent {
  readonly threadId: string;
  readonly state: SandboxDesignSessionState;
}

export interface SandboxDesignSelfTestContext {
  readonly selfTestEnabled: boolean;
  readonly sandboxDesktopProjectId?: string | undefined;
  readonly sandboxDesktopTitle?: string | undefined;
  readonly selfTestHint?: string | undefined;
}

const DEFAULT_STATE = (updatedAt: string): SandboxDesignSessionState => ({
  version: 0,
  mode: "code",
  dragMode: "blocks",
  viewport: "fill",
  previewUrl: null,
  tabId: null,
  workspaceRoot: null,
  selectedElement: null,
  lastOutcome: null,
  updatedAt,
});

function normalizePathForCompare(value: string, platform: string): string {
  const normalized = value.replaceAll("\\", "/").replace(/\/+$/, "");
  return platform === "win32" ? normalized.toLowerCase() : normalized;
}

function isInsideDirectory(candidate: string, parent: string, platform: string): boolean {
  const normCandidate = normalizePathForCompare(candidate, platform);
  const normParent = normalizePathForCompare(parent, platform);
  if (!normParent) return false;
  return normCandidate === normParent || normCandidate.startsWith(`${normParent}/`);
}

export function isAppBundlePath(
  workspaceRoot: string,
  input: {
    readonly platform: string;
    readonly resourcesPath?: string | undefined;
    readonly execPath?: string | undefined;
  },
): boolean {
  const norm = normalizePathForCompare(workspaceRoot, input.platform);
  const lower = norm.toLowerCase();
  if (lower.includes(".asar") || lower.includes(".app/contents/resources")) {
    return true;
  }
  if (
    input.resourcesPath &&
    isInsideDirectory(workspaceRoot, input.resourcesPath, input.platform)
  ) {
    return true;
  }
  if (input.execPath) {
    const execLower = normalizePathForCompare(input.execPath, input.platform).toLowerCase();
    const isInstalledDesktopBinary =
      execLower.includes("/programs/sandbox/") ||
      execLower.includes("/programs/t3code/") ||
      execLower.includes(".app/contents/macos/");
    if (isInstalledDesktopBinary) {
      const execNorm = normalizePathForCompare(input.execPath, input.platform);
      const execDir = execNorm.slice(0, execNorm.lastIndexOf("/"));
      if (execDir && isInsideDirectory(workspaceRoot, execDir, input.platform)) {
        return true;
      }
    }
  }
  return false;
}

export function buildSelfTestHint(input: {
  readonly sandboxDesktopProjectId?: string | undefined;
  readonly sandboxDesktopTitle?: string | undefined;
}): string {
  const projectRef = input.sandboxDesktopProjectId
    ? `"${input.sandboxDesktopTitle ?? "Sandbox Desktop"}" (projectId: ${input.sandboxDesktopProjectId})`
    : '"Sandbox Desktop"';
  return `Self-Test & Auto-Fix Sandbox is enabled. If a sandbox_design_* tool fails, returns unmatched/skipped unexpectedly, or misbehaves, report the exact tool input/output and hand off the bug fix to a thread in the ${projectRef} project.`;
}

export class SandboxDesignService extends Context.Service<
  SandboxDesignService,
  {
    readonly getState: (threadId: string) => Effect.Effect<SandboxDesignSessionState>;
    readonly updateState: (
      threadId: string,
      patch: SandboxDesignStatePatch,
    ) => Effect.Effect<SandboxDesignSessionState>;
    readonly recordOutcome: (
      threadId: string,
      outcome: Omit<SandboxDesignSaveOutcome, "updatedAt">,
    ) => Effect.Effect<SandboxDesignSessionState>;
    readonly subscribe: (threadId: string) => Stream.Stream<SandboxDesignSessionState>;
    readonly assertWorkspaceAllowed: (
      workspaceRoot: string,
    ) => Effect.Effect<string, SandboxDesignWorkspaceLockError>;
    readonly getPreviewServerStatus: (
      workspaceRoot: string,
    ) => Effect.Effect<ManagedPreviewServerSnapshot, SandboxDesignWorkspaceLockError>;
    readonly ensurePreviewServer: (input: {
      readonly workspaceRoot: string;
      readonly command?: string | undefined;
    }) => Effect.Effect<ManagedPreviewServerSnapshot, SandboxDesignWorkspaceLockError>;
    readonly stopPreviewServer: (
      workspaceRoot: string,
    ) => Effect.Effect<ManagedPreviewServerSnapshot, SandboxDesignWorkspaceLockError>;
    readonly restartPreviewServer: (input: {
      readonly workspaceRoot: string;
      readonly command?: string | undefined;
    }) => Effect.Effect<ManagedPreviewServerSnapshot, SandboxDesignWorkspaceLockError>;
    readonly verifyArtboardToken: (token: string | null | undefined) => boolean;
    readonly listArtboards: (
      workspaceRoot?: string | null,
    ) => Effect.Effect<ReadonlyArray<DesignArtboardSummary>, SandboxDesignWorkspaceLockError>;
    readonly createArtboard: (input: {
      readonly scope: DesignArtboardScope;
      readonly workspaceRoot?: string | null | undefined;
      readonly title?: string | undefined;
      readonly preset?: DesignArtboardPresetId | undefined;
      readonly width?: number | undefined;
      readonly height?: number | undefined;
      readonly initialImageSrc?: string | undefined;
      readonly initialHtml?: string | undefined;
    }) => Effect.Effect<
      DesignArtboardSummary,
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
    readonly deleteArtboard: (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName: string;
      readonly workspaceRoot?: string | null | undefined;
    }) => Effect.Effect<void, SandboxDesignWorkspaceLockError | SandboxDesignArtboardError>;
    readonly readArtboardDocument: (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName: string;
      readonly workspaceRoot?: string | null | undefined;
    }) => Effect.Effect<
      {
        readonly summary: DesignArtboardSummary;
        readonly content: string;
        readonly servedContent: string;
      },
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
    readonly saveArtboardHtml: (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName: string;
      readonly html: string;
      readonly workspaceRoot?: string | null | undefined;
    }) => Effect.Effect<
      DesignArtboardSummary,
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
    readonly resizeArtboard: (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName: string;
      readonly preset: DesignArtboardPresetId;
      readonly width?: number | undefined;
      readonly height?: number | undefined;
      readonly workspaceRoot?: string | null | undefined;
    }) => Effect.Effect<
      DesignArtboardSummary,
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
    readonly watchArtboardEvents: (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName: string;
      readonly workspaceRoot?: string | null | undefined;
    }) => Stream.Stream<{ readonly type: "reload" }>;
    readonly readArtboardBinaryAsset: (input: {
      readonly scope: DesignArtboardScope;
      readonly assetName: string;
      readonly workspaceRoot?: string | null | undefined;
    }) => Effect.Effect<
      { readonly bytes: Uint8Array; readonly mimeType: string; readonly fullPath: string },
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
    readonly saveArtboardBinaryAsset: (input: {
      readonly scope: DesignArtboardScope;
      readonly fileStem: string;
      readonly suffix: string;
      readonly ext: "png" | "jpg" | "jpeg" | "webp" | "svg";
      readonly bytes: Uint8Array;
      readonly workspaceRoot?: string | null | undefined;
    }) => Effect.Effect<
      { readonly assetName: string; readonly fullPath: string; readonly url: string },
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
    readonly listDesignAssets: (
      workspaceRoot?: string | null,
    ) => Effect.Effect<ReadonlyArray<DesignAssetEntry>, SandboxDesignWorkspaceLockError>;
    readonly resolveHtmlSourceForImage: (input: {
      readonly imagePath?: string | undefined;
      readonly htmlSourcePath?: string | undefined;
      readonly workspaceRoot?: string | null | undefined;
      readonly scope?: DesignArtboardScope | undefined;
      readonly title?: string | undefined;
      readonly width?: number | undefined;
      readonly height?: number | undefined;
    }) => Effect.Effect<
      | { readonly matched: true; readonly artboard: DesignArtboardSummary }
      | { readonly matched: false },
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
    readonly resolveArtboardSourceImage: (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName?: string | undefined;
      readonly imageSrc?: string | undefined;
      readonly imagePath?: string | undefined;
      readonly workspaceRoot?: string | null | undefined;
    }) => Effect.Effect<
      {
        readonly imageDataUrl: string;
        readonly fullPath: string | null;
        readonly width: number;
        readonly height: number;
        readonly title: string;
        readonly preset: string;
      },
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
    readonly applyDecomposedLayers: (input: {
      readonly scope: DesignArtboardScope;
      readonly workspaceRoot?: string | null | undefined;
      readonly fileName?: string | undefined;
      readonly title?: string | undefined;
      readonly preset?: string | undefined;
      readonly width: number;
      readonly height: number;
      readonly backgroundColor?: string | undefined;
      readonly cleanPlateBase64?: string | undefined;
      readonly crops: ReadonlyArray<{
        readonly id: string;
        readonly pngBase64: string;
      }>;
      readonly layers: ReadonlyArray<DecomposedLayerInput>;
    }) => Effect.Effect<
      {
        readonly artboard: DesignArtboardSummary;
        readonly assetUrls: ReadonlyArray<string>;
        readonly assetPaths: ReadonlyArray<string>;
        readonly layerCount: number;
      },
      SandboxDesignWorkspaceLockError | SandboxDesignArtboardError
    >;
  }
>()("t3/preview/SandboxDesignService") {}

interface ManagedServerEntry {
  snapshot: ManagedPreviewServerSnapshot;
  process: RunningPreviewProcess | null;
  detectedUrl: string | null;
  outputTail: string[];
  exited: boolean;
  exitCode: number | null;
  launchToken: number;
  lastActivityAt: number;
}

export const make = Effect.gen(function* () {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const platform = yield* HostProcess.Platform;
  const statesRef = yield* Ref.make(new Map<string, SandboxDesignSessionState>());
  const pubsub = yield* PubSub.unbounded<SandboxDesignStateEvent>();
  const previewServers = new Map<string, ManagedServerEntry>();
  const artboardAccessToken = NodeCrypto.randomBytes(24).toString("hex");
  const recentArtboardSelfSaves = new Map<string, number>();
  let nextLaunchToken = 1;

  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      for (const entry of previewServers.values()) {
        entry.process?.stop();
      }
      previewServers.clear();
    }),
  );

  const nowIso = Effect.map(DateTime.now, DateTime.formatIso);
  const nowMillis = Clock.currentTimeMillis;

  const getState = Effect.fn("SandboxDesignService.getState")(function* (threadId: string) {
    const existing = (yield* Ref.get(statesRef)).get(threadId);
    if (existing) return existing;
    return DEFAULT_STATE(yield* nowIso);
  });

  const updateState = Effect.fn("SandboxDesignService.updateState")(function* (
    threadId: string,
    patch: SandboxDesignStatePatch,
  ) {
    const updatedAt = yield* nowIso;
    const next = yield* Ref.modify(statesRef, (map) => {
      const current = map.get(threadId) ?? DEFAULT_STATE(updatedAt);
      const updated: SandboxDesignSessionState = {
        version: current.version + 1,
        mode: patch.mode ?? current.mode,
        dragMode: patch.dragMode ?? current.dragMode,
        viewport: patch.viewport ?? current.viewport,
        previewUrl: patch.previewUrl !== undefined ? patch.previewUrl : current.previewUrl,
        tabId: patch.tabId !== undefined ? patch.tabId : current.tabId,
        workspaceRoot:
          patch.workspaceRoot !== undefined ? patch.workspaceRoot : current.workspaceRoot,
        selectedElement:
          patch.selectedElement !== undefined ? patch.selectedElement : current.selectedElement,
        lastOutcome: patch.lastOutcome !== undefined ? patch.lastOutcome : current.lastOutcome,
        updatedAt,
      };
      const nextMap = new Map(map);
      nextMap.set(threadId, updated);
      return [updated, nextMap] as const;
    });
    yield* PubSub.publish(pubsub, { threadId, state: next });
    if (next.workspaceRoot) {
      const serverEntry = previewServers.get(normalizePathForCompare(next.workspaceRoot, platform));
      if (serverEntry) {
        serverEntry.lastActivityAt = yield* nowMillis;
      }
    }
    return next;
  });

  const recordOutcome = Effect.fn("SandboxDesignService.recordOutcome")(function* (
    threadId: string,
    outcome: Omit<SandboxDesignSaveOutcome, "updatedAt">,
  ) {
    const updatedAt = yield* nowIso;
    return yield* updateState(threadId, {
      lastOutcome: {
        ...outcome,
        updatedAt,
      },
    });
  });

  const subscribe = (threadId: string): Stream.Stream<SandboxDesignSessionState> =>
    Stream.fromPubSub(pubsub).pipe(
      Stream.filter((event) => event.threadId === threadId),
      Stream.map((event) => event.state),
    );

  const assertWorkspaceAllowed = Effect.fn("SandboxDesignService.assertWorkspaceAllowed")(
    function* (workspaceRoot: string) {
      const trimmed = workspaceRoot.trim();
      if (!trimmed || trimmed.includes("\0") || !path.isAbsolute(trimmed)) {
        return yield* new SandboxDesignWorkspaceLockError({
          message: "Active thread has no valid absolute workspaceRoot for Design Mode writes.",
        });
      }
      const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
      const execPath = process.execPath;
      if (isAppBundlePath(trimmed, { platform, resourcesPath, execPath })) {
        return yield* new SandboxDesignWorkspaceLockError({
          message:
            "Refused to write into the installed app bundle. sandbox_design_* tools may only write inside the active thread's workspaceRoot.",
        });
      }
      return trimmed;
    },
  );

  const idlePreviewSnapshot = (workspaceRoot: string): ManagedPreviewServerSnapshot => ({
    status: "idle",
    workspaceRoot,
    url: null,
    port: null,
    command: null,
    error: null,
  });

  const stopEntry = (normKey: string) => {
    const existing = previewServers.get(normKey);
    if (!existing) return;
    existing.launchToken += 1;
    existing.process?.stop();
    previewServers.delete(normKey);
  };

  const evictOtherActiveServers = (keepKey: string) => {
    const activeEntries: Array<[string, ManagedServerEntry]> = [];
    for (const [entryKey, entry] of previewServers.entries()) {
      if (entryKey === keepKey) continue;
      if (entry.snapshot.status === "running" || entry.snapshot.status === "starting") {
        activeEntries.push([entryKey, entry]);
      }
    }
    if (activeEntries.length < MAX_ACTIVE_MANAGED_SERVERS) return;
    activeEntries.sort((a, b) => a[1].lastActivityAt - b[1].lastActivityAt);
    const excess = activeEntries.length + 1 - MAX_ACTIVE_MANAGED_SERVERS;
    for (const [staleKey] of activeEntries.slice(0, Math.max(0, excess))) {
      stopEntry(staleKey);
    }
  };

  const reapIdlePreviewServers = Effect.fn("SandboxDesignService.reapIdlePreviewServers")(
    function* () {
      if (previewServers.size === 0) return;
      const now = yield* nowMillis;
      const states = yield* Ref.get(statesRef);
      const activeDesignRoots = new Set<string>();
      for (const session of states.values()) {
        if (session.mode === "design" && session.workspaceRoot) {
          activeDesignRoots.add(normalizePathForCompare(session.workspaceRoot, platform));
        }
      }
      for (const [key, entry] of previewServers.entries()) {
        if (entry.snapshot.status !== "running" && entry.snapshot.status !== "starting") continue;
        if (activeDesignRoots.has(key)) {
          entry.lastActivityAt = now;
          continue;
        }
        if (now - entry.lastActivityAt >= IDLE_MANAGED_PREVIEW_SERVER_TTL_MS) {
          stopEntry(key);
        }
      }
    },
  );

  yield* Effect.forkScoped(
    reapIdlePreviewServers().pipe(
      Effect.ignore,
      Effect.repeat(Schedule.spaced(MANAGED_PREVIEW_REAP_INTERVAL)),
    ),
  );

  const getPreviewServerStatus = Effect.fn("SandboxDesignService.getPreviewServerStatus")(
    function* (workspaceRoot: string) {
      const allowedRoot = yield* assertWorkspaceAllowed(workspaceRoot);
      const key = normalizePathForCompare(allowedRoot, platform);
      const entry = previewServers.get(key);
      if (!entry) return idlePreviewSnapshot(allowedRoot);
      entry.lastActivityAt = yield* nowMillis;
      if (entry.snapshot.status === "running" && entry.snapshot.url) {
        const alive = yield* Effect.promise(() => probeHttpServerReady(entry.snapshot.url!));
        if (!alive && entry.exited) {
          entry.snapshot = {
            ...entry.snapshot,
            status: "error",
            error:
              entry.outputTail.slice(-3).join(" ").trim() ||
              `Preview server exited (${entry.exitCode ?? "unknown"}).`,
          };
        }
      }
      return entry.snapshot;
    },
  );

  const stopPreviewServer = Effect.fn("SandboxDesignService.stopPreviewServer")(function* (
    workspaceRoot: string,
  ) {
    const allowedRoot = yield* assertWorkspaceAllowed(workspaceRoot);
    const key = normalizePathForCompare(allowedRoot, platform);
    stopEntry(key);
    return idlePreviewSnapshot(allowedRoot);
  });

  const ensurePreviewServer = Effect.fn("SandboxDesignService.ensurePreviewServer")(
    function* (input: { readonly workspaceRoot: string; readonly command?: string | undefined }) {
      const allowedRoot = yield* assertWorkspaceAllowed(input.workspaceRoot);
      const key = normalizePathForCompare(allowedRoot, platform);
      const existing = previewServers.get(key);
      const now = yield* nowMillis;

      if (existing && !input.command) {
        if (existing.snapshot.status === "starting") {
          existing.lastActivityAt = now;
          return existing.snapshot;
        }
        if (existing.snapshot.status === "running" && existing.snapshot.url && !existing.exited) {
          const alive = yield* Effect.promise(() => probeHttpServerReady(existing.snapshot.url!));
          if (alive) {
            existing.lastActivityAt = now;
            return existing.snapshot;
          }
        }
        if (existing.snapshot.status === "error" || existing.exited) {
          stopEntry(key);
        }
      } else if (existing && input.command) {
        stopEntry(key);
      }

      evictOtherActiveServers(key);

      const packageJsonPath = path.join(allowedRoot, "package.json");
      const packageJsonRaw = yield* fs
        .readFileString(packageJsonPath)
        .pipe(Effect.catch(() => Effect.succeed("")));
      const lockfiles = new Set<string>();
      for (const candidate of [
        "pnpm-lock.yaml",
        "bun.lock",
        "bun.lockb",
        "yarn.lock",
        "package-lock.json",
      ]) {
        const exists = yield* fs
          .exists(path.join(allowedRoot, candidate))
          .pipe(Effect.catch(() => Effect.succeed(false)));
        if (exists) lockfiles.add(candidate);
      }

      const reservedPorts = new Set<number>();
      for (const entry of previewServers.values()) {
        if (entry.snapshot.port !== null && !entry.exited) {
          reservedPorts.add(entry.snapshot.port);
        }
      }
      const port = yield* Effect.promise(() => findAvailablePreviewPort(reservedPorts));
      const detected = buildDevCommandFromPackageJson({
        packageJsonRaw,
        packageManager: detectPackageManagerFromFiles(lockfiles),
        port,
        customCommand: input.command,
      });

      if (!detected) {
        const noScript: ManagedPreviewServerSnapshot = {
          status: "no-script",
          workspaceRoot: allowedRoot,
          url: null,
          port: null,
          command: null,
          error: null,
        };
        previewServers.set(key, {
          snapshot: noScript,
          process: null,
          detectedUrl: null,
          outputTail: [],
          exited: true,
          exitCode: null,
          launchToken: nextLaunchToken++,
          lastActivityAt: now,
        });
        return noScript;
      }

      const token = nextLaunchToken++;
      const entry: ManagedServerEntry = {
        snapshot: {
          status: "starting",
          workspaceRoot: allowedRoot,
          url: null,
          port,
          command: detected.displayCommand,
          error: null,
        },
        process: null,
        detectedUrl: null,
        outputTail: [],
        exited: false,
        exitCode: null,
        launchToken: token,
        lastActivityAt: now,
      };
      previewServers.set(key, entry);

      entry.process = spawnPreviewDevProcess({
        workspaceRoot: allowedRoot,
        bin: detected.bin,
        args: detected.args,
        port,
        platform,
        onOutput: (chunk) => {
          if (entry.launchToken !== token) return;
          const cleanLines = stripAnsi(chunk)
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          if (cleanLines.length > 0) {
            entry.outputTail = [...entry.outputTail, ...cleanLines].slice(-12);
          }
          if (!entry.detectedUrl) {
            const foundUrl =
              extractLocalPreviewUrl(chunk) ??
              extractLocalPreviewUrl(entry.outputTail.slice(-3).join(" ")) ??
              extractLocalPreviewUrl(entry.outputTail.slice(-3).join(""));
            if (foundUrl) {
              entry.detectedUrl = foundUrl;
            }
          }
        },
        onExit: (code) => {
          if (entry.launchToken !== token) return;
          entry.exited = true;
          entry.exitCode = code;
          if (entry.snapshot.status === "starting" || entry.snapshot.status === "running") {
            const detail = entry.outputTail.slice(-3).join(" ").trim();
            entry.snapshot = {
              ...entry.snapshot,
              status: "error",
              error: detail || `Server exited with code ${code ?? "unknown"}.`,
            };
          }
        },
      });

      yield* Effect.forkDetach(
        Effect.promise(async () => {
          const deadline = Date.now() + 35_000;
          while (Date.now() < deadline) {
            if (entry.launchToken !== token || entry.exited) return;
            const candidateUrl = entry.detectedUrl ?? `http://localhost:${port}`;
            const ready = await probeHttpServerReady(candidateUrl);
            if (entry.launchToken !== token || entry.exited) return;
            if (ready) {
              let resolvedPort = entry.snapshot.port;
              try {
                const parsedPort = Number(new URL(candidateUrl).port);
                if (Number.isInteger(parsedPort) && parsedPort > 0) {
                  resolvedPort = parsedPort;
                }
              } catch {
                // keep existing port
              }
              entry.snapshot = {
                ...entry.snapshot,
                status: "running",
                url: candidateUrl,
                port: resolvedPort,
                error: null,
              };
              return;
            }
            await new Promise((r) => setTimeout(r, 400));
          }
          if (entry.launchToken === token && entry.snapshot.status === "starting") {
            entry.snapshot = {
              ...entry.snapshot,
              status: "error",
              error:
                entry.outputTail.slice(-3).join(" ").trim() ||
                `Timed out waiting for ${detected.displayCommand} on port ${port}.`,
            };
          }
        }),
      );

      return entry.snapshot;
    },
  );

  const restartPreviewServer = Effect.fn("SandboxDesignService.restartPreviewServer")(
    function* (input: { readonly workspaceRoot: string; readonly command?: string | undefined }) {
      const allowedRoot = yield* assertWorkspaceAllowed(input.workspaceRoot);
      const key = normalizePathForCompare(allowedRoot, platform);
      stopEntry(key);
      return yield* ensurePreviewServer(input);
    },
  );

  const studioDir = () =>
    process.env.SANDBOX_STUDIO_DIR?.trim() || path.join(NodeOS.homedir(), ".sandbox", "studio");

  const resolveArtboardDir = Effect.fn("SandboxDesignService.resolveArtboardDir")(function* (
    scope: DesignArtboardScope,
    workspaceRoot?: string | null,
  ) {
    if (scope === "studio") {
      return studioDir();
    }
    if (!workspaceRoot || !workspaceRoot.trim()) {
      return yield* new SandboxDesignWorkspaceLockError({
        message: "Active project workspaceRoot is required for project-linked artboards.",
      });
    }
    const allowedRoot = yield* assertWorkspaceAllowed(workspaceRoot);
    return path.join(allowedRoot, ".sandbox", "design");
  });

  const validateArtboardFileName = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (
      !trimmed ||
      trimmed.includes("/") ||
      trimmed.includes("\\") ||
      trimmed.includes("..") ||
      trimmed.includes("\0")
    ) {
      return null;
    }
    if (!/\.(?:html|svg)$/i.test(trimmed)) return null;
    return trimmed;
  };

  const validateArtboardAssetName = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (
      !trimmed ||
      trimmed.includes("/") ||
      trimmed.includes("\\") ||
      trimmed.includes("..") ||
      trimmed.includes("\0")
    ) {
      return null;
    }
    if (!/^[a-zA-Z0-9._-]+\.(?:png|jpe?g|webp|svg|pdf)$/i.test(trimmed)) return null;
    return trimmed;
  };

  const assetMimeType = (fileName: string): string => {
    const lower = fileName.toLowerCase();
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".svg")) return "image/svg+xml";
    if (lower.endsWith(".pdf")) return "application/pdf";
    return "application/octet-stream";
  };

  const buildArtboardAssetUrl = (
    scope: DesignArtboardScope,
    assetName: string,
    workspaceRoot?: string | null,
  ): string => {
    const params = new URLSearchParams({ token: artboardAccessToken });
    if (scope === "project" && workspaceRoot) {
      params.set("workspaceRoot", workspaceRoot);
    }
    return `/api/sandbox-design/artboard-file/${scope}/assets/${encodeURIComponent(assetName)}?${params.toString()}`;
  };

  const buildArtboardUrls = (
    scope: DesignArtboardScope,
    fileName: string,
    workspaceRoot?: string | null,
  ) => {
    const params = new URLSearchParams({ token: artboardAccessToken });
    if (scope === "project" && workspaceRoot) {
      params.set("workspaceRoot", workspaceRoot);
    }
    const fileUrl = `/api/sandbox-design/artboard-file/${scope}/${encodeURIComponent(fileName)}?${params.toString()}`;
    const eventParams = new URLSearchParams({
      scope,
      fileName,
      token: artboardAccessToken,
    });
    if (scope === "project" && workspaceRoot) {
      eventParams.set("workspaceRoot", workspaceRoot);
    }
    const eventsUrl = `/api/sandbox-design/artboard-events?${eventParams.toString()}`;
    return { fileUrl, eventsUrl };
  };

  const listArtboardsInScope = Effect.fn("SandboxDesignService.listArtboardsInScope")(function* (
    scope: DesignArtboardScope,
    workspaceRoot?: string | null,
  ) {
    const dir = yield* resolveArtboardDir(scope, workspaceRoot);
    const exists = yield* fs.exists(dir).pipe(Effect.catch(() => Effect.succeed(false)));
    if (!exists) return [] as ReadonlyArray<DesignArtboardSummary>;
    const entries = yield* fs.readDirectory(dir).pipe(Effect.catch(() => Effect.succeed([])));
    const summaries: DesignArtboardSummary[] = [];
    for (const entry of entries) {
      const fileName = validateArtboardFileName(entry);
      if (!fileName) continue;
      const fullPath = path.join(dir, fileName);
      const stat = yield* fs.stat(fullPath).pipe(Effect.catch(() => Effect.succeed(null)));
      if (!stat || stat.type !== "File") continue;
      const content = yield* fs
        .readFileString(fullPath)
        .pipe(Effect.catch(() => Effect.succeed("")));
      const format = fileName.toLowerCase().endsWith(".svg") ? ("svg" as const) : ("html" as const);
      const meta = parseArtboardMeta(content, fileName, format);
      const slug = fileName.replace(/\.(?:html|svg)$/i, "");
      const mtimeMs = Option.isSome(stat.mtime) ? stat.mtime.value.getTime() : Date.now();
      const { fileUrl } = buildArtboardUrls(scope, fileName, workspaceRoot);
      summaries.push({
        id: `${scope}:${fileName}`,
        slug,
        fileName,
        format,
        scope,
        title: meta.title,
        preset: meta.preset,
        width: meta.width,
        height: meta.height,
        updatedAt: new Date(mtimeMs).toISOString(),
        url: fileUrl,
      });
    }
    summaries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return summaries;
  });

  const listArtboards = Effect.fn("SandboxDesignService.listArtboards")(function* (
    workspaceRoot?: string | null,
  ) {
    const studioArtboards = yield* listArtboardsInScope("studio", null);
    if (!workspaceRoot?.trim()) {
      return studioArtboards;
    }
    const projectArtboards = yield* listArtboardsInScope("project", workspaceRoot);
    return [...projectArtboards, ...studioArtboards];
  });

  const saveArtboardBinaryAsset = Effect.fn("SandboxDesignService.saveArtboardBinaryAsset")(
    function* (input: {
      readonly scope: DesignArtboardScope;
      readonly fileStem: string;
      readonly suffix: string;
      readonly ext: "png" | "jpg" | "jpeg" | "webp" | "svg";
      readonly bytes: Uint8Array;
      readonly workspaceRoot?: string | null | undefined;
    }) {
      const dir = yield* resolveArtboardDir(input.scope, input.workspaceRoot);
      const assetsDir = path.join(dir, "assets");
      yield* fs.makeDirectory(assetsDir, { recursive: true }).pipe(
        Effect.mapError(
          (cause) =>
            new SandboxDesignArtboardError({
              operation: "create",
              reason: "could not create artboard assets directory",
              cause,
            }),
        ),
      );
      const safeStem = sanitizeArtboardSlug(input.fileStem);
      const safeSuffix = sanitizeArtboardSlug(input.suffix);
      let candidate = `${safeStem}-${safeSuffix}.${input.ext}`;
      let counter = 2;
      while (
        yield* fs
          .exists(path.join(assetsDir, candidate))
          .pipe(Effect.catch(() => Effect.succeed(false)))
      ) {
        candidate = `${safeStem}-${safeSuffix}-${counter}.${input.ext}`;
        counter += 1;
      }
      const fullPath = path.join(assetsDir, candidate);
      yield* fs.writeFile(fullPath, input.bytes).pipe(
        Effect.mapError(
          (cause) =>
            new SandboxDesignArtboardError({
              operation: "save",
              reason: "could not write artboard binary asset",
              cause,
            }),
        ),
      );
      return {
        assetName: candidate,
        fullPath,
        url: buildArtboardAssetUrl(input.scope, candidate, input.workspaceRoot),
      };
    },
  );

  const readArtboardBinaryAsset = Effect.fn("SandboxDesignService.readArtboardBinaryAsset")(
    function* (input: {
      readonly scope: DesignArtboardScope;
      readonly assetName: string;
      readonly workspaceRoot?: string | null | undefined;
    }) {
      const assetName = validateArtboardAssetName(input.assetName);
      if (!assetName) {
        return yield* new SandboxDesignArtboardError({
          operation: "read",
          reason: "invalid artboard asset name",
        });
      }
      const dir = yield* resolveArtboardDir(input.scope, input.workspaceRoot);
      const fullPath = path.join(dir, "assets", assetName);
      const exists = yield* fs.exists(fullPath).pipe(Effect.catch(() => Effect.succeed(false)));
      if (!exists) {
        return yield* new SandboxDesignArtboardError({
          operation: "read",
          reason: "artboard asset not found",
        });
      }
      const bytes = yield* fs.readFile(fullPath).pipe(
        Effect.mapError(
          (cause) =>
            new SandboxDesignArtboardError({
              operation: "read",
              reason: "could not read artboard asset",
              cause,
            }),
        ),
      );
      return { bytes, mimeType: assetMimeType(assetName), fullPath };
    },
  );

  const createArtboard = Effect.fn("SandboxDesignService.createArtboard")(function* (input: {
    readonly scope: DesignArtboardScope;
    readonly workspaceRoot?: string | null | undefined;
    readonly title?: string | undefined;
    readonly preset?: DesignArtboardPresetId | undefined;
    readonly width?: number | undefined;
    readonly height?: number | undefined;
    readonly initialImageSrc?: string | undefined;
    readonly initialHtml?: string | undefined;
  }) {
    const dir = yield* resolveArtboardDir(input.scope, input.workspaceRoot);
    yield* fs.makeDirectory(dir, { recursive: true }).pipe(
      Effect.mapError(
        (cause) =>
          new SandboxDesignArtboardError({
            operation: "create",
            reason: "could not create artboard directory",
            cause,
          }),
      ),
    );
    const presetKey = input.preset ?? "4:5";
    const presetDims =
      presetKey !== "custom" && presetKey in ARTBOARD_PRESETS
        ? ARTBOARD_PRESETS[presetKey]
        : { width: 1080, height: 1350, label: "Custom" };
    const width = Math.max(120, Math.min(4096, Math.round(input.width ?? presetDims.width)));
    const height = Math.max(120, Math.min(4096, Math.round(input.height ?? presetDims.height)));
    const title =
      input.title?.trim() || (input.initialImageSrc ? "Edited Image" : "Untitled Poster");
    const baseSlug = sanitizeArtboardSlug(title);
    let candidateName = `${baseSlug}.html`;
    let suffix = 2;
    while (
      yield* fs
        .exists(path.join(dir, candidateName))
        .pipe(Effect.catch(() => Effect.succeed(false)))
    ) {
      candidateName = `${baseSlug}-${suffix}.html`;
      suffix += 1;
    }
    const fullPath = path.join(dir, candidateName);
    let resolvedInitialImageSrc = input.initialImageSrc;
    if (resolvedInitialImageSrc) {
      const dataMatch = /^data:image\/(png|jpeg|jpg|webp);base64,([a-zA-Z0-9+/=]+)$/i.exec(
        resolvedInitialImageSrc.trim(),
      );
      if (dataMatch) {
        const rawExt = dataMatch[1]!.toLowerCase();
        const ext = rawExt === "jpeg" ? "jpg" : (rawExt as "png" | "jpg" | "webp");
        const bytes = Buffer.from(dataMatch[2]!, "base64");
        const saved = yield* saveArtboardBinaryAsset({
          scope: input.scope,
          fileStem: baseSlug,
          suffix: "source",
          ext,
          bytes,
          workspaceRoot: input.workspaceRoot,
        });
        resolvedInitialImageSrc = saved.url;
      }
    }
    const html = input.initialHtml?.trim()
      ? normalizeExternalHtmlAsArtboard({
          rawHtml: input.initialHtml,
          title,
          preset: presetKey,
          width,
          height,
        })
      : buildStarterArtboardHtml({
          title,
          preset: presetKey,
          width,
          height,
          initialImageSrc: resolvedInitialImageSrc,
        });
    yield* fs.writeFileString(fullPath, html).pipe(
      Effect.mapError(
        (cause) =>
          new SandboxDesignArtboardError({
            operation: "create",
            reason: "could not write artboard file",
            cause,
          }),
      ),
    );
    const updatedAt = yield* nowIso;
    const { fileUrl } = buildArtboardUrls(input.scope, candidateName, input.workspaceRoot);
    return {
      id: `${input.scope}:${candidateName}`,
      slug: candidateName.replace(/\.html$/i, ""),
      fileName: candidateName,
      format: "html" as const,
      scope: input.scope,
      title,
      preset: presetKey,
      width,
      height,
      updatedAt,
      url: fileUrl,
    } satisfies DesignArtboardSummary;
  });

  const deleteArtboard = Effect.fn("SandboxDesignService.deleteArtboard")(function* (input: {
    readonly scope: DesignArtboardScope;
    readonly fileName: string;
    readonly workspaceRoot?: string | null | undefined;
  }) {
    const fileName = validateArtboardFileName(input.fileName);
    if (!fileName) {
      return yield* new SandboxDesignArtboardError({
        operation: "delete",
        reason: "invalid artboard file name",
      });
    }
    const dir = yield* resolveArtboardDir(input.scope, input.workspaceRoot);
    const fullPath = path.join(dir, fileName);
    yield* fs.remove(fullPath, { force: true }).pipe(
      Effect.mapError(
        (cause) =>
          new SandboxDesignArtboardError({
            operation: "delete",
            reason: "could not remove artboard file",
            cause,
          }),
      ),
    );
  });

  const readArtboardDocument = Effect.fn("SandboxDesignService.readArtboardDocument")(
    function* (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName: string;
      readonly workspaceRoot?: string | null | undefined;
    }) {
      const fileName = validateArtboardFileName(input.fileName);
      if (!fileName) {
        return yield* new SandboxDesignArtboardError({
          operation: "read",
          reason: "invalid artboard file name",
        });
      }
      const dir = yield* resolveArtboardDir(input.scope, input.workspaceRoot);
      const fullPath = path.join(dir, fileName);
      const content = yield* fs.readFileString(fullPath).pipe(
        Effect.mapError(
          (cause) =>
            new SandboxDesignArtboardError({
              operation: "read",
              reason: "artboard file not found",
              cause,
            }),
        ),
      );
      const stat = yield* fs.stat(fullPath).pipe(Effect.catch(() => Effect.succeed(null)));
      const mtimeMs = stat && Option.isSome(stat.mtime) ? stat.mtime.value.getTime() : Date.now();
      const format = fileName.toLowerCase().endsWith(".svg") ? ("svg" as const) : ("html" as const);
      const meta = parseArtboardMeta(content, fileName, format);
      const { fileUrl, eventsUrl } = buildArtboardUrls(input.scope, fileName, input.workspaceRoot);
      const servedContent =
        format === "html" ? injectArtboardLiveReload(content, eventsUrl) : content;
      return {
        summary: {
          id: `${input.scope}:${fileName}`,
          slug: fileName.replace(/\.(?:html|svg)$/i, ""),
          fileName,
          format,
          scope: input.scope,
          title: meta.title,
          preset: meta.preset,
          width: meta.width,
          height: meta.height,
          updatedAt: new Date(mtimeMs).toISOString(),
          url: fileUrl,
        } satisfies DesignArtboardSummary,
        content,
        servedContent,
      };
    },
  );

  const saveArtboardHtml = Effect.fn("SandboxDesignService.saveArtboardHtml")(function* (input: {
    readonly scope: DesignArtboardScope;
    readonly fileName: string;
    readonly html: string;
    readonly workspaceRoot?: string | null | undefined;
  }) {
    const fileName = validateArtboardFileName(input.fileName);
    if (!fileName || !fileName.toLowerCase().endsWith(".html")) {
      return yield* new SandboxDesignArtboardError({
        operation: "save",
        reason: "invalid HTML artboard file name",
      });
    }
    const dir = yield* resolveArtboardDir(input.scope, input.workspaceRoot);
    const fullPath = path.join(dir, fileName);
    const cleanedHtml = stripArtboardRuntimeArtifacts(input.html);
    recentArtboardSelfSaves.set(normalizePathForCompare(fullPath, platform), Date.now());
    yield* fs.writeFileString(fullPath, cleanedHtml).pipe(
      Effect.mapError(
        (cause) =>
          new SandboxDesignArtboardError({
            operation: "save",
            reason: "could not write artboard HTML",
            cause,
          }),
      ),
    );
    const meta = parseArtboardMeta(cleanedHtml, fileName, "html");
    const updatedAt = yield* nowIso;
    const { fileUrl } = buildArtboardUrls(input.scope, fileName, input.workspaceRoot);
    return {
      id: `${input.scope}:${fileName}`,
      slug: fileName.replace(/\.html$/i, ""),
      fileName,
      format: "html" as const,
      scope: input.scope,
      title: meta.title,
      preset: meta.preset,
      width: meta.width,
      height: meta.height,
      updatedAt,
      url: fileUrl,
    } satisfies DesignArtboardSummary;
  });

  const resizeArtboard = Effect.fn("SandboxDesignService.resizeArtboard")(function* (input: {
    readonly scope: DesignArtboardScope;
    readonly fileName: string;
    readonly preset: DesignArtboardPresetId;
    readonly width?: number | undefined;
    readonly height?: number | undefined;
    readonly workspaceRoot?: string | null | undefined;
  }) {
    const fileName = validateArtboardFileName(input.fileName);
    if (!fileName) {
      return yield* new SandboxDesignArtboardError({
        operation: "resize",
        reason: "invalid artboard file name",
      });
    }
    const presetDims =
      input.preset !== "custom" && input.preset in ARTBOARD_PRESETS
        ? ARTBOARD_PRESETS[input.preset]
        : { width: 1080, height: 1350, label: "Custom" };
    const width = Math.max(120, Math.min(4096, Math.round(input.width ?? presetDims.width)));
    const height = Math.max(120, Math.min(4096, Math.round(input.height ?? presetDims.height)));
    const dir = yield* resolveArtboardDir(input.scope, input.workspaceRoot);
    const fullPath = path.join(dir, fileName);
    const content = yield* fs.readFileString(fullPath).pipe(
      Effect.mapError(
        (cause) =>
          new SandboxDesignArtboardError({
            operation: "resize",
            reason: "artboard file not found",
            cause,
          }),
      ),
    );
    const format = fileName.toLowerCase().endsWith(".svg") ? ("svg" as const) : ("html" as const);
    let nextContent = stripArtboardRuntimeArtifacts(content);
    if (format === "svg") {
      nextContent = nextContent
        .replace(/(<svg\b[^>]*\bwidth=["']?)[\d.]+(["']?)/i, `$1${width}$2`)
        .replace(/(<svg\b[^>]*\bheight=["']?)[\d.]+(["']?)/i, `$1${height}$2`)
        .replace(/(<svg\b[^>]*\bviewBox=["'])[^"']*(["'])/i, `$10 0 ${width} ${height}$2`);
    } else {
      const safePreset = escapeHtmlText(input.preset);
      nextContent = nextContent
        .replace(/data-artboard-preset=["'][^"']*["']/i, `data-artboard-preset="${safePreset}"`)
        .replace(/data-artboard-width=["']\d+["']/i, `data-artboard-width="${width}"`)
        .replace(/data-artboard-height=["']\d+["']/i, `data-artboard-height="${height}"`);
      nextContent = nextContent.replace(
        /(<(?:main|div)\b[^>]*data-sandbox-artboard="true"[^>]*\bstyle=")([^"]*)(")/i,
        (_m, prefix: string, styleBody: string, suffix: string) => {
          const updatedStyle = styleBody
            .replace(/\bwidth:\s*\d+(?:\.\d+)?px\s*;?/i, `width:${width}px;`)
            .replace(/\bheight:\s*\d+(?:\.\d+)?px\s*;?/i, `height:${height}px;`);
          return `${prefix}${updatedStyle}${suffix}`;
        },
      );
      nextContent = nextContent.replace(
        /<span>\d+\s*×\s*\d+<\/span>\s*<span>[^<]*<\/span>/i,
        `<span>${width} × ${height}</span>\n        <span>${safePreset}</span>`,
      );
    }
    recentArtboardSelfSaves.set(normalizePathForCompare(fullPath, platform), Date.now());
    yield* fs.writeFileString(fullPath, nextContent).pipe(
      Effect.mapError(
        (cause) =>
          new SandboxDesignArtboardError({
            operation: "resize",
            reason: "could not write resized artboard",
            cause,
          }),
      ),
    );
    const meta = parseArtboardMeta(nextContent, fileName, format);
    const updatedAt = yield* nowIso;
    const { fileUrl } = buildArtboardUrls(input.scope, fileName, input.workspaceRoot);
    return {
      id: `${input.scope}:${fileName}`,
      slug: fileName.replace(/\.(?:html|svg)$/i, ""),
      fileName,
      format,
      scope: input.scope,
      title: meta.title,
      preset: meta.preset,
      width: meta.width,
      height: meta.height,
      updatedAt,
      url: fileUrl,
    } satisfies DesignArtboardSummary;
  });

  const listDesignAssetsInScope = Effect.fn("SandboxDesignService.listDesignAssetsInScope")(
    function* (scope: DesignArtboardScope, workspaceRoot?: string | null) {
      const dir = yield* resolveArtboardDir(scope, workspaceRoot);
      const artboards = yield* listArtboardsInScope(scope, workspaceRoot);
      const entries: DesignAssetEntry[] = [];
      for (const artboard of artboards) {
        entries.push({
          id: `artboard:${artboard.id}`,
          name: artboard.fileName,
          title: artboard.title,
          kind: "artboard",
          scope,
          relativePath:
            scope === "project"
              ? `.sandbox/design/${artboard.fileName}`
              : path.join(dir, artboard.fileName),
          fullPath: path.join(dir, artboard.fileName),
          url: artboard.url,
          width: artboard.width,
          height: artboard.height,
        });
      }
      const assetsDir = path.join(dir, "assets");
      const assetsExist = yield* fs
        .exists(assetsDir)
        .pipe(Effect.catch(() => Effect.succeed(false)));
      if (assetsExist) {
        const assetNames = yield* fs
          .readDirectory(assetsDir)
          .pipe(Effect.catch(() => Effect.succeed([])));
        for (const rawName of assetNames) {
          const safeName = validateArtboardAssetName(rawName);
          if (!safeName) continue;
          const fullPath = path.join(assetsDir, safeName);
          const stat = yield* fs.stat(fullPath).pipe(Effect.catch(() => Effect.succeed(null)));
          if (!stat || stat.type !== "File") continue;
          entries.push({
            id: `asset:${scope}:${safeName}`,
            name: safeName,
            title: safeName.replace(/\.[^.]+$/, ""),
            kind: "asset",
            scope,
            relativePath: scope === "project" ? `.sandbox/design/assets/${safeName}` : fullPath,
            fullPath,
            url: buildArtboardAssetUrl(scope, safeName, workspaceRoot),
          });
        }
      }
      return entries;
    },
  );

  const listDesignAssets = Effect.fn("SandboxDesignService.listDesignAssets")(function* (
    workspaceRoot?: string | null,
  ) {
    const studioEntries = yield* listDesignAssetsInScope("studio", null);
    if (!workspaceRoot?.trim()) return studioEntries;
    const projectEntries = yield* listDesignAssetsInScope("project", workspaceRoot);
    return [...projectEntries, ...studioEntries];
  });

  const isPathInsideRoot = (candidate: string, root: string): boolean => {
    const resolvedCandidate = path.resolve(candidate);
    const resolvedRoot = path.resolve(root);
    return (
      resolvedCandidate === resolvedRoot ||
      resolvedCandidate.startsWith(`${resolvedRoot}${path.sep}`)
    );
  };

  const resolveHtmlSourceForImage = Effect.fn("SandboxDesignService.resolveHtmlSourceForImage")(
    function* (input: {
      readonly imagePath?: string | undefined;
      readonly htmlSourcePath?: string | undefined;
      readonly workspaceRoot?: string | null | undefined;
      readonly scope?: DesignArtboardScope | undefined;
      readonly title?: string | undefined;
      readonly width?: number | undefined;
      readonly height?: number | undefined;
    }) {
      const allowedRoot = input.workspaceRoot?.trim()
        ? yield* assertWorkspaceAllowed(input.workspaceRoot)
        : null;
      const studioRoot = studioDir();
      const scope: DesignArtboardScope = input.scope ?? (allowedRoot ? "project" : "studio");
      const candidates: string[] = [];

      const pushIfContained = (rawPath: string) => {
        const trimmed = rawPath.trim();
        if (!trimmed) return;
        const abs = path.isAbsolute(trimmed)
          ? path.resolve(trimmed)
          : allowedRoot
            ? path.resolve(allowedRoot, trimmed)
            : "";
        if (!abs) return;
        if (
          (allowedRoot && isPathInsideRoot(abs, allowedRoot)) ||
          isPathInsideRoot(abs, studioRoot)
        ) {
          if (!candidates.includes(abs)) candidates.push(abs);
        }
      };

      if (input.htmlSourcePath) {
        pushIfContained(input.htmlSourcePath);
      }

      if (input.imagePath) {
        const rawImage = input.imagePath.trim();
        const absImage = path.isAbsolute(rawImage)
          ? path.resolve(rawImage)
          : allowedRoot
            ? path.resolve(allowedRoot, rawImage)
            : "";
        if (absImage) {
          const parsed = path.parse(absImage);
          const stem = parsed.name.replace(/\.preview$/i, "").replace(/-source$/i, "");
          pushIfContained(path.join(parsed.dir, `${stem}.html`));
          pushIfContained(path.join(parsed.dir, `${stem}.htm`));
          if (allowedRoot) {
            pushIfContained(
              path.join(allowedRoot, ".sandbox", "design", `${sanitizeArtboardSlug(stem)}.html`),
            );
          }
          pushIfContained(path.join(studioRoot, `${sanitizeArtboardSlug(stem)}.html`));
        }
      }

      const existing = yield* listArtboards(allowedRoot);
      const projectDesignDir = allowedRoot
        ? path.resolve(path.join(allowedRoot, ".sandbox", "design"))
        : null;
      const resolvedStudioDir = path.resolve(studioRoot);
      const orderedCandidates = [...candidates].toSorted((a, b) => {
        const aDir = path.resolve(path.dirname(a));
        const bDir = path.resolve(path.dirname(b));
        const aManaged =
          aDir === resolvedStudioDir || (projectDesignDir !== null && aDir === projectDesignDir);
        const bManaged =
          bDir === resolvedStudioDir || (projectDesignDir !== null && bDir === projectDesignDir);
        return Number(bManaged) - Number(aManaged);
      });

      for (const candidate of orderedCandidates) {
        if (!/\.(?:html?)$/i.test(candidate)) continue;
        const exists = yield* fs.exists(candidate).pipe(Effect.catch(() => Effect.succeed(false)));
        if (!exists) continue;
        const candidateDir = path.dirname(candidate);
        const candidateName = path.basename(candidate);
        const directMatch = existing.find(
          (item) =>
            item.fileName === candidateName &&
            ((item.scope === "studio" && path.resolve(candidateDir) === resolvedStudioDir) ||
              (item.scope === "project" &&
                projectDesignDir !== null &&
                path.resolve(candidateDir) === projectDesignDir)),
        );
        if (directMatch) {
          return { matched: true as const, artboard: directMatch };
        }
        const rawHtml = yield* fs
          .readFileString(candidate)
          .pipe(Effect.catch(() => Effect.succeed("")));
        if (!rawHtml.trim()) continue;
        const parsedMeta = parseArtboardMeta(
          rawHtml,
          input.title?.trim() ? `${input.title.trim()}.html` : candidateName,
          "html",
        );
        const existingInScope = existing.find(
          (item) => item.scope === scope && item.slug === sanitizeArtboardSlug(parsedMeta.title),
        );
        if (existingInScope) {
          return { matched: true as const, artboard: existingInScope };
        }
        const created = yield* createArtboard({
          scope,
          workspaceRoot: allowedRoot,
          title: parsedMeta.title,
          preset: "custom",
          width: input.width ?? parsedMeta.width,
          height: input.height ?? parsedMeta.height,
          initialHtml: rawHtml,
        });
        return { matched: true as const, artboard: created };
      }

      if (input.imagePath) {
        const stemSlug = sanitizeArtboardSlug(
          path.parse(input.imagePath.trim()).name.replace(/\.preview$/i, ""),
        );
        const slugMatch = existing.find((item) => item.slug === stemSlug);
        if (slugMatch) {
          return { matched: true as const, artboard: slugMatch };
        }
      }

      return { matched: false as const };
    },
  );

  const resolveArtboardSourceImage = Effect.fn("SandboxDesignService.resolveArtboardSourceImage")(
    function* (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName?: string | undefined;
      readonly imageSrc?: string | undefined;
      readonly imagePath?: string | undefined;
      readonly workspaceRoot?: string | null | undefined;
    }) {
      let width = 1080;
      let height = 1350;
      let title = "Converted Layer Design";
      let preset = "custom";
      let srcCandidate = input.imageSrc?.trim() || "";

      if (input.fileName) {
        const doc = yield* readArtboardDocument({
          scope: input.scope,
          fileName: input.fileName,
          workspaceRoot: input.workspaceRoot,
        });
        width = doc.summary.width;
        height = doc.summary.height;
        title = doc.summary.title;
        preset = doc.summary.preset;
        if (!srcCandidate) {
          const imgMatch = /<img\b[^>]*\bsrc=["']([^"']+)["']/i.exec(doc.content);
          if (imgMatch?.[1]) srcCandidate = imgMatch[1].trim();
        }
      }

      if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(srcCandidate)) {
        return {
          imageDataUrl: srcCandidate,
          fullPath: null,
          width,
          height,
          title,
          preset,
        };
      }

      if (
        srcCandidate.includes("/api/sandbox-design/artboard-file/") &&
        URL.canParse(srcCandidate, "http://localhost")
      ) {
        const parsedUrl = new URL(srcCandidate, "http://localhost");
        const parts = parsedUrl.pathname
          .slice("/api/sandbox-design/artboard-file/".length)
          .split("/");
        const assetScope = parts[0];
        const folder = parts[1];
        const assetName = parts[2] ? decodeURIComponent(parts[2]) : "";
        if (
          (assetScope === "project" || assetScope === "studio") &&
          folder === "assets" &&
          assetName
        ) {
          const loaded = yield* readArtboardBinaryAsset({
            scope: assetScope,
            assetName,
            workspaceRoot:
              parsedUrl.searchParams.get("workspaceRoot")?.trim() || input.workspaceRoot,
          }).pipe(Effect.option);
          if (Option.isSome(loaded)) {
            return {
              imageDataUrl: `data:${loaded.value.mimeType};base64,${Buffer.from(loaded.value.bytes).toString("base64")}`,
              fullPath: loaded.value.fullPath,
              width,
              height,
              title,
              preset,
            };
          }
        }
      }

      if (input.imagePath) {
        const allowedRoot = input.workspaceRoot?.trim()
          ? yield* assertWorkspaceAllowed(input.workspaceRoot)
          : null;
        const studioRoot = studioDir();
        const abs = path.isAbsolute(input.imagePath)
          ? path.resolve(input.imagePath)
          : allowedRoot
            ? path.resolve(allowedRoot, input.imagePath)
            : "";
        if (
          abs &&
          ((allowedRoot && isPathInsideRoot(abs, allowedRoot)) || isPathInsideRoot(abs, studioRoot))
        ) {
          const bytes = yield* fs.readFile(abs).pipe(
            Effect.mapError(
              (cause) =>
                new SandboxDesignArtboardError({
                  operation: "read",
                  reason: "could not read source image file",
                  cause,
                }),
            ),
          );
          return {
            imageDataUrl: `data:${assetMimeType(abs)};base64,${Buffer.from(bytes).toString("base64")}`,
            fullPath: abs,
            width,
            height,
            title,
            preset,
          };
        }
      }

      return yield* new SandboxDesignArtboardError({
        operation: "read",
        reason: "no raster source image found on artboard",
      });
    },
  );

  const applyDecomposedLayers = Effect.fn("SandboxDesignService.applyDecomposedLayers")(
    function* (input: {
      readonly scope: DesignArtboardScope;
      readonly workspaceRoot?: string | null | undefined;
      readonly fileName?: string | undefined;
      readonly title?: string | undefined;
      readonly preset?: string | undefined;
      readonly width: number;
      readonly height: number;
      readonly backgroundColor?: string | undefined;
      readonly cleanPlateBase64?: string | undefined;
      readonly crops: ReadonlyArray<{
        readonly id: string;
        readonly pngBase64: string;
      }>;
      readonly layers: ReadonlyArray<DecomposedLayerInput>;
    }) {
      const targetArtboard = input.fileName
        ? (yield* readArtboardDocument({
            scope: input.scope,
            fileName: input.fileName,
            workspaceRoot: input.workspaceRoot,
          })).summary
        : yield* createArtboard({
            scope: input.scope,
            workspaceRoot: input.workspaceRoot,
            title: input.title ?? "Converted Design",
            preset: "custom",
            width: input.width,
            height: input.height,
          });
      const fileStem = targetArtboard.slug;
      const assetUrls: string[] = [];
      const assetPaths: string[] = [];
      let cleanPlateUrl: string | undefined;

      if (input.cleanPlateBase64) {
        const cleanBytes = Buffer.from(input.cleanPlateBase64, "base64");
        const savedPlate = yield* saveArtboardBinaryAsset({
          scope: input.scope,
          fileStem,
          suffix: "clean-plate",
          ext: "png",
          bytes: cleanBytes,
          workspaceRoot: input.workspaceRoot,
        });
        cleanPlateUrl = savedPlate.url;
        assetUrls.push(savedPlate.url);
        assetPaths.push(savedPlate.fullPath);
      }

      const cropUrlById = new Map<string, string>();
      for (const [index, crop] of input.crops.entries()) {
        if (!crop.pngBase64) continue;
        const cropBytes = Buffer.from(crop.pngBase64, "base64");
        const savedCrop = yield* saveArtboardBinaryAsset({
          scope: input.scope,
          fileStem,
          suffix: `layer-${index + 1}`,
          ext: "png",
          bytes: cropBytes,
          workspaceRoot: input.workspaceRoot,
        });
        cropUrlById.set(crop.id, savedCrop.url);
        assetUrls.push(savedCrop.url);
        assetPaths.push(savedCrop.fullPath);
      }

      const resolvedLayers = input.layers.map((layer) => {
        if (layer.kind !== "image") return layer;
        const cropUrl = layer.id ? cropUrlById.get(layer.id) : undefined;
        return cropUrl ? { ...layer, imageUrl: cropUrl } : layer;
      });

      const html = buildDecomposedArtboardHtml({
        title: input.title ?? targetArtboard.title,
        preset: input.preset ?? targetArtboard.preset,
        width: input.width,
        height: input.height,
        scope: input.scope,
        backgroundColor: input.backgroundColor,
        cleanPlateUrl,
        layers: resolvedLayers,
      });

      const updated = yield* saveArtboardHtml({
        scope: input.scope,
        fileName: targetArtboard.fileName,
        html,
        workspaceRoot: input.workspaceRoot,
      });

      return {
        artboard: updated,
        assetUrls,
        assetPaths,
        layerCount: resolvedLayers.length,
      };
    },
  );

  const watchArtboardEvents = (input: {
    readonly scope: DesignArtboardScope;
    readonly fileName: string;
    readonly workspaceRoot?: string | null | undefined;
  }): Stream.Stream<{ readonly type: "reload" }> => {
    const fileName = validateArtboardFileName(input.fileName);
    if (!fileName) return Stream.empty;
    const baseDir =
      input.scope === "studio"
        ? studioDir()
        : input.workspaceRoot?.trim()
          ? path.join(input.workspaceRoot.trim(), ".sandbox", "design")
          : null;
    if (!baseDir) return Stream.empty;
    const fullPath = path.join(baseDir, fileName);
    const normKey = normalizePathForCompare(fullPath, platform);
    return Stream.callback<{ readonly type: "reload" }>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          let debounceTimer: ReturnType<typeof setTimeout> | null = null;
          let watcher: NodeFS.FSWatcher | null = null;
          try {
            watcher = NodeFS.watch(fullPath, () => {
              const lastSelfSave = recentArtboardSelfSaves.get(normKey) ?? 0;
              if (Date.now() - lastSelfSave < 400) return;
              if (debounceTimer) clearTimeout(debounceTimer);
              debounceTimer = setTimeout(() => {
                Queue.offerUnsafe(queue, { type: "reload" });
              }, 120);
            });
          } catch {
            // File may not exist yet or watch may be unsupported; ignore cleanly.
          }
          return {
            close: () => {
              if (debounceTimer) clearTimeout(debounceTimer);
              watcher?.close();
            },
          };
        }),
        (handle) => Effect.sync(() => handle.close()),
      ),
    );
  };

  const verifyArtboardToken = (token: string | null | undefined): boolean =>
    typeof token === "string" && token.length > 0 && token === artboardAccessToken;

  return SandboxDesignService.of({
    getState,
    updateState,
    recordOutcome,
    subscribe,
    assertWorkspaceAllowed,
    getPreviewServerStatus,
    ensurePreviewServer,
    stopPreviewServer,
    restartPreviewServer,
    verifyArtboardToken,
    listArtboards,
    createArtboard,
    deleteArtboard,
    readArtboardDocument,
    saveArtboardHtml,
    resizeArtboard,
    watchArtboardEvents,
    readArtboardBinaryAsset,
    saveArtboardBinaryAsset,
    listDesignAssets,
    resolveHtmlSourceForImage,
    resolveArtboardSourceImage,
    applyDecomposedLayers,
  });
});

export const layer = Layer.effect(SandboxDesignService, make);
