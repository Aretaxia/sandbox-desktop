import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as AppActionBridge from "../../../extensions/AppActionBridge.ts";
import * as ExtensionManagerService from "../../../extensions/ExtensionManagerService.ts";
import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { AppsToolkit } from "./tools.ts";

const mapExtensionFailure = (error: { readonly message: string }) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message: error.message });

export const layer = McpToolAccess.toLayer(AppsToolkit, {
  sandbox_app_list: McpToolAccess.reads(() =>
    Effect.gen(function* () {
      const manager = yield* ExtensionManagerService.ExtensionManagerService;
      const installed = yield* manager.listInstalled();
      const apps = yield* Effect.forEach(installed, (ext) =>
        manager.listSnapshots({ id: ext.manifest.id }).pipe(
          Effect.orElseSucceed(() => []),
          Effect.map((snapshots) => ({
            id: ext.manifest.id,
            name: ext.manifest.name,
            version: ext.manifest.version,
            enabled: ext.enabled,
            malleable: Boolean(ext.malleable || ext.manifest.entry.source),
            snapshots,
          })),
        ),
      );
      return { apps };
    }),
  ),
  sandbox_app_read: McpToolAccess.reads(({ id, relativePath }) =>
    Effect.gen(function* () {
      const manager = yield* ExtensionManagerService.ExtensionManagerService;
      if (!relativePath) {
        const files = yield* manager.listFiles({ id }).pipe(Effect.mapError(mapExtensionFailure));
        return { id, files };
      }
      const content = yield* manager
        .readFile({ id, relativePath })
        .pipe(Effect.mapError(mapExtensionFailure));
      return { id, relativePath, content };
    }),
  ),
  sandbox_app_edit: McpToolAccess.writesEnvironment((input, check) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const executor = yield* ThreadCommandExecutor.ThreadCommandExecutor;
      const manager = yield* ExtensionManagerService.ExtensionManagerService;
      const run = Effect.gen(function* () {
        yield* check;
        const result = yield* manager.editFile(input).pipe(Effect.mapError(mapExtensionFailure));
        return {
          id: input.id,
          snapshotId: result.snapshotId,
          rebuilt: result.compiledPath !== undefined,
          ...(result.durationMs !== undefined ? { durationMs: result.durationMs } : {}),
        };
      });
      return yield* scope.thread === undefined
        ? run
        : executor.withLock(scope.thread.threadId, run);
    }),
  ),
  sandbox_app_rollback: McpToolAccess.writesEnvironment((input, check) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const executor = yield* ThreadCommandExecutor.ThreadCommandExecutor;
      const manager = yield* ExtensionManagerService.ExtensionManagerService;
      const run = Effect.gen(function* () {
        yield* check;
        const result = yield* manager.rollback(input).pipe(Effect.mapError(mapExtensionFailure));
        return {
          id: input.id,
          restoredSnapshotId: result.restoredSnapshotId,
        };
      });
      return yield* scope.thread === undefined
        ? run
        : executor.withLock(scope.thread.threadId, run);
    }),
  ),
  app_actions_list: McpToolAccess.reads(() =>
    Effect.gen(function* () {
      const bridge = yield* AppActionBridge.AppActionBridge;
      const actions = yield* bridge.listActions();
      return { actions };
    }),
  ),
  app_action_invoke: McpToolAccess.writesEnvironment((input, check) =>
    Effect.gen(function* () {
      yield* check;
      const bridge = yield* AppActionBridge.AppActionBridge;
      return yield* bridge.invoke(input);
    }),
  ),
});
