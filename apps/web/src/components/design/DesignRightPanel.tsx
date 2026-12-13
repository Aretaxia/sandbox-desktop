import { lazy, Suspense, useState } from "react";
import { T, useGT, Var } from "gt-react";
import {
  AlertTriangleIcon,
  BotIcon,
  CopyIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
} from "lucide-react";
import type { DesignInspectorBarProps } from "@sandbox/design/react/DesignInspectorBar";
import {
  clearDesignDiagnostics,
  useDesignAgentWorking,
  useDesignDiagnostics,
} from "@sandbox/design/react/designWorkspaceStore";
import { cn } from "~/lib/utils";
import { DesignFloatingComposer } from "./DesignFloatingComposer";

const DesignInspectorBar = lazy(() => import("@sandbox/design/react/DesignInspectorBar"));

export type DesignRightPanelTab = "design" | "agent";

interface DesignRightPanelProps {
  readonly inspectorProps: DesignInspectorBarProps;
  readonly activeTab?: DesignRightPanelTab;
  readonly onTabChange?: (tab: DesignRightPanelTab) => void;
}

export function DesignRightPanel({
  inspectorProps,
  activeTab: controlledTab,
  onTabChange,
}: DesignRightPanelProps) {
  const gt = useGT();
  const [internalTab, setInternalTab] = useState<DesignRightPanelTab>("design");
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [copiedDiagnostics, setCopiedDiagnostics] = useState(false);
  const agentWorking = useDesignAgentWorking();
  const diagnostics = useDesignDiagnostics();

  const activeTab = controlledTab ?? internalTab;
  const setTab = (next: DesignRightPanelTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  const handleCopyDiagnostics = () => {
    const text = diagnostics
      .map(
        (d) =>
          `[${new Date(d.timestamp).toISOString()}] (${d.source}) ${d.message}${d.detail ? `: ${d.detail}` : ""}`,
      )
      .join("\n");
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedDiagnostics(true);
      setTimeout(() => setCopiedDiagnostics(false), 1500);
    });
  };

  return (
    <aside
      data-sandbox-design-right-panel
      className="flex h-full w-72 shrink-0 flex-col border-l border-border/75 bg-card/95"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-2.5 py-2">
        <div
          role="tablist"
          aria-label={gt`Design inspector mode`}
          className="grid flex-1 grid-cols-2 gap-1 rounded-lg bg-muted/60 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "design"}
            onClick={() => setTab("design")}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors",
              activeTab === "design"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <SlidersHorizontalIcon className="size-3.5" />
            <span>
              <T>Design</T>
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "agent"}
            onClick={() => setTab("agent")}
            className={cn(
              "inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors",
              activeTab === "agent"
                ? "bg-background text-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <BotIcon className={cn("size-3.5", agentWorking && "animate-pulse text-primary")} />
            <span>
              <T>Agent</T>
            </span>
          </button>
        </div>

        {diagnostics.length > 0 ? (
          <button
            type="button"
            onClick={() => setDiagnosticsOpen((prev) => !prev)}
            aria-label={gt`Design diagnostics log`}
            className={cn(
              "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-3xs font-medium transition-colors",
              diagnosticsOpen
                ? "border-destructive/60 bg-destructive/15 text-destructive"
                : "border-border/70 bg-muted/40 text-destructive hover:bg-muted",
            )}
          >
            <AlertTriangleIcon className="size-3" />
            <span>{diagnostics.length}</span>
          </button>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {activeTab === "design" ? (
          <div className="min-h-0 flex-1 overflow-y-auto [&>aside]:w-full [&>aside]:border-l-0">
            <Suspense fallback={null}>
              <DesignInspectorBar {...inspectorProps} />
            </Suspense>
          </div>
        ) : (
          <DesignFloatingComposer variant="panel" />
        )}
      </div>

      {diagnosticsOpen && diagnostics.length > 0 ? (
        <div
          data-sandbox-design-diagnostics
          className="flex max-h-44 shrink-0 flex-col border-t border-border/75 bg-background/95"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/60 px-2.5 py-1.5">
            <span className="text-3xs font-semibold uppercase tracking-wider text-muted-foreground">
              <T>
                Diagnostics (<Var>{diagnostics.length}</Var>)
              </T>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopyDiagnostics}
                className="inline-flex h-5 cursor-pointer items-center gap-1 rounded px-1.5 text-3xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <CopyIcon className="size-2.5" />
                <span>{copiedDiagnostics ? <T>Copied</T> : <T>Copy</T>}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  clearDesignDiagnostics();
                  setDiagnosticsOpen(false);
                }}
                aria-label={gt`Clear diagnostics`}
                className="inline-flex size-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Trash2Icon className="size-2.5" />
              </button>
            </div>
          </div>
          <ul className="flex-1 space-y-1 overflow-y-auto p-2 font-mono text-3xs">
            {diagnostics.map((entry) => (
              <li
                key={entry.id}
                className="rounded border border-border/60 bg-muted/30 px-2 py-1 text-foreground/90"
              >
                <span className="mr-1.5 text-destructive">[{entry.source}]</span>
                <span>{entry.message}</span>
                {entry.detail ? (
                  <span className="ml-1 text-muted-foreground">({entry.detail})</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}
