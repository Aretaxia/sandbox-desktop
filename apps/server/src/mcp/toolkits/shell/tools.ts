import {
  HomeTarget,
  HomeViewMode,
  OrchestratorMcpFailure,
  ShellOverrides,
  ShellOverridesPatch,
  StarterPreset,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";
import * as ShellCustomization from "../../../shellCustomization.ts";
import * as ThreadCommandExecutor from "../../../orchestration-v2/ThreadCommandExecutor.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const ShellStatePayload = Schema.Struct({
  homeViewMode: HomeViewMode,
  homeTarget: HomeTarget,
  activeStarterPreset: Schema.NullOr(StarterPreset),
  shellOverrides: ShellOverrides,
});

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ShellCustomization.ShellCustomizationService,
    ThreadCommandExecutor.ThreadCommandExecutor,
  ],
};

const ShellReadTool = Tool.make("sandbox_shell_read", {
  ...shared,
  description:
    "Read Sandbox shell preferences (`homeViewMode`, `homeTarget`, `activeStarterPreset`, `shellOverrides`) and available restore points. Call before `sandbox_shell_customize` or `sandbox_shell_rollback`.",
  success: Schema.Struct({
    current: ShellStatePayload,
    restorePoints: Schema.Array(
      Schema.Struct({
        id: Schema.String,
        createdAt: Schema.String,
        reason: Schema.String,
      }),
    ),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const ShellCustomizeTool = Tool.make("sandbox_shell_customize", {
  ...shared,
  description:
    "Customize Sandbox shell layout/home settings (`homeViewMode`, `homeTarget`, `activeStarterPreset`, `shellOverrides`) and save a restore point for rollback. For colors or CSS, use `t3_theme_set`. Live full-access or default caller thread only.",
  parameters: Schema.Struct({
    homeViewMode: Schema.optionalKey(HomeViewMode),
    homeTarget: Schema.optionalKey(HomeTarget),
    activeStarterPreset: Schema.optionalKey(Schema.NullOr(StarterPreset)),
    shellOverrides: Schema.optionalKey(ShellOverridesPatch),
    reason: Schema.optionalKey(Schema.String),
  }),
  success: Schema.Struct({
    previous: ShellStatePayload,
    current: ShellStatePayload,
    restorePointId: Schema.String,
  }),
}).annotate(Tool.Destructive, true);

const ShellRollbackTool = Tool.make("sandbox_shell_rollback", {
  ...shared,
  description:
    "Roll back Sandbox shell customization to the latest restore point or a specific `restorePointId`. Live full-access or default caller thread only.",
  parameters: Schema.Struct({
    restorePointId: Schema.optionalKey(Schema.String),
  }),
  success: Schema.Struct({
    restoredFromId: Schema.String,
    current: ShellStatePayload,
  }),
}).annotate(Tool.Destructive, true);

export const ShellToolkit = Toolkit.make(ShellReadTool, ShellCustomizeTool, ShellRollbackTool);
