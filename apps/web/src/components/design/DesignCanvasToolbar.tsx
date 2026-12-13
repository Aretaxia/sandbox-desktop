import {
  ArrowLeftIcon,
  BotIcon,
  ChevronDownIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FileImageIcon,
  GlobeIcon,
  HomeIcon,
  LaptopIcon,
  Link2Icon,
  Maximize2Icon,
  MousePointer2Icon,
  MoveIcon,
  NavigationIcon,
  PlayIcon,
  PlusIcon,
  Redo2Icon,
  RefreshCwIcon,
  RotateCwIcon,
  Rows3Icon,
  SmartphoneIcon,
  SquareIcon,
  TabletIcon,
  Undo2Icon,
} from "lucide-react";
import { T, useGT } from "gt-react";
import { useState } from "react";
import {
  requestDesignCreateArtboard,
  requestDesignOpenArtboard,
  setDesignDragMode,
  setDesignInteractionMode,
  setDesignWorkspaceMode,
  toggleDesignFullPreview,
  useDesignActiveArtboard,
  useDesignArtboards,
  useDesignDragMode,
  useDesignFullPreview,
  useDesignHasProjectWorkspace,
  useDesignInteractionMode,
  useDesignPages,
  useDesignStudioScope,
  type DesignArtboardExportFormat,
} from "@sandbox/design/react/designWorkspaceStore";
import {
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "~/workspaceTitlebar";

export type DesignViewportPreset = "fill" | "desktop" | "tablet" | "mobile";
export type ManagedPreviewServerStatus = "idle" | "starting" | "running" | "error" | "no-script";

export interface DesignCanvasToolbarProps {
  readonly url: string;
  readonly activeViewport: DesignViewportPreset;
  readonly activeViewportWidth?: number | null;
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
  readonly agentWorking?: boolean;
  readonly managedServerStatus?: ManagedPreviewServerStatus;
  readonly onNavigate: (url: string) => void;
  readonly onReload: () => void;
  readonly onSelectViewport: (preset: DesignViewportPreset) => void;
  readonly onSelectArtboardViewport?:
    | ((preset: "fit" | "1:1" | "4:5" | "16:9" | "og" | "a4") => void)
    | undefined;
  readonly onExportArtboard?: ((format: DesignArtboardExportFormat) => void) | undefined;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onRefineWithAi?: (() => void) | undefined;
  readonly onReturnToHome?: (() => void) | undefined;
  readonly onStartServer?: (() => void) | undefined;
  readonly onRestartServer?: (() => void) | undefined;
  readonly onStopServer?: (() => void) | undefined;
}

function resolveRouteInfo(
  url: string,
  pages: ReadonlyArray<{ readonly path: string; readonly label: string; readonly url?: string }>,
): { readonly label: string; readonly path: string; readonly origin: string | null } {
  if (!url) {
    return { label: "Home", path: "/", origin: null };
  }
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname || "/";
    const matched = pages.find((p) => p.path === pathname);
    const fallbackLabel =
      pathname === "/"
        ? "Home"
        : (pathname
            .split("/")
            .filter(Boolean)
            .pop()
            ?.replace(/[-_]/g, " ")
            .replace(/\b\w/g, (c) => c.toUpperCase()) ?? pathname);
    return {
      label: matched?.label ?? fallbackLabel,
      path: pathname,
      origin: parsed.origin,
    };
  } catch {
    return { label: url, path: url, origin: null };
  }
}

export function DesignCanvasToolbar({
  url,
  activeViewport,
  activeViewportWidth = null,
  canUndo = false,
  canRedo = false,
  agentWorking = false,
  managedServerStatus = "idle",
  onNavigate,
  onReload,
  onSelectViewport,
  onSelectArtboardViewport,
  onExportArtboard,
  onUndo,
  onRedo,
  onRefineWithAi,
  onReturnToHome,
  onStartServer,
  onRestartServer,
  onStopServer,
}: DesignCanvasToolbarProps) {
  const gt = useGT();
  const interactionMode = useDesignInteractionMode();
  const dragMode = useDesignDragMode();
  const fullPreview = useDesignFullPreview();
  const activeArtboard = useDesignActiveArtboard();
  const artboards = useDesignArtboards();
  const pages = useDesignPages();
  const hasProjectWorkspace = useDesignHasProjectWorkspace();
  const studioScope = useDesignStudioScope();
  const [editingUrl, setEditingUrl] = useState(false);
  const [urlDraft, setUrlDraft] = useState<string | null>(null);
  const displayUrl = urlDraft ?? url;

  const routeInfo = resolveRouteInfo(url, pages);
  const routeChoices = pages.length > 0 ? pages : [{ path: "/", label: gt`Home` }];
  const [artboardPresetSelection, setArtboardPresetSelection] = useState<
    "fit" | "1:1" | "4:5" | "16:9" | "og" | "a4"
  >("fit");
  const [trackedArtboardKey, setTrackedArtboardKey] = useState<string | null>(null);
  const nextArtboardKey = activeArtboard
    ? `${activeArtboard.id}:${activeArtboard.preset}:${activeArtboard.width}x${activeArtboard.height}`
    : null;
  if (trackedArtboardKey !== nextArtboardKey) {
    setTrackedArtboardKey(nextArtboardKey);
    if (
      activeArtboard?.preset === "1:1" ||
      activeArtboard?.preset === "4:5" ||
      activeArtboard?.preset === "16:9" ||
      activeArtboard?.preset === "og" ||
      activeArtboard?.preset === "a4"
    ) {
      setArtboardPresetSelection(activeArtboard.preset);
    } else {
      setArtboardPresetSelection("fit");
    }
  }

  const handleSelectRoute = (target: string) => {
    if (target.startsWith("http://") || target.startsWith("https://")) {
      onNavigate(target);
      return;
    }
    const normalized = target.startsWith("/") ? target : `/${target}`;
    onNavigate(routeInfo.origin ? `${routeInfo.origin}${normalized}` : normalized);
  };

  const viewportWidthLabel =
    activeViewport === "fill"
      ? gt`Fill`
      : activeViewportWidth && activeViewportWidth > 0
        ? `${activeViewportWidth}px`
        : activeViewport === "desktop"
          ? "1280px"
          : activeViewport === "tablet"
            ? "768px"
            : "390px";

  return (
    <div
      data-sandbox-design-toolbar
      className={cn(
        "flex h-(--workspace-topbar-height) min-h-(--workspace-topbar-height) shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-sidebar/95 px-3 text-xs",
        isElectron && "drag-region wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
        <button
          type="button"
          onClick={() => setDesignWorkspaceMode("code")}
          aria-label={gt`Back to Build`}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-border/70 bg-muted/50 px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3" />
          <span className="hidden lg:inline">
            <T>Back to Build</T>
          </span>
        </button>
        {onReturnToHome ? (
          <SharedTooltipTrigger
            label={gt`Canvas Home`}
            render={
              <button
                type="button"
                onClick={onReturnToHome}
                aria-label={gt`Canvas Home`}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/50 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              />
            }
          >
            <HomeIcon className="size-3.5" />
          </SharedTooltipTrigger>
        ) : null}
        {fullPreview ? (
          <button
            type="button"
            onClick={toggleDesignFullPreview}
            aria-label={gt`Exit full-screen preview`}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-primary/50 bg-primary/15 px-2.5 text-2xs font-medium text-primary transition-colors hover:bg-primary/25"
          >
            <EyeOffIcon className="size-3.5" />
            <span>
              <T>Exit preview</T>
            </span>
          </button>
        ) : (
          <>
            {!activeArtboard ? (
              <>
                <div
                  role="group"
                  aria-label={gt`Canvas interaction mode`}
                  className="inline-flex h-7 items-center rounded-lg border border-border/70 bg-muted/50 p-0.5 text-2xs font-medium"
                >
                  <button
                    type="button"
                    aria-pressed={interactionMode === "design"}
                    onClick={() => setDesignInteractionMode("design")}
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded-md px-2 transition-colors",
                      interactionMode === "design"
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <MousePointer2Icon className="size-3" />
                    <span>
                      <T>Design</T>
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={interactionMode === "navigate"}
                    onClick={() => setDesignInteractionMode("navigate")}
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded-md px-2 transition-colors",
                      interactionMode === "navigate"
                        ? "bg-card text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <NavigationIcon className="size-3" />
                    <span>
                      <T>Navigate</T>
                    </span>
                  </button>
                </div>

                {interactionMode === "design" ? (
                  <SharedTooltipTrigger
                    label={
                      dragMode === "freeform"
                        ? gt`Pinned freeform: dragging offsets X/Y freely. Click to return to Smart Flow.`
                        : gt`Smart Flow: drag to reorder & reflow, resize with handles, or Alt+Drag to nudge freely.`
                    }
                    render={
                      <button
                        type="button"
                        data-sandbox-design-drag-mode
                        aria-label={gt`Drag layout mode`}
                        aria-pressed={dragMode === "freeform"}
                        onClick={() =>
                          setDesignDragMode(dragMode === "blocks" ? "freeform" : "blocks")
                        }
                        className={cn(
                          "ml-1 inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-2xs font-medium transition-colors",
                          dragMode === "freeform"
                            ? "border-primary/50 bg-primary/15 text-primary"
                            : "border-border/70 bg-muted/50 text-foreground hover:bg-muted",
                        )}
                      />
                    }
                  >
                    {dragMode === "freeform" ? (
                      <>
                        <MoveIcon className="size-3" />
                        <span>
                          <T>Pinned</T>
                        </span>
                      </>
                    ) : (
                      <>
                        <Rows3Icon className="size-3" />
                        <span>
                          <T>Smart Flow</T>
                        </span>
                      </>
                    )}
                  </SharedTooltipTrigger>
                ) : null}
              </>
            ) : null}

            <div className="ml-1 inline-flex items-center gap-0.5">
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                aria-label={gt`Undo`}
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              >
                <Undo2Icon className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                aria-label={gt`Redo`}
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              >
                <Redo2Icon className="size-3.5" />
              </button>
            </div>
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-center gap-1 [-webkit-app-region:no-drag]">
        {editingUrl ? (
          <form
            className="flex w-72 max-w-full min-w-0 items-center gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = displayUrl.trim();
              setUrlDraft(null);
              setEditingUrl(false);
              if (trimmed) onNavigate(trimmed);
            }}
          >
            <input
              type="text"
              autoFocus
              value={displayUrl}
              onChange={(event) => setUrlDraft(event.target.value)}
              onBlur={() => {
                setUrlDraft(null);
                setEditingUrl(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setUrlDraft(null);
                  setEditingUrl(false);
                }
              }}
              placeholder="http://localhost:5173"
              aria-label={gt`Canvas URL`}
              className="h-7 min-w-0 flex-1 rounded-lg border border-primary/70 bg-background px-2.5 font-mono text-2xs text-foreground outline-none"
            />
          </form>
        ) : (
          <div className="inline-flex h-7 max-w-full min-w-0 items-center gap-0.5 overflow-hidden rounded-lg border border-border/70 bg-background/80 p-0.5">
            <Menu>
              <MenuTrigger
                render={
                  <button
                    type="button"
                    aria-label={
                      activeArtboard ? gt`Switch artboard or route` : gt`Switch page route`
                    }
                    className="inline-flex h-6 min-w-0 items-center gap-1.5 rounded-md px-2 text-2xs font-medium text-foreground transition-colors hover:bg-muted/70"
                  />
                }
              >
                {activeArtboard ? (
                  <>
                    <FileImageIcon className="size-3 text-primary" />
                    <span className="max-w-32 truncate">{activeArtboard.title}</span>
                    <span className="hidden font-mono text-3xs text-muted-foreground sm:inline">
                      {activeArtboard.width}×{activeArtboard.height}
                    </span>
                  </>
                ) : (
                  <>
                    <GlobeIcon className="size-3 text-muted-foreground" />
                    {managedServerStatus === "running" ||
                    managedServerStatus === "starting" ||
                    managedServerStatus === "error" ? (
                      <span
                        aria-hidden="true"
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          managedServerStatus === "running" && "bg-success",
                          managedServerStatus === "starting" && "bg-warning",
                          managedServerStatus === "error" && "bg-destructive",
                        )}
                      />
                    ) : null}
                    <span className="max-w-28 truncate">{routeInfo.label}</span>
                    <span className="hidden max-w-28 truncate font-mono text-3xs text-muted-foreground sm:inline">
                      {routeInfo.path}
                    </span>
                  </>
                )}
                <ChevronDownIcon className="size-3 text-muted-foreground" />
              </MenuTrigger>
              <MenuPopup align="center">
                {artboards.length > 0 ? (
                  <>
                    {artboards.slice(0, 8).map((artboard) => (
                      <MenuItem
                        key={artboard.id}
                        onClick={() => requestDesignOpenArtboard(artboard)}
                      >
                        <FileImageIcon className="size-3.5" />
                        <MenuItemLabel>{artboard.title}</MenuItemLabel>
                        <span className="ml-auto pl-3 font-mono text-3xs text-muted-foreground">
                          {artboard.width}×{artboard.height}
                        </span>
                      </MenuItem>
                    ))}
                    <MenuSeparator />
                  </>
                ) : null}
                {hasProjectWorkspace
                  ? routeChoices.map((page) => (
                      <MenuItem
                        key={page.url ?? page.path}
                        onClick={() => handleSelectRoute(page.url ?? page.path)}
                      >
                        <GlobeIcon className="size-3.5" />
                        <MenuItemLabel>{page.label}</MenuItemLabel>
                        <span className="ml-auto pl-3 font-mono text-3xs text-muted-foreground">
                          {page.path}
                        </span>
                      </MenuItem>
                    ))
                  : null}
                <MenuSeparator />
                <MenuItem
                  onClick={() =>
                    requestDesignCreateArtboard({
                      scope: studioScope,
                      preset: "4:5",
                    })
                  }
                >
                  <PlusIcon className="size-3.5" />
                  <MenuItemLabel>{gt`New blank artboard`}</MenuItemLabel>
                </MenuItem>
                <MenuItem onClick={() => setEditingUrl(true)}>
                  <Link2Icon className="size-3.5" />
                  <MenuItemLabel>{gt`Enter custom URL…`}</MenuItemLabel>
                </MenuItem>
                {onStartServer || onRestartServer || onStopServer ? (
                  <>
                    <MenuSeparator />
                    {managedServerStatus === "running" || managedServerStatus === "starting" ? (
                      <>
                        {onRestartServer ? (
                          <MenuItem onClick={onRestartServer}>
                            <RotateCwIcon className="size-3.5" />
                            <MenuItemLabel>{gt`Restart app server`}</MenuItemLabel>
                          </MenuItem>
                        ) : null}
                        {onStopServer ? (
                          <MenuItem onClick={onStopServer}>
                            <SquareIcon className="size-3.5" />
                            <MenuItemLabel>{gt`Stop app server`}</MenuItemLabel>
                          </MenuItem>
                        ) : null}
                      </>
                    ) : onStartServer ? (
                      <MenuItem onClick={onStartServer}>
                        <PlayIcon className="size-3.5" />
                        <MenuItemLabel>{gt`Start app server`}</MenuItemLabel>
                      </MenuItem>
                    ) : null}
                  </>
                ) : null}
              </MenuPopup>
            </Menu>

            <SharedTooltipTrigger
              label={gt`Edit preview URL`}
              render={
                <button
                  type="button"
                  onClick={() => setEditingUrl(true)}
                  aria-label={gt`Edit preview URL`}
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                />
              }
            >
              <Link2Icon className="size-3" />
            </SharedTooltipTrigger>

            <SharedTooltipTrigger
              label={gt`Reload canvas`}
              render={
                <button
                  type="button"
                  onClick={onReload}
                  aria-label={gt`Reload preview`}
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                />
              }
            >
              <RefreshCwIcon className="size-3" />
            </SharedTooltipTrigger>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag]">
        {activeArtboard && onSelectArtboardViewport ? (
          <div
            role="group"
            aria-label={gt`Artboard size presets`}
            data-sandbox-viewport-presets
            className="inline-flex h-7 shrink-0 items-center rounded-lg border border-border/70 bg-muted/50 p-0.5 text-2xs font-medium"
          >
            {(
              [
                { id: "fit", label: gt`Fit` },
                { id: "1:1", label: "1:1" },
                { id: "4:5", label: "4:5" },
                { id: "16:9", label: "16:9" },
                { id: "og", label: "OG" },
                { id: "a4", label: "A4" },
              ] as const
            ).map((item) => {
              const active = artboardPresetSelection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setArtboardPresetSelection(item.id);
                    onSelectArtboardViewport(item.id);
                  }}
                  className={cn(
                    "inline-flex h-6 items-center rounded-md px-2 transition-colors",
                    active
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div
            role="group"
            aria-label={gt`Viewport presets`}
            data-sandbox-viewport-presets
            className="inline-flex h-7 items-center rounded-lg border border-border/70 bg-muted/50 p-0.5"
          >
            {(
              [
                { id: "fill", label: gt`Fill`, icon: Maximize2Icon },
                { id: "desktop", label: gt`Desktop (1280px)`, icon: LaptopIcon },
                { id: "tablet", label: gt`Tablet (768px)`, icon: TabletIcon },
                { id: "mobile", label: gt`Mobile (390px)`, icon: SmartphoneIcon },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeViewport === item.id;
              return (
                <SharedTooltipTrigger
                  key={item.id}
                  label={item.label}
                  render={
                    <button
                      type="button"
                      aria-label={item.label}
                      aria-pressed={active}
                      onClick={() => onSelectViewport(item.id)}
                      className={cn(
                        "flex size-6 items-center justify-center rounded-md transition-colors",
                        active
                          ? "bg-card text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    />
                  }
                >
                  <Icon className="size-3.5" />
                </SharedTooltipTrigger>
              );
            })}
            <span
              data-sandbox-viewport-width
              className="px-1.5 font-mono text-3xs text-muted-foreground"
            >
              {viewportWidthLabel}
            </span>
          </div>
        )}

        {!fullPreview && activeArtboard && onExportArtboard ? (
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Export artboard`}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-border/70 bg-muted/50 px-2.5 text-2xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-muted"
                />
              }
            >
              <DownloadIcon className="size-3.5" />
              <span>
                <T>Export</T>
              </span>
              <ChevronDownIcon className="size-3 text-muted-foreground" />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={() => onExportArtboard("png")}>
                <MenuItemLabel>{gt`Export PNG`}</MenuItemLabel>
              </MenuItem>
              <MenuItem onClick={() => onExportArtboard("svg")}>
                <MenuItemLabel>{gt`Export SVG`}</MenuItemLabel>
              </MenuItem>
              <MenuItem onClick={() => onExportArtboard("pdf")}>
                <MenuItemLabel>{gt`Export PDF`}</MenuItemLabel>
              </MenuItem>
            </MenuPopup>
          </Menu>
        ) : null}

        {!fullPreview && onRefineWithAi ? (
          <SharedTooltipTrigger
            label={gt`Optional: ask AI to align & structure your manual layout edits`}
            render={
              <button
                type="button"
                disabled={agentWorking}
                onClick={onRefineWithAi}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-border/70 bg-muted/50 px-2.5 text-2xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
              />
            }
          >
            <BotIcon className="size-3.5 text-primary" />
            <span>
              <T>Refine with AI</T>
            </span>
          </SharedTooltipTrigger>
        ) : null}

        {!fullPreview ? (
          <button
            type="button"
            aria-pressed={fullPreview}
            aria-label={gt`Full-screen live preview`}
            onClick={toggleDesignFullPreview}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-border/70 bg-muted/50 px-2.5 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <EyeIcon className="size-3.5" />
            <span>
              <T>Preview</T>
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
