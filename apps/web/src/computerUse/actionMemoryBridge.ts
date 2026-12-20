import {
  lookupTarget,
  normalizeScopeKey,
  recordHit,
  recordMiss,
  rememberTarget,
  type ActionMemoryEntry,
  type ActionMemoryTarget,
} from "./actionMemory";

export interface PreviewActionOutcome {
  readonly action: string;
  readonly ok: boolean;
  readonly label?: string | undefined;
  readonly locator?: string | undefined;
  readonly selector?: string | undefined;
  readonly role?: string | undefined;
  readonly name?: string | undefined;
  readonly shortcut?: string | undefined;
  readonly hint?: string | undefined;
}

function extractTarget(outcome: PreviewActionOutcome): ActionMemoryTarget | null {
  const target: {
    locator?: string;
    selector?: string;
    role?: string;
    name?: string;
    shortcut?: string;
    hint?: string;
  } = {};
  if (outcome.locator?.trim()) target.locator = outcome.locator.trim();
  if (outcome.selector?.trim()) target.selector = outcome.selector.trim();
  if (outcome.role?.trim()) target.role = outcome.role.trim();
  if (outcome.name?.trim()) target.name = outcome.name.trim();
  if (outcome.shortcut?.trim()) target.shortcut = outcome.shortcut.trim();
  if (outcome.hint?.trim()) target.hint = outcome.hint.trim();

  if (!target.locator && !target.selector && !target.role && !target.name && !target.shortcut) {
    return null;
  }
  return target;
}

function deriveLabel(outcome: PreviewActionOutcome, target: ActionMemoryTarget | null): string {
  if (outcome.label?.trim()) return outcome.label.trim();
  if (target?.name) return `${outcome.action}:${target.name}`;
  if (target?.locator) return `${outcome.action}:${target.locator}`;
  if (target?.selector) return `${outcome.action}:${target.selector}`;
  if (target?.shortcut) return `${outcome.action}:${target.shortcut}`;
  return "";
}

function targetsEqual(a: ActionMemoryTarget, b: ActionMemoryTarget): boolean {
  return (
    a.locator === b.locator &&
    a.selector === b.selector &&
    a.role === b.role &&
    a.name === b.name &&
    a.shortcut === b.shortcut &&
    a.hint === b.hint
  );
}

export function resolveRememberedTarget(tabUrl: string, label: string): ActionMemoryTarget | null {
  const scope = normalizeScopeKey(tabUrl);
  if (!scope) return null;
  return lookupTarget(scope, label)?.target ?? null;
}

export function recordPreviewActionOutcome(
  tabUrl: string,
  outcome: PreviewActionOutcome,
): ActionMemoryEntry | null {
  const scope = normalizeScopeKey(tabUrl);
  if (!scope) return null;

  const target = extractTarget(outcome);
  const label = deriveLabel(outcome, target);
  if (!label) return null;

  if (!outcome.ok) {
    return recordMiss(scope, label);
  }

  if (!target) return null;

  const existing = lookupTarget(scope, label);
  if (existing && targetsEqual(existing.target, target)) {
    return recordHit(scope, label);
  }
  rememberTarget(scope, label, target);
  return recordHit(scope, label);
}

export function recordPreviewBatchOutcomes(
  tabUrl: string,
  steps: ReadonlyArray<PreviewActionOutcome>,
): { readonly hits: number; readonly misses: number } {
  let hits = 0;
  let misses = 0;
  for (const step of steps) {
    const scope = normalizeScopeKey(tabUrl);
    if (!scope) break;
    const target = extractTarget(step);
    const label = deriveLabel(step, target);
    if (!label) continue;
    if (step.ok) {
      if (recordPreviewActionOutcome(tabUrl, step) !== null) {
        hits += 1;
      }
    } else {
      const hadExisting = lookupTarget(scope, label) !== null;
      recordPreviewActionOutcome(tabUrl, step);
      if (hadExisting) {
        misses += 1;
      }
    }
  }
  return { hits, misses };
}
