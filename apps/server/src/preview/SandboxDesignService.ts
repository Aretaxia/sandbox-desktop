import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import type {
  SandboxDesignSaveOutcome,
  SandboxDesignSessionState,
  SandboxDesignStatePatch,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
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
export type DesignArtboardPresetId = "1:1" | "4:5" | "16:9" | "og" | "a4" | "custom";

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

const ARTBOARD_PRESETS: Record<
  Exclude<DesignArtboardPresetId, "custom">,
  { readonly width: number; readonly height: number; readonly label: string }
> = {
  "1:1": { width: 1080, height: 1080, label: "1:1 Square" },
  "4:5": { width: 1080, height: 1350, label: "4:5 Poster" },
  "16:9": { width: 1920, height: 1080, label: "16:9 Slide" },
  og: { width: 1200, height: 630, label: "OG 1200×630" },
  a4: { width: 794, height: 1123, label: "A4 Print" },
};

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
  const bodyContent = input.initialImageSrc
    ? `    <img
      src="${escapeHtmlText(input.initialImageSrc)}"
      alt="${safeTitle}"
      style="position:relative;display:block;width:100%;height:100%;object-fit:contain;"
    />`
    : `    <div
      style="display:flex;flex-direction:column;justify-content:space-between;width:100%;height:100%;padding:64px;box-sizing:border-box;background:linear-gradient(155deg,#ffffff 0%,#f4f5f7 100%);"
    >
      <span
        style="display:inline-flex;align-self:flex-start;padding:8px 14px;border-radius:999px;background:#111827;color:#ffffff;font-size:16px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;"
      >
        Studio Draft
      </span>
      <div style="display:flex;flex-direction:column;gap:20px;max-width:85%;">
        <h1 style="margin:0;font-size:64px;line-height:1.05;font-weight:700;letter-spacing:-0.03em;color:#111827;">
          ${safeTitle}
        </h1>
        <p style="margin:0;font-size:26px;line-height:1.45;color:#4b5563;">
          Select any text or layer to edit, drag freely, or refine with AI.
        </p>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;border-top:1px solid #e5e7eb;padding-top:24px;font-size:18px;color:#6b7280;">
        <span>${input.width} × ${input.height}</span>
        <span>${safePreset}</span>
      </div>
    </div>`;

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
      background: #e5e7eb;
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
    .replace(/<script\b[^>]*\bdata-sandbox-artboard-reload\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/\n{3,}/g, "\n\n");
}

function injectArtboardLiveReload(html: string, eventsUrl: string): string {
  const snippet = `<script data-sandbox-artboard-reload>(function(){try{var es=new EventSource(${JSON.stringify(eventsUrl)});es.addEventListener("reload",function(){window.location.reload();});}catch(e){}})();</script>`;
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
    readonly watchArtboardEvents: (input: {
      readonly scope: DesignArtboardScope;
      readonly fileName: string;
      readonly workspaceRoot?: string | null | undefined;
    }) => Stream.Stream<{ readonly type: "reload" }>;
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

  const getPreviewServerStatus = Effect.fn("SandboxDesignService.getPreviewServerStatus")(
    function* (workspaceRoot: string) {
      const allowedRoot = yield* assertWorkspaceAllowed(workspaceRoot);
      const key = normalizePathForCompare(allowedRoot, platform);
      const entry = previewServers.get(key);
      if (!entry) return idlePreviewSnapshot(allowedRoot);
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

      if (existing && !input.command) {
        if (existing.snapshot.status === "starting") {
          return existing.snapshot;
        }
        if (existing.snapshot.status === "running" && existing.snapshot.url && !existing.exited) {
          const alive = yield* Effect.promise(() => probeHttpServerReady(existing.snapshot.url!));
          if (alive) {
            return existing.snapshot;
          }
        }
        if (existing.snapshot.status === "error" || existing.exited) {
          stopEntry(key);
        }
      } else if (existing && input.command) {
        stopEntry(key);
      }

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
            const foundUrl = extractLocalPreviewUrl(chunk);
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
              entry.snapshot = {
                ...entry.snapshot,
                status: "running",
                url: candidateUrl,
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

  const createArtboard = Effect.fn("SandboxDesignService.createArtboard")(function* (input: {
    readonly scope: DesignArtboardScope;
    readonly workspaceRoot?: string | null | undefined;
    readonly title?: string | undefined;
    readonly preset?: DesignArtboardPresetId | undefined;
    readonly width?: number | undefined;
    readonly height?: number | undefined;
    readonly initialImageSrc?: string | undefined;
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
    const html = buildStarterArtboardHtml({
      title,
      preset: presetKey,
      width,
      height,
      initialImageSrc: input.initialImageSrc,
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
    watchArtboardEvents,
  });
});

export const layer = Layer.effect(SandboxDesignService, make);
