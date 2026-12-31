import { create } from "zustand";

export type SpaceId = string;

export const DEFAULT_SPACE_ID: SpaceId = "default";
export const SPACES_STORAGE_KEY = "sandbox:spaces:v1";

export type SpaceProjectScope =
  | { readonly kind: "all" }
  | { readonly kind: "selected"; readonly projectKeys: readonly string[] };

export type SpaceAppScope =
  | { readonly kind: "all" }
  | { readonly kind: "selected"; readonly extensionIds: readonly string[] };

export type SpaceThreadScope =
  | { readonly kind: "all" }
  | { readonly kind: "by-space" }
  | { readonly kind: "shared"; readonly spaceIds: readonly SpaceId[] };

export type SpaceHomeView =
  | { readonly kind: "default" }
  | { readonly kind: "app"; readonly workspaceMode: string }
  | { readonly kind: "project"; readonly projectKey: string };

export interface PinnedWebApp {
  readonly id: string;
  readonly title: string;
  readonly url: string;
}

export interface Space {
  readonly id: SpaceId;
  readonly name: string;
  readonly icon: string;
  readonly accentColor?: string;
  readonly themeId?: string;
  readonly showCodeProjects?: boolean;
  readonly primaryAppId: string | null;
  readonly enabledAddons: readonly string[];
  readonly projectScope: SpaceProjectScope;
  readonly appScope: SpaceAppScope;
  readonly threadScope: SpaceThreadScope;
  readonly browserProfileId: string | null;
  readonly homeView: SpaceHomeView;
  readonly pinnedItems: readonly string[];
  readonly pinnedWebApps: readonly PinnedWebApp[];
}

export interface SpacesState {
  readonly spaces: readonly Space[];
  readonly activeSpaceId: SpaceId;
  readonly threadSpaceByKey: Readonly<Record<string, SpaceId>>;
}

export interface CreateSpaceInput {
  readonly name: string;
  readonly icon?: string;
  readonly accentColor?: string | undefined;
  readonly themeId?: string | undefined;
  readonly showCodeProjects?: boolean | undefined;
  readonly primaryAppId?: string | null;
  readonly enabledAddons?: readonly string[];
  readonly projectScope?: SpaceProjectScope;
  readonly appScope?: SpaceAppScope;
  readonly threadScope?: SpaceThreadScope;
  readonly browserProfileId?: string | null;
  readonly homeView?: SpaceHomeView;
  readonly pinnedItems?: readonly string[];
  readonly pinnedWebApps?: readonly PinnedWebApp[];
}

export type UpdateSpacePatch = Omit<Partial<Omit<Space, "id">>, "accentColor" | "themeId"> & {
  readonly accentColor?: string | undefined;
  readonly themeId?: string | undefined;
};

export const DEFAULT_SPACE: Space = {
  id: DEFAULT_SPACE_ID,
  name: "Default",
  icon: "home",
  primaryAppId: null,
  enabledAddons: [],
  projectScope: { kind: "all" },
  appScope: { kind: "all" },
  threadScope: { kind: "all" },
  browserProfileId: null,
  homeView: { kind: "default" },
  pinnedItems: [],
  pinnedWebApps: [],
};

function createInitialState(): SpacesState {
  return {
    spaces: [DEFAULT_SPACE],
    activeSpaceId: DEFAULT_SPACE_ID,
    threadSpaceByKey: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function parseProjectScope(value: unknown): SpaceProjectScope {
  if (isRecord(value) && value.kind === "selected" && isStringArray(value.projectKeys)) {
    return { kind: "selected", projectKeys: value.projectKeys };
  }
  return { kind: "all" };
}

function parseAppScope(value: unknown): SpaceAppScope {
  if (isRecord(value) && value.kind === "selected" && isStringArray(value.extensionIds)) {
    return { kind: "selected", extensionIds: value.extensionIds };
  }
  return { kind: "all" };
}

function parseThreadScope(value: unknown): SpaceThreadScope {
  if (isRecord(value) && value.kind === "by-space") {
    return { kind: "by-space" };
  }
  if (isRecord(value) && value.kind === "shared" && isStringArray(value.spaceIds)) {
    return { kind: "shared", spaceIds: value.spaceIds };
  }
  return { kind: "all" };
}

function parseHomeView(value: unknown): SpaceHomeView {
  if (isRecord(value) && value.kind === "app" && typeof value.workspaceMode === "string") {
    return { kind: "app", workspaceMode: value.workspaceMode };
  }
  if (isRecord(value) && value.kind === "project" && typeof value.projectKey === "string") {
    return { kind: "project", projectKey: value.projectKey };
  }
  return { kind: "default" };
}

function parsePinnedWebApps(value: unknown): readonly PinnedWebApp[] {
  if (!Array.isArray(value)) return [];
  const result: PinnedWebApp[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    if (
      typeof entry.id === "string" &&
      entry.id.trim().length > 0 &&
      typeof entry.title === "string" &&
      typeof entry.url === "string" &&
      entry.url.trim().length > 0
    ) {
      result.push({
        id: entry.id,
        title: entry.title.trim() || entry.url,
        url: entry.url.trim(),
      });
    }
  }
  return result;
}

function parseSpace(value: unknown): Space | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.trim().length === 0) return null;
  if (typeof value.name !== "string" || value.name.trim().length === 0) return null;
  const icon = typeof value.icon === "string" && value.icon.length > 0 ? value.icon : "layers";
  const accentColor =
    typeof value.accentColor === "string" && value.accentColor.length > 0
      ? value.accentColor
      : undefined;
  const themeId =
    typeof value.themeId === "string" && value.themeId.length > 0 ? value.themeId : undefined;
  const showCodeProjects =
    typeof value.showCodeProjects === "boolean" ? value.showCodeProjects : undefined;
  const primaryAppId =
    typeof value.primaryAppId === "string" && value.primaryAppId.length > 0
      ? value.primaryAppId
      : null;
  const enabledAddons = isStringArray(value.enabledAddons) ? value.enabledAddons : [];
  const browserProfileId =
    typeof value.browserProfileId === "string" && value.browserProfileId.length > 0
      ? value.browserProfileId
      : null;
  const pinnedItems = isStringArray(value.pinnedItems) ? value.pinnedItems : [];
  const pinnedWebApps = parsePinnedWebApps(value.pinnedWebApps);
  return {
    id: value.id,
    name: value.name,
    icon,
    ...(accentColor !== undefined ? { accentColor } : {}),
    ...(themeId !== undefined ? { themeId } : {}),
    ...(showCodeProjects !== undefined ? { showCodeProjects } : {}),
    primaryAppId,
    enabledAddons,
    projectScope: parseProjectScope(value.projectScope),
    appScope: parseAppScope(value.appScope),
    threadScope: parseThreadScope(value.threadScope),
    browserProfileId,
    homeView: parseHomeView(value.homeView),
    pinnedItems,
    pinnedWebApps,
  };
}

function loadPersistedSpacesState(): SpacesState {
  if (typeof window === "undefined") {
    return createInitialState();
  }
  try {
    const raw = window.localStorage.getItem(SPACES_STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return createInitialState();

    const parsedSpaces = Array.isArray(parsed.spaces)
      ? parsed.spaces.map(parseSpace).filter((space): space is Space => space !== null)
      : [];
    const hasDefault = parsedSpaces.some((space) => space.id === DEFAULT_SPACE_ID);
    const spaces = hasDefault ? parsedSpaces : [DEFAULT_SPACE, ...parsedSpaces];

    const rawActiveSpaceId =
      typeof parsed.activeSpaceId === "string" ? parsed.activeSpaceId : DEFAULT_SPACE_ID;
    const activeSpaceId = spaces.some((space) => space.id === rawActiveSpaceId)
      ? rawActiveSpaceId
      : DEFAULT_SPACE_ID;

    const threadSpaceByKey: Record<string, SpaceId> = {};
    if (isRecord(parsed.threadSpaceByKey)) {
      const validSpaceIds = new Set(spaces.map((space) => space.id));
      for (const [key, spaceId] of Object.entries(parsed.threadSpaceByKey)) {
        if (typeof spaceId === "string" && validSpaceIds.has(spaceId)) {
          threadSpaceByKey[key] = spaceId;
        }
      }
    }

    return { spaces, activeSpaceId, threadSpaceByKey };
  } catch {
    return createInitialState();
  }
}

const SPACES_PERSIST_DEBOUNCE_MS = 250;
let pendingSpacesPersist: SpacesState | null = null;
let spacesPersistTimer: ReturnType<typeof setTimeout> | null = null;

function persistSpacesState(state: SpacesState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SPACES_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function flushPersistedSpacesState(): void {
  if (spacesPersistTimer !== null) {
    clearTimeout(spacesPersistTimer);
    spacesPersistTimer = null;
  }
  if (pendingSpacesPersist === null) return;
  const snapshot = pendingSpacesPersist;
  pendingSpacesPersist = null;
  persistSpacesState(snapshot);
}

function schedulePersistSpacesState(state: SpacesState): void {
  if (typeof window === "undefined") return;
  pendingSpacesPersist = state;
  if (spacesPersistTimer !== null) {
    clearTimeout(spacesPersistTimer);
  }
  spacesPersistTimer = setTimeout(flushPersistedSpacesState, SPACES_PERSIST_DEBOUNCE_MS);
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPersistedSpacesState);
}

function generateSpaceId(name: string, existingIds: ReadonlySet<string>): SpaceId {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 24) || "space";
  if (!existingIds.has(slug)) return slug;
  for (let suffix = 2; suffix < 10_000; suffix += 1) {
    const candidate = `${slug}-${suffix}`;
    if (!existingIds.has(candidate)) return candidate;
  }
  return `${slug}-${Date.now()}`;
}

export const useSpacesStore = create<SpacesState>(() => loadPersistedSpacesState());

useSpacesStore.subscribe((state) => {
  schedulePersistSpacesState(state);
});

export function getActiveSpace(state: SpacesState = useSpacesStore.getState()): Space {
  return (
    state.spaces.find((space) => space.id === state.activeSpaceId) ??
    state.spaces[0] ??
    DEFAULT_SPACE
  );
}

export function setActiveSpaceId(spaceId: SpaceId): void {
  useSpacesStore.setState((state) => {
    if (state.activeSpaceId === spaceId) return state;
    if (!state.spaces.some((space) => space.id === spaceId)) return state;
    return { ...state, activeSpaceId: spaceId };
  });
}

export function createSpace(input: CreateSpaceInput): Space {
  const trimmedName = input.name.trim() || "Untitled Space";
  let created: Space | null = null;
  useSpacesStore.setState((state) => {
    const existingIds = new Set(state.spaces.map((space) => space.id));
    const id = generateSpaceId(trimmedName, existingIds);
    const space: Space = {
      id,
      name: trimmedName,
      icon: input.icon && input.icon.length > 0 ? input.icon : "layers",
      ...(input.accentColor ? { accentColor: input.accentColor } : {}),
      ...(input.themeId ? { themeId: input.themeId } : {}),
      ...(input.showCodeProjects !== undefined ? { showCodeProjects: input.showCodeProjects } : {}),
      primaryAppId: input.primaryAppId ?? null,
      enabledAddons: input.enabledAddons ? [...new Set(input.enabledAddons)] : [],
      projectScope: input.projectScope ?? { kind: "selected", projectKeys: [] },
      appScope: input.appScope ?? { kind: "all" },
      threadScope: input.threadScope ?? { kind: "by-space" },
      browserProfileId: input.browserProfileId ?? null,
      homeView: input.homeView ?? { kind: "default" },
      pinnedItems: input.pinnedItems ?? [],
      pinnedWebApps: input.pinnedWebApps ? [...input.pinnedWebApps] : [],
    };
    created = space;
    return {
      ...state,
      spaces: [...state.spaces, space],
    };
  });
  return created!;
}

export function updateSpace(spaceId: SpaceId, patch: UpdateSpacePatch): void {
  useSpacesStore.setState((state) => {
    const index = state.spaces.findIndex((space) => space.id === spaceId);
    if (index === -1) return state;
    const current = state.spaces[index]!;
    const nextName = patch.name !== undefined ? patch.name.trim() || current.name : current.name;
    const { accentColor: patchAccentColor, themeId: patchThemeId, ...restPatch } = patch;
    const nextAccentColor =
      "accentColor" in patch
        ? patchAccentColor && patchAccentColor.length > 0
          ? patchAccentColor
          : undefined
        : current.accentColor;
    const nextThemeId =
      "themeId" in patch
        ? patchThemeId && patchThemeId.length > 0
          ? patchThemeId
          : undefined
        : current.themeId;
    const {
      accentColor: _removedAccent,
      themeId: _removedThemeId,
      ...currentWithoutOptionals
    } = current;
    const updated: Space = {
      ...currentWithoutOptionals,
      ...restPatch,
      id: current.id,
      name: nextName,
      ...(nextAccentColor !== undefined ? { accentColor: nextAccentColor } : {}),
      ...(nextThemeId !== undefined ? { themeId: nextThemeId } : {}),
    };
    const nextSpaces = [...state.spaces];
    nextSpaces[index] = updated;
    return { ...state, spaces: nextSpaces };
  });
}

export function deleteSpace(spaceId: SpaceId): void {
  if (spaceId === DEFAULT_SPACE_ID) return;
  useSpacesStore.setState((state) => {
    if (!state.spaces.some((space) => space.id === spaceId)) return state;
    const nextSpaces = state.spaces.filter((space) => space.id !== spaceId);
    const nextThreadSpaceByKey: Record<string, SpaceId> = {};
    for (const [key, ownerId] of Object.entries(state.threadSpaceByKey)) {
      if (ownerId !== spaceId) {
        nextThreadSpaceByKey[key] = ownerId;
      }
    }
    return {
      spaces: nextSpaces,
      activeSpaceId: state.activeSpaceId === spaceId ? DEFAULT_SPACE_ID : state.activeSpaceId,
      threadSpaceByKey: nextThreadSpaceByKey,
    };
  });
}

export function duplicateSpace(spaceId: SpaceId): Space | null {
  const source = useSpacesStore.getState().spaces.find((space) => space.id === spaceId);
  if (!source) return null;
  return createSpace({
    name: `${source.name} Copy`,
    icon: source.icon,
    ...(source.accentColor !== undefined ? { accentColor: source.accentColor } : {}),
    ...(source.themeId !== undefined ? { themeId: source.themeId } : {}),
    ...(source.showCodeProjects !== undefined ? { showCodeProjects: source.showCodeProjects } : {}),
    primaryAppId: source.primaryAppId,
    enabledAddons: [...source.enabledAddons],
    projectScope:
      source.projectScope.kind === "selected"
        ? { kind: "selected", projectKeys: [...source.projectScope.projectKeys] }
        : { kind: "all" },
    appScope:
      source.appScope.kind === "selected"
        ? { kind: "selected", extensionIds: [...source.appScope.extensionIds] }
        : { kind: "all" },
    threadScope:
      source.threadScope.kind === "shared"
        ? { kind: "shared", spaceIds: [...source.threadScope.spaceIds] }
        : source.threadScope,
    browserProfileId: source.browserProfileId,
    homeView: source.homeView,
    pinnedItems: [...source.pinnedItems],
    pinnedWebApps: source.pinnedWebApps.map((app) => ({ ...app })),
  });
}

export function tagThreadToSpace(threadKey: string, spaceId?: SpaceId): void {
  useSpacesStore.setState((state) => {
    const resolvedSpaceId = spaceId ?? state.activeSpaceId;
    if (!state.spaces.some((space) => space.id === resolvedSpaceId)) return state;
    if (state.threadSpaceByKey[threadKey] === resolvedSpaceId) return state;
    return {
      ...state,
      threadSpaceByKey: {
        ...state.threadSpaceByKey,
        [threadKey]: resolvedSpaceId,
      },
    };
  });
}

export function filterWorkspaceModeSlotsForSpace<T extends { readonly extensionId: string }>(
  slots: readonly T[],
  space: Space,
): readonly T[] {
  if (space.appScope.kind === "all") return slots;
  const allowed = new Set(space.appScope.extensionIds);
  return slots.filter((slot) => allowed.has(slot.extensionId));
}

export function isNonCodeSpace(space: Space): boolean {
  return space.projectScope.kind === "selected" && space.projectScope.projectKeys.length === 0;
}

export function isThreadVisibleInSpace(
  thread: {
    readonly environmentId: string;
    readonly id: string;
    readonly projectId: string;
  },
  space: Space,
  threadSpaceByKey: Readonly<Record<string, SpaceId>>,
): boolean {
  const threadKey = `${thread.environmentId}:${thread.id}`;
  const projectKey = `${thread.environmentId}:${thread.projectId}`;
  const ownerSpaceId = threadSpaceByKey[threadKey];
  const inSelectedProject =
    space.projectScope.kind === "selected" && space.projectScope.projectKeys.includes(projectKey);

  if (ownerSpaceId === space.id) return true;

  if (space.threadScope.kind === "all") {
    return space.projectScope.kind === "all" || inSelectedProject;
  }

  if (ownerSpaceId === undefined && space.id === DEFAULT_SPACE_ID) return true;
  if (inSelectedProject) return true;

  if (space.threadScope.kind === "shared") {
    const effectiveOwner = ownerSpaceId ?? DEFAULT_SPACE_ID;
    return space.threadScope.spaceIds.includes(effectiveOwner);
  }

  return false;
}

export type SpaceDialogRequest =
  | { readonly mode: "create" }
  | { readonly mode: "edit"; readonly spaceId: SpaceId }
  | null;

interface SpaceDialogState {
  readonly request: SpaceDialogRequest;
}

export const useSpaceDialogStore = create<SpaceDialogState>(() => ({
  request: null,
}));

export function openNewSpaceDialog(): void {
  useSpaceDialogStore.setState({ request: { mode: "create" } });
}

export function openEditSpaceDialog(spaceId: SpaceId): void {
  useSpaceDialogStore.setState({ request: { mode: "edit", spaceId } });
}

export function closeSpaceDialog(): void {
  useSpaceDialogStore.setState({ request: null });
}

export function deriveWebAppId(url: string): string {
  const trimmed = url.trim();
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    return `web:${host || trimmed.toLowerCase()}`;
  } catch {
    return `web:${trimmed.toLowerCase()}`;
  }
}

export function pinWebAppToActiveSpace(input: {
  readonly title?: string | undefined;
  readonly url: string;
}): PinnedWebApp | null {
  const trimmedUrl = input.url.trim();
  if (!trimmedUrl) return null;
  const normalizedUrl = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`;
  const id = deriveWebAppId(normalizedUrl);
  let fallbackTitle = normalizedUrl;
  try {
    fallbackTitle = new URL(normalizedUrl).hostname.replace(/^www\./i, "") || normalizedUrl;
  } catch {
    // Keep raw URL fallback when hostname cannot be parsed.
  }
  const app: PinnedWebApp = {
    id,
    title: input.title?.trim() || fallbackTitle,
    url: normalizedUrl,
  };
  useSpacesStore.setState((state) => {
    const index = state.spaces.findIndex((space) => space.id === state.activeSpaceId);
    if (index === -1) return state;
    const current = state.spaces[index]!;
    const existingIndex = current.pinnedWebApps.findIndex((entry) => entry.id === id);
    const nextPinnedWebApps =
      existingIndex === -1
        ? [...current.pinnedWebApps, app]
        : current.pinnedWebApps.map((entry, idx) => (idx === existingIndex ? app : entry));
    const nextSpaces = [...state.spaces];
    nextSpaces[index] = { ...current, pinnedWebApps: nextPinnedWebApps };
    return { ...state, spaces: nextSpaces };
  });
  return app;
}

export function unpinWebAppFromActiveSpace(webAppId: string): void {
  useSpacesStore.setState((state) => {
    const index = state.spaces.findIndex((space) => space.id === state.activeSpaceId);
    if (index === -1) return state;
    const current = state.spaces[index]!;
    const nextPinnedWebApps = current.pinnedWebApps.filter((entry) => entry.id !== webAppId);
    if (nextPinnedWebApps.length === current.pinnedWebApps.length) return state;
    const nextSpaces = [...state.spaces];
    nextSpaces[index] = { ...current, pinnedWebApps: nextPinnedWebApps };
    return { ...state, spaces: nextSpaces };
  });
}
