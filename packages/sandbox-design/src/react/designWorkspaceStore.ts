import { useSyncExternalStore } from "react";
import type { SourceLocation } from "../source-map/readSourceAttr";

export type SandboxWorkspaceMode = "code" | "design";
export type SandboxDesignInteractionMode = "design" | "navigate";
export type SandboxDesignDragMode = "blocks" | "freeform";
export type DesignArtboardScope = "project" | "studio";
export type DesignArtboardPresetId =
  | "1:1"
  | "4:5"
  | "16:9"
  | "og"
  | "a4"
  | "desktop"
  | "tablet"
  | "mobile"
  | "custom";

export function isDesignPrototypePreset(preset: string | null | undefined): boolean {
  return preset === "desktop" || preset === "tablet" || preset === "mobile";
}
export type DesignArtboardExportFormat = "png" | "svg" | "pdf";
export type DesignLayerActionKind = "lock" | "hide" | "duplicate" | "delete";
export type DesignAlignDirection = "left" | "center-h" | "right" | "top" | "center-v" | "bottom";

export interface DesignArtboardAiContext {
  readonly fabricSummaryJson: string;
  readonly selectedLayerId: string | null;
  readonly selectedLayerKind: string | null;
  readonly selectedLayerBounds?: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly canvasSnapshotDataUrl?: string | null;
}

export interface DesignArtboardSummary {
  readonly id: string;
  readonly slug: string;
  readonly fileName: string;
  readonly format: "html" | "svg";
  readonly scope: DesignArtboardScope;
  readonly title: string;
  readonly preset: string;
  readonly width: number;
  readonly height: number;
  readonly updatedAt: string;
  readonly url: string;
}

export type DesignLayerKind =
  | "section"
  | "nav"
  | "footer"
  | "heading"
  | "text"
  | "button"
  | "link"
  | "image"
  | "icon"
  | "input"
  | "component"
  | "container";

export interface DesignElementComputedStyles {
  readonly display?: string;
  readonly flexDirection?: string;
  readonly flexWrap?: string;
  readonly alignItems?: string;
  readonly justifyContent?: string;
  readonly gridColumns?: number;
  readonly fontFamily?: string;
  readonly fontSize?: string;
  readonly fontWeight?: string;
  readonly lineHeight?: string;
  readonly letterSpacing?: string;
  readonly textAlign?: string;
  readonly color?: string;
  readonly backgroundColor?: string;
  readonly padding?: string;
  readonly paddingX?: string;
  readonly paddingY?: string;
  readonly margin?: string;
  readonly marginX?: string;
  readonly marginY?: string;
  readonly gap?: string;
  readonly borderRadius?: string;
  readonly borderWidth?: string;
  readonly borderStyle?: string;
  readonly borderColor?: string;
  readonly mixBlendMode?: string;
  readonly boxShadow?: string;
  readonly opacity?: string;
  readonly width?: string;
  readonly height?: string;
  readonly position?: string;
  readonly overflow?: string;
  readonly objectFit?: string;
  readonly translateX?: number;
  readonly translateY?: number;
  readonly scale?: number;
  readonly rotate?: number;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
  readonly filterBrightness?: number;
  readonly filterContrast?: number;
  readonly filterSaturation?: number;
  readonly filterBlur?: number;
  readonly cssZoom?: number;
}

export interface DesignSelectedElement {
  readonly source: SourceLocation | null;
  readonly label: string | null;
  readonly displayName?: string | null;
  readonly componentName?: string | null;
  readonly textContent?: string | null;
  readonly computedStyles?: DesignElementComputedStyles | null;
  readonly tagName?: string | null;
  readonly className?: string | null;
  readonly alt?: string | null;
  readonly selector?: string | null;
  readonly locked?: boolean;
  readonly hidden?: boolean;
  readonly imageSrc?: string | null;
  readonly isMultiSelect?: boolean;
  readonly isGroup?: boolean;
  readonly selectedCount?: number;
  readonly breadcrumb?: ReadonlyArray<string>;
}

export interface DesignLayerNode {
  readonly id: string;
  readonly tag: string;
  readonly label: string;
  readonly kind?: DesignLayerKind;
  readonly displayName?: string;
  readonly textPreview?: string | null;
  readonly componentName?: string | null;
  readonly isWrapper?: boolean;
  readonly className?: string;
  readonly selector?: string | null;
  readonly locked?: boolean;
  readonly hidden?: boolean;
  readonly source?: SourceLocation | null;
  readonly children?: ReadonlyArray<DesignLayerNode>;
}

export interface DesignPageEntry {
  readonly path: string;
  readonly label: string;
  readonly url?: string;
}

export interface DesignEditHistoryFile {
  readonly path: string;
  readonly before: string;
  readonly after: string;
}

export interface DesignEditHistoryEntry {
  readonly summary: string;
  readonly files: ReadonlyArray<DesignEditHistoryFile>;
}

export interface DesignAiReviewState {
  readonly status: "idle" | "running" | "ready";
  readonly promptLabel: string | null;
  readonly baselineDiff: string;
}

export type DesignDiagnosticStatus = "failed" | "preview-only" | "blocked" | "css-fallback";

export interface DesignDiagnosticEntry {
  readonly id: string;
  readonly timestamp: number;
  readonly source: "persist" | "artboard" | "preview" | "inspector";
  readonly status: DesignDiagnosticStatus;
  readonly action: string;
  readonly targetLabel?: string | undefined;
  readonly selector?: string | undefined;
  readonly file?: string | undefined;
  readonly line?: number | undefined;
  readonly reason: string;
  readonly message: string;
  readonly detail?: string | undefined;
  readonly count?: number | undefined;
}

export interface DesignDiagnosticInput {
  readonly source: DesignDiagnosticEntry["source"];
  readonly status?: DesignDiagnosticStatus | undefined;
  readonly action?: string | undefined;
  readonly targetLabel?: string | null | undefined;
  readonly selector?: string | null | undefined;
  readonly file?: string | null | undefined;
  readonly line?: number | null | undefined;
  readonly reason?: string | undefined;
  readonly message?: string | undefined;
  readonly detail?: string | undefined;
}

export interface DesignReturnThreadRef {
  readonly environmentId: string;
  readonly threadId: string;
}

export interface DesignActor {
  readonly kind: "user" | "agent";
  readonly id: string;
  readonly name?: string | undefined;
}

export interface DesignCommentPin {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly actor: DesignActor;
  readonly resolved?: boolean | undefined;
}

export interface DesignWorkspaceState {
  readonly mode: SandboxWorkspaceMode;
  readonly interactionMode: SandboxDesignInteractionMode;
  readonly dragMode: SandboxDesignDragMode;
  readonly fullPreview: boolean;
  readonly hasActiveCanvas: boolean;
  readonly selectedElement: DesignSelectedElement | null;
  readonly layers: ReadonlyArray<DesignLayerNode>;
  readonly pages: ReadonlyArray<DesignPageEntry>;
  readonly activeUrl: string | null;
  readonly hasProjectWorkspace: boolean;
  readonly studioScope: DesignArtboardScope;
  readonly artboards: ReadonlyArray<DesignArtboardSummary>;
  readonly activeArtboard: DesignArtboardSummary | null;
  readonly agentWorking: boolean;
  readonly aiReview: DesignAiReviewState;
  readonly undoStack: ReadonlyArray<DesignEditHistoryEntry>;
  readonly redoStack: ReadonlyArray<DesignEditHistoryEntry>;
}

const MAX_UNDO_HISTORY = 50;

const INITIAL_AI_REVIEW: DesignAiReviewState = {
  status: "idle",
  promptLabel: null,
  baselineDiff: "",
};

type ScopedDesignSlice = Omit<DesignWorkspaceState, "mode">;

function createEmptyScopedSlice(): ScopedDesignSlice {
  return {
    interactionMode: "design",
    dragMode: "blocks",
    fullPreview: false,
    hasActiveCanvas: false,
    selectedElement: null,
    layers: [],
    pages: [],
    activeUrl: null,
    hasProjectWorkspace: false,
    studioScope: "project",
    artboards: [],
    activeArtboard: null,
    agentWorking: false,
    aiReview: INITIAL_AI_REVIEW,
    undoStack: [],
    redoStack: [],
  };
}

export interface DesignSelectedSummary {
  readonly selector: string | null;
  readonly label: string | null;
  readonly displayName: string | null;
  readonly tagName: string | null;
  readonly imageSrc: string | null;
  readonly source: DesignSelectedElement["source"] | null;
}

export interface DesignInsertOptions {
  readonly dropX?: number;
  readonly dropY?: number;
  readonly imageSrc?: string;
  readonly text?: string;
  readonly place?: "before" | "after" | "inside";
}

const DEFAULT_SCOPE_KEY = "__default__";
let currentScopeKey = DEFAULT_SCOPE_KEY;
const scopedSnapshots = new Map<string, ScopedDesignSlice>();

let state: DesignWorkspaceState = {
  mode: "code",
  ...createEmptyScopedSlice(),
};

let selectedSummaryCache: DesignSelectedSummary | null = null;
const MAX_DIAGNOSTICS = 30;
const DIAGNOSTICS_STORAGE_KEY = "sandbox.design.diagnostics.v1";

function loadPersistedDiagnostics(): ReadonlyArray<DesignDiagnosticEntry> {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(DIAGNOSTICS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is DesignDiagnosticEntry => Boolean(item && typeof item === "object"))
      .slice(0, MAX_DIAGNOSTICS);
  } catch {
    return [];
  }
}

function persistDiagnostics(entries: ReadonlyArray<DesignDiagnosticEntry>): void {
  if (typeof window === "undefined") return;
  try {
    if (entries.length === 0) {
      window.sessionStorage.removeItem(DIAGNOSTICS_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(DIAGNOSTICS_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

let diagnosticsLog: ReadonlyArray<DesignDiagnosticEntry> = loadPersistedDiagnostics();
const diagnosticsListeners = new Set<() => void>();

export function recordDesignDiagnostic(entry: DesignDiagnosticInput): void {
  const reason = entry.reason?.trim() || entry.message?.trim() || "Operation did not complete.";
  const action = entry.action?.trim() || "Design edit";
  const status: DesignDiagnosticStatus = entry.status ?? "failed";
  const targetLabel = entry.targetLabel?.trim() || undefined;
  const selector = entry.selector?.trim() || undefined;
  const file = entry.file?.trim() || undefined;
  const line =
    typeof entry.line === "number" && Number.isFinite(entry.line) ? entry.line : undefined;
  const message = entry.message?.trim() || `${action}: ${reason}`;
  const now = Date.now();
  const existingIndex = diagnosticsLog.findIndex(
    (item) =>
      item.status === status &&
      item.action === action &&
      item.targetLabel === targetLabel &&
      item.selector === selector &&
      item.file === file &&
      item.line === line &&
      item.reason === reason,
  );
  if (existingIndex >= 0) {
    const existing = diagnosticsLog[existingIndex]!;
    const updated: DesignDiagnosticEntry = {
      ...existing,
      timestamp: now,
      count: (existing.count ?? 1) + 1,
    };
    diagnosticsLog = [
      updated,
      ...diagnosticsLog.slice(0, existingIndex),
      ...diagnosticsLog.slice(existingIndex + 1),
    ].slice(0, MAX_DIAGNOSTICS);
  } else {
    const next: DesignDiagnosticEntry = {
      id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now,
      source: entry.source,
      status,
      action,
      ...(targetLabel ? { targetLabel } : {}),
      ...(selector ? { selector } : {}),
      ...(file ? { file } : {}),
      ...(line !== undefined ? { line } : {}),
      reason,
      message,
      ...(entry.detail ? { detail: entry.detail } : {}),
    };
    diagnosticsLog = [next, ...diagnosticsLog].slice(0, MAX_DIAGNOSTICS);
  }
  persistDiagnostics(diagnosticsLog);
  for (const listener of diagnosticsListeners) {
    listener();
  }
}

export function clearDesignDiagnostics(): void {
  if (diagnosticsLog.length === 0) return;
  diagnosticsLog = [];
  persistDiagnostics(diagnosticsLog);
  for (const listener of diagnosticsListeners) {
    listener();
  }
}

export function useDesignDiagnostics(): ReadonlyArray<DesignDiagnosticEntry> {
  return useSyncExternalStore(
    (listener) => {
      diagnosticsListeners.add(listener);
      return () => {
        diagnosticsListeners.delete(listener);
      };
    },
    () => diagnosticsLog,
    () => diagnosticsLog,
  );
}

export function formatDesignDiagnosticsReport(input: {
  readonly diagnostics: ReadonlyArray<DesignDiagnosticEntry>;
  readonly recentEdits: ReadonlyArray<{
    readonly summary: string;
    readonly file: string;
    readonly line: number;
    readonly technicalSummary?: string | undefined;
  }>;
  readonly surface: "Artboard" | "Live Site";
  readonly activeUrl?: string | null | undefined;
  readonly workspaceRoot?: string | null | undefined;
}): string {
  const statusLabel = (status: DesignDiagnosticStatus): string => {
    switch (status) {
      case "failed":
        return "Failed";
      case "preview-only":
        return "Preview only";
      case "blocked":
        return "Blocked";
      case "css-fallback":
        return "CSS fallback";
    }
  };
  const lines: string[] = [
    "## Design Mode Diagnostics Report",
    `- **Surface:** ${input.surface}`,
    ...(input.activeUrl ? [`- **URL:** \`${input.activeUrl}\``] : []),
    ...(input.workspaceRoot ? [`- **Workspace:** \`${input.workspaceRoot}\``] : []),
    `- **Working (recent saved edits):** ${input.recentEdits.length}`,
    `- **Failing / Issues recorded:** ${input.diagnostics.length}`,
    "",
    "### Working",
  ];
  if (input.recentEdits.length === 0) {
    lines.push("- None recorded in this session.");
  } else {
    for (const edit of input.recentEdits.slice(0, 10)) {
      const fileLabel = edit.file.split(/[\\/]/).pop() || edit.file;
      lines.push(`- ${edit.summary} (\`${fileLabel}:${edit.line}\`)`);
    }
  }
  lines.push("", "### Failing / Preview-only / Blocked");
  if (input.diagnostics.length === 0) {
    lines.push("- No issues recorded.");
  } else {
    input.diagnostics.forEach((entry, index) => {
      const targetParts = [
        entry.targetLabel,
        entry.selector ? `\`${entry.selector}\`` : undefined,
      ].filter(Boolean);
      const targetLine = targetParts.length > 0 ? targetParts.join(" ") : "Not specified";
      const fileLine = entry.file
        ? `\`${entry.file}${entry.line !== undefined ? `:${entry.line}` : ""}\``
        : "Unresolved";
      const countSuffix = (entry.count ?? 1) > 1 ? ` (×${entry.count})` : "";
      lines.push(
        `${index + 1}. **[${statusLabel(entry.status)}] ${entry.action}**${countSuffix}`,
        `   - **Target:** ${targetLine}`,
        `   - **File:** ${fileLine}`,
        `   - **Reason:** ${entry.reason}`,
      );
    });
  }
  return lines.join("\n");
}

export type DesignInspectorTabTarget = "properties" | "changes";
const inspectorTabListeners = new Set<(tab: DesignInspectorTabTarget) => void>();

export function requestDesignInspectorTab(tab: DesignInspectorTabTarget): void {
  for (const listener of inspectorTabListeners) {
    listener(tab);
  }
}

export function subscribeDesignInspectorTab(
  listener: (tab: DesignInspectorTabTarget) => void,
): () => void {
  inspectorTabListeners.add(listener);
  return () => {
    inspectorTabListeners.delete(listener);
  };
}

let returnThreadRef: DesignReturnThreadRef | null = null;
const returnThreadRefListeners = new Set<() => void>();

export function setDesignReturnThreadRef(ref: DesignReturnThreadRef | null): void {
  if (
    returnThreadRef?.environmentId === ref?.environmentId &&
    returnThreadRef?.threadId === ref?.threadId
  ) {
    return;
  }
  returnThreadRef = ref;
  for (const listener of returnThreadRefListeners) {
    listener();
  }
}

export function useDesignReturnThreadRef(): DesignReturnThreadRef | null {
  return useSyncExternalStore(
    (listener) => {
      returnThreadRefListeners.add(listener);
      return () => {
        returnThreadRefListeners.delete(listener);
      };
    },
    () => returnThreadRef,
    () => returnThreadRef,
  );
}

let commentPins: ReadonlyArray<DesignCommentPin> = [];
const commentPinsListeners = new Set<() => void>();

function emitCommentPins(): void {
  for (const listener of commentPinsListeners) {
    listener();
  }
}

export function addDesignCommentPin(pin: Omit<DesignCommentPin, "id">): DesignCommentPin {
  const next: DesignCommentPin = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    x: pin.x,
    y: pin.y,
    text: pin.text,
    actor: pin.actor,
    ...(pin.resolved !== undefined ? { resolved: pin.resolved } : {}),
  };
  commentPins = [...commentPins, next];
  emitCommentPins();
  return next;
}

export function resolveDesignCommentPin(id: string): void {
  let changed = false;
  const next = commentPins.map((pin) => {
    if (pin.id !== id || pin.resolved) return pin;
    changed = true;
    return { ...pin, resolved: true };
  });
  if (!changed) return;
  commentPins = next;
  emitCommentPins();
}

export function useDesignCommentPins(): ReadonlyArray<DesignCommentPin> {
  return useSyncExternalStore(
    (listener) => {
      commentPinsListeners.add(listener);
      return () => {
        commentPinsListeners.delete(listener);
      };
    },
    () => commentPins,
    () => commentPins,
  );
}

function syncSelectedSummary(nextSelected: DesignSelectedElement | null): void {
  if (!nextSelected) {
    selectedSummaryCache = null;
    return;
  }
  const nextSelector = nextSelected.selector ?? null;
  const nextLabel = nextSelected.label ?? null;
  const nextDisplayName = nextSelected.displayName ?? null;
  const nextTagName = nextSelected.tagName ?? null;
  const nextImageSrc = nextSelected.imageSrc ?? null;
  const nextSource = nextSelected.source ?? null;
  if (
    selectedSummaryCache &&
    selectedSummaryCache.selector === nextSelector &&
    selectedSummaryCache.label === nextLabel &&
    selectedSummaryCache.displayName === nextDisplayName &&
    selectedSummaryCache.tagName === nextTagName &&
    selectedSummaryCache.imageSrc === nextImageSrc &&
    selectedSummaryCache.source?.file === nextSource?.file &&
    selectedSummaryCache.source?.line === nextSource?.line
  ) {
    return;
  }
  selectedSummaryCache = {
    selector: nextSelector,
    label: nextLabel,
    displayName: nextDisplayName,
    tagName: nextTagName,
    imageSrc: nextImageSrc,
    source: nextSource,
  };
}

const listeners = new Set<() => void>();
const navigateListeners = new Set<(urlOrPath: string) => void>();
const insertListeners = new Set<
  (elementKind: string, promptHint: string, options?: DesignInsertOptions) => void
>();
const promptListeners = new Set<(prompt: string) => void>();
const layersRefreshListeners = new Set<() => void>();
export interface PendingDesignCreateArtboardInput {
  readonly scope?: DesignArtboardScope;
  readonly preset?: DesignArtboardPresetId;
  readonly title?: string;
  readonly width?: number;
  readonly height?: number;
  readonly initialImageSrc?: string;
  readonly initialHtml?: string;
}

export type DesignSidebarTarget =
  | {
      readonly kind: "project";
      readonly projectKey: string;
      readonly environmentId: string;
      readonly projectId: string;
      readonly workspaceRoot: string;
      readonly title: string;
    }
  | {
      readonly kind: "studio";
      readonly projectKey: "__studio__";
      readonly workspaceRoot: null;
      readonly title: string;
    };

export interface DesignLiveServerSummary {
  readonly workspaceRoot: string | null;
  readonly status: "idle" | "starting" | "running" | "error" | "no-script";
  readonly url: string | null;
}

const selectLayerListeners = new Set<(selector: string) => void>();
const modeChangeListeners = new Set<(mode: SandboxWorkspaceMode) => void>();
const selectTargetListeners = new Set<(target: DesignSidebarTarget) => void>();
const openLiveAppListeners = new Set<(target: DesignSidebarTarget) => void>();
const returnHomeListeners = new Set<() => void>();
const createArtboardListeners = new Set<(input: PendingDesignCreateArtboardInput) => void>();
let pendingCreateArtboard: PendingDesignCreateArtboardInput | null = null;
const openArtboardListeners = new Set<(artboard: DesignArtboardSummary) => void>();
let pendingOpenArtboard: DesignArtboardSummary | null = null;
const deleteArtboardListeners = new Set<(artboard: DesignArtboardSummary) => void>();
const exportArtboardListeners = new Set<(format: DesignArtboardExportFormat) => void>();
const decomposeLayersListeners = new Set<(options: { readonly cleanPlate: boolean }) => void>();
const layerActionListeners = new Set<(selector: string, action: DesignLayerActionKind) => void>();
const replaceImageListeners = new Set<(imageSrc: string, selector?: string) => void>();
let artboardAiContextProvider: (() => DesignArtboardAiContext | null) | null = null;

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDesignWorkspaceState(): DesignWorkspaceState {
  return state;
}

export function setDesignWorkspaceScope(scopeKey: string | null): void {
  const nextKey = scopeKey?.trim() || DEFAULT_SCOPE_KEY;
  if (nextKey === currentScopeKey) return;
  const { mode, ...currentSlice } = state;
  scopedSnapshots.set(currentScopeKey, currentSlice);
  currentScopeKey = nextKey;
  const restored = scopedSnapshots.get(nextKey) ?? createEmptyScopedSlice();
  state = { mode, ...restored };
  syncSelectedSummary(state.selectedElement);
  emit();
}

export function clearDesignCanvasDocumentState(): void {
  if (
    state.selectedElement === null &&
    state.layers.length === 0 &&
    state.pages.length === 0 &&
    state.activeUrl === null &&
    state.activeArtboard === null &&
    state.hasActiveCanvas === false
  ) {
    return;
  }
  state = {
    ...state,
    selectedElement: null,
    layers: [],
    pages: [],
    activeUrl: null,
    activeArtboard: null,
    hasActiveCanvas: false,
  };
  syncSelectedSummary(null);
  emit();
}

export function getDesignWorkspaceMode(): SandboxWorkspaceMode {
  return state.mode;
}

export function setDesignWorkspaceMode(next: SandboxWorkspaceMode): void {
  if (state.mode === next) return;
  state = { ...state, mode: next, ...(next === "code" ? { fullPreview: false } : {}) };
  emit();
  for (const listener of modeChangeListeners) {
    listener(next);
  }
}

export function subscribeDesignWorkspaceModeChange(
  listener: (mode: SandboxWorkspaceMode) => void,
): () => void {
  modeChangeListeners.add(listener);
  return () => {
    modeChangeListeners.delete(listener);
  };
}

export function setDesignInteractionMode(next: SandboxDesignInteractionMode): void {
  if (state.interactionMode === next) return;
  state = { ...state, interactionMode: next };
  emit();
}

export function setDesignDragMode(next: SandboxDesignDragMode): void {
  if (state.dragMode === next) return;
  state = { ...state, dragMode: next };
  emit();
}

export function setDesignHasActiveCanvas(hasActiveCanvas: boolean): void {
  if (state.hasActiveCanvas === hasActiveCanvas) return;
  state = { ...state, hasActiveCanvas };
  emit();
}

export function setDesignFullPreview(next: boolean): void {
  if (state.fullPreview === next) return;
  state = { ...state, fullPreview: next };
  emit();
}

export function toggleDesignFullPreview(): void {
  setDesignFullPreview(!state.fullPreview);
}

export function setDesignSelectedElement(next: DesignSelectedElement | null): void {
  if (state.selectedElement === next) return;
  state = { ...state, selectedElement: next };
  syncSelectedSummary(next);
  emit();
}

export function setDesignLayers(layers: ReadonlyArray<DesignLayerNode>): void {
  if (state.layers === layers || (state.layers.length === 0 && layers.length === 0)) return;
  state = { ...state, layers };
  emit();
}

export function setDesignPages(pages: ReadonlyArray<DesignPageEntry>): void {
  if (state.pages === pages || (state.pages.length === 0 && pages.length === 0)) return;
  state = { ...state, pages };
  emit();
}

export function setDesignActiveUrl(activeUrl: string | null): void {
  if (state.activeUrl === activeUrl) return;
  state = { ...state, activeUrl };
  emit();
}

export function setDesignHasProjectWorkspace(hasProjectWorkspace: boolean): void {
  if (state.hasProjectWorkspace === hasProjectWorkspace) return;
  const studioScope = hasProjectWorkspace ? state.studioScope : "studio";
  state = { ...state, hasProjectWorkspace, studioScope };
  emit();
}

export function setDesignStudioScope(studioScope: DesignArtboardScope): void {
  const next = state.hasProjectWorkspace ? studioScope : "studio";
  if (state.studioScope === next) return;
  state = { ...state, studioScope: next };
  emit();
}

export function setDesignArtboards(artboards: ReadonlyArray<DesignArtboardSummary>): void {
  if (state.artboards === artboards || (state.artboards.length === 0 && artboards.length === 0)) {
    return;
  }
  state = { ...state, artboards };
  emit();
}

export function setDesignActiveArtboard(activeArtboard: DesignArtboardSummary | null): void {
  if (
    state.activeArtboard?.id === activeArtboard?.id &&
    state.activeArtboard?.updatedAt === activeArtboard?.updatedAt
  ) {
    return;
  }
  state = { ...state, activeArtboard };
  emit();
}

export function setDesignAgentWorking(agentWorking: boolean): void {
  if (state.agentWorking === agentWorking) return;
  const nextAiReview: DesignAiReviewState =
    !agentWorking && state.aiReview.status === "running"
      ? { ...state.aiReview, status: "ready" }
      : state.aiReview;
  state = { ...state, agentWorking, aiReview: nextAiReview };
  emit();
}

export function beginDesignAiReview(promptLabel: string, baselineDiff: string): void {
  state = {
    ...state,
    aiReview: {
      status: "running",
      promptLabel,
      baselineDiff,
    },
  };
  emit();
}

export function markDesignAiReviewReady(): void {
  if (state.aiReview.status !== "running") return;
  state = { ...state, aiReview: { ...state.aiReview, status: "ready" } };
  emit();
}

export function clearDesignAiReview(): void {
  if (state.aiReview.status === "idle") return;
  state = { ...state, aiReview: INITIAL_AI_REVIEW };
  emit();
}

export function requestDesignNavigate(urlOrPath: string): void {
  for (const listener of navigateListeners) {
    listener(urlOrPath);
  }
}

export function subscribeDesignNavigate(listener: (urlOrPath: string) => void): () => void {
  navigateListeners.add(listener);
  return () => {
    navigateListeners.delete(listener);
  };
}

export function requestDesignInsert(
  elementKind: string,
  promptHint: string,
  options?: DesignInsertOptions,
): void {
  for (const listener of insertListeners) {
    listener(elementKind, promptHint, options);
  }
}

export function subscribeDesignInsert(
  listener: (elementKind: string, promptHint: string, options?: DesignInsertOptions) => void,
): () => void {
  insertListeners.add(listener);
  return () => {
    insertListeners.delete(listener);
  };
}

export function requestDesignPrompt(prompt: string): void {
  for (const listener of promptListeners) {
    listener(prompt);
  }
}

export function subscribeDesignPrompt(listener: (prompt: string) => void): () => void {
  promptListeners.add(listener);
  return () => {
    promptListeners.delete(listener);
  };
}

export function pushDesignEditHistory(entry: DesignEditHistoryEntry): void {
  if (entry.files.length === 0) return;
  const nextUndo = [entry, ...state.undoStack].slice(0, MAX_UNDO_HISTORY);
  state = { ...state, undoStack: nextUndo, redoStack: [] };
  emit();
}

export function popDesignUndo(): DesignEditHistoryEntry | null {
  const [entry, ...rest] = state.undoStack;
  if (!entry) return null;
  state = {
    ...state,
    undoStack: rest,
    redoStack: [entry, ...state.redoStack].slice(0, MAX_UNDO_HISTORY),
  };
  emit();
  return entry;
}

export function popDesignRedo(): DesignEditHistoryEntry | null {
  const [entry, ...rest] = state.redoStack;
  if (!entry) return null;
  state = {
    ...state,
    redoStack: rest,
    undoStack: [entry, ...state.undoStack].slice(0, MAX_UNDO_HISTORY),
  };
  emit();
  return entry;
}

export function clearDesignEditHistory(): void {
  if (state.undoStack.length === 0 && state.redoStack.length === 0) return;
  state = { ...state, undoStack: [], redoStack: [] };
  emit();
}

export function requestDesignLayersRefresh(): void {
  for (const listener of layersRefreshListeners) {
    listener();
  }
}

export function subscribeDesignLayersRefresh(listener: () => void): () => void {
  layersRefreshListeners.add(listener);
  return () => {
    layersRefreshListeners.delete(listener);
  };
}

export function requestDesignSelectLayer(selector: string): void {
  for (const listener of selectLayerListeners) {
    listener(selector);
  }
}

export function subscribeDesignSelectLayer(listener: (selector: string) => void): () => void {
  selectLayerListeners.add(listener);
  return () => {
    selectLayerListeners.delete(listener);
  };
}

export function requestDesignCreateArtboard(input: PendingDesignCreateArtboardInput = {}): void {
  if (createArtboardListeners.size === 0) {
    pendingCreateArtboard = input;
    return;
  }
  pendingCreateArtboard = null;
  for (const listener of createArtboardListeners) {
    listener(input);
  }
}

export function consumePendingDesignCreateArtboard(): PendingDesignCreateArtboardInput | null {
  const pending = pendingCreateArtboard;
  pendingCreateArtboard = null;
  return pending;
}

export function subscribeDesignCreateArtboard(
  listener: (input: PendingDesignCreateArtboardInput) => void,
): () => void {
  createArtboardListeners.add(listener);
  return () => {
    createArtboardListeners.delete(listener);
  };
}

export function requestDesignOpenArtboard(artboard: DesignArtboardSummary): void {
  if (openArtboardListeners.size === 0) {
    pendingOpenArtboard = artboard;
    return;
  }
  pendingOpenArtboard = null;
  for (const listener of openArtboardListeners) {
    listener(artboard);
  }
}

export function consumePendingDesignOpenArtboard(): DesignArtboardSummary | null {
  const pending = pendingOpenArtboard;
  pendingOpenArtboard = null;
  return pending;
}

export function subscribeDesignOpenArtboard(
  listener: (artboard: DesignArtboardSummary) => void,
): () => void {
  openArtboardListeners.add(listener);
  return () => {
    openArtboardListeners.delete(listener);
  };
}

export function requestDesignDecomposeLayers(
  options: { readonly cleanPlate?: boolean } = {},
): void {
  const payload = { cleanPlate: options.cleanPlate !== false };
  for (const listener of decomposeLayersListeners) {
    listener(payload);
  }
}

export function subscribeDesignDecomposeLayers(
  listener: (options: { readonly cleanPlate: boolean }) => void,
): () => void {
  decomposeLayersListeners.add(listener);
  return () => {
    decomposeLayersListeners.delete(listener);
  };
}

export function requestDesignDeleteArtboard(artboard: DesignArtboardSummary): void {
  for (const listener of deleteArtboardListeners) {
    listener(artboard);
  }
}

export function subscribeDesignDeleteArtboard(
  listener: (artboard: DesignArtboardSummary) => void,
): () => void {
  deleteArtboardListeners.add(listener);
  return () => {
    deleteArtboardListeners.delete(listener);
  };
}

export function requestDesignExportArtboard(format: DesignArtboardExportFormat): void {
  for (const listener of exportArtboardListeners) {
    listener(format);
  }
}

export function subscribeDesignExportArtboard(
  listener: (format: DesignArtboardExportFormat) => void,
): () => void {
  exportArtboardListeners.add(listener);
  return () => {
    exportArtboardListeners.delete(listener);
  };
}

export function requestDesignLayerAction(selector: string, action: DesignLayerActionKind): void {
  for (const listener of layerActionListeners) {
    listener(selector, action);
  }
}

export function subscribeDesignLayerAction(
  listener: (selector: string, action: DesignLayerActionKind) => void,
): () => void {
  layerActionListeners.add(listener);
  return () => {
    layerActionListeners.delete(listener);
  };
}

export function requestDesignReplaceImage(imageSrc: string, selector?: string): void {
  for (const listener of replaceImageListeners) {
    listener(imageSrc, selector);
  }
}

export function subscribeDesignReplaceImage(
  listener: (imageSrc: string, selector?: string) => void,
): () => void {
  replaceImageListeners.add(listener);
  return () => {
    replaceImageListeners.delete(listener);
  };
}

export function registerDesignArtboardAiContextProvider(
  provider: (() => DesignArtboardAiContext | null) | null,
): () => void {
  artboardAiContextProvider = provider;
  return () => {
    if (artboardAiContextProvider === provider) {
      artboardAiContextProvider = null;
    }
  };
}

export function getDesignArtboardAiContext(): DesignArtboardAiContext | null {
  return artboardAiContextProvider?.() ?? null;
}

export function useDesignWorkspaceState(): DesignWorkspaceState {
  return useSyncExternalStore(subscribe, getDesignWorkspaceState, getDesignWorkspaceState);
}

export function useDesignWorkspaceMode(): SandboxWorkspaceMode {
  return useSyncExternalStore(subscribe, getDesignWorkspaceMode, getDesignWorkspaceMode);
}

export function useDesignInteractionMode(): SandboxDesignInteractionMode {
  return useSyncExternalStore(
    subscribe,
    () => state.interactionMode,
    () => state.interactionMode,
  );
}

export function useDesignDragMode(): SandboxDesignDragMode {
  return useSyncExternalStore(
    subscribe,
    () => state.dragMode,
    () => state.dragMode,
  );
}

export function useDesignHasActiveCanvas(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.hasActiveCanvas,
    () => state.hasActiveCanvas,
  );
}

export function useDesignFullPreview(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.fullPreview,
    () => state.fullPreview,
  );
}

export function useDesignSelectedElement(): DesignSelectedElement | null {
  return useSyncExternalStore(
    subscribe,
    () => state.selectedElement,
    () => state.selectedElement,
  );
}

export function useDesignSelectedSummary(): DesignSelectedSummary | null {
  return useSyncExternalStore(
    subscribe,
    () => selectedSummaryCache,
    () => selectedSummaryCache,
  );
}

export function useDesignLayers(): ReadonlyArray<DesignLayerNode> {
  return useSyncExternalStore(
    subscribe,
    () => state.layers,
    () => state.layers,
  );
}

export function useDesignPages(): ReadonlyArray<DesignPageEntry> {
  return useSyncExternalStore(
    subscribe,
    () => state.pages,
    () => state.pages,
  );
}

export function useDesignActiveUrl(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => state.activeUrl,
    () => state.activeUrl,
  );
}

export function useDesignHasProjectWorkspace(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.hasProjectWorkspace,
    () => state.hasProjectWorkspace,
  );
}

export function useDesignStudioScope(): DesignArtboardScope {
  return useSyncExternalStore(
    subscribe,
    () => state.studioScope,
    () => state.studioScope,
  );
}

export function useDesignArtboards(): ReadonlyArray<DesignArtboardSummary> {
  return useSyncExternalStore(
    subscribe,
    () => state.artboards,
    () => state.artboards,
  );
}

export function useDesignActiveArtboard(): DesignArtboardSummary | null {
  return useSyncExternalStore(
    subscribe,
    () => state.activeArtboard,
    () => state.activeArtboard,
  );
}

export function useDesignAgentWorking(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.agentWorking,
    () => state.agentWorking,
  );
}

export function useDesignAiReview(): DesignAiReviewState {
  return useSyncExternalStore(
    subscribe,
    () => state.aiReview,
    () => state.aiReview,
  );
}

export function useDesignCanUndo(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.undoStack.length > 0,
    () => state.undoStack.length > 0,
  );
}

export function useDesignCanRedo(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.redoStack.length > 0,
    () => state.redoStack.length > 0,
  );
}

export interface DesignInsertDragState {
  readonly kind: string;
  readonly promptHint: string;
  readonly label: string;
}

let activeInsertDrag: DesignInsertDragState | null = null;
const insertDragListeners = new Set<() => void>();

export function setDesignInsertDrag(next: DesignInsertDragState | null): void {
  activeInsertDrag = next;
  for (const listener of insertDragListeners) {
    listener();
  }
}

export function useDesignInsertDrag(): DesignInsertDragState | null {
  return useSyncExternalStore(
    (listener) => {
      insertDragListeners.add(listener);
      return () => {
        insertDragListeners.delete(listener);
      };
    },
    () => activeInsertDrag,
    () => null,
  );
}

export function useDesignIsLayerSelected(
  selector: string | null | undefined,
  label: string,
): boolean {
  return useSyncExternalStore(
    subscribe,
    () => {
      const selected = state.selectedElement;
      if (!selected) return false;
      return selector ? selected.selector === selector : selected.label === label;
    },
    () => false,
  );
}

let activeHomeTargetKey: string | null = null;
const activeHomeTargetKeyListeners = new Set<() => void>();

export function setDesignActiveHomeTargetKey(key: string | null): void {
  if (activeHomeTargetKey === key) return;
  activeHomeTargetKey = key;
  for (const listener of activeHomeTargetKeyListeners) {
    listener();
  }
}

export function useDesignActiveHomeTargetKey(): string | null {
  return useSyncExternalStore(
    (listener) => {
      activeHomeTargetKeyListeners.add(listener);
      return () => {
        activeHomeTargetKeyListeners.delete(listener);
      };
    },
    () => activeHomeTargetKey,
    () => null,
  );
}

let activeLiveServerSummary: DesignLiveServerSummary | null = null;
const activeLiveServerListeners = new Set<() => void>();

export function setDesignActiveLiveServerSummary(next: DesignLiveServerSummary | null): void {
  if (
    activeLiveServerSummary?.workspaceRoot === next?.workspaceRoot &&
    activeLiveServerSummary?.status === next?.status &&
    activeLiveServerSummary?.url === next?.url
  ) {
    return;
  }
  activeLiveServerSummary = next;
  for (const listener of activeLiveServerListeners) {
    listener();
  }
}

export function useDesignActiveLiveServerSummary(): DesignLiveServerSummary | null {
  return useSyncExternalStore(
    (listener) => {
      activeLiveServerListeners.add(listener);
      return () => {
        activeLiveServerListeners.delete(listener);
      };
    },
    () => activeLiveServerSummary,
    () => null,
  );
}

export function requestDesignSelectTarget(target: DesignSidebarTarget): void {
  for (const listener of selectTargetListeners) {
    listener(target);
  }
}

export function subscribeDesignSelectTarget(
  listener: (target: DesignSidebarTarget) => void,
): () => void {
  selectTargetListeners.add(listener);
  return () => {
    selectTargetListeners.delete(listener);
  };
}

export function requestDesignOpenLiveApp(target: DesignSidebarTarget): void {
  for (const listener of openLiveAppListeners) {
    listener(target);
  }
}

export function subscribeDesignOpenLiveApp(
  listener: (target: DesignSidebarTarget) => void,
): () => void {
  openLiveAppListeners.add(listener);
  return () => {
    openLiveAppListeners.delete(listener);
  };
}

export function requestDesignReturnHome(): void {
  for (const listener of returnHomeListeners) {
    listener();
  }
}

export function subscribeDesignReturnHome(listener: () => void): () => void {
  returnHomeListeners.add(listener);
  return () => {
    returnHomeListeners.delete(listener);
  };
}
