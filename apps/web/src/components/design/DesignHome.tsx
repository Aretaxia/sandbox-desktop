import { useState, type FormEvent } from "react";
import {
  resolveEnvironmentMachineKind,
  type EnvironmentId,
  type ProjectId,
  type ScopedProjectRef,
} from "@t3tools/contracts";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import {
  groupIconFallbacks,
  pickableProjectGroups,
} from "@t3tools/client-runtime/state/project-grouping";
import type {
  DesignArtboardSummary,
  PendingDesignCreateArtboardInput,
} from "@sandbox/design/react/designWorkspaceStore";
import { T, Var, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  FrameIcon,
  GlobeIcon,
  HistoryIcon,
  Loader2Icon,
  PaletteIcon,
  PlayIcon,
  PlusIcon,
  RotateCwIcon,
} from "lucide-react";

import { useOrderWhileOpen } from "~/hooks/useOrderWhileOpen";
import { useScratchProject } from "~/hooks/useScratchProject";
import {
  buildSidebarProjectPickerEntries,
  type SidebarProjectPickerEntry,
} from "~/sidebarProjectGrouping";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentLookups, useSortedProjectGroups } from "../CommandPaletteLookups";
import { DraftProjectName } from "../chat/DraftProjectName";
import { ProjectEnvironmentBadge } from "../ProjectEnvironmentBadge";
import { ProjectFavicon } from "../ProjectFavicon";
import { SidebarBrand } from "../sidebar/SidebarChrome";
import { Button, InlineButton } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
  useComboboxFilter,
} from "../ui/combobox";
import { dedupeProjectRecentUrls } from "../preview/designTargetState";

export interface DesignHomeTargetProject {
  readonly kind: "project";
  readonly projectKey: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly workspaceRoot: string;
  readonly title: string;
}

export interface DesignHomeTargetStudio {
  readonly kind: "studio";
  readonly projectKey: "__studio__";
  readonly workspaceRoot: null;
  readonly title: string;
}

export type DesignHomeTarget = DesignHomeTargetProject | DesignHomeTargetStudio;

export interface DesignHomeManagedServerState {
  readonly status: "idle" | "starting" | "running" | "error" | "no-script";
  readonly command?: string | null;
  readonly url?: string | null;
  readonly error?: string | null;
}

interface DesignHomeProps {
  readonly target: DesignHomeTarget;
  readonly onSelectTarget: (target: DesignHomeTarget) => void;
  readonly onBackToBuild: () => void;
  readonly managedServer: DesignHomeManagedServerState | null;
  readonly artboards: ReadonlyArray<DesignArtboardSummary>;
  readonly lastAppUrl: string | null;
  readonly configuredUrls?: ReadonlyArray<string> | undefined;
  readonly projectRecentUrls: ReadonlyArray<string>;
  readonly onOpenAppUrl: (url: string) => void;
  readonly onServerAction: (action: "ensure" | "restart", command?: string) => void;
  readonly onCreateArtboard: (input: PendingDesignCreateArtboardInput) => void;
  readonly creatingArtboard?: boolean;
  readonly onOpenArtboard: (artboard: DesignArtboardSummary) => void;
}

const STUDIO_PICKER_VALUE = "__studio__";

interface DesignHomePickerItem {
  readonly value: string;
  readonly label: string;
  readonly entry: SidebarProjectPickerEntry | null;
}

function normalizeQuickLocalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{2,5}(\/.*)?$/.test(trimmed)) {
    return `http://localhost:${trimmed}`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

function formatRecentUrlLabel(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    return `${parsed.host}${path}`;
  } catch {
    return rawUrl;
  }
}

export function DesignHome({
  target,
  onSelectTarget,
  onBackToBuild,
  managedServer,
  artboards,
  lastAppUrl,
  configuredUrls,
  projectRecentUrls,
  onOpenAppUrl,
  onServerAction,
  onCreateArtboard,
  creatingArtboard = false,
  onOpenArtboard,
}: DesignHomeProps) {
  const gt = useGT();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [urlDraft, setUrlDraft] = useState("");
  const pickerFilter = useComboboxFilter();

  const { environments } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { environmentLabelById } = useEnvironmentLookups();
  const projectGroups = useSortedProjectGroups(environmentLabelById);
  const { scratchWorkspaceRootFor } = useScratchProject();

  const preferredProjectRef: ScopedProjectRef | null =
    target.kind === "project" ? scopeProjectRef(target.environmentId, target.projectId) : null;
  const projectPickerEntries = buildSidebarProjectPickerEntries({
    groups: pickableProjectGroups(projectGroups),
    preferredProjectRef,
  }).filter(
    ({ targetProject }) =>
      !isScratchProject(targetProject, scratchWorkspaceRootFor(targetProject.environmentId)),
  );

  const activeEntry =
    target.kind === "project"
      ? (projectPickerEntries.find(
          ({ group }) =>
            group.projectKey === target.projectKey ||
            group.memberProjectRefs.some(
              (ref) => scopedProjectKey(ref) === scopedProjectKey(preferredProjectRef ?? target),
            ),
        ) ?? null)
      : null;

  const pickerItems: readonly DesignHomePickerItem[] = useOrderWhileOpen(
    [
      ...projectPickerEntries.map((entry) => ({
        value: entry.group.projectKey,
        label: entry.group.displayName,
        entry,
      })),
      {
        value: STUDIO_PICKER_VALUE,
        label: gt`Studio`,
        entry: null,
      },
    ],
    (item) => item.value,
    pickerOpen,
  );

  const pickerSearch = pickerQuery.trim();
  const filteredPickerItems =
    pickerSearch.length === 0
      ? pickerItems
      : pickerItems.filter((item) =>
          pickerFilter.contains(item, pickerSearch, (candidate) => candidate.label),
        );

  const selectedPickerItem =
    pickerItems.find((item) =>
      target.kind === "studio"
        ? item.value === STUDIO_PICKER_VALUE
        : item.value === (activeEntry?.group.projectKey ?? target.projectKey),
    ) ?? null;

  const showProjectEnvironments = projectPickerEntries.some(
    ({ group }) => group.groupedProjectCount > 1 || group.environmentId !== primaryEnvironmentId,
  );
  const environmentMachineById = new Map(
    environments.map(
      (environment) =>
        [
          environment.environmentId,
          resolveEnvironmentMachineKind(environment.serverConfig),
        ] as const,
    ),
  );

  const artboardScope = target.kind === "studio" ? "studio" : "project";
  const scopedArtboards = artboards
    .filter((artboard) => artboard.scope === artboardScope)
    .slice(0, 6);
  const recentUrls =
    target.kind === "project"
      ? dedupeProjectRecentUrls([lastAppUrl, ...(configuredUrls ?? []), ...projectRecentUrls], 3)
      : [];

  const handleOpenCustomUrl = (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizeQuickLocalUrl(urlDraft);
    if (!normalized) return;
    onOpenAppUrl(normalized);
  };

  const serverRunningUrl =
    managedServer?.status === "running" && managedServer.url ? managedServer.url : null;

  const projectPicker = (
    <Combobox
      filteredItems={filteredPickerItems}
      inputValue={pickerQuery}
      items={pickerItems}
      itemToStringLabel={(item) => item.label}
      open={pickerOpen}
      value={selectedPickerItem}
      onInputValueChange={setPickerQuery}
      onOpenChange={(nextOpen) => {
        setPickerOpen(nextOpen);
        if (!nextOpen) {
          setPickerQuery("");
        }
      }}
      onValueChange={(item) => {
        if (!item) return;
        setPickerOpen(false);
        setPickerQuery("");
        if (!item.entry) {
          onSelectTarget({
            kind: "studio",
            projectKey: STUDIO_PICKER_VALUE,
            workspaceRoot: null,
            title: gt`Studio`,
          });
          return;
        }
        const chosen = item.entry.targetProject;
        onSelectTarget({
          kind: "project",
          projectKey: item.entry.group.projectKey,
          environmentId: chosen.environmentId,
          projectId: chosen.id,
          workspaceRoot: chosen.workspaceRoot,
          title: item.entry.group.displayName,
        });
      }}
    >
      <ComboboxTrigger render={<InlineButton tone="picker" />}>
        {target.kind === "studio" ? (
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <PaletteIcon className="size-5 shrink-0 text-primary sm:size-6" />
            <span>{gt`Studio`}</span>
          </span>
        ) : (
          <DraftProjectName value={target.title} singleLine />
        )}
      </ComboboxTrigger>
      <ComboboxPopup align="center" sideOffset={8} className="w-72">
        <ComboboxSearchInput placeholder={gt`Switch workspace or Studio`} />
        <ComboboxEmpty>
          <T>No matching projects</T>
        </ComboboxEmpty>
        <ComboboxList>
          {(item: DesignHomePickerItem) => {
            if (!item.entry) {
              return (
                <ComboboxItem key={item.value} value={item}>
                  <PaletteIcon className="size-4 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      <T>Studio</T>
                    </div>
                    <div className="truncate text-2xs text-muted-foreground">
                      <T>Standalone graphics and artboards</T>
                    </div>
                  </div>
                </ComboboxItem>
              );
            }
            const { group } = item.entry;
            return (
              <ComboboxItem key={item.value} value={item}>
                <ProjectFavicon
                  project={group}
                  fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
                  className="size-4 shrink-0"
                />
                <span className="min-w-0 flex-1 truncate text-sm">
                  <DraftProjectName value={item.label} />
                </span>
                {showProjectEnvironments ? (
                  <ProjectEnvironmentBadge
                    group={group}
                    primaryEnvironmentId={primaryEnvironmentId}
                    machineByEnvironmentId={environmentMachineById}
                  />
                ) : null}
              </ComboboxItem>
            );
          }}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background text-foreground">
      <header className="drag-region flex h-(--workspace-topbar-height) shrink-0 items-center justify-between gap-3 pl-(--workspace-controls-left) pr-(--workspace-controls-right)">
        <SidebarBrand onBackdrop={false} className="ml-0 md:ml-0" />
        <div className="[-webkit-app-region:no-drag]">
          <Button variant="ghost-muted" size="xs" onClick={onBackToBuild}>
            <ArrowLeftIcon className="size-3.5" />
            <span>
              <T>Back to Build</T>
            </span>
          </Button>
        </div>
      </header>

      <main className="scrollbar-gutter-both flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pt-6 pb-12">
        <div className="my-auto flex w-full max-w-3xl flex-col gap-7">
          <div className="flex flex-col items-center gap-2.5 text-center">
            <h1 className="text-2xl font-normal tracking-tight text-foreground sm:text-3xl">
              {target.kind === "studio" ? (
                <T>
                  What would you like to create in <Var>{projectPicker}</Var>?
                </T>
              ) : (
                <T>
                  What would you like to design in <Var>{projectPicker}</Var>?
                </T>
              )}
            </h1>
            <p className="max-w-xl text-sm text-muted-foreground">
              {target.kind === "studio" ? (
                <T>
                  Create posters, hero cards, thumbnails, and export-ready artboards without tying
                  them to a repository.
                </T>
              ) : (
                <T>
                  Open your live app for visual DOM and CSS edits, or launch an artboard inside this
                  workspace.
                </T>
              )}
            </p>
          </div>

          <div
            className={
              target.kind === "project"
                ? "grid grid-cols-1 gap-4 md:grid-cols-2"
                : "mx-auto w-full max-w-lg"
            }
          >
            {target.kind === "project" ? (
              <section className="flex flex-col justify-between gap-4 rounded-xl border border-border/75 bg-card/70 p-5">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <GlobeIcon className="size-4 text-primary" />
                      <span>
                        <T>Live App</T>
                      </span>
                    </div>
                    {serverRunningUrl ? (
                      <span className="rounded-full bg-success/15 px-2 py-0.5 text-2xs font-medium text-success">
                        <T>Running</T>
                      </span>
                    ) : managedServer?.status === "starting" ? (
                      <span className="rounded-full bg-warning-surface px-2 py-0.5 text-2xs font-medium text-warning-foreground">
                        <T>Starting</T>
                      </span>
                    ) : null}
                  </div>
                  {managedServer?.error ? (
                    <p className="text-xs leading-relaxed text-destructive">
                      {managedServer.error}
                    </p>
                  ) : serverRunningUrl ? (
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {serverRunningUrl}
                    </p>
                  ) : lastAppUrl ? (
                    <p className="truncate font-mono text-xs text-muted-foreground">{lastAppUrl}</p>
                  ) : (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      <T>
                        Boot the project dev server or attach any local URL to inspect layers and
                        edit styles live.
                      </T>
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {serverRunningUrl ? (
                      <>
                        <Button size="sm" onClick={() => onOpenAppUrl(serverRunningUrl)}>
                          <GlobeIcon className="size-3.5" />
                          <span>
                            <T>Open live app</T>
                          </span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onServerAction("restart")}
                        >
                          <RotateCwIcon className="size-3.5" />
                          <span>
                            <T>Restart</T>
                          </span>
                        </Button>
                      </>
                    ) : managedServer?.status === "starting" ? (
                      <Button size="sm" disabled>
                        <Loader2Icon className="size-3.5 animate-spin" />
                        <span>
                          <T>Starting dev server…</T>
                        </span>
                      </Button>
                    ) : (
                      <>
                        <Button size="sm" onClick={() => onServerAction("ensure")}>
                          <PlayIcon className="size-3.5" />
                          <span>
                            {managedServer?.status === "error" ? (
                              <T>Retry dev server</T>
                            ) : (
                              <T>Start live app</T>
                            )}
                          </span>
                        </Button>
                        {lastAppUrl ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onOpenAppUrl(lastAppUrl)}
                          >
                            <span>
                              <T>Open last URL</T>
                            </span>
                          </Button>
                        ) : null}
                      </>
                    )}
                  </div>

                  <form onSubmit={handleOpenCustomUrl} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={urlDraft}
                      onChange={(event) => setUrlDraft(event.target.value)}
                      placeholder={gt`http://localhost:3000`}
                      aria-label={gt`Local app URL`}
                      className="h-7 min-w-0 flex-1 rounded-md border border-border/80 bg-background/70 px-2.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground/65 focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                    />
                    <Button
                      variant="secondary"
                      size="xs"
                      type="submit"
                      disabled={urlDraft.trim().length === 0}
                    >
                      <T>Open</T>
                    </Button>
                  </form>
                </div>
              </section>
            ) : null}

            <section className="flex flex-col justify-between gap-4 rounded-xl border border-border/75 bg-card/70 p-5">
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <FrameIcon className="size-4 text-primary" />
                  <span>
                    <T>Blank Artboard</T>
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <T>
                    Start a layered canvas for social cards, slides, and posters with PNG, SVG, and
                    PDF export.
                  </T>
                </p>
              </div>

              <div className="flex flex-col gap-2.5">
                <div>
                  <Button
                    size="sm"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "1:1",
                        title: gt`Untitled Artboard`,
                      })
                    }
                  >
                    <PlusIcon className="size-3.5" />
                    <span>
                      <T>New artboard</T>
                    </span>
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "1:1",
                        title: gt`Square 1:1`,
                      })
                    }
                  >
                    <T>1:1 Square</T>
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "4:5",
                        title: gt`Poster 4:5`,
                      })
                    }
                  >
                    <T>4:5 Poster</T>
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "16:9",
                        title: gt`Slide 16:9`,
                      })
                    }
                  >
                    <T>16:9 Slide</T>
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "og",
                        title: gt`OG Card`,
                      })
                    }
                  >
                    <T>OG 1200x630</T>
                  </Button>
                </div>
              </div>
            </section>
          </div>

          {scopedArtboards.length > 0 || recentUrls.length > 0 ? (
            <section className="flex flex-col gap-2.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <HistoryIcon className="size-3.5" />
                <span>
                  <T>Recent</T>
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentUrls.map((recentUrl) => (
                  <button
                    key={recentUrl}
                    type="button"
                    onClick={() => onOpenAppUrl(recentUrl)}
                    className="inline-flex max-w-xs cursor-pointer items-center gap-2 rounded-lg border border-border/75 bg-card/60 px-3 py-1.5 text-xs text-foreground transition-colors hover:border-border hover:bg-accent/50"
                  >
                    <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate font-mono">{formatRecentUrlLabel(recentUrl)}</span>
                  </button>
                ))}
                {scopedArtboards.map((artboard) => (
                  <button
                    key={artboard.id}
                    type="button"
                    onClick={() => onOpenArtboard(artboard)}
                    className="inline-flex max-w-xs cursor-pointer items-center gap-2 rounded-lg border border-border/75 bg-card/60 px-3 py-1.5 text-xs text-foreground transition-colors hover:border-border hover:bg-accent/50"
                  >
                    <FrameIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate font-medium">{artboard.title}</span>
                    <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                      {artboard.width}x{artboard.height}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}
