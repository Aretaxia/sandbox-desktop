import { type StarterPreset } from "@t3tools/contracts";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import {
  ArrowUpRightIcon,
  CompassIcon,
  FolderPlusIcon,
  HammerIcon,
  LayersIcon,
  NotebookPenIcon,
  RotateCcwIcon,
  SendIcon,
} from "lucide-react";
import { msg, part, plural, T, useGT, useMessages } from "gt-react";
import { type FormEvent, useState } from "react";

import { ExtensionSlot } from "../../extensions/ExtensionSlot";
import { setWorkspaceMode } from "../../extensions/extensionRuntime";

import { openCommandPalette } from "../../commandPaletteBus";
import { isElectron } from "../../env";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useScratchProject } from "../../hooks/useScratchProject";
import {
  useClientSettings,
  usePrimarySettings,
  useUpdatePrimarySettings,
} from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useConnectedEnvironmentIds, usePrimaryEnvironmentId } from "../../state/environments";
import { sortScopedProjectsForSidebar } from "../Sidebar.logic";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { Textarea } from "../ui/textarea";
import { FirstRunOnboarding } from "./FirstRunOnboarding";

const HOME_NOTEPAD_STORAGE_KEY = "sandbox:home-notepad:v1";

const INTENT_SUGGESTIONS: ReadonlyArray<string> = [
  msg("Restyle Sandbox with a warmer editorial theme"),
  msg("Start a new coding task in my project"),
  msg("Build a personal habit tracker mini-app"),
];

const STARTER_PRESET_LABELS: Record<StarterPreset, string> = {
  build: msg("Build"),
  design: msg("Design"),
  personal: msg("Personal / Notes"),
  blank: msg("Blank"),
};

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
  const connected = useConnectedEnvironmentIds();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const handleNewThread = useNewThreadHandler();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();

  const [intent, setIntent] = useState("");
  const [submittingIntent, setSubmittingIntent] = useState(false);
  const [showOnboardingOverride, setShowOnboardingOverride] = useState(false);
  const [notepad, setNotepad] = useLocalStorage(HOME_NOTEPAD_STORAGE_KEY, "", Schema.String);

  const activeProjects = projects.filter((project) => project.archivedAt == null);
  const sortedProjects = sortScopedProjectsForSidebar(activeProjects, threads, "updated_at");
  const preferredProject =
    (homeTarget.kind === "project"
      ? activeProjects.find((project) => project.id === homeTarget.projectId)
      : undefined) ??
    sortedProjects.find((project) => connected.includes(project.environmentId)) ??
    sortedProjects[0] ??
    null;

  const recentThreads = [...threads]
    .filter((thread) => thread.archivedAt == null)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, 6);

  const projectNamesById = new Map(
    projects.map((project) => [`${project.environmentId}:${project.id}`, project.title]),
  );

  const isCompact = shellOverrides.density === "compact";
  const showStarterCards = shellOverrides.showStarterCards && activeStarterPreset !== "blank";

  const launchIntent = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || submittingIntent) return;
    setSubmittingIntent(true);
    try {
      setWorkspaceMode("code");
      if (preferredProject !== null) {
        const opened = await handleNewThread(
          scopeProjectRef(preferredProject.environmentId, preferredProject.id),
          { prompt: trimmed },
        );
        if (opened !== null) {
          setIntent("");
          return;
        }
      }
      const scratchEnvId = scratchEnvironmentId(primaryEnvironmentId);
      if (scratchEnvId !== null) {
        const scratchProject = await openScratchProject(scratchEnvId);
        if (scratchProject !== null) {
          const opened = await handleNewThread(
            scopeProjectRef(scratchProject.environmentId, scratchProject.id),
            { prompt: trimmed },
          );
          if (opened !== null) {
            setIntent("");
            return;
          }
        }
      }
      openCommandPalette({ open: "add-project" });
    } finally {
      setSubmittingIntent(false);
    }
  };

  const handleIntentSubmit = (event: FormEvent) => {
    event.preventDefault();
    void launchIntent(intent);
  };

  const openBuildMode = async () => {
    setWorkspaceMode("code");
    if (preferredProject !== null) {
      await handleNewThread(scopeProjectRef(preferredProject.environmentId, preferredProject.id));
      return;
    }
    const scratchEnvId = scratchEnvironmentId(primaryEnvironmentId);
    if (scratchEnvId !== null) {
      const scratchProject = await openScratchProject(scratchEnvId);
      if (scratchProject !== null) {
        await handleNewThread(scopeProjectRef(scratchProject.environmentId, scratchProject.id));
        return;
      }
    }
    openCommandPalette({ open: "add-project" });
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
              <span className="truncate text-sm font-medium text-foreground">
                <T>Home</T>
              </span>
              {activeStarterPreset ? (
                <Badge size="sm" variant="secondary">
                  {m(STARTER_PRESET_LABELS[activeStarterPreset])}
                </Badge>
              ) : null}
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
              {onboardingCompletedAt !== null ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setShowOnboardingOverride((current) => !current)}
                >
                  <T>Starter setup</T>
                </Button>
              ) : null}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => updatePrimarySettings({ homeViewMode: "classic-build" })}
              >
                <HammerIcon className="size-3.5" />
                <T>Classic Build landing</T>
              </Button>
            </div>
          </div>
        </WorkspacePageHeader>

        <div className="flex-1 overflow-y-auto px-6 py-8 scrollbar-gutter-both sm:px-10">
          <div
            className={cn("mx-auto flex w-full max-w-4xl flex-col", isCompact ? "gap-5" : "gap-7")}
          >
            {onboardingCompletedAt === null || showOnboardingOverride ? (
              <FirstRunOnboarding
                initialPreset={activeStarterPreset}
                onFinished={() => setShowOnboardingOverride(false)}
              />
            ) : null}

            {homeTarget.kind === "mini-app" ? (
              <section className="rounded-2xl border border-border/75 bg-card/60 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <LayersIcon className="size-4 text-primary" />
                      <h2 className="text-base font-semibold text-foreground">
                        {gt`Pinned mini-app: ${{ id: homeTarget.id }}`}
                      </h2>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      <T>
                        Custom mini-app Home frames arrive in Phase 3. Your pinned target is saved.
                      </T>
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={resetHomeTarget}>
                    <RotateCcwIcon className="size-3.5" />
                    <T>Reset to Default Home</T>
                  </Button>
                </div>
              </section>
            ) : null}

            <section className="flex flex-col gap-3">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  <T>What do you want to build, change, or open?</T>
                </h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  <T>
                    Express intent to your agent, jump back into a workspace, or reshape Sandbox.
                  </T>
                </p>
              </div>

              <form onSubmit={handleIntentSubmit} className="flex items-center gap-2">
                <Input
                  size="lg"
                  value={intent}
                  onChange={(event) => setIntent(event.target.value)}
                  placeholder={gt`What do you want to build, change, or open?`}
                  aria-label={gt`Intent bar`}
                  className="flex-1"
                />
                <Button
                  type="submit"
                  size="lg"
                  disabled={!intent.trim() || submittingIntent}
                  className="shrink-0"
                >
                  <SendIcon className="size-3.5" />
                  <T>Start</T>
                </Button>
              </form>

              <div className="flex flex-wrap items-center gap-1.5">
                {INTENT_SUGGESTIONS.map((suggestion) => {
                  const text = m(suggestion);
                  return (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => setIntent(text)}
                      className="cursor-pointer rounded-full border border-border/70 bg-muted/40 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-border hover:bg-muted/70 hover:text-foreground"
                    >
                      {text}
                    </button>
                  );
                })}
              </div>
            </section>

            {showStarterCards ? (
              <section
                aria-label={gt`Quick spaces`}
                className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
              >
                <div className="flex flex-col justify-between rounded-2xl border border-border/75 bg-card/60 p-4">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <HammerIcon className="size-4 text-primary" />
                      <T>Build Mode</T>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      <T>Open a coding thread with projects, worktrees, diffs, and terminals.</T>
                    </p>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button type="button" size="xs" onClick={() => void openBuildMode()}>
                      <T>Open Build</T>
                    </Button>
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
                </div>

                <ExtensionSlot kind="home-card" />

                <div className="flex flex-col justify-between rounded-2xl border border-border/75 bg-card/60 p-4">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <CompassIcon className="size-4 text-primary" />
                      <T>Discover</T>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      <T>Explore starter workspaces, extensions, mini-apps, and themes.</T>
                    </p>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => void navigate({ to: "/discover" })}
                    >
                      <T>Browse Discover</T>
                      <ArrowUpRightIcon className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </section>
            ) : null}

            {showStarterCards ? (
              <section
                aria-label={gt`Quick Notepad`}
                className="rounded-2xl border border-border/75 bg-card/60 p-4"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <NotebookPenIcon className="size-4 text-primary" />
                    <T>Notepad</T>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    <T>Saved locally on this device</T>
                  </span>
                </div>
                <Textarea
                  value={notepad}
                  onChange={(event) => setNotepad(event.target.value)}
                  placeholder={gt`Jot down quick notes, ideas, or prompts for later...`}
                  rows={activeStarterPreset === "personal" ? 5 : 3}
                  className="resize-y"
                />
              </section>
            ) : null}

            <section aria-label={gt`Recent workspaces and threads`} className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  <T>Recent Threads & Workspaces</T>
                </h2>
                {sortedProjects.length > 0 ? (
                  <span className="text-xs text-muted-foreground">
                    {gt`${plural(
                      { count: sortedProjects.length },
                      {
                        one: part`${{ count: sortedProjects.length }} project`,
                        other: part`${{ count: sortedProjects.length }} projects`,
                      },
                    )}`}
                  </span>
                ) : null}
              </div>

              {recentThreads.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {recentThreads.map((thread) => {
                    const projectName =
                      projectNamesById.get(`${thread.environmentId}:${thread.projectId}`) ??
                      gt`Workspace`;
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
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/50 px-3.5 py-2.5 text-left transition-colors hover:border-border hover:bg-muted/40"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-foreground">
                            {thread.title}
                          </div>
                          <div className="truncate text-xs text-muted-foreground">
                            {projectName}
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
                    <T>No threads yet. Add a project or type an intent above to begin.</T>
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
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}
