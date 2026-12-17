import type { ExtensionSlotKind } from "@t3tools/contracts";
import { T, Var } from "gt-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

import {
  type LoadedSlotEntry,
  rollbackExtensionFromHost,
  setWorkspaceMode,
  useExtensionsRegistryState,
} from "./extensionRuntime";

interface ExtensionBoundaryProps {
  readonly extensionId: string;
  readonly kind: ExtensionSlotKind;
  readonly children: ReactNode;
}

interface ExtensionBoundaryState {
  readonly errorMessage: string | null;
  readonly rollingBack: boolean;
}

class ExtensionSlotBoundary extends Component<ExtensionBoundaryProps, ExtensionBoundaryState> {
  override state: ExtensionBoundaryState = { errorMessage: null, rollingBack: false };

  static getDerivedStateFromError(error: Error): Partial<ExtensionBoundaryState> {
    return { errorMessage: error?.message ?? "" };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`Extension "${this.props.extensionId}" slot threw:`, error, info);
  }

  private readonly handleRollback = () => {
    this.setState({ rollingBack: true });
    void rollbackExtensionFromHost(this.props.extensionId)
      .then(() => {
        this.setState({ errorMessage: null, rollingBack: false });
      })
      .catch(() => {
        this.setState({ rollingBack: false });
      });
  };

  override render(): ReactNode {
    if (this.state.errorMessage !== null) {
      return (
        <div className="flex flex-col gap-2 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-xs text-foreground">
          <p className="font-medium">
            <T>
              <Var>{this.props.extensionId}</Var> encountered an error and was safely paused.
            </T>
          </p>
          {this.state.errorMessage ? (
            <p className="font-mono text-2xs text-muted-foreground">{this.state.errorMessage}</p>
          ) : null}
          <div className="mt-1 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={this.state.rollingBack}
              onClick={this.handleRollback}
              className="inline-flex h-7 cursor-pointer items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
            >
              {this.state.rollingBack ? <T>Restoring...</T> : <T>Undo last change</T>}
            </button>
            {this.props.kind === "main-canvas" || this.props.kind === "sidebar" ? (
              <button
                type="button"
                onClick={() => setWorkspaceMode("code")}
                className="inline-flex h-7 cursor-pointer items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <T>Switch to Build</T>
              </button>
            ) : null}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function useExtensionSlotEntries(
  kind: ExtensionSlotKind,
  slotId?: string,
): ReadonlyArray<LoadedSlotEntry> {
  const { slots } = useExtensionsRegistryState();
  return slots
    .filter((entry) => entry.kind === kind && (slotId === undefined || entry.id === slotId))
    .toSorted((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function ExtensionSlot({
  kind,
  slotId,
  slotProps = {},
  fallback = null,
}: {
  readonly kind: ExtensionSlotKind;
  readonly slotId?: string;
  readonly slotProps?: Record<string, unknown>;
  readonly fallback?: ReactNode;
}) {
  const entries = useExtensionSlotEntries(kind, slotId);
  if (entries.length === 0) {
    return <>{fallback}</>;
  }
  return (
    <>
      {entries.map((entry) => (
        <ExtensionSlotBoundary
          key={`${entry.extensionId}:${entry.kind}:${entry.id}`}
          extensionId={entry.extensionId}
          kind={kind}
        >
          {entry.render(slotProps)}
        </ExtensionSlotBoundary>
      ))}
    </>
  );
}
