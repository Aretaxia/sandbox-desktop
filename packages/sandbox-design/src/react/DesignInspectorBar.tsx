import { type ReactNode, useEffect, useRef, useState } from "react";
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
import {
  clearDesignDiagnostics,
  formatDesignDiagnosticsReport,
  getDesignWorkspaceState,
  subscribeDesignInspectorTab,
  useDesignDiagnostics,
  type DesignAlignDirection,
  type DesignDiagnosticStatus,
  type DesignElementComputedStyles,
} from "./designWorkspaceStore";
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
  selectedClassName?: string | null;
  selectedLocked?: boolean;
  selectedHidden?: boolean;
  selectedImageSrc?: string | null;
  selectedIsMultiSelect?: boolean;
  selectedIsGroup?: boolean;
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
  onRemoveClass?: (className: string) => void;
  onSelectParent?: () => void;
  onReorderSibling?: (direction: "up" | "down") => void;
  onAlign?: (direction: DesignAlignDirection) => void;
  onGroupSelected?: () => void;
  onUngroupSelected?: () => void;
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

function normalizeLayoutDisplay(raw: string | undefined): LayoutDisplay {
  const lower = (raw ?? "").toLowerCase();
  if (lower.includes("flex")) return "flex";
  if (lower.includes("grid")) return "grid";
  return "block";
}

function normalizeFlexDirection(raw: string | undefined): FlexDirection {
  return (raw ?? "").toLowerCase().startsWith("column") ? "column" : "row";
}

function normalizeFlexWrap(raw: string | undefined): "nowrap" | "wrap" {
  return (raw ?? "").toLowerCase().startsWith("wrap") ? "wrap" : "nowrap";
}

function normalizeAlignItems(raw: string | undefined): string {
  const lower = (raw ?? "").toLowerCase();
  if (lower === "flex-start" || lower === "start") return "flex-start";
  if (lower === "center") return "center";
  if (lower === "flex-end" || lower === "end") return "flex-end";
  return "stretch";
}

function normalizeJustifyContent(raw: string | undefined): string {
  const lower = (raw ?? "").toLowerCase();
  if (lower === "center") return "center";
  if (lower === "space-between") return "space-between";
  if (lower === "flex-end" || lower === "end") return "flex-end";
  return "flex-start";
}

function normalizeGridCols(raw: number | undefined): string {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return "3";
  return String(Math.min(4, Math.max(1, Math.round(raw))));
}

function normalizeFontFamily(raw: string | undefined): string {
  if (!raw) return "";
  const lower = raw.toLowerCase();
  if (lower.includes("inter")) return "Inter, sans-serif";
  if (lower.includes("geist")) return "Geist, sans-serif";
  if (lower.includes("plus jakarta")) return "'Plus Jakarta Sans', sans-serif";
  if (lower.includes("space grotesk")) return "'Space Grotesk', sans-serif";
  if (lower.includes("playfair")) return "'Playfair Display', serif";
  if (
    lower.includes("jetbrains") ||
    lower.includes("ui-monospace") ||
    lower.includes("monospace")
  ) {
    return "'JetBrains Mono', monospace";
  }
  if (lower.includes("georgia") || lower.includes("ui-serif")) return "Georgia, serif";
  return "";
}

function normalizeLineHeight(raw: string | undefined): string {
  if (!raw || raw === "normal") return "1.5";
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num)) return "1.5";
  let best: (typeof LINE_HEIGHT_OPTIONS)[number] = "1.5";
  let bestDiff = Infinity;
  for (const opt of LINE_HEIGHT_OPTIONS) {
    const diff = Math.abs(Number(opt) - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = opt;
    }
  }
  return best;
}

function normalizeLetterSpacing(raw: string | undefined): string {
  if (!raw || raw === "normal") return "0em";
  const num = Number.parseFloat(raw);
  if (!Number.isFinite(num)) return "0em";
  let best: (typeof TRACKING_OPTIONS)[number]["value"] = "0em";
  let bestDiff = Infinity;
  for (const opt of TRACKING_OPTIONS) {
    const diff = Math.abs(Number.parseFloat(opt.value) - num);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = opt.value;
    }
  }
  return best;
}

function normalizeTextAlign(raw: string | undefined): "left" | "center" | "right" {
  const lower = (raw ?? "").toLowerCase();
  if (lower === "center") return "center";
  if (lower === "right" || lower === "end") return "right";
  return "left";
}

function normalizeBorderWidth(raw: string | undefined): string {
  const num = raw ? Number.parseFloat(raw) : 0;
  if (!Number.isFinite(num) || num <= 0) return "0px";
  if (num >= 7) return "8px";
  if (num >= 5) return "6px";
  if (num >= 3) return "4px";
  if (num >= 2) return "2px";
  return "1px";
}

function normalizeShadowPreset(raw: string | undefined): ShadowPreset {
  if (!raw || raw === "none") return "none";
  const matches = [...raw.matchAll(/(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  const blur = matches[2] ?? 0;
  if (blur >= 15) return "lg";
  if (blur >= 6) return "md";
  return "sm";
}

function normalizePositionMode(raw: string | undefined): PositionMode {
  const lower = (raw ?? "").toLowerCase();
  if (lower === "sticky") return "sticky";
  if (lower === "absolute" || lower === "fixed") return "absolute";
  return "relative";
}

function normalizeOverflowMode(raw: string | undefined): "visible" | "hidden" {
  const lower = (raw ?? "").toLowerCase();
  return lower === "hidden" || lower === "clip" ? "hidden" : "visible";
}

function normalizeObjectFit(raw: string | undefined): "cover" | "contain" | "fill" {
  const lower = (raw ?? "").toLowerCase();
  if (lower === "contain") return "contain";
  if (lower === "fill") return "fill";
  return "cover";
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
  selectedTagName?: string | null,
): boolean {
  if (selectedText && selectedText.trim().length > 0) return true;
  const tag = (selectedTagName ?? selectedLabel ?? "").trim().split(/[.#]/)[0] ?? "";
  return /^(h[1-6]|p|span|a|button|label|strong|em|small|li|figcaption|blockquote)$/i.test(tag);
}

function isMediaElement(
  selectedLabel: string | null | undefined,
  selectedTagName?: string | null,
): boolean {
  const tag = (selectedTagName ?? selectedLabel ?? "").trim().split(/[.#]/)[0] ?? "";
  return /^(img|video|picture|svg)$/i.test(tag);
}

const CONTROL_FIELD_CLASS =
  "h-7 rounded-md border border-transparent bg-muted/35 px-2 text-2xs text-foreground outline-none transition-colors hover:border-border/60 focus:border-ring/70";

const CONTROL_SELECT_CLASS =
  "h-7 w-full cursor-pointer rounded-md border border-transparent bg-muted/35 px-2 text-2xs text-foreground outline-none transition-colors hover:border-border/60 focus:border-ring/70";

const SEGMENT_GROUP_CLASS = "rounded-md bg-muted/25 p-0.5";

function segmentButtonClass(active: boolean, extra = ""): string {
  return `cursor-pointer rounded-sm text-2xs font-medium transition-colors ${
    active
      ? "bg-accent text-foreground"
      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
  } ${extra}`.trim();
}

function ghostButtonClass(active = false, extra = ""): string {
  return `cursor-pointer rounded-md transition-colors ${
    active
      ? "bg-accent text-foreground"
      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
  } ${extra}`.trim();
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
      className={`size-3 shrink-0 text-muted-foreground/70 transition-transform ${
        open ? "rotate-90" : ""
      }`}
    >
      <path
        d="M4.5 2.75L7.75 6L4.5 9.25"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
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
      className={`flex h-7 items-center rounded-md border bg-muted/35 transition-colors ${
        scrubbing
          ? "border-ring/70 bg-muted/50"
          : "border-transparent hover:border-border/60 focus-within:border-ring/70"
      }`}
    >
      <span
        onPointerDown={handleLabelPointerDown}
        className="flex h-full shrink-0 cursor-ew-resize select-none items-center pl-2 pr-1 font-mono text-3xs text-muted-foreground/80 transition-colors hover:text-foreground"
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
        className="h-full min-w-0 flex-1 bg-transparent px-1 font-mono text-2xs text-foreground outline-none"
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
          className="h-full w-4 shrink-0 cursor-pointer bg-transparent pr-1 text-3xs text-muted-foreground/70 outline-none hover:text-foreground"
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
  autoOpen?: boolean;
  active?: boolean;
  rightSlot?: ReactNode;
  children: ReactNode;
}

function Section({
  title,
  defaultOpen = true,
  autoOpen,
  active = false,
  rightSlot,
  children,
}: SectionProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [prevAutoOpen, setPrevAutoOpen] = useState(autoOpen);
  if (autoOpen !== prevAutoOpen) {
    setPrevAutoOpen(autoOpen);
    if (autoOpen) {
      setOpen(true);
    }
  }
  return (
    <section className="flex flex-col border-b border-border/50">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-left text-2xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronIcon open={open} />
          <span className="truncate">{title}</span>
          {active ? <span className="size-1.5 shrink-0 rounded-full bg-primary" /> : null}
        </button>
        {rightSlot}
      </div>
      {open ? <div className="flex flex-col gap-2 px-3 pb-3">{children}</div> : null}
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
  selectedClassName,
  selectedLocked = false,
  selectedHidden = false,
  selectedImageSrc,
  selectedIsMultiSelect = false,
  selectedIsGroup = false,
  isArtboard = false,
  artboardDimensions = null,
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
  onRemoveClass,
  onSelectParent,
  onReorderSibling,
  onAlign,
  onGroupSelected,
  onUngroupSelected,
  onLayerAction,
  onReplaceImage,
  onConvertToEditableLayers,
}: DesignInspectorBarProps) {
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [flipH, setFlipH] = useState(Boolean(selectedStyles?.flipX));
  const [flipV, setFlipV] = useState(Boolean(selectedStyles?.flipY));
  const [aspectLocked, setAspectLocked] = useState(
    Boolean(selectedImageSrc) || selectedTagName?.toLowerCase() === "img",
  );
  const [brightness, setBrightness] = useState(selectedStyles?.filterBrightness ?? 0);
  const [contrast, setContrast] = useState(selectedStyles?.filterContrast ?? 0);
  const [saturation, setSaturation] = useState(selectedStyles?.filterSaturation ?? 0);
  const [blur, setBlur] = useState(selectedStyles?.filterBlur ?? 0);
  const [borderStyle, setBorderStyle] = useState<"solid" | "dashed" | "dotted">(
    selectedStyles?.borderStyle === "dashed"
      ? "dashed"
      : selectedStyles?.borderStyle === "dotted"
        ? "dotted"
        : "solid",
  );
  const [blendMode, setBlendMode] = useState<"normal" | "multiply" | "screen" | "overlay">(
    selectedStyles?.mixBlendMode === "multiply" ||
      selectedStyles?.mixBlendMode === "screen" ||
      selectedStyles?.mixBlendMode === "overlay"
      ? selectedStyles.mixBlendMode
      : "normal",
  );
  const [decomposeCleanPlate, setDecomposeCleanPlate] = useState(true);
  const [activeTab, setActiveTab] = useState<InspectorTab>("properties");
  const [showCodeDiff, setShowCodeDiff] = useState(false);
  const [showAllClasses, setShowAllClasses] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);
  const diagnostics = useDesignDiagnostics();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to external tab switch requests from the Design footer Issues badge
  useEffect(() => {
    return subscribeDesignInspectorTab((tab) => {
      setActiveTab(tab);
    });
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- global Esc shortcut to step up to parent container in Design Mode
  useEffect(() => {
    if (!onSelectParent) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      onSelectParent();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSelectParent]);

  const initialPadY = normalizePx(selectedStyles?.paddingY ?? selectedStyles?.padding, "0px");
  const initialPadX = normalizePx(selectedStyles?.paddingX ?? selectedStyles?.padding, "0px");
  const initialMarY = normalizePx(selectedStyles?.marginY ?? selectedStyles?.margin, "0px");
  const initialMarX = normalizePx(selectedStyles?.marginX ?? selectedStyles?.margin, "0px");
  const [splitSpacing, setSplitSpacing] = useState(
    initialPadX !== initialPadY || initialMarX !== initialMarY,
  );

  const [textDraft, setTextDraft] = useState(selectedText ?? "");
  const [layoutDisplay, setLayoutDisplay] = useState<LayoutDisplay>(
    normalizeLayoutDisplay(selectedStyles?.display),
  );
  const [flexDirection, setFlexDirection] = useState<FlexDirection>(
    normalizeFlexDirection(selectedStyles?.flexDirection),
  );
  const [flexWrap, setFlexWrap] = useState<"nowrap" | "wrap">(
    normalizeFlexWrap(selectedStyles?.flexWrap),
  );
  const [alignItems, setAlignItems] = useState(normalizeAlignItems(selectedStyles?.alignItems));
  const [justifyContent, setJustifyContent] = useState(
    normalizeJustifyContent(selectedStyles?.justifyContent),
  );
  const [gridCols, setGridCols] = useState(normalizeGridCols(selectedStyles?.gridColumns));

  const [widthVal, setWidthVal] = useState(normalizeSizeValue(selectedStyles?.width));
  const [heightVal, setHeightVal] = useState(normalizeSizeValue(selectedStyles?.height));
  const [padding, setPadding] = useState(initialPadY);
  const [paddingX, setPaddingX] = useState(initialPadX);
  const [paddingY, setPaddingY] = useState(initialPadY);
  const [margin, setMargin] = useState(initialMarY);
  const [marginX, setMarginX] = useState(initialMarX);
  const [marginY, setMarginY] = useState(initialMarY);
  const [gap, setGap] = useState(normalizePx(selectedStyles?.gap, "0px"));

  const [fontFamily, setFontFamily] = useState(normalizeFontFamily(selectedStyles?.fontFamily));
  const [fontSize, setFontSize] = useState(normalizePx(selectedStyles?.fontSize, "16px"));
  const [fontWeight, setFontWeight] = useState(normalizeWeight(selectedStyles?.fontWeight));
  const [lineHeight, setLineHeight] = useState(normalizeLineHeight(selectedStyles?.lineHeight));
  const [letterSpacing, setLetterSpacing] = useState(
    normalizeLetterSpacing(selectedStyles?.letterSpacing),
  );
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">(
    normalizeTextAlign(selectedStyles?.textAlign),
  );
  const [color, setColor] = useState(normalizeHex(selectedStyles?.color, "#ffffff"));

  const [fill, setFill] = useState(
    selectedStyles?.backgroundColor && selectedStyles.backgroundColor !== "transparent"
      ? normalizeHex(selectedStyles.backgroundColor, "#000000")
      : "transparent",
  );
  const [borderWidth, setBorderWidth] = useState(normalizeBorderWidth(selectedStyles?.borderWidth));
  const [borderColor, setBorderColor] = useState(
    normalizeHex(selectedStyles?.borderColor, "#27272a"),
  );
  const [radius, setRadius] = useState(normalizeRadius(selectedStyles?.borderRadius));
  const [shadowPreset, setShadowPreset] = useState<ShadowPreset>(
    normalizeShadowPreset(selectedStyles?.boxShadow),
  );
  const [opacityPct, setOpacityPct] = useState(normalizeOpacityPct(selectedStyles?.opacity));
  const [objectFit, setObjectFit] = useState<"cover" | "contain" | "fill">(
    normalizeObjectFit(selectedStyles?.objectFit),
  );

  const [positionMode, setPositionMode] = useState<PositionMode>(
    normalizePositionMode(selectedStyles?.position),
  );
  const [overflowMode, setOverflowMode] = useState<"visible" | "hidden">(
    normalizeOverflowMode(selectedStyles?.overflow),
  );
  const [offsetX, setOffsetX] = useState(String(selectedStyles?.translateX ?? 0));
  const [offsetY, setOffsetY] = useState(String(selectedStyles?.translateY ?? 0));
  const [scalePct, setScalePct] = useState(String(selectedStyles?.scale ?? 100));
  const [rotateDeg, setRotateDeg] = useState(String(selectedStyles?.rotate ?? 0));

  const syncSignature = [
    selectedKey ?? "",
    selectedText ?? "",
    selectedStyles?.display ?? "",
    selectedStyles?.flexDirection ?? "",
    selectedStyles?.flexWrap ?? "",
    selectedStyles?.alignItems ?? "",
    selectedStyles?.justifyContent ?? "",
    selectedStyles?.gridColumns ?? "",
    selectedStyles?.fontFamily ?? "",
    selectedStyles?.fontSize ?? "",
    selectedStyles?.fontWeight ?? "",
    selectedStyles?.lineHeight ?? "",
    selectedStyles?.letterSpacing ?? "",
    selectedStyles?.textAlign ?? "",
    selectedStyles?.color ?? "",
    selectedStyles?.backgroundColor ?? "",
    selectedStyles?.padding ?? "",
    selectedStyles?.paddingX ?? "",
    selectedStyles?.paddingY ?? "",
    selectedStyles?.margin ?? "",
    selectedStyles?.marginX ?? "",
    selectedStyles?.marginY ?? "",
    selectedStyles?.gap ?? "",
    selectedStyles?.borderRadius ?? "",
    selectedStyles?.borderWidth ?? "",
    selectedStyles?.borderStyle ?? "",
    selectedStyles?.borderColor ?? "",
    selectedStyles?.mixBlendMode ?? "",
    selectedStyles?.boxShadow ?? "",
    selectedStyles?.opacity ?? "",
    selectedStyles?.width ?? "",
    selectedStyles?.height ?? "",
    selectedStyles?.position ?? "",
    selectedStyles?.overflow ?? "",
    selectedStyles?.objectFit ?? "",
    selectedStyles?.translateX ?? 0,
    selectedStyles?.translateY ?? 0,
    selectedStyles?.scale ?? 100,
    selectedStyles?.rotate ?? 0,
    selectedStyles?.flipX ? "1" : "0",
    selectedStyles?.flipY ? "1" : "0",
    selectedStyles?.filterBrightness ?? 0,
    selectedStyles?.filterContrast ?? 0,
    selectedStyles?.filterSaturation ?? 0,
    selectedStyles?.filterBlur ?? 0,
  ].join("|");
  const [prevSyncSignature, setPrevSyncSignature] = useState(syncSignature);
  const [prevSelectedKey, setPrevSelectedKey] = useState(selectedKey);
  if (syncSignature !== prevSyncSignature) {
    const switchedElement = selectedKey !== prevSelectedKey;
    setPrevSyncSignature(syncSignature);
    setPrevSelectedKey(selectedKey);
    setTextDraft(selectedText ?? "");
    setLayoutDisplay(normalizeLayoutDisplay(selectedStyles?.display));
    setFlexDirection(normalizeFlexDirection(selectedStyles?.flexDirection));
    setFlexWrap(normalizeFlexWrap(selectedStyles?.flexWrap));
    setAlignItems(normalizeAlignItems(selectedStyles?.alignItems));
    setJustifyContent(normalizeJustifyContent(selectedStyles?.justifyContent));
    setGridCols(normalizeGridCols(selectedStyles?.gridColumns));
    setWidthVal(normalizeSizeValue(selectedStyles?.width));
    setHeightVal(normalizeSizeValue(selectedStyles?.height));
    const padY = normalizePx(selectedStyles?.paddingY ?? selectedStyles?.padding, "0px");
    const padX = normalizePx(selectedStyles?.paddingX ?? selectedStyles?.padding, "0px");
    const marY = normalizePx(selectedStyles?.marginY ?? selectedStyles?.margin, "0px");
    const marX = normalizePx(selectedStyles?.marginX ?? selectedStyles?.margin, "0px");
    setPadding(padY);
    setPaddingX(padX);
    setPaddingY(padY);
    setMargin(marY);
    setMarginX(marX);
    setMarginY(marY);
    setFlipH(Boolean(selectedStyles?.flipX));
    setFlipV(Boolean(selectedStyles?.flipY));
    setBrightness(selectedStyles?.filterBrightness ?? 0);
    setContrast(selectedStyles?.filterContrast ?? 0);
    setSaturation(selectedStyles?.filterSaturation ?? 0);
    setBlur(selectedStyles?.filterBlur ?? 0);
    setBorderStyle(
      selectedStyles?.borderStyle === "dashed"
        ? "dashed"
        : selectedStyles?.borderStyle === "dotted"
          ? "dotted"
          : "solid",
    );
    setBlendMode(
      selectedStyles?.mixBlendMode === "multiply" ||
        selectedStyles?.mixBlendMode === "screen" ||
        selectedStyles?.mixBlendMode === "overlay"
        ? selectedStyles.mixBlendMode
        : "normal",
    );
    if (switchedElement) {
      setSplitSpacing(padX !== padY || marX !== marY);
      setAspectLocked(Boolean(selectedImageSrc) || selectedTagName?.toLowerCase() === "img");
      setShowAllClasses(false);
    }
    setGap(normalizePx(selectedStyles?.gap, "0px"));
    setFontFamily(normalizeFontFamily(selectedStyles?.fontFamily));
    setFontSize(normalizePx(selectedStyles?.fontSize, "16px"));
    setFontWeight(normalizeWeight(selectedStyles?.fontWeight));
    setLineHeight(normalizeLineHeight(selectedStyles?.lineHeight));
    setLetterSpacing(normalizeLetterSpacing(selectedStyles?.letterSpacing));
    setTextAlign(normalizeTextAlign(selectedStyles?.textAlign));
    setColor(normalizeHex(selectedStyles?.color, "#ffffff"));
    setFill(
      selectedStyles?.backgroundColor && selectedStyles.backgroundColor !== "transparent"
        ? normalizeHex(selectedStyles.backgroundColor, "#000000")
        : "transparent",
    );
    setBorderWidth(normalizeBorderWidth(selectedStyles?.borderWidth));
    setBorderColor(normalizeHex(selectedStyles?.borderColor, "#27272a"));
    setRadius(normalizeRadius(selectedStyles?.borderRadius));
    setShadowPreset(normalizeShadowPreset(selectedStyles?.boxShadow));
    setOpacityPct(normalizeOpacityPct(selectedStyles?.opacity));
    setObjectFit(normalizeObjectFit(selectedStyles?.objectFit));
    setPositionMode(normalizePositionMode(selectedStyles?.position));
    setOverflowMode(normalizeOverflowMode(selectedStyles?.overflow));
    setOffsetX(String(selectedStyles?.translateX ?? 0));
    setOffsetY(String(selectedStyles?.translateY ?? 0));
    setScalePct(String(selectedStyles?.scale ?? 100));
    setRotateDeg(String(selectedStyles?.rotate ?? 0));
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
  const isArtboardBackground = Boolean(
    isArtboard && selectedKey === '[data-sandbox-artboard="true"]',
  );
  const textRelevant =
    !isArtboardBackground && isTextLikeElement(selectedLabel, selectedText, selectedTagName);
  const mediaRelevant =
    !isArtboardBackground &&
    (selectedTagName?.toLowerCase() === "img" ||
      Boolean(selectedImageSrc) ||
      isMediaElement(selectedLabel, selectedTagName));
  const radiusRelevant =
    !isArtboard || (!textRelevant && selectedLabel !== "Circle" && selectedLabel !== "Line");
  const hasSurfaceActive =
    fill !== "transparent" ||
    borderWidth !== "0px" ||
    borderStyle !== "solid" ||
    blendMode !== "normal" ||
    radius !== "0px" ||
    shadowPreset !== "none" ||
    opacityPct !== "100";
  const hasPhotoAdjustmentsActive =
    brightness !== 0 || contrast !== 0 || saturation !== 0 || blur !== 0;
  const hasAdvancedActive =
    Number(offsetX) !== 0 ||
    Number(offsetY) !== 0 ||
    Number(scalePct) !== 100 ||
    Number(rotateDeg) !== 0 ||
    positionMode !== "relative" ||
    overflowMode !== "visible";
  const hasSpacingActive =
    padding !== "0px" ||
    paddingX !== "0px" ||
    paddingY !== "0px" ||
    margin !== "0px" ||
    marginX !== "0px" ||
    marginY !== "0px";
  const layoutBadge =
    layoutDisplay === "flex"
      ? `Flex · ${flexDirection === "column" ? "Col" : "Row"}`
      : layoutDisplay === "grid"
        ? `Grid · ${gridCols}c`
        : "Block";

  return (
    <aside
      data-sandbox-design-bar
      aria-label="Design inspector"
      className="flex w-full shrink-0 flex-col overflow-hidden bg-transparent text-xs"
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/50 px-3">
        <div role="tablist" aria-label="Inspector tabs" className="inline-flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "properties"}
            onClick={() => setActiveTab("properties")}
            className={ghostButtonClass(
              activeTab === "properties",
              "inline-flex h-6 items-center px-2 text-2xs font-medium",
            )}
          >
            Style
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "changes"}
            onClick={() => setActiveTab("changes")}
            className={ghostButtonClass(
              activeTab === "changes",
              "inline-flex h-6 items-center gap-1.5 px-2 text-2xs font-medium",
            )}
          >
            <span>Changes</span>
            {recent.length > 0 ? (
              <span className="rounded-full bg-primary/15 px-1.5 text-3xs font-medium tabular-nums text-primary">
                {recent.length}
              </span>
            ) : null}
            {diagnostics.length > 0 ? (
              <span
                data-sandbox-design-tab-issues
                className="rounded-full bg-destructive/15 px-1.5 text-3xs font-medium tabular-nums text-destructive"
              >
                {diagnostics.length}
              </span>
            ) : null}
          </button>
        </div>

        <button
          type="button"
          onClick={onPickElement}
          aria-pressed={pickActive}
          aria-label={pickActive ? "Picking element on canvas" : "Select element on canvas"}
          className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-2 text-2xs font-medium transition-colors ${
            pickActive
              ? "bg-primary/15 text-primary"
              : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
          }`}
        >
          <span>{pickActive ? "Picking…" : "Select"}</span>
        </button>
      </div>

      {saveError ? (
        <div
          role="alert"
          data-sandbox-design-save-error
          className="flex items-start justify-between gap-2 border-b border-warning/30 bg-warning-surface px-3 py-2 text-2xs leading-snug text-warning-foreground"
        >
          <span className="min-w-0 break-words">{saveError}</span>
          {onDismissSaveError ? (
            <button
              type="button"
              onClick={onDismissSaveError}
              aria-label="Dismiss save warning"
              className="shrink-0 cursor-pointer rounded px-1 text-2xs font-medium opacity-75 transition-opacity hover:opacity-100"
            >
              ×
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-1 flex-col overflow-y-auto">
        {activeTab === "properties" ? (
          !hasElement ? (
            isArtboard ? (
              <div className="flex flex-col gap-1.5 px-3 py-4 text-left">
                <div className="text-2xs font-medium text-foreground">Canvas Properties</div>
                {artboardDimensions ? (
                  <div className="font-mono text-2xs text-muted-foreground">
                    {artboardDimensions.width} × {artboardDimensions.height} px
                  </div>
                ) : null}
                <p className="text-2xs leading-relaxed text-muted-foreground/80">
                  Select a layer on the artboard, or press T, R, or I to add text, shapes, or
                  images.
                </p>
              </div>
            ) : (
              <div className="px-3 py-6 text-center text-2xs leading-relaxed text-muted-foreground/80">
                Click any block on the artboard or in Layers to customize layout, size, text, and
                style.
              </div>
            )
          ) : (
            <>
              <div className="flex flex-col gap-2 border-b border-border/50 px-3 py-2.5">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-2xs font-medium text-foreground">
                      {selectedDisplayName || selectedLabel}
                    </span>
                    {selectedComponentName ? (
                      <span className="shrink-0 rounded bg-muted/50 px-1.5 py-0.5 font-mono text-3xs text-primary">
                        &lt;{selectedComponentName}&gt;
                      </span>
                    ) : null}
                    {selectedHidden ? (
                      <span className="shrink-0 rounded bg-warning-surface px-1 py-0.5 text-3xs font-medium text-warning-foreground">
                        Hidden
                      </span>
                    ) : null}
                    {selectedLocked ? (
                      <span className="shrink-0 rounded bg-muted/60 px-1 py-0.5 text-3xs font-medium text-muted-foreground">
                        Locked
                      </span>
                    ) : null}
                  </div>
                  {!isArtboardBackground ? (
                    <div className="flex shrink-0 items-center gap-0.5">
                      {onSelectParent ? (
                        <button
                          type="button"
                          onClick={onSelectParent}
                          aria-label="Select parent element"
                          className={ghostButtonClass(
                            false,
                            "inline-flex h-6 items-center px-1.5 text-3xs font-medium",
                          )}
                        >
                          Parent
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onReorderSibling?.("up")}
                        aria-label="Move block up"
                        className={ghostButtonClass(
                          false,
                          "flex size-6 items-center justify-center text-2xs",
                        )}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => onReorderSibling?.("down")}
                        aria-label="Move block down"
                        className={ghostButtonClass(
                          false,
                          "flex size-6 items-center justify-center text-2xs",
                        )}
                      >
                        ↓
                      </button>
                    </div>
                  ) : null}
                </div>
                {!isArtboard && selectedSource ? (
                  <div className="truncate font-mono text-3xs text-muted-foreground/80">
                    {selectedSource.file.split(/[\\/]/).pop()}:{selectedSource.line}
                  </div>
                ) : null}
                {!isArtboard && selectedClassName
                  ? (() => {
                      const tokens = selectedClassName.trim().split(/\s+/).filter(Boolean);
                      if (tokens.length === 0) return null;
                      const visibleTokens = showAllClasses ? tokens : tokens.slice(0, 8);
                      const hiddenCount = tokens.length - visibleTokens.length;
                      return (
                        <div data-sandbox-class-pills className="flex flex-wrap items-center gap-1">
                          {visibleTokens.map((tok) => (
                            <span
                              key={tok}
                              className="inline-flex max-w-full items-center gap-0.5 rounded bg-muted/45 px-1.5 py-0.5 font-mono text-3xs text-foreground/85"
                            >
                              <span className="truncate">{tok}</span>
                              {onRemoveClass ? (
                                <button
                                  type="button"
                                  aria-label={`Remove class ${tok}`}
                                  onClick={() => onRemoveClass(tok)}
                                  className="ml-0.5 cursor-pointer text-muted-foreground transition-colors hover:text-destructive"
                                >
                                  ×
                                </button>
                              ) : null}
                            </span>
                          ))}
                          {hiddenCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => setShowAllClasses(true)}
                              className="cursor-pointer rounded bg-muted/30 px-1.5 py-0.5 font-mono text-3xs text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
                            >
                              +{hiddenCount}
                            </button>
                          ) : tokens.length > 8 ? (
                            <button
                              type="button"
                              onClick={() => setShowAllClasses(false)}
                              className="cursor-pointer rounded bg-muted/30 px-1.5 py-0.5 font-mono text-3xs text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
                            >
                              Less
                            </button>
                          ) : null}
                        </div>
                      );
                    })()
                  : null}
                {onLayerAction && !isArtboardBackground ? (
                  <div className={`grid grid-cols-4 gap-0.5 ${SEGMENT_GROUP_CLASS}`}>
                    <button
                      type="button"
                      aria-pressed={selectedLocked}
                      onClick={() => onLayerAction("lock")}
                      className={segmentButtonClass(selectedLocked, "h-6 text-3xs")}
                    >
                      {selectedLocked ? "Unlock" : "Lock"}
                    </button>
                    <button
                      type="button"
                      aria-pressed={selectedHidden}
                      onClick={() => onLayerAction("hide")}
                      className={segmentButtonClass(selectedHidden, "h-6 text-3xs")}
                    >
                      {selectedHidden ? "Show" : "Hide"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onLayerAction("duplicate")}
                      className={segmentButtonClass(false, "h-6 text-3xs")}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      onClick={() => onLayerAction("delete")}
                      className="h-6 cursor-pointer rounded-sm text-3xs font-medium text-muted-foreground transition-colors hover:bg-destructive/15 hover:text-destructive"
                    >
                      Delete
                    </button>
                  </div>
                ) : null}
              </div>

              {isArtboardBackground ? (
                <Section title="Canvas Background" defaultOpen active={fill !== "#ffffff"}>
                  <div className={`flex items-center justify-between gap-1 ${CONTROL_FIELD_CLASS}`}>
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5">
                      <input
                        type="color"
                        aria-label="Background fill"
                        value={fill === "transparent" ? "#ffffff" : fill}
                        onChange={(e) => {
                          const next = e.target.value;
                          setFill(next);
                          applyCssOrStyle({ "background-color": next }, `background -> ${next}`);
                        }}
                        className="size-3.5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="truncate font-mono text-2xs text-foreground">
                        {fill === "transparent" ? "#ffffff" : fill}
                      </span>
                    </label>
                  </div>
                  <div className="grid grid-cols-6 gap-1.5">
                    {["#ffffff", "#f8fafc", "#f5f0e8", "#e0f2fe", "#18181b", "#0f172a"].map(
                      (swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          aria-label={`Set background ${swatch}`}
                          onClick={() => {
                            setFill(swatch);
                            applyCssOrStyle(
                              { "background-color": swatch },
                              `background -> ${swatch}`,
                            );
                          }}
                          className={`h-6 cursor-pointer rounded-md border transition-transform hover:scale-105 ${
                            fill.toLowerCase() === swatch
                              ? "border-primary ring-1 ring-primary/40"
                              : "border-border/70"
                          }`}
                          style={{ backgroundColor: swatch }}
                        />
                      ),
                    )}
                  </div>
                  {artboardDimensions ? (
                    <div className="font-mono text-3xs text-muted-foreground">
                      {artboardDimensions.width} × {artboardDimensions.height} px
                    </div>
                  ) : null}
                </Section>
              ) : null}

              {!isArtboardBackground && (textRelevant || mediaRelevant) ? (
                <Section
                  title={mediaRelevant ? "Content & Media" : "Content"}
                  defaultOpen
                  autoOpen={textRelevant || mediaRelevant}
                  active={flipH || flipV || hasPhotoAdjustmentsActive}
                >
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
                      className={`${CONTROL_FIELD_CLASS} w-full placeholder:text-muted-foreground/60`}
                    />
                  ) : null}
                  {mediaRelevant ? (
                    <>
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
                      <div className="flex items-center gap-1">
                        {onReplaceImage ? (
                          <button
                            type="button"
                            onClick={() => imageInputRef.current?.click()}
                            className="h-7 flex-1 cursor-pointer rounded-md bg-muted/35 px-2 text-2xs font-medium text-foreground transition-colors hover:bg-accent/60"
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
                            if (isArtboard) {
                              applyCssOrStyle(
                                { flipX: String(nextFlipH) },
                                nextFlipH ? "flip horizontal" : "reset flip horizontal",
                              );
                              return;
                            }
                            const parts = [
                              nextFlipH ? "scaleX(-1)" : "",
                              flipV ? "scaleY(-1)" : "",
                            ].filter(Boolean);
                            applyCssOrStyle(
                              { transform: parts.join(" ") },
                              nextFlipH ? "flip horizontal" : "reset flip horizontal",
                            );
                          }}
                          className={ghostButtonClass(flipH, "h-7 px-2 text-2xs font-medium")}
                        >
                          Flip H
                        </button>
                        <button
                          type="button"
                          aria-pressed={flipV}
                          onClick={() => {
                            const nextFlipV = !flipV;
                            setFlipV(nextFlipV);
                            if (isArtboard) {
                              applyCssOrStyle(
                                { flipY: String(nextFlipV) },
                                nextFlipV ? "flip vertical" : "reset flip vertical",
                              );
                              return;
                            }
                            const parts = [
                              flipH ? "scaleX(-1)" : "",
                              nextFlipV ? "scaleY(-1)" : "",
                            ].filter(Boolean);
                            applyCssOrStyle(
                              { transform: parts.join(" ") },
                              nextFlipV ? "flip vertical" : "reset flip vertical",
                            );
                          }}
                          className={ghostButtonClass(flipV, "h-7 px-2 text-2xs font-medium")}
                        >
                          Flip V
                        </button>
                      </div>
                      {isArtboard ? (
                        <div
                          data-sandbox-photo-adjustments
                          className="flex flex-col gap-1.5 rounded-md bg-muted/20 p-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-3xs font-medium text-muted-foreground">
                              Adjustments
                            </span>
                            {hasPhotoAdjustmentsActive ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setBrightness(0);
                                  setContrast(0);
                                  setSaturation(0);
                                  setBlur(0);
                                  applyCssOrStyle(
                                    {
                                      filterBrightness: "0",
                                      filterContrast: "0",
                                      filterSaturation: "0",
                                      filterBlur: "0",
                                    },
                                    "reset photo adjustments",
                                  );
                                }}
                                className="cursor-pointer rounded px-1 py-0.5 text-3xs font-medium text-primary hover:bg-primary/10"
                              >
                                Reset
                              </button>
                            ) : null}
                          </div>
                          {(
                            [
                              {
                                id: "filterBrightness",
                                label: "Brightness",
                                value: brightness,
                                min: -100,
                                max: 100,
                                onChange: (v: number) => {
                                  setBrightness(v);
                                  applyCssOrStyle(
                                    { filterBrightness: String(v) },
                                    `brightness -> ${v}`,
                                  );
                                },
                              },
                              {
                                id: "filterContrast",
                                label: "Contrast",
                                value: contrast,
                                min: -100,
                                max: 100,
                                onChange: (v: number) => {
                                  setContrast(v);
                                  applyCssOrStyle(
                                    { filterContrast: String(v) },
                                    `contrast -> ${v}`,
                                  );
                                },
                              },
                              {
                                id: "filterSaturation",
                                label: "Saturation",
                                value: saturation,
                                min: -100,
                                max: 100,
                                onChange: (v: number) => {
                                  setSaturation(v);
                                  applyCssOrStyle(
                                    { filterSaturation: String(v) },
                                    `saturation -> ${v}`,
                                  );
                                },
                              },
                              {
                                id: "filterBlur",
                                label: "Blur",
                                value: blur,
                                min: 0,
                                max: 100,
                                onChange: (v: number) => {
                                  setBlur(v);
                                  applyCssOrStyle({ filterBlur: String(v) }, `blur -> ${v}`);
                                },
                              },
                            ] as const
                          ).map((adj) => (
                            <label key={adj.id} className="flex flex-col gap-0.5">
                              <div className="flex items-center justify-between text-3xs">
                                <span className="text-muted-foreground">{adj.label}</span>
                                <span className="font-mono tabular-nums text-foreground/85">
                                  {adj.value > 0 && adj.min < 0 ? `+${adj.value}` : adj.value}
                                </span>
                              </div>
                              <input
                                type="range"
                                aria-label={adj.label}
                                min={adj.min}
                                max={adj.max}
                                step={1}
                                value={adj.value}
                                onChange={(e) => adj.onChange(Number(e.target.value))}
                                className="h-1.5 w-full cursor-pointer accent-primary"
                              />
                            </label>
                          ))}
                        </div>
                      ) : (
                        <div
                          role="group"
                          aria-label="Image object fit"
                          className={`grid grid-cols-3 ${SEGMENT_GROUP_CLASS}`}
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
                              className={segmentButtonClass(objectFit === fit, "h-6 capitalize")}
                            >
                              {fit}
                            </button>
                          ))}
                        </div>
                      )}
                      {isArtboard && onConvertToEditableLayers ? (
                        <div className="flex flex-col gap-2 pt-1">
                          <button
                            type="button"
                            data-sandbox-convert-editable-layers
                            onClick={() =>
                              onConvertToEditableLayers({ cleanPlate: decomposeCleanPlate })
                            }
                            className="h-7 w-full cursor-pointer rounded-md bg-primary px-2.5 text-2xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                          >
                            Convert to Editable Layers
                          </button>
                          <label className="flex cursor-pointer items-center gap-1.5 text-3xs text-muted-foreground/80 hover:text-foreground">
                            <input
                              type="checkbox"
                              checked={decomposeCleanPlate}
                              onChange={(event) =>
                                setDecomposeCleanPlate(event.currentTarget.checked)
                              }
                              className="size-3 rounded border-border accent-primary"
                            />
                            <span>Separate clean-plate background</span>
                          </label>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </Section>
              ) : null}

              {!isArtboard ? (
                <Section
                  title="Layout"
                  defaultOpen={!textRelevant || layoutDisplay !== "block"}
                  autoOpen={layoutDisplay !== "block"}
                  active={layoutDisplay !== "block"}
                  rightSlot={
                    <span className="text-3xs text-muted-foreground/80">{layoutBadge}</span>
                  }
                >
                  <div
                    role="group"
                    aria-label="Display layout"
                    className={`grid grid-cols-3 ${SEGMENT_GROUP_CLASS}`}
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
                        className={segmentButtonClass(layoutDisplay === mode, "h-6 capitalize")}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  {layoutDisplay === "flex" ? (
                    <div className="flex flex-col gap-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className={`inline-flex h-7 items-center ${SEGMENT_GROUP_CLASS}`}>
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
                              className={segmentButtonClass(
                                flexDirection === dir.value,
                                "h-6 flex-1 text-3xs",
                              )}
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
                          className={`${CONTROL_SELECT_CLASS} px-1.5 text-3xs`}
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
                          className={`${CONTROL_SELECT_CLASS} px-1.5 text-3xs`}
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
                          className={ghostButtonClass(
                            flexWrap === "wrap",
                            "h-7 px-1.5 text-3xs font-medium",
                          )}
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
                        className={`inline-flex h-7 items-center ${SEGMENT_GROUP_CLASS}`}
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
                            className={segmentButtonClass(gridCols === cols, "h-6 flex-1 text-3xs")}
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

              {!isArtboardBackground ? (
                <Section
                  title={isArtboard ? "Dimensions" : "Size & Space"}
                  defaultOpen
                  active={!isArtboard && hasSpacingActive}
                  rightSlot={
                    isArtboard ? (
                      <button
                        type="button"
                        aria-pressed={aspectLocked}
                        aria-label={aspectLocked ? "Unlock aspect ratio" : "Lock aspect ratio"}
                        onClick={() => setAspectLocked((prev) => !prev)}
                        className={ghostButtonClass(
                          aspectLocked,
                          "px-1.5 py-0.5 text-3xs font-medium",
                        )}
                      >
                        {aspectLocked ? "Ratio: Locked" : "Ratio: Free"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSplitSpacing((prev) => !prev)}
                        className={ghostButtonClass(splitSpacing, "px-1.5 py-0.5 text-3xs")}
                      >
                        {splitSpacing ? "All sides" : "Split X/Y"}
                      </button>
                    )
                  }
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    <AxisScrubberInput
                      axis="W"
                      ariaLabel="Width"
                      value={widthVal}
                      range={PX_NON_NEGATIVE}
                      {...(!isArtboard ? { keywords: ["auto", "100%", "50%", "fit-content"] } : {})}
                      onCommit={(next) => {
                        const nextW = parseLeadingNumber(next);
                        const curW = parseLeadingNumber(widthVal);
                        const curH = parseLeadingNumber(heightVal);
                        setWidthVal(next);
                        if (
                          isArtboard &&
                          aspectLocked &&
                          nextW &&
                          nextW > 0 &&
                          curW &&
                          curW > 0 &&
                          curH &&
                          curH > 0
                        ) {
                          const nextH = `${Math.max(1, Math.round((nextW / curW) * curH))}px`;
                          setHeightVal(nextH);
                          applyCssOrStyle(
                            { width: next, height: nextH },
                            `size -> ${next} × ${nextH}`,
                          );
                          return;
                        }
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
                      {...(!isArtboard ? { keywords: ["auto", "100%", "fit-content"] } : {})}
                      onCommit={(next) => {
                        const nextH = parseLeadingNumber(next);
                        const curW = parseLeadingNumber(widthVal);
                        const curH = parseLeadingNumber(heightVal);
                        setHeightVal(next);
                        if (
                          isArtboard &&
                          aspectLocked &&
                          nextH &&
                          nextH > 0 &&
                          curW &&
                          curW > 0 &&
                          curH &&
                          curH > 0
                        ) {
                          const nextW = `${Math.max(1, Math.round((nextH / curH) * curW))}px`;
                          setWidthVal(nextW);
                          applyCssOrStyle(
                            { width: nextW, height: next },
                            `size -> ${nextW} × ${next}`,
                          );
                          return;
                        }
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
                              applyCssOrStyle({ "padding-inline": next }, `padding-x -> ${next}`);
                            }}
                          />
                          <AxisScrubberInput
                            axis="PY"
                            ariaLabel="Vertical padding"
                            value={paddingY}
                            range={PX_NON_NEGATIVE}
                            onCommit={(next) => {
                              setPaddingY(next);
                              applyCssOrStyle({ "padding-block": next }, `padding-y -> ${next}`);
                            }}
                          />
                          <AxisScrubberInput
                            axis="MX"
                            ariaLabel="Horizontal margin"
                            value={marginX}
                            range={PX_SIGNED}
                            onCommit={(next) => {
                              setMarginX(next);
                              applyCssOrStyle({ "margin-inline": next }, `margin-x -> ${next}`);
                            }}
                          />
                          <AxisScrubberInput
                            axis="MY"
                            ariaLabel="Vertical margin"
                            value={marginY}
                            range={PX_SIGNED}
                            onCommit={(next) => {
                              setMarginY(next);
                              applyCssOrStyle({ "margin-block": next }, `margin-y -> ${next}`);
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
              ) : null}

              {!isArtboardBackground && (!isArtboard || (!mediaRelevant && textRelevant)) ? (
                <Section
                  title="Typography"
                  defaultOpen={textRelevant}
                  autoOpen={textRelevant}
                  active={Boolean(fontFamily) || textAlign !== "left"}
                >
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
                    className={CONTROL_SELECT_CLASS}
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
                      className={CONTROL_SELECT_CLASS}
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
                      className={CONTROL_SELECT_CLASS}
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
                      className={CONTROL_SELECT_CLASS}
                    >
                      {TRACKING_OPTIONS.map((t) => (
                        <option key={t.value} value={t.value}>
                          Track: {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label
                      className={`flex cursor-pointer items-center gap-1.5 ${CONTROL_FIELD_CLASS}`}
                    >
                      <input
                        type="color"
                        aria-label="Text color"
                        value={color}
                        onChange={(e) => {
                          const next = e.target.value;
                          setColor(next);
                          applyCssOrStyle({ color: next }, `color -> ${next}`);
                        }}
                        className="size-3.5 shrink-0 cursor-pointer border-0 bg-transparent p-0"
                      />
                      <span className="truncate font-mono text-2xs text-foreground">{color}</span>
                    </label>
                    <div
                      role="group"
                      aria-label="Text alignment"
                      className={`grid h-7 grid-cols-3 ${SEGMENT_GROUP_CLASS}`}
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
                          className={segmentButtonClass(textAlign === align, "uppercase text-3xs")}
                        >
                          {align[0]}
                        </button>
                      ))}
                    </div>
                  </div>
                </Section>
              ) : null}

              {!isArtboardBackground ? (
                <Section title="Appearance" defaultOpen active={hasSurfaceActive}>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div
                      className={`flex items-center justify-between gap-1 ${CONTROL_FIELD_CLASS}`}
                    >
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
                          className={`size-3.5 shrink-0 cursor-pointer border-0 bg-transparent p-0 transition-opacity ${
                            fill === "transparent" ? "opacity-35" : ""
                          }`}
                        />
                        <span className="truncate font-mono text-2xs text-foreground">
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
                          className="cursor-pointer text-2xs text-muted-foreground transition-colors hover:text-foreground"
                        >
                          ×
                        </button>
                      ) : null}
                    </div>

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

                    <div className={`flex items-center gap-1.5 ${CONTROL_FIELD_CLASS}`}>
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
                            {
                              "border-width": w,
                              "border-style": borderStyle,
                              "border-color": next,
                            },
                            `border-color -> ${next}`,
                          );
                        }}
                        className={`size-3.5 shrink-0 cursor-pointer border-0 bg-transparent p-0 transition-opacity ${
                          borderWidth === "0px" ? "opacity-35" : ""
                        }`}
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
                                  "border-style": borderStyle,
                                  "border-color": borderColor,
                                },
                            `border-width -> ${next}`,
                          );
                        }}
                        className="min-w-0 flex-1 cursor-pointer bg-transparent text-2xs text-foreground outline-none"
                      >
                        <option value="0px">No border</option>
                        <option value="1px">1px</option>
                        <option value="2px">2px</option>
                        <option value="4px">4px</option>
                        <option value="6px">6px</option>
                        <option value="8px">8px</option>
                      </select>
                    </div>

                    {radiusRelevant ? (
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
                    ) : null}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div
                      role="group"
                      aria-label="Stroke style"
                      className={`grid h-7 grid-cols-3 ${SEGMENT_GROUP_CLASS}`}
                    >
                      {(
                        [
                          { id: "solid", label: "Solid" },
                          { id: "dashed", label: "Dash" },
                          { id: "dotted", label: "Dot" },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          aria-pressed={borderStyle === st.id}
                          onClick={() => {
                            setBorderStyle(st.id);
                            applyCssOrStyle({ "border-style": st.id }, `stroke-style -> ${st.id}`);
                          }}
                          className={segmentButtonClass(borderStyle === st.id, "text-3xs")}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                    <select
                      aria-label="Blend mode"
                      value={blendMode}
                      onChange={(e) => {
                        const next = e.target.value as "normal" | "multiply" | "screen" | "overlay";
                        setBlendMode(next);
                        applyCssOrStyle({ "mix-blend-mode": next }, `blend-mode -> ${next}`);
                      }}
                      className={CONTROL_SELECT_CLASS}
                    >
                      <option value="normal">Blend: Normal</option>
                      <option value="multiply">Blend: Multiply</option>
                      <option value="screen">Blend: Screen</option>
                      <option value="overlay">Blend: Overlay</option>
                    </select>
                  </div>

                  <div
                    role="group"
                    aria-label="Shadow preset"
                    className={`grid grid-cols-4 ${SEGMENT_GROUP_CLASS}`}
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
                          applyCssOrStyle(
                            { "box-shadow": SHADOW_VALUES[s.id] },
                            `shadow -> ${s.id}`,
                          );
                        }}
                        className={segmentButtonClass(shadowPreset === s.id, "h-6 text-3xs")}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </Section>
              ) : null}

              {!isArtboardBackground ? (
                <Section
                  title={isArtboard ? "Transform" : "Position & Transform"}
                  defaultOpen={isArtboard || hasAdvancedActive}
                  autoOpen={hasAdvancedActive}
                  active={hasAdvancedActive}
                  rightSlot={
                    hasAdvancedActive ? (
                      <button
                        type="button"
                        data-sandbox-reset-xy
                        onClick={() => {
                          setOffsetX("0");
                          setOffsetY("0");
                          setScalePct("100");
                          setRotateDeg("0");
                          setPositionMode("relative");
                          setOverflowMode("visible");
                          applyCssOrStyle(
                            isArtboard
                              ? { transform: "" }
                              : { transform: "", position: "relative", overflow: "visible" },
                            "reset position",
                          );
                        }}
                        className="cursor-pointer rounded-md px-1.5 py-0.5 text-3xs font-medium text-primary transition-colors hover:bg-primary/10"
                      >
                        Reset
                      </button>
                    ) : null
                  }
                >
                  {isArtboard && onAlign ? (
                    <div className="flex flex-col gap-1.5">
                      <div
                        role="group"
                        aria-label="Align layers"
                        data-sandbox-align-bar
                        className={`grid grid-cols-6 gap-0.5 ${SEGMENT_GROUP_CLASS}`}
                      >
                        {(
                          [
                            { id: "left", label: "⇤", title: "Align Left" },
                            { id: "center-h", label: "↔", title: "Align Center Horizontal" },
                            { id: "right", label: "⇥", title: "Align Right" },
                            { id: "top", label: "⤒", title: "Align Top" },
                            { id: "center-v", label: "↕", title: "Align Center Vertical" },
                            { id: "bottom", label: "⤓", title: "Align Bottom" },
                          ] as const
                        ).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            aria-label={item.title}
                            onClick={() => onAlign(item.id)}
                            className={segmentButtonClass(false, "h-6 text-2xs")}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                      {selectedIsMultiSelect && onGroupSelected ? (
                        <button
                          type="button"
                          onClick={onGroupSelected}
                          className="h-6 w-full cursor-pointer rounded-md bg-muted/35 px-2 text-3xs font-medium text-foreground transition-colors hover:bg-accent/60"
                        >
                          Group Layers (⌘G)
                        </button>
                      ) : null}
                      {selectedIsGroup && onUngroupSelected ? (
                        <button
                          type="button"
                          onClick={onUngroupSelected}
                          className="h-6 w-full cursor-pointer rounded-md bg-muted/35 px-2 text-3xs font-medium text-foreground transition-colors hover:bg-accent/60"
                        >
                          Ungroup Layers (⇧⌘G)
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {!isArtboard ? (
                    <div
                      role="group"
                      aria-label="Position mode"
                      className={`grid grid-cols-3 ${SEGMENT_GROUP_CLASS}`}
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
                          className={segmentButtonClass(
                            positionMode === mode.value,
                            "h-6 text-3xs",
                          )}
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
                    <div className="flex h-7 items-center justify-between px-0.5 text-2xs">
                      <span className="text-3xs text-muted-foreground/80">Clip overflow</span>
                      <button
                        type="button"
                        aria-pressed={overflowMode === "hidden"}
                        onClick={() => {
                          const next = overflowMode === "hidden" ? "visible" : "hidden";
                          setOverflowMode(next);
                          applyCssOrStyle({ overflow: next }, `overflow -> ${next}`);
                        }}
                        className={ghostButtonClass(
                          overflowMode === "hidden",
                          "h-6 px-2 text-3xs font-medium",
                        )}
                      >
                        {overflowMode === "hidden" ? "Hidden" : "Visible"}
                      </button>
                    </div>
                  ) : null}
                </Section>
              ) : null}
            </>
          )
        ) : (
          <div className="flex flex-col">
            <div
              data-sandbox-design-diagnostics
              className="flex flex-col border-b border-border/60 bg-background/60"
            >
              <div className="flex items-center justify-between gap-1.5 border-b border-border/50 px-3 py-2">
                <span className="truncate whitespace-nowrap text-2xs font-medium text-foreground">
                  Diagnostics ({diagnostics.length})
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    data-sandbox-copy-diagnostics-report
                    onClick={() => {
                      const workspaceState = getDesignWorkspaceState();
                      const report = formatDesignDiagnosticsReport({
                        diagnostics,
                        recentEdits: recent,
                        surface: isArtboard ? "Artboard" : "Live Site",
                        activeUrl: workspaceState.activeUrl,
                        workspaceRoot: activeWorkspaceRoot ?? null,
                      });
                      const markCopied = () => {
                        setCopiedReport(true);
                        window.setTimeout(() => setCopiedReport(false), 1800);
                      };
                      const fallbackCopy = () => {
                        const textarea = document.createElement("textarea");
                        textarea.value = report;
                        textarea.setAttribute("readonly", "");
                        textarea.style.position = "fixed";
                        textarea.style.opacity = "0";
                        document.body.appendChild(textarea);
                        textarea.select();
                        const ok = document.execCommand("copy");
                        textarea.remove();
                        if (ok) markCopied();
                      };
                      if (navigator.clipboard?.writeText) {
                        void navigator.clipboard
                          .writeText(report)
                          .then(markCopied)
                          .catch(fallbackCopy);
                      } else {
                        fallbackCopy();
                      }
                    }}
                    className={ghostButtonClass(
                      copiedReport,
                      "whitespace-nowrap px-1.5 py-0.5 text-3xs font-medium",
                    )}
                  >
                    {copiedReport ? "Copied" : "Copy Report"}
                  </button>
                  {diagnostics.length > 0 ? (
                    <button
                      type="button"
                      data-sandbox-clear-diagnostics
                      onClick={() => clearDesignDiagnostics()}
                      className={ghostButtonClass(
                        false,
                        "whitespace-nowrap px-1.5 py-0.5 text-3xs",
                      )}
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>
              {diagnostics.length > 0 ? (
                <ul className="max-h-60 divide-y divide-border/40 overflow-y-auto text-2xs">
                  {diagnostics.map((entry) => {
                    const badgeStyle: Record<DesignDiagnosticStatus, string> = {
                      failed: "bg-destructive/15 text-destructive",
                      "preview-only": "bg-warning/20 text-warning-foreground",
                      blocked: "bg-warning/20 text-warning-foreground",
                      "css-fallback": "bg-info/15 text-info",
                    };
                    const badgeLabel: Record<DesignDiagnosticStatus, string> = {
                      failed: "Failed",
                      "preview-only": "Preview only",
                      blocked: "Blocked",
                      "css-fallback": "CSS fallback",
                    };
                    const shortFile = entry.file
                      ? `${entry.file.split(/[\\/]/).pop() || entry.file}${entry.line !== undefined ? `:${entry.line}` : ""}`
                      : null;
                    return (
                      <li key={entry.id} className="space-y-1 px-3 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-foreground">
                            {entry.action}
                          </span>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-3xs font-medium ${badgeStyle[entry.status]}`}
                          >
                            {badgeLabel[entry.status]}
                          </span>
                        </div>
                        {entry.targetLabel || entry.selector ? (
                          <div className="truncate font-mono text-3xs text-muted-foreground">
                            <span>Target: </span>
                            {entry.targetLabel ? (
                              <span className="text-foreground/85">{entry.targetLabel}</span>
                            ) : null}
                            {entry.selector ? (
                              <span className="opacity-75">
                                {entry.targetLabel ? ` (${entry.selector})` : entry.selector}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {shortFile ? (
                          <div className="truncate font-mono text-3xs text-muted-foreground">
                            File: <span className="text-foreground/85">{shortFile}</span>
                          </div>
                        ) : null}
                        <div className="break-words text-3xs leading-snug text-muted-foreground">
                          {entry.reason}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="px-3 py-2.5 text-3xs text-muted-foreground/80">
                  No issues recorded. Failed, preview-only, or blocked edits appear here with their
                  exact cause.
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2.5">
              <span className="text-2xs font-medium text-muted-foreground">
                Recent Changes ({recent.length})
              </span>
              <div className="flex items-center gap-1">
                {onRefreshDiff ? (
                  <button
                    type="button"
                    onClick={onRefreshDiff}
                    className={ghostButtonClass(false, "px-1.5 py-0.5 text-3xs")}
                  >
                    Refresh
                  </button>
                ) : null}
                {recent.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => clearRecentVisualEdits()}
                    className={ghostButtonClass(false, "px-1.5 py-0.5 text-3xs")}
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
            {recent.length > 0 ? (
              <ul className="divide-y divide-border/40 text-2xs">
                {recent.map((item) => (
                  <li key={item.id} className="px-3 py-2">
                    <div className="font-medium text-foreground">{item.summary}</div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-3xs text-muted-foreground/80">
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
              <div className="px-3 py-6 text-center text-2xs leading-relaxed text-muted-foreground/80">
                No changes recorded yet. Your edits save automatically and appear here in plain
                English.
              </div>
            )}
            {!isArtboard && gitDiffSummary ? (
              <div className="flex flex-col gap-2 border-t border-border/50 px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-2xs font-medium text-muted-foreground">Code Diff</span>
                  <button
                    type="button"
                    onClick={() => setShowCodeDiff((prev) => !prev)}
                    className={ghostButtonClass(showCodeDiff, "px-1.5 py-0.5 text-3xs font-medium")}
                  >
                    {showCodeDiff ? "Hide code diff" : "Show code diff"}
                  </button>
                </div>
                {showCodeDiff ? (
                  <pre className="max-h-64 overflow-auto rounded-md bg-muted/35 p-2 font-mono text-3xs leading-relaxed">
                    {(() => {
                      let offset = 0;
                      return gitDiffSummary.split("\n").map((line) => {
                        const lineKey = offset;
                        offset += line.length + 1;
                        const tone =
                          line.startsWith("+") && !line.startsWith("+++")
                            ? "text-success"
                            : line.startsWith("-") && !line.startsWith("---")
                              ? "text-destructive"
                              : line.startsWith("@@") || line.startsWith("diff --git")
                                ? "text-info"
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
