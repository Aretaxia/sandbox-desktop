import { useNavigate } from "@tanstack/react-router";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { type StarterPreset } from "@t3tools/contracts";
import {
  BotIcon,
  CheckCircle2Icon,
  Code2Icon,
  LayoutGridIcon,
  NotebookPenIcon,
  PaletteIcon,
} from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { completeOnboarding } from "../../onboarding/firstRun";
import { setWorkspaceMode } from "../../extensions/extensionRuntime";
import { useUpdatePrimarySettings } from "../../hooks/useSettings";
import { useEnvironmentProviders, usePrimaryEnvironmentId } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

const STARTER_OPTIONS: ReadonlyArray<{
  readonly id: StarterPreset;
  readonly icon: typeof Code2Icon;
  readonly title: string;
  readonly description: string;
}> = [
  {
    id: "build",
    icon: Code2Icon,
    title: msg("Build"),
    description: msg("Projects, code threads, diffs, and terminals."),
  },
  {
    id: "design",
    icon: PaletteIcon,
    title: msg("Design"),
    description: msg("Visual artboards, components, and interactive layout."),
  },
  {
    id: "personal",
    icon: NotebookPenIcon,
    title: msg("Personal / Notes"),
    description: msg("Calm notepad, intent bar, and personal tools."),
  },
  {
    id: "blank",
    icon: LayoutGridIcon,
    title: msg("Blank"),
    description: msg("Minimal workspace with only the intent bar."),
  },
];

export function FirstRunOnboarding({
  initialPreset,
  onFinished,
}: {
  readonly initialPreset: StarterPreset | null;
  readonly onFinished?: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const providersByEnvironment = useEnvironmentProviders();
  const providers = primaryEnvironmentId
    ? (providersByEnvironment.get(primaryEnvironmentId) ?? [])
    : [];
  const updatePrimarySettings = useUpdatePrimarySettings();
  const installExtension = useAtomCommand(serverEnvironment.installExtension, {
    reportFailure: false,
  });
  const [selectedPreset, setSelectedPreset] = useState<StarterPreset>(initialPreset ?? "build");
  const [saving, setSaving] = useState(false);

  const readyProviders = providers.filter(
    (provider) => provider.enabled && provider.installed && provider.status === "ready",
  );
  const hasReadyProvider = readyProviders.length > 0;

  const finishOnboarding = async (preset: StarterPreset | null) => {
    if (saving) return;
    setSaving(true);
    try {
      if (preset !== null) {
        updatePrimarySettings({
          activeStarterPreset: preset,
          ...(preset === "blank" ? { shellOverrides: { showStarterCards: false } } : {}),
        });
        if (preset === "design" && primaryEnvironmentId) {
          const installed = await installExtension({
            environmentId: primaryEnvironmentId,
            input: { source: { kind: "catalog", extensionId: "sandbox.design" } },
          }).catch(() => undefined);
          if (installed?._tag === "Success") {
            setWorkspaceMode("design");
          }
        } else if (preset === "build") {
          setWorkspaceMode("code");
        }
      }
      await completeOnboarding();
      onFinished?.();
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-label={gt`First-run setup`}
      data-sandbox-first-run-onboarding=""
      className="rounded-2xl border border-border/75 bg-card/70 p-6 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <BotIcon className="size-4 text-primary" />
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              <T>Set up your Sandbox</T>
            </h2>
            <Badge size="sm" variant="secondary">
              <T>First run</T>
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            <T>
              Connect an AI provider and choose a starting vibe. You can reshape everything anytime.
            </T>
          </p>
        </div>

        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={saving}
          onClick={() => void finishOnboarding(null)}
        >
          <T>Skip for now</T>
        </Button>
      </div>

      <div className="mt-5 rounded-xl border border-border/70 bg-background/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <T>Step 1 · AI Provider</T>
            </div>
            {hasReadyProvider ? (
              <div className="mt-1 flex items-center gap-1.5 text-sm font-medium text-foreground">
                <CheckCircle2Icon className="size-4 shrink-0 text-success" />
                <span>
                  {gt`Ready: ${{
                    providers: readyProviders
                      .map((provider) => resolveProviderInstanceDisplayName(provider))
                      .join(", "),
                  }}`}
                </span>
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                <T>Connect Claude Code, Codex, Antigravity, or another provider to run agents.</T>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={hasReadyProvider ? "outline" : "default"}
              onClick={() => void navigate({ to: "/settings/providers" })}
            >
              {hasReadyProvider ? <T>Manage providers</T> : <T>Connect provider</T>}
            </Button>
            {!hasReadyProvider ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigate({ to: "/welcome" })}
              >
                <T>Guided wizard</T>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-4">
        <div className="mb-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          <T>Step 2 · Starter Vibe</T>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {STARTER_OPTIONS.map((option) => {
            const Icon = option.icon;
            const selected = selectedPreset === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedPreset(option.id)}
                className={cn(
                  "flex cursor-pointer flex-col items-start rounded-xl border p-3.5 text-left transition-colors outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  selected
                    ? "border-primary/60 bg-primary/8 text-foreground shadow-xs"
                    : "border-border/70 bg-background/60 text-foreground hover:border-border hover:bg-muted/40",
                )}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <Icon
                    className={cn("size-4", selected ? "text-primary" : "text-muted-foreground")}
                  />
                  {selected ? (
                    <Badge size="sm" variant="default">
                      <T>Selected</T>
                    </Badge>
                  ) : null}
                </div>
                <div className="mt-2.5 text-sm font-medium">{m(option.title)}</div>
                <p className="mt-0.5 text-xs text-muted-foreground">{m(option.description)}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          size="sm"
          disabled={saving}
          onClick={() => void finishOnboarding(selectedPreset)}
        >
          <T>Enter Sandbox</T>
        </Button>
      </div>
    </section>
  );
}
