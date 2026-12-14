import { useEffect, useState } from "react";
import {
  type DesignArtboardSummary,
  type DesignSidebarTarget,
  requestDesignCreateArtboard,
  requestDesignDeleteArtboard,
  requestDesignOpenArtboard,
  requestDesignOpenLiveApp,
  requestDesignSelectTarget,
  useDesignActiveHomeTargetKey,
  useDesignActiveLiveServerSummary,
  useDesignArtboards,
} from "@sandbox/design/react/designWorkspaceStore";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { T, useGT } from "gt-react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  CopyPlusIcon,
  FrameIcon,
  GlobeIcon,
  ImageIcon,
  PaletteIcon,
  PlusIcon,
  SearchIcon,
  SquarePenIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";

import { isElectron } from "~/env";
import { useScratchProject } from "~/hooks/useScratchProject";
import { cn } from "~/lib/utils";
import { buildSidebarProjectPickerEntries } from "~/sidebarProjectGrouping";
import {
  useEnvironmentBearerToken,
  useEnvironmentHttpBaseUrl,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { useEnvironmentLookups, useSortedProjectGroups } from "../CommandPaletteLookups";
import { DraftProjectName } from "../chat/DraftProjectName";
import { ProjectFavicon } from "../ProjectFavicon";
import { designCredentials, designEndpointUrl } from "../preview/designFetch";
import { SidebarChromeHeader } from "../sidebar/SidebarChrome";
import { SidebarHeaderIconButton } from "../sidebar/SidebarThreadHeader";
import { SidebarContent, SidebarGroup, SidebarInput } from "../ui/sidebar";

interface DesignSidebarAsset {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly kind: "artboard" | "asset";
  readonly scope: "project" | "studio";
  readonly url: string;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}

function formatShortUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.pathname === "/" ? parsed.host : `${parsed.host}${parsed.pathname}`;
  } catch {
    return rawUrl;
  }
}

export function DesignHomeSidebar() {
  const gt = useGT();
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedKeys, setCollapsedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [expandedExtraKeys, setExpandedExtraKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [artboardsByWorkspace, setArtboardsByWorkspace] = useState<
    Readonly<Record<string, ReadonlyArray<DesignArtboardSummary>>>
  >({});
  const [assetsByWorkspace, setAssetsByWorkspace] = useState<
    Readonly<Record<string, ReadonlyArray<DesignSidebarAsset>>>
  >({});

  const activeTargetKey = useDesignActiveHomeTargetKey();
  const liveServer = useDesignActiveLiveServerSummary();
  const activeArtboards = useDesignArtboards();

  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { environmentLabelById } = useEnvironmentLookups();
  const projectGroups = useSortedProjectGroups(environmentLabelById);
  const { scratchWorkspaceRootFor } = useScratchProject();
  const environmentHttpBaseUrl = useEnvironmentHttpBaseUrl(primaryEnvironmentId);
  const bearerToken = useEnvironmentBearerToken(primaryEnvironmentId);

  const projectEntries = buildSidebarProjectPickerEntries({
    groups: pickableProjectGroups(projectGroups),
    preferredProjectRef: null,
  }).filter(
    ({ targetProject }) =>
      !isScratchProject(targetProject, scratchWorkspaceRootFor(targetProject.environmentId)),
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const isExpanded = (key: string) => {
    if (normalizedQuery.length > 0) return true;
    if (collapsedKeys.has(key)) return false;
    return key === activeTargetKey || expandedExtraKeys.has(key);
  };

  const toggleExpanded = (key: string) => {
    const currentlyExpanded = isExpanded(key);
    if (currentlyExpanded) {
      setCollapsedKeys((prev) => new Set(prev).add(key));
      setExpandedExtraKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    } else {
      setCollapsedKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      setExpandedExtraKeys((prev) => new Set(prev).add(key));
    }
  };

  const expandedWorkspaceRoots: string[] = [];
  for (const { group, targetProject } of projectEntries) {
    const expanded =
      normalizedQuery.length > 0 ||
      (!collapsedKeys.has(group.projectKey) &&
        (group.projectKey === activeTargetKey || expandedExtraKeys.has(group.projectKey)));
    if (expanded && targetProject.workspaceRoot) {
      expandedWorkspaceRoots.push(targetProject.workspaceRoot);
    }
  }

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads project artboards and image assets when a project is expanded in Design sidebar
  useEffect(() => {
    if (!environmentHttpBaseUrl || expandedWorkspaceRoots.length === 0) return;
    let cancelled = false;
    const authHeaders = bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined;
    const fetchOpts: RequestInit = {
      method: "GET",
      credentials: designCredentials(authHeaders),
      ...(authHeaders ? { headers: authHeaders } : {}),
    };
    for (const root of expandedWorkspaceRoots) {
      const qs = `?workspaceRoot=${encodeURIComponent(root)}`;
      if (artboardsByWorkspace[root] === undefined) {
        void fetch(
          `${designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards")}${qs}`,
          fetchOpts,
        )
          .then((res) => (res.ok ? res.json() : null))
          .then(
            (data: { ok?: boolean; artboards?: ReadonlyArray<DesignArtboardSummary> } | null) => {
              if (cancelled || !data?.ok || !Array.isArray(data.artboards)) return;
              setArtboardsByWorkspace((prev) => ({
                ...prev,
                [root]: data.artboards ?? [],
              }));
            },
          )
          .catch(() => undefined);
      }
      if (assetsByWorkspace[root] === undefined) {
        void fetch(
          `${designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/assets")}${qs}`,
          fetchOpts,
        )
          .then((res) => (res.ok ? res.json() : null))
          .then((data: { ok?: boolean; assets?: ReadonlyArray<DesignSidebarAsset> } | null) => {
            if (cancelled || !data?.ok || !Array.isArray(data.assets)) return;
            setAssetsByWorkspace((prev) => ({
              ...prev,
              [root]: (data.assets ?? []).filter((item) => item.kind === "asset"),
            }));
          })
          .catch(() => undefined);
      }
    }
    return () => {
      cancelled = true;
    };
  }, [
    artboardsByWorkspace,
    assetsByWorkspace,
    bearerToken,
    environmentHttpBaseUrl,
    expandedWorkspaceRoots,
  ]);

  const studioArtboards = activeArtboards.filter(
    (artboard) =>
      artboard.scope === "studio" &&
      (!normalizedQuery ||
        artboard.title.toLowerCase().includes(normalizedQuery) ||
        artboard.fileName.toLowerCase().includes(normalizedQuery)),
  );

  const studioTarget: DesignSidebarTarget = {
    kind: "studio",
    projectKey: "__studio__",
    workspaceRoot: null,
    title: gt`Studio`,
  };

  return (
    <div className="flex h-full min-h-0 flex-col" data-sandbox-design-left-sidebar>
      <SidebarChromeHeader isElectron={isElectron} />

      <SidebarGroup className="z-[1] pt-0 pb-1.5">
        <div className="isolate flex items-center gap-1">
          <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-within:bg-sidebar-row-hover focus-within:text-sidebar-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring/70">
            <SearchIcon className="size-4 shrink-0 text-(--sidebar-icon-color)" />
            <SidebarInput
              nativeInput
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.currentTarget.value)}
              placeholder={gt`Search`}
              aria-label={gt`Search projects and designs`}
              className="min-w-0 flex-1"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label={gt`Clear search`}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-3" />
              </button>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center">
            <SidebarHeaderIconButton
              label={gt`New artboard`}
              tooltip={gt`New artboard`}
              onClick={() => {
                const isProjectScope = activeTargetKey && activeTargetKey !== "__studio__";
                if (!isProjectScope) {
                  requestDesignSelectTarget(studioTarget);
                }
                requestDesignCreateArtboard({
                  scope: isProjectScope ? "project" : "studio",
                  preset: "1:1",
                  title: gt`Untitled Artboard`,
                });
              }}
            >
              <SquarePenIcon />
            </SidebarHeaderIconButton>
          </div>
        </div>
      </SidebarGroup>

      <SidebarContent>
        <div className="flex flex-col gap-1 px-2 pb-4">
          {projectEntries.map(({ group, targetProject }) => {
            const target: DesignSidebarTarget = {
              kind: "project",
              projectKey: group.projectKey,
              environmentId: targetProject.environmentId,
              projectId: targetProject.id,
              workspaceRoot: targetProject.workspaceRoot,
              title: group.displayName,
            };
            const isSelectedProject = activeTargetKey === group.projectKey;
            const rawArtboards = isSelectedProject
              ? activeArtboards.filter((a) => a.scope === "project")
              : (artboardsByWorkspace[targetProject.workspaceRoot] ?? []).filter(
                  (a) => a.scope === "project",
                );
            const filteredProjectArtboards = normalizedQuery
              ? rawArtboards.filter(
                  (a) =>
                    a.title.toLowerCase().includes(normalizedQuery) ||
                    a.fileName.toLowerCase().includes(normalizedQuery),
                )
              : rawArtboards;
            const projectMatchesQuery =
              !normalizedQuery ||
              group.displayName.toLowerCase().includes(normalizedQuery) ||
              filteredProjectArtboards.length > 0;
            if (!projectMatchesQuery) return null;

            const expanded = isExpanded(group.projectKey);
            const isProjectServer =
              liveServer !== null && liveServer.workspaceRoot === targetProject.workspaceRoot;
            const serverRunningUrl =
              isProjectServer && liveServer.status === "running" && liveServer.url
                ? liveServer.url
                : null;

            return (
              <div key={group.projectKey} className="flex flex-col">
                <div
                  className={cn(
                    "group/proj flex h-7 items-center gap-1 rounded-md px-1.5 text-xs transition-colors",
                    isSelectedProject
                      ? "bg-accent/70 text-foreground font-medium"
                      : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                  )}
                >
                  <button
                    type="button"
                    aria-label={expanded ? gt`Collapse project` : gt`Expand project`}
                    onClick={() => toggleExpanded(group.projectKey)}
                    className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground/75 hover:text-foreground"
                  >
                    {expanded ? (
                      <ChevronDownIcon className="size-3" />
                    ) : (
                      <ChevronRightIcon className="size-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      requestDesignSelectTarget(target);
                      if (!expanded) {
                        toggleExpanded(group.projectKey);
                      }
                    }}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
                  >
                    <ProjectFavicon project={group} className="size-3.5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      <DraftProjectName value={group.displayName} singleLine />
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={gt`New artboard in ${{ project: group.displayName }}`}
                    onClick={() => {
                      requestDesignSelectTarget(target);
                      requestDesignCreateArtboard({
                        scope: "project",
                        preset: "1:1",
                        title: gt`Untitled Artboard`,
                      });
                    }}
                    className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover/proj:opacity-100 focus-visible:opacity-100"
                  >
                    <PlusIcon className="size-3" />
                  </button>
                </div>

                {expanded ? (
                  <div className="mt-0.5 ml-3.5 flex flex-col gap-0.5 border-l border-border/50 pl-2">
                    <button
                      type="button"
                      onClick={() => requestDesignOpenLiveApp(target)}
                      className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-2xs text-foreground/90 transition-colors hover:bg-muted/60"
                    >
                      <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate font-medium">
                        <T>Live App</T>
                      </span>
                      <span className="ml-auto flex shrink-0 items-center gap-1 font-mono text-3xs text-muted-foreground">
                        {serverRunningUrl ? (
                          <>
                            <span className="size-1.5 rounded-full bg-success" />
                            <span className="max-w-20 truncate">
                              {formatShortUrl(serverRunningUrl)}
                            </span>
                          </>
                        ) : isProjectServer && liveServer.status === "starting" ? (
                          <T>Starting…</T>
                        ) : (
                          <T>Open</T>
                        )}
                      </span>
                    </button>

                    {filteredProjectArtboards.map((artboard) => (
                      <div
                        key={artboard.id}
                        className="group/artboard flex h-7 w-full items-center gap-1 rounded-md pr-1 text-2xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            requestDesignSelectTarget(target);
                            requestDesignOpenArtboard(artboard);
                          }}
                          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 pl-2 text-left"
                        >
                          <FrameIcon className="size-3.5 shrink-0 opacity-75" />
                          <span className="min-w-0 flex-1 truncate">{artboard.title}</span>
                          <span className="shrink-0 font-mono text-3xs text-muted-foreground/75 group-hover/artboard:hidden">
                            {artboard.width}×{artboard.height}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={gt`Duplicate artboard`}
                          onClick={() => {
                            requestDesignSelectTarget(target);
                            requestDesignCreateArtboard({
                              scope: "project",
                              preset: "custom",
                              width: artboard.width,
                              height: artboard.height,
                              title: gt`${artboard.title} Copy`,
                            });
                          }}
                          className="hidden size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground group-hover/artboard:flex"
                        >
                          <CopyPlusIcon className="size-3" />
                        </button>
                        <button
                          type="button"
                          aria-label={gt`Delete artboard`}
                          onClick={() => {
                            requestDesignSelectTarget(target);
                            requestDesignDeleteArtboard(artboard);
                            setArtboardsByWorkspace((prev) => {
                              const current = prev[targetProject.workspaceRoot];
                              if (!current) return prev;
                              return {
                                ...prev,
                                [targetProject.workspaceRoot]: current.filter(
                                  (item) => item.id !== artboard.id,
                                ),
                              };
                            });
                          }}
                          className="hidden size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-destructive/15 hover:text-destructive group-hover/artboard:flex"
                        >
                          <Trash2Icon className="size-3" />
                        </button>
                      </div>
                    ))}

                    {(assetsByWorkspace[targetProject.workspaceRoot] ?? [])
                      .filter(
                        (asset) =>
                          asset.scope === "project" &&
                          (!normalizedQuery ||
                            asset.title.toLowerCase().includes(normalizedQuery) ||
                            asset.name.toLowerCase().includes(normalizedQuery)),
                      )
                      .slice(0, 8)
                      .map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => {
                            if (!environmentHttpBaseUrl) return;
                            requestDesignSelectTarget(target);
                            requestDesignCreateArtboard({
                              scope: "project",
                              preset: "custom",
                              title: asset.title || asset.name,
                              initialImageSrc: designEndpointUrl(environmentHttpBaseUrl, asset.url),
                            });
                          }}
                          className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-2xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                        >
                          <ImageIcon className="size-3.5 shrink-0 opacity-75" />
                          <span className="min-w-0 flex-1 truncate">
                            {asset.title || asset.name}
                          </span>
                        </button>
                      ))}
                  </div>
                ) : null}
              </div>
            );
          })}

          <div className="mt-2 flex flex-col border-t border-border/40 pt-2">
            <div
              className={cn(
                "group/proj flex h-7 items-center gap-1 rounded-md px-1.5 text-xs transition-colors",
                activeTargetKey === "__studio__"
                  ? "bg-accent/70 text-foreground font-medium"
                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
              )}
            >
              <button
                type="button"
                aria-label={isExpanded("__studio__") ? gt`Collapse Studio` : gt`Expand Studio`}
                onClick={() => toggleExpanded("__studio__")}
                className="flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground/75 hover:text-foreground"
              >
                {isExpanded("__studio__") ? (
                  <ChevronDownIcon className="size-3" />
                ) : (
                  <ChevronRightIcon className="size-3" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  requestDesignSelectTarget(studioTarget);
                  if (!isExpanded("__studio__")) {
                    toggleExpanded("__studio__");
                  }
                }}
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left"
              >
                <PaletteIcon className="size-3.5 shrink-0 text-primary" />
                <span className="truncate">
                  <T>Studio</T>
                </span>
              </button>
              <button
                type="button"
                aria-label={gt`New Studio artboard`}
                onClick={() => {
                  requestDesignSelectTarget(studioTarget);
                  requestDesignCreateArtboard({
                    scope: "studio",
                    preset: "1:1",
                    title: gt`Untitled Artboard`,
                  });
                }}
                className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground group-hover/proj:opacity-100 focus-visible:opacity-100"
              >
                <PlusIcon className="size-3" />
              </button>
            </div>

            {isExpanded("__studio__") ? (
              <div className="mt-0.5 ml-3.5 flex flex-col gap-0.5 border-l border-border/50 pl-2">
                {studioArtboards.length > 0 ? (
                  studioArtboards.map((artboard) => (
                    <button
                      key={artboard.id}
                      type="button"
                      onClick={() => {
                        requestDesignSelectTarget(studioTarget);
                        requestDesignOpenArtboard(artboard);
                      }}
                      className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-2xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                    >
                      <FrameIcon className="size-3.5 shrink-0 opacity-75" />
                      <span className="min-w-0 flex-1 truncate">{artboard.title}</span>
                      <span className="shrink-0 font-mono text-3xs text-muted-foreground/75">
                        {artboard.width}×{artboard.height}
                      </span>
                    </button>
                  ))
                ) : (
                  <span className="px-2 py-1 text-3xs text-muted-foreground/70">
                    <T>No standalone artboards yet</T>
                  </span>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </SidebarContent>
    </div>
  );
}
