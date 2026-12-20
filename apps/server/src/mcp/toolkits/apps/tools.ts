import {
  AppActionInvokeInput,
  AppActionInvokeResult,
  AppActionSummary,
  ExtensionId,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";
import * as AppActionBridge from "../../../extensions/AppActionBridge.ts";
import * as ExtensionManagerService from "../../../extensions/ExtensionManagerService.ts";
import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ExtensionManagerService.ExtensionManagerService,
    AppActionBridge.AppActionBridge,
    ThreadCommandExecutor.ThreadCommandExecutor,
  ],
};

const AppListTool = Tool.make("sandbox_app_list", {
  ...shared,
  description:
    "List installed Sandbox apps/extensions, whether they are source-editable (`malleable`), and their restore points.",
  success: Schema.Struct({
    apps: Schema.Array(
      Schema.Struct({
        id: ExtensionId,
        name: Schema.String,
        version: Schema.String,
        enabled: Schema.Boolean,
        malleable: Schema.Boolean,
        snapshots: Schema.Array(
          Schema.Struct({
            id: Schema.String,
            createdAt: Schema.String,
            reason: Schema.String,
          }),
        ),
      }),
    ),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const AppReadTool = Tool.make("sandbox_app_read", {
  ...shared,
  description:
    "List files inside an installed Sandbox app (omit `relativePath`), or read a specific file's contents.",
  parameters: Schema.Struct({
    id: ExtensionId,
    relativePath: Schema.optionalKey(Schema.String),
  }),
  success: Schema.Struct({
    id: ExtensionId,
    files: Schema.optionalKey(Schema.Array(Schema.String)),
    relativePath: Schema.optionalKey(Schema.String),
    content: Schema.optionalKey(Schema.String),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const AppEditTool = Tool.make("sandbox_app_edit", {
  ...shared,
  description:
    "Edit a source file in an installed Sandbox app, automatically save a restore point, recompile, and hot-reload the live UI. Live full-access or default caller thread only.",
  parameters: Schema.Struct({
    id: ExtensionId,
    relativePath: Schema.String,
    content: Schema.String,
    reason: Schema.optionalKey(Schema.String),
  }),
  success: Schema.Struct({
    id: ExtensionId,
    snapshotId: Schema.String,
    rebuilt: Schema.Boolean,
    durationMs: Schema.optionalKey(Schema.Number),
  }),
}).annotate(Tool.Destructive, true);

const AppRollbackTool = Tool.make("sandbox_app_rollback", {
  ...shared,
  description:
    "Roll back an installed Sandbox app to its latest restore point (or a specific `snapshotId`) and hot-reload the live UI.",
  parameters: Schema.Struct({
    id: ExtensionId,
    snapshotId: Schema.optionalKey(Schema.String),
  }),
  success: Schema.Struct({
    id: ExtensionId,
    restoredSnapshotId: Schema.String,
  }),
}).annotate(Tool.Destructive, true);

const AppActionsListTool = Tool.make("app_actions_list", {
  ...shared,
  description:
    "List Sandbox app actions (live registered and inactive manifest-declared), with qualified IDs, `readOnly`/`confirm` flags, status, and optional input schemas.",
  success: Schema.Struct({
    actions: Schema.Array(AppActionSummary),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const AppActionInvokeTool = Tool.make("app_action_invoke", {
  ...shared,
  description:
    "Invoke a registered Sandbox app action by `qualifiedId` with optional `input`, returning `{ ok, result?, error?, durationMs }`.",
  parameters: AppActionInvokeInput,
  success: AppActionInvokeResult,
});

export const AppsToolkit = Toolkit.make(
  AppListTool,
  AppReadTool,
  AppEditTool,
  AppRollbackTool,
  AppActionsListTool,
  AppActionInvokeTool,
);
