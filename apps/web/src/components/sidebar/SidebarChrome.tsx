import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  Code2Icon,
  CompassIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { T, useGT, Var } from "gt-react";
import { memo, startTransition } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";

import { useExtensionSlotEntries } from "../../extensions/ExtensionSlot";
import { setWorkspaceMode, useWorkspaceMode } from "../../extensions/extensionRuntime";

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
import { isAppModalPage, isSidebarUtilityPage, useNavigateToMainApp } from "./mainAppLocation";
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

  const studioMode = useWorkspaceMode() === "code" ? "build" : "extension";

  const handleHomeClick = () => {
    void navigate({ to: "/" });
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
      <div className="px-2 pb-1.5">
        <SidebarStudioSwitch mode={studioMode} />
      </div>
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

type StudioSurfaceMode = "build" | (string & {});

export function SidebarStudioSwitch({
  mode,
  className,
}: {
  mode?: StudioSurfaceMode;
  className?: string;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const workspaceMode = useWorkspaceMode();
  const workspaceModeSlots = useExtensionSlotEntries("workspace-mode");
  const activeMode: StudioSurfaceMode =
    mode ?? (workspaceMode === "code" ? "build" : workspaceMode);
  const pathname = useLocation({ select: (location) => location.pathname });
  const isMac = isMacPlatform(navigator.platform);
  const { isMobile, setOpenMobile } = useSidebarMobile();

  const selectStudioMode = (target: string) => {
    if (isMobile) setOpenMobile(false);
    startTransition(() => {
      setWorkspaceMode(target === "build" ? "code" : target);
      if (isSidebarUtilityPage(pathname) || isAppModalPage(pathname)) {
        void navigateToMainApp().catch(() => navigate({ to: "/" }));
      }
    });
  };

  return (
    <div
      role="tablist"
      aria-label={gt`Studio mode`}
      data-sandbox-studio-switcher=""
      className={cn(
        "flex items-center gap-0.5 rounded-lg border border-sidebar-border/70 bg-muted/45 p-0.5 [-webkit-app-region:no-drag]",
        className,
      )}
    >
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            role="tab"
            aria-selected={activeMode === "build"}
            onClick={() => selectStudioMode("build")}
            className={cn(
              "flex h-6.5 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-all outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              activeMode === "build"
                ? "bg-background text-foreground shadow-xs ring-1 ring-border/50"
                : "text-sidebar-muted-foreground hover:text-sidebar-foreground",
            )}
          />
        }
        label={isMac ? `${gt`Build`} (⌘1)` : `${gt`Build`} (Ctrl+1)`}
        side="bottom"
      >
        <Code2Icon className="size-3.5 shrink-0" />
        <span>
          <T>Build</T>
        </span>
      </SharedTooltipTrigger>

      {workspaceModeSlots.length > 0 ? (
        workspaceModeSlots.map((slot, index) => {
          const isSelected = activeMode === slot.id;
          const label = slot.label ?? slot.id;
          const shortcutHint =
            index === 0 ? (isMac ? `${label} (⌘2)` : `${label} (Ctrl+2)`) : label;
          return (
            <SharedTooltipTrigger
              key={`${slot.extensionId}:${slot.id}`}
              render={
                <button
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => selectStudioMode(slot.id)}
                  className={cn(
                    "flex h-6.5 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium transition-all outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    isSelected
                      ? "bg-background text-foreground shadow-xs ring-1 ring-border/50"
                      : "text-sidebar-muted-foreground hover:text-sidebar-foreground",
                  )}
                />
              }
              label={shortcutHint}
              side="bottom"
            >
              <span className="truncate">
                <Var>{label}</Var>
              </span>
            </SharedTooltipTrigger>
          );
        })
      ) : (
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              onClick={() => {
                if (isMobile) setOpenMobile(false);
                void navigate({ to: "/discover" });
              }}
              className="flex h-6.5 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium text-sidebar-muted-foreground transition-all outline-hidden hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
          label={gt`Discover extensions`}
          side="bottom"
        >
          <CompassIcon className="size-3.5 shrink-0" />
          <span>
            <T>Discover</T>
          </span>
        </SharedTooltipTrigger>
      )}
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
