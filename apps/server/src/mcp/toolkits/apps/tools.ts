import {
  AppActionInvokeInput,
  AppActionInvokeResult,
  AppActionSummary,
  ExtensionId,
} from "@t3tools/contracts/extensions";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Schema from "effect/Schema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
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

const AppFilePatchSchema = Schema.Struct({
  target: Schema.String,
  replacement: Schema.String,
  replaceAll: Schema.optionalKey(Schema.Boolean),
});

const AppFileChangeSchema = Schema.Struct({
  relativePath: Schema.String,
  content: Schema.optionalKey(Schema.String),
  edits: Schema.optionalKey(Schema.Array(AppFilePatchSchema)),
});

const AppEditTool = Tool.make("sandbox_app_edit", {
  ...shared,
  description:
    "Edit one or more source files in an installed Sandbox app, save one restore point, recompile once, and hot-reload the live UI. Prefer targeted `edits` (search/replace) over full-file `content`, and use `files` to update multiple files in a single rebuild. Live full-access or default caller thread only.",
  parameters: Schema.Struct({
    id: ExtensionId,
    relativePath: Schema.optionalKey(Schema.String),
    content: Schema.optionalKey(Schema.String),
    edits: Schema.optionalKey(Schema.Array(AppFilePatchSchema)),
    files: Schema.optionalKey(Schema.Array(AppFileChangeSchema)),
    reason: Schema.optionalKey(Schema.String),
  }),
  success: Schema.Struct({
    id: ExtensionId,
    snapshotId: Schema.String,
    filesEdited: Schema.Array(Schema.String),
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

const SpaceReadTool = Tool.make("sandbox_space_read", {
  ...shared,
  description:
    "Read the active Space (or all Spaces), its layout config, installed apps, views, widgets, and the built-in `SANDBOX_CUSTOMIZATION_GUIDE` (3-tier ladder). Call before `sandbox_space_configure`.",
  parameters: Schema.Struct({
    spaceId: Schema.optionalKey(Schema.String),
  }),
  success: Schema.Struct({
    ok: Schema.Boolean,
    guide: Schema.String,
    result: Schema.optionalKey(Schema.Unknown),
    error: Schema.optionalKey(Schema.String),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const SpaceConfigureTool = Tool.make("sandbox_space_configure", {
  ...shared,
  description:
    "Configure a Space's malleable layout (sidebar section order/visibility, omniBarMode, chatProminence, autoTuckImmersive, topBarMode, pinnedGlances including cross-Space status glances, homeGrid, themeId, pinnedWebApps). Automatically snapshots previousLayout for 1-click Undo. Live full-access or default caller thread only.",
  parameters: Schema.Struct({
    spaceId: Schema.optionalKey(Schema.String),
    name: Schema.optionalKey(Schema.String),
    themeId: Schema.optionalKey(Schema.String),
    accentColor: Schema.optionalKey(Schema.String),
    primaryAppId: Schema.optionalKey(Schema.NullOr(Schema.String)),
    pinnedWebApps: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          id: Schema.String,
          title: Schema.String,
          url: Schema.String,
        }),
      ),
    ),
    layout: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  }),
  success: AppActionInvokeResult,
}).annotate(Tool.Destructive, true);

const SpaceResetTool = Tool.make("sandbox_space_reset", {
  ...shared,
  description:
    "Undo the last Space layout change (`mode: 'undo'`) or reset the Space layout back to its template default (`mode: 'default'`).",
  parameters: Schema.Struct({
    spaceId: Schema.optionalKey(Schema.String),
    mode: Schema.optionalKey(Schema.Literals(["undo", "default"])),
  }),
  success: AppActionInvokeResult,
}).annotate(Tool.Destructive, true);

export const AppsToolkit = Toolkit.make(
  AppListTool,
  AppReadTool,
  AppEditTool,
  AppRollbackTool,
  AppActionsListTool,
  AppActionInvokeTool,
  SpaceReadTool,
  SpaceConfigureTool,
  SpaceResetTool,
);
