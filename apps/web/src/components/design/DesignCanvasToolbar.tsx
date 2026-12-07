import {
  EyeIcon,
  EyeOffIcon,
  LaptopIcon,
  MousePointer2Icon,
  NavigationIcon,
  Redo2Icon,
  RefreshCwIcon,
  SmartphoneIcon,
  TabletIcon,
  Undo2Icon,
} from "lucide-react";
import { T, useGT } from "gt-react";
import { useState } from "react";
import {
  setDesignInteractionMode,
  toggleDesignFullPreview,
  useDesignFullPreview,
  useDesignInteractionMode,
} from "@sandbox/design/react/designWorkspaceStore";
import { cn } from "~/lib/utils";

export type DesignViewportPreset = "desktop" | "tablet" | "mobile";

export interface DesignCanvasToolbarProps {
  readonly url: string;
  readonly activeViewport: DesignViewportPreset;
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
  readonly onNavigate: (url: string) => void;
  readonly onReload: () => void;
  readonly onSelectViewport: (preset: DesignViewportPreset) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
}

export function DesignCanvasToolbar({
  url,
  activeViewport,
  canUndo = false,
  canRedo = false,
  onNavigate,
  onReload,
  onSelectViewport,
  onUndo,
  onRedo,
}: DesignCanvasToolbarProps) {
  const gt = useGT();
  const interactionMode = useDesignInteractionMode();
  const fullPreview = useDesignFullPreview();
  const [urlDraft, setUrlDraft] = useState<string | null>(null);
  const displayUrl = urlDraft ?? url;

  return (
    <div
      data-sandbox-design-toolbar
      className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-background/95 px-3 text-xs"
    >
      <div className="flex items-center gap-1">
        {fullPreview ? (
          <button
            type="button"
            onClick={toggleDesignFullPreview}
            aria-label={gt`Exit full-screen preview`}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-primary/50 bg-primary/15 px-2.5 text-2xs font-medium text-primary transition-colors hover:bg-primary/25"
          >
            <EyeOffIcon className="size-3.5" />
            <span>
              <T>Exit preview</T>
            </span>
          </button>
        ) : (
          <>
            <div
              role="group"
              aria-label={gt`Canvas interaction mode`}
              className="inline-flex h-7 items-center rounded-md border border-border/70 bg-muted/40 p-0.5 text-2xs font-medium"
            >
              <button
                type="button"
                aria-pressed={interactionMode === "design"}
                onClick={() => setDesignInteractionMode("design")}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded px-2 transition-colors",
                  interactionMode === "design"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <MousePointer2Icon className="size-3" />
                <span>
                  <T>Design</T>
                </span>
              </button>
              <button
                type="button"
                aria-pressed={interactionMode === "navigate"}
                onClick={() => setDesignInteractionMode("navigate")}
                className={cn(
                  "inline-flex h-6 items-center gap-1 rounded px-2 transition-colors",
                  interactionMode === "navigate"
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <NavigationIcon className="size-3" />
                <span>
                  <T>Navigate</T>
                </span>
              </button>
            </div>

            <div className="ml-1 inline-flex items-center gap-0.5">
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                aria-label={gt`Undo`}
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              >
                <Undo2Icon className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                aria-label={gt`Redo`}
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              >
                <Redo2Icon className="size-3.5" />
              </button>
            </div>
          </>
        )}
      </div>

      <form
        className="flex min-w-0 max-w-md flex-1 items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = displayUrl.trim();
          setUrlDraft(null);
          if (trimmed) onNavigate(trimmed);
        }}
      >
        <input
          type="text"
          value={displayUrl}
          onChange={(event) => setUrlDraft(event.target.value)}
          onBlur={() => setUrlDraft(null)}
          placeholder="http://localhost:5173"
          aria-label={gt`Canvas URL`}
          className="h-7 min-w-0 flex-1 rounded-md border border-border/70 bg-muted/30 px-2.5 font-mono text-2xs text-foreground outline-none focus:border-primary focus:bg-background"
        />
        <button
          type="button"
          onClick={onReload}
          aria-label={gt`Reload preview`}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <RefreshCwIcon className="size-3.5" />
        </button>
      </form>

      <div className="flex items-center gap-1.5">
        <div
          role="group"
          aria-label={gt`Viewport presets`}
          className="inline-flex h-7 items-center rounded-md border border-border/70 bg-muted/40 p-0.5"
        >
          {(
            [
              { id: "desktop", label: gt`Desktop`, icon: LaptopIcon },
              { id: "tablet", label: gt`Tablet`, icon: TabletIcon },
              { id: "mobile", label: gt`Mobile`, icon: SmartphoneIcon },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeViewport === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                aria-pressed={active}
                onClick={() => onSelectViewport(item.id)}
                className={cn(
                  "flex size-6 items-center justify-center rounded transition-colors",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
              </button>
            );
          })}
        </div>

        {!fullPreview ? (
          <button
            type="button"
            aria-pressed={fullPreview}
            aria-label={gt`Full-screen live preview`}
            onClick={toggleDesignFullPreview}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 text-2xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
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
