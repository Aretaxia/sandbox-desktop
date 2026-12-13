import { ArrowUpIcon, BotIcon, LayersIcon, Loader2Icon, XIcon } from "lucide-react";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { useRef, useState } from "react";
import {
  clearRecentVisualEdits,
  formatRecentVisualEditsContext,
  useRecentVisualEdits,
} from "@sandbox/design/react/recentVisualEdits";
import {
  beginDesignAiReview,
  getDesignArtboardAiContext,
  requestDesignDecomposeLayers,
  requestDesignPrompt,
  setDesignSelectedElement,
  useDesignActiveArtboard,
  useDesignAgentWorking,
  useDesignSelectedSummary,
} from "@sandbox/design/react/designWorkspaceStore";
import { cn } from "~/lib/utils";

export function DesignFloatingComposer({
  variant = "floating",
}: {
  readonly variant?: "floating" | "panel" | "docked";
} = {}) {
  const gt = useGT();
  const m = useMessages();
  const selectedElement = useDesignSelectedSummary();
  const activeArtboard = useDesignActiveArtboard();
  const agentWorking = useDesignAgentWorking();
  const recentEdits = useRecentVisualEdits();
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const scopeLabel = selectedElement?.label
    ? selectedElement.label.startsWith("<")
      ? selectedElement.label
      : `<${selectedElement.label}>`
    : null;

  const sourceHint = selectedElement?.source
    ? `${selectedElement.source.file.split("/").pop()}:${selectedElement.source.line}`
    : null;

  const submitPromptText = (
    rawText: string,
    options?: { readonly replaceImageInPlace?: boolean },
  ) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const contextPrefix = selectedElement?.source
      ? `[Design target: ${selectedElement.label ?? "element"} at ${selectedElement.source.file}:${selectedElement.source.line}]\n`
      : selectedElement?.label
        ? `[Design target: ${selectedElement.label}${activeArtboard ? ` in ${activeArtboard.fileName}` : ""}]\n`
        : activeArtboard
          ? `[Design target: artboard ${activeArtboard.fileName}]\n`
          : "";
    const artboardContextLines: string[] = [];
    if (activeArtboard) {
      const aiContext = getDesignArtboardAiContext();
      if (aiContext) {
        artboardContextLines.push(`[Fabric Artboard Snapshot: ${aiContext.fabricSummaryJson}]`);
        if (
          (options?.replaceImageInPlace || isImageSelected) &&
          aiContext.selectedLayerId &&
          aiContext.selectedLayerBounds
        ) {
          const b = aiContext.selectedLayerBounds;
          artboardContextLines.push(
            `[In-place FabricImage edit target: sandboxId="${aiContext.selectedLayerId}", left=${b.left}, top=${b.top}, width=${b.width}, height=${b.height}. Replace this FabricImage layer's src in-place inside data-sandbox-fabric-state while preserving its sandboxId, position, and rendered size.]`,
          );
        }
        artboardContextLines.push(
          `[Live Sync Rule: Update the editable Fabric.js objects inside <script type="application/json" data-sandbox-fabric-state> in ${activeArtboard.fileName} directly. Preserve all untouched layers, sandboxId, sandboxName, and canvas dimensions rather than wiping or desyncing the artboard.]`,
        );
      }
    }
    const recentContext = formatRecentVisualEditsContext();
    if (recentContext) {
      clearRecentVisualEdits();
    }
    const fullPrompt = [
      contextPrefix ? contextPrefix.trimEnd() : null,
      artboardContextLines.length > 0 ? artboardContextLines.join("\n") : null,
      recentContext,
      trimmed,
    ]
      .filter(Boolean)
      .join("\n\n");
    beginDesignAiReview(trimmed, "");
    requestDesignPrompt(fullPrompt);
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    submitPromptText(draft);
    setDraft("");
  };

  const isImageSelected = Boolean(
    selectedElement?.imageSrc || selectedElement?.tagName?.toLowerCase() === "img",
  );
  const showQuickChips = Boolean(activeArtboard || selectedElement);

  const quickChips = activeArtboard
    ? ([
        ...(isImageSelected
          ? ([
              {
                id: "remove-bg",
                label: msg("Remove background"),
                prompt:
                  "Remove the background cleanly from the selected image and replace the selected FabricImage layer in-place while preserving its exact position and size.",
                replaceImageInPlace: true,
              },
              {
                id: "blend-colors",
                label: msg("Blend / match colors"),
                prompt:
                  "Blend and match the colors, lighting, and contrast of the selected image with the surrounding artboard, replacing the selected FabricImage layer in-place while preserving its exact position and size.",
                replaceImageInPlace: true,
              },
              {
                id: "edit-ai",
                label: msg("Edit with AI"),
                prompt: null,
                replaceImageInPlace: true,
              },
              {
                id: "convert-layers",
                label: msg("Convert to Editable Layers"),
                prompt: null,
                replaceImageInPlace: false,
              },
            ] as const)
          : []),
        {
          id: "convert-react",
          label: msg("Convert to React"),
          prompt:
            "Convert this artboard wireframe/design into clean, responsive React components in the active project.",
          replaceImageInPlace: false,
        },
      ] as const)
    : isImageSelected
      ? ([
          {
            id: "remove-bg",
            label: msg("Remove background"),
            prompt: "Remove the background cleanly from the selected image.",
            replaceImageInPlace: true,
          },
          {
            id: "blend-colors",
            label: msg("Blend / match colors"),
            prompt:
              "Blend and match the colors, lighting, and contrast of the selected image with the surrounding design.",
            replaceImageInPlace: true,
          },
          {
            id: "edit-ai",
            label: msg("Edit with AI"),
            prompt: null,
            replaceImageInPlace: true,
          },
        ] as const)
      : ([
          {
            id: "make-responsive",
            label: msg("Make responsive"),
            prompt:
              "Make the selected element and its layout cleanly responsive across mobile, tablet, and desktop viewports.",
            replaceImageInPlace: false,
          },
          {
            id: "polish-spacing",
            label: msg("Polish spacing"),
            prompt:
              "Refine the spacing, alignment, and visual hierarchy of the selected element so it feels crisp and balanced.",
            replaceImageInPlace: false,
          },
          {
            id: "add-hover",
            label: msg("Add hover state"),
            prompt:
              "Add a subtle, polished hover and focus state to the selected element matching the surrounding design.",
            replaceImageInPlace: false,
          },
        ] as const);

  if (variant === "panel") {
    return (
      <div data-sandbox-design-agent-panel className="flex min-h-0 flex-1 flex-col justify-between">
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <section className="border-b border-border/50 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-3xs font-medium uppercase tracking-wider text-muted-foreground/80">
                {activeArtboard ? <T>Active Artboard</T> : <T>Active Target</T>}
              </span>
              {agentWorking ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-accent/60 px-1.5 py-0.5 text-3xs font-medium text-foreground">
                  <BotIcon className="size-2.5 text-primary" />
                  <T>Editing…</T>
                </span>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {activeArtboard ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-accent/60 px-1.5 py-0.5 font-mono text-2xs text-foreground">
                  {activeArtboard.title} · {activeArtboard.width}×{activeArtboard.height}
                </span>
              ) : null}
              {scopeLabel ? (
                <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-accent/60 px-1.5 py-0.5 font-mono text-2xs text-foreground">
                  <span className="truncate">{scopeLabel}</span>
                  <button
                    type="button"
                    onClick={() => setDesignSelectedElement(null)}
                    aria-label={gt`Clear selected element scope`}
                    className="cursor-pointer rounded p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <XIcon className="size-2.5" />
                  </button>
                </span>
              ) : (
                <span className="text-2xs text-muted-foreground/80">
                  <T>Click any element on the canvas to attach it to your prompt.</T>
                </span>
              )}
            </div>
          </section>

          {recentEdits.length > 0 ? (
            <section className="border-b border-border/50 px-3 py-2.5">
              <div className="mb-1.5 text-3xs font-medium uppercase tracking-wider text-muted-foreground/80">
                <T>
                  Recent canvas changes (<Var>{recentEdits.length}</Var>)
                </T>
              </div>
              <ul className="flex flex-col gap-1">
                {recentEdits.slice(0, 6).map((edit) => (
                  <li
                    key={`${edit.file}:${edit.line}:${edit.summary}`}
                    className="truncate font-mono text-3xs text-muted-foreground"
                  >
                    · {edit.summary}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {showQuickChips ? (
            <section className="border-b border-border/50 px-3 py-2.5">
              <div className="mb-1.5 text-3xs font-medium uppercase tracking-wider text-muted-foreground/80">
                <T>Quick actions</T>
              </div>
              <div className="flex flex-col gap-0.5">
                {quickChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    disabled={agentWorking}
                    onClick={() => {
                      if (chip.id === "convert-layers") {
                        requestDesignDecomposeLayers({ cleanPlate: true });
                      } else if (chip.prompt) {
                        submitPromptText(chip.prompt, {
                          replaceImageInPlace: chip.replaceImageInPlace,
                        });
                      } else {
                        inputRef.current?.focus();
                      }
                    }}
                    className="inline-flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                  >
                    {chip.id === "convert-layers" ? (
                      <LayersIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <BotIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{m(chip.label)}</span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <div className="shrink-0 border-t border-border/50 p-2.5">
          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-background/80 p-2 transition-colors focus-within:border-border"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={
                scopeLabel
                  ? gt`Ask Agent to edit ${{ scopeLabel }}…`
                  : activeArtboard
                    ? gt`Ask Agent to edit this artboard…`
                    : gt`Ask Agent to edit this page…`
              }
              aria-label={gt`Design AI prompt`}
              className="h-7 w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground/70 outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-3xs text-muted-foreground/70">
                <T>Applies live to canvas</T>
              </span>
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label={gt`Send design prompt`}
                className={cn(
                  "inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-3xs font-medium transition-colors",
                  draft.trim()
                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                    : "bg-muted/70 text-muted-foreground/70 disabled:cursor-not-allowed",
                )}
              >
                <span>
                  <T>Send</T>
                </span>
                <ArrowUpIcon className="size-3" />
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const isDocked = variant === "docked";

  return (
    <div
      data-sandbox-design-floating-composer
      className={cn(
        "flex flex-col gap-1.5",
        isDocked
          ? "mt-2 shrink-0 items-stretch"
          : "pointer-events-none absolute inset-x-0 bottom-4 z-30 items-center px-4",
      )}
    >
      {showQuickChips ? (
        <div
          className={cn(
            "flex flex-wrap items-center gap-1",
            isDocked ? "justify-start" : "pointer-events-auto justify-center",
          )}
        >
          {quickChips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              disabled={agentWorking}
              onClick={() => {
                if (chip.id === "convert-layers") {
                  requestDesignDecomposeLayers({ cleanPlate: true });
                } else if (chip.prompt) {
                  submitPromptText(chip.prompt, {
                    replaceImageInPlace: chip.replaceImageInPlace,
                  });
                } else {
                  inputRef.current?.focus();
                }
              }}
              className="inline-flex h-6 items-center gap-1 rounded-full border border-border/80 bg-card/95 px-2.5 text-3xs font-medium text-foreground shadow-sm transition-colors hover:border-primary/60 hover:bg-muted disabled:opacity-50"
            >
              {chip.id === "convert-layers" ? (
                <LayersIcon className="size-2.5 text-primary" />
              ) : (
                <BotIcon className="size-2.5 text-primary" />
              )}
              <span>{m(chip.label)}</span>
            </button>
          ))}
        </div>
      ) : null}
      <form
        onSubmit={handleSubmit}
        className={cn(
          "flex items-center gap-2 border border-border/80 bg-card/95 px-3 py-1.5 focus-within:border-primary/70",
          isDocked
            ? "w-full rounded-xl shadow-sm"
            : "pointer-events-auto w-full max-w-xl rounded-2xl shadow-lg",
        )}
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <BotIcon className="size-3.5" />
        </span>

        {scopeLabel ? (
          <span className="inline-flex max-w-[180px] shrink-0 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono text-2xs text-primary">
            <span className="truncate">{scopeLabel}</span>
            {!activeArtboard && sourceHint ? (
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
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={
            activeArtboard
              ? gt`Tell the agent what to edit or create on this artboard…`
              : scopeLabel
                ? gt`Ask AI to edit ${{ scopeLabel }}…`
                : gt`Tell the agent what to edit on this page…`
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
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-2xs font-medium text-primary">
            <Loader2Icon className="size-3 animate-spin" />
            <T>Applying…</T>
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
