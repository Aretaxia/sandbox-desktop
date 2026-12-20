import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { resolveBrowserProfiles, type BrowserProfile } from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import {
  BookOpenIcon,
  BriefcaseIcon,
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
  Trash2Icon,
} from "lucide-react";
import { type FormEvent, type MouseEvent, useEffect, useRef, useState } from "react";

import { useExtensionSlotEntries } from "../../extensions/ExtensionSlot";
import { setWorkspaceMode, useExtensionsRegistryState } from "../../extensions/extensionRuntime";
import { getClientSettings, persistClientSettingsPatch } from "../../hooks/useSettings";
import { cn, isMacPlatform } from "../../lib/utils";
import {
  closeSpaceDialog,
  createSpace,
  DEFAULT_SPACE_ID,
  deleteSpace,
  duplicateSpace,
  isThreadVisibleInSpace,
  openEditSpaceDialog,
  openNewSpaceDialog,
  updateSpace,
  useSpaceDialogStore,
  useSpacesStore,
  type Space,
  type SpaceAppScope,
  type SpaceDialogRequest,
  type SpaceId,
  type SpaceProjectScope,
  type SpaceThreadScope,
} from "../../spacesStore";
import { useVisibleThreadShells } from "../../state/entities";
import { deleteSpaceTabs, switchSpace } from "../../workspaceTabsStore";
import { closeWorkspaceBrowserPreviewTabs } from "../WorkspaceBrowserTabView";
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
import { Menu, MenuItem, MenuPopup, MenuSeparator } from "../ui/menu";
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

interface SpacePreset {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly accentColor?: string;
  readonly matchCategory?: string;
}

const SPACE_PRESETS: ReadonlyArray<SpacePreset> = [
  {
    id: "design",
    name: "Design",
    icon: "palette",
    accentColor: "#8b5cf6",
    matchCategory: "design",
  },
  { id: "writing", name: "Writing", icon: "pen", accentColor: "#f59e0b", matchCategory: "writing" },
  { id: "learning", name: "Learning", icon: "book", accentColor: "#10b981" },
  { id: "blank", name: "Blank", icon: "layers" },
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

interface SpaceFormState {
  readonly name: string;
  readonly icon: string;
  readonly accentColor: string | null;
  readonly dataMode: "standalone" | "carry-over";
  readonly sourceSpaceId: SpaceId;
  readonly carryProjects: boolean;
  readonly carryApps: boolean;
  readonly carryChats: boolean;
  readonly carryBrowserProfile: boolean;
  readonly createSeparateBrowserProfile: boolean;
  readonly appScopeKind: "all" | "selected";
  readonly selectedExtensionIds: readonly string[];
  readonly homeWorkspaceMode: string;
}

function buildInitialFormState(
  request: NonNullable<SpaceDialogRequest>,
  spaces: readonly Space[],
  activeSpaceId: SpaceId,
): SpaceFormState {
  if (request.mode === "edit") {
    const target = spaces.find((space) => space.id === request.spaceId);
    if (target) {
      return {
        name: target.name,
        icon: target.icon,
        accentColor: target.accentColor ?? null,
        dataMode: target.threadScope.kind === "shared" ? "carry-over" : "standalone",
        sourceSpaceId:
          target.threadScope.kind === "shared"
            ? (target.threadScope.spaceIds[0] ?? DEFAULT_SPACE_ID)
            : DEFAULT_SPACE_ID,
        carryProjects: target.projectScope.kind === "all",
        carryApps: target.appScope.kind === "all",
        carryChats: target.threadScope.kind === "shared",
        carryBrowserProfile: target.browserProfileId !== null,
        createSeparateBrowserProfile: false,
        appScopeKind: target.appScope.kind,
        selectedExtensionIds:
          target.appScope.kind === "selected" ? [...target.appScope.extensionIds] : [],
        homeWorkspaceMode: target.homeView.kind === "app" ? target.homeView.workspaceMode : "code",
      };
    }
  }

  return {
    name: "",
    icon: "layers",
    accentColor: null,
    dataMode: "standalone",
    sourceSpaceId: activeSpaceId,
    carryProjects: true,
    carryApps: true,
    carryChats: false,
    carryBrowserProfile: true,
    createSeparateBrowserProfile: false,
    appScopeKind: "all",
    selectedExtensionIds: [],
    homeWorkspaceMode: "code",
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
  const [form, setForm] = useState<SpaceFormState>(() =>
    buildInitialFormState(request, spaces, activeSpaceId),
  );

  const applyPreset = (preset: SpacePreset) => {
    const matchingExtensionIds = preset.matchCategory
      ? appOptions
          .filter(
            (option) =>
              option.category === preset.matchCategory ||
              option.extensionId.includes(preset.matchCategory!),
          )
          .map((option) => option.extensionId)
      : [];
    setForm((current) => ({
      ...current,
      name: preset.id === "blank" ? "" : preset.name,
      icon: preset.icon,
      accentColor: preset.accentColor ?? null,
      appScopeKind: matchingExtensionIds.length > 0 ? "selected" : "all",
      selectedExtensionIds: matchingExtensionIds,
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

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = form.name.trim();
    if (!trimmedName) return;

    const customAppScope: SpaceAppScope =
      form.appScopeKind === "selected"
        ? { kind: "selected", extensionIds: form.selectedExtensionIds }
        : { kind: "all" };

    const resolvedHomeView =
      form.homeWorkspaceMode && form.homeWorkspaceMode !== "code"
        ? ({ kind: "app", workspaceMode: form.homeWorkspaceMode } as const)
        : ({ kind: "default" } as const);

    if (isEdit) {
      updateSpace(request.spaceId, {
        name: trimmedName,
        icon: form.icon,
        ...(form.accentColor ? { accentColor: form.accentColor } : { accentColor: undefined }),
        appScope: customAppScope,
        homeView: resolvedHomeView,
      });
      onClose();
      return;
    }

    const sourceSpace = spaces.find((space) => space.id === form.sourceSpaceId) ?? spaces[0];
    let projectScope: SpaceProjectScope = { kind: "selected", projectKeys: [] };
    let appScope: SpaceAppScope = customAppScope;
    let threadScope: SpaceThreadScope = { kind: "by-space" };
    let browserProfileId: string | null = null;

    if (form.dataMode === "carry-over" && sourceSpace) {
      if (form.carryProjects) {
        projectScope =
          sourceSpace.projectScope.kind === "selected"
            ? { kind: "selected", projectKeys: [...sourceSpace.projectScope.projectKeys] }
            : { kind: "all" };
      }
      if (form.carryApps) {
        appScope =
          sourceSpace.appScope.kind === "selected"
            ? { kind: "selected", extensionIds: [...sourceSpace.appScope.extensionIds] }
            : { kind: "all" };
      }
      if (form.carryChats) {
        threadScope = { kind: "shared", spaceIds: [sourceSpace.id] };
      }
      if (form.carryBrowserProfile) {
        browserProfileId = sourceSpace.browserProfileId;
      }
    } else if (form.createSeparateBrowserProfile) {
      browserProfileId = createDedicatedBrowserProfile(trimmedName);
    }

    const created = createSpace({
      name: trimmedName,
      icon: form.icon,
      ...(form.accentColor ? { accentColor: form.accentColor } : {}),
      projectScope,
      appScope,
      threadScope,
      browserProfileId,
      homeView: resolvedHomeView,
    });
    onClose();
    onSwitchSpace(created.id);
  };

  return (
    <form onSubmit={handleSubmit}>
      <DialogHeader>
        <DialogTitle>{isEdit ? <T>Edit Space</T> : <T>New Space</T>}</DialogTitle>
      </DialogHeader>
      <DialogPanel>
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

        {!isEdit ? (
          <div className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-muted/25 p-3">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant={form.dataMode === "standalone" ? "default" : "outline"}
                onClick={() => setForm((current) => ({ ...current, dataMode: "standalone" }))}
              >
                <T>Standalone (fresh)</T>
              </Button>
              <Button
                type="button"
                size="xs"
                variant={form.dataMode === "carry-over" ? "default" : "outline"}
                onClick={() => setForm((current) => ({ ...current, dataMode: "carry-over" }))}
              >
                <T>Carry over from Space</T>
              </Button>
            </div>

            {form.dataMode === "standalone" ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <Checkbox
                  checked={form.createSeparateBrowserProfile}
                  onCheckedChange={(checked) =>
                    setForm((current) => ({
                      ...current,
                      createSeparateBrowserProfile: Boolean(checked),
                    }))
                  }
                />
                <span>
                  <T>Create a separate browser profile</T>
                </span>
              </label>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-xs text-muted-foreground">
                    <T>From</T>
                  </span>
                  <div className="min-w-0 flex-1">
                    <Select
                      value={form.sourceSpaceId}
                      onValueChange={(value) => {
                        if (typeof value === "string") {
                          setForm((current) => ({ ...current, sourceSpaceId: value }));
                        }
                      }}
                    >
                      <SelectTrigger size="compact">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {spaces.map((space) => (
                          <SelectItem key={space.id} value={space.id}>
                            {space.name}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={form.carryProjects}
                      onCheckedChange={(checked) =>
                        setForm((current) => ({ ...current, carryProjects: Boolean(checked) }))
                      }
                    />
                    <span>
                      <T>Projects</T>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={form.carryApps}
                      onCheckedChange={(checked) =>
                        setForm((current) => ({ ...current, carryApps: Boolean(checked) }))
                      }
                    />
                    <span>
                      <T>Apps</T>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={form.carryChats}
                      onCheckedChange={(checked) =>
                        setForm((current) => ({ ...current, carryChats: Boolean(checked) }))
                      }
                    />
                    <span>
                      <T>Chats</T>
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={form.carryBrowserProfile}
                      onCheckedChange={(checked) =>
                        setForm((current) => ({
                          ...current,
                          carryBrowserProfile: Boolean(checked),
                        }))
                      }
                    />
                    <span>
                      <T>Browser profile</T>
                    </span>
                  </label>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {appOptions.length > 0 && (isEdit || form.dataMode === "standalone" || !form.carryApps) ? (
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
                  onClick={() => setForm((current) => ({ ...current, appScopeKind: "selected" }))}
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
                    : (appOptions.find((option) => option.workspaceMode === form.homeWorkspaceMode)
                        ?.label ?? form.homeWorkspaceMode)}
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
      </DialogPanel>
      <DialogFooter>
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Subscribes to horizontal trackpad wheel events on the sidebar container to cycle Spaces.
  useEffect(() => {
    if (spaces.length < 2) return;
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
      const currentIndex = spaces.findIndex((space) => space.id === activeSpaceId);
      const baseIndex = currentIndex === -1 ? 0 : currentIndex;
      const nextIndex = (baseIndex + direction + spaces.length) % spaces.length;
      const nextSpace = spaces[nextIndex];
      if (!nextSpace || nextSpace.id === activeSpaceId) return;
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
  }, [activeSpaceId, router, spaces]);

  const handleBubbleContextMenu = (spaceId: SpaceId, event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setContextMenu({ spaceId, anchor: event.currentTarget });
  };

  const handleDeleteSpace = (spaceId: SpaceId) => {
    if (spaceId === DEFAULT_SPACE_ID) return;
    const wasActive = activeSpaceId === spaceId;
    deleteSpace(spaceId);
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
      {spaces.length >= 2 ? (
        <div
          ref={switcherRef}
          data-slot="sidebar-space-switcher"
          className="relative flex shrink-0 items-center gap-1 overflow-x-auto border-t border-sidebar-border/60 px-2 py-1.5 [-webkit-app-region:no-drag] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {swipedSpaceBanner ? (
            <div className="pointer-events-none absolute bottom-full left-2 z-20 mb-1.5 rounded-md border border-border/70 bg-popover px-2 py-0.5 text-2xs font-medium text-popover-foreground shadow-sm">
              {swipedSpaceBanner}
            </div>
          ) : null}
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
                      "relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors",
                      isActive
                        ? "bg-accent text-accent-foreground ring-2 ring-primary/70"
                        : "text-sidebar-muted-foreground hover:bg-accent/60 hover:text-sidebar-foreground",
                    )}
                    style={
                      isActive && space.accentColor
                        ? { boxShadow: `0 0 0 2px ${space.accentColor}` }
                        : undefined
                    }
                  >
                    <SpaceIconGlyph icon={space.icon} className="size-3.5" />
                    {status?.dotClass ? (
                      <span
                        aria-hidden
                        className={cn(
                          "absolute top-0.5 right-0.5 size-1.5 rounded-full",
                          status.dotClass,
                        )}
                      />
                    ) : null}
                  </button>
                }
              />
            );
          })}
          <SharedTooltipTrigger
            label={gt`New Space`}
            side="top"
            render={
              <button
                type="button"
                aria-label={gt`New Space`}
                onClick={openNewSpaceDialog}
                className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-sidebar-muted-foreground transition-colors hover:bg-accent/60 hover:text-sidebar-foreground"
              >
                <PlusIcon className="size-3.5" />
              </button>
            }
          />
        </div>
      ) : null}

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
