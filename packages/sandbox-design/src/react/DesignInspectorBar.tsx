import { type ReactNode, useRef, useState } from "react";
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
  selectedTagName?: string | null;
  selectedLocked?: boolean;
  selectedHidden?: boolean;
  selectedImageSrc?: string | null;
  selectedBreadcrumb?: ReadonlyArray<string>;
  isArtboard?: boolean;
  artboardDimensions?: { readonly width: number; readonly height: number } | null;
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
  onLayerAction?: (action: "lock" | "hide" | "duplicate" | "delete") => void;
  onReplaceImage?: (imageSrc: string) => void;
  onConvertToEditableLayers?: (options: { readonly cleanPlate: boolean }) => void;
  onClose?: () => void;
}

type InspectorTab = "properties" | "changes";
type LayoutDisplay = "block" | "flex" | "grid";
type FlexDirection = "row" | "column";
type PositionMode = "relative" | "sticky" | "absolute";
type ShadowPreset = "none" | "sm" | "md" | "lg";

const FONT_FAMILY_OPTIONS = [
  { value: "", label: "Default" },
  { value: "system-ui, -apple-system, sans-serif", label: "System Sans" },
  { value: "Inter, sans-serif", label: "Inter" },
  { value: "Geist, sans-serif", label: "Geist" },
  { value: "'Plus Jakarta Sans', sans-serif", label: "Plus Jakarta Sans" },
  { value: "'Space Grotesk', sans-serif", label: "Space Grotesk" },
  { value: "'Playfair Display', serif", label: "Playfair Display" },
  { value: "Georgia, serif", label: "Serif" },
  { value: "'JetBrains Mono', monospace", label: "JetBrains Mono" },
] as const;

const FONT_WEIGHT_OPTIONS = [
  { value: "300", label: "Light" },
  { value: "400", label: "Normal" },
  { value: "500", label: "Medium" },
  { value: "600", label: "Semibold" },
  { value: "700", label: "Bold" },
  { value: "800", label: "Extra" },
] as const;

const LINE_HEIGHT_OPTIONS = ["1", "1.2", "1.4", "1.5", "1.75"] as const;
const TRACKING_OPTIONS = [
  { value: "-0.02em", label: "Tight" },
  { value: "0em", label: "Normal" },
  { value: "0.02em", label: "Wide" },
  { value: "0.06em", label: "Wider" },
] as const;

const SHADOW_VALUES: Record<ShadowPreset, string> = {
  none: "none",
  sm: "0 1px 2px rgba(0, 0, 0, 0.08)",
  md: "0 4px 12px rgba(0, 0, 0, 0.14)",
  lg: "0 12px 28px rgba(0, 0, 0, 0.22)",
};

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

function isMediaElement(selectedLabel: string | null | undefined): boolean {
  if (!selectedLabel) return false;
  return /^(img|video|picture|svg)$/i.test(selectedLabel.trim());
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

interface SectionProps {
  title: string;
  defaultOpen?: boolean;
  active?: boolean;
  rightSlot?: ReactNode;
  children: ReactNode;
}

function Section({ title, defaultOpen = true, active = false, rightSlot, children }: SectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="flex flex-col border-t border-border/50 pt-2.5">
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
  selectedTagName,
  selectedLocked = false,
  selectedHidden = false,
  selectedImageSrc,
  isArtboard = false,
  artboardDimensions = null,
  pickActive,
  saveError,
  onDismissSaveError,
  gitDiffSummary,
  onRefreshDiff,
  onPickElement,
  onApplyCss,
  onApplyStyle,
  onApplyText,
  onReorderSibling,
  onLayerAction,
  onReplaceImage,
  onConvertToEditableLayers,
}: DesignInspectorBarProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [decomposeCleanPlate, setDecomposeCleanPlate] = useState(true);
  const dragMode = useDesignDragMode();
  const [activeTab, setActiveTab] = useState<InspectorTab>("properties");
  const [showCodeDiff, setShowCodeDiff] = useState(false);
  const [splitSpacing, setSplitSpacing] = useState(false);

  const [textDraft, setTextDraft] = useState(selectedText ?? "");
  const [layoutDisplay, setLayoutDisplay] = useState<LayoutDisplay>("block");
  const [flexDirection, setFlexDirection] = useState<FlexDirection>("row");
  const [flexWrap, setFlexWrap] = useState<"nowrap" | "wrap">("nowrap");
  const [alignItems, setAlignItems] = useState("center");
  const [justifyContent, setJustifyContent] = useState("flex-start");
  const [gridCols, setGridCols] = useState("3");

  const [widthVal, setWidthVal] = useState(normalizeSizeValue(selectedStyles?.width));
  const [heightVal, setHeightVal] = useState(normalizeSizeValue(selectedStyles?.height));
  const [padding, setPadding] = useState(normalizePx(selectedStyles?.padding, "0px"));
  const [paddingX, setPaddingX] = useState(normalizePx(selectedStyles?.padding, "0px"));
  const [paddingY, setPaddingY] = useState(normalizePx(selectedStyles?.padding, "0px"));
  const [margin, setMargin] = useState(normalizePx(selectedStyles?.margin, "0px"));
  const [marginX, setMarginX] = useState(normalizePx(selectedStyles?.margin, "0px"));
  const [marginY, setMarginY] = useState(normalizePx(selectedStyles?.margin, "0px"));
  const [gap, setGap] = useState(normalizePx(selectedStyles?.gap, "0px"));

  const [fontFamily, setFontFamily] = useState("");
  const [fontSize, setFontSize] = useState(normalizePx(selectedStyles?.fontSize, "16px"));
  const [fontWeight, setFontWeight] = useState(normalizeWeight(selectedStyles?.fontWeight));
  const [lineHeight, setLineHeight] = useState("1.5");
  const [letterSpacing, setLetterSpacing] = useState("0em");
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("left");
  const [color, setColor] = useState(normalizeHex(selectedStyles?.color, "#ffffff"));

  const [fill, setFill] = useState(
    selectedStyles?.backgroundColor && selectedStyles.backgroundColor !== "transparent"
      ? normalizeHex(selectedStyles.backgroundColor, "#000000")
      : "transparent",
  );
  const [borderWidth, setBorderWidth] = useState("0px");
  const [borderColor, setBorderColor] = useState("#27272a");
  const [radius, setRadius] = useState(normalizeRadius(selectedStyles?.borderRadius));
  const [shadowPreset, setShadowPreset] = useState<ShadowPreset>("none");
  const [opacityPct, setOpacityPct] = useState(normalizeOpacityPct(selectedStyles?.opacity));
  const [objectFit, setObjectFit] = useState<"cover" | "contain" | "fill">("cover");

  const [positionMode, setPositionMode] = useState<PositionMode>("relative");
  const [overflowMode, setOverflowMode] = useState<"visible" | "hidden">("visible");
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
    const pad = normalizePx(selectedStyles?.padding, "0px");
    const mar = normalizePx(selectedStyles?.margin, "0px");
    setPadding(pad);
    setPaddingX(pad);
    setPaddingY(pad);
    setMargin(mar);
    setMarginX(mar);
    setMarginY(mar);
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
    setOverflowMode("visible");
    setLayoutDisplay("block");
    setShadowPreset("none");
    setBorderWidth("0px");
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

  const hasElement = Boolean(selectedKey || selectedDisplayName || selectedLabel);
  const textRelevant = isTextLikeElement(selectedLabel, selectedText);
  const mediaRelevant =
    selectedTagName?.toLowerCase() === "img" ||
    Boolean(selectedImageSrc) ||
    isMediaElement(selectedLabel);
  const hasSurfaceActive =
    fill !== "transparent" ||
    borderWidth !== "0px" ||
    radius !== "0px" ||
    shadowPreset !== "none" ||
    opacityPct !== "100";
  const hasAdvancedActive =
    Number(offsetX) !== 0 ||
    Number(offsetY) !== 0 ||
    Number(scalePct) !== 100 ||
    Number(rotateDeg) !== 0 ||
    positionMode !== "relative" ||
    overflowMode !== "visible";

  return (
    <aside
      data-sandbox-design-bar
      aria-label="Design inspector"
      className="flex w-72 shrink-0 flex-col overflow-hidden border-l border-border/70 bg-background/95 text-xs"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3">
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
            className={`rounded px-2.5 py-0.5 transition-colors ${
              activeTab === "properties"
                ? "bg-background text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Style
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "changes"}
            onClick={() => setActiveTab("changes")}
            className={`inline-flex items-center gap-1 rounded px-2.5 py-0.5 transition-colors ${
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

        <button
          type="button"
          onClick={onPickElement}
          aria-pressed={pickActive}
          aria-label={pickActive ? "Picking element on canvas" : "Select element on canvas"}
          className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium transition-colors ${
            pickActive
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border/70 bg-muted/40 text-muted-foreground hover:text-foreground"
          }`}
        >
          <span>{pickActive ? "Picking…" : "Select"}</span>
        </button>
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
          !hasElement ? (
            isArtboard ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/20 p-3 text-left">
                <div className="text-[11px] font-semibold text-foreground">Canvas Properties</div>
                {artboardDimensions ? (
                  <div className="font-mono text-[11px] text-muted-foreground">
                    {artboardDimensions.width} × {artboardDimensions.height} px
                  </div>
                ) : null}
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Select a layer on the artboard, or press T, R, or I to add text, shapes, or
                  images.
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-6 text-center text-[11px] text-muted-foreground">
                Click any block on the artboard or in Layers to customize layout, size, text, and
                style.
              </div>
            )
          ) : (
            <>
              <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-card/60 px-2.5 py-2">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-[11px] font-semibold text-foreground">
                    {selectedDisplayName || selectedLabel}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {selectedComponentName ? (
                      <span className="rounded bg-primary/12 px-1.5 py-0.5 font-mono text-[9px] text-primary">
                        &lt;{selectedComponentName}&gt;
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onReorderSibling?.("up")}
                      aria-label="Move block up"
                      className="flex size-5 items-center justify-center rounded border border-border bg-background text-[10px] hover:bg-muted"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => onReorderSibling?.("down")}
                      aria-label="Move block down"
                      className="flex size-5 items-center justify-center rounded border border-border bg-background text-[10px] hover:bg-muted"
                    >
                      ↓
                    </button>
                  </div>
                </div>
                {!isArtboard && selectedSource ? (
                  <div className="truncate font-mono text-[10px] text-muted-foreground">
                    {selectedSource.file.split("/").pop()}:{selectedSource.line}
                  </div>
                ) : null}
                {onLayerAction ? (
                  <div className="flex items-center gap-1 pt-0.5">
                    <button
                      type="button"
                      aria-pressed={selectedLocked}
                      onClick={() => onLayerAction("lock")}
                      className={`h-6 flex-1 rounded border px-1.5 text-[10px] font-medium transition-colors ${
                        selectedLocked
                          ? "border-primary/60 bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {selectedLocked ? "Unlock" : "Lock"}
                    </button>
                    <button
                      type="button"
                      aria-pressed={selectedHidden}
                      onClick={() => onLayerAction("hide")}
                      className={`h-6 flex-1 rounded border px-1.5 text-[10px] font-medium transition-colors ${
                        selectedHidden
                          ? "border-primary/60 bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {selectedHidden ? "Show" : "Hide"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onLayerAction("duplicate")}
                      className="h-6 flex-1 rounded border border-border bg-background px-1.5 text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => onLayerAction("delete")}
                      className="h-6 rounded border border-border bg-background px-2 text-[10px] font-medium text-destructive transition-colors hover:bg-destructive/10"
                    >
                      Delete
                    </button>
                  </div>
                ) : null}
                {textRelevant ? (
                  <input
                    type="text"
                    value={textDraft}
                    onChange={(e) => setTextDraft(e.target.value)}
                    onBlur={() => {
                      const trimmed = textDraft.trim();
                      if (trimmed && trimmed !== (selectedText ?? "").trim()) {
                        onApplyText?.(textDraft);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && textDraft.trim()) {
                        onApplyText?.(textDraft);
                        e.currentTarget.blur();
                      }
                    }}
                    placeholder="Edit text…"
                    aria-label="Inline text edit"
                    className="mt-0.5 h-7 w-full rounded border border-border bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary"
                  />
                ) : null}
              </div>

              {mediaRelevant ? (
                <Section title="Image" defaultOpen active={flipH || flipV}>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = "";
                      if (!file || !onReplaceImage) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === "string") {
                          onReplaceImage(reader.result);
                        }
                      };
                      reader.readAsDataURL(file);
                    }}
                  />
                  <div className="flex items-center gap-1.5">
                    {onReplaceImage ? (
                      <button
                        type="button"
                        onClick={() => imageInputRef.current?.click()}
                        className="h-7 flex-1 rounded border border-border bg-background px-2 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                      >
                        Replace image
                      </button>
                    ) : null}
                    <button
                      type="button"
                      aria-pressed={flipH}
                      onClick={() => {
                        const nextFlipH = !flipH;
                        setFlipH(nextFlipH);
                        const parts = [
                          nextFlipH ? "scaleX(-1)" : "",
                          flipV ? "scaleY(-1)" : "",
                        ].filter(Boolean);
                        applyCssOrStyle(
                          { transform: parts.join(" ") },
                          nextFlipH ? "flip horizontal" : "reset flip horizontal",
                        );
                      }}
                      className={`h-7 rounded border px-2 text-[11px] font-medium transition-colors ${
                        flipH
                          ? "border-primary/60 bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Flip H
                    </button>
                    <button
                      type="button"
                      aria-pressed={flipV}
                      onClick={() => {
                        const nextFlipV = !flipV;
                        setFlipV(nextFlipV);
                        const parts = [
                          flipH ? "scaleX(-1)" : "",
                          nextFlipV ? "scaleY(-1)" : "",
                        ].filter(Boolean);
                        applyCssOrStyle(
                          { transform: parts.join(" ") },
                          nextFlipV ? "flip vertical" : "reset flip vertical",
                        );
                      }}
                      className={`h-7 rounded border px-2 text-[11px] font-medium transition-colors ${
                        flipV
                          ? "border-primary/60 bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Flip V
                    </button>
                  </div>
                  {isArtboard && onConvertToEditableLayers ? (
                    <div className="mt-2 flex flex-col gap-1.5 rounded-md border border-primary/30 bg-primary/8 p-2">
                      <button
                        type="button"
                        data-sandbox-convert-editable-layers
                        onClick={() =>
                          onConvertToEditableLayers({ cleanPlate: decomposeCleanPlate })
                        }
                        className="h-7 w-full rounded bg-primary px-2.5 text-[11px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                      >
                        Convert to Editable Layers
                      </button>
                      <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={decomposeCleanPlate}
                          onChange={(event) => setDecomposeCleanPlate(event.currentTarget.checked)}
                          className="size-3 rounded border-border accent-primary"
                        />
                        <span>Separate clean-plate background</span>
                      </label>
                    </div>
                  ) : null}
                </Section>
              ) : null}

              {!isArtboard ? (
                <Section
                  title="Layout"
                  defaultOpen
                  active={layoutDisplay !== "block"}
                  rightSlot={
                    <span className="text-[10px] text-muted-foreground">
                      {dragMode === "blocks" ? "Blocks" : "Free"}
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
                          if (mode === "grid") {
                            applyCssOrStyle(
                              {
                                display: "grid",
                                "grid-template-columns": `repeat(${gridCols}, minmax(0, 1fr))`,
                              },
                              `grid-cols -> ${gridCols} cols`,
                            );
                          } else {
                            applyCssOrStyle({ display: mode }, `display -> ${mode}`);
                          }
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
                      <div className="grid grid-cols-3 gap-1">
                        <select
                          aria-label="Align items"
                          value={alignItems}
                          onChange={(e) => {
                            const next = e.target.value;
                            setAlignItems(next);
                            applyCssOrStyle({ "align-items": next }, `align -> ${next}`);
                          }}
                          className="h-6 rounded border border-border bg-background px-1 text-[10px] text-foreground outline-none"
                        >
                          <option value="flex-start">Align: Start</option>
                          <option value="center">Align: Center</option>
                          <option value="flex-end">Align: End</option>
                          <option value="stretch">Align: Stretch</option>
                        </select>
                        <select
                          aria-label="Justify content"
                          value={justifyContent}
                          onChange={(e) => {
                            const next = e.target.value;
                            setJustifyContent(next);
                            applyCssOrStyle({ "justify-content": next }, `justify -> ${next}`);
                          }}
                          className="h-6 rounded border border-border bg-background px-1 text-[10px] text-foreground outline-none"
                        >
                          <option value="flex-start">Pack: Start</option>
                          <option value="center">Pack: Center</option>
                          <option value="space-between">Pack: Spread</option>
                          <option value="flex-end">Pack: End</option>
                        </select>
                        <button
                          type="button"
                          aria-pressed={flexWrap === "wrap"}
                          onClick={() => {
                            const next = flexWrap === "wrap" ? "nowrap" : "wrap";
                            setFlexWrap(next);
                            applyCssOrStyle({ "flex-wrap": next }, `flex-wrap -> ${next}`);
                          }}
                          className={`h-6 rounded border px-1.5 text-[10px] transition-colors ${
                            flexWrap === "wrap"
                              ? "border-primary/60 bg-primary/10 font-medium text-primary"
                              : "border-border bg-background text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {flexWrap === "wrap" ? "Wrap: On" : "Wrap: Off"}
                        </button>
                      </div>
                    </div>
                  ) : layoutDisplay === "grid" ? (
                    <div className="grid grid-cols-2 gap-1.5">
                      <div
                        role="group"
                        aria-label="Grid columns"
                        className="inline-flex h-7 items-center rounded border border-border/70 bg-muted/35 p-0.5 text-[10px]"
                      >
                        {(["1", "2", "3", "4"] as const).map((cols) => (
                          <button
                            key={cols}
                            type="button"
                            aria-pressed={gridCols === cols}
                            onClick={() => {
                              setGridCols(cols);
                              applyCssOrStyle(
                                {
                                  display: "grid",
                                  "grid-template-columns": `repeat(${cols}, minmax(0, 1fr))`,
                                },
                                `grid-cols -> ${cols} cols`,
                              );
                            }}
                            className={`flex-1 rounded py-1 transition-colors ${
                              gridCols === cols
                                ? "bg-background font-medium text-foreground shadow-xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {cols}c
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
                  ) : null}
                </Section>
              ) : null}

              <Section
                title={isArtboard ? "Dimensions" : "Size & Space"}
                defaultOpen
                active={!isArtboard && (padding !== "0px" || margin !== "0px")}
                rightSlot={
                  !isArtboard ? (
                    <button
                      type="button"
                      onClick={() => setSplitSpacing((prev) => !prev)}
                      className="text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      {splitSpacing ? "All sides" : "Split X/Y"}
                    </button>
                  ) : undefined
                }
              >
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
                  {!isArtboard ? (
                    splitSpacing ? (
                      <>
                        <AxisScrubberInput
                          axis="PX"
                          ariaLabel="Horizontal padding"
                          value={paddingX}
                          range={PX_NON_NEGATIVE}
                          onCommit={(next) => {
                            setPaddingX(next);
                            applyCssOrStyle(
                              { "padding-left": next, "padding-right": next },
                              `padding-x -> ${next}`,
                            );
                          }}
                        />
                        <AxisScrubberInput
                          axis="PY"
                          ariaLabel="Vertical padding"
                          value={paddingY}
                          range={PX_NON_NEGATIVE}
                          onCommit={(next) => {
                            setPaddingY(next);
                            applyCssOrStyle(
                              { "padding-top": next, "padding-bottom": next },
                              `padding-y -> ${next}`,
                            );
                          }}
                        />
                        <AxisScrubberInput
                          axis="MX"
                          ariaLabel="Horizontal margin"
                          value={marginX}
                          range={PX_SIGNED}
                          onCommit={(next) => {
                            setMarginX(next);
                            applyCssOrStyle(
                              { "margin-left": next, "margin-right": next },
                              `margin-x -> ${next}`,
                            );
                          }}
                        />
                        <AxisScrubberInput
                          axis="MY"
                          ariaLabel="Vertical margin"
                          value={marginY}
                          range={PX_SIGNED}
                          onCommit={(next) => {
                            setMarginY(next);
                            applyCssOrStyle(
                              { "margin-top": next, "margin-bottom": next },
                              `margin-y -> ${next}`,
                            );
                          }}
                        />
                      </>
                    ) : (
                      <>
                        <AxisScrubberInput
                          axis="Pad"
                          ariaLabel="Padding"
                          value={padding}
                          range={PX_NON_NEGATIVE}
                          onCommit={(next) => {
                            setPadding(next);
                            setPaddingX(next);
                            setPaddingY(next);
                            applyCssOrStyle({ padding: next }, `padding -> ${next}`, () =>
                              onApplyStyle?.(LiveProp.Padding, `[${next}]`),
                            );
                          }}
                        />
                        <AxisScrubberInput
                          axis="Mar"
                          ariaLabel="Margin"
                          value={margin}
                          range={PX_SIGNED}
                          onCommit={(next) => {
                            setMargin(next);
                            setMarginX(next);
                            setMarginY(next);
                            applyCssOrStyle({ margin: next }, `margin -> ${next}`, () =>
                              onApplyStyle?.(LiveProp.Margin, `[${next}]`),
                            );
                          }}
                        />
                      </>
                    )
                  ) : null}
                </div>
              </Section>

              {!isArtboard || (!mediaRelevant && textRelevant) ? (
                <Section title="Text" defaultOpen={textRelevant} active={Boolean(fontFamily)}>
                  <select
                    aria-label="Font family"
                    value={fontFamily}
                    onChange={(e) => {
                      const next = e.target.value;
                      setFontFamily(next);
                      const label =
                        FONT_FAMILY_OPTIONS.find((f) => f.value === next)?.label ?? "Default";
                      applyCssOrStyle({ "font-family": next }, `font-family -> ${label}`);
                    }}
                    className="h-7 w-full rounded border border-border bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary"
                  >
                    {FONT_FAMILY_OPTIONS.map((f) => (
                      <option key={f.label} value={f.value}>
                        Font: {f.label}
                      </option>
                    ))}
                  </select>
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
                    <select
                      aria-label="Line height"
                      value={lineHeight}
                      onChange={(e) => {
                        const next = e.target.value;
                        setLineHeight(next);
                        applyCssOrStyle({ "line-height": next }, `line-height -> ${next}`);
                      }}
                      className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground outline-none focus:border-primary"
                    >
                      {LINE_HEIGHT_OPTIONS.map((lh) => (
                        <option key={lh} value={lh}>
                          Line: {lh}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Letter spacing"
                      value={letterSpacing}
                      onChange={(e) => {
                        const next = e.target.value;
                        setLetterSpacing(next);
                        applyCssOrStyle({ "letter-spacing": next }, `letter-spacing -> ${next}`);
                      }}
                      className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground outline-none focus:border-primary"
                    >
                      {TRACKING_OPTIONS.map((t) => (
                        <option key={t.value} value={t.value}>
                          Track: {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="flex h-7 cursor-pointer items-center gap-1.5 rounded border border-border bg-background px-1.5">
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
                    </label>
                    <div
                      role="group"
                      aria-label="Text alignment"
                      className="grid h-7 grid-cols-3 rounded border border-border/70 bg-muted/35 p-0.5 text-[10px]"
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
                          className={`rounded uppercase transition-colors ${
                            textAlign === align
                              ? "bg-background font-medium text-foreground shadow-xs"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {align[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                </Section>
              ) : null}

              {mediaRelevant ? (
                <Section title="Image Fit" defaultOpen>
                  <div
                    role="group"
                    aria-label="Image object fit"
                    className="grid grid-cols-3 rounded-md border border-border/70 bg-muted/35 p-0.5 text-[10px]"
                  >
                    {(["cover", "contain", "fill"] as const).map((fit) => (
                      <button
                        key={fit}
                        type="button"
                        aria-pressed={objectFit === fit}
                        onClick={() => {
                          setObjectFit(fit);
                          applyCssOrStyle({ "object-fit": fit }, `object-fit -> ${fit}`);
                        }}
                        className={`h-6 rounded capitalize transition-colors ${
                          objectFit === fit
                            ? "bg-background font-medium text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {fit}
                      </button>
                    ))}
                  </div>
                </Section>
              ) : null}

              <Section title="Surface & Border" defaultOpen active={hasSurfaceActive}>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="flex h-7 items-center justify-between gap-1 rounded border border-border bg-background px-1.5">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5">
                      <input
                        type="color"
                        aria-label="Background fill"
                        value={fill === "transparent" ? "#000000" : fill}
                        onChange={(e) => {
                          const next = e.target.value;
                          setFill(next);
                          applyCssOrStyle({ "background-color": next }, `fill -> ${next}`);
                        }}
                        className="size-4 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="truncate font-mono text-[10px] text-foreground">
                        {fill === "transparent" ? "No fill" : fill}
                      </span>
                    </label>
                    {fill !== "transparent" ? (
                      <button
                        type="button"
                        aria-label="Clear fill"
                        onClick={() => {
                          setFill("transparent");
                          applyCssOrStyle({ "background-color": "transparent" }, "clear fill");
                        }}
                        className="text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        ×
                      </button>
                    ) : null}
                  </div>

                  <div className="flex h-7 items-center gap-1 rounded border border-border bg-background px-1.5">
                    <input
                      type="color"
                      aria-label="Border color"
                      value={borderColor}
                      onChange={(e) => {
                        const next = e.target.value;
                        setBorderColor(next);
                        const w = borderWidth === "0px" ? "1px" : borderWidth;
                        if (borderWidth === "0px") setBorderWidth("1px");
                        applyCssOrStyle(
                          { "border-width": w, "border-style": "solid", "border-color": next },
                          `border-color -> ${next}`,
                        );
                      }}
                      className="size-4 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <select
                      aria-label="Border width"
                      value={borderWidth}
                      onChange={(e) => {
                        const next = e.target.value;
                        setBorderWidth(next);
                        applyCssOrStyle(
                          next === "0px"
                            ? { "border-width": "0px" }
                            : {
                                "border-width": next,
                                "border-style": "solid",
                                "border-color": borderColor,
                              },
                          `border-width -> ${next}`,
                        );
                      }}
                      className="min-w-0 flex-1 bg-transparent text-[10px] text-foreground outline-none"
                    >
                      <option value="0px">Border: 0</option>
                      <option value="1px">Border: 1px</option>
                      <option value="2px">Border: 2px</option>
                    </select>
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

                <div
                  role="group"
                  aria-label="Shadow preset"
                  className="grid grid-cols-4 rounded-md border border-border/70 bg-muted/35 p-0.5 text-[10px]"
                >
                  {(
                    [
                      { id: "none", label: "Flat" },
                      { id: "sm", label: "Soft" },
                      { id: "md", label: "Med" },
                      { id: "lg", label: "Deep" },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={shadowPreset === s.id}
                      onClick={() => {
                        setShadowPreset(s.id);
                        applyCssOrStyle({ "box-shadow": SHADOW_VALUES[s.id] }, `shadow -> ${s.id}`);
                      }}
                      className={`h-5 rounded transition-colors ${
                        shadowPreset === s.id
                          ? "bg-background font-medium text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </Section>

              <Section
                title={isArtboard ? "Transform" : "Advanced"}
                defaultOpen={hasAdvancedActive}
                active={hasAdvancedActive}
                rightSlot={
                  hasAdvancedActive ? (
                    <button
                      type="button"
                      data-sandbox-reset-xy
                      onClick={() => {
                        setPositionMode("relative");
                        setOverflowMode("visible");
                        commitTransform("0", "0", "100", "0");
                        if (!isArtboard) {
                          applyCssOrStyle(
                            { position: "relative", overflow: "visible" },
                            "reset position",
                          );
                        }
                      }}
                      className="rounded px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10 hover:underline"
                    >
                      Reset
                    </button>
                  ) : null
                }
              >
                {!isArtboard ? (
                  <div
                    role="group"
                    aria-label="Position mode"
                    className="grid grid-cols-3 rounded-md border border-border/70 bg-muted/35 p-0.5 text-[10px]"
                  >
                    {(
                      [
                        { value: "relative", label: "Normal" },
                        { value: "sticky", label: "Sticky" },
                        { value: "absolute", label: "Free" },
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
                ) : null}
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
                {!isArtboard ? (
                  <div className="flex items-center justify-between rounded border border-border/60 bg-background px-2 py-1 text-[10px]">
                    <span className="text-muted-foreground">Clip overflow</span>
                    <button
                      type="button"
                      aria-pressed={overflowMode === "hidden"}
                      onClick={() => {
                        const next = overflowMode === "hidden" ? "visible" : "hidden";
                        setOverflowMode(next);
                        applyCssOrStyle({ overflow: next }, `overflow -> ${next}`);
                      }}
                      className={`rounded px-2 py-0.5 font-medium transition-colors ${
                        overflowMode === "hidden"
                          ? "bg-primary/15 text-primary"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {overflowMode === "hidden" ? "Hidden" : "Visible"}
                    </button>
                  </div>
                ) : null}
              </Section>
            </>
          )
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
            {!isArtboard && gitDiffSummary ? (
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
