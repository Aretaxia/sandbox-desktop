import { useNavigate } from "@tanstack/react-router";
import { CompassIcon, HammerIcon, PaletteIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { setDesignWorkspaceMode } from "@sandbox/design/react/designWorkspaceStore";

import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { workspaceAreaProps } from "~/lib/workspaceFocus";

export function DiscoverPage() {
  const gt = useGT();
  const navigateToMainApp = useNavigateToMainApp();
  const navigate = useNavigate();
  const contentArea = workspaceAreaProps("discover", 1, gt`Discover`);

  const openMode = (mode: "code" | "design") => {
    setDesignWorkspaceMode(mode);
    void navigateToMainApp().catch(() => navigate({ to: "/" }));
  };

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <WorkspacePageHeader className="border-b border-border/60">
        <div className="flex min-w-0 items-center gap-2">
          <CompassIcon className="size-4 shrink-0 text-primary" />
          <span className="truncate text-sm font-medium text-foreground">
            <T>Sandbox Discover</T>
          </span>
          <Badge size="sm" variant="secondary">
            <T>Coming Soon</T>
          </Badge>
        </div>
      </WorkspacePageHeader>

      <main
        {...contentArea}
        role="main"
        className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-12 scrollbar-gutter-both"
      >
        <div className="flex w-full max-w-md flex-col items-center rounded-2xl border border-border/70 bg-card/60 p-8 text-center shadow-xs">
          <div className="mb-4 flex size-12 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
            <CompassIcon className="size-5" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-foreground">
            <T>Sandbox Discover</T>
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            <T>
              Browse community UI artboards, reusable sections, and live app templates, coming soon
              to Sandbox Studio.
            </T>
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <Button type="button" size="sm" variant="default" onClick={() => openMode("design")}>
              <PaletteIcon className="size-3.5" />
              <span>
                <T>Open Design</T>
              </span>
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => openMode("code")}>
              <HammerIcon className="size-3.5" />
              <span>
                <T>Back to Build</T>
              </span>
            </Button>
          </div>
        </div>
      </main>
    </SidebarInset>
  );
}
