import {
  ArrowDownIcon,
  ArrowUpIcon,
  BookmarkPlusIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
  Undo2Icon,
} from "lucide-react";
import { msg, T, useGT, useMessages, type Msg } from "gt-react";
import { useState } from "react";

import { cn } from "../../lib/utils";
import {
  closeCustomizeSpaceDialog,
  getActiveSpace,
  resetSpaceLayout,
  resolveSpaceLayout,
  saveSpaceAsTemplate,
  undoSpaceLayout,
  updateSpaceLayout,
  useCustomizeSpaceDialogStore,
  useSpacesStore,
  type SpaceChatProminence,
  type SpaceGlanceConfig,
  type SpaceOmniBarMode,
  type SpaceSidebarSectionId,
  type SpaceTopBarMode,
} from "../../spacesStore";
import { OFFICIAL_DISCOVER_THEMES } from "../discover/discoverCatalogData";
import { useTheme } from "../../hooks/useTheme";
import { updateSpace } from "../../spacesStore";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";

const SECTION_LABELS: Record<
  SpaceSidebarSectionId,
  { readonly label: string | Msg; readonly hint: string | Msg }
> = {
  views: {
    label: msg("Space views"),
    hint: msg("Views contributed by the Space's primary app (e.g. Tasks, Shelf)."),
  },
  dock: {
    label: msg("Pinned tools dock"),
    hint: msg("Squircle icons for pinned apps and favorite websites."),
  },
  glances: {
    label: msg("Glance strips"),
    hint: msg("Compact 1–2 line live items like timers, goals, or other Spaces."),
  },
  tabs: {
    label: msg("Open browser tabs"),
    hint: msg("Arc-style live tabs. Always hidden automatically when 0 tabs are open."),
  },
  projects: {
    label: msg("Active projects"),
    hint: msg("Ongoing cross-app work and repositories."),
  },
  openApps: {
    label: msg("Expanded open apps list"),
    hint: msg("Optional duplicate list under the Dock showing recent items per app."),
  },
  chats: {
    label: msg("AI chats & threads"),
    hint: msg("Active conversations scoped to this Space."),
  },
};

const STARTER_HOME_CARDS: ReadonlyArray<{ readonly id: string; readonly label: string | Msg }> = [
  { id: "apps", label: msg("Your apps") },
  { id: "widget:top3", label: msg("Today's Top 3") },
  { id: "widget:quick-note", label: msg("Quick Capture") },
  { id: "widget:goal-ring", label: msg("Goal Ring") },
  { id: "widget:focus-timer", label: msg("Focus Timer") },
  { id: "widget:countdown", label: msg("Countdown") },
  { id: "widget:cross-space-status", label: msg("Cross-Space Status") },
];

type CustomizeTab = "sidebar" | "home" | "style";

export function CustomizeSpaceDialogHost() {
  const open = useCustomizeSpaceDialogStore((state) => state.open);
  const targetSpaceId = useCustomizeSpaceDialogStore((state) => state.spaceId);
  const spaces = useSpacesStore((state) => state.spaces);
  const space =
    (targetSpaceId ? spaces.find((entry) => entry.id === targetSpaceId) : null) ?? getActiveSpace();

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) closeCustomizeSpaceDialog();
      }}
    >
      <DialogPopup className="max-w-xl">
        {open ? <CustomizeSpaceDialogBody spaceId={space.id} /> : null}
      </DialogPopup>
    </Dialog>
  );
}

function CustomizeSpaceDialogBody({ spaceId }: { readonly spaceId: string }) {
  const gt = useGT();
  const m = useMessages();
  const { setTheme } = useTheme();
  const spaces = useSpacesStore((state) => state.spaces);
  const space = spaces.find((entry) => entry.id === spaceId) ?? getActiveSpace();
  const layout = resolveSpaceLayout(space);
  const [tab, setTab] = useState<CustomizeTab>("sidebar");
  const [nextEventLabel, setNextEventLabel] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);

  const moveSection = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= layout.sidebarSections.length) return;
    const copy = [...layout.sidebarSections];
    const [moved] = copy.splice(index, 1);
    if (!moved) return;
    copy.splice(nextIndex, 0, moved);
    updateSpaceLayout(space.id, { sidebarSections: copy });
  };

  const toggleSection = (id: SpaceSidebarSectionId, visible: boolean) => {
    updateSpaceLayout(space.id, {
      sidebarSections: layout.sidebarSections.map((section) =>
        section.id === id ? { ...section, visible } : section,
      ),
    });
  };

  const addGlance = (glance: SpaceGlanceConfig) => {
    updateSpaceLayout(space.id, {
      pinnedGlances: [...layout.pinnedGlances, glance],
    });
  };

  const removeGlance = (id: string) => {
    updateSpaceLayout(space.id, {
      pinnedGlances: layout.pinnedGlances.filter((g) => g.id !== id),
    });
  };

  const toggleHomeCard = (cardId: string, column: "main" | "side") => {
    const inMain = layout.homeGrid.main.includes(cardId);
    const inSide = layout.homeGrid.side.includes(cardId);
    const nextMain = layout.homeGrid.main.filter((id) => id !== cardId);
    const nextSide = layout.homeGrid.side.filter((id) => id !== cardId);
    if (column === "main" && !inMain) {
      nextMain.push(cardId);
    } else if (column === "side" && !inSide) {
      nextSide.push(cardId);
    }
    updateSpaceLayout(space.id, {
      homeGrid: { ...layout.homeGrid, main: nextMain, side: nextSide },
    });
  };

  const handleSaveTemplate = () => {
    const saved = saveSpaceAsTemplate(space, {
      name: templateName.trim() || `${space.name} Template`,
    });
    setTemplateName("");
    setSavingTemplate(false);
    toastManager.add({
      title: gt`Saved template "${saved.name}"`,
      description: gt`Available in Discover → Templates.`,
      type: "success",
    });
  };

  return (
    <div className="flex flex-col">
      <DialogHeader>
        <DialogTitle>
          <T>Customize Space</T>: {space.name}
        </DialogTitle>
        <DialogDescription>
          <T>
            Layouts &amp; widgets are safe and undoable. Custom code runs in isolated extensions.
            Want to modify core Sandbox? Fork or contribute anytime.
          </T>
        </DialogDescription>
      </DialogHeader>

      <div className="px-6 pb-2">
        <div
          role="tablist"
          aria-label={gt`Customize sections`}
          className="grid grid-cols-3 gap-0.5 rounded-lg border border-border/70 bg-muted/40 p-0.5"
        >
          {(
            [
              { id: "sidebar", label: gt`Sidebar` },
              { id: "home", label: gt`Home` },
              { id: "style", label: gt`Style` },
            ] as const
          ).map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={tab === entry.id}
              onClick={() => setTab(entry.id)}
              className={cn(
                "h-7 cursor-pointer rounded-md text-xs font-medium transition-colors",
                tab === entry.id
                  ? "bg-background text-foreground shadow-xs ring-1 ring-border/50"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>

      <DialogPanel className="max-h-[60vh] overflow-y-auto">
        {tab === "sidebar" ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <h4 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                <T>Sections</T>
              </h4>
              {layout.sidebarSections.map((section, index) => {
                const meta = SECTION_LABELS[section.id];
                return (
                  <div
                    key={section.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/50 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-foreground">{m(meta.label)}</div>
                      <div className="truncate text-2xs text-muted-foreground">{m(meta.hint)}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="icon-micro"
                        variant="ghost"
                        disabled={index === 0}
                        aria-label={gt`Move up`}
                        onClick={() => moveSection(index, -1)}
                      >
                        <ArrowUpIcon className="size-3" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-micro"
                        variant="ghost"
                        disabled={index === layout.sidebarSections.length - 1}
                        aria-label={gt`Move down`}
                        onClick={() => moveSection(index, 1)}
                      >
                        <ArrowDownIcon className="size-3" />
                      </Button>
                      <Switch
                        checked={section.visible}
                        onCheckedChange={(checked) => toggleSection(section.id, Boolean(checked))}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  <T>Search bar</T>
                </span>
                <div className="flex gap-1">
                  {(["button", "inline"] as readonly SpaceOmniBarMode[]).map((mode) => (
                    <Button
                      key={mode}
                      type="button"
                      size="xs"
                      variant={layout.omniBarMode === mode ? "default" : "outline"}
                      onClick={() => updateSpaceLayout(space.id, { omniBarMode: mode })}
                      className="flex-1"
                    >
                      {mode === "button" ? gt`⌘K button` : gt`Inline bar`}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                  <T>Top bar</T>
                </span>
                <div className="flex gap-1">
                  {(["quiet", "activeTabs", "viewModes"] as readonly SpaceTopBarMode[]).map(
                    (mode) => (
                      <Button
                        key={mode}
                        type="button"
                        size="xs"
                        variant={layout.topBarMode === mode ? "default" : "outline"}
                        onClick={() => updateSpaceLayout(space.id, { topBarMode: mode })}
                        className="flex-1"
                      >
                        {mode === "quiet"
                          ? gt`Quiet`
                          : mode === "activeTabs"
                            ? gt`Tabs`
                            : gt`Modes`}
                      </Button>
                    ),
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                <T>AI chats prominence</T>
              </span>
              <div className="grid grid-cols-4 gap-1">
                {(
                  ["primary", "grouped", "collapsed", "hidden"] as readonly SpaceChatProminence[]
                ).map((mode) => (
                  <Button
                    key={mode}
                    type="button"
                    size="xs"
                    variant={layout.chatProminence === mode ? "default" : "outline"}
                    onClick={() => updateSpaceLayout(space.id, { chatProminence: mode })}
                  >
                    {mode}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/50 px-3 py-2">
              <div>
                <div className="text-xs font-medium text-foreground">
                  <T>Auto-tuck for immersive apps</T>
                </div>
                <div className="text-2xs text-muted-foreground">
                  <T>Hides Sandbox&apos;s outer sidebar when an app brings its own left toolbar.</T>
                </div>
              </div>
              <Switch
                checked={layout.autoTuckImmersive}
                onCheckedChange={(checked) =>
                  updateSpaceLayout(space.id, { autoTuckImmersive: Boolean(checked) })
                }
              />
            </div>

            <div className="flex flex-col gap-2">
              <h4 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                <T>Glance strips</T>
              </h4>
              {layout.pinnedGlances.map((glance) => (
                <div
                  key={glance.id}
                  className="flex items-center justify-between rounded-md border border-border/60 px-2.5 py-1.5 text-xs"
                >
                  <span>
                    {glance.label ?? glance.kind}
                    {glance.detail ? `: ${glance.detail}` : ""}
                  </span>
                  <Button
                    type="button"
                    size="icon-micro"
                    variant="ghost"
                    aria-label={gt`Remove glance`}
                    onClick={() => removeGlance(glance.id)}
                  >
                    <Trash2Icon className="size-3" />
                  </Button>
                </div>
              ))}
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    addGlance({
                      id: `glance:timer-${Date.now().toString(36)}`,
                      kind: "focus-timer",
                      label: gt`Focus Timer`,
                    })
                  }
                >
                  <PlusIcon className="size-3" />
                  <T>Focus Timer</T>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    addGlance({
                      id: `glance:goal-${Date.now().toString(36)}`,
                      kind: "goal",
                      label: gt`Goal`,
                    })
                  }
                >
                  <PlusIcon className="size-3" />
                  <T>Goal Bar</T>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() =>
                    addGlance({
                      id: `glance:countdown-${Date.now().toString(36)}`,
                      kind: "widget",
                      widgetId: "countdown",
                      label: gt`Countdown`,
                    })
                  }
                >
                  <PlusIcon className="size-3" />
                  <T>Countdown</T>
                </Button>
                {spaces
                  .filter((other) => other.id !== space.id)
                  .slice(0, 3)
                  .map((other) => (
                    <Button
                      key={`cross:${other.id}`}
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        addGlance({
                          id: `glance:cross-${other.id}-${Date.now().toString(36)}`,
                          kind: "cross-space-status",
                          spaceId: other.id,
                          label: other.name,
                        })
                      }
                    >
                      <PlusIcon className="size-3" />
                      {gt`${other.name} status`}
                    </Button>
                  ))}
              </div>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const trimmed = nextEventLabel.trim();
                  if (!trimmed) return;
                  addGlance({
                    id: `glance:event-${Date.now().toString(36)}`,
                    kind: "next-event",
                    label: gt`Next`,
                    detail: trimmed,
                  });
                  setNextEventLabel("");
                }}
                className="flex gap-1.5"
              >
                <Input
                  size="sm"
                  value={nextEventLabel}
                  onChange={(event) => setNextEventLabel(event.target.value)}
                  placeholder={gt`Add event glance (e.g. Team sync 10:00)`}
                  className="flex-1"
                />
                <Button type="submit" size="xs" variant="outline" disabled={!nextEventLabel.trim()}>
                  <T>Add</T>
                </Button>
              </form>
            </div>
          </div>
        ) : null}

        {tab === "home" ? (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-muted-foreground">
              <T>
                Place cards in the wide Main column or slim Side column of this Space&apos;s Home
                screen.
              </T>
            </p>
            {STARTER_HOME_CARDS.map((card) => {
              const inMain = layout.homeGrid.main.includes(card.id);
              const inSide = layout.homeGrid.side.includes(card.id);
              return (
                <div
                  key={card.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/50 px-3 py-2"
                >
                  <span className="text-xs font-medium text-foreground">{m(card.label)}</span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant={inMain ? "default" : "outline"}
                      onClick={() => toggleHomeCard(card.id, "main")}
                    >
                      <T>Main</T>
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={inSide ? "default" : "outline"}
                      onClick={() => toggleHomeCard(card.id, "side")}
                    >
                      <T>Side</T>
                    </Button>
                  </div>
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/50 px-3 py-2">
              <span className="text-xs font-medium text-foreground">
                <T>Show &ldquo;Pick up where you left off&rdquo; strip</T>
              </span>
              <Switch
                checked={layout.homeGrid.showRecentStrip}
                onCheckedChange={(checked) =>
                  updateSpaceLayout(space.id, {
                    homeGrid: { ...layout.homeGrid, showRecentStrip: Boolean(checked) },
                  })
                }
              />
            </div>
          </div>
        ) : null}

        {tab === "style" ? (
          <div className="flex flex-col gap-3">
            <h4 className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
              <T>Space theme</T>
            </h4>
            <div className="grid grid-cols-2 gap-2">
              {OFFICIAL_DISCOVER_THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => {
                    updateSpace(space.id, { themeId: theme.id });
                    setTheme(theme.id);
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                    space.themeId === theme.id
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border/60 bg-card/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span
                    aria-hidden
                    className="size-3 shrink-0 rounded-full"
                    style={{ backgroundColor: theme.accentColor }}
                  />
                  <span className="truncate font-medium">{theme.name}</span>
                </button>
              ))}
            </div>
            <p className="rounded-lg border border-border/60 bg-muted/30 p-3 text-2xs text-muted-foreground">
              <T>
                Need deeper color roles or optional custom CSS? Open Settings → Appearance. Theme
                CSS only restyles visuals and never breaks navigation.
              </T>
            </p>
            {savingTemplate ? (
              <div className="flex gap-1.5">
                <Input
                  size="sm"
                  autoFocus
                  value={templateName}
                  onChange={(event) => setTemplateName(event.target.value)}
                  placeholder={gt`Template name (e.g. My Writer Setup)`}
                  className="flex-1"
                />
                <Button type="button" size="sm" onClick={handleSaveTemplate}>
                  <T>Save</T>
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSavingTemplate(true)}
                className="w-fit"
              >
                <BookmarkPlusIcon className="size-3.5" />
                <T>Save Space as Template</T>
              </Button>
            )}
          </div>
        ) : null}
      </DialogPanel>

      <DialogFooter>
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!space.previousLayout}
              onClick={() => {
                undoSpaceLayout(space.id);
                toastManager.add({ title: gt`Undid last Space change`, type: "info" });
              }}
            >
              <Undo2Icon className="size-3.5" />
              <T>Undo</T>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                resetSpaceLayout(space.id);
                toastManager.add({ title: gt`Reset Space layout to default`, type: "info" });
              }}
            >
              <RotateCcwIcon className="size-3.5" />
              <T>Reset</T>
            </Button>
          </div>
          <Button type="button" size="sm" onClick={closeCustomizeSpaceDialog}>
            <T>Done</T>
          </Button>
        </div>
      </DialogFooter>
    </div>
  );
}
