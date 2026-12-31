import type { AppActionSummary } from "@t3tools/contracts/extensions";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import { SANDBOX_CUSTOMIZATION_GUIDE } from "@t3tools/shared/sandboxCustomizationGuide";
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
        const files =
          input.files && input.files.length > 0
            ? input.files
            : input.relativePath
              ? [
                  {
                    relativePath: input.relativePath,
                    ...(input.content !== undefined ? { content: input.content } : {}),
                    ...(input.edits !== undefined ? { edits: input.edits } : {}),
                  },
                ]
              : [];
        const result = yield* manager
          .editFiles({
            id: input.id,
            files,
            ...(input.reason !== undefined ? { reason: input.reason } : {}),
          })
          .pipe(Effect.mapError(mapExtensionFailure));
        return {
          id: input.id,
          snapshotId: result.snapshotId,
          filesEdited: [...result.filesEdited],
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
      const manager = yield* ExtensionManagerService.ExtensionManagerService;
      const [liveActions, installed] = yield* Effect.all([
        bridge.listActions(),
        manager.listInstalled(),
      ]);
      const byQualifiedId = new Map<string, AppActionSummary>();
      for (const action of liveActions) {
        byQualifiedId.set(action.qualifiedId, {
          ...action,
          status: action.status ?? "live",
        });
      }
      for (const ext of installed) {
        if (!ext.enabled || !ext.manifest.actions?.length) continue;
        for (const declared of ext.manifest.actions) {
          const qualifiedId = `${ext.manifest.id}:${declared.id}`;
          if (byQualifiedId.has(qualifiedId)) continue;
          byQualifiedId.set(qualifiedId, {
            qualifiedId,
            id: declared.id,
            extensionId: ext.manifest.id,
            title: declared.title,
            description: declared.description,
            ...(declared.inputSchema ? { inputSchema: declared.inputSchema } : {}),
            ...(declared.readOnly !== undefined ? { readOnly: declared.readOnly } : {}),
            ...(declared.confirm !== undefined ? { confirm: declared.confirm } : {}),
            ...(declared.timeoutMs !== undefined ? { timeoutMs: declared.timeoutMs } : {}),
            status: "inactive",
          });
        }
      }
      return { actions: Array.from(byQualifiedId.values()) };
    }),
  ),
  app_action_invoke: McpToolAccess.writesEnvironment((input, check) =>
    Effect.gen(function* () {
      yield* check;
      const bridge = yield* AppActionBridge.AppActionBridge;
      const initial = yield* bridge.invoke(input);
      if (initial.ok || initial.error !== `app_action_not_registered:${input.qualifiedId}`) {
        return initial;
      }
      const colonIndex = input.qualifiedId.indexOf(":");
      if (colonIndex <= 0) return initial;
      const extensionId = input.qualifiedId.slice(0, colonIndex);
      const manager = yield* ExtensionManagerService.ExtensionManagerService;
      const installed = yield* manager.listInstalled();
      const targetExt = installed.find((ext) => ext.enabled && ext.manifest.id === extensionId);
      if (!targetExt) return initial;
      const woke = yield* bridge.wakeAndWait({
        extensionId: targetExt.manifest.id,
        qualifiedId: input.qualifiedId,
      });
      if (!woke) return initial;
      return yield* bridge.invoke(input);
    }),
  ),
  sandbox_space_read: McpToolAccess.reads((input) =>
    Effect.gen(function* () {
      const bridge = yield* AppActionBridge.AppActionBridge;
      const outcome = yield* bridge.invoke({
        qualifiedId: "sandbox.shell:space.read",
        input,
      });
      return {
        ok: outcome.ok,
        guide: SANDBOX_CUSTOMIZATION_GUIDE,
        ...(outcome.ok
          ? { result: outcome.result }
          : outcome.error !== undefined
            ? { error: outcome.error }
            : {}),
      };
    }),
  ),
  sandbox_space_configure: McpToolAccess.writesEnvironment((input, check) =>
    Effect.gen(function* () {
      yield* check;
      const bridge = yield* AppActionBridge.AppActionBridge;
      return yield* bridge.invoke({
        qualifiedId: "sandbox.shell:space.configure",
        input,
      });
    }),
  ),
  sandbox_space_reset: McpToolAccess.writesEnvironment((input, check) =>
    Effect.gen(function* () {
      yield* check;
      const bridge = yield* AppActionBridge.AppActionBridge;
      return yield* bridge.invoke({
        qualifiedId: "sandbox.shell:space.reset",
        input,
      });
    }),
  ),
});
