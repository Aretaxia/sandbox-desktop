import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  isExtensionAddonCompatible,
  type ExtensionSlotKind,
  type InstalledExtension,
} from "@t3tools/contracts/extensions";
// oxlint-disable-next-line no-restricted-imports -- exposes full lucide-react icon namespace to sandboxed extensions via host runtime
import * as LucideReact from "lucide-react";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactJSXRuntime from "react/jsx-runtime";
import { useSyncExternalStore } from "react";

import { ExtensionPreviewSurface } from "../browser/ExtensionPreviewSurface";
import { Button } from "../components/ui/button";
import { cn } from "../lib/utils";

export type WorkspaceModeId = "code" | (string & {});

export interface LoadedSlotEntry {
  readonly extensionId: string;
  readonly kind: ExtensionSlotKind;
  readonly id: string;
  readonly label?: string | undefined;
  readonly description?: string | undefined;
  readonly order?: number | undefined;
  readonly render: (props: Record<string, unknown>) => React.ReactNode;
}

export interface HostActionHook {
  readonly extensionId: string;
  readonly hookId: string;
  readonly run: (...args: ReadonlyArray<unknown>) => unknown;
}

export interface SandboxExtensionStorage {
  readonly get: <T = unknown>(key: string) => Promise<T | undefined>;
  readonly getAll: () => Promise<Record<string, unknown>>;
  readonly set: (key: string, value: unknown) => Promise<Record<string, unknown>>;
}

export interface SandboxAgentModelOption {
  readonly instanceId: string;
  readonly providerName: string;
  readonly model: string;
  readonly label: string;
  readonly isDefault?: boolean | undefined;
}

export interface SandboxAgentThreadMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly streaming: boolean;
}

export interface SandboxAgentThreadSnapshot {
  readonly environmentId: string;
  readonly threadId: string;
  readonly status: "idle" | "running" | "error";
  readonly messages: ReadonlyArray<SandboxAgentThreadMessage>;
  readonly error?: string | undefined;
}

export interface SandboxExtensionAgentBridge {
  readonly openWithContext: (input: {
    readonly prompt: string;
    readonly context?: Record<string, unknown> | undefined;
  }) => Promise<void>;
  readonly listModels?: () => Promise<ReadonlyArray<SandboxAgentModelOption>>;
  readonly sendMessage?: (input: {
    readonly environmentId?: string | undefined;
    readonly threadId?: string | undefined;
    readonly title?: string | undefined;
    readonly prompt: string;
    readonly modelSelection?: { readonly instanceId: string; readonly model: string } | undefined;
    readonly context?: Record<string, unknown> | undefined;
    readonly hideFromSidebar?: boolean | undefined;
  }) => Promise<{ readonly environmentId: string; readonly threadId: string }>;
  readonly subscribeThread?: (
    input: { readonly environmentId?: string | undefined; readonly threadId: string },
    listener: (snapshot: SandboxAgentThreadSnapshot) => void,
  ) => () => void;
  readonly interruptThread?: (input: {
    readonly environmentId?: string | undefined;
    readonly threadId: string;
  }) => Promise<void>;
  readonly openThread?: (input: {
    readonly environmentId?: string | undefined;
    readonly threadId: string;
  }) => void;
  readonly registerContextProvider: (
    provider: () => Record<string, unknown> | Promise<Record<string, unknown>>,
  ) => () => void;
}

export interface ExtensionMentionItem {
  readonly path: string;
  readonly label?: string | undefined;
  readonly kind?: "file" | "directory" | "asset" | undefined;
}

export interface ExtensionMentionSource {
  readonly extensionId: string;
  readonly id: string;
  readonly fetchItems: (input: {
    readonly environmentId: string;
    readonly workspaceRoot: string | null;
    readonly query: string | null;
    readonly signal?: AbortSignal | undefined;
  }) => Promise<ReadonlyArray<ExtensionMentionItem>>;
}

export type ExtensionArtifactTarget = "image" | "html-render";

export interface ExtensionArtifactContext {
  readonly target: ExtensionArtifactTarget;
  readonly environmentId: string | null;
  readonly workspaceRoot: string | null;
  readonly title: string;
  readonly filePath?: string | undefined;
  readonly htmlSourcePath?: string | undefined;
  readonly readDataUrl?: (() => Promise<string>) | undefined;
  readonly readHtml?: (() => Promise<string | null>) | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

export interface ExtensionArtifactAction {
  readonly extensionId: string;
  readonly id: string;
  readonly targets: ReadonlyArray<ExtensionArtifactTarget>;
  readonly label: string;
  readonly run: (artifact: ExtensionArtifactContext) => Promise<void> | void;
}

export interface ExtensionPreviewToolbarAction {
  readonly extensionId: string;
  readonly id: string;
  readonly label: string;
  readonly run: (ctx: {
    readonly tabId: string | null;
    readonly url: string | null;
  }) => Promise<void> | void;
}

export interface ExtensionWorkspaceScope {
  readonly environmentId: string | null;
  readonly projectId: string | null;
  readonly threadId: string | null;
  readonly workspaceRoot: string | null;
}

export interface SandboxExtensionHttp {
  readonly fetch: (subPath: string, init?: RequestInit) => Promise<Response>;
  readonly subscribeSse: (
    subPath: string,
    query: Record<string, string>,
    onEvent: (event: string, data: unknown) => void,
  ) => () => void;
}

export interface SandboxExtensionWorkspace {
  readonly requestMode: (mode: WorkspaceModeId, handoffPayload?: unknown) => void;
  readonly consumeHandoff: <T = unknown>(mode: WorkspaceModeId) => T | undefined;
  readonly getActiveScope: () => ExtensionWorkspaceScope;
  readonly subscribeScope: (listener: (scope: ExtensionWorkspaceScope) => void) => () => void;
}

export interface SandboxExtensionPreview {
  readonly Surface: typeof ExtensionPreviewSurface;
}

export interface SandboxExtensionUi {
  readonly Button: typeof Button;
  readonly cn: typeof cn;
}

export interface ExtensionAppActionContext {
  readonly signal: AbortSignal;
}

export interface ExtensionAppAction {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema?: Record<string, unknown> | undefined;
  readonly readOnly?: boolean | undefined;
  readonly confirm?: boolean | string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly run: (input: unknown, context: ExtensionAppActionContext) => unknown | Promise<unknown>;
}

export interface RegisteredAppAction extends ExtensionAppAction {
  readonly extensionId: string;
  readonly qualifiedId: string;
}

export type AppActionInvocationResult =
  | { readonly ok: true; readonly result: unknown; readonly durationMs: number }
  | { readonly ok: false; readonly error: string; readonly durationMs: number };

export interface ExtensionSidebarItem {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly updatedAt?: string | undefined;
  readonly projectKey?: string | undefined;
  readonly status?: string | undefined;
  readonly icon?: string | undefined;
}

export interface ExtensionSidebarProvider {
  readonly extensionId: string;
  readonly workspaceModeId?: string | undefined;
  readonly createLabel?: string | undefined;
  readonly listRecent: () =>
    | ReadonlyArray<ExtensionSidebarItem>
    | Promise<ReadonlyArray<ExtensionSidebarItem>>;
  readonly openItem: (itemId: string) => void | Promise<void>;
  readonly createItem?: (() => void | Promise<void>) | undefined;
  readonly subscribe?: ((listener: () => void) => () => void) | undefined;
}

export interface HostAppStateSnapshot {
  readonly appId: string;
  readonly activeItemId?: string | null | undefined;
  readonly activeTitle?: string | undefined;
  readonly activeContent?: string | undefined;
  readonly wordCount?: number | undefined;
  readonly metadata?: Record<string, unknown> | undefined;
  readonly updatedAt: number;
}

export type HostAppCommandHandler = (
  command: string,
  payload?: unknown,
) => unknown | Promise<unknown>;

export interface SandboxExtensionHostApp {
  readonly publishState: (patch: Omit<HostAppStateSnapshot, "appId" | "updatedAt">) => void;
  readonly getState: (targetAppId: string) => HostAppStateSnapshot | undefined;
  readonly subscribeState: (
    targetAppId: string,
    listener: (snapshot: HostAppStateSnapshot | undefined) => void,
  ) => () => void;
  readonly registerCommandHandler: (handler: HostAppCommandHandler) => () => void;
  readonly sendCommand: (
    targetAppId: string,
    command: string,
    payload?: unknown,
  ) => Promise<unknown>;
  readonly getActiveAppId: () => string | null;
  readonly subscribeActiveApp: (listener: (appId: string | null) => void) => () => void;
}

export interface SandboxExtensionActions {
  readonly register: (action: ExtensionAppAction) => () => void;
}

export interface AppCustomizationSession {
  readonly extensionId: string;
  readonly appLabel: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly request: string;
  readonly startedAt: number;
  readonly panelOpen: boolean;
  readonly dismissedOverlay: boolean;
}

export interface SandboxExtensionSdk {
  readonly extensionId: string;
  readonly React: typeof React;
  readonly ui: SandboxExtensionUi;
  readonly preview: SandboxExtensionPreview;
  readonly registerSlot: (entry: Omit<LoadedSlotEntry, "extensionId">) => () => void;
  readonly registerHostHook: (
    hookId: string,
    run: (...args: ReadonlyArray<unknown>) => unknown,
  ) => () => void;
  readonly registerMentionSource: (
    source: Omit<ExtensionMentionSource, "extensionId">,
  ) => () => void;
  readonly registerArtifactAction: (
    action: Omit<ExtensionArtifactAction, "extensionId">,
  ) => () => void;
  readonly registerPreviewToolbarAction: (
    action: Omit<ExtensionPreviewToolbarAction, "extensionId">,
  ) => () => void;
  readonly registerSidebarProvider?: (
    provider: Omit<ExtensionSidebarProvider, "extensionId">,
  ) => () => void;
  readonly getWorkspaceMode: () => WorkspaceModeId;
  readonly setWorkspaceMode: (mode: WorkspaceModeId) => void;
  readonly subscribeWorkspaceMode: (listener: () => void) => () => void;
  readonly fetchExtensionApi: (pathname: string, init?: RequestInit) => Promise<Response>;
  readonly http: SandboxExtensionHttp;
  readonly workspace: SandboxExtensionWorkspace;
  readonly navigate: (to: string) => void;
  readonly notify: (toast: {
    readonly type?: "info" | "success" | "warning" | "error";
    readonly title: string;
    readonly description?: string;
  }) => void;
  readonly storage: SandboxExtensionStorage;
  readonly agent: SandboxExtensionAgentBridge;
  readonly hostApp?: SandboxExtensionHostApp | undefined;
  readonly actions?: SandboxExtensionActions | undefined;
}

export interface SandboxExtensionModule {
  readonly id?: string;
  activate(sdk: SandboxExtensionSdk): void | (() => void) | Promise<void | (() => void)>;
}

export interface ExtensionRuntimeBridge {
  readonly React: typeof React;
  readonly ReactDOM: typeof ReactDOM;
  readonly jsxRuntime: typeof ReactJSXRuntime;
  readonly LucideReact: typeof LucideReact;
  readonly registerInlineModule?: (moduleKey: string, mod: SandboxExtensionModule) => void;
}

const RUNTIME_GLOBAL_KEY = "__SANDBOX_EXTENSION_RUNTIME__";
const WORKSPACE_MODE_STORAGE_KEY = "sandbox:workspace-mode:v1";

function readInitialWorkspaceMode(): WorkspaceModeId {
  try {
    const raw = globalThis.localStorage?.getItem(WORKSPACE_MODE_STORAGE_KEY);
    if (raw && raw.trim().length > 0) {
      return raw.trim();
    }
  } catch {
    // Ignore storage access failures
  }
  return "code";
}

function persistWorkspaceMode(mode: WorkspaceModeId): void {
  try {
    globalThis.localStorage?.setItem(WORKSPACE_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage access failures
  }
}

interface RegistryState {
  workspaceMode: WorkspaceModeId;
  installed: ReadonlyArray<InstalledExtension>;
  activationErrors: Record<string, string>;
  slots: ReadonlyArray<LoadedSlotEntry>;
  hooks: ReadonlyArray<HostActionHook>;
  mentionSources: ReadonlyArray<ExtensionMentionSource>;
  artifactActions: ReadonlyArray<ExtensionArtifactAction>;
  previewToolbarActions: ReadonlyArray<ExtensionPreviewToolbarAction>;
  sidebarProviders: ReadonlyArray<ExtensionSidebarProvider>;
  appActions: ReadonlyArray<RegisteredAppAction>;
}

let state: RegistryState = {
  workspaceMode: readInitialWorkspaceMode(),
  installed: [],
  activationErrors: {},
  slots: [],
  hooks: [],
  mentionSources: [],
  artifactActions: [],
  previewToolbarActions: [],
  sidebarProviders: [],
  appActions: [],
};

let activeScope: ExtensionWorkspaceScope = {
  environmentId: null,
  projectId: null,
  threadId: null,
  workspaceRoot: null,
};

const listeners = new Set<() => void>();
const modeListeners = new Set<() => void>();
const slotListeners = new Set<() => void>();
const scopeListeners = new Set<(scope: ExtensionWorkspaceScope) => void>();
const customizationListeners = new Set<() => void>();
let activeCustomizations: ReadonlyMap<string, AppCustomizationSession> = new Map();
const modeHandoffs = new Map<WorkspaceModeId, unknown>();
let cachedSlotsRef: ReadonlyArray<LoadedSlotEntry> = state.slots;
const slotQueryCache = new Map<string, ReadonlyArray<LoadedSlotEntry>>();
const inlineModuleResolvers = new Map<string, (mod: SandboxExtensionModule) => void>();
const contextProviders = new Map<
  string,
  () => Record<string, unknown> | Promise<Record<string, unknown>>
>();
const activeSseControllers = new Map<string, Set<AbortController>>();

let hostFetchImpl: ((pathname: string, init?: RequestInit) => Promise<Response>) | null = null;
let hostNavigateImpl: ((to: string) => void) | null = null;
let hostNotifyImpl:
  | ((toast: {
      readonly type?: "info" | "success" | "warning" | "error";
      readonly title: string;
      readonly description?: string;
    }) => void)
  | null = null;
let hostStorageGetImpl:
  | ((extensionId: string, key?: string) => Promise<Record<string, unknown>>)
  | null = null;
let hostStorageSetImpl:
  | ((extensionId: string, key: string, value: unknown) => Promise<Record<string, unknown>>)
  | null = null;
let hostOpenAgentImpl:
  | ((input: {
      readonly extensionId: string;
      readonly prompt: string;
      readonly context?: Record<string, unknown> | undefined;
    }) => Promise<void>)
  | null = null;
let hostListAgentModelsImpl: (() => Promise<ReadonlyArray<SandboxAgentModelOption>>) | null = null;
let hostSendAgentMessageImpl:
  | ((input: {
      readonly extensionId: string;
      readonly environmentId?: string | undefined;
      readonly threadId?: string | undefined;
      readonly title?: string | undefined;
      readonly prompt: string;
      readonly modelSelection?: { readonly instanceId: string; readonly model: string } | undefined;
      readonly context?: Record<string, unknown> | undefined;
      readonly hideFromSidebar?: boolean | undefined;
    }) => Promise<{ readonly environmentId: string; readonly threadId: string }>)
  | null = null;
let hostSubscribeAgentThreadImpl:
  | ((
      input: { readonly environmentId?: string | undefined; readonly threadId: string },
      listener: (snapshot: SandboxAgentThreadSnapshot) => void,
    ) => () => void)
  | null = null;
let hostInterruptAgentThreadImpl:
  | ((input: {
      readonly environmentId?: string | undefined;
      readonly threadId: string;
    }) => Promise<void>)
  | null = null;
let hostOpenAgentThreadImpl:
  | ((input: { readonly environmentId?: string | undefined; readonly threadId: string }) => void)
  | null = null;
let hostRollbackExtensionImpl: ((extensionId: string) => Promise<void>) | null = null;

const HIDDEN_APP_THREADS_STORAGE_KEY = "t3.sandbox.hiddenAppThreads";
const EMPTY_HIDDEN_APP_THREAD_KEYS: ReadonlySet<string> = new Set();
const hiddenAppThreadListeners = new Set<() => void>();
let hiddenAppThreadKeysSnapshot: ReadonlySet<string> | null = null;

function readHiddenAppThreadKeys(): ReadonlySet<string> {
  if (hiddenAppThreadKeysSnapshot !== null) {
    return hiddenAppThreadKeysSnapshot;
  }
  if (typeof window === "undefined") {
    hiddenAppThreadKeysSnapshot = EMPTY_HIDDEN_APP_THREAD_KEYS;
    return hiddenAppThreadKeysSnapshot;
  }
  try {
    const raw = window.localStorage.getItem(HIDDEN_APP_THREADS_STORAGE_KEY);
    if (!raw) {
      hiddenAppThreadKeysSnapshot = EMPTY_HIDDEN_APP_THREAD_KEYS;
      return hiddenAppThreadKeysSnapshot;
    }
    const parsed = JSON.parse(raw);
    hiddenAppThreadKeysSnapshot = Array.isArray(parsed)
      ? new Set(parsed.filter((item): item is string => typeof item === "string"))
      : EMPTY_HIDDEN_APP_THREAD_KEYS;
  } catch {
    hiddenAppThreadKeysSnapshot = EMPTY_HIDDEN_APP_THREAD_KEYS;
  }
  return hiddenAppThreadKeysSnapshot;
}

function persistHiddenAppThreadKeys(next: ReadonlySet<string>): void {
  hiddenAppThreadKeysSnapshot = next.size === 0 ? EMPTY_HIDDEN_APP_THREAD_KEYS : next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(HIDDEN_APP_THREADS_STORAGE_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // Ignore storage quota or private-mode failures.
    }
  }
  for (const listener of hiddenAppThreadListeners) {
    listener();
  }
}

export function hideAppThreadInSidebar(environmentId: string, threadId: string): void {
  const key = scopedThreadKey(scopeThreadRef(environmentId as EnvironmentId, threadId as ThreadId));
  const current = readHiddenAppThreadKeys();
  if (current.has(key)) return;
  const next = new Set(current);
  next.add(key);
  persistHiddenAppThreadKeys(next);
}

export function unhideAppThreadInSidebar(environmentId: string, threadId: string): void {
  const key = scopedThreadKey(scopeThreadRef(environmentId as EnvironmentId, threadId as ThreadId));
  const current = readHiddenAppThreadKeys();
  if (!current.has(key)) return;
  const next = new Set(current);
  next.delete(key);
  persistHiddenAppThreadKeys(next);
}

export function useHiddenAppThreadKeys(): ReadonlySet<string> {
  return useSyncExternalStore(
    (listener) => {
      hiddenAppThreadListeners.add(listener);
      return () => {
        hiddenAppThreadListeners.delete(listener);
      };
    },
    readHiddenAppThreadKeys,
    () => EMPTY_HIDDEN_APP_THREAD_KEYS,
  );
}

export function stripSandboxContextTrailer(text: string): string {
  return text
    .replace(/\n*<sandbox_app_context\b[^>]*>[\s\S]*?<\/sandbox_app_context>\s*$/i, "")
    .replace(/\n*\[Active Sandbox App Context \([^)]+\)\]\n[\s\S]*$/, "")
    .replace(/\n*\[Active Sandbox App: [^\]]+\]\s*$/, "")
    .trim();
}
let hostCustomizeExtensionImpl:
  | ((input: {
      readonly extensionId: string;
      readonly appLabel: string;
      readonly request: string;
      readonly prompt: string;
      readonly modelSelection?: { readonly instanceId: string; readonly model: string } | undefined;
      readonly context?: Record<string, unknown> | undefined;
    }) => Promise<void>)
  | null = null;

function notifyAll() {
  for (const listener of listeners) {
    listener();
  }
}

function notifyModeListeners() {
  for (const listener of modeListeners) {
    listener();
  }
}

function notifySlotListeners() {
  for (const listener of slotListeners) {
    listener();
  }
}

export function configureExtensionHostCallbacks(callbacks: {
  readonly fetchExtensionApi: (pathname: string, init?: RequestInit) => Promise<Response>;
  readonly navigate: (to: string) => void;
  readonly notify: (toast: {
    readonly type?: "info" | "success" | "warning" | "error";
    readonly title: string;
    readonly description?: string;
  }) => void;
  readonly storageGet?: (extensionId: string, key?: string) => Promise<Record<string, unknown>>;
  readonly storageSet?: (
    extensionId: string,
    key: string,
    value: unknown,
  ) => Promise<Record<string, unknown>>;
  readonly openAgentWithContext?: (input: {
    readonly extensionId: string;
    readonly prompt: string;
    readonly context?: Record<string, unknown> | undefined;
  }) => Promise<void>;
  readonly listAgentModels?: () => Promise<ReadonlyArray<SandboxAgentModelOption>>;
  readonly sendAgentMessageInPlace?: (input: {
    readonly extensionId: string;
    readonly environmentId?: string | undefined;
    readonly threadId?: string | undefined;
    readonly title?: string | undefined;
    readonly prompt: string;
    readonly modelSelection?: { readonly instanceId: string; readonly model: string } | undefined;
    readonly context?: Record<string, unknown> | undefined;
    readonly hideFromSidebar?: boolean | undefined;
  }) => Promise<{ readonly environmentId: string; readonly threadId: string }>;
  readonly subscribeAgentThread?: (
    input: { readonly environmentId?: string | undefined; readonly threadId: string },
    listener: (snapshot: SandboxAgentThreadSnapshot) => void,
  ) => () => void;
  readonly interruptAgentThread?: (input: {
    readonly environmentId?: string | undefined;
    readonly threadId: string;
  }) => Promise<void>;
  readonly openAgentThread?: (input: {
    readonly environmentId?: string | undefined;
    readonly threadId: string;
  }) => void;
  readonly rollbackExtension?: (extensionId: string) => Promise<void>;
  readonly customizeExtensionInPlace?: (input: {
    readonly extensionId: string;
    readonly appLabel: string;
    readonly request: string;
    readonly prompt: string;
    readonly modelSelection?: { readonly instanceId: string; readonly model: string } | undefined;
    readonly context?: Record<string, unknown> | undefined;
  }) => Promise<void>;
}) {
  hostFetchImpl = callbacks.fetchExtensionApi;
  hostNavigateImpl = callbacks.navigate;
  hostNotifyImpl = callbacks.notify;
  hostStorageGetImpl = callbacks.storageGet ?? null;
  hostStorageSetImpl = callbacks.storageSet ?? null;
  hostOpenAgentImpl = callbacks.openAgentWithContext ?? null;
  hostListAgentModelsImpl = callbacks.listAgentModels ?? null;
  hostSendAgentMessageImpl = callbacks.sendAgentMessageInPlace ?? null;
  hostSubscribeAgentThreadImpl = callbacks.subscribeAgentThread ?? null;
  hostInterruptAgentThreadImpl = callbacks.interruptAgentThread ?? null;
  hostOpenAgentThreadImpl = callbacks.openAgentThread ?? null;
  hostRollbackExtensionImpl = callbacks.rollbackExtension ?? null;
  hostCustomizeExtensionImpl = callbacks.customizeExtensionInPlace ?? null;
}

export async function readExtensionAgentContext(
  extensionId: string,
): Promise<Record<string, unknown> | undefined> {
  const provider = contextProviders.get(extensionId);
  if (!provider) return undefined;
  return await provider();
}

export async function rollbackExtensionFromHost(extensionId: string): Promise<void> {
  if (!hostRollbackExtensionImpl) {
    throw new Error("Extension rollback host callback is not configured.");
  }
  await hostRollbackExtensionImpl(extensionId);
}

export async function openExtensionAgentFromHost(input: {
  readonly extensionId: string;
  readonly prompt: string;
  readonly context?: Record<string, unknown>;
}): Promise<void> {
  if (!hostOpenAgentImpl) {
    throw new Error("Extension agent host callback is not configured.");
  }
  const liveContext = await readExtensionAgentContext(input.extensionId).catch(() => undefined);
  await hostOpenAgentImpl({
    extensionId: input.extensionId,
    prompt: input.prompt,
    context: liveContext || input.context ? { ...liveContext, ...input.context } : undefined,
  });
}

export async function customizeExtensionFromHost(input: {
  readonly extensionId: string;
  readonly appLabel: string;
  readonly request: string;
  readonly prompt: string;
  readonly modelSelection?: { readonly instanceId: string; readonly model: string } | undefined;
  readonly context?: Record<string, unknown>;
}): Promise<void> {
  if (!hostCustomizeExtensionImpl) {
    return openExtensionAgentFromHost({
      extensionId: input.extensionId,
      prompt: input.prompt,
      ...(input.context ? { context: input.context } : {}),
    });
  }
  const liveContext = await readExtensionAgentContext(input.extensionId).catch(() => undefined);
  await hostCustomizeExtensionImpl({
    extensionId: input.extensionId,
    appLabel: input.appLabel,
    request: input.request,
    prompt: input.prompt,
    context: liveContext || input.context ? { ...liveContext, ...input.context } : undefined,
  });
}

function notifyCustomizationListeners() {
  for (const listener of customizationListeners) {
    listener();
  }
}

export function getAppCustomization(extensionId: string): AppCustomizationSession | null {
  return activeCustomizations.get(extensionId) ?? null;
}

export function setAppCustomizationSession(session: AppCustomizationSession): void {
  const next = new Map(activeCustomizations);
  next.set(session.extensionId, session);
  activeCustomizations = next;
  notifyCustomizationListeners();
}

export function listAgentModelsFromHost(): Promise<ReadonlyArray<SandboxAgentModelOption>> {
  if (!hostListAgentModelsImpl) return Promise.resolve([]);
  return hostListAgentModelsImpl();
}

export interface AppSideChatThreadRecord {
  readonly extensionId: string;
  readonly environmentId: string;
  readonly threadId: string;
  readonly title: string;
  readonly updatedAt: number;
}

const APP_SIDE_CHAT_HISTORY_STORAGE_KEY = "t3.sandbox.appSideChatHistory.v1";
const EMPTY_APP_SIDE_CHAT_HISTORY: ReadonlyArray<AppSideChatThreadRecord> = [];
const EMPTY_APP_SIDE_CHAT_HISTORY_MAP: Readonly<
  Record<string, ReadonlyArray<AppSideChatThreadRecord>>
> = {};
const appSideChatHistoryListeners = new Set<() => void>();
let appSideChatHistorySnapshot: Readonly<
  Record<string, ReadonlyArray<AppSideChatThreadRecord>>
> | null = null;

function readAppSideChatHistoryMap(): Readonly<
  Record<string, ReadonlyArray<AppSideChatThreadRecord>>
> {
  if (appSideChatHistorySnapshot !== null) {
    return appSideChatHistorySnapshot;
  }
  if (typeof window === "undefined") {
    appSideChatHistorySnapshot = {};
    return appSideChatHistorySnapshot;
  }
  try {
    const raw = window.localStorage.getItem(APP_SIDE_CHAT_HISTORY_STORAGE_KEY);
    if (!raw) {
      appSideChatHistorySnapshot = {};
      return appSideChatHistorySnapshot;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      appSideChatHistorySnapshot = {};
      return appSideChatHistorySnapshot;
    }
    const result: Record<string, ReadonlyArray<AppSideChatThreadRecord>> = {};
    for (const [extId, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      const valid = list.filter(
        (item): item is AppSideChatThreadRecord =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as AppSideChatThreadRecord).extensionId === "string" &&
          typeof (item as AppSideChatThreadRecord).environmentId === "string" &&
          typeof (item as AppSideChatThreadRecord).threadId === "string" &&
          typeof (item as AppSideChatThreadRecord).title === "string" &&
          typeof (item as AppSideChatThreadRecord).updatedAt === "number",
      );
      if (valid.length > 0) {
        result[extId] = valid;
      }
    }
    appSideChatHistorySnapshot = result;
  } catch {
    appSideChatHistorySnapshot = {};
  }
  return appSideChatHistorySnapshot;
}

function persistAppSideChatHistoryMap(
  next: Readonly<Record<string, ReadonlyArray<AppSideChatThreadRecord>>>,
): void {
  appSideChatHistorySnapshot = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(APP_SIDE_CHAT_HISTORY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or private-mode failures.
    }
  }
  for (const listener of appSideChatHistoryListeners) {
    listener();
  }
}

export function recordAppSideChatThread(record: AppSideChatThreadRecord): void {
  const map = readAppSideChatHistoryMap();
  const existing = map[record.extensionId] ?? [];
  const filtered = existing.filter(
    (entry) =>
      !(entry.environmentId === record.environmentId && entry.threadId === record.threadId),
  );
  const nextList = [record, ...filtered].slice(0, 25);
  persistAppSideChatHistoryMap({
    ...map,
    [record.extensionId]: nextList,
  });
}

export function useAppSideChatHistory(
  extensionId: string | undefined,
): ReadonlyArray<AppSideChatThreadRecord> {
  const map = useSyncExternalStore(
    (listener) => {
      appSideChatHistoryListeners.add(listener);
      return () => {
        appSideChatHistoryListeners.delete(listener);
      };
    },
    readAppSideChatHistoryMap,
    () => EMPTY_APP_SIDE_CHAT_HISTORY_MAP,
  );
  if (!extensionId) return EMPTY_APP_SIDE_CHAT_HISTORY;
  return map[extensionId] ?? EMPTY_APP_SIDE_CHAT_HISTORY;
}

export function selectAppSideChatThread(
  extensionId: string,
  appLabel: string,
  record: AppSideChatThreadRecord,
): void {
  const next = new Map(activeCustomizations);
  next.set(extensionId, {
    extensionId,
    appLabel,
    environmentId: record.environmentId,
    threadId: record.threadId,
    request: record.title,
    startedAt: record.updatedAt,
    panelOpen: true,
    dismissedOverlay: true,
  });
  activeCustomizations = next;
  notifyCustomizationListeners();
}

export function startNewAppSideChat(extensionId: string, appLabel: string): void {
  const next = new Map(activeCustomizations);
  next.set(extensionId, {
    extensionId,
    appLabel,
    environmentId: "",
    threadId: "",
    request: "",
    startedAt: Date.now(),
    panelOpen: true,
    dismissedOverlay: true,
  });
  activeCustomizations = next;
  notifyCustomizationListeners();
}

export function openAppSideChat(extensionId: string, appLabel: string): void {
  const existing = activeCustomizations.get(extensionId);
  const next = new Map(activeCustomizations);
  if (existing) {
    next.set(extensionId, { ...existing, appLabel, panelOpen: true, dismissedOverlay: true });
  } else {
    const latest = readAppSideChatHistoryMap()[extensionId]?.[0];
    next.set(extensionId, {
      extensionId,
      appLabel,
      environmentId: latest?.environmentId ?? "",
      threadId: latest?.threadId ?? "",
      request: latest?.title ?? "",
      startedAt: latest?.updatedAt ?? Date.now(),
      panelOpen: true,
      dismissedOverlay: true,
    });
  }
  activeCustomizations = next;
  notifyCustomizationListeners();
}

export function setAppCustomizationPanelOpen(extensionId: string, panelOpen: boolean): void {
  const existing = activeCustomizations.get(extensionId);
  if (!existing || existing.panelOpen === panelOpen) return;
  const next = new Map(activeCustomizations);
  next.set(extensionId, { ...existing, panelOpen });
  activeCustomizations = next;
  notifyCustomizationListeners();
}

export function dismissAppCustomizationOverlay(extensionId: string): void {
  const existing = activeCustomizations.get(extensionId);
  if (!existing || existing.dismissedOverlay) return;
  const next = new Map(activeCustomizations);
  next.set(extensionId, { ...existing, dismissedOverlay: true });
  activeCustomizations = next;
  notifyCustomizationListeners();
}

export function clearAppCustomization(extensionId: string): void {
  if (!activeCustomizations.has(extensionId)) return;
  const next = new Map(activeCustomizations);
  next.delete(extensionId);
  activeCustomizations = next;
  notifyCustomizationListeners();
}

export function subscribeAppCustomizations(listener: () => void): () => void {
  customizationListeners.add(listener);
  return () => {
    customizationListeners.delete(listener);
  };
}

export function useAppCustomization(
  extensionId: string | undefined,
): AppCustomizationSession | null {
  const all = useSyncExternalStore(
    subscribeAppCustomizations,
    () => activeCustomizations,
    () => activeCustomizations,
  );
  if (!extensionId) return null;
  return all.get(extensionId) ?? null;
}

export function openStandaloneAppWindow(extensionId: string, title?: string): void {
  if (typeof window !== "undefined" && window.desktopBridge) {
    void import("./appPopoutStore")
      .then(({ appPopoutsSupported, openAppPopout }) => {
        if (appPopoutsSupported) {
          return openAppPopout(extensionId, title);
        }
        return false;
      })
      .catch(() => undefined);
    return;
  }
  window.open(
    `/?app=${encodeURIComponent(extensionId)}&standalone=1`,
    "_blank",
    "noopener,noreferrer",
  );
}

export function installExtensionRuntimeGlobal(): ExtensionRuntimeBridge {
  const globalTarget = globalThis as Record<string, unknown>;
  const existing = globalTarget[RUNTIME_GLOBAL_KEY] as ExtensionRuntimeBridge | undefined;
  if (existing) return existing;

  const bridge: ExtensionRuntimeBridge = {
    React,
    ReactDOM,
    jsxRuntime: ReactJSXRuntime,
    LucideReact,
    registerInlineModule: (moduleKey, mod) => {
      const resolver = inlineModuleResolvers.get(moduleKey);
      if (resolver) {
        inlineModuleResolvers.delete(moduleKey);
        resolver(mod);
      }
    },
  };
  globalTarget[RUNTIME_GLOBAL_KEY] = bridge;
  return bridge;
}

export function registerPendingInlineModule(
  moduleKey: string,
  resolve: (mod: SandboxExtensionModule) => void,
) {
  inlineModuleResolvers.set(moduleKey, resolve);
}

export function clearPendingInlineModule(moduleKey: string) {
  inlineModuleResolvers.delete(moduleKey);
}

export function setExtensionActivationError(extensionId: string, error: string | null): void {
  const existing = state.activationErrors[extensionId];
  if (error === null) {
    if (existing === undefined) return;
    const next = { ...state.activationErrors };
    delete next[extensionId];
    state = { ...state, activationErrors: next };
    notifyAll();
    return;
  }
  if (existing === error) return;
  state = {
    ...state,
    activationErrors: { ...state.activationErrors, [extensionId]: error },
  };
  notifyAll();
}

export function setInstalledExtensionsSnapshot(installed: ReadonlyArray<InstalledExtension>) {
  const installedIds = new Set(
    installed.filter((ext) => ext.enabled).map((ext) => ext.manifest.id),
  );
  const nextErrors: Record<string, string> = {};
  for (const [id, msg] of Object.entries(state.activationErrors)) {
    if (installedIds.has(id)) nextErrors[id] = msg;
  }
  state = { ...state, installed, activationErrors: nextErrors };
  if (
    state.workspaceMode !== "code" &&
    !installed.some(
      (ext) =>
        ext.enabled &&
        ext.manifest.slots.some(
          (slot) => slot.kind === "workspace-mode" && slot.id === state.workspaceMode,
        ),
    )
  ) {
    state = { ...state, workspaceMode: "code" };
    persistWorkspaceMode("code");
    notifyModeListeners();
  }
  notifyAll();
}

export function registerExtensionSlot(
  extensionId: string,
  entry: Omit<LoadedSlotEntry, "extensionId">,
): () => void {
  const nextEntry: LoadedSlotEntry = { ...entry, extensionId };
  state = {
    ...state,
    slots: [
      ...state.slots.filter(
        (s) => !(s.extensionId === extensionId && s.kind === entry.kind && s.id === entry.id),
      ),
      nextEntry,
    ],
  };
  notifySlotListeners();
  notifyAll();
  return () => {
    const filtered = state.slots.filter((s) => s !== nextEntry);
    if (filtered.length !== state.slots.length) {
      state = { ...state, slots: filtered };
      notifySlotListeners();
      notifyAll();
    }
  };
}

export function unregisterExtensionContributions(extensionId: string) {
  contextProviders.delete(extensionId);
  clearHostAppState(extensionId);
  const sseControllers = activeSseControllers.get(extensionId);
  if (sseControllers) {
    activeSseControllers.delete(extensionId);
    for (const controller of sseControllers) {
      controller.abort();
    }
  }
  if (typeof window !== "undefined") {
    void import("./appPopoutStore")
      .then(({ closeAppPopout }) => {
        closeAppPopout(extensionId);
      })
      .catch(() => undefined);
  }
  const nextSlots = state.slots.filter((s) => s.extensionId !== extensionId);
  const nextHooks = state.hooks.filter((h) => h.extensionId !== extensionId);
  const nextMentions = state.mentionSources.filter((m) => m.extensionId !== extensionId);
  const nextArtifacts = state.artifactActions.filter((a) => a.extensionId !== extensionId);
  const nextPreviewActions = state.previewToolbarActions.filter(
    (p) => p.extensionId !== extensionId,
  );
  const nextSidebarProviders = state.sidebarProviders.filter((p) => p.extensionId !== extensionId);
  const nextAppActions = state.appActions.filter((a) => a.extensionId !== extensionId);
  const activeModeBelongsToRemoved = state.slots.some(
    (s) =>
      s.extensionId === extensionId && s.kind === "workspace-mode" && s.id === state.workspaceMode,
  );
  if (
    nextSlots.length === state.slots.length &&
    nextHooks.length === state.hooks.length &&
    nextMentions.length === state.mentionSources.length &&
    nextArtifacts.length === state.artifactActions.length &&
    nextPreviewActions.length === state.previewToolbarActions.length &&
    nextSidebarProviders.length === state.sidebarProviders.length &&
    nextAppActions.length === state.appActions.length &&
    !activeModeBelongsToRemoved
  ) {
    return;
  }
  const slotsChanged = nextSlots.length !== state.slots.length;
  state = {
    ...state,
    slots: nextSlots,
    hooks: nextHooks,
    mentionSources: nextMentions,
    artifactActions: nextArtifacts,
    previewToolbarActions: nextPreviewActions,
    sidebarProviders: nextSidebarProviders,
    appActions: nextAppActions,
    workspaceMode: activeModeBelongsToRemoved ? "code" : state.workspaceMode,
  };
  if (slotsChanged) {
    notifySlotListeners();
  }
  if (activeModeBelongsToRemoved) {
    persistWorkspaceMode("code");
    notifyModeListeners();
  }
  notifyAll();
}

export function registerExtensionSidebarProvider(
  extensionId: string,
  provider: Omit<ExtensionSidebarProvider, "extensionId">,
): () => void {
  const entry: ExtensionSidebarProvider = { ...provider, extensionId };
  state = {
    ...state,
    sidebarProviders: [
      ...state.sidebarProviders.filter(
        (existing) =>
          !(
            existing.extensionId === extensionId &&
            existing.workspaceModeId === provider.workspaceModeId
          ),
      ),
      entry,
    ],
  };
  notifyAll();
  return () => {
    const filtered = state.sidebarProviders.filter((existing) => existing !== entry);
    if (filtered.length !== state.sidebarProviders.length) {
      state = { ...state, sidebarProviders: filtered };
      notifyAll();
    }
  };
}

const FALLBACK_LIST_ACTION_IDS = new Set(["list-entries", "list-artboards", "list-items"]);
const fallbackSidebarProviders = new Map<string, ExtensionSidebarProvider>();

function extractSidebarItemsFromActionResult(result: unknown): ReadonlyArray<ExtensionSidebarItem> {
  if (!result || typeof result !== "object") return [];
  const record = result as Record<string, unknown>;
  const rawList = Array.isArray(record.entries)
    ? record.entries
    : Array.isArray(record.artboards)
      ? record.artboards
      : Array.isArray(record.items)
        ? record.items
        : Array.isArray(result)
          ? result
          : [];
  const items: Array<ExtensionSidebarItem> = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const id = typeof entry.id === "string" && entry.id.trim() ? entry.id : null;
    if (!id) continue;
    const title =
      (typeof entry.title === "string" && entry.title.trim()) ||
      (typeof entry.name === "string" && entry.name.trim()) ||
      (typeof entry.content === "string" && entry.content.trim().slice(0, 50)) ||
      id;
    items.push({
      id,
      title,
      ...(typeof entry.updatedAt === "string" ? { updatedAt: entry.updatedAt } : {}),
    });
  }
  return items;
}

function getFallbackSidebarProvider(
  extensionId: string,
  workspaceModeId?: string,
): ExtensionSidebarProvider | undefined {
  const listAction = state.appActions.find(
    (action) => action.extensionId === extensionId && FALLBACK_LIST_ACTION_IDS.has(action.id),
  );
  if (!listAction) return undefined;
  const cacheKey = `${extensionId}:${workspaceModeId ?? ""}:${listAction.id}`;
  const cached = fallbackSidebarProviders.get(cacheKey);
  if (cached) return cached;
  const synthesized: ExtensionSidebarProvider = {
    extensionId,
    workspaceModeId,
    listRecent: async () => {
      const invoked = await invokeAppAction(listAction.qualifiedId, {}).catch(() => null);
      if (!invoked || !invoked.ok) return [];
      return extractSidebarItemsFromActionResult(invoked.result);
    },
    openItem: async (itemId) => {
      if (workspaceModeId) {
        setWorkspaceMode(workspaceModeId);
      }
      const openAction = state.appActions.find(
        (action) =>
          action.extensionId === extensionId &&
          (action.id === "select-entry" ||
            action.id === "open-entry" ||
            action.id === "select_entry" ||
            action.id === "open_entry" ||
            action.id === "open-item" ||
            action.id === "open_item"),
      );
      if (openAction) {
        await invokeAppAction(openAction.qualifiedId, { id: itemId, entryId: itemId }).catch(
          () => undefined,
        );
      }
    },
  };
  fallbackSidebarProviders.set(cacheKey, synthesized);
  return synthesized;
}

export function getExtensionSidebarProvider(
  extensionId: string,
  workspaceModeId?: string,
): ExtensionSidebarProvider | undefined {
  return (
    state.sidebarProviders.find(
      (provider) =>
        provider.extensionId === extensionId && provider.workspaceModeId === workspaceModeId,
    ) ??
    state.sidebarProviders.find(
      (provider) => provider.extensionId === extensionId && !provider.workspaceModeId,
    ) ??
    getFallbackSidebarProvider(extensionId, workspaceModeId)
  );
}

export function useExtensionSidebarProvider(
  extensionId: string,
  workspaceModeId?: string,
): ExtensionSidebarProvider | undefined {
  return useSyncExternalStore(
    subscribeExtensionsRegistry,
    () => getExtensionSidebarProvider(extensionId, workspaceModeId),
    () => undefined,
  );
}

export function registerHostHook(
  extensionId: string,
  hookId: string,
  run: (...args: ReadonlyArray<unknown>) => unknown,
): () => void {
  const entry: HostActionHook = { extensionId, hookId, run };
  state = {
    ...state,
    hooks: [
      ...state.hooks.filter((h) => !(h.extensionId === extensionId && h.hookId === hookId)),
      entry,
    ],
  };
  notifyAll();
  return () => {
    const filtered = state.hooks.filter((h) => h !== entry);
    if (filtered.length !== state.hooks.length) {
      state = { ...state, hooks: filtered };
      notifyAll();
    }
  };
}

export function getHostHook(hookId: string): HostActionHook["run"] | undefined {
  return state.hooks.find((hook) => hook.hookId === hookId)?.run;
}

export function hasHostHook(hookId: string): boolean {
  return state.hooks.some((hook) => hook.hookId === hookId);
}

export function getWorkspaceMode(): WorkspaceModeId {
  return state.workspaceMode;
}

export function isWorkspaceModeEnabled(mode: WorkspaceModeId): boolean {
  if (mode === "code") return true;
  return (
    state.slots.some((s) => s.kind === "workspace-mode" && s.id === mode) ||
    state.installed.some(
      (ext) =>
        ext.enabled &&
        ext.manifest.slots.some((slot) => slot.kind === "workspace-mode" && slot.id === mode),
    )
  );
}

export function requestWorkspaceModeWithHandoff(
  mode: WorkspaceModeId,
  handoffPayload?: unknown,
): void {
  if (handoffPayload !== undefined) {
    modeHandoffs.set(mode, handoffPayload);
  }
  setWorkspaceMode(mode);
}

export function setWorkspaceMode(mode: WorkspaceModeId): void {
  if (!isWorkspaceModeEnabled(mode)) {
    return;
  }
  if (state.workspaceMode === mode) return;
  state = { ...state, workspaceMode: mode };
  persistWorkspaceMode(mode);
  notifyModeListeners();
  notifyAll();
}

export function subscribeExtensionsRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeWorkspaceMode(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => {
    modeListeners.delete(listener);
  };
}

export function subscribeExtensionSlots(listener: () => void): () => void {
  slotListeners.add(listener);
  return () => {
    slotListeners.delete(listener);
  };
}

export function getExtensionSlotEntries(
  kind: ExtensionSlotKind,
  slotId?: string,
): ReadonlyArray<LoadedSlotEntry> {
  if (cachedSlotsRef !== state.slots) {
    cachedSlotsRef = state.slots;
    slotQueryCache.clear();
  }
  const cacheKey = slotId === undefined ? kind : `${kind}\0${slotId}`;
  const cached = slotQueryCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const entries = state.slots
    .filter((entry) => entry.kind === kind && (slotId === undefined || entry.id === slotId))
    .toSorted((a, b) => (a.order ?? 100) - (b.order ?? 100));
  slotQueryCache.set(cacheKey, entries);
  return entries;
}

export function getExtensionsRegistrySnapshot(): RegistryState {
  return state;
}

export function useExtensionsRegistryState(): RegistryState {
  return useSyncExternalStore(
    subscribeExtensionsRegistry,
    getExtensionsRegistrySnapshot,
    getExtensionsRegistrySnapshot,
  );
}

export function useWorkspaceMode(): WorkspaceModeId {
  return useSyncExternalStore(subscribeWorkspaceMode, getWorkspaceMode, getWorkspaceMode);
}

export function useExtensionEnabled(extensionId: string): boolean {
  const { installed } = useExtensionsRegistryState();
  return installed.some((ext) => ext.manifest.id === extensionId && ext.enabled);
}

export function setActiveExtensionScope(next: ExtensionWorkspaceScope): void {
  if (
    activeScope.environmentId === next.environmentId &&
    activeScope.projectId === next.projectId &&
    activeScope.threadId === next.threadId &&
    activeScope.workspaceRoot === next.workspaceRoot
  ) {
    return;
  }
  activeScope = next;
  for (const listener of scopeListeners) {
    listener(activeScope);
  }
}

export function getActiveExtensionScope(): ExtensionWorkspaceScope {
  return activeScope;
}

export function subscribeExtensionScope(
  listener: (scope: ExtensionWorkspaceScope) => void,
): () => void {
  scopeListeners.add(listener);
  return () => {
    scopeListeners.delete(listener);
  };
}

export function registerExtensionMentionSource(
  extensionId: string,
  source: Omit<ExtensionMentionSource, "extensionId">,
): () => void {
  const entry: ExtensionMentionSource = { ...source, extensionId };
  state = {
    ...state,
    mentionSources: [
      ...state.mentionSources.filter((m) => !(m.extensionId === extensionId && m.id === source.id)),
      entry,
    ],
  };
  notifyAll();
  return () => {
    const filtered = state.mentionSources.filter((m) => m !== entry);
    if (filtered.length !== state.mentionSources.length) {
      state = { ...state, mentionSources: filtered };
      notifyAll();
    }
  };
}

export function getRegisteredMentionSources(): ReadonlyArray<ExtensionMentionSource> {
  return state.mentionSources;
}

export function registerExtensionArtifactAction(
  extensionId: string,
  action: Omit<ExtensionArtifactAction, "extensionId">,
): () => void {
  const entry: ExtensionArtifactAction = { ...action, extensionId };
  state = {
    ...state,
    artifactActions: [
      ...state.artifactActions.filter(
        (a) => !(a.extensionId === extensionId && a.id === action.id),
      ),
      entry,
    ],
  };
  notifyAll();
  return () => {
    const filtered = state.artifactActions.filter((a) => a !== entry);
    if (filtered.length !== state.artifactActions.length) {
      state = { ...state, artifactActions: filtered };
      notifyAll();
    }
  };
}

export function useExtensionArtifactActions(
  target: ExtensionArtifactTarget,
): ReadonlyArray<ExtensionArtifactAction> {
  const { artifactActions } = useExtensionsRegistryState();
  return artifactActions.filter((action) => action.targets.includes(target));
}

export function registerExtensionPreviewToolbarAction(
  extensionId: string,
  action: Omit<ExtensionPreviewToolbarAction, "extensionId">,
): () => void {
  const entry: ExtensionPreviewToolbarAction = { ...action, extensionId };
  state = {
    ...state,
    previewToolbarActions: [
      ...state.previewToolbarActions.filter(
        (a) => !(a.extensionId === extensionId && a.id === action.id),
      ),
      entry,
    ],
  };
  notifyAll();
  return () => {
    const filtered = state.previewToolbarActions.filter((a) => a !== entry);
    if (filtered.length !== state.previewToolbarActions.length) {
      state = { ...state, previewToolbarActions: filtered };
      notifyAll();
    }
  };
}

export function useExtensionPreviewToolbarActions(): ReadonlyArray<ExtensionPreviewToolbarAction> {
  return useExtensionsRegistryState().previewToolbarActions;
}

const hostAppStates = new Map<string, HostAppStateSnapshot>();
const hostAppStateListeners = new Map<
  string,
  Set<(snapshot: HostAppStateSnapshot | undefined) => void>
>();
const hostAppCommandHandlers = new Map<string, HostAppCommandHandler>();
const activeHostAppListeners = new Set<(appId: string | null) => void>();
let currentActiveHostAppId: string | null = null;

function notifyHostAppState(appId: string): void {
  const snapshot = hostAppStates.get(appId);
  const set = hostAppStateListeners.get(appId);
  if (!set) return;
  for (const listener of set) {
    listener(snapshot);
  }
}

export function clearHostAppState(appId: string): void {
  hostAppCommandHandlers.delete(appId);
  if (hostAppStates.delete(appId)) {
    notifyHostAppState(appId);
  }
}

export function setActiveHostAppId(appId: string | null): void {
  if (currentActiveHostAppId === appId) return;
  currentActiveHostAppId = appId;
  for (const listener of activeHostAppListeners) {
    listener(currentActiveHostAppId);
  }
}

export function getActiveHostAppId(): string | null {
  return currentActiveHostAppId;
}

export function resolveActiveAddonSlotEntries(
  entries: ReadonlyArray<LoadedSlotEntry>,
  installed: ReadonlyArray<InstalledExtension>,
  baseApp: InstalledExtension | undefined,
  enabledAddonIds: ReadonlyArray<string>,
  targetSlotId?: string,
): ReadonlyArray<LoadedSlotEntry> {
  if (!baseApp) return [];
  const enabledSet = new Set(enabledAddonIds);
  if (enabledSet.size === 0) return [];
  const byId = new Map(installed.map((ext) => [ext.manifest.id, ext]));
  return entries.filter((entry) => {
    const ext = byId.get(entry.extensionId);
    if (!ext || !ext.enabled) return false;
    if (!enabledSet.has(ext.manifest.id)) return false;
    if (!isExtensionAddonCompatible(ext.manifest, baseApp.manifest)) return false;
    if (
      targetSlotId !== undefined &&
      entry.id !== targetSlotId &&
      entry.id !== "*" &&
      entry.id !== ext.manifest.id
    ) {
      return false;
    }
    return true;
  });
}

export function publishHostAppState(
  appId: string,
  patch: Omit<HostAppStateSnapshot, "appId" | "updatedAt">,
): void {
  const prev = hostAppStates.get(appId);
  const next: HostAppStateSnapshot = {
    ...prev,
    ...patch,
    appId,
    updatedAt: Date.now(),
  };
  hostAppStates.set(appId, next);
  notifyHostAppState(appId);
}

export function getHostAppState(appId: string): HostAppStateSnapshot | undefined {
  return hostAppStates.get(appId);
}

export function subscribeHostAppState(
  appId: string,
  listener: (snapshot: HostAppStateSnapshot | undefined) => void,
): () => void {
  let set = hostAppStateListeners.get(appId);
  if (!set) {
    set = new Set();
    hostAppStateListeners.set(appId, set);
  }
  set.add(listener);
  return () => {
    const current = hostAppStateListeners.get(appId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) hostAppStateListeners.delete(appId);
  };
}

export async function sendHostAppCommand(
  targetAppId: string,
  command: string,
  payload?: unknown,
): Promise<unknown> {
  const handler = hostAppCommandHandlers.get(targetAppId);
  if (!handler) {
    return { ok: false, error: `host_app_no_handler:${targetAppId}` };
  }
  return await handler(command, payload);
}

export function registerExtensionAppAction(
  extensionId: string,
  action: ExtensionAppAction,
): () => void {
  const qualifiedId = `${extensionId}:${action.id}`;
  const entry: RegisteredAppAction = {
    ...action,
    extensionId,
    qualifiedId,
  };
  state = {
    ...state,
    appActions: [...state.appActions.filter((a) => a.qualifiedId !== qualifiedId), entry],
  };
  notifyAll();
  return () => {
    const filtered = state.appActions.filter((a) => a !== entry);
    if (filtered.length !== state.appActions.length) {
      state = { ...state, appActions: filtered };
      notifyAll();
    }
  };
}

export function listRegisteredAppActions(): ReadonlyArray<RegisteredAppAction> {
  return state.appActions;
}

const DEFAULT_APP_ACTION_TIMEOUT_MS = 15_000;
const MAX_APP_ACTION_TIMEOUT_MS = 60_000;
const MAX_APP_ACTION_RESULT_BYTES = 64 * 1024;

function matchesJsonSchemaType(value: unknown, expectedType: string): boolean {
  switch (expectedType) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    case "array":
      return Array.isArray(value);
    case "object":
      return value !== null && typeof value === "object" && !Array.isArray(value);
    case "null":
      return value === null;
    default:
      return true;
  }
}

function validateAppActionInput(
  schema: Record<string, unknown> | undefined,
  input: unknown,
): string | null {
  if (!schema) return null;
  const schemaType = typeof schema.type === "string" ? schema.type : undefined;
  if (schemaType === "object") {
    if (!matchesJsonSchemaType(input, "object")) {
      return "invalid_input:expected_object";
    }
    const record = input as Record<string, unknown>;
    if (Array.isArray(schema.required)) {
      for (const key of schema.required) {
        if (typeof key === "string" && (!(key in record) || record[key] === undefined)) {
          return `invalid_input:missing_required:${key}`;
        }
      }
    }
    const properties = schema.properties;
    if (properties && typeof properties === "object" && !Array.isArray(properties)) {
      for (const [propName, propSchema] of Object.entries(properties as Record<string, unknown>)) {
        if (!(propName in record) || record[propName] === undefined) continue;
        if (propSchema && typeof propSchema === "object" && !Array.isArray(propSchema)) {
          const propType = (propSchema as Record<string, unknown>).type;
          if (typeof propType === "string" && !matchesJsonSchemaType(record[propName], propType)) {
            return `invalid_input:field_${propName}_expected_${propType}`;
          }
        }
      }
    }
    return null;
  }
  if (schemaType && !matchesJsonSchemaType(input, schemaType)) {
    return `invalid_input:expected_${schemaType}`;
  }
  return null;
}

function validateAppActionResult(
  value: unknown,
):
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly error: string } {
  if (value === undefined) return { ok: true, result: undefined };
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return {
      ok: false,
      error: "result_not_serializable:circular_or_unsupported",
    };
  }
  if (serialized === undefined) return { ok: true, result: undefined };
  const byteLength = new TextEncoder().encode(serialized).byteLength;
  if (byteLength > MAX_APP_ACTION_RESULT_BYTES) {
    return {
      ok: false,
      // oxlint-disable-next-line t3code/no-untranslated-copy -- machine-readable MCP error code
      error: `result_too_large:${byteLength}_bytes_exceeds_${MAX_APP_ACTION_RESULT_BYTES}_limit`,
    };
  }
  return { ok: true, result: value };
}

export async function invokeAppAction(
  qualifiedId: string,
  input?: unknown,
  options?: { readonly timeoutMs?: number | undefined },
): Promise<AppActionInvocationResult> {
  const startedAt = performance.now();
  const entry = state.appActions.find((a) => a.qualifiedId === qualifiedId);
  if (!entry) {
    return {
      ok: false,
      error: `app_action_not_registered:${qualifiedId}`,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }
  const validationError = validateAppActionInput(entry.inputSchema, input);
  if (validationError !== null) {
    return {
      ok: false,
      error: validationError,
      durationMs: Math.round(performance.now() - startedAt),
    };
  }
  const rawTimeout = options?.timeoutMs ?? entry.timeoutMs ?? DEFAULT_APP_ACTION_TIMEOUT_MS;
  const timeoutMs = Math.min(Math.max(1, Math.floor(rawTimeout)), MAX_APP_ACTION_TIMEOUT_MS);
  const controller = new AbortController();
  let timeoutError: Error | undefined;
  let timerId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timerId = setTimeout(() => {
      timeoutError = new Error(`timeout_after_${timeoutMs}ms`);
      controller.abort(timeoutError);
      reject(timeoutError);
    }, timeoutMs);
  });

  try {
    const rawResult = await Promise.race([
      Promise.resolve().then(() => entry.run(input, { signal: controller.signal })),
      timeoutPromise,
    ]);
    const checked = validateAppActionResult(rawResult);
    if (!checked.ok) {
      return {
        ok: false,
        error: checked.error,
        durationMs: Math.round(performance.now() - startedAt),
      };
    }
    return {
      ok: true,
      result: checked.result,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (cause) {
    return {
      ok: false,
      error: timeoutError
        ? timeoutError.message
        : cause instanceof Error
          ? cause.message
          : String(cause),
      durationMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

export function createExtensionSdk(extensionId: string): SandboxExtensionSdk {
  installExtensionRuntimeGlobal();
  const buildServerUrl = (subPath: string, query?: Record<string, string>) => {
    const clean = subPath.replace(/^\/+/, "");
    const base = `/api/extensions/${encodeURIComponent(extensionId)}/srv/${clean}`;
    if (!query || Object.keys(query).length === 0) return base;
    const params = new URLSearchParams(query);
    return `${base}?${params.toString()}`;
  };
  return {
    extensionId,
    React,
    ui: {
      Button,
      cn,
    },
    preview: {
      Surface: ExtensionPreviewSurface,
    },
    registerSlot: (entry) => registerExtensionSlot(extensionId, entry),
    registerHostHook: (hookId, run) => registerHostHook(extensionId, hookId, run),
    registerMentionSource: (source) => registerExtensionMentionSource(extensionId, source),
    registerArtifactAction: (action) => registerExtensionArtifactAction(extensionId, action),
    registerPreviewToolbarAction: (action) =>
      registerExtensionPreviewToolbarAction(extensionId, action),
    registerSidebarProvider: (provider) => registerExtensionSidebarProvider(extensionId, provider),
    getWorkspaceMode,
    setWorkspaceMode,
    subscribeWorkspaceMode,
    fetchExtensionApi: (pathname, init) => {
      if (!hostFetchImpl) {
        return fetch(pathname, init);
      }
      return hostFetchImpl(pathname, init);
    },
    http: {
      fetch: (subPath, init) => {
        const pathname = buildServerUrl(subPath);
        return hostFetchImpl ? hostFetchImpl(pathname, init) : fetch(pathname, init);
      },
      subscribeSse: (subPath, query, onEvent) => {
        const controller = new AbortController();
        let controllers = activeSseControllers.get(extensionId);
        if (!controllers) {
          controllers = new Set();
          activeSseControllers.set(extensionId, controllers);
        }
        controllers.add(controller);
        const untrack = () => {
          const set = activeSseControllers.get(extensionId);
          if (!set) return;
          set.delete(controller);
          if (set.size === 0) activeSseControllers.delete(extensionId);
        };
        const pathname = buildServerUrl(subPath, query);
        void (async () => {
          try {
            const res = await (hostFetchImpl
              ? hostFetchImpl(pathname, { signal: controller.signal })
              : fetch(pathname, { signal: controller.signal }));
            if (!res.ok || !res.body) return;
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            while (!controller.signal.aborted) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              let sepIndex = buffer.indexOf("\n\n");
              while (sepIndex !== -1) {
                const frame = buffer.slice(0, sepIndex);
                buffer = buffer.slice(sepIndex + 2);
                let eventName = "message";
                let dataText = "";
                for (const line of frame.split(/\r?\n/)) {
                  if (line.startsWith("event:")) eventName = line.slice(6).trim();
                  else if (line.startsWith("data:")) dataText += line.slice(5).trim();
                }
                if (dataText) {
                  try {
                    onEvent(eventName, JSON.parse(dataText));
                  } catch {
                    onEvent(eventName, dataText);
                  }
                }
                sepIndex = buffer.indexOf("\n\n");
              }
            }
          } catch {
            // Stream aborted or closed
          } finally {
            untrack();
          }
        })();
        return () => {
          controller.abort();
          untrack();
        };
      },
    },
    workspace: {
      requestMode: (mode, handoffPayload) => {
        if (handoffPayload !== undefined) {
          modeHandoffs.set(mode, handoffPayload);
        }
        setWorkspaceMode(mode);
      },
      consumeHandoff: <T = unknown>(mode: WorkspaceModeId) => {
        const value = modeHandoffs.get(mode) as T | undefined;
        modeHandoffs.delete(mode);
        return value;
      },
      getActiveScope: getActiveExtensionScope,
      subscribeScope: subscribeExtensionScope,
    },
    navigate: (to) => {
      hostNavigateImpl?.(to);
    },
    notify: (toast) => {
      hostNotifyImpl?.(toast);
    },
    storage: {
      get: async <T = unknown>(key: string) => {
        if (!hostStorageGetImpl) return undefined;
        const data = await hostStorageGetImpl(extensionId, key);
        return data[key] as T | undefined;
      },
      getAll: async () => {
        if (!hostStorageGetImpl) return {};
        return await hostStorageGetImpl(extensionId);
      },
      set: async (key: string, value: unknown) => {
        if (!hostStorageSetImpl) return {};
        return await hostStorageSetImpl(extensionId, key, value);
      },
    },
    agent: {
      openWithContext: async (input) => {
        if (!hostOpenAgentImpl) return;
        const liveContext = await readExtensionAgentContext(extensionId).catch(() => undefined);
        await hostOpenAgentImpl({
          extensionId,
          prompt: input.prompt,
          context: liveContext || input.context ? { ...liveContext, ...input.context } : undefined,
        });
      },
      listModels: async () => {
        if (!hostListAgentModelsImpl) return [];
        return await hostListAgentModelsImpl();
      },
      sendMessage: async (input) => {
        if (!hostSendAgentMessageImpl) {
          throw new Error("In-place agent chat is not available in this host.");
        }
        return await hostSendAgentMessageImpl({
          extensionId,
          ...(input.environmentId !== undefined ? { environmentId: input.environmentId } : {}),
          ...(input.threadId !== undefined ? { threadId: input.threadId } : {}),
          ...(input.title !== undefined ? { title: input.title } : {}),
          prompt: input.prompt,
          ...(input.modelSelection !== undefined ? { modelSelection: input.modelSelection } : {}),
          ...(input.context !== undefined ? { context: input.context } : {}),
          ...(input.hideFromSidebar !== undefined
            ? { hideFromSidebar: input.hideFromSidebar }
            : {}),
        });
      },
      subscribeThread: (input, listener) => {
        if (!hostSubscribeAgentThreadImpl) {
          return () => {};
        }
        return hostSubscribeAgentThreadImpl(input, listener);
      },
      interruptThread: async (input) => {
        if (!hostInterruptAgentThreadImpl) return;
        await hostInterruptAgentThreadImpl(input);
      },
      openThread: (input) => {
        hostOpenAgentThreadImpl?.(input);
      },
      registerContextProvider: (provider) => {
        contextProviders.set(extensionId, provider);
        return () => {
          if (contextProviders.get(extensionId) === provider) {
            contextProviders.delete(extensionId);
          }
        };
      },
    },
    hostApp: {
      publishState: (patch) => publishHostAppState(extensionId, patch),
      getState: getHostAppState,
      subscribeState: subscribeHostAppState,
      registerCommandHandler: (handler) => {
        hostAppCommandHandlers.set(extensionId, handler);
        return () => {
          if (hostAppCommandHandlers.get(extensionId) === handler) {
            hostAppCommandHandlers.delete(extensionId);
          }
        };
      },
      sendCommand: sendHostAppCommand,
      getActiveAppId: getActiveHostAppId,
      subscribeActiveApp: (listener) => {
        activeHostAppListeners.add(listener);
        return () => {
          activeHostAppListeners.delete(listener);
        };
      },
    },
    actions: {
      register: (action) => registerExtensionAppAction(extensionId, action),
    },
  };
}
