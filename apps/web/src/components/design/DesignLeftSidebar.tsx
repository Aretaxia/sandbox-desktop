import {
  ArrowLeftIcon,
  BoxIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ComponentIcon,
  EyeIcon,
  EyeOffIcon,
  FileImageIcon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  HeadingIcon,
  ImageIcon,
  LayersIcon,
  LayoutGridIcon,
  LayoutTemplateIcon,
  Link2Icon,
  LockIcon,
  MousePointerClickIcon,
  PaletteIcon,
  PanelBottomIcon,
  PanelTopIcon,
  PlusIcon,
  RectangleHorizontalIcon,
  RefreshCwIcon,
  SearchIcon,
  ShapesIcon,
  SquareIcon,
  TextCursorInputIcon,
  Trash2Icon,
  TypeIcon,
  UnlockIcon,
  XIcon,
} from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { useState } from "react";
import {
  type DesignArtboardPresetId,
  type DesignLayerKind,
  type DesignLayerNode,
  requestDesignCreateArtboard,
  requestDesignDeleteArtboard,
  requestDesignInsert,
  requestDesignLayerAction,
  requestDesignLayersRefresh,
  requestDesignNavigate,
  requestDesignOpenArtboard,
  requestDesignReturnHome,
  requestDesignSelectLayer,
  setDesignInsertDrag,
  setDesignSelectedElement,
  setDesignStudioScope,
  useDesignActiveArtboard,
  useDesignActiveUrl,
  useDesignArtboards,
  useDesignHasActiveCanvas,
  useDesignHasProjectWorkspace,
  useDesignIsLayerSelected,
  useDesignLayers,
  useDesignPages,
  useDesignSelectedSummary,
  useDesignStudioScope,
} from "@sandbox/design/react/designWorkspaceStore";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { SidebarChromeFooter, SidebarChromeHeader } from "../sidebar/SidebarChrome";
import { SidebarContent } from "../ui/sidebar";
import { DesignHomeSidebar } from "./DesignHomeSidebar";

type DesignLeftTab = "layers" | "pages" | "insert";

interface InsertElementPreset {
  readonly id: string;
  readonly group: "Layout" | "Typography" | "Interactive";
  readonly label: string;
  readonly description: string;
  readonly promptHint: string;
}

const INSERT_GROUP_LABELS = {
  Layout: msg("Layout"),
  Typography: msg("Typography"),
  Interactive: msg("Interactive"),
} as const;

const INSERT_PRESETS: ReadonlyArray<InsertElementPreset> = [
  {
    id: "section",
    group: "Layout",
    label: msg("Section"),
    description: msg("Full-width content block"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt stays English
    promptHint: "Insert a responsive section container with balanced vertical padding",
  },
  {
    id: "stack",
    group: "Layout",
    label: msg("Flex Stack"),
    description: msg("Vertical or horizontal group"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt stays English
    promptHint: "Insert a flex stack container with consistent gap spacing",
  },
  {
    id: "grid",
    group: "Layout",
    label: msg("Grid"),
    description: msg("Responsive multi-column grid"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt stays English
    promptHint: "Insert a 3-column responsive grid layout",
  },
  {
    id: "heading",
    group: "Typography",
    label: msg("Heading"),
    description: msg("Section title (h2)"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt stays English
    promptHint: "Insert a clean section heading",
  },
  {
    id: "paragraph",
    group: "Typography",
    label: msg("Paragraph"),
    description: msg("Body copy block"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt stays English
    promptHint: "Insert a muted body copy paragraph",
  },
  {
    id: "badge",
    group: "Typography",
    label: msg("Badge"),
    description: msg("Compact status pill"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt stays English
    promptHint: "Insert a compact status badge pill",
  },
  {
    id: "button",
    group: "Interactive",
    label: msg("Button"),
    description: msg("Primary action button"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt stays English
    promptHint: "Insert a primary action button",
  },
  {
    id: "card",
    group: "Interactive",
    label: msg("Card"),
    description: msg("Bordered surface card"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- fallback metadata
    promptHint: "Insert a bordered card component with header and body",
  },
  {
    id: "shape",
    group: "Layout",
    label: msg("Shape"),
    description: msg("Styled visual container or graphic block"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- fallback metadata
    promptHint: "Insert a styled geometric container block",
  },
  {
    id: "image",
    group: "Interactive",
    label: msg("Image"),
    description: msg("Responsive visual media placeholder"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- fallback metadata
    promptHint: "Insert an image element",
  },
  {
    id: "input",
    group: "Interactive",
    label: msg("Input"),
    description: msg("Labeled text field"),
    // oxlint-disable-next-line t3code/no-untranslated-copy -- agent prompt stays English
    promptHint: "Insert a labeled text input field",
  },
];

const DEFAULT_ROUTES = [
  { path: "/", label: msg("Home") },
  { path: "/dashboard", label: msg("Dashboard") },
  { path: "/settings", label: msg("Settings") },
] as const;

const ARTBOARD_QUICK_PRESETS: ReadonlyArray<{
  readonly id: Exclude<DesignArtboardPresetId, "custom">;
  readonly label: string;
  readonly dims: string;
}> = [
  { id: "1:1", label: msg("1:1 Square"), dims: "1080×1080" },
  { id: "4:5", label: msg("4:5 Poster"), dims: "1080×1350" },
  { id: "16:9", label: msg("16:9 Slide"), dims: "1920×1080" },
  { id: "og", label: msg("OG Social"), dims: "1200×630" },
  { id: "a4", label: msg("A4 Print"), dims: "794×1123" },
];

function LayerKindGlyph(props: { readonly kind: DesignLayerKind | undefined }) {
  const cls = "size-3.5 shrink-0 opacity-75";
  switch (props.kind) {
    case "nav":
      return <PanelTopIcon className={cls} />;
    case "footer":
      return <PanelBottomIcon className={cls} />;
    case "section":
      return <LayoutTemplateIcon className={cls} />;
    case "heading":
      return <HeadingIcon className={cls} />;
    case "text":
      return <TypeIcon className={cls} />;
    case "button":
      return <RectangleHorizontalIcon className={cls} />;
    case "link":
      return <Link2Icon className={cls} />;
    case "image":
      return <ImageIcon className={cls} />;
    case "icon":
      return <ShapesIcon className={cls} />;
    case "input":
      return <TextCursorInputIcon className={cls} />;
    case "component":
      return <ComponentIcon className={cls} />;
    default:
      return <BoxIcon className={cls} />;
  }
}

function flattenCleanLayers(nodes: ReadonlyArray<DesignLayerNode>): ReadonlyArray<DesignLayerNode> {
  const out: DesignLayerNode[] = [];
  for (const node of nodes) {
    const flattenedChildren = node.children ? flattenCleanLayers(node.children) : [];
    if (node.isWrapper && flattenedChildren.length > 0) {
      out.push(...flattenedChildren);
    } else {
      out.push(node.children ? { ...node, children: flattenedChildren } : node);
    }
  }
  return out;
}

function SelectedLayerBadge() {
  const selected = useDesignSelectedSummary();
  if (!selected?.displayName && !selected?.label) return null;
  return (
    <span className="max-w-24 truncate font-mono text-primary normal-case">
      {selected.displayName ?? selected.label}
    </span>
  );
}

function LayerTreeRow(props: {
  readonly node: DesignLayerNode;
  readonly depth: number;
  readonly rawDom: boolean;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(true);
  const hasChildren = (props.node.children?.length ?? 0) > 0;
  const isSelected = useDesignIsLayerSelected(props.node.selector, props.node.label);
  const titleText = props.rawDom ? props.node.label : (props.node.displayName ?? props.node.label);
  const selector = props.node.selector;

  return (
    <div>
      <div
        className={cn(
          "group flex h-7 w-full items-center gap-1 rounded-md pr-1 text-left text-xs transition-colors",
          props.node.hidden && "opacity-50",
          isSelected
            ? "bg-sidebar-row-selected font-medium text-sidebar-foreground"
            : "text-sidebar-muted-foreground hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
        )}
      >
        <button
          type="button"
          onClick={() => {
            setDesignSelectedElement({
              source: props.node.source ?? null,
              label: props.node.label,
              displayName: props.node.displayName ?? null,
              componentName: props.node.componentName ?? null,
              textContent: props.node.textPreview ?? null,
              tagName: props.node.tag,
              className: props.node.className ?? null,
              selector: props.node.selector ?? null,
              ...(props.node.locked ? { locked: true } : {}),
              ...(props.node.hidden ? { hidden: true } : {}),
            });
            if (props.node.selector) {
              requestDesignSelectLayer(props.node.selector);
            }
          }}
          style={{ paddingLeft: `${8 + props.depth * 12}px` }}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          {hasChildren ? (
            <span
              role="presentation"
              onClick={(event) => {
                event.stopPropagation();
                setExpanded((prev) => !prev);
              }}
              className="flex size-4 shrink-0 items-center justify-center rounded hover:bg-background/60"
            >
              {expanded ? (
                <ChevronDownIcon className="size-3" />
              ) : (
                <ChevronRightIcon className="size-3" />
              )}
            </span>
          ) : (
            <span className="size-4 shrink-0" />
          )}
          <LayerKindGlyph kind={props.node.kind} />
          <span className={cn("shrink-0 truncate text-2xs", props.rawDom && "font-mono")}>
            {titleText}
          </span>
          {!props.rawDom && props.node.textPreview ? (
            <span className="min-w-0 truncate text-3xs text-muted-foreground/80">
              {props.node.textPreview}
            </span>
          ) : null}
        </button>
        {selector ? (
          <div
            className={cn(
              "flex shrink-0 items-center gap-0.5",
              props.node.locked || props.node.hidden
                ? "opacity-100"
                : "opacity-0 group-hover:opacity-100",
            )}
          >
            <button
              type="button"
              onClick={() => requestDesignLayerAction(selector, "lock")}
              aria-label={props.node.locked ? gt`Unlock layer` : gt`Lock layer`}
              className={cn(
                "flex size-5 items-center justify-center rounded hover:bg-background/70",
                props.node.locked ? "text-primary" : "text-muted-foreground",
              )}
            >
              {props.node.locked ? (
                <LockIcon className="size-2.5" />
              ) : (
                <UnlockIcon className="size-2.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => requestDesignLayerAction(selector, "hide")}
              aria-label={props.node.hidden ? gt`Show layer` : gt`Hide layer`}
              className={cn(
                "flex size-5 items-center justify-center rounded hover:bg-background/70",
                props.node.hidden ? "text-primary" : "text-muted-foreground",
              )}
            >
              {props.node.hidden ? (
                <EyeOffIcon className="size-2.5" />
              ) : (
                <EyeIcon className="size-2.5" />
              )}
            </button>
          </div>
        ) : null}
      </div>
      {hasChildren && expanded
        ? props.node.children?.map((child) => (
            <LayerTreeRow
              key={child.id}
              node={child}
              depth={props.depth + 1}
              rawDom={props.rawDom}
            />
          ))
        : null}
    </div>
  );
}

function filterLayerTree(
  nodes: ReadonlyArray<DesignLayerNode>,
  rawQuery: string,
): ReadonlyArray<DesignLayerNode> {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return nodes;
  const result: DesignLayerNode[] = [];
  for (const node of nodes) {
    const filteredChildren = node.children ? filterLayerTree(node.children, query) : [];
    const haystack =
      `${node.displayName ?? ""} ${node.label} ${node.tag} ${node.textPreview ?? ""}`.toLowerCase();
    if (haystack.includes(query) || filteredChildren.length > 0) {
      result.push(filteredChildren.length > 0 ? { ...node, children: filteredChildren } : node);
    }
  }
  return result;
}

export function DesignLeftSidebar() {
  const hasActiveCanvas = useDesignHasActiveCanvas();
  if (!hasActiveCanvas) {
    return <DesignHomeSidebar />;
  }
  return <DesignCanvasSidebar />;
}

function DesignCanvasSidebar() {
  const gt = useGT();
  const m = useMessages();
  const [activeTab, setActiveTab] = useState<DesignLeftTab>("layers");
  const [rawDom, setRawDom] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const layers = useDesignLayers();
  const pagesList = useDesignPages();
  const artboards = useDesignArtboards();
  const activeArtboard = useDesignActiveArtboard();
  const activeArtboardId = activeArtboard?.id ?? null;
  const studioScope = useDesignStudioScope();
  const hasProjectWorkspace = useDesignHasProjectWorkspace();
  const activeUrl = useDesignActiveUrl();
  const [customRoute, setCustomRoute] = useState("");
  const baseLayers = rawDom ? layers : flattenCleanLayers(layers);
  const visibleLayers = filterLayerTree(baseLayers, searchQuery);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const pages: ReadonlyArray<{
    readonly path: string;
    readonly label: string;
    readonly url?: string;
  }> = (
    pagesList.length > 0
      ? pagesList
      : DEFAULT_ROUTES.map((route) => ({ path: route.path, label: m(route.label) }))
  ).filter(
    (page) =>
      !normalizedQuery ||
      page.label.toLowerCase().includes(normalizedQuery) ||
      page.path.toLowerCase().includes(normalizedQuery),
  );

  const activePathname = (() => {
    if (!activeUrl) return "/";
    try {
      return new URL(activeUrl).pathname || "/";
    } catch {
      return activeUrl;
    }
  })();

  const handleNavigateRoute = (path: string) => {
    if (!path.trim()) return;
    if (path.startsWith("http://") || path.startsWith("https://")) {
      requestDesignNavigate(path);
      return;
    }
    const normalized = path.startsWith("/") ? path : `/${path}`;
    if (activeUrl) {
      try {
        const origin = new URL(activeUrl).origin;
        requestDesignNavigate(`${origin}${normalized}`);
        return;
      } catch {
        // fall through
      }
    }
    requestDesignNavigate(normalized);
  };

  const filteredArtboards = artboards.filter(
    (artboard) =>
      artboard.scope === studioScope &&
      (!normalizedQuery ||
        artboard.title.toLowerCase().includes(normalizedQuery) ||
        artboard.fileName.toLowerCase().includes(normalizedQuery)),
  );

  return (
    <div className="flex h-full min-h-0 flex-col" data-sandbox-design-left-sidebar>
      <SidebarChromeHeader isElectron={isElectron} />
      <div className="px-2.5 pb-1">
        <button
          type="button"
          onClick={() => requestDesignReturnHome()}
          className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
        >
          <ArrowLeftIcon className="size-3" />
          <span>
            <T>Projects</T>
          </span>
        </button>
      </div>
      <div className="flex items-center justify-between gap-1 px-2.5 pb-1">
        <Menu>
          <MenuTrigger
            render={
              <button
                type="button"
                aria-label={gt`Design workspace scope`}
                className="inline-flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/50"
              />
            }
          >
            {studioScope === "project" ? (
              <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <PaletteIcon className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">
              {studioScope === "project" ? <T>Project</T> : <T>Studio</T>}
            </span>
            {hasProjectWorkspace ? (
              <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
            ) : null}
          </MenuTrigger>
          {hasProjectWorkspace ? (
            <MenuPopup align="start">
              <MenuItem onClick={() => setDesignStudioScope("project")}>
                <FolderIcon className="size-3.5" />
                <MenuItemLabel>{gt`Project (.sandbox/design)`}</MenuItemLabel>
              </MenuItem>
              <MenuItem onClick={() => setDesignStudioScope("studio")}>
                <PaletteIcon className="size-3.5" />
                <MenuItemLabel>{gt`Personal Studio (~/.sandbox/studio)`}</MenuItemLabel>
              </MenuItem>
            </MenuPopup>
          ) : null}
        </Menu>

        <Menu>
          <MenuTrigger
            render={
              <button
                type="button"
                aria-label={gt`New artboard`}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
              />
            }
          >
            <PlusIcon className="size-3" />
            <span>
              <T>New</T>
            </span>
          </MenuTrigger>
          <MenuPopup align="end">
            {ARTBOARD_QUICK_PRESETS.map((preset) => (
              <MenuItem
                key={preset.id}
                onClick={() =>
                  requestDesignCreateArtboard({
                    scope: studioScope,
                    preset: preset.id,
                  })
                }
              >
                <FileImageIcon className="size-3.5" />
                <MenuItemLabel>{m(preset.label)}</MenuItemLabel>
                <span className="ml-auto pl-3 font-mono text-3xs text-muted-foreground">
                  {preset.dims}
                </span>
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
      </div>
      {!activeArtboard ? (
        <div
          role="tablist"
          aria-label={gt`Design panels`}
          className="flex h-8 shrink-0 items-center gap-3.5 border-b border-border/50 px-3 text-2xs font-medium"
        >
          {(
            [
              { id: "layers", label: gt`Layers`, icon: LayersIcon },
              { id: "pages", label: gt`Pages`, icon: FileTextIcon },
              { id: "insert", label: gt`Insert`, icon: PlusIcon },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "inline-flex h-full items-center gap-1 border-b-2 transition-colors",
                  selected
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="px-2.5 py-2">
        <div className="flex h-7 items-center gap-1.5 rounded-md bg-muted/40 px-2 text-2xs text-muted-foreground transition-colors focus-within:bg-muted/70 focus-within:text-foreground">
          <SearchIcon className="size-3 shrink-0 opacity-70" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            placeholder={
              activeArtboard || activeTab === "layers"
                ? gt`Search layers…`
                : activeTab === "pages"
                  ? gt`Search pages…`
                  : gt`Search blocks…`
            }
            aria-label={gt`Filter design panel`}
            className="min-w-0 flex-1 bg-transparent text-2xs text-foreground placeholder:text-muted-foreground outline-none"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label={gt`Clear filter`}
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <XIcon className="size-3" />
            </button>
          ) : null}
        </div>
      </div>

      <SidebarContent>
        <div className="px-2.5 pb-3">
          {!activeArtboard && activeTab === "layers" && hasProjectWorkspace && pages.length > 0 ? (
            <div className="mb-2.5 flex flex-col gap-0.5 border-b border-border/50 pb-2">
              <div className="flex items-center justify-between px-1 py-0.5 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
                <span>
                  <T>Pages</T>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab("pages")}
                  className="text-3xs font-medium normal-case text-muted-foreground hover:text-foreground"
                >
                  <T>All</T>
                </button>
              </div>
              {pages.slice(0, 5).map((page) => {
                const isActive = activePathname === page.path;
                return (
                  <button
                    key={page.url ?? page.path}
                    type="button"
                    onClick={() => handleNavigateRoute(page.url ?? page.path)}
                    className={cn(
                      "flex h-6 w-full items-center gap-2 rounded-md px-2 text-left text-2xs transition-colors",
                      isActive
                        ? "bg-accent text-accent-foreground font-medium"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    <GlobeIcon className="size-3 shrink-0 opacity-70" />
                    <span className="truncate">{page.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {activeArtboard || activeTab === "layers" ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1 px-1 py-1 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
                <span>
                  {activeArtboard ? (
                    <T>Canvas Layers</T>
                  ) : rawDom ? (
                    <T>DOM Tree</T>
                  ) : (
                    <T>Page Layers</T>
                  )}
                </span>
                <div className="flex items-center gap-1">
                  <SelectedLayerBadge />
                  <button
                    type="button"
                    onClick={() => setRawDom((prev) => !prev)}
                    className={cn(
                      "rounded px-1.5 py-0.5 text-3xs font-medium normal-case transition-colors",
                      rawDom
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                    )}
                  >
                    {rawDom ? <T>Raw</T> : <T>Clean</T>}
                  </button>
                  <button
                    type="button"
                    onClick={() => requestDesignLayersRefresh()}
                    aria-label={gt`Refresh layers`}
                    className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <RefreshCwIcon className="size-3" />
                  </button>
                </div>
              </div>
              {visibleLayers.length > 0 ? (
                <div className="flex flex-col gap-0.5">
                  {visibleLayers.map((node) => (
                    <LayerTreeRow key={node.id} node={node} depth={0} rawDom={rawDom} />
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-6 text-center">
                  <MousePointerClickIcon className="size-4 text-muted-foreground" />
                  <p className="text-xs text-muted-foreground">
                    <T>
                      Click any element on the canvas to inspect its component tree and properties.
                    </T>
                  </p>
                </div>
              )}
            </div>
          ) : null}

          {!activeArtboard && activeTab === "pages" ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between px-1 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
                  <span>
                    <T>Artboards</T>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      requestDesignCreateArtboard({
                        scope: studioScope,
                        preset: "4:5",
                      })
                    }
                    aria-label={gt`Create blank artboard`}
                    className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <PlusIcon className="size-3" />
                  </button>
                </div>
                {filteredArtboards.length > 0 ? (
                  <div className="flex flex-col gap-0.5">
                    {filteredArtboards.map((artboard) => {
                      const isActive = activeArtboardId === artboard.id;
                      return (
                        <div
                          key={artboard.id}
                          className={cn(
                            "group flex h-7 w-full items-center gap-1 rounded-md pr-1 text-left text-xs transition-colors",
                            isActive
                              ? "bg-accent text-accent-foreground font-medium"
                              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => requestDesignOpenArtboard(artboard)}
                            className="flex min-w-0 flex-1 items-center gap-2 px-2 text-left"
                          >
                            <FileImageIcon className="size-3.5 shrink-0 opacity-70" />
                            <span className="truncate">{artboard.title}</span>
                            <span className="ml-auto shrink-0 font-mono text-3xs opacity-60">
                              {artboard.width}×{artboard.height}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => requestDesignDeleteArtboard(artboard)}
                            aria-label={gt`Delete artboard`}
                            className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-destructive/15 hover:text-destructive"
                          >
                            <Trash2Icon className="size-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      requestDesignCreateArtboard({
                        scope: studioScope,
                        preset: "4:5",
                      })
                    }
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-3 text-2xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                  >
                    <PlusIcon className="size-3" />
                    <span>
                      <T>New blank artboard</T>
                    </span>
                  </button>
                )}
              </div>

              {hasProjectWorkspace ? (
                <div className="flex flex-col gap-1.5">
                  <div className="px-1 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
                    <T>App Routes</T>
                  </div>
                  <form
                    className="flex gap-1"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!customRoute.trim()) return;
                      handleNavigateRoute(customRoute.trim());
                      setCustomRoute("");
                    }}
                  >
                    <input
                      type="text"
                      value={customRoute}
                      onChange={(event) => setCustomRoute(event.target.value)}
                      placeholder={gt`/route or URL…`}
                      aria-label={gt`Navigate to route`}
                      className="h-7 min-w-0 flex-1 rounded-md bg-muted/40 px-2 font-mono text-2xs text-foreground outline-none transition-colors focus:bg-muted/70"
                    />
                    <button
                      type="submit"
                      className="h-7 rounded-md px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                    >
                      <T>Go</T>
                    </button>
                  </form>
                  <div className="flex flex-col gap-0.5">
                    {pages.map((page) => {
                      const isActive = !activeArtboard && activePathname === page.path;
                      return (
                        <button
                          key={page.url ?? page.path}
                          type="button"
                          onClick={() => handleNavigateRoute(page.url ?? page.path)}
                          className={cn(
                            "flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-xs transition-colors",
                            isActive
                              ? "bg-accent text-accent-foreground font-medium"
                              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                          )}
                        >
                          <GlobeIcon className="size-3.5 shrink-0 opacity-70" />
                          <span className="truncate">{page.label}</span>
                          <span className="ml-auto truncate font-mono text-3xs opacity-60">
                            {page.path}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {!activeArtboard && activeTab === "insert" ? (
            <div className="flex flex-col gap-3">
              {(["Layout", "Typography", "Interactive"] as const).map((group) => {
                const groupItems = INSERT_PRESETS.filter(
                  (item) =>
                    item.group === group &&
                    (!normalizedQuery ||
                      m(item.label).toLowerCase().includes(normalizedQuery) ||
                      m(item.description).toLowerCase().includes(normalizedQuery)),
                );
                if (groupItems.length === 0) return null;
                return (
                  <div key={group} className="flex flex-col gap-1">
                    <div className="px-1 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
                      {m(INSERT_GROUP_LABELS[group])}
                    </div>
                    <div className="grid grid-cols-1 gap-1">
                      {groupItems.map((item) => {
                        const Icon =
                          group === "Layout"
                            ? LayoutGridIcon
                            : group === "Typography"
                              ? TypeIcon
                              : SquareIcon;
                        const labelText = m(item.label);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onPointerDown={(event) => {
                              if (event.button !== 0) return;
                              const startX = event.clientX;
                              const startY = event.clientY;
                              let started = false;
                              const handleMove = (moveEvent: PointerEvent) => {
                                if (started) return;
                                if (
                                  Math.hypot(
                                    moveEvent.clientX - startX,
                                    moveEvent.clientY - startY,
                                  ) > 5
                                ) {
                                  started = true;
                                  setDesignInsertDrag({
                                    kind: item.id,
                                    promptHint: item.promptHint,
                                    label: labelText,
                                  });
                                }
                              };
                              const handleUp = () => {
                                window.removeEventListener("pointermove", handleMove);
                                window.removeEventListener("pointerup", handleUp);
                                window.removeEventListener("pointercancel", handleUp);
                              };
                              window.addEventListener("pointermove", handleMove);
                              window.addEventListener("pointerup", handleUp);
                              window.addEventListener("pointercancel", handleUp);
                            }}
                            onClick={() => requestDesignInsert(item.id, item.promptHint)}
                            className="flex cursor-grab items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/50 active:cursor-grabbing"
                          >
                            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-2xs font-medium text-foreground">
                                {labelText}
                              </span>
                              <span className="block truncate text-3xs text-muted-foreground">
                                {m(item.description)}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </SidebarContent>
      <SidebarChromeFooter isElectron={isElectron} />
    </div>
  );
}
