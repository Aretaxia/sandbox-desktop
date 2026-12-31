import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRightIcon,
  CompassIcon,
  ExternalLinkIcon,
  FolderPlusIcon,
  HammerIcon,
  LayersIcon,
  MessageSquarePlusIcon,
  NotebookPenIcon,
  PaletteIcon,
  RotateCcwIcon,
  SendIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { textDirection } from "@t3tools/shared/textDirection";
import { type FormEvent, type KeyboardEvent, useId, useRef, useState } from "react";

import { useExtensionSlotEntries } from "../../extensions/ExtensionSlot";
import {
  openStandaloneAppWindow,
  setWorkspaceMode,
  useExtensionsRegistryState,
} from "../../extensions/extensionRuntime";

import { openCommandPalette } from "../../commandPaletteBus";
import { isElectron } from "../../env";
import { useStartGeneralChat } from "../../hooks/useStartGeneralChat";
import {
  useClientSettings,
  usePrimarySettings,
  useUpdatePrimarySettings,
} from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import {
  filterWorkspaceModeSlotsForSpace,
  getActiveSpace,
  isThreadVisibleInSpace,
  openCustomizeSpaceDialog,
  resolveSpaceLayout,
  useSpacesStore,
} from "../../spacesStore";
import type { StarterWidgetId } from "../../spaceWidgetsStore";
import { AppSquircleIcon } from "../sidebar/SidebarAppVisuals";
import { BUILTIN_SPACE_ROOM_EXTENSION_IDS } from "../spaces/builtinSpaceRooms";
import { SpaceFocusTimerPill, SpaceStarterWidgetCard } from "./SpaceWidgets";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { sortScopedProjectsForSidebar } from "../Sidebar.logic";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { FirstRunOnboarding } from "./FirstRunOnboarding";

const SANDBOX_MINI_APP_CONTRACT_NOTE =
  "\n\n[Sandbox Mini-App Contract: register top-level `sdk.actions?.register(...)` actions for core user-facing verbs (read/write/export), with `readOnly: true` on safe queries and `confirm` on destructive actions. Also expose one compact `home-card` widget for the Space Home grid and one optional 1-line sidebar glance.]";

const MINI_APP_INTENT_PATTERN = /\b(?:mini[- ]app|sandbox\s+(?:mini[- ])?app)\b/i;

const STARTER_APP_PICKS: ReadonlyArray<{
  readonly id: string;
  readonly name: string;
  readonly tagline: string;
  readonly icon: typeof NotebookPenIcon;
}> = [
  {
    id: "sandbox.freewrite",
    name: "Freewrite",
    tagline: msg("Distraction-free writing room with local history and timer."),
    icon: NotebookPenIcon,
  },
  {
    id: "sandbox.design",
    name: "Design Mode",
    tagline: msg("Visual layout canvas and live UI inspector for your projects."),
    icon: PaletteIcon,
  },
];

export function SandboxHome() {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const contentArea = workspaceAreaProps("home", 1, gt`Home`);
  const onboardingCompletedAt = useClientSettings((settings) => settings.onboardingCompletedAt);
  const homeTarget = usePrimarySettings((settings) => settings.homeTarget);
  const activeStarterPreset = usePrimarySettings((settings) => settings.activeStarterPreset);
  const shellOverrides = usePrimarySettings((settings) => settings.shellOverrides);
  const updatePrimarySettings = useUpdatePrimarySettings();

  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const startGeneralChat = useStartGeneralChat();
  const activeSpace = useSpacesStore(getActiveSpace);
  const spaceLayout = resolveSpaceLayout(activeSpace);
  const threadSpaceByKey = useSpacesStore((state) => state.threadSpaceByKey);
  const allWorkspaceModeSlots = useExtensionSlotEntries("workspace-mode");
  const workspaceModeSlots = filterWorkspaceModeSlotsForSpace(allWorkspaceModeSlots, activeSpace);
  const homeCardSlots = useExtensionSlotEntries("home-card");
  const { installed } = useExtensionsRegistryState();
  const workspaceExtensionIds = new Set(workspaceModeSlots.map((slot) => slot.extensionId));
  const extraHomeCardSlots = homeCardSlots.filter(
    (slot) => !workspaceExtensionIds.has(slot.extensionId),
  );

  const [intent, setIntent] = useState("");
  const [miniAppIntent, setMiniAppIntent] = useState(false);
  const [submittingIntent, setSubmittingIntent] = useState(false);
  const [showOnboardingOverride, setShowOnboardingOverride] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const appsHeadingId = useId();
  const recentHeadingId = useId();

  const activeProjects = projects.filter((project) => project.archivedAt == null);
  const sortedProjects = sortScopedProjectsForSidebar(activeProjects, threads, "updated_at");
  const pinnedProject =
    homeTarget.kind === "project"
      ? (activeProjects.find((project) => project.id === homeTarget.projectId) ?? null)
      : null;

  const recentThreads = [...threads]
    .filter(
      (thread) =>
        thread.archivedAt == null && isThreadVisibleInSpace(thread, activeSpace, threadSpaceByKey),
    )
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, 4);

  const projectsByKey = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );

  const isCompact = shellOverrides.density === "compact";
  const showStarterSections = shellOverrides.showStarterCards && activeStarterPreset !== "blank";
  const hasTimerOnSpace =
    spaceLayout.pinnedGlances.some((glance) => glance.kind === "focus-timer") ||
    spaceLayout.homeGrid.main.includes("widget:focus-timer") ||
    spaceLayout.homeGrid.side.includes("widget:focus-timer");

  const renderHomeCardEntry = (cardId: string) => {
    if (cardId.startsWith("widget:")) {
      const widgetId = cardId.slice("widget:".length) as StarterWidgetId;
      return <SpaceStarterWidgetCard key={cardId} space={activeSpace} widgetId={widgetId} />;
    }
    if (cardId === "apps" && showStarterSections) {
      return (
        <section key="apps" aria-labelledby={appsHeadingId} className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2
              id={appsHeadingId}
              className="text-2xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              {workspaceModeSlots.length > 0 ? <T>Your apps</T> : <T>Starter apps</T>}
            </h2>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => void navigate({ to: "/discover" })}
            >
              <T>Discover</T>
              <ArrowUpRightIcon className="size-3.5" />
            </Button>
          </div>

          {workspaceModeSlots.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {workspaceModeSlots.map((slot) => {
                const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
                const isBuiltinRoom = BUILTIN_SPACE_ROOM_EXTENSION_IDS.has(slot.extensionId);
                const name = slot.label ?? ext?.manifest.name ?? slot.id;
                const description = slot.description ?? ext?.manifest.description;
                return (
                  <div
                    key={`${slot.extensionId}:${slot.id}`}
                    className="flex flex-col justify-between rounded-2xl border border-border/75 bg-card/60 p-4 transition-colors hover:border-border"
                  >
                    <div className="flex items-start gap-3">
                      <AppSquircleIcon
                        extensionId={slot.extensionId}
                        slotId={slot.id}
                        category={ext?.manifest.category}
                        size="dock"
                        className="size-9 rounded-xl"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="truncate text-sm font-semibold text-foreground">{name}</h3>
                          {ext ? (
                            <span className="text-2xs text-muted-foreground">
                              v{ext.manifest.version}
                            </span>
                          ) : null}
                        </div>
                        {description ? (
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                            {description}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <Button type="button" size="xs" onClick={() => setWorkspaceMode(slot.id)}>
                        <T>Open</T>
                      </Button>
                      {!isBuiltinRoom ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => openStandaloneAppWindow(slot.extensionId, name)}
                        >
                          <ExternalLinkIcon className="size-3" />
                          <T>Open in window</T>
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {extraHomeCardSlots.map((slot) => (
                <div key={`${slot.extensionId}:${slot.id}`}>{slot.render({})}</div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {STARTER_APP_PICKS.map((pick) => {
                const Icon = pick.icon;
                return (
                  <div
                    key={pick.id}
                    className="flex flex-col justify-between rounded-2xl border border-border/75 bg-card/60 p-4"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Icon className="size-4.5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-foreground">{pick.name}</h3>
                        <p className="mt-1 text-xs text-muted-foreground">{m(pick.tagline)}</p>
                      </div>
                    </div>
                    <div className="mt-4">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void navigate({ to: "/discover" })}
                      >
                        <T>Get in Discover</T>
                        <ArrowUpRightIcon className="size-3" />
                      </Button>
                    </div>
                  </div>
                );
              })}
              {extraHomeCardSlots.map((slot) => (
                <div key={`${slot.extensionId}:${slot.id}`}>{slot.render({})}</div>
              ))}
            </div>
          )}
        </section>
      );
    }
    return null;
  };

  const mainNodes = spaceLayout.homeGrid.main
    .map(renderHomeCardEntry)
    .filter((node) => node !== null);
  const sideNodes = spaceLayout.homeGrid.side
    .map(renderHomeCardEntry)
    .filter((node) => node !== null);
  const showTwoColumnGrid = mainNodes.length > 0 && sideNodes.length > 0;

  const launchIntent = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || submittingIntent) return;
    setSubmittingIntent(true);
    const promptWithContract =
      miniAppIntent || MINI_APP_INTENT_PATTERN.test(trimmed)
        ? `${trimmed}${SANDBOX_MINI_APP_CONTRACT_NOTE}`
        : trimmed;
    try {
      const opened = await startGeneralChat({
        prompt: promptWithContract,
        preferredProjectRef: pinnedProject
          ? scopeProjectRef(pinnedProject.environmentId, pinnedProject.id)
          : null,
      });
      if (opened) {
        setIntent("");
        setMiniAppIntent(false);
      }
    } finally {
      setSubmittingIntent(false);
    }
  };

  const handleIntentSubmit = (event: FormEvent) => {
    event.preventDefault();
    void launchIntent(intent);
  };

  const handlePromptKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void launchIntent(intent);
    }
  };

  const fillPrompt = (prefix: string, asMiniApp = false) => {
    setIntent(prefix);
    setMiniAppIntent(asMiniApp);
    promptRef.current?.focus();
  };

  const resetHomeTarget = () => {
    updatePrimarySettings({ homeTarget: { kind: "default" } });
  };

  return (
    <SidebarInset
      {...contentArea}
      role="main"
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden bg-background">
        <WorkspacePageHeader
          electron={isElectron}
          className={cn(!isElectron && "border-b border-border/50")}
        >
          <div className="flex w-full min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {activeSpace.accentColor ? (
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: activeSpace.accentColor }}
                />
              ) : null}
              <span className="truncate text-sm font-medium text-foreground">
                {activeSpace.id === "default" ? <T>Home</T> : activeSpace.name}
              </span>
              {homeTarget.kind !== "default" ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={resetHomeTarget}
                  className="[-webkit-app-region:no-drag]"
                >
                  <RotateCcwIcon className="size-3" />
                  <T>Reset Home</T>
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-1.5 [-webkit-app-region:no-drag]">
              {hasTimerOnSpace ? <SpaceFocusTimerPill space={activeSpace} /> : null}
              {onboardingCompletedAt !== null && showOnboardingOverride ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setShowOnboardingOverride(false)}
                >
                  <T>Hide setup</T>
                </Button>
              ) : null}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => openCustomizeSpaceDialog(activeSpace.id)}
              >
                <SlidersHorizontalIcon className="size-3.5" />
                <T>Customize</T>
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => void navigate({ to: "/discover" })}
              >
                <CompassIcon className="size-3.5" />
                <T>Discover</T>
              </Button>
            </div>
          </div>
        </WorkspacePageHeader>

        <div className="flex-1 overflow-y-auto px-6 py-8 scrollbar-gutter-both sm:px-10">
          <div
            className={cn(
              "mx-auto flex w-full flex-col",
              showTwoColumnGrid ? "max-w-5xl" : "max-w-3xl",
              isCompact ? "gap-6" : "gap-8",
            )}
          >
            {onboardingCompletedAt === null || showOnboardingOverride ? (
              <FirstRunOnboarding
                initialPreset={activeStarterPreset}
                onFinished={() => setShowOnboardingOverride(false)}
              />
            ) : null}

            {homeTarget.kind === "mini-app" ? (
              <section className="rounded-2xl border border-border/75 bg-card/60 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <LayersIcon className="size-4 text-primary" />
                      <h2 className="text-sm font-semibold text-foreground">
                        {gt`Pinned mini-app: ${{ id: homeTarget.id }}`}
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <T>Your pinned mini-app target is saved.</T>
                    </p>
                  </div>
                  <Button type="button" size="xs" variant="outline" onClick={resetHomeTarget}>
                    <RotateCcwIcon className="size-3" />
                    <T>Reset Home</T>
                  </Button>
                </div>
              </section>
            ) : null}

            <section className="flex flex-col gap-3 pt-2">
              <div className="space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  <T>What would you like to work on?</T>
                </h1>
                <p className="text-sm text-muted-foreground">
                  <T>
                    Start a conversation, build or customize a personal app, or jump into a project.
                  </T>
                </p>
              </div>

              <form
                onSubmit={handleIntentSubmit}
                className="flex flex-col rounded-2xl border border-border/80 bg-card/75 p-3 shadow-xs transition-colors focus-within:border-border focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/60"
              >
                <textarea
                  ref={promptRef}
                  rows={2}
                  value={intent}
                  onChange={(event) => setIntent(event.target.value)}
                  onKeyDown={handlePromptKeyDown}
                  placeholder={gt`Ask Sandbox anything, or describe a mini-app you want to create…`}
                  aria-label={gt`Intent bar`}
                  dir="auto"
                  className="w-full resize-none bg-transparent px-1.5 py-1 text-base text-foreground outline-hidden placeholder:text-muted-foreground/75 sm:text-sm"
                />
                <div className="mt-2 flex items-center justify-between gap-2 pt-1">
                  <span className="px-1.5 text-xs text-muted-foreground">
                    {pinnedProject ? (
                      gt`Starts in ${{ project: pinnedProject.title }}`
                    ) : (
                      <T>Starts in a clean chat</T>
                    )}
                  </span>
                  <Button type="submit" size="sm" disabled={!intent.trim() || submittingIntent}>
                    <SendIcon className="size-3.5" />
                    <T>Start</T>
                  </Button>
                </div>
              </form>

              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => fillPrompt(gt`Build a personal mini-app for `, true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/70 bg-muted/35 px-3 py-1 text-xs text-muted-foreground outline-hidden transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <HammerIcon className="size-3" />
                  <T>Build a mini-app</T>
                </button>
                <button
                  type="button"
                  onClick={() => void startGeneralChat()}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/70 bg-muted/35 px-3 py-1 text-xs text-muted-foreground outline-hidden transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <MessageSquarePlusIcon className="size-3" />
                  <T>Start a chat</T>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    openCommandPalette({
                      open: sortedProjects.length > 0 ? "new-thread-in" : "add-project",
                    })
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/70 bg-muted/35 px-3 py-1 text-xs text-muted-foreground outline-hidden transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <FolderPlusIcon className="size-3" />
                  <T>Open a project</T>
                </button>
                <button
                  type="button"
                  onClick={() => void navigate({ to: "/discover" })}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border/70 bg-muted/35 px-3 py-1 text-xs text-muted-foreground outline-hidden transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <CompassIcon className="size-3" />
                  <T>Browse Discover</T>
                </button>
              </div>
            </section>

            {mainNodes.length > 0 || sideNodes.length > 0 ? (
              <div
                className={cn(
                  "grid grid-cols-1 gap-4",
                  showTwoColumnGrid && "lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]",
                )}
              >
                {mainNodes.length > 0 ? (
                  <div className="flex min-w-0 flex-col gap-4">{mainNodes}</div>
                ) : null}
                {sideNodes.length > 0 ? (
                  <div className="flex min-w-0 flex-col gap-4">{sideNodes}</div>
                ) : null}
              </div>
            ) : null}

            {spaceLayout.homeGrid.showRecentStrip ? (
              <section aria-labelledby={recentHeadingId} className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2
                    id={recentHeadingId}
                    className="text-xs font-medium uppercase tracking-wider text-muted-foreground"
                  >
                    <T>Pick up where you left off</T>
                  </h2>
                  {primaryEnvironmentId &&
                  onboardingCompletedAt !== null &&
                  !showOnboardingOverride ? (
                    <button
                      type="button"
                      onClick={() => setShowOnboardingOverride(true)}
                      className="cursor-pointer rounded-sm text-2xs text-muted-foreground/80 outline-hidden transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <T>Starter setup</T>
                    </button>
                  ) : null}
                </div>

                {recentThreads.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {recentThreads.map((thread) => {
                      const project = projectsByKey.get(
                        `${thread.environmentId}:${thread.projectId}`,
                      );
                      const projectLabel = project
                        ? project.isScratch
                          ? gt`General Chat`
                          : project.title
                        : gt`Workspace`;
                      const threadRef = scopeThreadRef(thread.environmentId, thread.id);
                      return (
                        <button
                          key={`${thread.environmentId}:${thread.id}`}
                          type="button"
                          onClick={() => {
                            setWorkspaceMode("code");
                            void navigate({
                              to: "/$environmentId/$threadId",
                              params: {
                                environmentId: threadRef.environmentId,
                                threadId: threadRef.threadId,
                              },
                            });
                          }}
                          className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/50 px-3.5 py-2.5 text-left outline-hidden transition-colors hover:border-border hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        >
                          <div className="min-w-0">
                            <div
                              dir={textDirection(thread.title)}
                              className="truncate text-sm font-medium text-foreground"
                            >
                              {thread.title}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {projectLabel}
                            </div>
                          </div>
                          <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border/75 px-4 py-4 text-sm text-muted-foreground">
                    <span>
                      <T>No conversations yet. Ask something above or open a project folder.</T>
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => openCommandPalette({ open: "add-project" })}
                    >
                      <FolderPlusIcon className="size-3.5" />
                      <T>Add project</T>
                    </Button>
                  </div>
                )}
              </section>
            ) : null}
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}
