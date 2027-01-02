import {
  type ExtensionId,
  ExtensionOperationError,
  type ExtensionPermission,
  type InstalledExtension,
} from "@t3tools/contracts/extensions";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import type * as McpSchema from "effect/ai/McpSchema";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as NodeURL from "node:url";

import * as ServerConfig from "../config.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ServerBrowser from "../preview/ServerBrowser.ts";
import * as ProjectService from "../project/ProjectService.ts";
import { isWithinRoot, KnownWorkspaces } from "../workspace/KnownWorkspaces.ts";
import * as ExtensionManagerService from "./ExtensionManagerService.ts";
import { bundleExtensionServer, isSourceExtensionEntry } from "./extensionBundler.ts";

const SERVER_ACTIVATE_TIMEOUT_MS = 5_000;
const SAFE_EXTENSION_ENV_KEYS = new Set([
  "PATH",
  "Path",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "SYSTEMROOT",
  "SystemRoot",
  "COMSPEC",
  "ComSpec",
  "WINDIR",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "NODE_ENV",
  "PATHEXT",
]);
const SECRET_ENV_KEY_PATTERN = /(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_?KEY|CREDENTIAL)/i;

function buildSafeProcessEnv(
  hostEnv: Readonly<Record<string, string | undefined>>,
  callerEnv?: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of SAFE_EXTENSION_ENV_KEYS) {
    const value = hostEnv[key];
    if (typeof value === "string") {
      result[key] = value;
    }
  }
  if (callerEnv) {
    for (const [key, value] of Object.entries(callerEnv)) {
      if (typeof value === "string" && !SECRET_ENV_KEY_PATTERN.test(key)) {
        result[key] = value;
      }
    }
  }
  return result;
}

export interface ExtensionHttpRequest {
  readonly method: "GET" | "POST";
  readonly subPath: string;
  readonly query: Record<string, string>;
  readonly bodyText: string;
  readonly headers: Record<string, string | undefined>;
}

export type ExtensionHttpResponse =
  | {
      readonly status?: number | undefined;
      readonly headers?: Record<string, string> | undefined;
      readonly json: unknown;
    }
  | {
      readonly status?: number | undefined;
      readonly headers?: Record<string, string> | undefined;
      readonly text: string;
    }
  | {
      readonly status?: number | undefined;
      readonly headers?: Record<string, string> | undefined;
      readonly bytes: Uint8Array;
      readonly contentType: string;
    };

export interface ExtensionSseController {
  readonly send: (event: string, data: unknown) => void;
  readonly close: () => void;
}

export interface ExtensionMcpCallerContext {
  readonly threadId?: string | undefined;
}

export interface ServerExtensionSdk {
  readonly extensionId: string;
  readonly dataDir: string;
  readonly permissions: ReadonlySet<ExtensionPermission>;
  readonly http: {
    readonly route: (
      method: "GET" | "POST",
      subPath: string,
      options: {
        readonly auth?: "read" | "operate" | undefined;
        readonly handler: (
          req: ExtensionHttpRequest,
        ) => Promise<ExtensionHttpResponse> | ExtensionHttpResponse;
      },
    ) => () => void;
    readonly sse: (
      subPath: string,
      options: {
        readonly auth?: "read" | "operate" | undefined;
        readonly onConnect: (
          req: ExtensionHttpRequest,
          controller: ExtensionSseController,
        ) => void | (() => void) | Promise<void | (() => void)>;
      },
    ) => () => void;
  };
  readonly mcp: {
    readonly registerTool: (tool: {
      readonly name: string;
      readonly description: string;
      readonly inputSchema: Record<string, unknown>;
      readonly access?: "read" | "operate" | undefined;
      readonly handler: (
        input: Readonly<Record<string, unknown>>,
        ctx: ExtensionMcpCallerContext,
      ) => Promise<unknown>;
    }) => () => void;
  };
  readonly storage: {
    readonly get: (key?: string) => Promise<Record<string, unknown>>;
    readonly set: (key: string, value: unknown) => Promise<Record<string, unknown>>;
  };
  readonly workspace: {
    readonly resolveThreadWorkspace: (threadId: string) => Promise<string | null>;
    readonly readFile: (workspaceRoot: string, relativePath: string) => Promise<string>;
    readonly writeFile: (
      workspaceRoot: string,
      relativePath: string,
      content: string,
    ) => Promise<void>;
  };
  readonly preview: {
    readonly evaluateInTab: <T = unknown>(input: {
      readonly threadId: string;
      readonly tabId: string;
      readonly script: string;
    }) => Promise<T | null>;
  };
  readonly process: {
    readonly spawn: (input: {
      readonly cwd: string;
      readonly command: string;
      readonly args?: ReadonlyArray<string> | undefined;
      readonly env?: Record<string, string | undefined> | undefined;
    }) => Promise<{ readonly kill: () => void }>;
  };
}

export interface ServerExtensionModule {
  readonly activate: (
    sdk: ServerExtensionSdk,
  ) => void | (() => void) | Promise<void | (() => void)>;
}

interface RegisteredHttpRoute {
  readonly method: "GET" | "POST";
  readonly subPath: string;
  readonly auth: "read" | "operate";
  readonly handler: (
    req: ExtensionHttpRequest,
  ) => Promise<ExtensionHttpResponse> | ExtensionHttpResponse;
}

interface RegisteredSseRoute {
  readonly subPath: string;
  readonly auth: "read" | "operate";
  readonly onConnect: (
    req: ExtensionHttpRequest,
    controller: ExtensionSseController,
  ) => void | (() => void) | Promise<void | (() => void)>;
}

interface RegisteredMcpTool {
  readonly extensionId: string;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly access: "read" | "operate";
  readonly handler: (
    input: Readonly<Record<string, unknown>>,
    ctx: ExtensionMcpCallerContext,
  ) => Promise<unknown>;
}

interface LoadedServerExtension {
  readonly extension: InstalledExtension;
  readonly versionKey: string;
  readonly scope: Scope.Closeable;
  readonly disposed: Deferred.Deferred<void>;
  readonly routes: Map<string, RegisteredHttpRoute>;
  readonly sseRoutes: Map<string, RegisteredSseRoute>;
  readonly mcpTools: Map<string, RegisteredMcpTool>;
}

export interface SearchableExtensionMcpTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly isEnabled: () => boolean;
}

export type MatchedExtensionRoute =
  | {
      readonly kind: "http";
      readonly auth: "read" | "operate";
      readonly execute: (
        req: ExtensionHttpRequest,
      ) => Effect.Effect<ExtensionHttpResponse, ExtensionOperationError>;
    }
  | {
      readonly kind: "sse";
      readonly auth: "read" | "operate";
      readonly disposed: Deferred.Deferred<void>;
      readonly stream: (req: ExtensionHttpRequest) => Stream.Stream<Uint8Array, never>;
    };

const encodeUnknownJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

function normalizeSubPath(subPath: string): string {
  const trimmed = subPath.trim().replace(/^\/+/, "");
  return `/${trimmed}`;
}

export class ExtensionServerHost extends Context.Service<
  ExtensionServerHost,
  {
    readonly matchHttpRoute: (input: {
      readonly extensionId: string;
      readonly method: string;
      readonly subPath: string;
    }) => MatchedExtensionRoute | null;
    readonly ownsMcpToolSync: (name: string) => boolean;
    readonly listMcpTools: () => Effect.Effect<ReadonlyArray<McpSchema.Tool>>;
    readonly listSearchableMcpTools: () => ReadonlyArray<SearchableExtensionMcpTool>;
    readonly callMcpTool: (
      name: string,
      payload: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<McpSchema.CallToolResult, Cause.NoSuchElementError>;
    readonly getActiveAgentInstructions: () => ReadonlyArray<{
      readonly extensionId: string;
      readonly name: string;
      readonly instructions: string;
    }>;
    readonly getLoadErrors: () => Readonly<Record<string, string>>;
    readonly toolsChanged: Stream.Stream<void>;
  }
>()("t3/extensions/ExtensionServerHost") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const hostEnv = yield* HostProcess.Environment;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const extensionManager = yield* ExtensionManagerService.ExtensionManagerService;
  const serverBrowser = Option.getOrUndefined(
    yield* Effect.serviceOption(ServerBrowser.ServerBrowser),
  );
  const threadManagement = Option.getOrUndefined(
    yield* Effect.serviceOption(ThreadManagementService.ThreadManagementService),
  );
  const projectService = Option.getOrUndefined(
    yield* Effect.serviceOption(ProjectService.ProjectService),
  );
  const knownWorkspaces = Option.getOrUndefined(yield* Effect.serviceOption(KnownWorkspaces));
  const hostScope = yield* Scope.Scope;
  const hostContext = yield* Effect.context<never>();
  const runPromise = Effect.runPromiseWith(hostContext);
  const runFork = Effect.runForkWith(hostContext);

  const extensionsRootDir = path.join(config.stateDir, "extensions");
  const storageRootDir = path.join(config.stateDir, "extension-data");
  const loadedById = new Map<string, LoadedServerExtension>();
  const loadErrorsById = new Map<string, string>();
  const toolToExtension = new Map<string, string>();
  const toolsChangedPubSub = yield* PubSub.unbounded<void>();

  const assertKnownWorkspaceTarget = Effect.fnUntraced(function* (
    workspaceRoot: string,
    relativePath: string,
    mode: "read" | "write",
  ) {
    if (!knownWorkspaces) {
      return yield* new ExtensionOperationError({
        reason: "invalid_source",
        message: "Workspace access is unavailable.",
      });
    }
    const resolvedRoot = path.resolve(workspaceRoot);
    yield* knownWorkspaces.assertContains(resolvedRoot);
    const realRoot = yield* fs.realPath(resolvedRoot);
    const target = path.resolve(realRoot, relativePath);
    if (!isWithinRoot(path, target, realRoot)) {
      return yield* new ExtensionOperationError({
        reason: "invalid_source",
        message: `Path escapes workspace root: ${relativePath}`,
      });
    }
    if (mode === "read") {
      const realTarget = yield* fs.realPath(target);
      if (!isWithinRoot(path, realTarget, realRoot)) {
        return yield* new ExtensionOperationError({
          reason: "invalid_source",
          message: `Path escapes workspace root: ${relativePath}`,
        });
      }
      return realTarget;
    }
    let ancestor = target;
    while (true) {
      const exists = yield* fs.exists(ancestor).pipe(Effect.orElseSucceed(() => false));
      if (exists) {
        const realAncestor = yield* fs.realPath(ancestor);
        if (!isWithinRoot(path, realAncestor, realRoot)) {
          return yield* new ExtensionOperationError({
            reason: "invalid_source",
            message: `Path escapes workspace root: ${relativePath}`,
          });
        }
        break;
      }
      const parent = path.dirname(ancestor);
      if (parent === ancestor) {
        return yield* new ExtensionOperationError({
          reason: "invalid_source",
          message: `Path escapes workspace root: ${relativePath}`,
        });
      }
      ancestor = parent;
    }
    return target;
  });

  const unloadExtension = Effect.fnUntraced(function* (extensionId: string) {
    loadErrorsById.delete(extensionId);
    const existing = loadedById.get(extensionId);
    if (!existing) return;
    loadedById.delete(extensionId);
    for (const toolName of existing.mcpTools.keys()) {
      if (toolToExtension.get(toolName) === extensionId) {
        toolToExtension.delete(toolName);
      }
    }
    yield* Deferred.succeed(existing.disposed, undefined).pipe(Effect.ignore);
    yield* Scope.close(existing.scope, Exit.void).pipe(Effect.ignore);
  });

  const loadExtension = Effect.fnUntraced(function* (ext: InstalledExtension) {
    const serverEntry = ext.manifest.entry.server;
    if (!serverEntry) return;

    const extId = ext.manifest.id;
    loadErrorsById.delete(extId);
    const packageDir = path.join(extensionsRootDir, extId, ext.manifest.version);
    let runtimeEntry = serverEntry;
    if (isSourceExtensionEntry(serverEntry)) {
      const sourcePath = path.resolve(packageDir, serverEntry);
      const outPath = path.resolve(packageDir, "dist/server.mjs");
      const [sourceStat, outStat] = yield* Effect.all([
        fs.stat(sourcePath).pipe(Effect.orElseSucceed(() => null)),
        fs.stat(outPath).pipe(Effect.orElseSucceed(() => null)),
      ]);
      const sourceMtimeMs =
        sourceStat && Option.isSome(sourceStat.mtime) ? sourceStat.mtime.value.getTime() : null;
      const outMtimeMs =
        outStat && Option.isSome(outStat.mtime) ? outStat.mtime.value.getTime() : null;
      const needsBundle =
        outStat === null ||
        sourceMtimeMs === null ||
        outMtimeMs === null ||
        outMtimeMs < sourceMtimeMs;
      if (needsBundle) {
        const bundleExit = yield* bundleExtensionServer({
          path,
          packageDir,
          sourceRelativePath: serverEntry,
          outRelativePath: "dist/server.mjs",
        }).pipe(Effect.exit);
        if (Exit.isFailure(bundleExit)) {
          const message = Cause.pretty(bundleExit.cause);
          loadErrorsById.set(extId, message);
          yield* Effect.logWarning(`Failed to bundle server entry for extension "${extId}"`, {
            extensionId: extId,
            error: message,
          });
          return;
        }
      }
      runtimeEntry = "dist/server.mjs";
    }

    const entryPath = path.resolve(packageDir, runtimeEntry);
    if (!isWithinRoot(path, entryPath, packageDir)) {
      return;
    }
    const entryExists = yield* fs.exists(entryPath).pipe(Effect.orElseSucceed(() => false));
    if (!entryExists) {
      return;
    }

    const extScope = yield* Scope.make();
    const disposed = yield* Deferred.make<void>();
    const routes = new Map<string, RegisteredHttpRoute>();
    const sseRoutes = new Map<string, RegisteredSseRoute>();
    const mcpTools = new Map<string, RegisteredMcpTool>();
    const permissions = new Set<ExtensionPermission>(ext.manifest.permissions);
    const dataDir = path.join(storageRootDir, extId);
    yield* fs.makeDirectory(dataDir, { recursive: true }).pipe(Effect.ignore);

    const sdk: ServerExtensionSdk = {
      extensionId: extId,
      dataDir,
      permissions,
      http: {
        route: (method, subPath, options) => {
          const normalized = normalizeSubPath(subPath);
          const key = `${method}:${normalized}`;
          const entry: RegisteredHttpRoute = {
            method,
            subPath: normalized,
            auth: options.auth ?? "operate",
            handler: options.handler,
          };
          routes.set(key, entry);
          return () => {
            if (routes.get(key) === entry) {
              routes.delete(key);
            }
          };
        },
        sse: (subPath, options) => {
          const normalized = normalizeSubPath(subPath);
          const entry: RegisteredSseRoute = {
            subPath: normalized,
            auth: options.auth ?? "read",
            onConnect: options.onConnect,
          };
          sseRoutes.set(normalized, entry);
          return () => {
            if (sseRoutes.get(normalized) === entry) {
              sseRoutes.delete(normalized);
            }
          };
        },
      },
      mcp: {
        registerTool: (tool) => {
          if (!permissions.has("mcp.tools")) {
            throw new Error(`Extension "${extId}" lacks "mcp.tools" permission.`);
          }
          const allowedTools = ext.manifest.mcpTools ?? [];
          if (!allowedTools.includes(tool.name)) {
            throw new Error(`Tool "${tool.name}" is not declared in "${extId}" manifest.mcpTools.`);
          }
          const registered: RegisteredMcpTool = {
            extensionId: extId,
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
            access: tool.access ?? "operate",
            handler: tool.handler,
          };
          mcpTools.set(tool.name, registered);
          toolToExtension.set(tool.name, extId);
          return () => {
            if (mcpTools.get(tool.name) === registered) {
              mcpTools.delete(tool.name);
            }
            if (toolToExtension.get(tool.name) === extId) {
              toolToExtension.delete(tool.name);
            }
          };
        },
      },
      storage: {
        get: async (key) => {
          if (!permissions.has("storage.local")) {
            throw new Error(`Extension "${extId}" lacks "storage.local" permission.`);
          }
          const res = await runPromise(
            extensionManager.getStorage({ id: extId as ExtensionId, ...(key ? { key } : {}) }),
          );
          return res.data;
        },
        set: async (key, value) => {
          if (!permissions.has("storage.local")) {
            throw new Error(`Extension "${extId}" lacks "storage.local" permission.`);
          }
          const res = await runPromise(
            extensionManager.setStorage({ id: extId as ExtensionId, key, value }),
          );
          return res.data;
        },
      },
      workspace: {
        resolveThreadWorkspace: async (threadId) => {
          if (!permissions.has("workspace.read") || !threadManagement) {
            return null;
          }
          const snap = await runPromise(
            threadManagement
              .getThreadSnapshot(threadId as never)
              .pipe(Effect.orElseSucceed(() => null)),
          );
          if (!snap) return null;
          if (snap.projection.thread.worktreePath) {
            return snap.projection.thread.worktreePath;
          }
          if (!projectService) return null;
          const proj = await runPromise(
            projectService
              .getById(snap.projection.thread.projectId)
              .pipe(Effect.orElseSucceed(() => Option.none())),
          );
          return Option.isSome(proj) ? proj.value.workspaceRoot : null;
        },
        readFile: async (workspaceRoot, relativePath) => {
          if (!permissions.has("workspace.read")) {
            throw new Error(`Extension "${extId}" lacks "workspace.read" permission.`);
          }
          const target = await runPromise(
            assertKnownWorkspaceTarget(workspaceRoot, relativePath, "read"),
          );
          return await runPromise(fs.readFileString(target));
        },
        writeFile: async (workspaceRoot, relativePath, content) => {
          if (!permissions.has("workspace.write")) {
            throw new Error(`Extension "${extId}" lacks "workspace.write" permission.`);
          }
          const target = await runPromise(
            assertKnownWorkspaceTarget(workspaceRoot, relativePath, "write"),
          );
          await runPromise(
            fs
              .makeDirectory(path.dirname(target), { recursive: true })
              .pipe(Effect.andThen(fs.writeFileString(target, content))),
          );
        },
      },
      preview: {
        evaluateInTab: async <T = unknown>(input: {
          readonly threadId: string;
          readonly tabId: string;
          readonly script: string;
        }) => {
          if (!permissions.has("preview.bridge") || !serverBrowser) {
            return null;
          }
          return await runPromise(serverBrowser.evaluateInTab<T>(input));
        },
      },
      process: {
        spawn: async (input) => {
          if (!permissions.has("process.spawn")) {
            throw new Error(`Extension "${extId}" lacks "process.spawn" permission.`);
          }
          const child = await runPromise(
            spawner
              .spawn(
                ChildProcess.make(input.command, [...(input.args ?? [])], {
                  cwd: input.cwd,
                  env: buildSafeProcessEnv(hostEnv, input.env),
                  stdin: "ignore",
                  stdout: "ignore",
                  stderr: "ignore",
                }),
              )
              .pipe(Scope.provide(extScope)),
          );
          return {
            kill: () => {
              void runFork(child.kill().pipe(Effect.ignore));
            },
          };
        },
      },
    };

    const loadedRecord: LoadedServerExtension = {
      extension: ext,
      versionKey: `${ext.manifest.version}:${ext.updatedAt}`,
      scope: extScope,
      disposed,
      routes,
      sseRoutes,
      mcpTools,
    };

    const moduleUrl = `${NodeURL.pathToFileURL(entryPath).href}?v=${encodeURIComponent(ext.updatedAt)}`;
    const activationExit = yield* Effect.tryPromise({
      try: async () => {
        const mod = (await import(moduleUrl)) as Partial<ServerExtensionModule> & {
          readonly default?: Partial<ServerExtensionModule>;
        };
        const resolvedMod = typeof mod.activate === "function" ? mod : mod.default;
        if (!resolvedMod || typeof resolvedMod.activate !== "function") {
          throw new Error(`Server entry "${runtimeEntry}" does not export activate(sdk).`);
        }
        return await resolvedMod.activate(sdk);
      },
      catch: (cause) =>
        new ExtensionOperationError({
          reason: "install_failed",
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    }).pipe(Effect.timeout(SERVER_ACTIVATE_TIMEOUT_MS), Effect.exit);

    if (Exit.isFailure(activationExit)) {
      const message = Cause.pretty(activationExit.cause);
      loadErrorsById.set(extId, message);
      yield* Effect.logWarning(`Failed to activate server entry for extension "${extId}"`, {
        extensionId: extId,
        error: message,
      });
      yield* Deferred.succeed(disposed, undefined).pipe(Effect.ignore);
      yield* Scope.close(extScope, Exit.void).pipe(Effect.ignore);
      for (const toolName of mcpTools.keys()) {
        if (toolToExtension.get(toolName) === extId) {
          toolToExtension.delete(toolName);
        }
      }
      return;
    }

    const cleanup = activationExit.value;
    if (typeof cleanup === "function") {
      yield* Scope.addFinalizer(
        extScope,
        Effect.tryPromise({
          try: async () => {
            await cleanup();
          },
          catch: () => undefined,
        }).pipe(Effect.ignore),
      );
    }

    loadedById.set(extId, loadedRecord);
  });

  const syncExtensions = Effect.fnUntraced(function* (list: ReadonlyArray<InstalledExtension>) {
    const desired = new Map<string, InstalledExtension>();
    for (const ext of list) {
      if (ext.enabled && ext.manifest.entry.server) {
        desired.set(ext.manifest.id, ext);
      }
    }

    let changed = false;
    for (const [extId, loaded] of loadedById) {
      const target = desired.get(extId);
      const nextKey = target ? `${target.manifest.version}:${target.updatedAt}` : null;
      if (nextKey !== loaded.versionKey) {
        yield* unloadExtension(extId);
        changed = true;
      }
    }

    for (const [extId, ext] of desired) {
      const nextKey = `${ext.manifest.version}:${ext.updatedAt}`;
      if (loadedById.get(extId)?.versionKey === nextKey) continue;
      yield* loadExtension(ext).pipe(
        Effect.catchCause((cause) => {
          const message = Cause.pretty(cause);
          loadErrorsById.set(extId, message);
          return Effect.logWarning(`Unexpected error loading server extension "${extId}"`, {
            extensionId: extId,
            error: message,
          });
        }),
      );
      changed = true;
    }

    if (changed) {
      yield* PubSub.publish(toolsChangedPubSub, undefined).pipe(Effect.ignore);
    }
  });

  const initialList = yield* extensionManager.listInstalled();
  yield* syncExtensions(initialList).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("Failed to sync initial server extensions", {
        error: Cause.pretty(cause),
      }),
    ),
  );

  yield* extensionManager.changes.pipe(
    Stream.mapEffect((event) =>
      syncExtensions(event.extensions).pipe(
        Effect.catchCause((cause) =>
          Effect.logWarning("Failed to sync server extensions after change", {
            error: Cause.pretty(cause),
          }),
        ),
      ),
    ),
    Stream.runDrain,
    Effect.forkIn(hostScope),
  );

  yield* Scope.addFinalizer(
    hostScope,
    Effect.forEach([...loadedById.keys()], (id) => unloadExtension(id), { discard: true }),
  );

  return ExtensionServerHost.of({
    matchHttpRoute: ({ extensionId, method, subPath }) => {
      const loaded = loadedById.get(extensionId);
      if (!loaded) return null;
      const normalized = normalizeSubPath(subPath);
      if (method === "GET") {
        const sseRoute = loaded.sseRoutes.get(normalized);
        if (sseRoute) {
          return {
            kind: "sse",
            auth: sseRoute.auth,
            disposed: loaded.disposed,
            stream: (req) =>
              Stream.callback<Uint8Array>((queue) =>
                Effect.gen(function* () {
                  const encoder = new TextEncoder();
                  let closed = false;
                  const controller: ExtensionSseController = {
                    send: (event, data) => {
                      if (closed) return;
                      const payload = `event: ${event}\ndata: ${encodeUnknownJson(data)}\n\n`;
                      Queue.offerUnsafe(queue, encoder.encode(payload));
                    },
                    close: () => {
                      if (closed) return;
                      closed = true;
                      Queue.endUnsafe(queue);
                    },
                  };
                  const cleanup = yield* Effect.tryPromise({
                    try: async () => await sseRoute.onConnect(req, controller),
                    catch: () => undefined,
                  }).pipe(Effect.orElseSucceed(() => undefined));
                  yield* Scope.addFinalizer(
                    yield* Scope.Scope,
                    Effect.sync(() => {
                      closed = true;
                      if (typeof cleanup === "function") {
                        cleanup();
                      }
                    }),
                  );
                }),
              ).pipe(Stream.interruptWhen(Deferred.await(loaded.disposed))),
          };
        }
      }
      if (method !== "GET" && method !== "POST") return null;
      let route = loaded.routes.get(`${method}:${normalized}`);
      if (!route) {
        const reqSegments = normalized.split("/").filter(Boolean);
        const prefix = `${method}:`;
        for (const [routeKey, candidate] of loaded.routes.entries()) {
          if (!routeKey.startsWith(prefix)) continue;
          const candPath = routeKey.slice(prefix.length);
          if (!candPath.includes(":")) continue;
          const candSegments = candPath.split("/").filter(Boolean);
          if (candSegments.length !== reqSegments.length) continue;
          const matches = candSegments.every(
            (seg, index) => seg.startsWith(":") || seg === reqSegments[index],
          );
          if (matches) {
            route = candidate;
            break;
          }
        }
      }
      if (!route) return null;
      return {
        kind: "http",
        auth: route.auth,
        execute: (req) =>
          Effect.tryPromise({
            try: async () => await route.handler(req),
            catch: (cause) =>
              new ExtensionOperationError({
                reason: "install_failed",
                message: cause instanceof Error ? cause.message : String(cause),
                cause,
              }),
          }),
      };
    },
    ownsMcpToolSync: (name) => toolToExtension.has(name),
    listMcpTools: Effect.fn("ExtensionServerHost.listMcpTools")(function* () {
      yield* Effect.void;
      const tools: Array<McpSchema.Tool> = [];
      for (const loaded of loadedById.values()) {
        for (const tool of loaded.mcpTools.values()) {
          tools.push({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema as McpSchema.Tool["inputSchema"],
          });
        }
      }
      return tools;
    }),
    listSearchableMcpTools: () => {
      const tools: Array<SearchableExtensionMcpTool> = [];
      for (const loaded of loadedById.values()) {
        for (const tool of loaded.mcpTools.values()) {
          tools.push({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
            isEnabled: () => true,
          });
        }
      }
      return tools;
    },
    callMcpTool: Effect.fn("ExtensionServerHost.callMcpTool")(function* (name, payload) {
      const extId = toolToExtension.get(name);
      const loaded = extId ? loadedById.get(extId) : undefined;
      const tool = loaded?.mcpTools.get(name);
      if (!tool || !loaded) {
        return yield* new Cause.NoSuchElementError();
      }
      const invocation = Option.getOrUndefined(
        yield* Effect.serviceOption(McpInvocationContext.McpInvocationContext),
      );
      const threadId = invocation?.thread?.threadId;
      const callerCtx: ExtensionMcpCallerContext = threadId ? { threadId } : {};
      const exit = yield* Effect.tryPromise({
        try: async () => await tool.handler(payload, callerCtx),
        catch: (cause) =>
          new ExtensionOperationError({
            reason: "install_failed",
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
      }).pipe(Effect.exit);

      if (Exit.isFailure(exit)) {
        const message = Cause.pretty(exit.cause);
        return {
          isError: true,
          content: [{ type: "text" as const, text: message }],
        };
      }
      const text =
        typeof exit.value === "string" ? exit.value : encodeUnknownJson(exit.value ?? { ok: true });
      return {
        isError: false,
        content: [{ type: "text" as const, text }],
      };
    }),
    getActiveAgentInstructions: () => {
      const entries: Array<{
        readonly extensionId: string;
        readonly name: string;
        readonly instructions: string;
      }> = [];
      for (const loaded of loadedById.values()) {
        const instructions = loaded.extension.manifest.agentInstructions?.trim();
        if (instructions && loaded.extension.manifest.permissions.includes("agent.context")) {
          entries.push({
            extensionId: loaded.extension.manifest.id,
            name: loaded.extension.manifest.name,
            instructions,
          });
        }
      }
      return entries;
    },
    getLoadErrors: () => Object.fromEntries(loadErrorsById),
    toolsChanged: Stream.fromPubSub(toolsChangedPubSub),
  });
});

const LEGACY_APP_TOOL_NAME_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bsandbox_app_list_files\b/g, "sandbox_app_read"],
  [/\bsandbox_app_read_file\b/g, "sandbox_app_read"],
  [/\bsandbox_app_edit_file\b/g, "sandbox_app_edit"],
  [/\bsandbox_app_rebuild\b/g, "sandbox_app_edit (auto-rebuilds)"],
];

export function normalizeExtensionAgentInstructions(instructions: string): string {
  let normalized = instructions;
  for (const [pattern, replacement] of LEGACY_APP_TOOL_NAME_REPLACEMENTS) {
    normalized = normalized.replace(pattern, replacement);
  }
  return normalized;
}

export function toProviderAppContext(
  host: ExtensionServerHost["Service"] | undefined,
): ReadonlyArray<{ readonly key: string; readonly text: string }> {
  if (!host) return [];
  return host.getActiveAgentInstructions().map((entry) => ({
    key: `extension_${entry.extensionId.replace(/[^\w.-]/g, "_")}`,
    text: `## Extension: ${entry.name}\n\n${normalizeExtensionAgentInstructions(entry.instructions)}`,
  }));
}

export const ExtensionServerHostLayer = Layer.effect(ExtensionServerHost, make);
export const layer = ExtensionServerHostLayer;
