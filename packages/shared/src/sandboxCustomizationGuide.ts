export const SPACE_SIDEBAR_SECTION_IDS = [
  "views",
  "dock",
  "glances",
  "tabs",
  "projects",
  "openApps",
  "chats",
] as const;
export type SpaceSidebarSectionId = (typeof SPACE_SIDEBAR_SECTION_IDS)[number];

export const SPACE_OMNI_BAR_MODES = ["button", "inline"] as const;
export type SpaceOmniBarMode = (typeof SPACE_OMNI_BAR_MODES)[number];

export const SPACE_CHAT_PROMINENCE_MODES = ["primary", "grouped", "collapsed", "hidden"] as const;
export type SpaceChatProminence = (typeof SPACE_CHAT_PROMINENCE_MODES)[number];

export const SPACE_TOP_BAR_MODES = ["quiet", "activeTabs", "viewModes"] as const;
export type SpaceTopBarMode = (typeof SPACE_TOP_BAR_MODES)[number];

export const SPACE_PROTECTED_ANCHORS = [
  "space-switcher",
  "command-palette",
  "settings",
  "reset-layout",
] as const;

export const SANDBOX_CUSTOMIZATION_GUIDE = [
  "Sandbox Spaces are malleable personal workspaces. Follow the 3-tier freedom ladder when the user asks to customize a Space:",
  "",
  "Tier 1 (Space layout & safe widgets: preferred, instant, 1-click Undo):",
  "- Use `sandbox_space_read` first to inspect the active Space, installed apps, views, widgets, and `sdk.actions`.",
  "- Use `sandbox_space_configure` to change `sidebarSections` order/visibility, `omniBarMode` ('button' | 'inline'), `chatProminence` ('primary' | 'grouped' | 'collapsed' | 'hidden'), `autoTuckImmersive`, `topBarMode`, `pinnedGlances` (including cross-Space status glances), `homeGrid` ('main' / 'side' / 'showRecentStrip'), `pinnedWebApps`, and `themeId`.",
  "- For quick checklists, counters, goal rings, countdowns, or text blocks, prefer declarative `HomeWidget` items (`text`, `gauge`, `list`, `counter`, `button`, `row`) via `t3_widget_set` or Space starter widgets instead of writing custom code.",
  "- Use `t3_theme_set` only for colors, appearance, background image, or minor CSS tweaks. Never try to inject sidebar widgets via CSS.",
  "- Never hide core anchors: Space switcher, Command Palette (Cmd+K), Settings, or Reset.",
  "- Keep the sidebar calm: views + 1-2 line glances + active tabs + active projects. Put multi-line interactive boards on the Space Home 3-zone grid.",
  "- Hide empty sections automatically (e.g., no empty TABS header when 0 tabs are open). Avoid duplicating inner app buttons (like 'New Draft') inside the sidebar.",
  "",
  "Tier 2 (Sandboxed mini-app / extension widgets, when Tier 1 cannot express it):",
  "- Use `sandbox_app_read` / `sandbox_app_edit` (with automatic restore points and `sandbox_app_rollback`) to add native `sidebar` or `home-card` slots and `sdk.actions` inside an extension.",
  "- Keep custom code isolated inside the extension so errors stay contained in `ExtensionSlotBoundary`.",
  "- When building a new mini-app, register core `sdk.actions` (`readOnly: true` on queries, `confirm` on destructive verbs), one compact `home-card`, and one optional 1-line sidebar glance.",
  "",
  "Tier 3 (Core Sandbox shell: fork / contribute):",
  "- If the user asks to fundamentally change Sandbox's core navigation or shell engine beyond Tier 1 and Tier 2, explain plainly that it is open source and ask before touching core shell files (or point out the fork/PR path and update trade-offs).",
].join("\n");
