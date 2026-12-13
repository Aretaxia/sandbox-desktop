import { lazy, Suspense } from "react";
import { T, useGT, Var } from "gt-react";
import { AlertTriangleIcon, SlidersHorizontalIcon } from "lucide-react";
import type { DesignInspectorBarProps } from "@sandbox/design/react/DesignInspectorBar";
import {
  requestDesignInspectorTab,
  useDesignDiagnostics,
} from "@sandbox/design/react/designWorkspaceStore";

const DesignInspectorBar = lazy(() => import("@sandbox/design/react/DesignInspectorBar"));

interface DesignRightPanelProps {
  readonly inspectorProps: DesignInspectorBarProps;
}

export function DesignRightPanel({ inspectorProps }: DesignRightPanelProps) {
  const gt = useGT();
  const diagnostics = useDesignDiagnostics();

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
            onClick={() => requestDesignInspectorTab("changes")}
            aria-label={gt`Open Design diagnostics in Changes tab`}
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-destructive/10 px-1.5 text-3xs font-medium text-destructive transition-colors hover:bg-destructive/20"
          >
            <AlertTriangleIcon className="size-3" />
            <span>
              <T>
                Issues (<Var>{diagnostics.length}</Var>)
              </T>
            </span>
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
    </aside>
  );
}
