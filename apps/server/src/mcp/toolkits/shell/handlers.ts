import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as ShellCustomization from "../../../shellCustomization.ts";
import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { unavailable } from "../../threadAccess.ts";
import { ShellToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(ShellToolkit, {
  sandbox_shell_read: McpToolAccess.reads(() =>
    Effect.gen(function* () {
      const shell = yield* ShellCustomization.ShellCustomizationService;
      return yield* shell.read().pipe(Effect.mapError(() => unavailable()));
    }),
  ),
  sandbox_shell_customize: McpToolAccess.writesEnvironment((input, check) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const executor = yield* ThreadCommandExecutor.ThreadCommandExecutor;
      const shell = yield* ShellCustomization.ShellCustomizationService;
      const run = Effect.gen(function* () {
        yield* check;
        return yield* shell
          .customize(input)
          .pipe(
            Effect.mapError(
              (error) =>
                new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
            ),
          );
      });
      return yield* scope.thread === undefined
        ? run
        : executor.withLock(scope.thread.threadId, run);
    }),
  ),
  sandbox_shell_rollback: McpToolAccess.writesEnvironment(({ restorePointId }, check) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const executor = yield* ThreadCommandExecutor.ThreadCommandExecutor;
      const shell = yield* ShellCustomization.ShellCustomizationService;
      const run = Effect.gen(function* () {
        yield* check;
        return yield* shell.rollback(restorePointId).pipe(
          Effect.catchTags({
            ShellRestorePointNotFoundError: (error) =>
              Effect.fail(
                new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
              ),
            ShellCustomizationError: () => Effect.fail(unavailable()),
          }),
        );
      });
      return yield* scope.thread === undefined
        ? run
        : executor.withLock(scope.thread.threadId, run);
    }),
  ),
});
