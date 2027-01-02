import { startTransition } from "react";
import { create } from "zustand";

import { isWorkspaceModeEnabled } from "./extensions/extensionRuntime";
import {
  DEFAULT_SPACE_ID,
  setActiveSpaceId,
  useSpacesStore,
  type Space,
  type SpaceId,
} from "./spacesStore";
import { useUiStateStore } from "./uiStateStore";

export type WorkspaceTabKind = "home" | "app" | "chat" | "page" | "browser";

export interface WorkspaceTab {
  readonly id: string;
  readonly kind: WorkspaceTabKind;
  readonly title: string;
  readonly route: string;
  readonly workspaceMode: string;
  readonly extensionId?: string;
  readonly url?: string;
  readonly previewTabId?: string;
  readonly navigationRequestId?: number;
  readonly pinned?: boolean;
  readonly sleeping?: boolean;
  readonly lastActiveAt?: number;
}

export interface SpaceTabsBucket {
  readonly tabs: ReadonlyArray<WorkspaceTab>;
  readonly activeTabId: string;
}

export const WORKSPACE_TABS_STORAGE_KEY = "sandbox:workspace-tabs:v1";

const HOME_TAB: WorkspaceTab = {
  id: "home",
  kind: "home",
  title: "Home",
  route: "/",
  workspaceMode: "code",
  pinned: true,
};

function createDefaultBucket(space?: Space): SpaceTabsBucket {
  if (space?.homeView.kind === "app" && space.homeView.workspaceMode !== "code") {
    const appTab: WorkspaceTab = {
      id: `app:${space.homeView.workspaceMode}`,
      kind: "app",
      title: space.homeView.workspaceMode,
      route: "/",
      workspaceMode: space.homeView.workspaceMode,
    };
    return {
      tabs: [HOME_TAB, appTab],
      activeTabId: appTab.id,
    };
  }
  return {
    tabs: [HOME_TAB],
    activeTabId: HOME_TAB.id,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseWorkspaceTab(value: unknown): WorkspaceTab | null {
  if (!isRecord(value)) return null;
  const kind = value.kind;
  if (
    kind !== "home" &&
    kind !== "app" &&
    kind !== "chat" &&
    kind !== "page" &&
    kind !== "browser"
  ) {
    return null;
  }
  if (
    typeof value.id !== "string" ||
    typeof value.title !== "string" ||
    typeof value.route !== "string" ||
    typeof value.workspaceMode !== "string"
  ) {
    return null;
  }
  return {
    id: value.id,
    kind,
    title: value.title,
    route: value.route,
    workspaceMode: value.workspaceMode,
    ...(typeof value.extensionId === "string" ? { extensionId: value.extensionId } : {}),
    ...(typeof value.url === "string" ? { url: value.url } : {}),
    ...(typeof value.previewTabId === "string" ? { previewTabId: value.previewTabId } : {}),
    ...(typeof value.pinned === "boolean" ? { pinned: value.pinned } : {}),
    ...(typeof value.sleeping === "boolean" ? { sleeping: value.sleeping } : {}),
    ...(typeof value.lastActiveAt === "number" ? { lastActiveAt: value.lastActiveAt } : {}),
  };
}

function parseBucket(value: unknown): SpaceTabsBucket | null {
  if (!isRecord(value) || !Array.isArray(value.tabs)) return null;
  const parsedTabs = value.tabs
    .map(parseWorkspaceTab)
    .filter((tab): tab is WorkspaceTab => tab !== null);
  const hasHome = parsedTabs.some((tab) => tab.id === HOME_TAB.id);
  const baseTabs = hasHome ? parsedTabs : [HOME_TAB, ...parsedTabs];
  const rawActiveId = typeof value.activeTabId === "string" ? value.activeTabId : HOME_TAB.id;
  const activeTabId = baseTabs.some((tab) => tab.id === rawActiveId) ? rawActiveId : HOME_TAB.id;
  // Preview session IDs are process-local, so strip them on startup; sleep inactive tabs until clicked.
  const tabs = baseTabs.map((tab) => {
    if (tab.kind !== "browser") return tab;
    const { previewTabId: _dropPreviewId, ...rest } = tab;
    return tab.id === activeTabId ? { ...rest, sleeping: false } : { ...rest, sleeping: true };
  });
  return { tabs, activeTabId };
}

function loadPersistedBuckets(): Record<SpaceId, SpaceTabsBucket> {
  const fallback: Record<SpaceId, SpaceTabsBucket> = {
    [DEFAULT_SPACE_ID]: createDefaultBucket(),
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(WORKSPACE_TABS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return fallback;
    const source = isRecord(parsed.bySpaceId) ? parsed.bySpaceId : parsed;
    const bySpaceId: Record<SpaceId, SpaceTabsBucket> = {};
    for (const [spaceId, bucketValue] of Object.entries(source)) {
      const bucket = parseBucket(bucketValue);
      if (bucket) {
        bySpaceId[spaceId] = bucket;
      }
    }
    if (!bySpaceId[DEFAULT_SPACE_ID]) {
      bySpaceId[DEFAULT_SPACE_ID] = createDefaultBucket();
    }
    return bySpaceId;
  } catch {
    return fallback;
  }
}

const PERSIST_DEBOUNCE_MS = 250;
let pendingPersistBuckets: Readonly<Record<SpaceId, SpaceTabsBucket>> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persistBuckets(bySpaceId: Readonly<Record<SpaceId, SpaceTabsBucket>>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WORKSPACE_TABS_STORAGE_KEY, JSON.stringify({ bySpaceId }));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function flushPersistedWorkspaceTabs(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (pendingPersistBuckets === null) return;
  const snapshot = pendingPersistBuckets;
  pendingPersistBuckets = null;
  persistBuckets(snapshot);
}

function schedulePersistBuckets(bySpaceId: Readonly<Record<SpaceId, SpaceTabsBucket>>): void {
  if (typeof window === "undefined") return;
  pendingPersistBuckets = bySpaceId;
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
  }
  persistTimer = setTimeout(flushPersistedWorkspaceTabs, PERSIST_DEBOUNCE_MS);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPersistedWorkspaceTabs);
}

export interface NonBrowserWorkspaceTarget {
  readonly route: string;
  readonly workspaceMode: string;
}

interface WorkspaceTabsState {
  readonly bySpaceId: Readonly<Record<SpaceId, SpaceTabsBucket>>;
  readonly tabs: ReadonlyArray<WorkspaceTab>;
  readonly activeTabId: string;
  readonly splitBrowserTabId: string | null;
  readonly splitBrowserFocused: boolean;
  readonly splitBrowserHostCount: number;
  readonly lastNonBrowserWorkspace: NonBrowserWorkspaceTarget | null;
}

function createInitialWorkspaceTabsState(): WorkspaceTabsState {
  const bySpaceId = loadPersistedBuckets();
  const activeSpaceId = useSpacesStore.getState().activeSpaceId;
  const activeBucket = bySpaceId[activeSpaceId] ?? createDefaultBucket();
  if (!bySpaceId[activeSpaceId]) {
    bySpaceId[activeSpaceId] = activeBucket;
  }
  return {
    bySpaceId,
    tabs: activeBucket.tabs,
    activeTabId: activeBucket.activeTabId,
    splitBrowserTabId: null,
    splitBrowserFocused: false,
    splitBrowserHostCount: 0,
    lastNonBrowserWorkspace: null,
  };
}

export const useWorkspaceTabsStore = create<WorkspaceTabsState>(() =>
  createInitialWorkspaceTabsState(),
);

useWorkspaceTabsStore.subscribe((state) => {
  schedulePersistBuckets(state.bySpaceId);
});

const PENDING_SPACE_SWITCH_TTL_MS = 2_000;

interface PendingSpaceSwitch {
  readonly spaceId: SpaceId;
  readonly route: string;
  readonly workspaceMode: string;
  readonly expiresAt: number;
}

let pendingSpaceSwitch: PendingSpaceSwitch | null = null;

export function getPendingSpaceSwitch(): PendingSpaceSwitch | null {
  if (pendingSpaceSwitch !== null && Date.now() > pendingSpaceSwitch.expiresAt) {
    pendingSpaceSwitch = null;
  }
  return pendingSpaceSwitch;
}

export function clearPendingSpaceSwitch(): void {
  pendingSpaceSwitch = null;
}

function readBucketForSpace(state: WorkspaceTabsState, spaceId: SpaceId): SpaceTabsBucket {
  const existing = state.bySpaceId[spaceId];
  if (existing) return existing;
  const space = useSpacesStore.getState().spaces.find((entry) => entry.id === spaceId);
  return createDefaultBucket(space);
}

export function upsertAndActivateWorkspaceTab(tab: WorkspaceTab): void {
  const spaceId = useSpacesStore.getState().activeSpaceId;
  useWorkspaceTabsStore.setState((state) => {
    const bucket = readBucketForSpace(state, spaceId);
    const existingIndex = bucket.tabs.findIndex((entry) => entry.id === tab.id);
    let nextBucket: SpaceTabsBucket;
    if (existingIndex === -1) {
      nextBucket = {
        tabs: [...bucket.tabs, tab],
        activeTabId: tab.id,
      };
    } else {
      const existing = bucket.tabs[existingIndex]!;
      if (
        existing.title === tab.title &&
        existing.route === tab.route &&
        existing.workspaceMode === tab.workspaceMode &&
        existing.extensionId === tab.extensionId &&
        existing.url === tab.url &&
        existing.previewTabId === tab.previewTabId
      ) {
        if (bucket.activeTabId === tab.id && state.tabs === bucket.tabs) {
          return state;
        }
        nextBucket = { ...bucket, activeTabId: tab.id };
      } else {
        const nextTabs = [...bucket.tabs];
        nextTabs[existingIndex] = { ...existing, ...tab };
        nextBucket = {
          tabs: nextTabs,
          activeTabId: tab.id,
        };
      }
    }
    return {
      bySpaceId: { ...state.bySpaceId, [spaceId]: nextBucket },
      tabs: nextBucket.tabs,
      activeTabId: nextBucket.activeTabId,
    };
  });
}

export function activateWorkspaceTab(tabId: string): void {
  clearPendingSpaceSwitch();
  const spaceId = useSpacesStore.getState().activeSpaceId;
  useWorkspaceTabsStore.setState((state) => {
    const bucket = readBucketForSpace(state, spaceId);
    const index = bucket.tabs.findIndex((entry) => entry.id === tabId);
    if (index === -1) return state;
    const existing = bucket.tabs[index]!;
    if (bucket.activeTabId === tabId && state.activeTabId === tabId && !existing.sleeping) {
      return state;
    }
    const nextTabs = [...bucket.tabs];
    nextTabs[index] = {
      ...existing,
      ...(existing.kind === "browser" ? { sleeping: false, lastActiveAt: Date.now() } : {}),
    };
    const nextBucket: SpaceTabsBucket = { tabs: nextTabs, activeTabId: tabId };
    return {
      bySpaceId: { ...state.bySpaceId, [spaceId]: nextBucket },
      tabs: nextBucket.tabs,
      activeTabId: nextBucket.activeTabId,
      ...(state.splitBrowserTabId === tabId
        ? { splitBrowserTabId: null, splitBrowserFocused: false }
        : {}),
    };
  });
}

export const IDLE_BROWSER_TAB_SLEEP_MS = 30 * 60 * 1000;

export function sleepIdleBrowserTabs(
  idleMs = IDLE_BROWSER_TAB_SLEEP_MS,
  now = Date.now(),
): ReadonlyArray<string> {
  const closedPreviewTabIds: string[] = [];
  const activeSpaceId = useSpacesStore.getState().activeSpaceId;
  useWorkspaceTabsStore.setState((state) => {
    let changed = false;
    const nextBySpaceId: Record<SpaceId, SpaceTabsBucket> = { ...state.bySpaceId };
    for (const [spaceId, bucket] of Object.entries(state.bySpaceId)) {
      let bucketChanged = false;
      const nextTabs = bucket.tabs.map((tab) => {
        if (tab.kind !== "browser" || tab.sleeping) return tab;
        if (spaceId === activeSpaceId && tab.id === bucket.activeTabId) return tab;
        const lastActive = tab.lastActiveAt ?? 0;
        if (now - lastActive < idleMs) return tab;
        bucketChanged = true;
        if (tab.previewTabId) {
          closedPreviewTabIds.push(tab.previewTabId);
        }
        const { previewTabId: _dropPreviewId, ...rest } = tab;
        return { ...rest, sleeping: true };
      });
      if (bucketChanged) {
        changed = true;
        nextBySpaceId[spaceId] = { ...bucket, tabs: nextTabs };
      }
    }
    if (!changed) return state;
    const activeBucket = nextBySpaceId[activeSpaceId] ?? readBucketForSpace(state, activeSpaceId);
    return {
      bySpaceId: nextBySpaceId,
      tabs: activeBucket.tabs,
      activeTabId: activeBucket.activeTabId,
    };
  });
  return closedPreviewTabIds;
}

function deriveBrowserTabTitle(url: string): string {
  const trimmed = url.trim();
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return parsed.hostname.replace(/^www\./i, "") || trimmed;
  } catch {
    return trimmed;
  }
}

export function openBrowserTab(input?: {
  readonly url?: string | undefined;
  readonly title?: string | undefined;
  readonly tabId?: string | undefined;
  readonly activate?: boolean | undefined;
  readonly forceNavigate?: boolean | undefined;
}): WorkspaceTab {
  clearPendingSpaceSwitch();
  const trimmedUrl = input?.url?.trim() ?? "";
  if (!trimmedUrl) {
    const existingBlank = useWorkspaceTabsStore
      .getState()
      .tabs.find((entry) => entry.kind === "browser" && !entry.url);
    if (existingBlank) {
      if (input?.activate !== false) {
        activateWorkspaceTab(existingBlank.id);
      }
      return existingBlank;
    }
    const blankTab: WorkspaceTab = {
      id: `browser:new-${Date.now()}`,
      kind: "browser",
      // oxlint-disable-next-line t3code/no-untranslated-copy -- fallback tab title when caller omits localized title
      title: input?.title?.trim() || "New Tab",
      route: "/",
      workspaceMode: "code",
      sleeping: false,
      lastActiveAt: Date.now(),
    };
    if (input?.activate === false) {
      const spaceId = useSpacesStore.getState().activeSpaceId;
      useWorkspaceTabsStore.setState((state) => {
        const bucket = readBucketForSpace(state, spaceId);
        const nextBucket: SpaceTabsBucket = {
          ...bucket,
          tabs: [...bucket.tabs, blankTab],
        };
        return {
          bySpaceId: { ...state.bySpaceId, [spaceId]: nextBucket },
          tabs: nextBucket.tabs,
          activeTabId: nextBucket.activeTabId,
        };
      });
    } else {
      upsertAndActivateWorkspaceTab(blankTab);
    }
    return blankTab;
  }
  const normalizedUrl = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`;
  const id = input?.tabId ? `browser:${input.tabId}` : `browser:${normalizedUrl}`;
  const existingTab = useWorkspaceTabsStore
    .getState()
    .tabs.find((entry) => entry.id === id && entry.kind === "browser");
  const shouldPreserveLiveSession = Boolean(existingTab?.previewTabId && !input?.forceNavigate);
  const tab: WorkspaceTab =
    shouldPreserveLiveSession && existingTab
      ? {
          ...existingTab,
          sleeping: false,
          lastActiveAt: Date.now(),
        }
      : {
          id,
          kind: "browser",
          title: input?.title?.trim() || deriveBrowserTabTitle(normalizedUrl),
          route: "/",
          workspaceMode: "code",
          url: normalizedUrl,
          sleeping: false,
          lastActiveAt: Date.now(),
          ...(input?.tabId ? { previewTabId: input.tabId } : {}),
          ...(input?.forceNavigate ? { navigationRequestId: Date.now() } : {}),
        };
  if (input?.activate === false) {
    const spaceId = useSpacesStore.getState().activeSpaceId;
    useWorkspaceTabsStore.setState((state) => {
      const bucket = readBucketForSpace(state, spaceId);
      const existingIndex = bucket.tabs.findIndex((entry) => entry.id === tab.id);
      const nextTabs =
        existingIndex === -1
          ? [...bucket.tabs, tab]
          : bucket.tabs.map((entry, idx) => (idx === existingIndex ? { ...entry, ...tab } : entry));
      const nextBucket: SpaceTabsBucket = { ...bucket, tabs: nextTabs };
      return {
        bySpaceId: { ...state.bySpaceId, [spaceId]: nextBucket },
        tabs: nextBucket.tabs,
        activeTabId: nextBucket.activeTabId,
      };
    });
  } else {
    upsertAndActivateWorkspaceTab(tab);
  }
  return tab;
}

export function rememberNonBrowserWorkspace(target: NonBrowserWorkspaceTarget): void {
  useWorkspaceTabsStore.setState((state) => {
    if (
      state.lastNonBrowserWorkspace?.route === target.route &&
      state.lastNonBrowserWorkspace?.workspaceMode === target.workspaceMode
    ) {
      return state;
    }
    return { lastNonBrowserWorkspace: target };
  });
}

export function registerSplitBrowserHost(): () => void {
  useWorkspaceTabsStore.setState((state) => ({
    splitBrowserHostCount: state.splitBrowserHostCount + 1,
  }));
  return () => {
    useWorkspaceTabsStore.setState((state) => ({
      splitBrowserHostCount: Math.max(0, state.splitBrowserHostCount - 1),
    }));
  };
}

export function setSplitBrowserFocused(focused: boolean): void {
  useWorkspaceTabsStore.setState((state) =>
    state.splitBrowserFocused === focused ? state : { splitBrowserFocused: focused },
  );
}

export function openBrowserTabInSplit(tabId: string): void {
  const spaceId = useSpacesStore.getState().activeSpaceId;
  useWorkspaceTabsStore.setState((state) => {
    const bucket = readBucketForSpace(state, spaceId);
    const index = bucket.tabs.findIndex((entry) => entry.id === tabId && entry.kind === "browser");
    if (index === -1) return state;
    const existing = bucket.tabs[index]!;
    const nextTabs = existing.sleeping
      ? bucket.tabs.map((entry, idx) =>
          idx === index ? { ...entry, sleeping: false, lastActiveAt: Date.now() } : entry,
        )
      : bucket.tabs;
    const nextBucket: SpaceTabsBucket = { ...bucket, tabs: nextTabs };
    return {
      bySpaceId: { ...state.bySpaceId, [spaceId]: nextBucket },
      tabs: nextBucket.tabs,
      activeTabId: nextBucket.activeTabId,
      splitBrowserTabId: tabId,
      splitBrowserFocused: true,
    };
  });
}

export function pinPreviewUrlAcrossThreads(input: {
  readonly url: string;
  readonly title?: string | undefined;
}): WorkspaceTab {
  const tab = openBrowserTab({
    url: input.url,
    title: input.title,
    activate: false,
  });
  openBrowserTabInSplit(tab.id);
  return tab;
}

export function closeSplitBrowser(): void {
  useWorkspaceTabsStore.setState((state) =>
    state.splitBrowserTabId === null && !state.splitBrowserFocused
      ? state
      : { splitBrowserTabId: null, splitBrowserFocused: false },
  );
}

export function compactBrowserTabToSplit(tabId: string): NonBrowserWorkspaceTarget {
  const state = useWorkspaceTabsStore.getState();
  const fallbackTarget: NonBrowserWorkspaceTarget = state.lastNonBrowserWorkspace ?? {
    route: "/",
    workspaceMode: "code",
  };
  const spaceId = useSpacesStore.getState().activeSpaceId;
  useWorkspaceTabsStore.setState((current) => {
    const bucket = readBucketForSpace(current, spaceId);
    const index = bucket.tabs.findIndex((entry) => entry.id === tabId && entry.kind === "browser");
    if (index === -1) return current;
    const nextTabs = bucket.tabs.map((entry, idx) =>
      idx === index ? { ...entry, sleeping: false, lastActiveAt: Date.now() } : entry,
    );
    const fallbackAppTab =
      fallbackTarget.workspaceMode !== "code"
        ? nextTabs.find(
            (entry) => entry.kind === "app" && entry.workspaceMode === fallbackTarget.workspaceMode,
          )
        : undefined;
    const nextActiveTabId =
      bucket.activeTabId === tabId ? (fallbackAppTab?.id ?? HOME_TAB.id) : bucket.activeTabId;
    const nextBucket: SpaceTabsBucket = { tabs: nextTabs, activeTabId: nextActiveTabId };
    return {
      bySpaceId: { ...current.bySpaceId, [spaceId]: nextBucket },
      tabs: nextBucket.tabs,
      activeTabId: nextBucket.activeTabId,
      splitBrowserTabId: tabId,
      splitBrowserFocused: true,
    };
  });
  return fallbackTarget;
}

export function expandSplitBrowserTab(): WorkspaceTab | null {
  const state = useWorkspaceTabsStore.getState();
  const splitId = state.splitBrowserTabId;
  if (!splitId) return null;
  const tab = state.tabs.find((entry) => entry.id === splitId && entry.kind === "browser") ?? null;
  if (!tab) {
    closeSplitBrowser();
    return null;
  }
  activateWorkspaceTab(tab.id);
  closeSplitBrowser();
  return tab;
}

export function setBrowserTabPreviewId(workspaceTabId: string, previewTabId: string): void {
  const spaceId = useSpacesStore.getState().activeSpaceId;
  useWorkspaceTabsStore.setState((state) => {
    const bucket = readBucketForSpace(state, spaceId);
    const index = bucket.tabs.findIndex((entry) => entry.id === workspaceTabId);
    if (index === -1) return state;
    const existing = bucket.tabs[index]!;
    if (existing.previewTabId === previewTabId) return state;
    const nextTabs = [...bucket.tabs];
    nextTabs[index] = { ...existing, previewTabId };
    const nextBucket: SpaceTabsBucket = { ...bucket, tabs: nextTabs };
    return {
      bySpaceId: { ...state.bySpaceId, [spaceId]: nextBucket },
      tabs: nextBucket.tabs,
      activeTabId: nextBucket.activeTabId,
    };
  });
}

export function updateBrowserTabMetadata(
  workspaceTabId: string,
  patch: {
    readonly title?: string | undefined;
    readonly url?: string | undefined;
  },
): void {
  const nextTitle = patch.title?.trim() || undefined;
  const nextUrl = patch.url?.trim() || undefined;
  if (!nextTitle && !nextUrl) return;
  const activeSpaceId = useSpacesStore.getState().activeSpaceId;
  useWorkspaceTabsStore.setState((state) => {
    const spaceIds = [
      activeSpaceId,
      ...Object.keys(state.bySpaceId).filter((id) => id !== activeSpaceId),
    ];
    for (const spaceId of spaceIds) {
      const bucket = state.bySpaceId[spaceId];
      if (!bucket) continue;
      const index = bucket.tabs.findIndex((entry) => entry.id === workspaceTabId);
      if (index === -1) continue;
      const existing = bucket.tabs[index]!;
      const resolvedTitle = nextTitle ?? existing.title;
      const resolvedUrl = nextUrl ?? existing.url;
      if (resolvedTitle === existing.title && resolvedUrl === existing.url) {
        return state;
      }
      const nextTabs = [...bucket.tabs];
      nextTabs[index] = {
        ...existing,
        title: resolvedTitle,
        ...(resolvedUrl !== undefined ? { url: resolvedUrl } : {}),
      };
      const nextBucket: SpaceTabsBucket = { ...bucket, tabs: nextTabs };
      const isCurrentSpace = spaceId === activeSpaceId;
      return {
        bySpaceId: { ...state.bySpaceId, [spaceId]: nextBucket },
        ...(isCurrentSpace ? { tabs: nextBucket.tabs, activeTabId: nextBucket.activeTabId } : {}),
      };
    }
    return state;
  });
}

export function closeWorkspaceTab(tabId: string): WorkspaceTab | null {
  const spaceId = useSpacesStore.getState().activeSpaceId;
  let fallbackTab: WorkspaceTab | null = null;
  useWorkspaceTabsStore.setState((state) => {
    const bucket = readBucketForSpace(state, spaceId);
    const index = bucket.tabs.findIndex((entry) => entry.id === tabId);
    if (index === -1 || bucket.tabs[index]?.pinned) {
      return state;
    }
    const nextTabs = bucket.tabs.filter((entry) => entry.id !== tabId);
    let nextBucket: SpaceTabsBucket;
    if (bucket.activeTabId !== tabId) {
      nextBucket = { ...bucket, tabs: nextTabs };
    } else {
      const nextActive = nextTabs[Math.min(index, nextTabs.length - 1)] ?? HOME_TAB;
      fallbackTab = nextActive;
      nextBucket = {
        tabs: nextTabs,
        activeTabId: nextActive.id,
      };
    }
    return {
      bySpaceId: { ...state.bySpaceId, [spaceId]: nextBucket },
      tabs: nextBucket.tabs,
      activeTabId: nextBucket.activeTabId,
      ...(state.splitBrowserTabId === tabId
        ? { splitBrowserTabId: null, splitBrowserFocused: false }
        : {}),
    };
  });
  return fallbackTab;
}

export function deleteSpaceTabs(spaceId: SpaceId): ReadonlyArray<string> {
  if (spaceId === DEFAULT_SPACE_ID) return [];
  let orphanedPreviewTabIds: ReadonlyArray<string> = [];
  useWorkspaceTabsStore.setState((state) => {
    const existingBucket = state.bySpaceId[spaceId];
    if (!existingBucket) return state;
    orphanedPreviewTabIds = existingBucket.tabs
      .filter((tab) => tab.kind === "browser" && typeof tab.previewTabId === "string")
      .map((tab) => tab.previewTabId!);
    const nextBySpaceId = { ...state.bySpaceId };
    delete nextBySpaceId[spaceId];
    const activeSpaceId = useSpacesStore.getState().activeSpaceId;
    const activeBucket = nextBySpaceId[activeSpaceId] ?? createDefaultBucket();
    return {
      bySpaceId: nextBySpaceId,
      tabs: activeBucket.tabs,
      activeTabId: activeBucket.activeTabId,
    };
  });
  return orphanedPreviewTabIds;
}

export function switchSpace(
  nextSpaceId: SpaceId,
  coordinators: {
    readonly navigate: (options: { readonly to: string }) => unknown;
    readonly setWorkspaceMode: (mode: string) => void;
  },
): void {
  const targetSpace = useSpacesStore.getState().spaces.find((space) => space.id === nextSpaceId);
  if (!targetSpace) return;

  setActiveSpaceId(nextSpaceId);
  useUiStateStore
    .getState()
    .setSidebarProjectScopeKeys(
      targetSpace.projectScope.kind === "selected" ? [...targetSpace.projectScope.projectKeys] : [],
    );

  let targetTab: WorkspaceTab = HOME_TAB;
  useWorkspaceTabsStore.setState((state) => {
    const bucket = state.bySpaceId[nextSpaceId] ?? createDefaultBucket(targetSpace);
    const savedTab = bucket.tabs.find((tab) => tab.id === bucket.activeTabId) ?? HOME_TAB;
    const isTargetEnabled =
      savedTab.workspaceMode === "code" || isWorkspaceModeEnabled(savedTab.workspaceMode);
    targetTab = isTargetEnabled ? savedTab : HOME_TAB;
    const resolvedBucket =
      isTargetEnabled || bucket.activeTabId === HOME_TAB.id
        ? bucket
        : { ...bucket, activeTabId: HOME_TAB.id };
    const nextBySpaceId =
      nextSpaceId in state.bySpaceId && resolvedBucket === bucket
        ? state.bySpaceId
        : { ...state.bySpaceId, [nextSpaceId]: resolvedBucket };
    return {
      bySpaceId: nextBySpaceId,
      tabs: resolvedBucket.tabs,
      activeTabId: resolvedBucket.activeTabId,
    };
  });

  pendingSpaceSwitch = {
    spaceId: nextSpaceId,
    route: targetTab.route,
    workspaceMode: targetTab.workspaceMode,
    expiresAt: Date.now() + PENDING_SPACE_SWITCH_TTL_MS,
  };

  startTransition(() => {
    coordinators.setWorkspaceMode(targetTab.workspaceMode);
    void coordinators.navigate({ to: targetTab.route });
  });
}
