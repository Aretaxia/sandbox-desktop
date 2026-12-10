import {
  OrchestratorMcpFailure,
  PreviewAutomationError,
  SandboxDesignDragMode,
  SandboxDesignMode,
  SandboxDesignSaveOutcome,
  SandboxDesignSelectedElement,
  SandboxDesignSourceLocation,
  SandboxDesignViewportPreset,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as HtmlRender from "../../../htmlRender/HtmlRender.ts";
import * as PreviewManager from "../../../preview/Manager.ts";
import * as SandboxDesignService from "../../../preview/SandboxDesignService.ts";
import * as ServerBrowser from "../../../preview/ServerBrowser.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ServerSettings from "../../../serverSettings.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as PreviewAutomationBroker from "../../PreviewAutomationBroker.ts";

const sharedDependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
  ProjectService.ProjectService,
  ServerSettings.ServerSettingsService,
  PreviewManager.PreviewManager,
  PreviewAutomationBroker.PreviewAutomationBroker,
  ServerBrowser.ServerBrowser,
  SandboxDesignService.SandboxDesignService,
];

const editDependencies = [
  ...sharedDependencies,
  FileSystem.FileSystem,
  Path.Path,
  HostProcess.Platform,
  ChildProcessSpawner.ChildProcessSpawner,
];

const SandboxDesignToolFailure = Schema.Union([PreviewAutomationError, OrchestratorMcpFailure]);

const SandboxDesignStatusSuccess = Schema.Struct({
  version: Schema.Int,
  mode: SandboxDesignMode,
  dragMode: SandboxDesignDragMode,
  viewport: SandboxDesignViewportPreset,
  previewUrl: Schema.NullOr(Schema.String),
  route: Schema.optional(Schema.NullOr(Schema.String)),
  theme: Schema.optional(Schema.NullOr(Schema.Literals(["light", "dark"]))),
  tabId: Schema.NullOr(Schema.String),
  workspaceRoot: Schema.NullOr(Schema.String),
  selectedElement: Schema.NullOr(SandboxDesignSelectedElement),
  lastOutcome: Schema.NullOr(SandboxDesignSaveOutcome),
  selfTestEnabled: Schema.Boolean,
  selfTestHint: Schema.optional(Schema.String),
  hint: Schema.optional(Schema.String),
});

const SandboxDesignInspectSuccess = Schema.Struct({
  tabId: Schema.NullOr(Schema.String),
  previewUrl: Schema.NullOr(Schema.String),
  route: Schema.optional(Schema.NullOr(Schema.String)),
  theme: Schema.optional(Schema.NullOr(Schema.Literals(["light", "dark"]))),
  layers: Schema.optional(Schema.Array(Schema.Unknown)),
  pages: Schema.optional(Schema.Array(Schema.Unknown)),
  selectedElement: Schema.NullOr(SandboxDesignSelectedElement),
  selfTestHint: Schema.optional(Schema.String),
});

const SandboxDesignMutationSuccess = Schema.Struct({
  ok: Schema.Boolean,
  status: Schema.Literals(["saved", "css-fallback", "unmatched", "skipped"]),
  mode: Schema.optional(Schema.String),
  written: Schema.optional(Schema.Array(Schema.String)),
  fallbackReason: Schema.optional(Schema.String),
  reason: Schema.optional(Schema.String),
  resolvedAt: Schema.optional(SandboxDesignSourceLocation),
  selector: Schema.optional(Schema.String),
  previewMutated: Schema.Boolean,
  selfTestHint: Schema.optional(Schema.String),
});

const SandboxDesignStatusTool = Tool.make("sandbox_design_status", {
  description:
    "Return the active Sandbox Design Mode state for this thread: Code vs Design mode, Blocks vs Freeform drag mode, responsive viewport preset, preview URL, workspaceRoot, selected element, and last save/error outcome.",
  parameters: Schema.Struct({
    tabId: Schema.optional(Schema.String),
  }),
  success: SandboxDesignStatusSuccess,
  failure: SandboxDesignToolFailure,
  failureMode: "return",
  dependencies: sharedDependencies,
})
  .annotate(Tool.Title, "Get Sandbox Design status")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const SandboxDesignControlTool = Tool.make("sandbox_design_control", {
  description:
    "Control Sandbox Design Mode live in the active PreviewView: switch mode (code | design), dragMode (blocks | freeform), or responsive viewport preset (fill | desktop | tablet | mobile). Optionally pass `url` (e.g. http://localhost:3000) to open or reuse a preview tab automatically.",
  parameters: Schema.Struct({
    mode: Schema.optional(SandboxDesignMode),
    dragMode: Schema.optional(SandboxDesignDragMode),
    viewport: Schema.optional(SandboxDesignViewportPreset),
    url: Schema.optional(Schema.String),
    tabId: Schema.optional(Schema.String),
  }),
  success: SandboxDesignStatusSuccess,
  failure: SandboxDesignToolFailure,
  failureMode: "return",
  dependencies: sharedDependencies,
})
  .annotate(Tool.Title, "Control Sandbox Design Mode")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const SandboxDesignInspectTool = Tool.make("sandbox_design_inspect", {
  description:
    "Inspect React Fiber layers and/or select an element on the active preview by CSS selector, matching text/component name, or x/y coordinates. Optionally pass `url` to open a preview tab if none is open yet. Syncs selection live to the Sandbox window.",
  parameters: Schema.Struct({
    tabId: Schema.optional(Schema.String),
    url: Schema.optional(Schema.String),
    includeLayers: Schema.optional(Schema.Boolean),
    selector: Schema.optional(Schema.String),
    text: Schema.optional(Schema.String),
    x: Schema.optional(Schema.Number),
    y: Schema.optional(Schema.Number),
    drillDown: Schema.optional(Schema.Boolean),
  }),
  success: SandboxDesignInspectSuccess,
  failure: SandboxDesignToolFailure,
  failureMode: "return",
  dependencies: sharedDependencies,
})
  .annotate(Tool.Title, "Inspect Sandbox Design layers or element")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const SandboxDesignEditTool = Tool.make("sandbox_design_edit", {
  description:
    "Apply a visual style or text edit on the active preview and persist it via sandboxDesignApply inside the active thread's workspaceRoot. Returns saved, css-fallback, unmatched, or skipped.",
  parameters: Schema.Struct({
    kind: Schema.Literals(["style", "text"]),
    selector: Schema.optional(Schema.String),
    css: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    text: Schema.optional(Schema.String),
    was: Schema.optional(Schema.String),
    change: Schema.optional(
      Schema.Struct({
        prop: Schema.String,
        family: Schema.optional(Schema.String),
        value: Schema.String,
        side: Schema.optional(Schema.String),
        was: Schema.optional(Schema.String),
        viewport: Schema.optional(Schema.Number),
        state: Schema.optional(Schema.String),
        variant: Schema.optional(Schema.String),
      }),
    ),
    at: Schema.optional(SandboxDesignSourceLocation),
    tabId: Schema.optional(Schema.String),
  }),
  success: SandboxDesignMutationSuccess,
  failure: SandboxDesignToolFailure,
  failureMode: "return",
  dependencies: editDependencies,
})
  .annotate(Tool.Title, "Apply Sandbox Design edit")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const SandboxDesignReorderTool = Tool.make("sandbox_design_reorder", {
  description:
    "Reorder a sibling block in Blocks mode on the active preview and persist the JSX sibling reorder inside the active thread's workspaceRoot. Returns saved, css-fallback, unmatched, or skipped.",
  parameters: Schema.Struct({
    selector: Schema.optional(Schema.String),
    direction: Schema.optional(Schema.Literals(["up", "down"])),
    fromIndex: Schema.optional(Schema.Number),
    toIndex: Schema.optional(Schema.Number),
    at: Schema.optional(SandboxDesignSourceLocation),
    tabId: Schema.optional(Schema.String),
  }),
  success: SandboxDesignMutationSuccess,
  failure: SandboxDesignToolFailure,
  failureMode: "return",
  dependencies: editDependencies,
})
  .annotate(Tool.Title, "Reorder Sandbox Design block")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const decomposeDependencies = [...sharedDependencies, HtmlRender.HtmlRender];

const DecomposeLayerSchema = Schema.Struct({
  id: Schema.optional(Schema.String),
  kind: Schema.Literals([
    "card",
    "shape",
    "image",
    "text",
    "heading",
    "paragraph",
    "button",
    "badge",
  ]),
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
  normalized: Schema.optional(Schema.Boolean),
  text: Schema.optional(Schema.String),
  imageUrl: Schema.optional(Schema.String),
  fontSize: Schema.optional(Schema.Number),
  fontWeight: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  color: Schema.optional(Schema.String),
  backgroundColor: Schema.optional(Schema.String),
  borderRadius: Schema.optional(Schema.String),
  borderColor: Schema.optional(Schema.String),
  textAlign: Schema.optional(Schema.Literals(["left", "center", "right"])),
  zIndex: Schema.optional(Schema.Number),
});

const SandboxDesignDecomposeSuccess = Schema.Struct({
  ok: Schema.Boolean,
  fileName: Schema.String,
  url: Schema.String,
  layerCount: Schema.Int,
  assetPaths: Schema.Array(Schema.String),
});

const SandboxDesignDecomposeImageTool = Tool.make("sandbox_design_decompose_image", {
  description:
    'Convert a flat screenshot, poster, or PNG image into an editable layered HTML artboard in Sandbox Design Mode. Pass semantic card/button/badge/shape/heading/text layers and bounding boxes for photo/illustration regions (`kind: "image"`); server-side cropping saves movable PNG crops and optional cleanPlate background separation into `.sandbox/design/assets/`.',
  parameters: Schema.Struct({
    scope: Schema.optional(Schema.Literals(["project", "studio"])),
    fileName: Schema.optional(Schema.String),
    imagePath: Schema.optional(Schema.String),
    title: Schema.optional(Schema.String),
    width: Schema.optional(Schema.Number),
    height: Schema.optional(Schema.Number),
    backgroundColor: Schema.optional(Schema.String),
    cleanPlate: Schema.optional(Schema.Boolean),
    layers: Schema.Array(DecomposeLayerSchema),
  }),
  success: SandboxDesignDecomposeSuccess,
  failure: SandboxDesignToolFailure,
  failureMode: "return",
  dependencies: decomposeDependencies,
})
  .annotate(Tool.Title, "Convert image to editable Design layers")
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const SandboxDesignToolkit = Toolkit.make(
  SandboxDesignStatusTool,
  SandboxDesignControlTool,
  SandboxDesignInspectTool,
  SandboxDesignEditTool,
  SandboxDesignReorderTool,
  SandboxDesignDecomposeImageTool,
);
