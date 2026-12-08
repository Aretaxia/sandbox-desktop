import { useState } from "react";
import { LiveProp } from "../live-edit/live-fields";
import type { SourceLocation } from "../source-map/readSourceAttr";
import { useDesignDragMode, type DesignElementComputedStyles } from "./designWorkspaceStore";
import {
  clearRecentVisualEdits,
  useRecentVisualEdits,
  type VisualEditEntry,
} from "./recentVisualEdits";

export interface DesignInspectorBarProps {
  selectedKey?: string | null;
  selectedSource: SourceLocation | null;
  selectedLabel?: string | null;
  selectedDisplayName?: string | null;
  selectedComponentName?: string | null;
  selectedText?: string | null;
  selectedStyles?: DesignElementComputedStyles | null;
  selectedBreadcrumb?: ReadonlyArray<string>;
  pickActive?: boolean;
  activeWorkspaceRoot?: string | null;
  saveError?: string | null;
  onDismissSaveError?: () => void;
  gitDiffSummary?: string | null;
  onRefreshDiff?: () => void;
  onPickElement?: () => void;
  onApplyCss?: (css: Record<string, string>, summary: string) => void;
  onApplyStyle?: (prop: LiveProp, value: string) => void;
  onApplyText?: (nextText: string) => void;
  onReorderSibling?: (direction: "up" | "down") => void;
  onClose?: () => void;
}

type InspectorTab = "properties" | "changes";

const FONT_SIZE_OPTIONS = [
  "12px",
  "14px",
  "16px",
  "18px",
  "20px",
  "24px",
  "30px",
  "36px",
  "48px",
  "60px",
] as const;

const FONT_WEIGHT_OPTIONS = [
  { value: "300", label: "Light (300)" },
  { value: "400", label: "Normal (400)" },
  { value: "500", label: "Medium (500)" },
  { value: "600", label: "Semibold (600)" },
  { value: "700", label: "Bold (700)" },
  { value: "800", label: "Extrabold (800)" },
] as const;

const SPACE_OPTIONS = ["0px", "4px", "8px", "12px", "16px", "24px", "32px", "48px"] as const;
const RADIUS_OPTIONS = ["0px", "4px", "6px", "8px", "12px", "16px", "9999px"] as const;
const OPACITY_OPTIONS = [
  { value: "1", label: "100%" },
  { value: "0.9", label: "90%" },
  { value: "0.75", label: "75%" },
  { value: "0.5", label: "50%" },
  { value: "0.25", label: "25%" },
  { value: "0", label: "0%" },
] as const;
const WIDTH_OPTIONS = ["auto", "100%", "fit-content", "50%", "240px", "360px", "480px"] as const;
const HEIGHT_OPTIONS = ["auto", "100%", "fit-content", "32px", "48px", "96px", "160px"] as const;

function normalizePx(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return `${Math.round(parsed)}px`;
}

function normalizeWeight(raw: string | undefined): string {
  if (!raw) return "400";
  const numeric = Number.parseInt(raw, 10);
  if (!Number.isFinite(numeric)) {
    const lower = raw.toLowerCase();
    if (lower === "bold") return "700";
    if (lower === "normal") return "400";
    return "500";
  }
  if (numeric <= 350) return "300";
  if (numeric <= 450) return "400";
  if (numeric <= 550) return "500";
  if (numeric <= 650) return "600";
  if (numeric <= 750) return "700";
  return "800";
}

function normalizeOpacity(raw: string | undefined): string {
  const num = raw ? Number.parseFloat(raw) : 1;
  if (!Number.isFinite(num)) return "1";
  let closest = "1";
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const opt of OPACITY_OPTIONS) {
    const diff = Math.abs(Number.parseFloat(opt.value) - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = opt.value;
    }
  }
  return closest;
}

function normalizeRadius(raw: string | undefined): string {
  if (!raw) return "0px";
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num)) return "0px";
  if (num >= 999) return "9999px";
  return `${Math.round(num)}px`;
}

function normalizeHex(raw: string | undefined, fallback: string): string {
  if (!raw || raw === "transparent") return fallback;
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : fallback;
}

function withCurrentOption(presets: ReadonlyArray<string>, current: string): ReadonlyArray<string> {
  return presets.includes(current) ? presets : [current, ...presets];
}

export function DesignInspectorBar({
  selectedKey,
  selectedSource,
  selectedLabel,
  selectedDisplayName,
  selectedComponentName,
  selectedText,
  selectedStyles,
  selectedBreadcrumb,
  pickActive,
  activeWorkspaceRoot,
  saveError,
  onDismissSaveError,
  gitDiffSummary,
  onRefreshDiff,
  onPickElement,
  onApplyCss,
  onApplyStyle,
  onApplyText,
  onReorderSibling,
}: DesignInspectorBarProps) {
  const dragMode = useDesignDragMode();
  const [activeTab, setActiveTab] = useState<InspectorTab>("properties");
  const [textDraft, setTextDraft] = useState(selectedText ?? "");
  const [widthVal, setWidthVal] = useState(selectedStyles?.width ?? "auto");
  const [heightVal, setHeightVal] = useState(selectedStyles?.height ?? "auto");
  const [fontSize, setFontSize] = useState(normalizePx(selectedStyles?.fontSize, "16px"));
  const [fontWeight, setFontWeight] = useState(normalizeWeight(selectedStyles?.fontWeight));
  const [padding, setPadding] = useState(normalizePx(selectedStyles?.padding, "0px"));
  const [margin, setMargin] = useState(normalizePx(selectedStyles?.margin, "0px"));
  const [gap, setGap] = useState(normalizePx(selectedStyles?.gap, "0px"));
  const [color, setColor] = useState(normalizeHex(selectedStyles?.color, "#ffffff"));
  const [fill, setFill] = useState(
    selectedStyles?.backgroundColor && selectedStyles.backgroundColor !== "transparent"
      ? normalizeHex(selectedStyles.backgroundColor, "#000000")
      : "transparent",
  );
  const [radius, setRadius] = useState(normalizeRadius(selectedStyles?.borderRadius));
  const [opacity, setOpacity] = useState(normalizeOpacity(selectedStyles?.opacity));
  const [offsetX, setOffsetX] = useState(String(selectedStyles?.translateX ?? 0));
  const [offsetY, setOffsetY] = useState(String(selectedStyles?.translateY ?? 0));

  const syncSignature = `${selectedKey ?? ""}|${selectedText ?? ""}|${selectedStyles?.fontSize ?? ""}|${selectedStyles?.fontWeight ?? ""}|${selectedStyles?.color ?? ""}|${selectedStyles?.backgroundColor ?? ""}|${selectedStyles?.padding ?? ""}|${selectedStyles?.margin ?? ""}|${selectedStyles?.gap ?? ""}|${selectedStyles?.borderRadius ?? ""}|${selectedStyles?.opacity ?? ""}|${selectedStyles?.width ?? ""}|${selectedStyles?.height ?? ""}|${selectedStyles?.translateX ?? 0}|${selectedStyles?.translateY ?? 0}`;
  const [prevSyncSignature, setPrevSyncSignature] = useState(syncSignature);
  if (syncSignature !== prevSyncSignature) {
    setPrevSyncSignature(syncSignature);
    setTextDraft(selectedText ?? "");
    setWidthVal(selectedStyles?.width ?? "auto");
    setHeightVal(selectedStyles?.height ?? "auto");
    setFontSize(normalizePx(selectedStyles?.fontSize, "16px"));
    setFontWeight(normalizeWeight(selectedStyles?.fontWeight));
    setPadding(normalizePx(selectedStyles?.padding, "0px"));
    setMargin(normalizePx(selectedStyles?.margin, "0px"));
    setGap(normalizePx(selectedStyles?.gap, "0px"));
    setColor(normalizeHex(selectedStyles?.color, "#ffffff"));
    setFill(
      selectedStyles?.backgroundColor && selectedStyles.backgroundColor !== "transparent"
        ? normalizeHex(selectedStyles.backgroundColor, "#000000")
        : "transparent",
    );
    setRadius(normalizeRadius(selectedStyles?.borderRadius));
    setOpacity(normalizeOpacity(selectedStyles?.opacity));
    setOffsetX(String(selectedStyles?.translateX ?? 0));
    setOffsetY(String(selectedStyles?.translateY ?? 0));
  }

  const recent: ReadonlyArray<VisualEditEntry> = useRecentVisualEdits();

  const applyCssOrStyle = (css: Record<string, string>, summary: string, fallback?: () => void) => {
    if (onApplyCss) {
      onApplyCss(css, summary);
      return;
    }
    fallback?.();
  };

  const commitOffset = (nextX: string, nextY: string) => {
    const xNum = Number.parseInt(nextX, 10);
    const yNum = Number.parseInt(nextY, 10);
    const safeX = Number.isFinite(xNum) ? xNum : 0;
    const safeY = Number.isFinite(yNum) ? yNum : 0;
    setOffsetX(String(safeX));
    setOffsetY(String(safeY));
    if (safeX === 0 && safeY === 0) {
      applyCssOrStyle({ transform: "" }, "reset position");
    } else {
      applyCssOrStyle(
        { transform: `translate(${safeX}px, ${safeY}px)` },
        `move (${safeX}px, ${safeY}px)`,
      );
    }
  };

  const sizeOptions = withCurrentOption(FONT_SIZE_OPTIONS, fontSize);
  const padOptions = withCurrentOption(SPACE_OPTIONS, padding);
  const marginOptions = withCurrentOption(SPACE_OPTIONS, margin);
  const gapOptions = withCurrentOption(SPACE_OPTIONS, gap);
  const radiusOptions = withCurrentOption(RADIUS_OPTIONS, radius);
  const widthOptions = withCurrentOption(WIDTH_OPTIONS, widthVal);
  const heightOptions = withCurrentOption(HEIGHT_OPTIONS, heightVal);

  const workspaceFolderName = activeWorkspaceRoot
    ? activeWorkspaceRoot
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .pop() || activeWorkspaceRoot
    : null;

  return (
    <aside
      data-sandbox-design-bar
      aria-label="Design inspector"
      className="flex w-72 shrink-0 flex-col overflow-hidden border-l border-border/70 bg-background/95 text-xs"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
        <div
          role="tablist"
          aria-label="Inspector tabs"
          className="inline-flex rounded-md border border-border/70 bg-muted/40 p-0.5 text-[11px] font-medium"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "properties"}
            onClick={() => setActiveTab("properties")}
            className={`rounded px-2 py-0.5 transition-colors ${
              activeTab === "properties"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Properties
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "changes"}
            onClick={() => setActiveTab("changes")}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors ${
              activeTab === "changes"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <span>Changes</span>
            {recent.length > 0 ? (
              <span className="rounded-full bg-primary/15 px-1 text-[10px] font-semibold text-primary">
                {recent.length}
              </span>
            ) : null}
          </button>
        </div>
        <span
          aria-label={activeWorkspaceRoot ?? "No workspace folder linked"}
          className={`truncate font-mono text-[10px] ${
            workspaceFolderName ? "text-muted-foreground" : "text-warning-foreground"
          }`}
        >
          {workspaceFolderName ?? "No workspace"}
        </span>
      </div>

      {saveError ? (
        <div
          role="alert"
          data-sandbox-design-save-error
          className="flex items-start justify-between gap-2 border-b border-warning/40 bg-warning-surface px-3 py-2 text-[11px] leading-snug text-warning-foreground"
        >
          <span className="min-w-0 break-words">{saveError}</span>
          {onDismissSaveError ? (
            <button
              type="button"
              onClick={onDismissSaveError}
              aria-label="Dismiss save warning"
              className="shrink-0 rounded px-1 text-[10px] font-medium opacity-75 hover:opacity-100"
            >
              ×
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
        {activeTab === "properties" ? (
          <>
            <button
              type="button"
              onClick={onPickElement}
              className={`inline-flex h-7.5 w-full items-center justify-center rounded-lg border px-2 font-medium transition-colors ${
                pickActive
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-muted/50 text-foreground hover:bg-muted"
              }`}
            >
              {pickActive ? "Picking… (Esc)" : "Select Element on Canvas"}
            </button>

            <div className="flex flex-col gap-1 rounded-lg border border-border/70 bg-card/70 px-2.5 py-2">
              {selectedBreadcrumb && selectedBreadcrumb.length > 0 ? (
                <div className="truncate font-mono text-[10px] text-muted-foreground">
                  {selectedBreadcrumb.join(" › ")}
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-[11px] font-semibold text-foreground">
                  {selectedDisplayName || selectedLabel || "No element selected"}
                </span>
                {selectedComponentName ? (
                  <span className="shrink-0 rounded bg-primary/12 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                    &lt;{selectedComponentName}&gt;
                  </span>
                ) : null}
              </div>
              {selectedLabel && selectedDisplayName && selectedLabel !== selectedDisplayName ? (
                <div className="truncate font-mono text-[10px] text-muted-foreground">
                  {selectedLabel}
                </div>
              ) : null}
              {selectedSource ? (
                <div className="truncate font-mono text-[10px] text-primary">
                  {selectedSource.file.split("/").pop()}:{selectedSource.line}
                </div>
              ) : null}
            </div>

            <form
              className="flex flex-col gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (textDraft.trim()) onApplyText?.(textDraft);
              }}
            >
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Content
              </span>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={textDraft}
                  onChange={(e) => setTextDraft(e.target.value)}
                  placeholder="Edit text & press Enter…"
                  aria-label="Inline text edit"
                  className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={!textDraft.trim()}
                  className="h-7 shrink-0 rounded border border-border bg-muted/50 px-2 text-[11px] font-medium text-foreground hover:bg-muted disabled:opacity-40"
                >
                  Apply
                </button>
              </div>
            </form>

            <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Typography
              </span>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Size</span>
                  <select
                    aria-label="Font size"
                    value={fontSize}
                    onChange={(e) => {
                      const next = e.target.value;
                      setFontSize(next);
                      applyCssOrStyle({ "font-size": next }, `font-size -> ${next}`, () =>
                        onApplyStyle?.(LiveProp.FontSize, `[${next}]`),
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
                  >
                    {sizeOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Weight</span>
                  <select
                    aria-label="Font weight"
                    value={fontWeight}
                    onChange={(e) => {
                      const next = e.target.value;
                      setFontWeight(next);
                      applyCssOrStyle({ "font-weight": next }, `font-weight -> ${next}`, () =>
                        onApplyStyle?.(LiveProp.FontWeight, `[${next}]`),
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
                  >
                    {FONT_WEIGHT_OPTIONS.map((w) => (
                      <option key={w.value} value={w.value}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Position &amp; Order
                </span>
                {Number(offsetX) !== 0 || Number(offsetY) !== 0 ? (
                  <button
                    type="button"
                    data-sandbox-reset-xy
                    onClick={() => commitOffset("0", "0")}
                    className="rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10 hover:underline"
                  >
                    Reset X/Y
                  </button>
                ) : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-1.5 rounded border border-border bg-background px-2 text-[11px] text-muted-foreground">
                  <span className="font-mono text-[10px]">X</span>
                  <input
                    type="number"
                    aria-label="Offset X (px)"
                    value={offsetX}
                    onChange={(e) => setOffsetX(e.target.value)}
                    onBlur={(e) => commitOffset(e.target.value, offsetY)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitOffset(offsetX, offsetY);
                    }}
                    className="h-7 min-w-0 flex-1 bg-transparent font-mono text-[11px] text-foreground outline-none"
                  />
                </label>
                <label className="flex items-center gap-1.5 rounded border border-border bg-background px-2 text-[11px] text-muted-foreground">
                  <span className="font-mono text-[10px]">Y</span>
                  <input
                    type="number"
                    aria-label="Offset Y (px)"
                    value={offsetY}
                    onChange={(e) => setOffsetY(e.target.value)}
                    onBlur={(e) => commitOffset(offsetX, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitOffset(offsetX, offsetY);
                    }}
                    className="h-7 min-w-0 flex-1 bg-transparent font-mono text-[11px] text-foreground outline-none"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-muted-foreground">
                  {dragMode === "blocks"
                    ? "Drag inside container to reorder, or use ↑ ↓"
                    : "Drag selected box freely (X/Y), or reorder"}
                </span>
                <div className="inline-flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onReorderSibling?.("up")}
                    aria-label="Move sibling up"
                    className="h-6 rounded border border-border bg-background px-2 text-[11px] hover:bg-muted"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => onReorderSibling?.("down")}
                    aria-label="Move sibling down"
                    className="h-6 rounded border border-border bg-background px-2 text-[11px] hover:bg-muted"
                  >
                    ↓
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Size
              </span>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Width</span>
                  <select
                    aria-label="Width"
                    value={widthVal}
                    onChange={(e) => {
                      const next = e.target.value;
                      setWidthVal(next);
                      applyCssOrStyle({ width: next }, `width -> ${next}`, () =>
                        onApplyStyle?.(LiveProp.Class, `w-[${next}]`),
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
                  >
                    {widthOptions.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Height</span>
                  <select
                    aria-label="Height"
                    value={heightVal}
                    onChange={(e) => {
                      const next = e.target.value;
                      setHeightVal(next);
                      applyCssOrStyle({ height: next }, `height -> ${next}`, () =>
                        onApplyStyle?.(LiveProp.Class, `h-[${next}]`),
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
                  >
                    {heightOptions.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Spacing
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Pad</span>
                  <select
                    aria-label="Padding"
                    value={padding}
                    onChange={(e) => {
                      const next = e.target.value;
                      setPadding(next);
                      applyCssOrStyle({ padding: next }, `padding -> ${next}`, () =>
                        onApplyStyle?.(LiveProp.Padding, `[${next}]`),
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1 text-[11px] text-foreground"
                  >
                    {padOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Margin</span>
                  <select
                    aria-label="Margin"
                    value={margin}
                    onChange={(e) => {
                      const next = e.target.value;
                      setMargin(next);
                      applyCssOrStyle({ margin: next }, `margin -> ${next}`, () =>
                        onApplyStyle?.(LiveProp.Margin, `[${next}]`),
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1 text-[11px] text-foreground"
                  >
                    {marginOptions.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Gap</span>
                  <select
                    aria-label="Gap"
                    value={gap}
                    onChange={(e) => {
                      const next = e.target.value;
                      setGap(next);
                      applyCssOrStyle({ gap: next }, `gap -> ${next}`, () =>
                        onApplyStyle?.(LiveProp.Gap, `[${next}]`),
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1 text-[11px] text-foreground"
                  >
                    {gapOptions.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 border-t border-border/50 pt-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Appearance
              </span>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Color</span>
                  <div className="flex h-7 items-center gap-1.5 rounded border border-border bg-background px-1.5">
                    <input
                      type="color"
                      aria-label="Text color"
                      value={color}
                      onChange={(e) => {
                        const next = e.target.value;
                        setColor(next);
                        applyCssOrStyle({ color: next }, `color -> ${next}`);
                      }}
                      className="size-4 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span className="truncate font-mono text-[10px] text-foreground">{color}</span>
                  </div>
                </label>

                <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <div className="flex items-center justify-between">
                    <span>Fill</span>
                    {fill !== "transparent" ? (
                      <button
                        type="button"
                        onClick={() => {
                          setFill("transparent");
                          applyCssOrStyle({ "background-color": "transparent" }, "clear fill");
                        }}
                        className="text-[10px] text-primary hover:underline"
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                  <label className="flex h-7 cursor-pointer items-center gap-1.5 rounded border border-border bg-background px-1.5">
                    <input
                      type="color"
                      aria-label="Background fill"
                      value={fill === "transparent" ? "#000000" : fill}
                      onChange={(e) => {
                        const next = e.target.value;
                        setFill(next);
                        applyCssOrStyle({ "background-color": next }, `fill -> ${next}`);
                      }}
                      className="size-4 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span className="truncate font-mono text-[10px] text-foreground">
                      {fill === "transparent" ? "None" : fill}
                    </span>
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Radius</span>
                  <select
                    aria-label="Border radius"
                    value={radius}
                    onChange={(e) => {
                      const next = e.target.value;
                      setRadius(next);
                      applyCssOrStyle({ "border-radius": next }, `radius -> ${next}`, () =>
                        onApplyStyle?.(LiveProp.Radius, `[${next}]`),
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
                  >
                    {radiusOptions.map((r) => (
                      <option key={r} value={r}>
                        {r === "9999px" ? "Full (9999px)" : r}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                  <span>Opacity</span>
                  <select
                    aria-label="Opacity"
                    value={opacity}
                    onChange={(e) => {
                      const next = e.target.value;
                      setOpacity(next);
                      applyCssOrStyle(
                        { opacity: next },
                        `opacity -> ${Math.round(Number(next) * 100)}%`,
                      );
                    }}
                    className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
                  >
                    {OPACITY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Visual Edits ({recent.length})
              </span>
              <div className="flex items-center gap-2">
                {onRefreshDiff ? (
                  <button
                    type="button"
                    onClick={onRefreshDiff}
                    className="text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Refresh
                  </button>
                ) : null}
                {recent.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => clearRecentVisualEdits()}
                    className="text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
            {recent.length > 0 ? (
              <ul className="space-y-1.5 text-[11px]">
                {recent.map((item) => (
                  <li
                    key={item.id}
                    className="rounded-md border border-border/60 bg-muted/20 px-2 py-1.5"
                  >
                    <div className="truncate font-mono text-[10px] text-primary">
                      {item.file.split("/").pop()}:{item.line}
                    </div>
                    <div className="mt-0.5 text-foreground">{item.summary}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-md border border-dashed border-border/70 bg-muted/20 px-3 py-5 text-center text-[11px] text-muted-foreground">
                No visual edits recorded yet. Adjust a property or prompt the AI to see live
                changes.
              </div>
            )}
            {gitDiffSummary ? (
              <div className="flex flex-col gap-1 border-t border-border/60 pt-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Live Git Diff
                </span>
                <pre className="max-h-64 overflow-auto rounded-md border border-border/60 bg-muted/30 p-2 font-mono text-[10px] leading-relaxed">
                  {(() => {
                    let offset = 0;
                    return gitDiffSummary.split("\n").map((line) => {
                      const lineKey = offset;
                      offset += line.length + 1;
                      const tone =
                        line.startsWith("+") && !line.startsWith("+++")
                          ? "text-emerald-500"
                          : line.startsWith("-") && !line.startsWith("---")
                            ? "text-rose-500"
                            : line.startsWith("@@") || line.startsWith("diff --git")
                              ? "text-sky-500"
                              : "text-muted-foreground";
                      return (
                        <span key={lineKey} className={`block whitespace-pre ${tone}`}>
                          {line || " "}
                        </span>
                      );
                    });
                  })()}
                </pre>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}

export default DesignInspectorBar;
