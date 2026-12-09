import { type ReactNode, useState } from "react";
import {
  Gesture,
  Nudge,
  type Range,
  gestureOf,
  nudged,
  precisionOf,
  scrubbed,
} from "../inspector/number-field";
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
type LayoutDisplay = "block" | "flex" | "grid";
type FlexDirection = "row" | "column";
type PositionMode = "relative" | "absolute" | "sticky";

const FONT_WEIGHT_OPTIONS = [
  { value: "300", label: "Light (300)" },
  { value: "400", label: "Normal (400)" },
  { value: "500", label: "Medium (500)" },
  { value: "600", label: "Semibold (600)" },
  { value: "700", label: "Bold (700)" },
  { value: "800", label: "Extrabold (800)" },
] as const;

const ALIGN_OPTIONS = [
  { value: "flex-start", label: "Start" },
  { value: "center", label: "Center" },
  { value: "flex-end", label: "End" },
  { value: "stretch", label: "Stretch" },
] as const;

const JUSTIFY_OPTIONS = [
  { value: "flex-start", label: "Start" },
  { value: "center", label: "Center" },
  { value: "space-between", label: "Between" },
  { value: "flex-end", label: "End" },
] as const;

const PX_NON_NEGATIVE: Range = { min: 0, max: 2000, step: 1 };
const PX_SIGNED: Range = { min: -2000, max: 2000, step: 1 };
const FONT_SIZE_RANGE: Range = { min: 8, max: 160, step: 1 };
const RADIUS_RANGE: Range = { min: 0, max: 999, step: 1 };
const OPACITY_PCT_RANGE: Range = { min: 0, max: 100, step: 5 };
const SCALE_PCT_RANGE: Range = { min: 10, max: 300, step: 5 };
const ROTATE_DEG_RANGE: Range = { min: -360, max: 360, step: 1 };

function normalizePx(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return `${Math.round(parsed)}px`;
}

function normalizeSizeValue(raw: string | undefined): string {
  if (!raw) return "auto";
  const trimmed = raw.trim();
  if (trimmed === "auto" || trimmed === "fit-content" || trimmed.endsWith("%")) {
    return trimmed;
  }
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? `${Math.round(parsed)}px` : trimmed;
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

function normalizeOpacityPct(raw: string | undefined): string {
  const num = raw ? Number.parseFloat(raw) : 1;
  if (!Number.isFinite(num)) return "100";
  return String(Math.round(Math.min(1, Math.max(0, num)) * 100));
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

function parseLeadingNumber(raw: string): number | null {
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatWithUnit(raw: string, defaultUnit: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return `0${defaultUnit}`;
  if (/^(auto|fit-content|min-content|max-content)$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/[a-z%]+$/i.test(trimmed)) return trimmed;
  const num = Number.parseFloat(trimmed);
  if (!Number.isFinite(num)) return trimmed;
  return `${Math.round(num)}${defaultUnit}`;
}

function buildTransformValue(
  x: number,
  y: number,
  scalePct: number,
  rotateDeg: number,
): string | null {
  const parts: string[] = [];
  if (x !== 0 || y !== 0) parts.push(`translate(${x}px, ${y}px)`);
  if (scalePct !== 100) parts.push(`scale(${Number((scalePct / 100).toFixed(2))})`);
  if (rotateDeg !== 0) parts.push(`rotate(${rotateDeg}deg)`);
  return parts.length > 0 ? parts.join(" ") : null;
}

function isTextLikeElement(
  selectedLabel: string | null | undefined,
  selectedText: string | null | undefined,
): boolean {
  if (selectedText && selectedText.trim().length > 0) return true;
  if (!selectedLabel) return false;
  return /^(h[1-6]|p|span|a|button|label|strong|em|small|li)$/i.test(selectedLabel.trim());
}

interface AxisScrubberInputProps {
  axis: string;
  ariaLabel: string;
  value: string;
  unit?: string;
  range: Range;
  keywords?: ReadonlyArray<string>;
  onCommit: (nextValue: string) => void;
}

function AxisScrubberInput({
  axis,
  ariaLabel,
  value,
  unit = "px",
  range,
  keywords,
  onCommit,
}: AxisScrubberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const displayValue = draft ?? value;

  const commitDraft = (raw: string) => {
    setDraft(null);
    const formatted = formatWithUnit(raw, unit);
    if (formatted !== value) {
      onCommit(formatted);
    }
  };

  const handleLabelPointerDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startValue = parseLeadingNumber(value) ?? 0;
    let latest = startValue;
    let didScrub = false;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!didScrub && gestureOf(dx) !== Gesture.Scrub) return;
      didScrub = true;
      setScrubbing(true);
      latest = scrubbed(startValue, dx, range, precisionOf(moveEvent));
      setDraft(`${Math.round(latest)}${unit}`);
    };

    const finish = () => {
      target.removeEventListener("pointermove", handleMove);
      target.removeEventListener("pointerup", finish);
      target.removeEventListener("pointercancel", finish);
      setScrubbing(false);
      if (didScrub) {
        const nextStr = `${Math.round(latest)}${unit}`;
        setDraft(null);
        if (nextStr !== value) onCommit(nextStr);
      }
    };

    target.addEventListener("pointermove", handleMove);
    target.addEventListener("pointerup", finish);
    target.addEventListener("pointercancel", finish);
  };

  return (
    <div
      className={`flex h-7 items-center rounded border bg-background transition-colors ${
        scrubbing
          ? "border-primary ring-1 ring-primary/30"
          : "border-border focus-within:border-primary"
      }`}
    >
      <span
        onPointerDown={handleLabelPointerDown}
        className="flex h-full shrink-0 cursor-ew-resize select-none items-center border-r border-border/60 bg-muted/35 px-1.5 font-mono text-[10px] font-medium text-muted-foreground hover:text-foreground"
      >
        {axis}
      </span>
      <input
        type="text"
        aria-label={ariaLabel}
        value={displayValue}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commitDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
            return;
          }
          if (e.key === "Escape") {
            setDraft(null);
            e.currentTarget.blur();
            return;
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const current = parseLeadingNumber(displayValue) ?? 0;
            const next = nudged(
              current,
              e.key === "ArrowUp" ? Nudge.Up : Nudge.Down,
              precisionOf(e),
              range,
            );
            const nextStr = `${Math.round(next)}${unit}`;
            setDraft(null);
            onCommit(nextStr);
          }
        }}
        className="h-full min-w-0 flex-1 bg-transparent px-1.5 font-mono text-[11px] text-foreground outline-none"
      />
      {keywords && keywords.length > 0 ? (
        <select
          aria-label={`${ariaLabel} preset`}
          value={keywords.includes(value) ? value : ""}
          onChange={(e) => {
            if (!e.target.value) return;
            setDraft(null);
            onCommit(e.target.value);
          }}
          className="h-full w-4 shrink-0 cursor-pointer border-l border-border/50 bg-transparent text-[10px] text-muted-foreground outline-none"
        >
          <option value="" disabled>
            ▾
          </option>
          {keywords.map((kw) => (
            <option key={kw} value={kw}>
              {kw}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

interface CollapsibleSectionProps {
  title: string;
  defaultOpen?: boolean;
  active?: boolean;
  rightSlot?: ReactNode;
  children: ReactNode;
}

function CollapsibleSection({
  title,
  defaultOpen = true,
  active = false,
  rightSlot,
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="flex flex-col border-t border-border/50 pt-2">
      <div className="flex items-center justify-between gap-1 pb-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-left text-[10px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground"
        >
          <span className="inline-block w-2.5 font-mono text-[9px]">{open ? "▾" : "▸"}</span>
          <span>{title}</span>
          {active ? <span className="size-1.5 rounded-full bg-primary" /> : null}
        </button>
        {rightSlot}
      </div>
      {open ? <div className="flex flex-col gap-2">{children}</div> : null}
    </section>
  );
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
  const [showCodeDiff, setShowCodeDiff] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>("properties");
  const [textDraft, setTextDraft] = useState(selectedText ?? "");
  const [layoutDisplay, setLayoutDisplay] = useState<LayoutDisplay>("block");
  const [flexDirection, setFlexDirection] = useState<FlexDirection>("row");
  const [alignItems, setAlignItems] = useState("center");
  const [justifyContent, setJustifyContent] = useState("flex-start");
  const [positionMode, setPositionMode] = useState<PositionMode>("relative");
  const [widthVal, setWidthVal] = useState(normalizeSizeValue(selectedStyles?.width));
  const [heightVal, setHeightVal] = useState(normalizeSizeValue(selectedStyles?.height));
  const [fontSize, setFontSize] = useState(normalizePx(selectedStyles?.fontSize, "16px"));
  const [fontWeight, setFontWeight] = useState(normalizeWeight(selectedStyles?.fontWeight));
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("left");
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
  const [opacityPct, setOpacityPct] = useState(normalizeOpacityPct(selectedStyles?.opacity));
  const [offsetX, setOffsetX] = useState(String(selectedStyles?.translateX ?? 0));
  const [offsetY, setOffsetY] = useState(String(selectedStyles?.translateY ?? 0));
  const [scalePct, setScalePct] = useState("100");
  const [rotateDeg, setRotateDeg] = useState("0");

  const syncSignature = `${selectedKey ?? ""}|${selectedText ?? ""}|${selectedStyles?.fontSize ?? ""}|${selectedStyles?.fontWeight ?? ""}|${selectedStyles?.color ?? ""}|${selectedStyles?.backgroundColor ?? ""}|${selectedStyles?.padding ?? ""}|${selectedStyles?.margin ?? ""}|${selectedStyles?.gap ?? ""}|${selectedStyles?.borderRadius ?? ""}|${selectedStyles?.opacity ?? ""}|${selectedStyles?.width ?? ""}|${selectedStyles?.height ?? ""}|${selectedStyles?.translateX ?? 0}|${selectedStyles?.translateY ?? 0}`;
  const [prevSyncSignature, setPrevSyncSignature] = useState(syncSignature);
  if (syncSignature !== prevSyncSignature) {
    setPrevSyncSignature(syncSignature);
    setTextDraft(selectedText ?? "");
    setWidthVal(normalizeSizeValue(selectedStyles?.width));
    setHeightVal(normalizeSizeValue(selectedStyles?.height));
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
    setOpacityPct(normalizeOpacityPct(selectedStyles?.opacity));
    setOffsetX(String(selectedStyles?.translateX ?? 0));
    setOffsetY(String(selectedStyles?.translateY ?? 0));
    setScalePct("100");
    setRotateDeg("0");
    setPositionMode("relative");
    setLayoutDisplay("block");
  }

  const recent: ReadonlyArray<VisualEditEntry> = useRecentVisualEdits();

  const applyCssOrStyle = (css: Record<string, string>, summary: string, fallback?: () => void) => {
    if (onApplyCss) {
      onApplyCss(css, summary);
      return;
    }
    fallback?.();
  };

  const commitTransform = (
    nextX: string,
    nextY: string,
    nextScalePct: string,
    nextRotateDeg: string,
  ) => {
    const x = Math.round(parseLeadingNumber(nextX) ?? 0);
    const y = Math.round(parseLeadingNumber(nextY) ?? 0);
    const scale = Math.round(parseLeadingNumber(nextScalePct) ?? 100);
    const rotate = Math.round(parseLeadingNumber(nextRotateDeg) ?? 0);
    setOffsetX(String(x));
    setOffsetY(String(y));
    setScalePct(String(scale));
    setRotateDeg(String(rotate));
    const transform = buildTransformValue(x, y, scale, rotate);
    applyCssOrStyle(
      { transform: transform ?? "" },
      transform ? `transform -> ${transform}` : "reset transform",
    );
  };

  const workspaceFolderName = activeWorkspaceRoot
    ? activeWorkspaceRoot
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .pop() || activeWorkspaceRoot
    : null;

  const hasElement = Boolean(selectedKey || selectedDisplayName || selectedLabel);
  const textRelevant = isTextLikeElement(selectedLabel, selectedText);
  const hasAppearanceActive = fill !== "transparent" || radius !== "0px" || opacityPct !== "100";
  const hasTransformActive =
    Number(offsetX) !== 0 ||
    Number(offsetY) !== 0 ||
    Number(scalePct) !== 100 ||
    Number(rotateDeg) !== 0 ||
    positionMode !== "relative";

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
            Inspector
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

      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {activeTab === "properties" ? (
          <>
            <button
              type="button"
              onClick={onPickElement}
              className={`inline-flex h-7 w-full items-center justify-center rounded-lg border px-2 text-[11px] font-medium transition-colors ${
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
              <div className="flex items-center justify-between gap-2">
                {selectedSource ? (
                  <span className="truncate font-mono text-[10px] text-primary">
                    {selectedSource.file.split("/").pop()}:{selectedSource.line}
                  </span>
                ) : (
                  <span className="truncate font-mono text-[10px] text-muted-foreground">
                    {selectedLabel ?? "Click any block on the canvas"}
                  </span>
                )}
                {hasElement ? (
                  <div className="inline-flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => onReorderSibling?.("up")}
                      aria-label="Move sibling up"
                      className="flex h-5 w-5 items-center justify-center rounded border border-border bg-background text-[10px] hover:bg-muted"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => onReorderSibling?.("down")}
                      aria-label="Move sibling down"
                      className="flex h-5 w-5 items-center justify-center rounded border border-border bg-background text-[10px] hover:bg-muted"
                    >
                      ↓
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            {!hasElement ? (
              <div className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-5 text-center text-[11px] text-muted-foreground">
                Select a block on the canvas or in Layers to adjust layout, size, spacing, and
                appearance.
              </div>
            ) : (
              <>
                <CollapsibleSection
                  title="Layout"
                  defaultOpen
                  active={layoutDisplay !== "block"}
                  rightSlot={
                    <span className="text-[10px] text-muted-foreground">
                      {dragMode === "blocks" ? "Block flow" : "Freeform"}
                    </span>
                  }
                >
                  <div
                    role="group"
                    aria-label="Display layout"
                    className="grid grid-cols-3 rounded-md border border-border/70 bg-muted/40 p-0.5 text-[11px]"
                  >
                    {(["block", "flex", "grid"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={layoutDisplay === mode}
                        onClick={() => {
                          setLayoutDisplay(mode);
                          applyCssOrStyle({ display: mode }, `display -> ${mode}`);
                        }}
                        className={`h-6 rounded capitalize transition-colors ${
                          layoutDisplay === mode
                            ? "bg-background font-medium text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  {layoutDisplay === "flex" ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="inline-flex rounded border border-border/70 bg-muted/30 p-0.5 text-[10px]">
                          {(
                            [
                              { value: "row", label: "Row →" },
                              { value: "column", label: "Col ↓" },
                            ] as const
                          ).map((dir) => (
                            <button
                              key={dir.value}
                              type="button"
                              aria-pressed={flexDirection === dir.value}
                              onClick={() => {
                                setFlexDirection(dir.value);
                                applyCssOrStyle(
                                  { display: "flex", "flex-direction": dir.value },
                                  `flex-direction -> ${dir.value}`,
                                );
                              }}
                              className={`flex-1 rounded py-1 transition-colors ${
                                flexDirection === dir.value
                                  ? "bg-background font-medium text-foreground shadow-xs"
                                  : "text-muted-foreground hover:text-foreground"
                              }`}
                            >
                              {dir.label}
                            </button>
                          ))}
                        </div>
                        <AxisScrubberInput
                          axis="Gap"
                          ariaLabel="Gap"
                          value={gap}
                          range={PX_NON_NEGATIVE}
                          onCommit={(next) => {
                            setGap(next);
                            applyCssOrStyle({ gap: next }, `gap -> ${next}`, () =>
                              onApplyStyle?.(LiveProp.Gap, `[${next}]`),
                            );
                          }}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="flex items-center gap-1 rounded border border-border bg-background px-1.5 text-[10px] text-muted-foreground">
                          <span>Align</span>
                          <select
                            aria-label="Align items"
                            value={alignItems}
                            onChange={(e) => {
                              const next = e.target.value;
                              setAlignItems(next);
                              applyCssOrStyle({ "align-items": next }, `align -> ${next}`);
                            }}
                            className="h-6 min-w-0 flex-1 bg-transparent text-[11px] text-foreground outline-none"
                          >
                            {ALIGN_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex items-center gap-1 rounded border border-border bg-background px-1.5 text-[10px] text-muted-foreground">
                          <span>Justify</span>
                          <select
                            aria-label="Justify content"
                            value={justifyContent}
                            onChange={(e) => {
                              const next = e.target.value;
                              setJustifyContent(next);
                              applyCssOrStyle({ "justify-content": next }, `justify -> ${next}`);
                            }}
                            className="h-6 min-w-0 flex-1 bg-transparent text-[11px] text-foreground outline-none"
                          >
                            {JUSTIFY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                  ) : layoutDisplay === "grid" ? (
                    <AxisScrubberInput
                      axis="Gap"
                      ariaLabel="Gap"
                      value={gap}
                      range={PX_NON_NEGATIVE}
                      onCommit={(next) => {
                        setGap(next);
                        applyCssOrStyle({ gap: next }, `gap -> ${next}`, () =>
                          onApplyStyle?.(LiveProp.Gap, `[${next}]`),
                        );
                      }}
                    />
                  ) : null}
                </CollapsibleSection>

                <CollapsibleSection title="Size" defaultOpen>
                  <div className="grid grid-cols-2 gap-1.5">
                    <AxisScrubberInput
                      axis="W"
                      ariaLabel="Width"
                      value={widthVal}
                      range={PX_NON_NEGATIVE}
                      keywords={["auto", "100%", "50%", "fit-content"]}
                      onCommit={(next) => {
                        setWidthVal(next);
                        applyCssOrStyle({ width: next }, `width -> ${next}`, () =>
                          onApplyStyle?.(LiveProp.Class, `w-[${next}]`),
                        );
                      }}
                    />
                    <AxisScrubberInput
                      axis="H"
                      ariaLabel="Height"
                      value={heightVal}
                      range={PX_NON_NEGATIVE}
                      keywords={["auto", "100%", "fit-content"]}
                      onCommit={(next) => {
                        setHeightVal(next);
                        applyCssOrStyle({ height: next }, `height -> ${next}`, () =>
                          onApplyStyle?.(LiveProp.Class, `h-[${next}]`),
                        );
                      }}
                    />
                  </div>
                </CollapsibleSection>

                <CollapsibleSection
                  title="Spacing"
                  defaultOpen
                  active={padding !== "0px" || margin !== "0px" || gap !== "0px"}
                >
                  <div className="rounded-lg border border-dashed border-border/80 bg-muted/20 p-2">
                    <div className="mb-1 flex items-center justify-between text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
                      <span>Margin</span>
                      <span>Outer</span>
                    </div>
                    <AxisScrubberInput
                      axis="M"
                      ariaLabel="Margin"
                      value={margin}
                      range={PX_SIGNED}
                      onCommit={(next) => {
                        setMargin(next);
                        applyCssOrStyle({ margin: next }, `margin -> ${next}`, () =>
                          onApplyStyle?.(LiveProp.Margin, `[${next}]`),
                        );
                      }}
                    />
                    <div className="mt-2 rounded-md border border-border/70 bg-background/80 p-2">
                      <div className="mb-1 flex items-center justify-between text-[9px] font-medium uppercase tracking-wider text-muted-foreground">
                        <span>Padding</span>
                        <span>Inner</span>
                      </div>
                      <AxisScrubberInput
                        axis="P"
                        ariaLabel="Padding"
                        value={padding}
                        range={PX_NON_NEGATIVE}
                        onCommit={(next) => {
                          setPadding(next);
                          applyCssOrStyle({ padding: next }, `padding -> ${next}`, () =>
                            onApplyStyle?.(LiveProp.Padding, `[${next}]`),
                          );
                        }}
                      />
                    </div>
                  </div>
                </CollapsibleSection>

                <CollapsibleSection
                  title="Content"
                  defaultOpen={Boolean(selectedText && selectedText.trim().length > 0)}
                  active={Boolean(textDraft.trim())}
                >
                  <form
                    className="flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (textDraft.trim()) onApplyText?.(textDraft);
                    }}
                  >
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
                  </form>
                </CollapsibleSection>

                <CollapsibleSection title="Typography" defaultOpen={textRelevant}>
                  <div className="grid grid-cols-2 gap-1.5">
                    <AxisScrubberInput
                      axis="Size"
                      ariaLabel="Font size"
                      value={fontSize}
                      range={FONT_SIZE_RANGE}
                      onCommit={(next) => {
                        setFontSize(next);
                        applyCssOrStyle({ "font-size": next }, `font-size -> ${next}`, () =>
                          onApplyStyle?.(LiveProp.FontSize, `[${next}]`),
                        );
                      }}
                    />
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
                      className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground outline-none focus:border-primary"
                    >
                      {FONT_WEIGHT_OPTIONS.map((w) => (
                        <option key={w.value} value={w.value}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div
                    role="group"
                    aria-label="Text alignment"
                    className="grid grid-cols-3 rounded-md border border-border/70 bg-muted/35 p-0.5 text-[10px]"
                  >
                    {(["left", "center", "right"] as const).map((align) => (
                      <button
                        key={align}
                        type="button"
                        aria-pressed={textAlign === align}
                        onClick={() => {
                          setTextAlign(align);
                          applyCssOrStyle({ "text-align": align }, `text-align -> ${align}`);
                        }}
                        className={`h-5 rounded capitalize transition-colors ${
                          textAlign === align
                            ? "bg-background font-medium text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {align}
                      </button>
                    ))}
                  </div>
                </CollapsibleSection>

                <CollapsibleSection
                  title="Appearance"
                  defaultOpen={false}
                  active={hasAppearanceActive}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="flex flex-col gap-1 text-[10px] text-muted-foreground">
                      <span>Text Color</span>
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
                        <span className="truncate font-mono text-[10px] text-foreground">
                          {color}
                        </span>
                      </div>
                    </label>

                    <div className="flex flex-col gap-1 text-[10px] text-muted-foreground">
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

                    <AxisScrubberInput
                      axis="Rad"
                      ariaLabel="Border radius"
                      value={radius}
                      range={RADIUS_RANGE}
                      onCommit={(next) => {
                        setRadius(next);
                        applyCssOrStyle({ "border-radius": next }, `radius -> ${next}`, () =>
                          onApplyStyle?.(LiveProp.Radius, `[${next}]`),
                        );
                      }}
                    />

                    <AxisScrubberInput
                      axis="Op%"
                      ariaLabel="Opacity"
                      value={`${opacityPct}%`}
                      unit="%"
                      range={OPACITY_PCT_RANGE}
                      onCommit={(next) => {
                        const pct = Math.min(
                          100,
                          Math.max(0, Math.round(parseLeadingNumber(next) ?? 100)),
                        );
                        setOpacityPct(String(pct));
                        applyCssOrStyle(
                          { opacity: String(Number((pct / 100).toFixed(2))) },
                          `opacity -> ${pct}%`,
                        );
                      }}
                    />
                  </div>
                </CollapsibleSection>

                <CollapsibleSection
                  title="Position & Transform"
                  defaultOpen={hasTransformActive}
                  active={hasTransformActive}
                  rightSlot={
                    hasTransformActive ? (
                      <button
                        type="button"
                        data-sandbox-reset-xy
                        onClick={() => {
                          setPositionMode("relative");
                          commitTransform("0", "0", "100", "0");
                          if (positionMode !== "relative") {
                            applyCssOrStyle({ position: "relative" }, "position -> relative");
                          }
                        }}
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10 hover:underline"
                      >
                        Reset
                      </button>
                    ) : null
                  }
                >
                  <div
                    role="group"
                    aria-label="Position mode"
                    className="grid grid-cols-3 rounded-md border border-border/70 bg-muted/35 p-0.5 text-[10px]"
                  >
                    {(
                      [
                        { value: "relative", label: "Relative" },
                        { value: "sticky", label: "Sticky" },
                        { value: "absolute", label: "Absolute" },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.value}
                        type="button"
                        aria-pressed={positionMode === mode.value}
                        onClick={() => {
                          setPositionMode(mode.value);
                          applyCssOrStyle({ position: mode.value }, `position -> ${mode.value}`);
                        }}
                        className={`h-5 rounded transition-colors ${
                          positionMode === mode.value
                            ? "bg-background font-medium text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <AxisScrubberInput
                      axis="X"
                      ariaLabel="Offset X (px)"
                      value={`${offsetX}px`}
                      range={PX_SIGNED}
                      onCommit={(next) =>
                        commitTransform(
                          String(parseLeadingNumber(next) ?? 0),
                          offsetY,
                          scalePct,
                          rotateDeg,
                        )
                      }
                    />
                    <AxisScrubberInput
                      axis="Y"
                      ariaLabel="Offset Y (px)"
                      value={`${offsetY}px`}
                      range={PX_SIGNED}
                      onCommit={(next) =>
                        commitTransform(
                          offsetX,
                          String(parseLeadingNumber(next) ?? 0),
                          scalePct,
                          rotateDeg,
                        )
                      }
                    />
                    <AxisScrubberInput
                      axis="Sc%"
                      ariaLabel="Scale (%)"
                      value={`${scalePct}%`}
                      unit="%"
                      range={SCALE_PCT_RANGE}
                      onCommit={(next) =>
                        commitTransform(
                          offsetX,
                          offsetY,
                          String(parseLeadingNumber(next) ?? 100),
                          rotateDeg,
                        )
                      }
                    />
                    <AxisScrubberInput
                      axis="Rot"
                      ariaLabel="Rotate (deg)"
                      value={`${rotateDeg}deg`}
                      unit="deg"
                      range={ROTATE_DEG_RANGE}
                      onCommit={(next) =>
                        commitTransform(
                          offsetX,
                          offsetY,
                          scalePct,
                          String(parseLeadingNumber(next) ?? 0),
                        )
                      }
                    />
                  </div>
                </CollapsibleSection>
              </>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Recent Changes ({recent.length})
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
                    className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-2"
                  >
                    <div className="font-medium text-foreground">{item.summary}</div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
                      <span className="truncate">
                        {item.file.split("/").pop()}:{item.line}
                      </span>
                      {item.technicalSummary ? (
                        <span className="shrink-0 opacity-75">{item.technicalSummary}</span>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-md border border-dashed border-border/70 bg-muted/20 px-3 py-5 text-center text-[11px] text-muted-foreground">
                No changes recorded yet. Your edits save automatically and appear here in plain
                English.
              </div>
            )}
            {gitDiffSummary ? (
              <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Code Diff
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCodeDiff((prev) => !prev)}
                    className="text-[10px] font-medium text-primary hover:underline"
                  >
                    {showCodeDiff ? "Hide code diff" : "Show code diff"}
                  </button>
                </div>
                {showCodeDiff ? (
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
                ) : null}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}

export default DesignInspectorBar;
