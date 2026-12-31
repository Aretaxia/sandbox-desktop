import { msg } from "gt-react";

import {
  createVividThemeColors,
  getThemeDefinition,
  installCustomTheme,
  type ThemeAppearance,
  type ThemeDefinition,
} from "../../themePalette";
import { deriveWebAppId, type PinnedWebApp, type SpaceHomeView } from "../../spacesStore";

export interface DiscoverThemeEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly tier: "official" | "community";
  readonly appearance: ThemeAppearance | "adaptive";
  readonly swatches: readonly [string, string, string, string];
  readonly accentColor: string;
  readonly backgroundHex?: string;
  readonly accentHex?: string;
}

export const OFFICIAL_DISCOVER_THEMES: ReadonlyArray<DiscoverThemeEntry> = [
  {
    id: "default",
    name: "Sandbox Atelier",
    description: msg(
      "Clean, balanced default palette that adapts automatically to light and dark mode.",
    ),
    tier: "official",
    appearance: "adaptive",
    swatches: ["#141518", "#18191d", "#f1eee7", "#d97706"],
    accentColor: "#d97706",
  },
  {
    id: "sandbox-house-burgundy",
    name: "House Burgundy",
    description: msg(
      "Warm espresso and deep burgundy studio theme inspired by the House aesthetic.",
    ),
    tier: "official",
    appearance: "dark",
    swatches: ["#170c10", "#221218", "#3a1d28", "#e07a8f"],
    accentColor: "#e07a8f",
    backgroundHex: "#170c10",
    accentHex: "#e07a8f",
  },
  {
    id: "sandbox-warm-paper",
    name: "Warm Paper",
    description: msg(
      "Calm cream paper and warm terracotta ink designed for Freewrite and long-form reading.",
    ),
    tier: "official",
    appearance: "light",
    swatches: ["#f7f2e7", "#efe7d6", "#e4d8c0", "#b85d38"],
    accentColor: "#b85d38",
    backgroundHex: "#f7f2e7",
    accentHex: "#b85d38",
  },
  {
    id: "sandbox-midnight-ink",
    name: "Midnight Ink",
    description: msg(
      "Deep obsidian-navy canvas with crisp sky accents built for focused coding sessions.",
    ),
    tier: "official",
    appearance: "dark",
    swatches: ["#0d111a", "#141b29", "#1d273b", "#60a5fa"],
    accentColor: "#60a5fa",
    backgroundHex: "#0d111a",
    accentHex: "#60a5fa",
  },
  {
    id: "sandbox-sage-forest",
    name: "Sage Forest",
    description: msg(
      "Muted botanical slate and soft emerald accents for calm personal workspaces.",
    ),
    tier: "official",
    appearance: "dark",
    swatches: ["#101714", "#17221d", "#22332c", "#5ec29b"],
    accentColor: "#5ec29b",
    backgroundHex: "#101714",
    accentHex: "#5ec29b",
  },
];

export function ensureDiscoverThemeInstalled(theme: DiscoverThemeEntry): string {
  if (theme.id === "default") return "system";
  const existing = getThemeDefinition(theme.id);
  if (existing) return existing.id;
  const appearance: ThemeAppearance = theme.appearance === "light" ? "light" : "dark";
  const colors = createVividThemeColors(
    appearance,
    theme.backgroundHex ?? theme.swatches[0],
    theme.accentHex ?? theme.accentColor,
  );
  const definition: ThemeDefinition = {
    id: theme.id,
    label: theme.name,
    appearance,
    colors,
  };
  const installed = installCustomTheme(definition);
  return installed.id;
}

export function ensureDiscoverThemeById(themeId: string): string {
  const match = OFFICIAL_DISCOVER_THEMES.find((entry) => entry.id === themeId);
  if (match) return ensureDiscoverThemeInstalled(match);
  return themeId;
}

export interface SpaceTemplateEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly tier: "official" | "community";
  readonly icon: string;
  readonly accentColor: string;
  readonly themeId: string;
  readonly themeName: string;
  readonly showCodeProjects: boolean;
  readonly layoutPresetId?: string;
  readonly preferredWorkspaceMode?: string;
  readonly recommendedExtensionId?: string;
  readonly recommendedExtensionName?: string;
  readonly pinnedSites: ReadonlyArray<{ readonly title: string; readonly url: string }>;
  readonly highlights: ReadonlyArray<string>;
}

export interface StarterWidgetCatalogEntry {
  readonly id:
    | "top3"
    | "focus-timer"
    | "goal-ring"
    | "quick-note"
    | "countdown"
    | "cross-space-status";
  readonly name: string;
  readonly description: string;
  readonly defaultPlacement: "main" | "side";
  readonly supportsGlance: boolean;
}

export const OFFICIAL_STARTER_WIDGETS: ReadonlyArray<StarterWidgetCatalogEntry> = [
  {
    id: "top3",
    name: "Today's Top 3",
    description: msg("Calm daily task checklist capped to keep focus clear."),
    defaultPlacement: "main",
    supportsGlance: false,
  },
  {
    id: "quick-note",
    name: "Quick Capture",
    description: msg("Fast scratchpad for thoughts, links, and rough ideas."),
    defaultPlacement: "main",
    supportsGlance: false,
  },
  {
    id: "focus-timer",
    name: "Focus Timer",
    description: msg("25-minute timer usable as a Home card, topbar pill, or sidebar glance."),
    defaultPlacement: "side",
    supportsGlance: true,
  },
  {
    id: "goal-ring",
    name: "Goal Ring",
    description: msg("Track books read, daily words, or habits with a crisp progress ring."),
    defaultPlacement: "side",
    supportsGlance: true,
  },
  {
    id: "countdown",
    name: "Countdown",
    description: msg("Days remaining to an exam, deadline, or launch milestone."),
    defaultPlacement: "side",
    supportsGlance: true,
  },
  {
    id: "cross-space-status",
    name: "Cross-Space Status",
    description: msg("Live running, waiting, and done summary from another Space."),
    defaultPlacement: "side",
    supportsGlance: true,
  },
];

export const OFFICIAL_SPACE_TEMPLATES: ReadonlyArray<SpaceTemplateEntry> = [
  {
    id: "template-build-mode",
    name: "Build Mode",
    description: msg(
      "Full software engineering Space with code projects, threads, browser preview, and LiveUI.",
    ),
    tier: "official",
    icon: "code",
    accentColor: "#60a5fa",
    themeId: "sandbox-midnight-ink",
    themeName: "Midnight Ink",
    showCodeProjects: true,
    layoutPresetId: "coding",
    recommendedExtensionId: "sandbox.design",
    recommendedExtensionName: "LiveUI",
    pinnedSites: [{ title: msg("GitHub"), url: "https://github.com" }],
    highlights: [
      msg("Full projects & code threads sidebar"),
      msg("Midnight Ink focus palette"),
      msg("Pairs with LiveUI for visual editing"),
    ],
  },
  {
    id: "template-writers-studio",
    name: "Writer's Studio",
    description: msg(
      "Distraction-free writing environment centered on Freewrite with Warm Paper styling.",
    ),
    tier: "official",
    icon: "book",
    accentColor: "#b85d38",
    themeId: "sandbox-warm-paper",
    themeName: "Warm Paper",
    showCodeProjects: false,
    layoutPresetId: "writing",
    preferredWorkspaceMode: "freewrite",
    recommendedExtensionId: "sandbox.freewrite",
    recommendedExtensionName: "Freewrite",
    pinnedSites: [],
    highlights: [
      msg("Opens directly into Freewrite"),
      msg("Warm Paper editorial theme"),
      msg("Clean sidebar with code repos hidden"),
    ],
  },
  {
    id: "template-designers-desk",
    name: "Designer's Desk",
    description: msg(
      "Visual craft workspace pairing the Designer canvas with House Burgundy and design references.",
    ),
    tier: "official",
    icon: "palette",
    accentColor: "#e07a8f",
    themeId: "sandbox-house-burgundy",
    themeName: "House Burgundy",
    showCodeProjects: false,
    layoutPresetId: "design",
    preferredWorkspaceMode: "designer",
    recommendedExtensionId: "sandbox.designer",
    recommendedExtensionName: "Designer",
    pinnedSites: [
      { title: msg("Figma"), url: "https://figma.com" },
      { title: msg("Mobbin"), url: "https://mobbin.com" },
    ],
    highlights: [
      msg("Designer studio canvas ready"),
      msg("House Burgundy dark palette"),
      msg("Figma & Mobbin pinned to dock"),
    ],
  },
  {
    id: "template-personal-workspace",
    name: "Personal Workspace",
    description: msg(
      "Calm Notion-style daily hub for notes, chats, and your favorite web tools without dev clutter.",
    ),
    tier: "official",
    icon: "home",
    accentColor: "#5ec29b",
    themeId: "sandbox-sage-forest",
    themeName: "Sage Forest",
    showCodeProjects: false,
    layoutPresetId: "personal",
    pinnedSites: [
      { title: msg("Linear"), url: "https://linear.app" },
      { title: msg("Calendar"), url: "https://calendar.google.com" },
    ],
    highlights: [
      msg("Sage Forest calm theme"),
      msg("Clean sidebar focused on Apps, Tabs & Chats"),
      msg("Linear & Calendar pinned to dock"),
    ],
  },
  {
    id: "template-daily-focus",
    name: "Daily Focus",
    description: msg(
      "Notion Life OS & Obsidian Dashboard++ inspired daily hub with Top 3, Quick Capture, Goal Ring, and Focus Timer.",
    ),
    tier: "official",
    icon: "home",
    accentColor: "#f59e0b",
    themeId: "sandbox-warm-paper",
    themeName: "Warm Paper",
    showCodeProjects: false,
    layoutPresetId: "daily-focus",
    preferredWorkspaceMode: "daily-focus",
    recommendedExtensionId: "sandbox.daily-focus",
    recommendedExtensionName: "Daily Focus",
    pinnedSites: [{ title: msg("Calendar"), url: "https://calendar.google.com" }],
    highlights: [
      msg("3-zone Home screen with Today's Top 3 & Quick Capture"),
      msg("Compact Next Meeting & Focus Timer sidebar glances"),
      msg("AI chats tucked away until needed"),
    ],
  },
  {
    id: "template-reading-room",
    name: "Reading Room",
    description: msg(
      "Calm editorial bookshelf inspired by Obsidian Book-Base & Notion reading trackers.",
    ),
    tier: "official",
    icon: "book",
    accentColor: "#e88b63",
    themeId: "sandbox-warm-paper",
    themeName: "Warm Paper",
    showCodeProjects: false,
    layoutPresetId: "reading-room",
    preferredWorkspaceMode: "reading-room",
    recommendedExtensionId: "sandbox.reading-room",
    recommendedExtensionName: "Reading Room",
    pinnedSites: [{ title: msg("Open Library"), url: "https://openlibrary.org" }],
    highlights: [
      msg("2026 Reading Goal ring & slim sidebar progress bar"),
      msg("Distraction-free layout with coding chrome hidden"),
      msg("Open Library pinned for fast lookup"),
    ],
  },
  {
    id: "template-study-hall",
    name: "Study Hall",
    description: msg(
      "Focused course hub with Top 3 tasks, exam countdown glance, and built-in Pomodoro timer.",
    ),
    tier: "official",
    icon: "flask",
    accentColor: "#10b981",
    themeId: "sandbox-sage-forest",
    themeName: "Sage Forest",
    showCodeProjects: false,
    layoutPresetId: "study-hall",
    pinnedSites: [],
    highlights: [
      msg("Exam countdown & Pomodoro timer in the sidebar"),
      msg("Top 3 tasks right on Home"),
      msg("Grouped AI study chats"),
    ],
  },
];

export function isBuiltinSpaceRoomExtensionId(extensionId: string | undefined): boolean {
  return extensionId === "sandbox.daily-focus" || extensionId === "sandbox.reading-room";
}

export function buildTemplateSpaceConfig(
  template: SpaceTemplateEntry,
  installedExtensionIds: ReadonlySet<string>,
): {
  readonly homeView: SpaceHomeView;
  readonly pinnedWebApps: ReadonlyArray<PinnedWebApp>;
} {
  const isBuiltinRoom = isBuiltinSpaceRoomExtensionId(template.recommendedExtensionId);
  const hasPreferredApp =
    Boolean(template.preferredWorkspaceMode) &&
    (isBuiltinRoom ||
      !template.recommendedExtensionId ||
      installedExtensionIds.has(template.recommendedExtensionId));
  const homeView: SpaceHomeView =
    hasPreferredApp && template.preferredWorkspaceMode
      ? { kind: "app", workspaceMode: template.preferredWorkspaceMode }
      : { kind: "default" };
  const pinnedWebApps: PinnedWebApp[] = template.pinnedSites.map((site) => ({
    id: deriveWebAppId(site.url),
    title: site.title,
    url: site.url,
  }));
  return { homeView, pinnedWebApps };
}
