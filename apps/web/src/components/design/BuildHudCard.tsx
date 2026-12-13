import { T, useGT } from "gt-react";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  EyeIcon,
  GitBranchIcon,
  PaletteIcon,
  ServerIcon,
} from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

export interface BuildHudDiffStats {
  readonly additions: number;
  readonly deletions: number;
}

export interface BuildHudCardProps {
  readonly environmentLabel?: string | null;
  readonly branchName?: string | null;
  readonly diffStats?: BuildHudDiffStats | null;
  readonly onOpenPreview?: () => void;
  readonly onOpenDesign?: () => void;
  readonly compact?: boolean;
  readonly className?: string;
}

export function BuildHudCard({
  environmentLabel,
  branchName,
  diffStats,
  onOpenPreview,
  onOpenDesign,
  compact = false,
  className,
}: BuildHudCardProps) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);

  const hasActions = Boolean(onOpenPreview || onOpenDesign);
  const canExpand = !compact && hasActions;
  const isExpanded = canExpand && expanded;
  const hasDiffStats = diffStats !== null && diffStats !== undefined;

  if (!environmentLabel && !branchName && !hasDiffStats && !hasActions) {
    return null;
  }

  return (
    <div className={cn("pointer-events-auto relative inline-flex flex-col items-end", className)}>
      <div
        className={cn(
          "inline-flex items-center gap-2 rounded-full border border-border bg-card/95 text-xs text-foreground shadow-sm backdrop-blur-sm",
          compact ? "h-6 px-2 text-2xs" : "h-7 px-2.5",
        )}
      >
        {environmentLabel ? (
          <span className="inline-flex max-w-28 items-center gap-1 truncate font-medium text-foreground">
            <ServerIcon className="size-3 shrink-0 text-primary" />
            <span className="truncate">{environmentLabel}</span>
          </span>
        ) : null}

        {branchName ? (
          <span className="inline-flex max-w-32 items-center gap-1 truncate font-mono text-muted-foreground">
            <GitBranchIcon className="size-3 shrink-0" />
            <span className="truncate">{branchName}</span>
          </span>
        ) : null}

        {hasDiffStats ? (
          <span className="inline-flex shrink-0 items-center gap-1 font-mono text-2xs tabular-nums">
            <span className="text-diff-addition">+{diffStats.additions}</span>
            <span className="text-diff-deletion">-{diffStats.deletions}</span>
          </span>
        ) : null}

        {canExpand ? (
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-label={isExpanded ? gt`Collapse build HUD` : gt`Expand build HUD`}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex size-5 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {isExpanded ? (
              <ChevronUpIcon className="size-3.5" />
            ) : (
              <ChevronDownIcon className="size-3.5" />
            )}
          </button>
        ) : null}
      </div>

      {isExpanded ? (
        <div
          role="region"
          aria-label={gt`Build actions`}
          className="mt-1.5 flex w-60 flex-col gap-2 rounded-xl border border-border bg-card p-2.5 text-xs text-foreground shadow-lg"
        >
          <div className="flex flex-col gap-1 text-2xs text-muted-foreground">
            {environmentLabel ? (
              <div className="flex items-center justify-between gap-2">
                <span>
                  <T>Environment</T>
                </span>
                <span className="truncate font-medium text-foreground">{environmentLabel}</span>
              </div>
            ) : null}
            {branchName ? (
              <div className="flex items-center justify-between gap-2">
                <span>
                  <T>Branch</T>
                </span>
                <span className="truncate font-mono text-foreground">{branchName}</span>
              </div>
            ) : null}
            {hasDiffStats ? (
              <div className="flex items-center justify-between gap-2">
                <span>
                  <T>Changes</T>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                  <span className="text-diff-addition">+{diffStats.additions}</span>
                  <span className="text-diff-deletion">-{diffStats.deletions}</span>
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5 border-t border-border pt-2">
            {onOpenPreview ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setExpanded(false);
                  onOpenPreview();
                }}
              >
                <EyeIcon className="size-3.5" />
                <span>
                  <T>Preview</T>
                </span>
              </Button>
            ) : null}
            {onOpenDesign ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setExpanded(false);
                  onOpenDesign();
                }}
              >
                <PaletteIcon className="size-3.5" />
                <span>
                  <T>Open in Design</T>
                </span>
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
