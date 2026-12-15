import {
  ArrowLeftIcon,
  CheckIcon,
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
  PlayIcon,
  PlusIcon,
  Redo2Icon,
  RefreshCwIcon,
  RotateCwIcon,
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
  isDesignPrototypePreset,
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
import { useSidebar } from "~/components/ui/sidebar";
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
  managedServerStatus = "idle",
  onNavigate,
  onReload,
  onSelectViewport,
  onSelectArtboardViewport,
  onExportArtboard,
  onUndo,
  onRedo,
  onReturnToHome,
  onStartServer,
  onRestartServer,
  onStopServer,
}: DesignCanvasToolbarProps) {
  const gt = useGT();
  const { open: sidebarOpen, isMobile } = useSidebar();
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

  const viewportPresets = [
    { id: "fill", label: gt`Fill`, widthLabel: "", icon: Maximize2Icon },
    { id: "desktop", label: gt`Desktop`, widthLabel: "1280px", icon: LaptopIcon },
    { id: "tablet", label: gt`Tablet`, widthLabel: "768px", icon: TabletIcon },
    { id: "mobile", label: gt`Mobile`, widthLabel: "390px", icon: SmartphoneIcon },
  ] as const;

  const activeViewportPreset =
    viewportPresets.find((preset) => preset.id === activeViewport) ?? viewportPresets[0];
  const ActiveViewportIcon = activeViewportPreset.icon;

  const viewportWidthLabel =
    activeViewport === "fill"
      ? ""
      : activeViewportWidth && activeViewportWidth > 0
        ? `${activeViewportWidth}px`
        : activeViewportPreset.widthLabel;

  const artboardPresets = [
    { id: "fit", label: gt`Fit`, dims: "" },
    { id: "1:1", label: "1:1", dims: "1080×1080" },
    { id: "4:5", label: "4:5", dims: "1080×1350" },
    { id: "16:9", label: "16:9", dims: "1920×1080" },
    { id: "og", label: "OG", dims: "1200×630" },
    { id: "a4", label: "A4", dims: "794×1123" },
  ] as const;

  const activeArtboardSizeLabel =
    artboardPresetSelection === "fit"
      ? gt`Fit`
      : activeArtboard
        ? `${activeArtboard.width}×${activeArtboard.height}`
        : artboardPresetSelection;

  return (
    <div
      data-sandbox-design-toolbar
      className={cn(
        "flex h-(--workspace-topbar-height) min-h-(--workspace-topbar-height) shrink-0 items-center justify-between gap-2 border-b border-border/50 bg-sidebar/95 px-2.5 text-xs",
        isElectron && "drag-region wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <div className="flex shrink-0 items-center gap-0.5 [-webkit-app-region:no-drag]">
        {!sidebarOpen || isMobile ? (
          <SharedTooltipTrigger
            label={gt`Back to Build`}
            render={
              <button
                type="button"
                onClick={() => setDesignWorkspaceMode("code")}
                aria-label={gt`Back to Build`}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
              />
            }
          >
            <ArrowLeftIcon className="size-3.5" />
            <span className="hidden xl:inline">
              <T>Back to Build</T>
            </span>
          </SharedTooltipTrigger>
        ) : null}

        {onReturnToHome ? (
          <SharedTooltipTrigger
            label={gt`Canvas Home`}
            render={
              <button
                type="button"
                onClick={onReturnToHome}
                aria-label={gt`Canvas Home`}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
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
            className="ml-1 inline-flex h-7 items-center gap-1.5 rounded-md bg-primary/15 px-2 text-2xs font-medium text-primary transition-colors hover:bg-primary/25"
          >
            <EyeOffIcon className="size-3.5" />
            <span>
              <T>Exit preview</T>
            </span>
          </button>
        ) : (
          <>
            <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-border/60" />
            <div className="inline-flex items-center gap-0.5">
              <SharedTooltipTrigger
                label={gt`Undo`}
                render={
                  <button
                    type="button"
                    disabled={!canUndo}
                    onClick={onUndo}
                    aria-label={gt`Undo`}
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
                  />
                }
              >
                <Undo2Icon className="size-3.5" />
              </SharedTooltipTrigger>
              <SharedTooltipTrigger
                label={gt`Redo`}
                render={
                  <button
                    type="button"
                    disabled={!canRedo}
                    onClick={onRedo}
                    aria-label={gt`Redo`}
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
                  />
                }
              >
                <Redo2Icon className="size-3.5" />
              </SharedTooltipTrigger>
            </div>
          </>
        )}
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5 [-webkit-app-region:no-drag]">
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
              className="h-7 min-w-0 flex-1 rounded-md border border-primary/60 bg-background px-2 font-mono text-2xs text-foreground outline-none"
            />
          </form>
        ) : (
          <div className="inline-flex h-7 max-w-full min-w-0 items-center gap-0.5">
            <Menu>
              <MenuTrigger
                render={
                  <button
                    type="button"
                    aria-label={
                      activeArtboard ? gt`Switch artboard or route` : gt`Switch page route`
                    }
                    className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 text-2xs font-medium text-foreground transition-colors hover:bg-muted/60"
                  />
                }
              >
                {activeArtboard ? (
                  <>
                    <FileImageIcon className="size-3 shrink-0 text-muted-foreground" />
                    <span className="max-w-36 truncate">{activeArtboard.title}</span>
                  </>
                ) : (
                  <>
                    <GlobeIcon className="size-3 shrink-0 text-muted-foreground" />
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
                    <span className="max-w-32 truncate">{routeInfo.label}</span>
                    <span className="hidden max-w-28 truncate font-mono text-3xs text-muted-foreground sm:inline">
                      {routeInfo.path}
                    </span>
                  </>
                )}
                <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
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
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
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
                  className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                />
              }
            >
              <RefreshCwIcon className="size-3" />
            </SharedTooltipTrigger>
          </div>
        )}

        {!fullPreview && !activeArtboard ? (
          <>
            <span aria-hidden="true" className="h-3.5 w-px bg-border/60" />
            <div
              role="group"
              aria-label={gt`Canvas interaction mode`}
              className="inline-flex h-7 items-center gap-2.5 text-2xs font-medium"
            >
              <button
                type="button"
                aria-pressed={interactionMode === "design"}
                onClick={() => setDesignInteractionMode("design")}
                className={cn(
                  "inline-flex h-full items-center border-b-2 px-0.5 transition-colors",
                  interactionMode === "design"
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <T>Design</T>
              </button>
              <button
                type="button"
                aria-pressed={interactionMode === "navigate"}
                onClick={() => setDesignInteractionMode("navigate")}
                className={cn(
                  "inline-flex h-full items-center border-b-2 px-0.5 transition-colors",
                  interactionMode === "navigate"
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <T>Interact</T>
              </button>
            </div>
            {interactionMode === "design" ? (
              <div
                role="group"
                aria-label={gt`Drag mode`}
                className="inline-flex items-center rounded-md border border-border/60 bg-muted/40 p-0.5 text-3xs font-medium"
              >
                <button
                  type="button"
                  aria-pressed={dragMode === "blocks"}
                  onClick={() => setDesignDragMode("blocks")}
                  className={cn(
                    "rounded px-1.5 py-0.5 transition-colors",
                    dragMode === "blocks"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <T>Blocks</T>
                </button>
                <button
                  type="button"
                  aria-pressed={dragMode === "freeform"}
                  onClick={() => setDesignDragMode("freeform")}
                  className={cn(
                    "rounded px-1.5 py-0.5 transition-colors",
                    dragMode === "freeform"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <T>Freeform</T>
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
        {activeArtboard && isDesignPrototypePreset(activeArtboard.preset) ? null : activeArtboard &&
          onSelectArtboardViewport ? (
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  data-sandbox-viewport-presets
                  aria-label={gt`Artboard size presets`}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                />
              }
            >
              <span className="font-mono">{activeArtboardSizeLabel}</span>
              <ChevronDownIcon className="size-3 opacity-70" />
            </MenuTrigger>
            <MenuPopup align="end">
              {artboardPresets.map((item) => {
                const active = artboardPresetSelection === item.id;
                return (
                  <MenuItem
                    key={item.id}
                    onClick={() => {
                      setArtboardPresetSelection(item.id);
                      onSelectArtboardViewport(item.id);
                    }}
                  >
                    <CheckIcon className={cn("size-3.5", active ? "opacity-100" : "opacity-0")} />
                    <MenuItemLabel>{item.label}</MenuItemLabel>
                    {item.dims ? (
                      <span className="ml-auto pl-3 font-mono text-3xs text-muted-foreground">
                        {item.dims}
                      </span>
                    ) : null}
                  </MenuItem>
                );
              })}
            </MenuPopup>
          </Menu>
        ) : (
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  data-sandbox-viewport-presets
                  aria-label={gt`Viewport presets`}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                />
              }
            >
              <ActiveViewportIcon className="size-3.5" />
              <span>{activeViewportPreset.label}</span>
              {viewportWidthLabel ? (
                <span
                  data-sandbox-viewport-width
                  className="hidden font-mono text-3xs opacity-70 sm:inline"
                >
                  {viewportWidthLabel}
                </span>
              ) : null}
              <ChevronDownIcon className="size-3 opacity-70" />
            </MenuTrigger>
            <MenuPopup align="end">
              {viewportPresets.map((item) => {
                const Icon = item.icon;
                const active = activeViewport === item.id;
                return (
                  <MenuItem key={item.id} onClick={() => onSelectViewport(item.id)}>
                    <Icon className="size-3.5" />
                    <MenuItemLabel>{item.label}</MenuItemLabel>
                    {item.widthLabel ? (
                      <span className="ml-auto pl-3 font-mono text-3xs text-muted-foreground">
                        {item.widthLabel}
                      </span>
                    ) : null}
                    <CheckIcon
                      className={cn("ml-1.5 size-3", active ? "opacity-100" : "opacity-0")}
                    />
                  </MenuItem>
                );
              })}
            </MenuPopup>
          </Menu>
        )}

        {!fullPreview && activeArtboard && onExportArtboard ? (
          <Menu>
            <MenuTrigger
              render={
                <button
                  type="button"
                  aria-label={gt`Export artboard`}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-2xs font-medium text-foreground transition-colors hover:bg-muted/60"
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
        ) : !fullPreview ? (
          <button
            type="button"
            aria-pressed={fullPreview}
            aria-label={gt`Full-screen live preview`}
            onClick={toggleDesignFullPreview}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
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
