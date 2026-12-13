import { lazy, Suspense, useState } from "react";
import { T, useGT, Var } from "gt-react";
import { AlertTriangleIcon, CopyIcon, SlidersHorizontalIcon, Trash2Icon } from "lucide-react";
import type { DesignInspectorBarProps } from "@sandbox/design/react/DesignInspectorBar";
import {
  clearDesignDiagnostics,
  useDesignDiagnostics,
} from "@sandbox/design/react/designWorkspaceStore";
import { cn } from "~/lib/utils";

const DesignInspectorBar = lazy(() => import("@sandbox/design/react/DesignInspectorBar"));

interface DesignRightPanelProps {
  readonly inspectorProps: DesignInspectorBarProps;
}

export function DesignRightPanel({ inspectorProps }: DesignRightPanelProps) {
  const gt = useGT();
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [copiedDiagnostics, setCopiedDiagnostics] = useState(false);
  const diagnostics = useDesignDiagnostics();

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
      className="flex h-full w-64 shrink-0 flex-col border-l border-border/50 bg-sidebar/95"
    >
      {diagnostics.length > 0 ? (
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border/50 px-3">
          <div className="flex items-center gap-1.5 text-2xs font-medium text-muted-foreground">
            <SlidersHorizontalIcon className="size-3" />
            <span>
              <T>Design</T>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDiagnosticsOpen((prev) => !prev)}
            aria-label={gt`Design diagnostics log`}
            className={cn(
              "inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-3xs font-medium transition-colors",
              diagnosticsOpen
                ? "bg-destructive/15 text-destructive"
                : "text-destructive hover:bg-muted/60",
            )}
          >
            <AlertTriangleIcon className="size-3" />
            <span>{diagnostics.length}</span>
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 overflow-y-auto [&>aside]:w-full [&>aside]:border-l-0">
          <Suspense fallback={null}>
            <DesignInspectorBar {...inspectorProps} />
          </Suspense>
        </div>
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
