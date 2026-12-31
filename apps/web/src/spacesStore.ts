import {
  SPACE_CHAT_PROMINENCE_MODES,
  SPACE_OMNI_BAR_MODES,
  SPACE_SIDEBAR_SECTION_IDS,
  SPACE_TOP_BAR_MODES,
  type SpaceChatProminence,
  type SpaceOmniBarMode,
  type SpaceSidebarSectionId,
  type SpaceTopBarMode,
} from "@t3tools/shared/sandboxCustomizationGuide";
import { create } from "zustand";

export type { SpaceChatProminence, SpaceOmniBarMode, SpaceSidebarSectionId, SpaceTopBarMode };

export type SpaceId = string;

export const DEFAULT_SPACE_ID: SpaceId = "default";
export const SPACES_STORAGE_KEY = "sandbox:spaces:v1";
export const SAVED_SPACE_TEMPLATES_STORAGE_KEY = "sandbox:space-templates:v1";
export const GLOBAL_THEME_BACKUP_KEY = "sandbox:global-theme:v1";

export interface SpaceSidebarSectionConfig {
  readonly id: SpaceSidebarSectionId;
  readonly visible: boolean;
}

export type SpaceGlanceKind =
  | "focus-timer"
  | "goal"
  | "next-event"
  | "cross-space-status"
  | "widget";

export interface SpaceGlanceConfig {
  readonly id: string;
  readonly kind: SpaceGlanceKind;
  readonly label?: string | undefined;
  readonly detail?: string | undefined;
  readonly spaceId?: SpaceId | undefined;
  readonly widgetId?: string | undefined;
}

export interface SpaceHomeGridConfig {
  readonly main: readonly string[];
  readonly side: readonly string[];
  readonly showRecentStrip: boolean;
}

export interface SpaceLayoutConfig {
  readonly omniBarMode: SpaceOmniBarMode;
  readonly sidebarSections: readonly SpaceSidebarSectionConfig[];
  readonly pinnedGlances: readonly SpaceGlanceConfig[];
  readonly chatProminence: SpaceChatProminence;
  readonly autoTuckImmersive: boolean;
  readonly topBarMode: SpaceTopBarMode;
  readonly homeGrid: SpaceHomeGridConfig;
}

export type SpaceLayoutPatch = Partial<
  Omit<SpaceLayoutConfig, "homeGrid"> & {
    readonly homeGrid?: Partial<SpaceHomeGridConfig>;
  }
>;

export const DEFAULT_SIDEBAR_SECTIONS: readonly SpaceSidebarSectionConfig[] = [
  { id: "views", visible: true },
  { id: "dock", visible: true },
  { id: "glances", visible: true },
  { id: "tabs", visible: true },
  { id: "projects", visible: true },
  { id: "openApps", visible: false },
  { id: "chats", visible: true },
];

export const DEFAULT_SPACE_LAYOUT: SpaceLayoutConfig = {
  omniBarMode: "button",
  sidebarSections: DEFAULT_SIDEBAR_SECTIONS,
  pinnedGlances: [],
  chatProminence: "primary",
  autoTuckImmersive: true,
  topBarMode: "quiet",
  homeGrid: {
    main: ["apps"],
    side: [],
    showRecentStrip: true,
  },
};

export const SPACE_LAYOUT_PRESETS: Readonly<Record<string, SpaceLayoutConfig>> = {
  // oxlint-disable t3code/no-untranslated-copy -- user-editable default Space preset labels persisted to localStorage
  coding: {
    omniBarMode: "button",
    sidebarSections: [
      { id: "dock", visible: true },
      { id: "tabs", visible: true },
      { id: "projects", visible: true },
      { id: "chats", visible: true },
      { id: "glances", visible: true },
      { id: "views", visible: false },
      { id: "openApps", visible: false },
    ],
    pinnedGlances: [],
    chatProminence: "primary",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: ["apps"],
      side: [],
      showRecentStrip: true,
    },
  },
  design: {
    omniBarMode: "button",
    sidebarSections: [
      { id: "dock", visible: true },
      { id: "tabs", visible: true },
      { id: "projects", visible: true },
      { id: "glances", visible: true },
      { id: "chats", visible: true },
      { id: "views", visible: false },
      { id: "openApps", visible: false },
    ],
    pinnedGlances: [],
    chatProminence: "grouped",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: ["apps"],
      side: ["widget:focus-timer"],
      showRecentStrip: true,
    },
  },
  writing: {
    omniBarMode: "button",
    sidebarSections: [
      { id: "dock", visible: true },
      { id: "tabs", visible: true },
      { id: "projects", visible: true },
      { id: "glances", visible: true },
      { id: "chats", visible: true },
      { id: "views", visible: false },
      { id: "openApps", visible: false },
    ],
    pinnedGlances: [
      {
        id: "glance:writing-goal",
        kind: "goal",
        label: "Today",
        widgetId: "goal-ring",
      },
    ],
    chatProminence: "grouped",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: ["apps", "widget:quick-note"],
      side: ["widget:goal-ring", "widget:focus-timer"],
      showRecentStrip: true,
    },
  },
  "daily-focus": {
    omniBarMode: "button",
    sidebarSections: [
      { id: "views", visible: true },
      { id: "glances", visible: true },
      { id: "tabs", visible: true },
      { id: "dock", visible: false },
      { id: "projects", visible: false },
      { id: "chats", visible: true },
      { id: "openApps", visible: false },
    ],
    pinnedGlances: [
      {
        id: "glance:focus-next",
        kind: "next-event",
        label: "Next",
        detail: "Team sync 10:00",
      },
      {
        id: "glance:focus-timer",
        kind: "focus-timer",
        label: "Focus Timer",
        widgetId: "focus-timer",
      },
    ],
    chatProminence: "collapsed",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: ["widget:top3", "widget:quick-note"],
      side: ["widget:goal-ring", "widget:countdown"],
      showRecentStrip: true,
    },
  },
  personal: {
    omniBarMode: "button",
    sidebarSections: [
      { id: "dock", visible: true },
      { id: "glances", visible: true },
      { id: "tabs", visible: true },
      { id: "projects", visible: false },
      { id: "views", visible: false },
      { id: "openApps", visible: false },
      { id: "chats", visible: true },
    ],
    pinnedGlances: [
      {
        id: "glance:personal-timer",
        kind: "focus-timer",
        label: "Focus Timer",
        widgetId: "focus-timer",
      },
    ],
    chatProminence: "collapsed",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: ["widget:top3", "widget:quick-note"],
      side: ["widget:goal-ring", "widget:countdown"],
      showRecentStrip: true,
    },
  },
  "reading-room": {
    omniBarMode: "button",
    sidebarSections: [
      { id: "views", visible: true },
      { id: "glances", visible: true },
      { id: "tabs", visible: true },
      { id: "dock", visible: false },
      { id: "projects", visible: false },
      { id: "chats", visible: false },
      { id: "openApps", visible: false },
    ],
    pinnedGlances: [],
    chatProminence: "hidden",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: ["widget:top3", "widget:quick-note"],
      side: ["widget:goal-ring"],
      showRecentStrip: true,
    },
  },
  "study-hall": {
    omniBarMode: "button",
    sidebarSections: [
      { id: "views", visible: true },
      { id: "dock", visible: true },
      { id: "glances", visible: true },
      { id: "tabs", visible: true },
      { id: "projects", visible: true },
      { id: "chats", visible: true },
      { id: "openApps", visible: false },
    ],
    pinnedGlances: [
      {
        id: "glance:study-countdown",
        kind: "widget",
        label: "Exam",
        widgetId: "countdown",
      },
      {
        id: "glance:study-timer",
        kind: "focus-timer",
        label: "Pomodoro",
        widgetId: "focus-timer",
      },
    ],
    chatProminence: "grouped",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: ["widget:top3", "apps"],
      side: ["widget:countdown", "widget:focus-timer"],
      showRecentStrip: true,
    },
  },
  learning: {
    omniBarMode: "button",
    sidebarSections: [
      { id: "dock", visible: true },
      { id: "glances", visible: true },
      { id: "tabs", visible: true },
      { id: "projects", visible: true },
      { id: "chats", visible: true },
      { id: "views", visible: false },
      { id: "openApps", visible: false },
    ],
    pinnedGlances: [],
    chatProminence: "grouped",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: ["widget:top3", "widget:quick-note"],
      side: ["widget:countdown", "widget:focus-timer"],
      showRecentStrip: true,
    },
  },
  blank: {
    omniBarMode: "button",
    sidebarSections: [
      { id: "dock", visible: true },
      { id: "tabs", visible: true },
      { id: "projects", visible: false },
      { id: "glances", visible: true },
      { id: "chats", visible: false },
      { id: "views", visible: false },
      { id: "openApps", visible: false },
    ],
    pinnedGlances: [],
    chatProminence: "hidden",
    autoTuckImmersive: true,
    topBarMode: "quiet",
    homeGrid: {
      main: [],
      side: [],
      showRecentStrip: false,
    },
  },
  // oxlint-enable t3code/no-untranslated-copy
};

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
  readonly templateId?: string | undefined;
  readonly layout?: SpaceLayoutConfig | undefined;
  readonly previousLayout?: SpaceLayoutConfig | undefined;
  readonly defaultLayout?: SpaceLayoutConfig | undefined;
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
  readonly templateId?: string | undefined;
  readonly layout?: SpaceLayoutConfig | undefined;
  readonly defaultLayout?: SpaceLayoutConfig | undefined;
}

export type UpdateSpacePatch = Omit<
  Partial<Omit<Space, "id">>,
  "accentColor" | "themeId" | "templateId"
> & {
  readonly accentColor?: string | undefined;
  readonly themeId?: string | undefined;
  readonly templateId?: string | undefined;
};

export interface SavedSpaceTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly icon: string;
  readonly accentColor?: string | undefined;
  readonly themeId?: string | undefined;
  readonly showCodeProjects: boolean;
  readonly primaryAppId: string | null;
  readonly enabledAddons: readonly string[];
  readonly pinnedWebApps: readonly PinnedWebApp[];
  readonly layout: SpaceLayoutConfig;
  readonly createdAt: string;
}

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

function normalizeSidebarSections(
  raw: readonly SpaceSidebarSectionConfig[] | undefined,
): readonly SpaceSidebarSectionConfig[] {
  const seen = new Set<SpaceSidebarSectionId>();
  const result: SpaceSidebarSectionConfig[] = [];
  if (raw) {
    for (const entry of raw) {
      if (
        (SPACE_SIDEBAR_SECTION_IDS as readonly string[]).includes(entry.id) &&
        !seen.has(entry.id)
      ) {
        seen.add(entry.id);
        result.push({ id: entry.id, visible: Boolean(entry.visible) });
      }
    }
  }
  for (const fallback of DEFAULT_SIDEBAR_SECTIONS) {
    if (!seen.has(fallback.id)) {
      result.push(fallback);
    }
  }
  return result;
}

function parseGlanceConfig(value: unknown): SpaceGlanceConfig | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.trim().length === 0) return null;
  const kind = value.kind;
  if (
    kind !== "focus-timer" &&
    kind !== "goal" &&
    kind !== "next-event" &&
    kind !== "cross-space-status" &&
    kind !== "widget"
  ) {
    return null;
  }
  return {
    id: value.id,
    kind,
    ...(typeof value.label === "string" && value.label.trim() ? { label: value.label } : {}),
    ...(typeof value.detail === "string" && value.detail.trim() ? { detail: value.detail } : {}),
    ...(typeof value.spaceId === "string" && value.spaceId.trim()
      ? { spaceId: value.spaceId }
      : {}),
    ...(typeof value.widgetId === "string" && value.widgetId.trim()
      ? { widgetId: value.widgetId }
      : {}),
  };
}

function parseSpaceLayout(value: unknown): SpaceLayoutConfig | undefined {
  if (!isRecord(value)) return undefined;
  const omniBarMode: SpaceOmniBarMode =
    typeof value.omniBarMode === "string" &&
    (SPACE_OMNI_BAR_MODES as readonly string[]).includes(value.omniBarMode)
      ? (value.omniBarMode as SpaceOmniBarMode)
      : DEFAULT_SPACE_LAYOUT.omniBarMode;
  const rawSections: SpaceSidebarSectionConfig[] = [];
  if (Array.isArray(value.sidebarSections)) {
    for (const entry of value.sidebarSections) {
      if (isRecord(entry) && typeof entry.id === "string" && typeof entry.visible === "boolean") {
        if ((SPACE_SIDEBAR_SECTION_IDS as readonly string[]).includes(entry.id)) {
          rawSections.push({ id: entry.id as SpaceSidebarSectionId, visible: entry.visible });
        }
      }
    }
  }
  const pinnedGlances = Array.isArray(value.pinnedGlances)
    ? value.pinnedGlances.map(parseGlanceConfig).filter((g): g is SpaceGlanceConfig => g !== null)
    : [];
  const chatProminence: SpaceChatProminence =
    typeof value.chatProminence === "string" &&
    (SPACE_CHAT_PROMINENCE_MODES as readonly string[]).includes(value.chatProminence)
      ? (value.chatProminence as SpaceChatProminence)
      : DEFAULT_SPACE_LAYOUT.chatProminence;
  const autoTuckImmersive =
    typeof value.autoTuckImmersive === "boolean"
      ? value.autoTuckImmersive
      : DEFAULT_SPACE_LAYOUT.autoTuckImmersive;
  const topBarMode: SpaceTopBarMode =
    typeof value.topBarMode === "string" &&
    (SPACE_TOP_BAR_MODES as readonly string[]).includes(value.topBarMode)
      ? (value.topBarMode as SpaceTopBarMode)
      : DEFAULT_SPACE_LAYOUT.topBarMode;
  const homeGridRaw = isRecord(value.homeGrid) ? value.homeGrid : {};
  const homeGrid: SpaceHomeGridConfig = {
    main: isStringArray(homeGridRaw.main)
      ? [...homeGridRaw.main]
      : [...DEFAULT_SPACE_LAYOUT.homeGrid.main],
    side: isStringArray(homeGridRaw.side)
      ? [...homeGridRaw.side]
      : [...DEFAULT_SPACE_LAYOUT.homeGrid.side],
    showRecentStrip:
      typeof homeGridRaw.showRecentStrip === "boolean"
        ? homeGridRaw.showRecentStrip
        : DEFAULT_SPACE_LAYOUT.homeGrid.showRecentStrip,
  };
  return {
    omniBarMode,
    sidebarSections: normalizeSidebarSections(rawSections),
    pinnedGlances,
    chatProminence,
    autoTuckImmersive,
    topBarMode,
    homeGrid,
  };
}

export function cloneSpaceLayout(layout: SpaceLayoutConfig): SpaceLayoutConfig {
  return {
    omniBarMode: layout.omniBarMode,
    sidebarSections: layout.sidebarSections.map((section) => ({ ...section })),
    pinnedGlances: layout.pinnedGlances.map((glance) => ({ ...glance })),
    chatProminence: layout.chatProminence,
    autoTuckImmersive: layout.autoTuckImmersive,
    topBarMode: layout.topBarMode,
    homeGrid: {
      main: [...layout.homeGrid.main],
      side: [...layout.homeGrid.side],
      showRecentStrip: layout.homeGrid.showRecentStrip,
    },
  };
}

export function resolveSpaceLayout(space: Space): SpaceLayoutConfig {
  if (space.layout) {
    return {
      ...space.layout,
      sidebarSections: normalizeSidebarSections(space.layout.sidebarSections),
    };
  }
  const fallbackPreset =
    space.templateId && space.templateId in SPACE_LAYOUT_PRESETS
      ? SPACE_LAYOUT_PRESETS[space.templateId]!
      : isNonCodeSpace(space)
        ? space.primaryAppId === "sandbox.freewrite"
          ? SPACE_LAYOUT_PRESETS.writing!
          : space.primaryAppId === "sandbox.designer"
            ? SPACE_LAYOUT_PRESETS.design!
            : SPACE_LAYOUT_PRESETS.blank!
        : SPACE_LAYOUT_PRESETS.coding!;
  return cloneSpaceLayout(fallbackPreset);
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
  const templateId =
    typeof value.templateId === "string" && value.templateId.length > 0
      ? value.templateId
      : undefined;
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
  const layout = parseSpaceLayout(value.layout);
  const previousLayout = parseSpaceLayout(value.previousLayout);
  const defaultLayout = parseSpaceLayout(value.defaultLayout);
  return {
    id: value.id,
    name: value.name,
    icon,
    ...(accentColor !== undefined ? { accentColor } : {}),
    ...(themeId !== undefined ? { themeId } : {}),
    ...(templateId !== undefined ? { templateId } : {}),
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
    ...(layout ? { layout } : {}),
    ...(previousLayout ? { previousLayout } : {}),
    ...(defaultLayout ? { defaultLayout } : {}),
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
      ...(input.templateId ? { templateId: input.templateId } : {}),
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
      ...(input.layout ? { layout: cloneSpaceLayout(input.layout) } : {}),
      ...(input.defaultLayout
        ? { defaultLayout: cloneSpaceLayout(input.defaultLayout) }
        : input.layout
          ? { defaultLayout: cloneSpaceLayout(input.layout) }
          : {}),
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

export function removeAppFromActiveSpace(
  extensionId: string,
  allInstalledExtensionIds: readonly string[],
): void {
  useSpacesStore.setState((state) => {
    const index = state.spaces.findIndex((space) => space.id === state.activeSpaceId);
    if (index === -1) return state;
    const current = state.spaces[index]!;
    const nextExtensionIds =
      current.appScope.kind === "all"
        ? Array.from(new Set(allInstalledExtensionIds)).filter((id) => id !== extensionId)
        : current.appScope.extensionIds.filter((id) => id !== extensionId);
    if (
      current.appScope.kind === "selected" &&
      nextExtensionIds.length === current.appScope.extensionIds.length
    ) {
      return state;
    }
    const nextSpaces = [...state.spaces];
    nextSpaces[index] = {
      ...current,
      appScope: { kind: "selected", extensionIds: nextExtensionIds },
    };
    return { ...state, spaces: nextSpaces };
  });
}

export function addAppToActiveSpace(extensionId: string): void {
  useSpacesStore.setState((state) => {
    const index = state.spaces.findIndex((space) => space.id === state.activeSpaceId);
    if (index === -1) return state;
    const current = state.spaces[index]!;
    if (current.appScope.kind === "all" || current.appScope.extensionIds.includes(extensionId)) {
      return state;
    }
    const nextSpaces = [...state.spaces];
    nextSpaces[index] = {
      ...current,
      appScope: {
        kind: "selected",
        extensionIds: [...current.appScope.extensionIds, extensionId],
      },
    };
    return { ...state, spaces: nextSpaces };
  });
}

export function updateSpaceLayout(
  spaceId: SpaceId,
  patch: SpaceLayoutPatch,
): SpaceLayoutConfig | null {
  let result: SpaceLayoutConfig | null = null;
  useSpacesStore.setState((state) => {
    const index = state.spaces.findIndex((space) => space.id === spaceId);
    if (index === -1) return state;
    const current = state.spaces[index]!;
    const currentResolved = resolveSpaceLayout(current);
    const nextLayout: SpaceLayoutConfig = {
      omniBarMode: patch.omniBarMode ?? currentResolved.omniBarMode,
      sidebarSections: patch.sidebarSections
        ? normalizeSidebarSections(patch.sidebarSections)
        : currentResolved.sidebarSections,
      pinnedGlances: patch.pinnedGlances
        ? patch.pinnedGlances.map((glance) => ({ ...glance }))
        : currentResolved.pinnedGlances,
      chatProminence: patch.chatProminence ?? currentResolved.chatProminence,
      autoTuckImmersive: patch.autoTuckImmersive ?? currentResolved.autoTuckImmersive,
      topBarMode: patch.topBarMode ?? currentResolved.topBarMode,
      homeGrid: {
        main: patch.homeGrid?.main ? [...patch.homeGrid.main] : [...currentResolved.homeGrid.main],
        side: patch.homeGrid?.side ? [...patch.homeGrid.side] : [...currentResolved.homeGrid.side],
        showRecentStrip:
          patch.homeGrid?.showRecentStrip ?? currentResolved.homeGrid.showRecentStrip,
      },
    };
    result = nextLayout;
    const nextSpaces = [...state.spaces];
    nextSpaces[index] = {
      ...current,
      previousLayout: cloneSpaceLayout(currentResolved),
      defaultLayout: current.defaultLayout ?? cloneSpaceLayout(currentResolved),
      layout: nextLayout,
    };
    return { ...state, spaces: nextSpaces };
  });
  return result;
}

export function undoSpaceLayout(spaceId: SpaceId): boolean {
  let restored = false;
  useSpacesStore.setState((state) => {
    const index = state.spaces.findIndex((space) => space.id === spaceId);
    if (index === -1) return state;
    const current = state.spaces[index]!;
    if (!current.previousLayout) return state;
    restored = true;
    const { previousLayout: targetLayout, ...rest } = current;
    const nextSpaces = [...state.spaces];
    nextSpaces[index] = {
      ...rest,
      layout: cloneSpaceLayout(targetLayout),
    };
    return { ...state, spaces: nextSpaces };
  });
  return restored;
}

export function resetSpaceLayout(spaceId: SpaceId): SpaceLayoutConfig | null {
  let resetTo: SpaceLayoutConfig | null = null;
  useSpacesStore.setState((state) => {
    const index = state.spaces.findIndex((space) => space.id === spaceId);
    if (index === -1) return state;
    const current = state.spaces[index]!;
    const currentResolved = resolveSpaceLayout(current);
    const baseline =
      current.defaultLayout ??
      (current.templateId && current.templateId in SPACE_LAYOUT_PRESETS
        ? SPACE_LAYOUT_PRESETS[current.templateId]!
        : isNonCodeSpace(current)
          ? current.primaryAppId === "sandbox.freewrite"
            ? SPACE_LAYOUT_PRESETS.writing!
            : current.primaryAppId === "sandbox.designer"
              ? SPACE_LAYOUT_PRESETS.design!
              : SPACE_LAYOUT_PRESETS.blank!
          : SPACE_LAYOUT_PRESETS.coding!);
    resetTo = cloneSpaceLayout(baseline);
    const nextSpaces = [...state.spaces];
    nextSpaces[index] = {
      ...current,
      previousLayout: cloneSpaceLayout(currentResolved),
      layout: resetTo,
    };
    return { ...state, spaces: nextSpaces };
  });
  return resetTo;
}

interface CustomizeSpaceDialogState {
  readonly open: boolean;
  readonly spaceId: SpaceId | null;
}

export const useCustomizeSpaceDialogStore = create<CustomizeSpaceDialogState>(() => ({
  open: false,
  spaceId: null,
}));

export function openCustomizeSpaceDialog(spaceId?: SpaceId): void {
  useCustomizeSpaceDialogStore.setState({
    open: true,
    spaceId: spaceId ?? useSpacesStore.getState().activeSpaceId,
  });
}

export function closeCustomizeSpaceDialog(): void {
  useCustomizeSpaceDialogStore.setState({ open: false, spaceId: null });
}

interface SavedSpaceTemplatesState {
  readonly templates: readonly SavedSpaceTemplate[];
}

function parseSavedSpaceTemplate(value: unknown): SavedSpaceTemplate | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id.trim()) return null;
  if (typeof value.name !== "string" || !value.name.trim()) return null;
  const layout = parseSpaceLayout(value.layout);
  if (!layout) return null;
  return {
    id: value.id,
    name: value.name.trim(),
    description: typeof value.description === "string" ? value.description : "",
    icon: typeof value.icon === "string" && value.icon.length > 0 ? value.icon : "layers",
    ...(typeof value.accentColor === "string" && value.accentColor.length > 0
      ? { accentColor: value.accentColor }
      : {}),
    ...(typeof value.themeId === "string" && value.themeId.length > 0
      ? { themeId: value.themeId }
      : {}),
    showCodeProjects: Boolean(value.showCodeProjects),
    primaryAppId:
      typeof value.primaryAppId === "string" && value.primaryAppId.length > 0
        ? value.primaryAppId
        : null,
    enabledAddons: isStringArray(value.enabledAddons) ? value.enabledAddons : [],
    pinnedWebApps: parsePinnedWebApps(value.pinnedWebApps),
    layout,
    createdAt: typeof value.createdAt === "string" ? value.createdAt : new Date().toISOString(),
  };
}

function loadSavedSpaceTemplates(): SavedSpaceTemplatesState {
  if (typeof window === "undefined") return { templates: [] };
  try {
    const raw = window.localStorage.getItem(SAVED_SPACE_TEMPLATES_STORAGE_KEY);
    if (!raw) return { templates: [] };
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { templates: [] };
    return {
      templates: parsed
        .map(parseSavedSpaceTemplate)
        .filter((entry): entry is SavedSpaceTemplate => entry !== null),
    };
  } catch {
    return { templates: [] };
  }
}

export const useSavedSpaceTemplatesStore = create<SavedSpaceTemplatesState>(() =>
  loadSavedSpaceTemplates(),
);

useSavedSpaceTemplatesStore.subscribe((state) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SAVED_SPACE_TEMPLATES_STORAGE_KEY, JSON.stringify(state.templates));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
});

export function buildSpaceTemplatePayload(
  space: Space,
  meta?: { readonly name?: string; readonly description?: string },
): SavedSpaceTemplate {
  const layout = resolveSpaceLayout(space);
  const slug =
    (meta?.name ?? space.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 28) || "template";
  return {
    id: `custom:${slug}-${Date.now().toString(36)}`,
    name: meta?.name?.trim() || `${space.name} Template`,
    description:
      meta?.description?.trim() ||
      // oxlint-disable-next-line t3code/no-untranslated-copy -- persisted template metadata fallback
      `Saved layout from ${space.name} (theme, sidebar, widgets, and pinned sites).`,
    icon: space.icon,
    ...(space.accentColor ? { accentColor: space.accentColor } : {}),
    ...(space.themeId ? { themeId: space.themeId } : {}),
    showCodeProjects: !isNonCodeSpace(space),
    primaryAppId: space.primaryAppId,
    enabledAddons: [...space.enabledAddons],
    pinnedWebApps: space.pinnedWebApps.map((app) => ({ ...app })),
    layout: cloneSpaceLayout(layout),
    createdAt: new Date().toISOString(),
  };
}

export function saveSpaceAsTemplate(
  space: Space,
  meta?: { readonly name?: string; readonly description?: string },
): SavedSpaceTemplate {
  const template = buildSpaceTemplatePayload(space, meta);
  useSavedSpaceTemplatesStore.setState((state) => ({
    templates: [template, ...state.templates],
  }));
  return template;
}

export function deleteSavedSpaceTemplate(templateId: string): void {
  useSavedSpaceTemplatesStore.setState((state) => ({
    templates: state.templates.filter((entry) => entry.id !== templateId),
  }));
}

export function exportSpaceTemplateJson(space: Space): string {
  return JSON.stringify(buildSpaceTemplatePayload(space), null, 2);
}

export function importSpaceTemplateJson(rawJson: string): SavedSpaceTemplate | null {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    const candidate = parseSavedSpaceTemplate(parsed);
    if (!candidate) return null;
    const template: SavedSpaceTemplate = {
      ...candidate,
      id: candidate.id.startsWith("custom:")
        ? candidate.id
        : `custom:${candidate.id}-${Date.now().toString(36)}`,
    };
    useSavedSpaceTemplatesStore.setState((state) => ({
      templates: [template, ...state.templates.filter((entry) => entry.id !== template.id)],
    }));
    return template;
  } catch {
    return null;
  }
}
