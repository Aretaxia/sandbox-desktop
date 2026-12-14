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
  LayoutTemplateIcon,
  Loader2Icon,
  MonitorIcon,
  PaletteIcon,
  PlayIcon,
  PlusIcon,
  RotateCwIcon,
  SmartphoneIcon,
  TabletIcon,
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
  const [promptKind, setPromptKind] = useState<"prototype" | "artboard">("prototype");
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
    if (promptKind === "prototype" && target.kind === "project" && serverRunningUrl) {
      onOpenAppUrl(serverRunningUrl);
    } else {
      onCreateArtboard({
        scope: artboardScope,
        preset: promptKind === "prototype" ? "desktop" : "1:1",
        title: trimmed.length > 42 ? `${trimmed.slice(0, 39)}…` : trimmed,
      });
    }
    requestDesignPrompt(trimmed);
  };

  const buildLandingPrototypeHtml = (title: string) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, system-ui, -apple-system, sans-serif; color: #0f172a; background: #ffffff; }
    header { display: flex; align-items: center; justify-content: space-between; max-width: 1120px; margin: 0 auto; padding: 20px 24px; }
    nav { display: flex; gap: 24px; font-size: 14px; color: #475569; }
    .hero { max-width: 1120px; margin: 0 auto; padding: 72px 24px 56px; text-align: center; }
    .pill { display: inline-block; padding: 6px 12px; border-radius: 999px; background: #eef2ff; color: #4f46e5; font-size: 12px; font-weight: 600; margin-bottom: 20px; }
    h1 { margin: 0 0 18px; font-size: 52px; line-height: 1.08; letter-spacing: -0.03em; }
    .sub { margin: 0 auto 32px; max-width: 580px; font-size: 18px; line-height: 1.6; color: #475569; }
    .cta { display: inline-flex; gap: 12px; }
    .btn { padding: 12px 22px; border-radius: 8px; font-size: 14px; font-weight: 600; text-decoration: none; }
    .btn-primary { background: #0f172a; color: #ffffff; }
    .btn-secondary { border: 1px solid #cbd5e1; color: #0f172a; }
    .grid { max-width: 1120px; margin: 0 auto; padding: 24px 24px 80px; display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 20px; }
    .card { padding: 24px; border-radius: 12px; border: 1px solid #e2e8f0; background: #f8fafc; }
    .card h3 { margin: 0 0 8px; font-size: 16px; }
    .card p { margin: 0; font-size: 14px; line-height: 1.5; color: #64748b; }
  </style>
</head>
<body>
  <header>
    <strong>${title}</strong>
    <nav><span>Features</span><span>Pricing</span><span>Docs</span></nav>
  </header>
  <section class="hero">
    <span class="pill">Now in Beta</span>
    <h1>Build faster with clarity</h1>
    <p class="sub">A clean, responsive landing page prototype. Double-click any copy to edit, or prompt the agent to customize.</p>
    <div class="cta">
      <a href="#start" class="btn btn-primary">Get Started</a>
      <a href="#demo" class="btn btn-secondary">Live Demo</a>
    </div>
  </section>
  <section class="grid">
    <div class="card"><h3>Fast Iteration</h3><p>Edit layout, spacing, and copy directly on the canvas.</p></div>
    <div class="card"><h3>Responsive Frames</h3><p>Preview desktop, tablet, and mobile breakpoints instantly.</p></div>
    <div class="card"><h3>Ship to Code</h3><p>Hand off your finished prototype straight into Build mode.</p></div>
  </section>
</body>
</html>`;

  const buildAppShellPrototypeHtml = (title: string) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, system-ui, -apple-system, sans-serif; color: #0f172a; background: #f8fafc; display: flex; min-height: 100vh; }
    aside { width: 230px; background: #ffffff; border-right: 1px solid #e2e8f0; padding: 20px 14px; display: flex; flex-direction: column; gap: 6px; }
    .brand { font-weight: 700; font-size: 15px; padding: 0 10px 12px; }
    .nav-item { padding: 8px 10px; border-radius: 7px; font-size: 13px; color: #475569; }
    .nav-item.active { background: #f1f5f9; color: #0f172a; font-weight: 600; }
    main { flex: 1; padding: 28px 32px; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    .muted { margin: 0 0 24px; font-size: 13px; color: #64748b; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin-bottom: 24px; }
    .stat { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; }
    .stat-label { font-size: 12px; color: #64748b; }
    .stat-val { font-size: 24px; font-weight: 700; margin-top: 4px; }
    .panel { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 24px; min-height: 220px; }
  </style>
</head>
<body>
  <aside>
    <div class="brand">${title}</div>
    <div class="nav-item active">Overview</div>
    <div class="nav-item">Projects</div>
    <div class="nav-item">Activity</div>
    <div class="nav-item">Settings</div>
  </aside>
  <main>
    <h1>Dashboard Overview</h1>
    <p class="muted">App shell prototype — edit blocks or send to Build when ready.</p>
    <div class="stats">
      <div class="stat"><div class="stat-label">Active Users</div><div class="stat-val">1,420</div></div>
      <div class="stat"><div class="stat-label">Shipped Builds</div><div class="stat-val">38</div></div>
      <div class="stat"><div class="stat-label">Conversion</div><div class="stat-val">4.8%</div></div>
    </div>
    <div class="panel"><strong>Recent Activity</strong></div>
  </main>
</body>
</html>`;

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
        {showCollapsedBrand ? (
          <div className="[-webkit-app-region:no-drag]">
            <Button variant="ghost-muted" size="xs" onClick={onBackToBuild}>
              <ArrowLeftIcon className="size-3.5" />
              <span>
                <T>Back to Build</T>
              </span>
            </Button>
          </div>
        ) : null}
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

        <div className="my-auto flex w-full max-w-3xl flex-col items-center gap-6">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <h1 className="text-xl font-medium tracking-tight text-foreground sm:text-2xl">
              <T>
                What do you want to design in <Var>{projectPicker}</Var>?
              </T>
            </h1>
            <p className="max-w-md text-xs text-muted-foreground/85">
              {target.kind === "studio" ? (
                <T>Start a responsive UI prototype, a blank artboard, or drop an image to edit.</T>
              ) : (
                <T>Prototype a new UI, connect to your live app, or start a graphic artboard.</T>
              )}
            </p>
          </div>

          <div
            data-sandbox-design-starter-bar
            className={cn(
              "grid w-full gap-3",
              target.kind === "project"
                ? "grid-cols-1 md:grid-cols-3"
                : "grid-cols-1 sm:grid-cols-2",
            )}
          >
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-border/60 bg-popover/85 p-4 shadow-sm backdrop-blur-md">
              <div className="flex flex-col gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                  <LayoutTemplateIcon className="size-4 text-primary" />
                  <T>UI Prototype</T>
                </span>
                <p className="text-xs text-muted-foreground">
                  <T>Design website or app mockups with responsive frames—no server needed.</T>
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-3 gap-1.5">
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "desktop",
                        title: gt`Desktop Prototype`,
                      })
                    }
                  >
                    <MonitorIcon className="size-3" />
                    <span>
                      <T>Desktop</T>
                    </span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "tablet",
                        title: gt`Tablet Prototype`,
                      })
                    }
                  >
                    <TabletIcon className="size-3" />
                    <span>
                      <T>Tablet</T>
                    </span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "mobile",
                        title: gt`Mobile Prototype`,
                      })
                    }
                  >
                    <SmartphoneIcon className="size-3" />
                    <span>
                      <T>Mobile</T>
                    </span>
                  </Button>
                </div>

                <div className="flex items-center gap-1 pt-0.5">
                  <span className="mr-1 text-3xs text-muted-foreground">
                    <T>Templates:</T>
                  </span>
                  <Button
                    variant="ghost-muted"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "desktop",
                        title: gt`Landing Page`,
                        initialHtml: buildLandingPrototypeHtml(gt`Landing Page`),
                      })
                    }
                  >
                    <T>Landing</T>
                  </Button>
                  <Button
                    variant="ghost-muted"
                    size="xs"
                    disabled={creatingArtboard}
                    onClick={() =>
                      onCreateArtboard({
                        scope: artboardScope,
                        preset: "desktop",
                        title: gt`App Shell`,
                        initialHtml: buildAppShellPrototypeHtml(gt`App Shell`),
                      })
                    }
                  >
                    <T>App Shell</T>
                  </Button>
                </div>
              </div>
            </div>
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
            <div className="flex shrink-0 items-center rounded-md border border-border/60 bg-muted/40 p-0.5 text-3xs">
              <button
                type="button"
                onClick={() => setPromptKind("prototype")}
                className={cn(
                  "rounded px-2 py-0.5 font-medium transition-colors",
                  promptKind === "prototype"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <T>UI Prototype</T>
              </button>
              <button
                type="button"
                onClick={() => setPromptKind("artboard")}
                className={cn(
                  "rounded px-2 py-0.5 font-medium transition-colors",
                  promptKind === "artboard"
                    ? "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <T>Artboard</T>
              </button>
            </div>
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
