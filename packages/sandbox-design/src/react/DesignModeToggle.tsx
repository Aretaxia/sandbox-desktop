import { setDesignWorkspaceMode, useDesignWorkspaceMode } from "./designWorkspaceStore";

export interface DesignModeToggleProps {
  designMode?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  onToggle?: (next: boolean) => void;
  onBeforeToggle?: (next: boolean) => void;
}

export function DesignModeToggle({
  designMode: controlledDesignMode,
  disabled,
  fullWidth = false,
  onToggle,
  onBeforeToggle,
}: DesignModeToggleProps) {
  const storeMode = useDesignWorkspaceMode();
  const designMode = controlledDesignMode ?? storeMode === "design";

  const handleSelect = (next: boolean) => {
    onBeforeToggle?.(next);
    if (onToggle) {
      onToggle(next);
    } else {
      setDesignWorkspaceMode(next ? "design" : "code");
    }
  };

  return (
    <div
      role="group"
      aria-label="Workspace mode"
      className={
        fullWidth
          ? "grid h-7 w-full grid-cols-2 items-center rounded-lg border border-border/70 bg-muted/40 p-0.5 text-xs font-medium [-webkit-app-region:no-drag]"
          : "inline-flex h-6 shrink-0 items-center rounded-md border border-border/70 bg-muted/40 p-0.5 text-[11px] font-medium [-webkit-app-region:no-drag]"
      }
    >
      <button
        type="button"
        disabled={disabled}
        aria-pressed={!designMode}
        onClick={() => handleSelect(false)}
        className={`${fullWidth ? "h-6 rounded-md px-2" : "rounded px-2 py-0.5"} transition-colors [-webkit-app-region:no-drag] ${
          !designMode
            ? "bg-background text-foreground shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Build
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-pressed={designMode}
        onClick={() => handleSelect(true)}
        className={`${fullWidth ? "h-6 rounded-md px-2" : "rounded px-2 py-0.5"} transition-colors [-webkit-app-region:no-drag] ${
          designMode
            ? "bg-primary text-primary-foreground shadow-xs"
            : "text-muted-foreground hover:text-foreground"
        }`}
      >
        Design
      </button>
    </div>
  );
}
