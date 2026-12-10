import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  CheckIcon,
  ChevronDownIcon,
  CompassIcon,
  HammerIcon,
  PaletteIcon,
  SettingsIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { T, useGT } from "gt-react";
import { memo } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import {
  setDesignWorkspaceMode,
  useDesignWorkspaceMode,
} from "@sandbox/design/react/designWorkspaceStore";

import { useAtomValue } from "@effect/atom-react";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useHiddenNavigationEntries } from "../../hooks/useHiddenNavigationEntries";
import { shortcutLabelForCommand } from "../../keybindings";
import {
  navigateHistory,
  useCanNavigateHistory,
  type HistoryDirection,
} from "../../navigationHistory";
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
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
} from "../ui/menu";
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
  const backdropVariant = resolveSidebarStageBackdropVariant(
    stageLabel,
    environmentIdentificationMode,
  );
  const pillLabel =
    environmentIdentificationMode === "pill"
      ? resolveEnvironmentIdentificationPillLabel(stageLabel)
      : null;

  return (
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
          <SidebarBrand onBackdrop={backdropVariant !== null} />
          {isElectron ? (
            <div className="hidden items-center md:flex">
              <HistoryNavigationButton direction="back" onBackdrop={backdropVariant !== null} />
              <HistoryNavigationButton direction="forward" onBackdrop={backdropVariant !== null} />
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
        <SidebarBrandMark mode="discover" onBackdrop={false} />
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

type StudioSurfaceMode = "build" | "design" | "discover";

export function SidebarBrand({
  onBackdrop,
  className,
}: {
  onBackdrop: boolean;
  className?: string;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const designMode = useDesignWorkspaceMode() === "design";
  const pathname = useLocation({ select: (location) => location.pathname });
  const activeMode: StudioSurfaceMode =
    pathname === "/discover" ? "discover" : designMode ? "design" : "build";
  const isMac = isMacPlatform(navigator.platform);
  const { isMobile, setOpenMobile } = useSidebarMobile();

  const selectStudioMode = (target: StudioSurfaceMode) => {
    if (isMobile) setOpenMobile(false);
    if (target === "discover") {
      if (pathname !== "/discover") {
        void navigate({ to: "/discover" });
      }
      return;
    }
    setDesignWorkspaceMode(target === "design" ? "design" : "code");
    if (pathname === "/discover" || isSidebarUtilityPage(pathname) || isAppModalPage(pathname)) {
      void navigateToMainApp().catch(() => navigate({ to: "/" }));
    }
  };

  return (
    <Menu>
      <MenuTrigger
        aria-label={gt`Switch Sandbox Studio workspace`}
        data-sandbox-studio-switcher=""
        render={
          <button
            type="button"
            className={cn(
              "relative z-10 ml-1 flex h-7 w-fit min-w-0 shrink-0 cursor-pointer items-center overflow-hidden rounded-md px-1 outline-hidden ring-ring transition-colors [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-inset md:ml-[var(--workspace-titlebar-content-left)]",
              onBackdrop ? "text-white hover:bg-white/15" : "text-foreground hover:bg-muted/70",
              className,
            )}
          />
        }
      >
        <SidebarBrandMark mode={activeMode} onBackdrop={onBackdrop} />
      </MenuTrigger>
      <MenuPopup align="start" className="w-56">
        <MenuItem onClick={() => selectStudioMode("build")}>
          <HammerIcon className="size-4" />
          <MenuItemLabel>{gt`Build`}</MenuItemLabel>
          {activeMode === "build" ? <CheckIcon className="size-3.5 text-primary" /> : null}
          <MenuShortcut>{isMac ? "⌘1" : "Ctrl+1"}</MenuShortcut>
        </MenuItem>
        <MenuItem onClick={() => selectStudioMode("design")}>
          <PaletteIcon className="size-4" />
          <MenuItemLabel>{gt`Design`}</MenuItemLabel>
          {activeMode === "design" ? <CheckIcon className="size-3.5 text-primary" /> : null}
          <MenuShortcut>{isMac ? "⌘⇧D" : "Ctrl+Shift+D"}</MenuShortcut>
        </MenuItem>
        <MenuSeparator />
        <MenuItem onClick={() => selectStudioMode("discover")}>
          <CompassIcon className="size-4" />
          <MenuItemLabel>{gt`Discover`}</MenuItemLabel>
          <Badge size="sm" variant="secondary" className="ml-1">
            <T>Soon</T>
          </Badge>
          {activeMode === "discover" ? <CheckIcon className="size-3.5 text-primary" /> : null}
          <MenuShortcut>{isMac ? "⌘3" : "Ctrl+3"}</MenuShortcut>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

function SidebarBrandMark({ mode, onBackdrop }: { mode: StudioSurfaceMode; onBackdrop: boolean }) {
  const gt = useGT();
  const modeLabel = mode === "build" ? gt`Build` : mode === "design" ? gt`Design` : gt`Discover`;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium tracking-tight">
      <T3Wordmark
        className={cn("size-3.5 shrink-0", onBackdrop ? "text-white" : "text-foreground")}
        aria-hidden
      />
      <span
        className={cn(
          "truncate font-semibold [text-box:trim-both_cap_alphabetic] supports-[text-box:trim-both_cap_alphabetic]:py-1",
          onBackdrop ? "text-white" : "text-foreground",
        )}
      >
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        {"Sandbox"}
      </span>
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-2xs font-medium leading-none",
          onBackdrop
            ? "border-white/25 bg-white/15 text-white"
            : "border-border/80 bg-muted/60 text-muted-foreground",
        )}
      >
        <span>{modeLabel}</span>
        <ChevronDownIcon className="size-3 opacity-75" aria-hidden="true" />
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

  const handleBackClick = () => {
    closeMobileSidebar();
    void navigateToMainApp();
  };

  return (
    <SidebarMenu className="flex-row items-center">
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
            icon={<SettingsIcon />}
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
        </>
      )}
      <SidebarThreadUndoNotice />
      <SidebarUpdatePill />
    </SidebarMenu>
  );
});

export const SidebarChromeFooter = memo(function SidebarChromeFooter() {
  return (
    <SidebarFooter>
      {/* Half the footer's gap: the icon buttons below already have space above their icons. */}
      <div className="-mb-1 flex flex-col gap-2 empty:hidden">
        <SidebarHostPressureWarning />
        <SidebarProviderUpdatePill />
        <SidebarUpdateArchitectureWarning />
      </div>
      <SidebarUtilityMenu />
    </SidebarFooter>
  );
});
