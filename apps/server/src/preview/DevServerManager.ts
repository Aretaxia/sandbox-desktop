import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import { ChildProcess } from "effect/process";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as NodeNet from "node:net";
import * as NodeOS from "node:os";

const DEFAULT_IDLE_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_READY_TIMEOUT_MS = 25_000;
const DEFAULT_READY_POLL_MS = 250;
const MAX_LOG_LINES = 80;
const SWEEP_INTERVAL_MS = 60_000;
const EIGHT_GB_BYTES = 8 * 1024 * 1024 * 1024;

export type ProjectPreviewKind = "dev-script" | "static-html" | "none";

export type DevServerStatus = "starting" | "ready" | "sleeping" | "failed" | "stopped";

export type PackageManagerName = "pnpm" | "bun" | "yarn" | "npm";

export interface ProjectPreviewInspection {
  readonly workspaceRoot: string;
  readonly kind: ProjectPreviewKind;
  readonly script: string | null;
  readonly scriptCommand: string | null;
  readonly packageManager: PackageManagerName | null;
  readonly staticDir: string | null;
  readonly reason: string | null;
}

export interface DevServerEntrySnapshot {
  readonly projectId: string;
  readonly workspaceRoot: string;
  readonly kind: ProjectPreviewKind;
  readonly status: DevServerStatus;
  readonly port: number | null;
  readonly url: string | null;
  readonly script: string | null;
  readonly packageManager: PackageManagerName | null;
  readonly staticDir: string | null;
  readonly pid: number | null;
  readonly startedAt: number | null;
  readonly lastAccessedAt: number;
  readonly error: string | null;
  readonly logs: ReadonlyArray<string>;
}

export interface StartDevServerInput {
  readonly projectId: string;
  readonly workspaceRoot: string;
  readonly preferredScript?: string | undefined;
  readonly readyTimeoutMs?: number | undefined;
}

export interface DevServerManagerOptions {
  readonly maxRunning?: number | undefined;
  readonly idleTimeoutMs?: number | undefined;
  readonly readyTimeoutMs?: number | undefined;
  readonly startSweepTimer?: boolean | undefined;
}

const PackageJsonSchema = Schema.fromJsonString(
  Schema.Struct({
    scripts: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  }),
);
const decodePackageJson = Schema.decodeUnknownOption(PackageJsonSchema);

const SCRIPT_PRIORITY = ["dev", "start:dev", "serve", "preview", "start"] as const;
const STATIC_DIR_CANDIDATES = ["", "public", "dist", "build", "out"] as const;
const SAFE_ENV_KEYS = [
  "PATH",
  "Path",
  "HOME",
  "USERPROFILE",
  "SYSTEMROOT",
  "SystemRoot",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "TERM",
  "APPDATA",
  "LOCALAPPDATA",
  "COMSPEC",
  "SHELL",
] as const;

export function detectDefaultMaxRunning(totalMemBytes: number = NodeOS.totalmem()): number {
  return totalMemBytes <= EIGHT_GB_BYTES + 512 * 1024 * 1024 ? 2 : 3;
}

export function sanitizeChildEnv(
  hostEnv: Readonly<Record<string, string | undefined>>,
  port: number,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of SAFE_ENV_KEYS) {
    const value = hostEnv[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }
  env.PORT = String(port);
  env.HOST = "127.0.0.1";
  env.BROWSER = "none";
  env.CI = "1";
  env.NODE_ENV = hostEnv.NODE_ENV === "production" ? "production" : "development";
  return env;
}

export function selectDevScript(
  scripts: Readonly<Record<string, unknown>>,
  preferredScript?: string,
): { readonly name: string; readonly command: string } | null {
  if (preferredScript && typeof scripts[preferredScript] === "string") {
    return { name: preferredScript, command: scripts[preferredScript] };
  }
  for (const candidate of SCRIPT_PRIORITY) {
    const value = scripts[candidate];
    if (typeof value === "string" && value.trim().length > 0) {
      return { name: candidate, command: value };
    }
  }
  return null;
}

export function buildDevServerCommand(
  packageManager: PackageManagerName,
  scriptName: string,
  scriptCommand: string,
  port: number,
): { readonly command: string; readonly args: ReadonlyArray<string> } {
  const extraArgs: string[] = [];
  const lower = scriptCommand.toLowerCase();
  if (lower.includes("vite")) {
    extraArgs.push("--port", String(port), "--strictPort", "--host", "127.0.0.1");
  } else if (lower.includes("next") || lower.includes("astro") || lower.includes("nuxt")) {
    extraArgs.push("--port", String(port), "--hostname", "127.0.0.1");
  }

  switch (packageManager) {
    case "pnpm":
      return { command: "pnpm", args: ["run", scriptName, ...extraArgs] };
    case "bun":
      return { command: "bun", args: ["run", scriptName, ...extraArgs] };
    case "yarn":
      return { command: "yarn", args: [scriptName, ...extraArgs] };
    case "npm":
      return {
        command: "npm",
        args: extraArgs.length > 0 ? ["run", scriptName, "--", ...extraArgs] : ["run", scriptName],
      };
  }
}

export function detectPackageManagerFromFiles(
  existingFiles: ReadonlySet<string>,
): PackageManagerName {
  if (existingFiles.has("bun.lock") || existingFiles.has("bun.lockb")) return "bun";
  if (existingFiles.has("pnpm-lock.yaml")) return "pnpm";
  if (existingFiles.has("yarn.lock")) return "yarn";
  return "npm";
}

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = NodeNet.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Failed to allocate a free TCP port.")));
        return;
      }
      const { port } = address;
      server.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}

function probeTcpPort(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = NodeNet.createConnection({ host: "127.0.0.1", port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(1_000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

interface InternalDevServerEntry {
  readonly projectId: string;
  readonly workspaceRoot: string;
  kind: ProjectPreviewKind;
  status: DevServerStatus;
  port: number | null;
  url: string | null;
  script: string | null;
  packageManager: PackageManagerName | null;
  staticDir: string | null;
  pid: number | null;
  childScope: Scope.Closeable | null;
  startedAt: number | null;
  lastAccessedAt: number;
  error: string | null;
  logs: string[];
}

function toSnapshot(entry: InternalDevServerEntry): DevServerEntrySnapshot {
  return {
    projectId: entry.projectId,
    workspaceRoot: entry.workspaceRoot,
    kind: entry.kind,
    status: entry.status,
    port: entry.port,
    url: entry.url,
    script: entry.script,
    packageManager: entry.packageManager,
    staticDir: entry.staticDir,
    pid: entry.pid,
    startedAt: entry.startedAt,
    lastAccessedAt: entry.lastAccessedAt,
    error: entry.error,
    logs: [...entry.logs],
  };
}

function appendLogLines(entry: InternalDevServerEntry, chunk: string): void {
  const lines = chunk.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trimEnd();
    if (trimmed.length === 0) continue;
    entry.logs.push(trimmed);
  }
  if (entry.logs.length > MAX_LOG_LINES) {
    entry.logs.splice(0, entry.logs.length - MAX_LOG_LINES);
  }
}

export class DevServerManager extends Context.Service<
  DevServerManager,
  {
    readonly inspectProject: (
      workspaceRoot: string,
      preferredScript?: string,
    ) => Effect.Effect<ProjectPreviewInspection>;
    readonly start: (input: StartDevServerInput) => Effect.Effect<DevServerEntrySnapshot>;
    readonly stop: (projectId: string) => Effect.Effect<DevServerEntrySnapshot | null>;
    readonly sleep: (projectId: string) => Effect.Effect<DevServerEntrySnapshot | null>;
    readonly touch: (projectId: string) => Effect.Effect<void>;
    readonly list: () => Effect.Effect<ReadonlyArray<DevServerEntrySnapshot>>;
    readonly sweepIdle: (now?: number) => Effect.Effect<ReadonlyArray<string>>;
    readonly stopAll: () => Effect.Effect<void>;
  }
>()("t3/preview/DevServerManager") {}

export const makeDevServerManager = Effect.fn("DevServerManager.make")(function* (
  options: DevServerManagerOptions = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const platform = yield* HostProcess.Platform;
  const serviceScope = yield* Scope.Scope;
  const maxRunning = Math.max(1, options.maxRunning ?? detectDefaultMaxRunning());
  const idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  const defaultReadyTimeoutMs = options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
  const entries = new Map<string, InternalDevServerEntry>();

  const closeEntry = Effect.fn("DevServerManager.closeEntry")(function* (
    entry: InternalDevServerEntry,
    targetStatus: "stopped" | "sleeping",
  ) {
    const scope = entry.childScope;
    entry.childScope = null;
    entry.pid = null;
    entry.port = null;
    entry.url = null;
    entry.startedAt = null;
    entry.status = targetStatus;
    if (scope) {
      yield* Scope.close(scope, Exit.void).pipe(Effect.ignore);
    }
  });

  const inspectProject = Effect.fn("DevServerManager.inspectProject")(function* (
    workspaceRoot: string,
    preferredScript?: string,
  ) {
    const resolvedRoot = path.resolve(workspaceRoot);
    const packageJsonPath = path.join(resolvedRoot, "package.json");
    const hasPackageJson = yield* fs
      .exists(packageJsonPath)
      .pipe(Effect.orElseSucceed(() => false));

    if (hasPackageJson) {
      const raw = yield* fs.readFileString(packageJsonPath).pipe(Effect.orElseSucceed(() => ""));
      const decoded = decodePackageJson(raw);
      if (Option.isNone(decoded)) {
        return {
          workspaceRoot: resolvedRoot,
          kind: "none" as const,
          script: null,
          scriptCommand: null,
          packageManager: null,
          staticDir: null,
          reason: "package.json could not be parsed.",
        };
      }

      const selected = selectDevScript(decoded.value.scripts ?? {}, preferredScript);
      if (selected) {
        const lockFiles = new Set<string>();
        for (const lockName of ["bun.lock", "bun.lockb", "pnpm-lock.yaml", "yarn.lock"]) {
          const exists = yield* fs
            .exists(path.join(resolvedRoot, lockName))
            .pipe(Effect.orElseSucceed(() => false));
          if (exists) lockFiles.add(lockName);
        }
        return {
          workspaceRoot: resolvedRoot,
          kind: "dev-script" as const,
          script: selected.name,
          scriptCommand: selected.command,
          packageManager: detectPackageManagerFromFiles(lockFiles),
          staticDir: null,
          reason: null,
        };
      }
    }

    for (const candidate of STATIC_DIR_CANDIDATES) {
      const dir = candidate ? path.join(resolvedRoot, candidate) : resolvedRoot;
      const hasIndex = yield* fs
        .exists(path.join(dir, "index.html"))
        .pipe(Effect.orElseSucceed(() => false));
      if (hasIndex) {
        return {
          workspaceRoot: resolvedRoot,
          kind: "static-html" as const,
          script: null,
          scriptCommand: null,
          packageManager: null,
          staticDir: dir,
          reason: null,
        };
      }
    }

    return {
      workspaceRoot: resolvedRoot,
      kind: "none" as const,
      script: null,
      scriptCommand: null,
      packageManager: null,
      staticDir: null,
      reason: "No dev script or index.html found.",
    };
  });

  const evictOldestIfAtCapacity = Effect.fn("DevServerManager.evictOldestIfAtCapacity")(function* (
    keepProjectId: string,
  ) {
    const active = [...entries.values()].filter(
      (entry) =>
        entry.projectId !== keepProjectId &&
        entry.kind === "dev-script" &&
        (entry.status === "ready" || entry.status === "starting"),
    );
    if (active.length < maxRunning) return;
    active.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);
    while (active.length >= maxRunning) {
      const oldest = active.shift();
      if (oldest) {
        appendLogLines(oldest, `[sandbox] Slept to stay within ${maxRunning} live dev servers.`);
        yield* closeEntry(oldest, "sleeping");
      }
    }
  });

  const waitForPortReady = Effect.fn("DevServerManager.waitForPortReady")(function* (
    port: number,
    timeoutMs: number,
    isAlive: () => boolean,
  ) {
    const deadline = (yield* Clock.currentTimeMillis) + timeoutMs;
    while ((yield* Clock.currentTimeMillis) < deadline) {
      if (!isAlive()) return false;
      const ok = yield* Effect.promise(() => probeTcpPort(port));
      if (ok) return true;
      yield* Effect.sleep(`${DEFAULT_READY_POLL_MS} millis`);
    }
    return false;
  });

  const start = Effect.fn("DevServerManager.start")(function* (input: StartDevServerInput) {
    const existing = entries.get(input.projectId);
    const now = yield* Clock.currentTimeMillis;
    const resolvedRoot = path.resolve(input.workspaceRoot);

    if (
      existing &&
      existing.workspaceRoot === resolvedRoot &&
      (existing.status === "ready" || existing.status === "starting")
    ) {
      existing.lastAccessedAt = now;
      return toSnapshot(existing);
    }

    const inspection = yield* inspectProject(resolvedRoot, input.preferredScript);
    if (inspection.kind === "none") {
      const failedEntry: InternalDevServerEntry = {
        projectId: input.projectId,
        workspaceRoot: inspection.workspaceRoot,
        kind: "none",
        status: "failed",
        port: null,
        url: null,
        script: null,
        packageManager: null,
        staticDir: null,
        pid: null,
        childScope: null,
        startedAt: null,
        lastAccessedAt: now,
        error: inspection.reason ?? "No dev script or index.html found.",
        logs: [],
      };
      entries.set(input.projectId, failedEntry);
      return toSnapshot(failedEntry);
    }

    if (inspection.kind === "static-html") {
      if (existing) yield* closeEntry(existing, "stopped");
      const staticEntry: InternalDevServerEntry = {
        projectId: input.projectId,
        workspaceRoot: inspection.workspaceRoot,
        kind: "static-html",
        status: "ready",
        port: null,
        url: null,
        script: null,
        packageManager: null,
        staticDir: inspection.staticDir,
        pid: null,
        childScope: null,
        startedAt: now,
        lastAccessedAt: now,
        error: null,
        logs: [],
      };
      entries.set(input.projectId, staticEntry);
      return toSnapshot(staticEntry);
    }

    if (existing) yield* closeEntry(existing, "stopped");
    yield* evictOldestIfAtCapacity(input.projectId);

    const port = yield* Effect.tryPromise({
      try: () => findFreePort(),
      catch: () => 0,
    }).pipe(Effect.orElseSucceed(() => 0));

    if (port <= 0) {
      const failedEntry: InternalDevServerEntry = {
        projectId: input.projectId,
        workspaceRoot: inspection.workspaceRoot,
        kind: "dev-script",
        status: "failed",
        port: null,
        url: null,
        script: inspection.script,
        packageManager: inspection.packageManager,
        staticDir: null,
        pid: null,
        childScope: null,
        startedAt: null,
        lastAccessedAt: now,
        error: "Could not allocate a free local port.",
        logs: [],
      };
      entries.set(input.projectId, failedEntry);
      return toSnapshot(failedEntry);
    }

    const pm = inspection.packageManager ?? "npm";
    const scriptName = inspection.script ?? "dev";
    const scriptCommand = inspection.scriptCommand ?? "";
    const { command, args } = buildDevServerCommand(pm, scriptName, scriptCommand, port);
    const url = `http://127.0.0.1:${port}`;
    const env = sanitizeChildEnv(process.env, port);

    const entry: InternalDevServerEntry = {
      projectId: input.projectId,
      workspaceRoot: inspection.workspaceRoot,
      kind: "dev-script",
      status: "starting",
      port,
      url,
      script: scriptName,
      packageManager: pm,
      staticDir: null,
      pid: null,
      childScope: null,
      startedAt: now,
      lastAccessedAt: now,
      error: null,
      logs: [`[sandbox] Starting ${pm} run ${scriptName} on ${url}`],
    };
    entries.set(input.projectId, entry);

    const childScope = yield* Scope.make();
    entry.childScope = childScope;
    let exitedEarly = false;

    const proc = ChildProcess.make(command, args, {
      cwd: inspection.workspaceRoot,
      env,
      extendEnv: false,
      shell: platform === "win32",
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });

    const handleResult = yield* Effect.exit(spawner.spawn(proc).pipe(Scope.provide(childScope)));

    if (Exit.isFailure(handleResult)) {
      const errorText = String(handleResult.cause);
      appendLogLines(entry, `[sandbox] Spawn error: ${errorText}`);
      yield* closeEntry(entry, "stopped");
      entry.status = "failed";
      entry.error = errorText;
      return toSnapshot(entry);
    }

    const handle = handleResult.value;
    entry.pid = handle.pid;

    const drainStream = (stream: Stream.Stream<Uint8Array, unknown>) =>
      stream.pipe(
        Stream.decodeText(),
        Stream.runForEach((chunk) =>
          Effect.sync(() => {
            appendLogLines(entry, chunk);
          }),
        ),
        Effect.ignore,
        Effect.forkIn(childScope),
      );

    yield* drainStream(handle.stdout);
    yield* drainStream(handle.stderr);
    yield* handle.exitCode.pipe(
      Effect.tap((code) =>
        Effect.sync(() => {
          exitedEarly = true;
          if (
            entry.childScope === childScope &&
            (entry.status === "starting" || entry.status === "ready")
          ) {
            entry.childScope = null;
            entry.pid = null;
            entry.status = "failed";
            entry.error = `Process exited (code ${code}).`;
          }
        }),
      ),
      Effect.ignore,
      Effect.forkIn(childScope),
    );

    const ready = yield* waitForPortReady(
      port,
      input.readyTimeoutMs ?? defaultReadyTimeoutMs,
      () => !exitedEarly && entry.childScope === childScope,
    );

    if (ready && entry.status === "starting") {
      entry.status = "ready";
      entry.error = null;
    } else if (entry.status === "starting") {
      yield* closeEntry(entry, "stopped");
      entry.status = "failed";
      entry.error = entry.logs.at(-1) ?? `Server did not respond on ${url} within timeout.`;
    }

    return toSnapshot(entry);
  });

  const stop = Effect.fn("DevServerManager.stop")(function* (projectId: string) {
    const entry = entries.get(projectId);
    if (!entry) return null;
    yield* closeEntry(entry, "stopped");
    return toSnapshot(entry);
  });

  const sleep = Effect.fn("DevServerManager.sleep")(function* (projectId: string) {
    const entry = entries.get(projectId);
    if (!entry) return null;
    if (entry.kind === "dev-script") {
      yield* closeEntry(entry, "sleeping");
    }
    return toSnapshot(entry);
  });

  const touch = Effect.fn("DevServerManager.touch")(function* (projectId: string) {
    const entry = entries.get(projectId);
    if (entry) entry.lastAccessedAt = yield* Clock.currentTimeMillis;
  });

  const list = () => Effect.sync(() => [...entries.values()].map(toSnapshot));

  const sweepIdle = Effect.fn("DevServerManager.sweepIdle")(function* (now?: number) {
    const current = now ?? (yield* Clock.currentTimeMillis);
    const slept: string[] = [];
    for (const entry of entries.values()) {
      if (
        entry.kind === "dev-script" &&
        entry.status === "ready" &&
        current - entry.lastAccessedAt >= idleTimeoutMs
      ) {
        appendLogLines(entry, "[sandbox] Slept after idle timeout.");
        yield* closeEntry(entry, "sleeping");
        slept.push(entry.projectId);
      }
    }
    return slept;
  });

  const stopAll = Effect.fn("DevServerManager.stopAll")(function* () {
    for (const entry of entries.values()) {
      yield* closeEntry(entry, "stopped");
    }
  });

  if (options.startSweepTimer !== false) {
    yield* sweepIdle().pipe(
      Effect.repeat(Schedule.spaced(`${SWEEP_INTERVAL_MS} millis`)),
      Effect.ignore,
      Effect.forkIn(serviceScope),
    );
  }

  yield* Scope.addFinalizer(serviceScope, stopAll());

  return DevServerManager.of({
    inspectProject,
    start,
    stop,
    sleep,
    touch,
    list,
    sweepIdle,
    stopAll,
  });
});

export const DevServerManagerLive = Layer.effect(DevServerManager, makeDevServerManager());
