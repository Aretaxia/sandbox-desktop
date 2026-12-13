import { useSyncExternalStore } from "react";

export interface VisualEditEntry {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly summary: string;
  readonly technicalSummary?: string;
  readonly elementLabel?: string;
  readonly timestamp: number;
}

const MAX_RECENT_EDITS = 10;
const DEFAULT_SCOPE_KEY = "__default__";
let currentScopeKey = DEFAULT_SCOPE_KEY;
const editsByScope = new Map<string, ReadonlyArray<VisualEditEntry>>();
let recentEdits: ReadonlyArray<VisualEditEntry> = [];
const listeners = new Set<() => void>();

function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function formatReadableDesignPhrase(rawSummary: string): string {
  const trimmed = rawSummary.trim();
  const lower = trimmed.toLowerCase();

  if (lower === "clear fill") return "removed background color";
  if (lower === "reset transform" || lower === "reset position") {
    return "reset position and rotation";
  }
  if (lower === "duplicate element") return "duplicated element";
  if (lower === "delete element") return "deleted element";
  if (lower === "hide element") return "hid element";
  if (lower === "show element") return "made element visible";
  if (lower === "reorder sibling up") return "moved earlier in its section";
  if (lower === "reorder sibling down") return "moved later in its section";
  if (lower.startsWith("reorder block ")) return "reordered inside its container";

  const textMatch = /^edit text ->\s*(.+)$/i.exec(trimmed);
  if (textMatch?.[1]) return `changed text to ${textMatch[1]}`;

  const moveMatch = /^move \(([^)]+)\)$/i.exec(trimmed);
  if (moveMatch?.[1]) return `nudged position (${moveMatch[1]})`;

  const arrow = /^([a-z-]+)\s*->\s*(.+)$/i.exec(trimmed);
  if (!arrow) return trimmed;
  const prop = (arrow[1] ?? "").toLowerCase();
  const val = (arrow[2] ?? "").trim();

  switch (prop) {
    case "padding":
      return val === "0px" ? "removed inner spacing" : `set inner spacing to ${val}`;
    case "padding-x":
      return `set horizontal inner spacing to ${val}`;
    case "padding-y":
      return `set vertical inner spacing to ${val}`;
    case "margin":
      return val === "0px" ? "removed outer spacing" : `set outer spacing to ${val}`;
    case "margin-x":
      return `set horizontal outer spacing to ${val}`;
    case "margin-y":
      return `set vertical outer spacing to ${val}`;
    case "gap":
      return val === "0px" ? "removed spacing between items" : `set item spacing to ${val}`;
    case "width":
      if (val === "100%") return "stretched to full width";
      if (val === "auto") return "reset width to auto";
      return `set width to ${val}`;
    case "height":
      if (val === "100%") return "stretched to full height";
      if (val === "auto") return "reset height to auto";
      return `set height to ${val}`;
    case "font-family":
      return `changed font to ${val}`;
    case "font-size":
      return `changed text size to ${val}`;
    case "font-weight":
      if (val === "700" || val === "800") return "made text bold";
      if (val === "500" || val === "600") return "made text medium weight";
      if (val === "300") return "made text light";
      return "reset text weight to normal";
    case "line-height":
      return `set line spacing to ${val}`;
    case "letter-spacing":
      return `set letter spacing to ${val}`;
    case "text-align":
      return val === "center" ? "centered text" : `aligned text ${val}`;
    case "color":
      return `changed text color to ${val}`;
    case "fill":
      return `changed background color to ${val}`;
    case "border-width":
      return val === "0px" ? "removed border" : `set border thickness to ${val}`;
    case "border-color":
      return `changed border color to ${val}`;
    case "shadow":
      return val === "none" ? "removed shadow" : `applied ${val} shadow`;
    case "radius":
      if (val === "9999px") return "made corners pill-shaped";
      if (val === "0px") return "made corners square";
      return `rounded corners to ${val}`;
    case "opacity":
      return `set visibility to ${val}`;
    case "display":
      return `switched layout to ${val}`;
    case "flex-direction":
      return val === "column" ? "stacked items vertically" : "arranged items side by side";
    case "flex-wrap":
      return val === "wrap" ? "enabled item wrapping" : "disabled item wrapping";
    case "grid-cols":
      return `set grid to ${val}`;
    case "object-fit":
      return `set image fit to ${val}`;
    case "overflow":
      return val === "hidden" ? "clipped overflowing content" : `set overflow to ${val}`;
    case "align":
      return `aligned items (${val})`;
    case "justify":
      return `spaced items (${val})`;
    case "position":
      return `set positioning to ${val}`;
    case "transform":
      return `adjusted position/scale (${val})`;
    case "remove-class":
      return `removed class ${val}`;
    default:
      return trimmed;
  }
}

export function humanizeDesignChange(rawSummary: string, elementLabel?: string | null): string {
  const phrase = formatReadableDesignPhrase(rawSummary);
  const label = elementLabel?.trim();
  return label ? `${label}: ${phrase}` : capitalize(phrase);
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recordVisualEdit(
  entry: Omit<VisualEditEntry, "id" | "timestamp">,
): VisualEditEntry {
  const next: VisualEditEntry = {
    ...entry,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
  };
  recentEdits = [next, ...recentEdits].slice(0, MAX_RECENT_EDITS);
  editsByScope.set(currentScopeKey, recentEdits);
  emit();
  return next;
}

export function getRecentVisualEdits(): ReadonlyArray<VisualEditEntry> {
  return recentEdits;
}

export function useRecentVisualEdits(): ReadonlyArray<VisualEditEntry> {
  return useSyncExternalStore(subscribe, getRecentVisualEdits, getRecentVisualEdits);
}

export function clearRecentVisualEdits(): void {
  recentEdits = [];
  editsByScope.set(currentScopeKey, recentEdits);
  emit();
}

export function setRecentVisualEditsScope(scopeKey: string | null): void {
  const nextKey = scopeKey?.trim() || DEFAULT_SCOPE_KEY;
  if (nextKey === currentScopeKey) return;
  editsByScope.set(currentScopeKey, recentEdits);
  currentScopeKey = nextKey;
  recentEdits = editsByScope.get(nextKey) ?? [];
  emit();
}

export function formatRecentVisualEditsContext(): string | null {
  if (recentEdits.length === 0) return null;
  const lines = recentEdits.map((e) => `- \`${e.file}:${e.line}\`: ${e.summary}`);
  return `Recent Visual Edits:\n${lines.join("\n")}`;
}
