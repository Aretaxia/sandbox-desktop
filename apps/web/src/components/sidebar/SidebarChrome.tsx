import {
  AppWindowIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  CompassIcon,
  ExternalLinkIcon,
  HomeIcon,
  LayersIcon,
  MessageSquarePlusIcon,
  NotebookPenIcon,
  PaletteIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
} from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { T, useGT, Var } from "gt-react";
import { memo, startTransition } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { openCommandPalette } from "../../commandPaletteBus";
import { openBrowserTab } from "../../workspaceTabsStore";

import { useExtensionSlotEntries } from "../../extensions/ExtensionSlot";
import {
  openStandaloneAppWindow,
  setWorkspaceMode,
  useExtensionsRegistryState,
  useWorkspaceMode,
} from "../../extensions/extensionRuntime";
import { useStandaloneAppTarget } from "../../extensions/standaloneApp";
import { useStartGeneralChat } from "../../hooks/useStartGeneralChat";
import {
  filterWorkspaceModeSlotsForSpace,
  getActiveSpace,
  openNewSpaceDialog,
  useSpacesStore,
} from "../../spacesStore";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
import { hasMcpFailuresAtom } from "../../state/presentation";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { cn, isMacPlatform } from "../../lib/utils";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { T3Wordmark } from "../T3Wordmark";
import {
  resolveEnvironmentIdentificationPillLabel,
  resolveSidebarStageBackdropVariant,
  SidebarStageBackdrop,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebarMobile,
} from "../ui/sidebar";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
import { SidebarThreadUndoNotice } from "./SidebarThreadUndoNotice";
import { SidebarHostPressureWarning } from "./SidebarHostPressureWarning";
import { SidebarProviderUpdatePill } from "./SidebarProviderUpdatePill";
import { SidebarUpdateArchitectureWarning, SidebarUpdatePill } from "./SidebarUpdatePill";
import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";
import { observeResize } from "~/lib/observeResize";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const SidebarChromeHeader = memo(function SidebarChromeHeader({
  isElectron,
}: {
  isElectron: boolean;
}) {
  const stageLabel = useEnvironmentStageLabel();
  const environmentIdentificationMode = useEnvironmentIdentificationMode();
  const gt = useGT();
  const navigate = useNavigate();
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    environmentIdentificationMode,
  );
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  const { isMobile, setOpenMobile } = useSidebarMobile();

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  const handleHomeClick = () => {
    closeMobileSidebar();
    startTransition(() => {
      setWorkspaceMode("code");
      void navigate({ to: "/" });
    });
  };

  return (
    <div className="flex shrink-0 flex-col">
      <div
        className={cn(
          "relative flex h-[var(--workspace-topbar-height)] shrink-0 flex-row items-center gap-2 pr-3",
          isElectron && "drag-region",
        )}
      >
        {backdropVariant ? <SidebarStageBackdrop variant={backdropVariant} /> : null}
        <div className="relative top-[calc(var(--workspace-controls-top)-env(safe-area-inset-top))] z-10 ml-[calc(var(--workspace-controls-left)-env(safe-area-inset-left))] flex shrink-0 items-center md:hidden">
          <SidebarTrigger
            variant={backdropVariant ? "media-navigation" : "ghost"}
            className="relative top-auto translate-y-0"
            aria-label={gt`Toggle main sidebar`}
          />
        </div>
        <div className="relative z-10 flex h-8 min-w-0 flex-1 flex-wrap content-start items-center gap-x-2 overflow-hidden py-0.5">
          <div className="flex shrink-0 items-center gap-1">
            <SidebarBrand onBackdrop={backdropVariant !== null} onClick={handleHomeClick} />
            {isElectron ? (
              <div className="hidden items-center md:flex">
                <HistoryNavigationButton direction="back" onBackdrop={backdropVariant !== null} />
                <HistoryNavigationButton
                  direction="forward"
                  onBackdrop={backdropVariant !== null}
                />
              </div>
            ) : null}
          </div>
          {pillLabel ? (
            <div className="ml-1 flex h-7 items-center">
              <Badge data-environment-identification="pill" size="sm" variant="secondary">
                {pillLabel}
              </Badge>
            </div>
          ) : null}
        </div>
      </div>
      <SidebarSandboxNav />
    </div>
  );
});

export function SidebarBrandWidthProbe({
  isElectron,
  onWidthChange,
}: {
  isElectron: boolean;
  onWidthChange: (width: number) => void;
}) {
  const observeWidth = (probe: HTMLDivElement) => {
    return observeResize(probe, ([entry]) => {
      if (entry) onWidthChange(entry.borderBoxSize[0]?.inlineSize ?? probe.offsetWidth);
    });
  };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-0 flex w-max border-r border-transparent pr-3"
      ref={observeWidth}
    >
      <div className="ml-[var(--workspace-titlebar-content-left)] flex gap-1">
        <SidebarBrandMark onBackdrop={false} />
        {isElectron ? <div className="w-[calc(2*var(--workspace-titlebar-control-size))]" /> : null}
      </div>
    </div>
  );
}

function HistoryNavigationButton({
  direction,
  onBackdrop,
}: {
  direction: HistoryDirection;
  onBackdrop: boolean;
}) {
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const enabled = useCanNavigateHistory(direction);
  const gt = useGT();
  const label = direction === "back" ? gt`Go back` : gt`Go forward`;
  const shortcutLabel = shortcutLabelForCommand(
    keybindings,
    direction === "back" ? "navigation.back" : "navigation.forward",
  );
  const Icon = direction === "back" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          aria-label={label}
          className={cn(
            "[-webkit-app-region:no-drag]",
            onBackdrop && "relative top-auto translate-y-0",
          )}
          disabled={!enabled}
          onClick={() => navigateHistory(direction)}
          size="icon-sm"
          variant={onBackdrop ? "media-navigation" : "ghost"}
        />
      }
      label={
        <>
          {label}
          {shortcutLabel ? ` (${shortcutLabel})` : ""}
        </>
      }
      side="bottom"
    >
      <Icon className="size-3.5" />
    </SharedTooltipTrigger>
  );
}

function resolveSidebarAppIcon(category: string | undefined, slotId: string) {
  if (category === "design" || slotId === "design") return PaletteIcon;
  if (category === "writing" || slotId.includes("freewrite")) return NotebookPenIcon;
  return AppWindowIcon;
}

function SidebarSandboxNav() {
  const gt = useGT();
  const navigate = useNavigate();
  const workspaceMode = useWorkspaceMode();
  const activeSpace = useSpacesStore(getActiveSpace);
  const allWorkspaceModeSlots = useExtensionSlotEntries("workspace-mode");
  const workspaceModeSlots = filterWorkspaceModeSlotsForSpace(allWorkspaceModeSlots, activeSpace);
  const { installed } = useExtensionsRegistryState();
  const standaloneTarget = useStandaloneAppTarget();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const startGeneralChat = useStartGeneralChat();

  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };

  const openHome = () => {
    closeMobileSidebar();
    startTransition(() => {
      setWorkspaceMode("code");
      if (pathname !== "/" || standaloneTarget !== null) {
        void navigate({ to: "/" });
      }
    });
  };

  const openNewChat = () => {
    closeMobileSidebar();
    void startGeneralChat();
  };

  const openDiscover = () => {
    closeMobileSidebar();
    void navigate({ to: "/discover" });
  };

  const openAppWorkspace = (slotId: string) => {
    closeMobileSidebar();
    startTransition(() => {
      setWorkspaceMode(slotId);
      if (pathname !== "/" || standaloneTarget !== null) {
        void navigate({ to: "/" });
      }
    });
  };

  const isHomeActive = pathname === "/" && workspaceMode === "code" && standaloneTarget === null;
  const [omniValue, setOmniValue] = useState("");
  const omniShortcutLabel = isMacPlatform(navigator.platform) ? "⌘K" : "Ctrl+K";

  const handleOmniSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = omniValue.trim();
    if (!trimmed) {
      openCommandPalette();
      return;
    }
    const isLocalHostTarget =
      /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(trimmed) ||
      /^[a-z0-9-]+\.local(:\d+)?(\/|$)/i.test(trimmed);
    const looksLikeUrl =
      /^https?:\/\//i.test(trimmed) ||
      isLocalHostTarget ||
      (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(trimmed) && !trimmed.includes(" "));
    if (looksLikeUrl) {
      const url = /^https?:\/\//i.test(trimmed)
        ? trimmed
        : `${isLocalHostTarget ? "http" : "https"}://${trimmed}`;
      openBrowserTab({ url });
      startTransition(() => {
        setWorkspaceMode("code");
        if (pathname !== "/" || standaloneTarget !== null) {
          void navigate({ to: "/" });
        }
      });
      setOmniValue("");
      closeMobileSidebar();
      return;
    }
    openCommandPalette({ query: trimmed });
    setOmniValue("");
  };

  return (
    <div
      data-sandbox-primary-nav=""
      className="flex flex-col gap-2.5 px-2 pb-1 [-webkit-app-region:no-drag]"
    >
      <form
        onSubmit={handleOmniSubmit}
        className="flex h-8 items-center gap-1.5 rounded-lg border border-sidebar-border/70 bg-accent/40 px-2 text-xs text-sidebar-foreground transition-colors focus-within:border-ring/60"
      >
        <SearchIcon className="size-3.5 shrink-0 text-sidebar-muted-foreground" />
        <input
          type="text"
          value={omniValue}
          onChange={(event) => setOmniValue(event.target.value)}
          placeholder={gt`Search, URL, or ask…`}
          aria-label={gt`Search, enter URL, or open command palette`}
          className="min-w-0 flex-1 bg-transparent text-xs text-sidebar-foreground outline-none placeholder:text-sidebar-muted-foreground/80"
        />
        <kbd className="hidden shrink-0 rounded bg-accent px-1 py-0.5 text-2xs font-medium text-sidebar-muted-foreground sm:inline">
          {omniShortcutLabel}
        </kbd>
      </form>

      {workspaceModeSlots.length > 0 ? (
        <div className="grid grid-cols-4 gap-1" aria-label={gt`Favorites`}>
          {workspaceModeSlots.slice(0, 3).map((slot) => {
            const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
            const Icon = resolveSidebarAppIcon(ext?.manifest.category, slot.id);
            const label = slot.label ?? ext?.manifest.name ?? slot.id;
            const isAppActive =
              pathname === "/" && workspaceMode === slot.id && standaloneTarget === null;
            return (
              <SharedTooltipTrigger
                key={`fav:${slot.extensionId}:${slot.id}`}
                render={
                  <Button
                    type="button"
                    size="icon-sm"
                    variant={isAppActive ? "secondary" : "outline"}
                    aria-label={label}
                    onClick={() => openAppWorkspace(slot.id)}
                    className="w-full"
                  />
                }
                label={label}
                side="bottom"
              >
                <Icon className="size-3.5" />
              </SharedTooltipTrigger>
            );
          })}
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={gt`Discover apps`}
                onClick={openDiscover}
                className="w-full"
              />
            }
            label={gt`Discover apps`}
            side="bottom"
          >
            <CompassIcon className="size-3.5" />
          </SharedTooltipTrigger>
        </div>
      ) : null}
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton isActive={isHomeActive} onClick={openHome}>
            <HomeIcon />
            <span>
              <T>Home</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton onClick={openNewChat}>
            <MessageSquarePlusIcon />
            <span>
              <T>New Chat</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>

      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between px-2">
          <span className="text-2xs font-medium uppercase tracking-wider text-sidebar-muted-foreground/75">
            <T>Apps</T>
          </span>
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-micro"
                variant="ghost-muted"
                aria-label={gt`Browse Discover`}
                onClick={openDiscover}
              />
            }
            label={gt`Discover apps`}
            side="right"
          >
            <PlusIcon className="size-3.5" />
          </SharedTooltipTrigger>
        </div>

        <SidebarMenu>
          {workspaceModeSlots.length > 0 ? (
            workspaceModeSlots.map((slot) => {
              const ext = installed.find((entry) => entry.manifest.id === slot.extensionId);
              const Icon = resolveSidebarAppIcon(ext?.manifest.category, slot.id);
              const label = slot.label ?? ext?.manifest.name ?? slot.id;
              const isAppActive =
                pathname === "/" && workspaceMode === slot.id && standaloneTarget === null;
              return (
                <SidebarMenuItem key={`${slot.extensionId}:${slot.id}`}>
                  <div className="group/app-row flex items-center gap-0.5">
                    <div className="min-w-0 flex-1">
                      <SidebarMenuButton
                        isActive={isAppActive}
                        onClick={() => openAppWorkspace(slot.id)}
                      >
                        <Icon />
                        <span className="truncate">
                          <Var>{label}</Var>
                        </span>
                      </SidebarMenuButton>
                    </div>
                    <span className="mr-1 shrink-0 opacity-0 transition-opacity group-hover/app-row:opacity-100 group-focus-within/app-row:opacity-100">
                      <SharedTooltipTrigger
                        render={
                          <Button
                            type="button"
                            size="icon-micro"
                            variant="ghost-muted"
                            aria-label={gt`Open ${{ app: label }} in window`}
                            onClick={() => openStandaloneAppWindow(slot.extensionId)}
                          />
                        }
                        label={gt`Open in window`}
                        side="right"
                      >
                        <ExternalLinkIcon className="size-3" />
                      </SharedTooltipTrigger>
                    </span>
                  </div>
                </SidebarMenuItem>
              );
            })
          ) : (
            <SidebarMenuItem>
              <SidebarMenuButton isActive={pathname === "/discover"} onClick={openDiscover}>
                <CompassIcon />
                <span>
                  <T>Discover apps</T>
                </span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </div>

      <div className="mx-1 border-t border-sidebar-border/60" />
      <div className="px-2 text-2xs font-medium uppercase tracking-wider text-sidebar-muted-foreground/75">
        <T>Chats & Projects</T>
      </div>
    </div>
  );
}

export function SidebarBrand({
  onBackdrop,
  onClick,
  className,
}: {
  onBackdrop: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const gt = useGT();
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={gt`Go to Sandbox Home`}
        className={cn(
          "relative z-10 ml-1 flex h-7 w-fit min-w-0 shrink-0 cursor-pointer items-center overflow-hidden rounded-md px-1.5 transition-colors hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring outline-hidden [-webkit-app-region:no-drag] md:ml-[var(--workspace-titlebar-content-left)]",
          onBackdrop ? "text-white hover:bg-white/15" : "text-foreground",
          className,
        )}
      >
        <SidebarBrandMark onBackdrop={onBackdrop} />
      </button>
    );
  }
  return (
    <span
      className={cn(
        "relative z-10 ml-1 flex h-7 w-fit min-w-0 shrink-0 items-center overflow-hidden rounded-md px-1.5 md:ml-[var(--workspace-titlebar-content-left)]",
        onBackdrop ? "text-white" : "text-foreground",
        className,
      )}
    >
      <SidebarBrandMark onBackdrop={onBackdrop} />
    </span>
  );
}

function SidebarBrandMark({ onBackdrop }: { onBackdrop: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs leading-none tracking-tight">
      <T3Wordmark
        className={cn("size-3.5 shrink-0", onBackdrop ? "text-white" : "text-foreground")}
        aria-hidden
      />
      <span
        className={cn(
          "truncate font-medium [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1",
          onBackdrop ? "text-white" : "text-foreground",
        )}
      >
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"Sandbox"}
      </span>
    </span>
  );
}

function SidebarUtilityItem({
  icon,
  label,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        render={
          <SidebarMenuButton aria-label={label} onClick={onClick} size="icon">
            {icon}
          </SidebarMenuButton>
        }
        label={label}
      />
    </SidebarMenuItem>
  );
}

const SidebarUtilityMenu = memo(function SidebarUtilityMenu() {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const gt = useGT();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const isOnUtilityPage = useLocation({
    select: (location) => isSidebarUtilityPage(location.pathname),
  });
  const hasMcpFailures = useAtomValue(hasMcpFailuresAtom);
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  const [hiddenEntries] = useHiddenNavigationEntries();
  const closeMobileSidebar = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };
  const handlePullRequestsClick = () => {
    closeMobileSidebar();
    void navigate({
      to: "/pull-requests",
      search: readPullRequestListPreferences(),
    });
  };
  const handleIssuesClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/issues", search: readIssueListPreferences() });
  };
  const handleSettingsClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/settings" });
  };

  const handleUsageClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    void navigate({ to: "/usage" });
  };

  const handleDiscoverClick = () => {
    closeMobileSidebar();
    void navigate({ to: "/discover" });
  };

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    // Keep room for undo and updates at the minimum sidebar width.
    <SidebarMenu className="flex-row items-center @max-[14.5rem]:has-[[data-host-pressure]]:[&_[data-size=icon]]:max-w-6">
      {isOnUtilityPage ? (
        <SidebarMenuItem className="min-w-0 flex-1">
          <SidebarMenuButton onClick={handleBackClick}>
            <ArrowLeftIcon />
            <span>
              <T>Back</T>
            </span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      ) : (
        <>
          <SidebarUtilityItem
            icon={
              <>
                <SettingsIcon />
                {hasMcpFailures ? (
                  <span
                    aria-hidden
                    className="absolute right-1 top-1 size-2 rounded-full bg-warning ring-2 ring-sidebar"
                  />
                ) : null}
              </>
            }
            label={gt`Settings`}
            onClick={handleSettingsClick}
          />
          {pullRequestsSupported && !hiddenEntries.includes("pullRequests") ? (
            <SidebarUtilityItem
              icon={<PullRequestGlyph.pullRequest />}
              label={gt`Pull requests`}
              onClick={handlePullRequestsClick}
            />
          ) : null}
          {issuesSupported && !hiddenEntries.includes("issues") ? (
            <SidebarUtilityItem
              icon={<IssueGlyph.issue />}
              label={gt({ context: "sidebar link to the list of issues" })`Issues`}
              onClick={handleIssuesClick}
            />
          ) : null}
          {!hiddenEntries.includes("usage") ? (
            <SidebarUtilityItem
              icon={<ChartNoAxesColumnIcon />}
              label={gt`Usage`}
              onClick={handleUsageClick}
            />
          ) : null}
          <SidebarUtilityItem
            icon={<CompassIcon />}
            label={gt`Discover`}
            onClick={handleDiscoverClick}
          />
          <SidebarUtilityItem
            icon={<LayersIcon />}
            label={gt`New Space…`}
            onClick={() => {
              closeMobileSidebar();
              openNewSpaceDialog();
            }}
          />
        </>
      )}
      <SidebarThreadUndoNotice />
      <SidebarUpdatePill />
      <SidebarHostPressureWarning />
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter({
  isElectron,
}: {
  isElectron: boolean;
}) {
  return (
    <SidebarFooter className="@container">
      {/* Half the footer's gap: the icon buttons below already have space above their icons. */}
      <div className="-mb-1 flex flex-col gap-2 empty:hidden">
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
      </div>
      <div className={cn(isElectron && "drag-region")}>
        <SidebarUtilityMenu />
      </div>
    </SidebarFooter>
  );
});
