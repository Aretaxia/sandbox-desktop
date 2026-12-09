import { ArrowUpIcon, BotIcon, XIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import { useState } from "react";
import {
  clearRecentVisualEdits,
  formatRecentVisualEditsContext,
  useRecentVisualEdits,
} from "@sandbox/design/react/recentVisualEdits";
import {
  beginDesignAiReview,
  requestDesignPrompt,
  setDesignSelectedElement,
  useDesignWorkspaceState,
} from "@sandbox/design/react/designWorkspaceStore";
import { cn } from "~/lib/utils";

export function DesignFloatingComposer() {
  const gt = useGT();
  const { selectedElement, agentWorking } = useDesignWorkspaceState();
  const recentEdits = useRecentVisualEdits();
  const [draft, setDraft] = useState("");

  const scopeLabel = selectedElement?.label
    ? selectedElement.label.startsWith("<")
      ? selectedElement.label
      : `<${selectedElement.label}>`
    : null;

  const sourceHint = selectedElement?.source
    ? `${selectedElement.source.file.split("/").pop()}:${selectedElement.source.line}`
    : null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    const contextPrefix = selectedElement?.source
      ? `[Design target: ${selectedElement.label ?? "element"} at ${selectedElement.source.file}:${selectedElement.source.line}]\n`
      : selectedElement?.label
        ? `[Design target: ${selectedElement.label}]\n`
        : "";
    const recentContext = formatRecentVisualEditsContext();
    if (recentContext) {
      clearRecentVisualEdits();
    }
    const fullPrompt = [contextPrefix ? contextPrefix.trimEnd() : null, recentContext, trimmed]
      .filter(Boolean)
      .join("\n\n");
    beginDesignAiReview(trimmed, "");
    requestDesignPrompt(fullPrompt);
    setDraft("");
  };

  return (
    <div
      data-sandbox-design-floating-composer
      className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4"
    >
      <form
        onSubmit={handleSubmit}
        className={cn(
          "pointer-events-auto flex w-full max-w-xl items-center gap-2 rounded-2xl border border-border/80 bg-card/95 px-3 py-1.5 shadow-lg",
          "focus-within:border-primary/70",
        )}
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <BotIcon className="size-3.5" />
        </span>

        {scopeLabel ? (
          <span className="inline-flex max-w-[180px] shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-2xs text-primary">
            <span className="truncate">{scopeLabel}</span>
            {sourceHint ? (
              <span className="hidden truncate opacity-70 sm:inline">{sourceHint}</span>
            ) : null}
            <button
              type="button"
              onClick={() => setDesignSelectedElement(null)}
              aria-label={gt`Clear selected element scope`}
              className="rounded-full p-0.5 hover:bg-primary/20"
            >
              <XIcon className="size-2.5" />
            </button>
          </span>
        ) : null}

        <input
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={
            scopeLabel ? gt`Ask AI to edit ${{ scopeLabel }}…` : gt`Ask AI to edit this page…`
          }
          aria-label={gt`Design AI prompt`}
          className="h-7 min-w-0 flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none"
        />

        {recentEdits.length > 0 ? (
          <span className="hidden shrink-0 rounded-full bg-muted px-2 py-0.5 text-2xs text-muted-foreground sm:inline">
            {gt`+${{ count: recentEdits.length }} edits`}
          </span>
        ) : null}

        {agentWorking ? (
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground">
            <T>Editing…</T>
          </span>
        ) : null}

        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label={gt`Send design prompt`}
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full transition-colors",
            draft.trim()
              ? "bg-primary text-primary-foreground hover:bg-primary/90"
              : "bg-muted text-muted-foreground opacity-60",
          )}
        >
          <ArrowUpIcon className="size-3.5" />
        </button>
      </form>
    </div>
  );
}
