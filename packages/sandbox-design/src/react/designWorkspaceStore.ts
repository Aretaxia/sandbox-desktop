import { useSyncExternalStore } from "react";
import type { SourceLocation } from "../source-map/readSourceAttr";

export type SandboxWorkspaceMode = "code" | "design";
export type SandboxDesignInteractionMode = "design" | "navigate";
export type SandboxDesignDragMode = "blocks" | "freeform";
export type DesignArtboardScope = "project" | "studio";
export type DesignArtboardPresetId = "1:1" | "4:5" | "16:9" | "og" | "a4" | "custom";
export type DesignArtboardExportFormat = "png" | "svg" | "pdf";
export type DesignLayerActionKind = "lock" | "hide" | "duplicate" | "delete";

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
  readonly fontSize?: string;
  readonly fontWeight?: string;
  readonly color?: string;
  readonly backgroundColor?: string;
  readonly padding?: string;
  readonly margin?: string;
  readonly gap?: string;
  readonly borderRadius?: string;
  readonly opacity?: string;
  readonly width?: string;
  readonly height?: string;
  readonly translateX?: number;
  readonly translateY?: number;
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

export interface DesignWorkspaceState {
  readonly mode: SandboxWorkspaceMode;
  readonly interactionMode: SandboxDesignInteractionMode;
  readonly dragMode: SandboxDesignDragMode;
  readonly fullPreview: boolean;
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

let state: DesignWorkspaceState = {
  mode: "code",
  interactionMode: "design",
  dragMode: "blocks",
  fullPreview: false,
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

const listeners = new Set<() => void>();
const navigateListeners = new Set<(urlOrPath: string) => void>();
const insertListeners = new Set<(elementKind: string, promptHint: string) => void>();
const promptListeners = new Set<(prompt: string) => void>();
const layersRefreshListeners = new Set<() => void>();
export interface PendingDesignCreateArtboardInput {
  readonly scope?: DesignArtboardScope;
  readonly preset?: DesignArtboardPresetId;
  readonly title?: string;
  readonly width?: number;
  readonly height?: number;
  readonly initialImageSrc?: string;
}

const selectLayerListeners = new Set<(selector: string) => void>();
const modeChangeListeners = new Set<(mode: SandboxWorkspaceMode) => void>();
const createArtboardListeners = new Set<(input: PendingDesignCreateArtboardInput) => void>();
let pendingCreateArtboard: PendingDesignCreateArtboardInput | null = null;
const openArtboardListeners = new Set<(artboard: DesignArtboardSummary) => void>();
const deleteArtboardListeners = new Set<(artboard: DesignArtboardSummary) => void>();
const exportArtboardListeners = new Set<(format: DesignArtboardExportFormat) => void>();
const layerActionListeners = new Set<(selector: string, action: DesignLayerActionKind) => void>();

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
  emit();
}

export function setDesignLayers(layers: ReadonlyArray<DesignLayerNode>): void {
  state = { ...state, layers };
  emit();
}

export function setDesignPages(pages: ReadonlyArray<DesignPageEntry>): void {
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

export function requestDesignInsert(elementKind: string, promptHint: string): void {
  for (const listener of insertListeners) {
    listener(elementKind, promptHint);
  }
}

export function subscribeDesignInsert(
  listener: (elementKind: string, promptHint: string) => void,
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
  for (const listener of openArtboardListeners) {
    listener(artboard);
  }
}

export function subscribeDesignOpenArtboard(
  listener: (artboard: DesignArtboardSummary) => void,
): () => void {
  openArtboardListeners.add(listener);
  return () => {
    openArtboardListeners.delete(listener);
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
