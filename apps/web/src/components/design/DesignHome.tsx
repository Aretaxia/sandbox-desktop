import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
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
import {
  type PendingDesignCreateArtboardInput,
  requestDesignPrompt,
} from "@sandbox/design/react/designWorkspaceStore";
import { T, Var, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  ArrowUpIcon,
  FrameIcon,
  GlobeIcon,
  ImagePlusIcon,
  Loader2Icon,
  PaletteIcon,
  PlayIcon,
  PlusIcon,
  RotateCwIcon,
} from "lucide-react";

import { useOrderWhileOpen } from "~/hooks/useOrderWhileOpen";
import { useScratchProject } from "~/hooks/useScratchProject";
import { cn } from "~/lib/utils";
import {
  buildSidebarProjectPickerEntries,
  type SidebarProjectPickerEntry,
} from "~/sidebarProjectGrouping";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";
import { useEnvironmentLookups, useSortedProjectGroups } from "../CommandPaletteLookups";
import { DraftProjectName } from "../chat/DraftProjectName";
import { ProjectEnvironmentBadge } from "../ProjectEnvironmentBadge";
import { ProjectFavicon } from "../ProjectFavicon";
import { SidebarBrand } from "../sidebar/SidebarChrome";
import { Button, InlineButton } from "../ui/button";
import { useSidebar } from "../ui/sidebar";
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
  readonly lastAppUrl: string | null;
  readonly configuredUrls?: ReadonlyArray<string> | undefined;
  readonly projectRecentUrls: ReadonlyArray<string>;
  readonly onOpenAppUrl: (url: string) => void;
  readonly onServerAction: (action: "ensure" | "restart", command?: string) => void;
  readonly onCreateArtboard: (input: PendingDesignCreateArtboardInput) => void;
  readonly creatingArtboard?: boolean;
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
  lastAppUrl,
  configuredUrls,
  projectRecentUrls,
  onOpenAppUrl,
  onServerAction,
  onCreateArtboard,
  creatingArtboard = false,
}: DesignHomeProps) {
  const gt = useGT();
  const { open: sidebarOpen, isMobile } = useSidebar();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [urlDraft, setUrlDraft] = useState("");
  const [promptDraft, setPromptDraft] = useState("");
  const imageUploadRef = useRef<HTMLInputElement | null>(null);
  const pickerFilter = useComboboxFilter();

  const handleOpenImageUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        const stem = file.name.replace(/\.[^.]+$/, "").trim() || gt`Image Artboard`;
        onCreateArtboard({
          scope: artboardScope,
          preset: "custom",
          title: stem,
          initialImageSrc: reader.result,
        });
      }
    };
    reader.readAsDataURL(file);
  };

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

  const handleSubmitDesignPrompt = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = promptDraft.trim();
    if (!trimmed) return;
    setPromptDraft("");
    if (target.kind === "project" && serverRunningUrl) {
      onOpenAppUrl(serverRunningUrl);
    } else {
      onCreateArtboard({
        scope: artboardScope,
        preset: "1:1",
        title: trimmed.length > 42 ? `${trimmed.slice(0, 39)}…` : trimmed,
      });
    }
    requestDesignPrompt(trimmed);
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

  const showCollapsedBrand = !sidebarOpen || isMobile;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-background text-foreground">
      <header
        className={cn(
          "drag-region flex h-(--workspace-topbar-height) shrink-0 items-center justify-between gap-3 pr-(--workspace-controls-right)",
          showCollapsedBrand ? COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS : "pl-4",
        )}
      >
        {showCollapsedBrand ? (
          <SidebarBrand onBackdrop={false} className="ml-0 md:ml-0" />
        ) : (
          <div />
        )}
        <div className="[-webkit-app-region:no-drag]">
          <Button variant="ghost-muted" size="xs" onClick={onBackToBuild}>
            <ArrowLeftIcon className="size-3.5" />
            <span>
              <T>Back to Build</T>
            </span>
          </Button>
        </div>
      </header>

      <main
        className="scrollbar-gutter-both relative flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pt-8 pb-12"
        style={{
          backgroundImage:
            "radial-gradient(circle, color-mix(in oklab, var(--border) 45%, transparent) 1px, transparent 1px)",
          backgroundSize: "18px 18px",
        }}
      >
        <input
          ref={imageUploadRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleOpenImageUpload}
        />

        <div className="my-auto flex w-full max-w-2xl flex-col items-center gap-6">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <h1 className="text-xl font-medium tracking-tight text-foreground sm:text-2xl">
              <T>
                What do you want to design in <Var>{projectPicker}</Var>?
              </T>
            </h1>
            <p className="max-w-md text-xs text-muted-foreground/85">
              {target.kind === "studio" ? (
                <T>
                  Start a blank artboard or drop an image to create an exact-fit editable canvas.
                </T>
              ) : (
                <T>Work on your live website or app, or start a new artboard.</T>
              )}
            </p>
          </div>

          <div
            data-sandbox-design-starter-bar
            className={cn(
              "grid w-full gap-3",
              target.kind === "project" ? "grid-cols-1 sm:grid-cols-2" : "max-w-md grid-cols-1",
            )}
          >
            {target.kind === "project" ? (
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-border/60 bg-popover/85 p-4 shadow-sm backdrop-blur-md">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <GlobeIcon className="size-4 text-primary" />
                      <T>Live App</T>
                    </span>
                    {serverRunningUrl ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-2 py-0.5 font-mono text-3xs text-success">
                        <span className="size-1.5 rounded-full bg-success" />
                        {formatRecentUrlLabel(serverRunningUrl)}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <T>Inspect and edit your running website or app visually.</T>
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  {serverRunningUrl ? (
                    <Button className="w-full" onClick={() => onOpenAppUrl(serverRunningUrl)}>
                      <GlobeIcon className="size-3.5" />
                      <span>
                        <T>Open Live App</T>
                      </span>
                    </Button>
                  ) : managedServer?.status === "starting" ? (
                    <Button className="w-full" disabled>
                      <Loader2Icon className="size-3.5 animate-spin" />
                      <span>
                        <T>Starting dev server…</T>
                      </span>
                    </Button>
                  ) : (
                    <Button className="w-full" onClick={() => onServerAction("ensure")}>
                      <PlayIcon className="size-3.5" />
                      <span>
                        {managedServer?.status === "error" ? (
                          <T>Retry Live App</T>
                        ) : (
                          <T>Start & Open App</T>
                        )}
                      </span>
                    </Button>
                  )}

                  <form
                    onSubmit={handleOpenCustomUrl}
                    className="flex w-full items-center gap-1.5 rounded-lg border border-border/50 bg-background/60 px-2 py-1 transition-colors focus-within:border-border"
                  >
                    <input
                      type="text"
                      value={urlDraft}
                      onChange={(event) => setUrlDraft(event.target.value)}
                      placeholder={serverRunningUrl ?? lastAppUrl ?? gt`http://localhost:3000`}
                      aria-label={gt`Local app URL`}
                      className="h-5 min-w-0 flex-1 bg-transparent font-mono text-2xs text-foreground outline-none placeholder:text-muted-foreground/65"
                    />
                    <Button
                      variant="ghost"
                      size="xs"
                      type="submit"
                      disabled={urlDraft.trim().length === 0 && !lastAppUrl}
                      onClick={(event) => {
                        if (urlDraft.trim().length === 0 && lastAppUrl) {
                          event.preventDefault();
                          onOpenAppUrl(lastAppUrl);
                        }
                      }}
                    >
                      <T>Open</T>
                    </Button>
                    {serverRunningUrl ? (
                      <Button
                        variant="ghost-muted"
                        size="icon-xs"
                        type="button"
                        onClick={() => onServerAction("restart")}
                        aria-label={gt`Restart dev server`}
                      >
                        <RotateCwIcon className="size-3" />
                      </Button>
                    ) : null}
                  </form>

                  {recentUrls.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {recentUrls.map((recentUrl) => (
                        <button
                          key={recentUrl}
                          type="button"
                          onClick={() => onOpenAppUrl(recentUrl)}
                          className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-md border border-border/40 bg-background/50 px-1.5 py-0.5 font-mono text-3xs text-muted-foreground transition-colors hover:border-border/80 hover:text-foreground"
                        >
                          <span className="truncate">{formatRecentUrlLabel(recentUrl)}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {managedServer?.error ? (
                    <p role="alert" className="text-2xs text-destructive">
                      {managedServer.error}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="flex flex-col justify-between gap-4 rounded-xl border border-border/60 bg-popover/85 p-4 shadow-sm backdrop-blur-md">
              <div className="flex flex-col gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <FrameIcon className="size-4 text-primary" />
                  <T>New Artboard</T>
                </span>
                <p className="text-xs text-muted-foreground">
                  <T>Create a blank canvas, poster, slide, or import an image.</T>
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <Button
                    variant={target.kind === "studio" ? "default" : "secondary"}
                    className="flex-1"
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
                      <T>Blank Artboard</T>
                    </span>
                  </Button>
                  <Button
                    variant="outline"
                    disabled={creatingArtboard}
                    onClick={() => imageUploadRef.current?.click()}
                  >
                    <ImagePlusIcon className="size-3.5" />
                    <span>
                      <T>Open Image</T>
                    </span>
                  </Button>
                </div>

                <div className="flex items-center gap-1 pt-0.5">
                  <span className="mr-1 text-3xs text-muted-foreground">
                    <T>Presets:</T>
                  </span>
                  {(
                    [
                      { preset: "1:1", label: "1:1", title: gt`Square 1:1` },
                      { preset: "4:5", label: "4:5", title: gt`Poster 4:5` },
                      { preset: "16:9", label: "16:9", title: gt`Slide 16:9` },
                      { preset: "og", label: "OG", title: gt`OG Card` },
                    ] as const
                  ).map((item) => (
                    <Button
                      key={item.preset}
                      variant="ghost-muted"
                      size="xs"
                      disabled={creatingArtboard}
                      onClick={() =>
                        onCreateArtboard({
                          scope: artboardScope,
                          preset: item.preset,
                          title: item.title,
                        })
                      }
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <form
            onSubmit={handleSubmitDesignPrompt}
            className="flex w-full items-center gap-2 rounded-xl border border-border/60 bg-popover/85 px-3 py-2 shadow-sm backdrop-blur-md transition-colors focus-within:border-border"
          >
            <PaletteIcon className="size-4 shrink-0 text-primary" />
            <input
              type="text"
              value={promptDraft}
              onChange={(event) => setPromptDraft(event.currentTarget.value)}
              placeholder={gt`Describe what you want to design…`}
              aria-label={gt`Describe what you want to design`}
              className="h-7 min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/75"
            />
            <Button
              type="submit"
              size="icon-xs"
              disabled={promptDraft.trim().length === 0 || creatingArtboard}
              aria-label={gt`Start designing`}
            >
              <ArrowUpIcon className="size-3.5" />
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
