import {
  setDesignWorkspaceMode,
  useDesignWorkspaceMode,
} from "@sandbox/design/react/designWorkspaceStore";
import { T, useGT } from "gt-react";
import { HammerIcon, PaletteIcon } from "lucide-react";

import { cn } from "~/lib/utils";

export interface BuildModeSwitcherProps {
  readonly className?: string;
}

export function BuildModeSwitcher({ className }: BuildModeSwitcherProps) {
  const gt = useGT();
  const mode = useDesignWorkspaceMode();
  const isBuild = mode !== "design";

  return (
    <div
      role="tablist"
      aria-label={gt`Workspace mode`}
      className={cn(
        "inline-flex h-7 shrink-0 items-center rounded-full border border-border/70 bg-muted/50 p-0.5 text-2xs font-medium [-webkit-app-region:no-drag]",
        className,
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={isBuild}
        onClick={() => setDesignWorkspaceMode("code")}
        className={cn(
          "inline-flex h-6 items-center gap-1 rounded-full px-2.5 transition-colors",
          isBuild
            ? "bg-card text-foreground shadow-xs"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <HammerIcon className="size-3" />
        <span>
          <T>Build</T>
        </span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={!isBuild}
        onClick={() => setDesignWorkspaceMode("design")}
        className={cn(
          "inline-flex h-6 items-center gap-1 rounded-full px-2.5 transition-colors",
          !isBuild
            ? "bg-card text-foreground shadow-xs"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <PaletteIcon className="size-3" />
        <span>
          <T>Design</T>
        </span>
      </button>
    </div>
  );
}
