import { useEffect, useRef, useState } from "react";
import {
  type DesignArtboardSummary,
  type DesignSidebarTarget,
  isDesignPrototypePreset,
  requestDesignCreateArtboard,
  requestDesignDeleteArtboard,
  requestDesignOpenArtboard,
  requestDesignOpenLiveApp,
  requestDesignSelectTarget,
  useDesignActiveArtboard,
  useDesignActiveHomeTargetKey,
  useDesignActiveLiveServerSummary,
  useDesignArtboards,
} from "@sandbox/design/react/designWorkspaceStore";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { T, useGT } from "gt-react";
import {
  ChevronDownIcon,
  CopyPlusIcon,
  FrameIcon,
  GlobeIcon,
  ImageIcon,
  LayoutTemplateIcon,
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
import { SidebarChromeFooter, SidebarChromeHeader } from "../sidebar/SidebarChrome";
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
  const activeArtboard = useDesignActiveArtboard();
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

  const fetchedRootsRef = useRef<Set<string>>(new Set());
  const expandedWorkspaceRoots: string[] = [];
  for (const { group, targetProject } of projectEntries) {
    const expanded =
      !collapsedKeys.has(group.projectKey) &&
      (group.projectKey === activeTargetKey || expandedExtraKeys.has(group.projectKey));
    if (expanded && targetProject.workspaceRoot) {
      expandedWorkspaceRoots.push(targetProject.workspaceRoot);
    }
  }
  const expandedRootsKey = expandedWorkspaceRoots.join("\n");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads project artboards and image assets once when a project is expanded in Design sidebar
  useEffect(() => {
    if (!environmentHttpBaseUrl || !expandedRootsKey) return;
    let cancelled = false;
    const roots = expandedRootsKey.split("\n").filter(Boolean);
    const authHeaders = bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined;
    const fetchOpts: RequestInit = {
      method: "GET",
      credentials: designCredentials(authHeaders),
      ...(authHeaders ? { headers: authHeaders } : {}),
    };
    for (const root of roots) {
      if (fetchedRootsRef.current.has(root)) continue;
      fetchedRootsRef.current.add(root);
      const qs = `?workspaceRoot=${encodeURIComponent(root)}`;
      void fetch(
        `${designEndpointUrl(environmentHttpBaseUrl, "/api/sandbox-design/artboards")}${qs}`,
        fetchOpts,
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { ok?: boolean; artboards?: ReadonlyArray<DesignArtboardSummary> } | null) => {
          if (cancelled || !data?.ok || !Array.isArray(data.artboards)) return;
          setArtboardsByWorkspace((prev) => ({
            ...prev,
            [root]: data.artboards ?? [],
          }));
        })
        .catch(() => {
          fetchedRootsRef.current.delete(root);
        });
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
    return () => {
      cancelled = true;
    };
  }, [bearerToken, environmentHttpBaseUrl, expandedRootsKey]);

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
        <SidebarGroup className="flex-1 pt-0 pb-4">
          <ul className="flex flex-col gap-px">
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
                <li key={group.projectKey} className="mt-2 list-none first:mt-0">
                  <div className="group/project-folder relative">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => {
                        requestDesignSelectTarget(target);
                        toggleExpanded(group.projectKey);
                      }}
                      className="flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <ProjectFavicon
                        project={group}
                        className="pointer-events-none size-4 shrink-0"
                      />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground/90">
                        <DraftProjectName value={group.displayName} singleLine />
                      </span>
                      <span className="flex min-w-0 shrink-0 justify-end group-hover/project-folder:min-w-4">
                        {!expanded && filteredProjectArtboards.length > 0 ? (
                          <span className="text-xs tabular-nums text-sidebar-muted-foreground group-hover/project-folder:invisible">
                            {filteredProjectArtboards.length}
                          </span>
                        ) : null}
                      </span>
                      <ChevronDownIcon
                        aria-hidden
                        className={cn(
                          "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
                          !expanded && "-rotate-90",
                        )}
                      />
                    </button>
                    <span className="absolute inset-y-0 right-6 flex items-center opacity-0 focus-within:opacity-100 group-hover/project-folder:opacity-100">
                      <button
                        type="button"
                        aria-label={gt`New prototype in ${{ project: group.displayName }}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          requestDesignSelectTarget(target);
                          requestDesignCreateArtboard({
                            scope: "project",
                            preset: "desktop",
                            title: gt`Desktop Prototype`,
                          });
                        }}
                        className="flex size-5 cursor-pointer items-center justify-center rounded text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                      >
                        <PlusIcon className="size-3.5" />
                      </button>
                    </span>
                  </div>

                  {expanded ? (
                    <div className="mt-0.5 flex flex-col gap-px">
                      <button
                        type="button"
                        onClick={() => requestDesignOpenLiveApp(target)}
                        className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-(--control-radius) pr-2 pl-6 text-left text-[13px] text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                      >
                        <GlobeIcon className="size-3.5 shrink-0 text-(--sidebar-icon-color)" />
                        <span className="truncate font-normal">
                          <T>Live App</T>
                        </span>
                        <span className="ml-auto flex shrink-0 items-center gap-1 font-mono text-3xs text-sidebar-muted-foreground">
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

                      {filteredProjectArtboards.map((artboard) => {
                        const isActive = activeArtboard?.id === artboard.id;
                        const isProto = isDesignPrototypePreset(artboard.preset);
                        return (
                          <div
                            key={artboard.id}
                            className={cn(
                              "group/artboard flex h-8 w-full items-center gap-1 rounded-(--control-radius) pr-1 text-[13px] transition-colors",
                              isActive
                                ? "bg-sidebar-row-active font-medium text-sidebar-foreground"
                                : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                requestDesignSelectTarget(target);
                                requestDesignOpenArtboard(artboard);
                              }}
                              className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 pl-6 text-left"
                            >
                              {isProto ? (
                                <LayoutTemplateIcon className="size-3.5 shrink-0 text-(--sidebar-icon-color)" />
                              ) : (
                                <FrameIcon className="size-3.5 shrink-0 text-(--sidebar-icon-color)" />
                              )}
                              <span className="min-w-0 flex-1 truncate">{artboard.title}</span>
                              <span className="shrink-0 font-mono text-3xs text-sidebar-muted-foreground/75 group-hover/artboard:hidden">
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
                                  preset: isProto
                                    ? (artboard.preset as "desktop" | "tablet" | "mobile")
                                    : "custom",
                                  width: artboard.width,
                                  height: artboard.height,
                                  title: gt`${artboard.title} Copy`,
                                });
                              }}
                              className="hidden size-5 shrink-0 items-center justify-center rounded text-sidebar-muted-foreground hover:bg-muted hover:text-foreground group-hover/artboard:flex"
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
                              className="hidden size-5 shrink-0 items-center justify-center rounded text-sidebar-muted-foreground hover:bg-destructive/15 hover:text-destructive group-hover/artboard:flex"
                            >
                              <Trash2Icon className="size-3" />
                            </button>
                          </div>
                        );
                      })}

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
                                initialImageSrc: designEndpointUrl(
                                  environmentHttpBaseUrl,
                                  asset.url,
                                ),
                              });
                            }}
                            className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-(--control-radius) pr-2 pl-6 text-left text-[13px] text-sidebar-muted-foreground transition-colors hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                          >
                            <ImageIcon className="size-3.5 shrink-0 text-(--sidebar-icon-color)" />
                            <span className="min-w-0 flex-1 truncate">
                              {asset.title || asset.name}
                            </span>
                          </button>
                        ))}
                    </div>
                  ) : null}
                </li>
              );
            })}

            <li className="mt-2 list-none">
              <div className="group/project-folder relative">
                <button
                  type="button"
                  aria-expanded={isExpanded("__studio__")}
                  onClick={() => {
                    requestDesignSelectTarget(studioTarget);
                    toggleExpanded("__studio__");
                  }}
                  className="flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-(--control-radius) px-(--sidebar-row-content-inset) text-left outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <PaletteIcon className="size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-sidebar-foreground/90">
                    <T>Studio</T>
                  </span>
                  <ChevronDownIcon
                    aria-hidden
                    className={cn(
                      "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
                      !isExpanded("__studio__") && "-rotate-90",
                    )}
                  />
                </button>
                <span className="absolute inset-y-0 right-6 flex items-center opacity-0 focus-within:opacity-100 group-hover/project-folder:opacity-100">
                  <button
                    type="button"
                    aria-label={gt`New Studio prototype`}
                    onClick={(event) => {
                      event.stopPropagation();
                      requestDesignSelectTarget(studioTarget);
                      requestDesignCreateArtboard({
                        scope: "studio",
                        preset: "desktop",
                        title: gt`Desktop Prototype`,
                      });
                    }}
                    className="flex size-5 cursor-pointer items-center justify-center rounded text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground"
                  >
                    <PlusIcon className="size-3.5" />
                  </button>
                </span>
              </div>

              {isExpanded("__studio__") ? (
                <div className="mt-0.5 flex flex-col gap-px">
                  {studioArtboards.length > 0 ? (
                    studioArtboards.map((artboard) => {
                      const isActive = activeArtboard?.id === artboard.id;
                      const isProto = isDesignPrototypePreset(artboard.preset);
                      return (
                        <div
                          key={artboard.id}
                          className={cn(
                            "group/item flex h-8 w-full items-center gap-1 rounded-(--control-radius) pr-1 text-[13px] transition-colors",
                            isActive
                              ? "bg-sidebar-row-active font-medium text-sidebar-foreground"
                              : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              requestDesignSelectTarget(studioTarget);
                              requestDesignOpenArtboard(artboard);
                            }}
                            className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 pl-6 text-left"
                          >
                            {isProto ? (
                              <LayoutTemplateIcon className="size-3.5 shrink-0 text-(--sidebar-icon-color)" />
                            ) : (
                              <FrameIcon className="size-3.5 shrink-0 text-(--sidebar-icon-color)" />
                            )}
                            <span className="min-w-0 flex-1 truncate">{artboard.title}</span>
                            <span className="shrink-0 font-mono text-3xs text-sidebar-muted-foreground/75 group-hover/item:hidden">
                              {artboard.width}×{artboard.height}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={gt`Delete ${{ title: artboard.title }}`}
                            onClick={() => requestDesignDeleteArtboard(artboard)}
                            className="hidden size-5 shrink-0 items-center justify-center rounded text-sidebar-muted-foreground hover:bg-destructive/15 hover:text-destructive group-hover/item:flex"
                          >
                            <Trash2Icon className="size-3" />
                          </button>
                        </div>
                      );
                    })
                  ) : (
                    <span className="pl-6 py-1.5 text-xs text-sidebar-muted-foreground/70">
                      <T>No standalone designs yet</T>
                    </span>
                  )}
                </div>
              ) : null}
            </li>
          </ul>
        </SidebarGroup>
      </SidebarContent>
      <SidebarChromeFooter isElectron={isElectron} />
    </div>
  );
}
