import * as Schema from "effect/Schema";

export const SandboxDesignMode = Schema.Literals(["code", "design"]);
export type SandboxDesignMode = typeof SandboxDesignMode.Type;

export const SandboxDesignDragMode = Schema.Literals(["blocks", "freeform"]);
export type SandboxDesignDragMode = typeof SandboxDesignDragMode.Type;

export const SandboxDesignViewportPreset = Schema.Literals(["fill", "desktop", "tablet", "mobile"]);
export type SandboxDesignViewportPreset = typeof SandboxDesignViewportPreset.Type;

export const SandboxDesignSourceLocation = Schema.Struct({
  file: Schema.String,
  line: Schema.Number,
  col: Schema.Number,
});
export type SandboxDesignSourceLocation = typeof SandboxDesignSourceLocation.Type;

export const SandboxDesignElementRect = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
});
export type SandboxDesignElementRect = typeof SandboxDesignElementRect.Type;

export const SandboxDesignSelectedElement = Schema.Struct({
  selector: Schema.String,
  tagName: Schema.String,
  componentName: Schema.optional(Schema.NullOr(Schema.String)),
  className: Schema.optional(Schema.NullOr(Schema.String)),
  textPreview: Schema.optional(Schema.NullOr(Schema.String)),
  source: Schema.optional(Schema.NullOr(SandboxDesignSourceLocation)),
  rect: Schema.optional(Schema.NullOr(SandboxDesignElementRect)),
});
export type SandboxDesignSelectedElement = typeof SandboxDesignSelectedElement.Type;

export const SandboxDesignOutcomeStatus = Schema.Literals([
  "saved",
  "css-fallback",
  "unmatched",
  "skipped",
  "error",
]);
export type SandboxDesignOutcomeStatus = typeof SandboxDesignOutcomeStatus.Type;

export const SandboxDesignSaveOutcome = Schema.Struct({
  status: SandboxDesignOutcomeStatus,
  mode: Schema.optional(Schema.String),
  written: Schema.optional(Schema.Array(Schema.String)),
  fallbackReason: Schema.optional(Schema.String),
  reason: Schema.optional(Schema.String),
  updatedAt: Schema.String,
});
export type SandboxDesignSaveOutcome = typeof SandboxDesignSaveOutcome.Type;

export const SandboxDesignSessionState = Schema.Struct({
  version: Schema.Int,
  mode: SandboxDesignMode,
  dragMode: SandboxDesignDragMode,
  viewport: SandboxDesignViewportPreset,
  previewUrl: Schema.NullOr(Schema.String),
  tabId: Schema.NullOr(Schema.String),
  workspaceRoot: Schema.NullOr(Schema.String),
  selectedElement: Schema.NullOr(SandboxDesignSelectedElement),
  lastOutcome: Schema.NullOr(SandboxDesignSaveOutcome),
  updatedAt: Schema.String,
});
export type SandboxDesignSessionState = typeof SandboxDesignSessionState.Type;

export const SandboxDesignStatePatch = Schema.Struct({
  mode: Schema.optional(SandboxDesignMode),
  dragMode: Schema.optional(SandboxDesignDragMode),
  viewport: Schema.optional(SandboxDesignViewportPreset),
  previewUrl: Schema.optional(Schema.NullOr(Schema.String)),
  tabId: Schema.optional(Schema.NullOr(Schema.String)),
  workspaceRoot: Schema.optional(Schema.NullOr(Schema.String)),
  selectedElement: Schema.optional(Schema.NullOr(SandboxDesignSelectedElement)),
  lastOutcome: Schema.optional(Schema.NullOr(SandboxDesignSaveOutcome)),
});
export type SandboxDesignStatePatch = typeof SandboxDesignStatePatch.Type;
