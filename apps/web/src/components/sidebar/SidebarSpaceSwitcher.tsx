import { useAtomValue } from "@effect/atom-react";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { resolveBrowserProfiles, type BrowserProfile } from "@t3tools/contracts/browserProfile";
import { isExtensionAddonCompatible } from "@t3tools/contracts/extensions";
import { useLocation, useRouter } from "@tanstack/react-router";
import { type Msg, msg, T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowLeftIcon,
  BookOpenIcon,
  BriefcaseIcon,
  ChartNoAxesColumnIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  Code2Icon,
  CompassIcon,
  CopyIcon,
  FlaskConicalIcon,
  HomeIcon,
  LayersIcon,
  NotebookPenIcon,
  PaletteIcon,
  PencilIcon,
  PlusIcon,
  RocketIcon,
  SettingsIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react";
import { type FormEvent, type MouseEvent, useEffect, useRef, useState } from "react";

import { useExtensionSlotEntries } from "../../extensions/ExtensionSlot";
import { setWorkspaceMode, useExtensionsRegistryState } from "../../extensions/extensionRuntime";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { getClientSettings, persistClientSettingsPatch } from "../../hooks/useSettings";
import { cn, isMacPlatform } from "../../lib/utils";
import {
  closeSpaceDialog,
  createSpace,
  DEFAULT_SPACE_ID,
  deleteSpace,
  duplicateSpace,
  isThreadVisibleInSpace,
  openCustomizeSpaceDialog,
  openEditSpaceDialog,
  openNewSpaceDialog,
  SPACE_LAYOUT_PRESETS,
  updateSpace,
  useSpaceDialogStore,
  useSpacesStore,
  type PinnedWebApp,
  type Space,
  type SpaceAppScope,
  type SpaceDialogRequest,
  type SpaceId,
  type SpaceLayoutConfig,
  type SpaceProjectScope,
  type SpaceThreadScope,
} from "../../spacesStore";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { useUiStateStore } from "../../uiStateStore";
import { deleteSpaceTabs, switchSpace } from "../../workspaceTabsStore";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { closeWorkspaceBrowserPreviewTabs } from "../WorkspaceBrowserTabView";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarUpdatePill } from "./SidebarUpdatePill";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const SPACE_ICON_OPTIONS = [
  { id: "home", label: msg("Home"), Icon: HomeIcon },
  { id: "layers", label: msg("Layers"), Icon: LayersIcon },
  { id: "palette", label: msg("Design"), Icon: PaletteIcon },
  { id: "pen", label: msg("Writing"), Icon: NotebookPenIcon },
  { id: "book", label: msg("Learning"), Icon: BookOpenIcon },
  { id: "code", label: msg("Code"), Icon: Code2Icon },
  { id: "briefcase", label: msg("Work"), Icon: BriefcaseIcon },
  { id: "rocket", label: msg("Launch"), Icon: RocketIcon },
  { id: "compass", label: msg("Explore"), Icon: CompassIcon },
  { id: "flask", label: msg("Lab"), Icon: FlaskConicalIcon },
] as const;

const SPACE_ACCENT_SWATCHES = [
  { label: msg("Violet"), value: "#8b5cf6" },
  { label: msg("Blue"), value: "#3b82f6" },
  { label: msg("Emerald"), value: "#10b981" },
  { label: msg("Amber"), value: "#f59e0b" },
  { label: msg("Rose"), value: "#f43f5e" },
  { label: msg("Cyan"), value: "#06b6d4" },
] as const;

interface SpacePresetPinnedWebApp {
  readonly id: string;
  readonly label: string | Msg;
  readonly url: string;
}

interface SpacePreset {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly accentColor?: string;
  readonly matchCategory?: string;
  readonly matchExtensionIds?: readonly string[];
  readonly homeWorkspaceMode?: string;
  readonly primaryAppId?: string | null;
  readonly enabledAddonIds?: readonly string[];
  readonly pinnedWebApps?: readonly SpacePresetPinnedWebApp[];
  readonly projectScopeKind: "all" | "selected";
  readonly threadScopeKind: "all" | "by-space";
}

const SPACE_PRESETS: ReadonlyArray<SpacePreset> = [
  {
    id: "coding",
    name: "Coding",
    icon: "code",
    accentColor: "#3b82f6",
    primaryAppId: null,
    projectScopeKind: "all",
    threadScopeKind: "all",
  },
  {
    id: "design",
    name: "Design Studio",
    icon: "palette",
    accentColor: "#8b5cf6",
    matchCategory: "design",
    matchExtensionIds: ["sandbox.designer", "sandbox.design"],
    homeWorkspaceMode: "designer",
    primaryAppId: "sandbox.designer",
    projectScopeKind: "selected",
    threadScopeKind: "by-space",
  },
  {
    id: "writing",
    name: "Writer's Room",
    icon: "pen",
    accentColor: "#f59e0b",
    matchCategory: "writing",
    matchExtensionIds: ["sandbox.freewrite"],
    homeWorkspaceMode: "freewrite",
    primaryAppId: "sandbox.freewrite",
    enabledAddonIds: ["sandbox.writing.storyboard"],
    pinnedWebApps: [
      { id: "web:en.wikipedia.org", label: msg("Wikipedia"), url: "https://en.wikipedia.org" },
      { id: "web:thesaurus.com", label: msg("Thesaurus"), url: "https://www.thesaurus.com" },
    ],
    projectScopeKind: "selected",
    threadScopeKind: "by-space",
  },
  {
    id: "daily-focus",
    name: "Daily Focus",
    icon: "home",
    accentColor: "#f59e0b",
    homeWorkspaceMode: "daily-focus",
    primaryAppId: "sandbox.daily-focus",
    pinnedWebApps: [
      {
        id: "web:calendar.google.com",
        label: msg("Calendar"),
        url: "https://calendar.google.com",
      },
    ],
    projectScopeKind: "selected",
    threadScopeKind: "by-space",
  },
  {
    id: "reading-room",
    name: "Reading Room",
    icon: "book",
    accentColor: "#e88b63",
    homeWorkspaceMode: "reading-room",
    primaryAppId: "sandbox.reading-room",
    pinnedWebApps: [
      { id: "web:openlibrary.org", label: msg("Open Library"), url: "https://openlibrary.org" },
    ],
    projectScopeKind: "selected",
    threadScopeKind: "by-space",
  },
  {
    id: "blank",
    name: "Blank",
    icon: "layers",
    primaryAppId: null,
    projectScopeKind: "selected",
    threadScopeKind: "by-space",
  },
];

interface SpaceStatusCounts {
  readonly needsYou: number;
  readonly failed: number;
  readonly done: number;
  readonly working: number;
}

function summarizeSpaceStatus(
  threads: ReadonlyArray<ReturnType<typeof useVisibleThreadShells>[number]>,
  space: Space,
  threadSpaceByKey: Record<string, SpaceId>,
): {
  readonly counts: SpaceStatusCounts;
  readonly dotClass: string | null;
  readonly summaryText: string | null;
} {
  let needsYou = 0;
  let failed = 0;
  let done = 0;
  let working = 0;
  for (const thread of threads) {
    if (thread.archivedAt != null) continue;
    if (!isThreadVisibleInSpace(thread, space, threadSpaceByKey)) continue;
    if (
      thread.hasPendingApprovals ||
      thread.hasPendingUserInput ||
      thread.pendingSubagentRequest != null
    ) {
      needsYou += 1;
      continue;
    }
    if (
      thread.settledAt === null &&
      (thread.latestRun?.status === "failed" || thread.runtime?.status === "failed")
    ) {
      failed += 1;
      continue;
    }
    if (isThreadWorking(thread)) {
      working += 1;
      continue;
    }
    if (thread.settledAt === null && thread.latestRun?.status === "completed") {
      done += 1;
    }
  }
  const dotClass =
    needsYou > 0
      ? "bg-amber-500"
      : failed > 0
        ? "bg-destructive"
        : done > 0
          ? "bg-emerald-500"
          : working > 0
            ? "bg-primary"
            : null;
  const parts: string[] = [];
  if (needsYou > 0) parts.push(`${needsYou} needs you`);
  if (failed > 0) parts.push(`${failed} failed`);
  if (done > 0) parts.push(`${done} done`);
  if (working > 0) parts.push(`${working} working`);
  return {
    counts: { needsYou, failed, done, working },
    dotClass,
    summaryText: parts.length > 0 ? parts.join(", ") : null,
  };
}

function canScrollHorizontally(target: EventTarget | null, deltaX: number): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el.getAttribute("data-app-sidebar") === null) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") {
        if (deltaX > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
        if (deltaX < 0 && el.scrollLeft > 1) return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export function SpaceIconGlyph({
  icon,
  className = "size-3.5",
}: {
  readonly icon: string;
  readonly className?: string;
}) {
  const match = SPACE_ICON_OPTIONS.find((option) => option.id === icon);
  if (match) {
    const Icon = match.Icon;
    return <Icon className={className} />;
  }
  return <span className="text-xs leading-none">{icon}</span>;
}

interface WorkspaceAppOption {
  readonly extensionId: string;
  readonly workspaceMode: string;
  readonly label: string;
  readonly category?: string;
}

function createDedicatedBrowserProfile(spaceName: string): string {
  const settings = getClientSettings();
  const existingProfiles = resolveBrowserProfiles(settings.browserProfiles);
  const existingIds = new Set(existingProfiles.map((profile) => profile.id));
  const slug =
    spaceName
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 24) || "space";
  let profileId = `space-${slug}`;
  if (existingIds.has(profileId)) {
    for (let suffix = 2; suffix < 1000; suffix += 1) {
      const candidate = `space-${slug}-${suffix}`;
      if (!existingIds.has(candidate)) {
        profileId = candidate;
        break;
      }
    }
  }
  const nextProfile: BrowserProfile = {
    id: profileId,
    name: spaceName.trim().slice(0, 40) || "Space",
    kind: "persistent",
  };
  void persistClientSettingsPatch({
    browserProfiles: [...existingProfiles, nextProfile],
  });
  return profileId;
}

const CREATE_BROWSER_PROFILE_VALUE = "__create__";
const DEFAULT_BROWSER_PROFILE_VALUE = "__default__";

interface SpaceFormState {
  readonly name: string;
  readonly icon: string;
  readonly accentColor: string | null;
  readonly projectScopeKind: "all" | "selected";
  readonly selectedProjectKeys: readonly string[];
  readonly threadScopeKind: "all" | "by-space" | "shared";
  readonly sharedSpaceIds: readonly SpaceId[];
  readonly browserProfileValue: string;
  readonly appScopeKind: "all" | "selected";
  readonly selectedExtensionIds: readonly string[];
  readonly primaryAppId: string | null;
  readonly enabledAddons: readonly string[];
  readonly homeWorkspaceMode: string;
  readonly pinnedWebApps: readonly PinnedWebApp[];
  readonly templateId?: string | undefined;
  readonly layout?: SpaceLayoutConfig | undefined;
}

function buildInitialFormState(
  request: NonNullable<SpaceDialogRequest>,
  spaces: readonly Space[],
): SpaceFormState {
  if (request.mode === "edit") {
    const target = spaces.find((space) => space.id === request.spaceId);
    if (target) {
      return {
        name: target.name,
        icon: target.icon,
        accentColor: target.accentColor ?? null,
        projectScopeKind: target.projectScope.kind,
        selectedProjectKeys:
          target.projectScope.kind === "selected" ? [...target.projectScope.projectKeys] : [],
        threadScopeKind: target.threadScope.kind,
        sharedSpaceIds:
          target.threadScope.kind === "shared" ? [...target.threadScope.spaceIds] : [],
        browserProfileValue: target.browserProfileId ?? DEFAULT_BROWSER_PROFILE_VALUE,
        appScopeKind: target.appScope.kind,
        selectedExtensionIds:
          target.appScope.kind === "selected" ? [...target.appScope.extensionIds] : [],
        primaryAppId: target.primaryAppId,
        enabledAddons: [...target.enabledAddons],
        homeWorkspaceMode: target.homeView.kind === "app" ? target.homeView.workspaceMode : "code",
        pinnedWebApps: [...target.pinnedWebApps],
      };
    }
  }

  return {
    name: "",
    icon: "layers",
    accentColor: null,
    projectScopeKind: "selected",
    selectedProjectKeys: [],
    threadScopeKind: "by-space",
    sharedSpaceIds: [],
    browserProfileValue: DEFAULT_BROWSER_PROFILE_VALUE,
    appScopeKind: "all",
    selectedExtensionIds: [],
    primaryAppId: null,
    enabledAddons: [],
    homeWorkspaceMode: "code",
    pinnedWebApps: [],
  };
}

function SpaceEditorDialogBody({
  request,
  spaces,
  activeSpaceId,
  appOptions,
  onClose,
  onSwitchSpace,
}: {
  readonly request: NonNullable<SpaceDialogRequest>;
  readonly spaces: readonly Space[];
  readonly activeSpaceId: SpaceId;
  readonly appOptions: ReadonlyArray<WorkspaceAppOption>;
  readonly onClose: () => void;
  readonly onSwitchSpace: (spaceId: SpaceId) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const isEdit = request.mode === "edit";
  const projects = useProjects();
  const activeProjects = projects.filter((project) => project.archivedAt == null);
  const browserProfiles = resolveBrowserProfiles(getClientSettings().browserProfiles);
  const otherSpaces = isEdit ? spaces.filter((space) => space.id !== request.spaceId) : spaces;
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [form, setForm] = useState<SpaceFormState>(() => buildInitialFormState(request, spaces));

  const { installed } = useExtensionsRegistryState();
  const selectedPrimaryExt = form.primaryAppId
    ? installed.find((entry) => entry.manifest.id === form.primaryAppId)
    : undefined;
  const compatibleAddons = selectedPrimaryExt
    ? installed.filter(
        (entry) =>
          entry.enabled && isExtensionAddonCompatible(entry.manifest, selectedPrimaryExt.manifest),
      )
    : [];

  const toggleAddonId = (addonId: string, checked: boolean) => {
    setForm((current) => ({
      ...current,
      enabledAddons: checked
        ? [...new Set([...current.enabledAddons, addonId])]
        : current.enabledAddons.filter((id) => id !== addonId),
    }));
  };

  const applyPreset = (preset: SpacePreset) => {
    const explicitIds = new Set(preset.matchExtensionIds ?? []);
    const matchingExtensionIds = appOptions
      .filter(
        (option) =>
          explicitIds.has(option.extensionId) ||
          (preset.matchCategory !== undefined &&
            (option.category === preset.matchCategory ||
              option.extensionId.includes(preset.matchCategory))),
      )
      .map((option) => option.extensionId);
    const resolvedPrimaryAppId =
      preset.primaryAppId &&
      (preset.primaryAppId === "sandbox.daily-focus" ||
        preset.primaryAppId === "sandbox.reading-room" ||
        appOptions.some((option) => option.extensionId === preset.primaryAppId))
        ? preset.primaryAppId
        : null;
    const primaryOption = resolvedPrimaryAppId
      ? appOptions.find((option) => option.extensionId === resolvedPrimaryAppId)
      : undefined;
    const primaryExt = resolvedPrimaryAppId
      ? installed.find((entry) => entry.manifest.id === resolvedPrimaryAppId)
      : undefined;
    const presetAddonSet = new Set(preset.enabledAddonIds ?? []);
    const resolvedEnabledAddons = primaryExt
      ? installed
          .filter(
            (entry) =>
              entry.enabled &&
              isExtensionAddonCompatible(entry.manifest, primaryExt.manifest) &&
              (presetAddonSet.size === 0 || presetAddonSet.has(entry.manifest.id)),
          )
          .map((entry) => entry.manifest.id)
      : [];
    const hasHomeApp =
      primaryOption !== undefined ||
      (preset.homeWorkspaceMode !== undefined &&
        appOptions.some((option) => option.workspaceMode === preset.homeWorkspaceMode));
    setForm((current) => ({
      ...current,
      name: preset.id === "blank" ? "" : preset.name,
      icon: preset.icon,
      accentColor: preset.accentColor ?? null,
      projectScopeKind: preset.projectScopeKind,
      selectedProjectKeys:
        preset.projectScopeKind === "selected" ? [] : current.selectedProjectKeys,
      threadScopeKind: preset.threadScopeKind,
      appScopeKind: matchingExtensionIds.length > 0 ? "selected" : "all",
      selectedExtensionIds: [...new Set([...matchingExtensionIds, ...resolvedEnabledAddons])],
      primaryAppId: resolvedPrimaryAppId,
      enabledAddons: resolvedEnabledAddons,
      homeWorkspaceMode:
        primaryOption?.workspaceMode ?? (hasHomeApp ? preset.homeWorkspaceMode! : "code"),
      pinnedWebApps: preset.pinnedWebApps
        ? preset.pinnedWebApps.map((app) => ({
            id: app.id,
            title: m(app.label) ?? app.id,
            url: app.url,
          }))
        : [],
      templateId: preset.id,
      ...(SPACE_LAYOUT_PRESETS[preset.id] ? { layout: SPACE_LAYOUT_PRESETS[preset.id] } : {}),
    }));
  };

  const toggleExtensionId = (extensionId: string, checked: boolean) => {
    setForm((current) => {
      const next = checked
        ? [...new Set([...current.selectedExtensionIds, extensionId])]
        : current.selectedExtensionIds.filter((id) => id !== extensionId);
      return { ...current, selectedExtensionIds: next };
    });
  };

  const toggleProjectKey = (projectKey: string, checked: boolean) => {
    setForm((current) => {
      const next = checked
        ? [...new Set([...current.selectedProjectKeys, projectKey])]
        : current.selectedProjectKeys.filter((key) => key !== projectKey);
      return { ...current, selectedProjectKeys: next };
    });
  };

  const toggleSharedSpaceId = (spaceId: SpaceId, checked: boolean) => {
    setForm((current) => {
      const next = checked
        ? [...new Set([...current.sharedSpaceIds, spaceId])]
        : current.sharedSpaceIds.filter((id) => id !== spaceId);
      return { ...current, sharedSpaceIds: next };
    });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = form.name.trim();
    if (!trimmedName) return;

    const projectScope: SpaceProjectScope =
      form.projectScopeKind === "selected"
        ? { kind: "selected", projectKeys: [...form.selectedProjectKeys] }
        : { kind: "all" };
    const appScope: SpaceAppScope =
      form.appScopeKind === "selected"
        ? { kind: "selected", extensionIds: [...form.selectedExtensionIds] }
        : { kind: "all" };
    const threadScope: SpaceThreadScope =
      form.threadScopeKind === "shared"
        ? { kind: "shared", spaceIds: [...form.sharedSpaceIds] }
        : { kind: form.threadScopeKind };
    const browserProfileId =
      form.browserProfileValue === CREATE_BROWSER_PROFILE_VALUE
        ? createDedicatedBrowserProfile(trimmedName)
        : form.browserProfileValue === DEFAULT_BROWSER_PROFILE_VALUE
          ? null
          : form.browserProfileValue;
    const homeView =
      form.homeWorkspaceMode && form.homeWorkspaceMode !== "code"
        ? ({ kind: "app", workspaceMode: form.homeWorkspaceMode } as const)
        : ({ kind: "default" } as const);

    if (isEdit) {
      updateSpace(request.spaceId, {
        name: trimmedName,
        icon: form.icon,
        ...(form.accentColor ? { accentColor: form.accentColor } : { accentColor: undefined }),
        primaryAppId: form.primaryAppId,
        enabledAddons: [...form.enabledAddons],
        projectScope,
        appScope,
        threadScope,
        browserProfileId,
        homeView,
      });
      if (request.spaceId === activeSpaceId) {
        useUiStateStore
          .getState()
          .setSidebarProjectScopeKeys(
            projectScope.kind === "selected" ? [...projectScope.projectKeys] : [],
          );
      }
      onClose();
      return;
    }

    const created = createSpace({
      name: trimmedName,
      icon: form.icon,
      ...(form.accentColor ? { accentColor: form.accentColor } : {}),
      ...(form.templateId ? { templateId: form.templateId } : {}),
      ...(form.layout ? { layout: form.layout, defaultLayout: form.layout } : {}),
      primaryAppId: form.primaryAppId,
      enabledAddons: [...form.enabledAddons],
      projectScope,
      appScope,
      threadScope,
      browserProfileId,
      homeView,
      pinnedWebApps: form.pinnedWebApps,
    });
    onClose();
    onSwitchSpace(created.id);
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex max-h-[min(85dvh,42rem)] flex-col overflow-hidden"
    >
      <DialogHeader className="shrink-0">
        <DialogTitle>{isEdit ? <T>Edit Space</T> : <T>New Space</T>}</DialogTitle>
      </DialogHeader>
      <DialogPanel className="min-h-0 flex-1 overflow-y-auto">
        {!isEdit ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              <T>Presets</T>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {SPACE_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => applyPreset(preset)}
                >
                  <SpaceIconGlyph icon={preset.icon} className="size-3" />
                  <span>{preset.name}</span>
                </Button>
              ))}
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="space-name-input" className="text-xs font-medium text-muted-foreground">
            <T>Name</T>
          </label>
          <Input
            id="space-name-input"
            size="sm"
            autoFocus
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            placeholder={gt`e.g. Design, Writing, Research`}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            <T>Icon</T>
          </span>
          <div className="flex flex-wrap gap-1">
            {SPACE_ICON_OPTIONS.map((option) => {
              const Icon = option.Icon;
              const selected = form.icon === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-label={m(option.label)}
                  onClick={() => setForm((current) => ({ ...current, icon: option.id }))}
                  className={cn(
                    "inline-flex size-7 cursor-pointer items-center justify-center rounded-md border transition-colors",
                    selected
                      ? "border-primary bg-accent text-foreground"
                      : "border-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            <T>Accent</T>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setForm((current) => ({ ...current, accentColor: null }))}
              className={cn(
                "h-6 cursor-pointer rounded-md border px-2 text-2xs transition-colors",
                form.accentColor === null
                  ? "border-primary bg-accent text-foreground"
                  : "border-border/70 text-muted-foreground hover:text-foreground",
              )}
            >
              <T>None</T>
            </button>
            {SPACE_ACCENT_SWATCHES.map((swatch) => {
              const selected = form.accentColor === swatch.value;
              return (
                <button
                  key={swatch.value}
                  type="button"
                  aria-label={m(swatch.label)}
                  onClick={() => setForm((current) => ({ ...current, accentColor: swatch.value }))}
                  className={cn(
                    "flex size-6 cursor-pointer items-center justify-center rounded-full border-2 transition-transform",
                    selected ? "scale-110 border-foreground" : "border-transparent",
                  )}
                  style={{ backgroundColor: swatch.value }}
                />
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            <T>Base app</T>
          </span>
          <Select
            value={form.primaryAppId ?? "__code__"}
            onValueChange={(value) => {
              if (!value) return;
              if (value === "__code__") {
                setForm((current) => ({
                  ...current,
                  primaryAppId: null,
                  enabledAddons: [],
                  homeWorkspaceMode: "code",
                }));
                return;
              }
              const option = appOptions.find((item) => item.extensionId === value);
              const baseExt = installed.find((entry) => entry.manifest.id === value);
              const matchingAddons = baseExt
                ? installed
                    .filter(
                      (entry) =>
                        entry.enabled &&
                        isExtensionAddonCompatible(entry.manifest, baseExt.manifest),
                    )
                    .map((entry) => entry.manifest.id)
                : [];
              setForm((current) => ({
                ...current,
                primaryAppId: value,
                homeWorkspaceMode: option?.workspaceMode ?? "code",
                enabledAddons: current.enabledAddons.filter((id) => matchingAddons.includes(id)),
              }));
            }}
          >
            <SelectTrigger size="sm">
              <SelectValue>
                {form.primaryAppId
                  ? (appOptions.find((opt) => opt.extensionId === form.primaryAppId)?.label ??
                    form.primaryAppId)
                  : gt`Build / Chat`}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup>
              <SelectItem value="__code__">{gt`Build / Chat`}</SelectItem>
              {appOptions.map((option) => (
                <SelectItem key={option.extensionId} value={option.extensionId}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
          {compatibleAddons.length > 0 ? (
            <div className="mt-1 flex flex-col gap-1.5 rounded-lg border border-border/70 bg-muted/20 p-2.5">
              <span className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                <T>Add-ons</T>
              </span>
              {compatibleAddons.map((addon) => (
                <label
                  key={addon.manifest.id}
                  className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
                >
                  <Checkbox
                    checked={form.enabledAddons.includes(addon.manifest.id)}
                    onCheckedChange={(checked) =>
                      toggleAddonId(addon.manifest.id, Boolean(checked))
                    }
                  />
                  <span className="truncate font-medium">{addon.manifest.name}</span>
                  <span className="truncate text-2xs text-muted-foreground">
                    {addon.manifest.description}
                  </span>
                </label>
              ))}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          aria-expanded={advancedOpen}
          className="flex cursor-pointer items-center gap-1.5 self-start rounded-md py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {advancedOpen ? (
            <ChevronDownIcon className="size-3.5" />
          ) : (
            <ChevronRightIcon className="size-3.5" />
          )}
          <span>
            <T>Advanced</T>
          </span>
        </button>

        {advancedOpen ? (
          <div className="flex flex-col gap-3 rounded-lg border border-border/70 bg-muted/20 p-3">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  <T>Projects</T>
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant={form.projectScopeKind === "all" ? "secondary" : "ghost"}
                    onClick={() => setForm((current) => ({ ...current, projectScopeKind: "all" }))}
                  >
                    <T>All</T>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={form.projectScopeKind === "selected" ? "secondary" : "ghost"}
                    onClick={() =>
                      setForm((current) => ({ ...current, projectScopeKind: "selected" }))
                    }
                  >
                    <T>Selected</T>
                  </Button>
                </div>
              </div>
              {form.projectScopeKind === "selected" && activeProjects.length > 0 ? (
                <div className="flex max-h-32 flex-col gap-1.5 overflow-y-auto rounded-lg border border-border/70 p-2">
                  {activeProjects.map((project) => {
                    const projectKey = `${project.environmentId}:${project.id}`;
                    return (
                      <label
                        key={projectKey}
                        className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
                      >
                        <Checkbox
                          checked={form.selectedProjectKeys.includes(projectKey)}
                          onCheckedChange={(checked) =>
                            toggleProjectKey(projectKey, Boolean(checked))
                          }
                        />
                        <span className="truncate">{project.title}</span>
                      </label>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  <T>Chats</T>
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant={form.threadScopeKind === "all" ? "secondary" : "ghost"}
                    onClick={() => setForm((current) => ({ ...current, threadScopeKind: "all" }))}
                  >
                    <T>All</T>
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={form.threadScopeKind === "by-space" ? "secondary" : "ghost"}
                    onClick={() =>
                      setForm((current) => ({ ...current, threadScopeKind: "by-space" }))
                    }
                  >
                    <T>This Space</T>
                  </Button>
                  {otherSpaces.length > 0 ? (
                    <Button
                      type="button"
                      size="xs"
                      variant={form.threadScopeKind === "shared" ? "secondary" : "ghost"}
                      onClick={() =>
                        setForm((current) => ({ ...current, threadScopeKind: "shared" }))
                      }
                    >
                      <T>Shared</T>
                    </Button>
                  ) : null}
                </div>
              </div>
              {form.threadScopeKind === "shared" && otherSpaces.length > 0 ? (
                <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 p-2">
                  {otherSpaces.map((space) => (
                    <label
                      key={space.id}
                      className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
                    >
                      <Checkbox
                        checked={form.sharedSpaceIds.includes(space.id)}
                        onCheckedChange={(checked) =>
                          toggleSharedSpaceId(space.id, Boolean(checked))
                        }
                      />
                      <span className="truncate">{space.name}</span>
                    </label>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                <T>Browser profile</T>
              </span>
              <Select
                value={form.browserProfileValue}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    setForm((current) => ({ ...current, browserProfileValue: value }));
                  }
                }}
              >
                <SelectTrigger size="sm">
                  <SelectValue>
                    {form.browserProfileValue === DEFAULT_BROWSER_PROFILE_VALUE
                      ? gt`Default (inherit)`
                      : form.browserProfileValue === CREATE_BROWSER_PROFILE_VALUE
                        ? gt`Create separate profile`
                        : (browserProfiles.find((p) => p.id === form.browserProfileValue)?.name ??
                          form.browserProfileValue)}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value={DEFAULT_BROWSER_PROFILE_VALUE}>
                    <T>Default (inherit)</T>
                  </SelectItem>
                  {browserProfiles.map((profile) => (
                    <SelectItem key={profile.id} value={profile.id}>
                      {profile.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={CREATE_BROWSER_PROFILE_VALUE}>
                    <T>Create separate profile</T>
                  </SelectItem>
                </SelectPopup>
              </Select>
            </div>

            {appOptions.length > 0 ? (
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    <T>Apps</T>
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="xs"
                      variant={form.appScopeKind === "all" ? "secondary" : "ghost"}
                      onClick={() => setForm((current) => ({ ...current, appScopeKind: "all" }))}
                    >
                      <T>All</T>
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={form.appScopeKind === "selected" ? "secondary" : "ghost"}
                      onClick={() =>
                        setForm((current) => ({ ...current, appScopeKind: "selected" }))
                      }
                    >
                      <T>Selected</T>
                    </Button>
                  </div>
                </div>
                {form.appScopeKind === "selected" ? (
                  <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 p-2.5">
                    {appOptions.map((option) => (
                      <label
                        key={option.extensionId}
                        className="flex cursor-pointer items-center gap-2 text-xs text-foreground"
                      >
                        <Checkbox
                          checked={form.selectedExtensionIds.includes(option.extensionId)}
                          onCheckedChange={(checked) =>
                            toggleExtensionId(option.extensionId, Boolean(checked))
                          }
                        />
                        <span className="truncate">{option.label}</span>
                      </label>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {appOptions.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">
                  <T>Default start view</T>
                </span>
                <Select
                  value={form.homeWorkspaceMode}
                  onValueChange={(value) => {
                    if (typeof value === "string") {
                      setForm((current) => ({ ...current, homeWorkspaceMode: value }));
                    }
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>
                      {form.homeWorkspaceMode === "code"
                        ? gt`Home`
                        : (appOptions.find(
                            (option) => option.workspaceMode === form.homeWorkspaceMode,
                          )?.label ?? form.homeWorkspaceMode)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="code">
                      <T>Home</T>
                    </SelectItem>
                    {appOptions.map((option) => (
                      <SelectItem key={option.workspaceMode} value={option.workspaceMode}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogPanel>
      <DialogFooter className="shrink-0">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" size="sm" disabled={form.name.trim().length === 0}>
          {isEdit ? <T>Save</T> : <T>Create Space</T>}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function SidebarSpaceSwitcher() {
  const gt = useGT();
  const router = useRouter();
  const navigateToMainApp = useNavigateToMainApp();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const spaces = useSpacesStore((state) => state.spaces);
  const activeSpaceId = useSpacesStore((state) => state.activeSpaceId);
  const threadSpaceByKey = useSpacesStore((state) => state.threadSpaceByKey);
  const dialogRequest = useSpaceDialogStore((state) => state.request);
  const threads = useVisibleThreadShells();
  const workspaceModeSlots = useExtensionSlotEntries("workspace-mode");
  const { installed } = useExtensionsRegistryState();
  const [contextMenu, setContextMenu] = useState<{
    readonly spaceId: SpaceId;
    readonly anchor: HTMLElement;
  } | null>(null);
  const [swipedSpaceBanner, setSwipedSpaceBanner] = useState<string | null>(null);
  const switcherRef = useRef<HTMLDivElement | null>(null);
  const swipeTimerRef = useRef<number | null>(null);
  const lastSwipeAtRef = useRef(0);
  const swipeAccumRef = useRef(0);

  const isMac = isMacPlatform(navigator.platform);

  const seenExtensionIds = new Set<string>();
  const appOptions: WorkspaceAppOption[] = [];
  for (const slot of workspaceModeSlots) {
    if (seenExtensionIds.has(slot.extensionId)) continue;
    seenExtensionIds.add(slot.extensionId);
    const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
    if (ext?.manifest.role === "addon") continue;
    appOptions.push({
      extensionId: slot.extensionId,
      workspaceMode: slot.id,
      label: slot.label ?? ext?.manifest.name ?? slot.id,
      ...(ext?.manifest.category ? { category: ext.manifest.category } : {}),
    });
  }

  const handleSwitchSpace = (spaceId: SpaceId) => {
    switchSpace(spaceId, {
      navigate: (options) => router.navigate(options),
      setWorkspaceMode,
    });
  };

  const hasMultipleSpaces = spaces.length >= 2;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Subscribes to horizontal trackpad wheel events on the sidebar container to cycle Spaces.
  useEffect(() => {
    if (!hasMultipleSpaces) return;
    const sidebarEl = switcherRef.current?.closest("[data-app-sidebar]");
    if (!(sidebarEl instanceof HTMLElement)) return;
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 1.4 || Math.abs(event.deltaX) < 12) {
        swipeAccumRef.current = 0;
        return;
      }
      if (canScrollHorizontally(event.target, event.deltaX)) return;
      const now = Date.now();
      if (now - lastSwipeAtRef.current < 450) return;
      swipeAccumRef.current += event.deltaX;
      if (Math.abs(swipeAccumRef.current) < 55) return;
      const direction = swipeAccumRef.current > 0 ? 1 : -1;
      swipeAccumRef.current = 0;
      lastSwipeAtRef.current = now;
      const { spaces: currentSpaces, activeSpaceId: currentActiveSpaceId } =
        useSpacesStore.getState();
      if (currentSpaces.length < 2) return;
      const currentIndex = currentSpaces.findIndex((space) => space.id === currentActiveSpaceId);
      const baseIndex = currentIndex === -1 ? 0 : currentIndex;
      const nextIndex = (baseIndex + direction + currentSpaces.length) % currentSpaces.length;
      const nextSpace = currentSpaces[nextIndex];
      if (!nextSpace || nextSpace.id === currentActiveSpaceId) return;
      switchSpace(nextSpace.id, {
        navigate: (options) => router.navigate(options),
        setWorkspaceMode,
      });
      setSwipedSpaceBanner(nextSpace.name);
      if (swipeTimerRef.current !== null) window.clearTimeout(swipeTimerRef.current);
      swipeTimerRef.current = window.setTimeout(() => {
        setSwipedSpaceBanner(null);
        swipeTimerRef.current = null;
      }, 900);
    };
    sidebarEl.addEventListener("wheel", handleWheel, { passive: true });
    return () => {
      sidebarEl.removeEventListener("wheel", handleWheel);
      if (swipeTimerRef.current !== null) {
        window.clearTimeout(swipeTimerRef.current);
        swipeTimerRef.current = null;
      }
    };
  }, [hasMultipleSpaces, router]);

  const handleBubbleContextMenu = (spaceId: SpaceId, event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setContextMenu({ spaceId, anchor: event.currentTarget });
  };

  const handleDeleteSpace = (spaceId: SpaceId) => {
    if (spaceId === DEFAULT_SPACE_ID) return;
    const targetSpace = spaces.find((space) => space.id === spaceId);
    const dedicatedProfileId = targetSpace?.browserProfileId?.startsWith("space-")
      ? targetSpace.browserProfileId
      : null;
    const wasActive = activeSpaceId === spaceId;
    deleteSpace(spaceId);
    if (dedicatedProfileId) {
      const stillReferenced = useSpacesStore
        .getState()
        .spaces.some((space) => space.browserProfileId === dedicatedProfileId);
      if (!stillReferenced) {
        const existingProfiles = resolveBrowserProfiles(getClientSettings().browserProfiles);
        const nextProfiles = existingProfiles.filter(
          (profile) => profile.id !== dedicatedProfileId,
        );
        if (nextProfiles.length !== existingProfiles.length) {
          void persistClientSettingsPatch({ browserProfiles: nextProfiles });
        }
      }
    }
    const orphanedPreviewTabIds = deleteSpaceTabs(spaceId);
    closeWorkspaceBrowserPreviewTabs(orphanedPreviewTabIds);
    if (wasActive) {
      handleSwitchSpace(DEFAULT_SPACE_ID);
    }
  };

  const handleDuplicateSpace = (spaceId: SpaceId) => {
    const duplicated = duplicateSpace(spaceId);
    if (duplicated) {
      handleSwitchSpace(duplicated.id);
    }
  };

  const contextSpace = contextMenu
    ? (spaces.find((space) => space.id === contextMenu.spaceId) ?? null)
    : null;

  return (
    <>
      <div
        ref={switcherRef}
        data-slot="sidebar-space-switcher"
        className="relative flex h-9 shrink-0 items-center justify-between gap-2 border-t border-sidebar-border/50 px-2.5 [-webkit-app-region:no-drag]"
      >
        {swipedSpaceBanner ? (
          <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 rounded-md border border-border/70 bg-popover px-2 py-0.5 text-2xs font-medium text-popover-foreground shadow-sm">
            {swipedSpaceBanner}
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 items-center justify-start gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {spaces.map((space, index) => {
            const isActive = space.id === activeSpaceId;
            const status = !isActive
              ? summarizeSpaceStatus(threads, space, threadSpaceByKey)
              : null;
            const shortcutHint =
              index < 9 ? (isMac ? `⌃${index + 1}` : `Alt+${index + 1}`) : undefined;
            const baseLabel = shortcutHint ? `${space.name} (${shortcutHint})` : space.name;
            const tooltipLabel = status?.summaryText
              ? `${baseLabel} · ${status.summaryText}`
              : baseLabel;

            return (
              <SharedTooltipTrigger
                key={space.id}
                label={tooltipLabel}
                side="top"
                render={
                  <button
                    type="button"
                    aria-label={space.name}
                    aria-pressed={isActive}
                    onClick={() => handleSwitchSpace(space.id)}
                    onDoubleClick={() => openEditSpaceDialog(space.id)}
                    onContextMenu={(event) => handleBubbleContextMenu(space.id, event)}
                    className={cn(
                      "group/space-dot relative inline-flex h-6 shrink-0 cursor-pointer items-center justify-center rounded-full transition-all",
                      isActive
                        ? "gap-1.5 bg-accent/80 px-2 text-2xs font-medium text-sidebar-foreground ring-1 ring-inset ring-sidebar-border/60"
                        : "px-1.5 hover:bg-accent/50",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "block shrink-0 rounded-full transition-all",
                        isActive
                          ? "size-2 bg-sidebar-foreground"
                          : "size-2 bg-sidebar-muted-foreground/45 group-hover/space-dot:bg-sidebar-foreground/80",
                      )}
                      style={
                        space.accentColor
                          ? {
                              backgroundColor: space.accentColor,
                              opacity: isActive ? 1 : 0.65,
                            }
                          : undefined
                      }
                    />
                    {isActive ? (
                      <span className="max-w-24 truncate leading-none">{space.name}</span>
                    ) : null}
                    {status?.dotClass ? (
                      <span
                        aria-hidden
                        className={cn(
                          "absolute top-1 right-0.5 size-1.5 rounded-full ring-1 ring-sidebar",
                          status.dotClass,
                        )}
                      />
                    ) : null}
                  </button>
                }
              />
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <div className="flex items-center empty:hidden [&_button]:size-7!">
            <SidebarUpdatePill />
          </div>

          <SharedTooltipTrigger
            label={gt`New Space`}
            side="top"
            render={
              <button
                type="button"
                aria-label={gt`New Space`}
                onClick={openNewSpaceDialog}
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground/80 transition-colors hover:bg-accent/60 hover:text-sidebar-foreground"
              >
                <PlusIcon className="size-3.5" />
              </button>
            }
          />

          {isOnUtilityPage ? (
            <SharedTooltipTrigger
              label={gt`Back`}
              side="top"
              render={
                <button
                  type="button"
                  aria-label={gt`Back`}
                  onClick={() => void navigateToMainApp()}
                  className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground transition-colors hover:bg-accent/60 hover:text-sidebar-foreground"
                >
                  <ArrowLeftIcon className="size-3.5" />
                </button>
              }
            />
          ) : (
            <Menu>
              <SharedTooltipTrigger
                label={gt`Settings & menu`}
                side="top"
                render={
                  <MenuTrigger
                    render={
                      <button
                        type="button"
                        aria-label={gt`Settings & menu`}
                        className="relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground/80 transition-colors hover:bg-accent/60 hover:text-sidebar-foreground"
                      >
                        <SettingsIcon className="size-3.5" />
                        {hasMcpFailures ? (
                          <span
                            aria-hidden
                            className="absolute top-1 right-1 size-1.5 rounded-full bg-warning ring-2 ring-sidebar"
                          />
                        ) : null}
                      </button>
                    }
                  />
                }
              />
              <MenuPopup side="top" align="end">
                <MenuItem onClick={() => void router.navigate({ to: "/settings" })}>
                  <SettingsIcon />
                  <span>
                    <T>Settings</T>
                  </span>
                </MenuItem>
                <MenuItem onClick={() => openCustomizeSpaceDialog(activeSpaceId)}>
                  <SlidersHorizontalIcon />
                  <span>
                    <T>Customize Space</T>
                  </span>
                </MenuItem>
                <MenuItem onClick={() => void router.navigate({ to: "/discover" })}>
                  <CompassIcon />
                  <span>
                    <T>Discover</T>
                  </span>
                </MenuItem>
                {!hiddenEntries.includes("usage") ? (
                  <MenuItem onClick={() => void router.navigate({ to: "/usage" })}>
                    <ChartNoAxesColumnIcon />
                    <span>
                      <T>Usage</T>
                    </span>
                  </MenuItem>
                ) : null}
                {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
                  <MenuItem
                    onClick={() =>
                      void router.navigate({
                        to: "/pull-requests",
                        search: readPullRequestListPreferences(),
                      })
                    }
                  >
                    <PullRequestGlyph.pullRequest />
                    <span>
                      <T>Pull requests</T>
                    </span>
                  </MenuItem>
                ) : null}
                {issuesSupported && !hiddenEntries.includes("issues") ? (
                  <MenuItem
                    onClick={() =>
                      void router.navigate({
                        to: "/issues",
                        search: readIssueListPreferences(),
                      })
                    }
                  >
                    <IssueGlyph.issue />
                    <span>
                      <T>Issues</T>
                    </span>
                  </MenuItem>
                ) : null}
              </MenuPopup>
            </Menu>
          )}
        </div>
      </div>

      <Menu
        open={contextMenu !== null && contextSpace !== null}
        onOpenChange={(open) => {
          if (!open) setContextMenu(null);
        }}
      >
        <MenuPopup anchor={contextMenu?.anchor ?? null} side="top" align="start">
          {contextSpace ? (
            <>
              <MenuItem
                onClick={() => {
                  const id = contextSpace.id;
                  setContextMenu(null);
                  openCustomizeSpaceDialog(id);
                }}
              >
                <SlidersHorizontalIcon />
                <span>
                  <T>Customize layout &amp; widgets</T>
                </span>
              </MenuItem>
              <MenuItem
                onClick={() => {
                  const id = contextSpace.id;
                  setContextMenu(null);
                  openEditSpaceDialog(id);
                }}
              >
                <PencilIcon />
                <span>
                  <T>Edit Space</T>
                </span>
              </MenuItem>
              <MenuItem
                onClick={() => {
                  const id = contextSpace.id;
                  setContextMenu(null);
                  handleDuplicateSpace(id);
                }}
              >
                <CopyIcon />
                <span>
                  <T>Duplicate</T>
                </span>
              </MenuItem>
              {contextSpace.id !== DEFAULT_SPACE_ID ? (
                <>
                  <MenuSeparator />
                  <MenuItem
                    variant="destructive"
                    onClick={() => {
                      const id = contextSpace.id;
                      setContextMenu(null);
                      handleDeleteSpace(id);
                    }}
                  >
                    <Trash2Icon />
                    <span>
                      <T>
                        Delete <Var>{contextSpace.name}</Var>
                      </T>
                    </span>
                  </MenuItem>
                </>
              ) : null}
            </>
          ) : null}
        </MenuPopup>
      </Menu>

      <Dialog
        open={dialogRequest !== null}
        onOpenChange={(open) => {
          if (!open) closeSpaceDialog();
        }}
      >
        <DialogPopup>
          {dialogRequest ? (
            <SpaceEditorDialogBody
              key={dialogRequest.mode === "edit" ? `edit:${dialogRequest.spaceId}` : "create"}
              request={dialogRequest}
              spaces={spaces}
              activeSpaceId={activeSpaceId}
              appOptions={appOptions}
              onClose={closeSpaceDialog}
              onSwitchSpace={handleSwitchSpace}
            />
          ) : null}
        </DialogPopup>
      </Dialog>
    </>
  );
}
