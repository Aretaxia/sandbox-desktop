import {
  CLASS_RULE,
  ClassFamily,
  LiveProp,
  Side,
  activeIndex,
  arbitraryFamily,
  familyRule,
  utilityOf,
  variantOf,
  type ClassRule,
  type StyleProp,
} from "./live-fields.ts";
import type { FileChange, ReadFile } from "./files.ts";
import { ElementState, variantOfState } from "./element-state.ts";
import { classSlot, hasInterpolatedClass, safeIn } from "./computed-class.ts";
import { liveTheme, tokenFor, type LiveTheme } from "./live-tokens.ts";
import { SPACING_STEPS, tailwindToken } from "./tailwind-property.ts";
import { colourOf } from "./token-colour.ts";

export type LiveAt = { file: string; line: number; col: number };

export type LiveChange = {
  prop: LiveProp;
  family?: string;
  value: string;
  side?: Side;
  was?: string;
  viewport?: number;
  state?: ElementState;
  variant?: string;
};

export type LivePatched = { files: FileChange[]; skipped: string[] };

const EMPTY_ARBITRARY = /\[(?:[\w-]+:)?\]/;
const CLASS_ATTR = /(\s(?:class|className)=)("([^"{}]*)"|\{)/;

export function offsetOf(text: string, at: LiveAt): number {
  const lines = text.split("\n");
  if (at.line < 1 || at.line > lines.length) {
    return -1;
  }
  return lines.slice(0, at.line - 1).reduce((sum, l) => sum + l.length + 1, 0) + at.col - 1;
}

export function openTagEnd(text: string, start: number): number {
  let quote = "";
  let depth = 0;
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      quote = ch === quote ? "" : quote;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    depth += ch === "{" ? 1 : ch === "}" ? -1 : 0;
    if (ch === ">" && depth === 0) {
      return i;
    }
  }
  return -1;
}

const joined = (...variants: (string | undefined)[]) => variants.filter(Boolean).join(":");

function swapped(
  cls: string,
  rule: ClassRule,
  made: string,
  side: Side,
  viewport: number,
  state: ElementState,
  breakpoint?: string,
): string {
  const parts = cls.split(/(\s+)/);
  const variant = joined(breakpoint, variantOfState(state));
  if (variant || breakpoint !== undefined) {
    return inVariant(parts, rule, made, side, variant);
  }
  const at = activeIndex(parts, (utility: string) => rule.owns(utility, side), viewport);
  if (at < 0) {
    return [cls.trimEnd(), made].filter(Boolean).join(" ");
  }
  const active = variantOf(parts[at]);
  const conflicting = parts
    .map((part, i) =>
      i !== at && part.trim() && variantOf(part) === active && rule.owns(utilityOf(part), side)
        ? i
        : -1,
    )
    .filter((i) => i >= 0);
  parts[at] = made && active ? `${active}:${made}` : made;
  conflicting.forEach((i) => (parts[i] = ""));
  return parts
    .join("")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function inVariant(
  parts: string[],
  rule: ClassRule,
  made: string,
  side: Side,
  variant: string,
): string {
  const owned = parts
    .map((part, i) =>
      part.trim() && variantOf(part) === variant && rule.owns(utilityOf(part), side) ? i : -1,
    )
    .filter((i) => i >= 0);
  const [first, ...rest] = owned;
  const token = made && variant ? `${variant}:${made}` : made;
  if (first === undefined) {
    return [parts.join("").trim(), token].filter(Boolean).join(" ");
  }
  parts[first] = token;
  rest.forEach((i) => (parts[i] = ""));
  return parts
    .join("")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function added(open: string, closing: number, attr: string, made: string, variant: string): string {
  const token = variant && made ? `${variant}:${made}` : made;
  return token
    ? `${open.slice(0, closing).trimEnd()} ${attr}="${token}"${open.slice(closing)}`
    : open;
}

const label = (at: LiveAt) => `${at.file}:${at.line}`;

async function classPatch(
  read: ReadFile,
  at: LiveAt,
  change: LiveChange,
  rule: ClassRule,
): Promise<LivePatched> {
  if (EMPTY_ARBITRARY.test(change.value)) {
    return { files: [], skipped: [] };
  }

  const text = await read(at.file);
  const start = text === null ? -1 : offsetOf(text, at);
  const end = start < 0 || text![start] !== "<" ? -1 : openTagEnd(text!, start);
  if (end < 0) {
    return { files: [], skipped: [`${label(at)}: the element is not where the page says`] };
  }

  const source = text!;
  const open = source.slice(start, end + 1);
  const found = open.match(CLASS_ATTR);
  const literal = found !== null && found[3] !== undefined;
  const slot = literal ? null : classSlot(open);
  if (!literal && !slot && hasInterpolatedClass(open)) {
    return { files: [], skipped: [`${label(at)}: class is not a literal, not written`] };
  }

  const side = change.side ?? Side.All;
  const state = change.state ?? ElementState.Default;
  const reset = change.value === "" && state !== ElementState.Default;
  const made = reset ? "" : rule.make(change.value, side);
  if (slot) {
    const current = open.slice(slot.start, slot.end);
    const rewritten = swapped(
      current,
      rule,
      made,
      side,
      change.viewport ?? 0,
      state,
      change.variant,
    );
    const text = slot.interpolated && rewritten ? `${rewritten} ` : rewritten;
    if (!safeIn(text, slot)) {
      return { files: [], skipped: [`${label(at)}: class is not a literal, not written`] };
    }
    const after = source.slice(0, start + slot.start) + text + source.slice(start + slot.end);
    return after === source
      ? { files: [], skipped: [] }
      : { files: [{ path: at.file, before: source, after }], skipped: [] };
  }

  const closing = open.endsWith("/>") ? open.length - 2 : open.length - 1;
  const attr = /\.(t|j)sx$/.test(at.file) ? "className" : "class";
  const next = found
    ? open.replace(
        CLASS_ATTR,
        `$1"${swapped(found[3] ?? "", rule, made, side, change.viewport ?? 0, state, change.variant)}"`,
      )
    : added(open, closing, attr, made, joined(change.variant, variantOfState(state)));
  const after = source.slice(0, start) + next + source.slice(end + 1);
  return { files: after === source ? [] : [{ path: at.file, before: source, after }], skipped: [] };
}

export function stylePatch(read: ReadFile, at: LiveAt, change: LiveChange): Promise<LivePatched> {
  if (change.prop === LiveProp.Class) {
    const rule = familyRule(change.family ?? "");
    return rule
      ? classPatch(read, at, change, rule)
      : Promise.resolve({
          files: [],
          skipped: [`${label(at)}: unknown class family ${change.family}`],
        });
  }
  const rule =
    CLASS_RULE[change.prop as StyleProp] ?? (change.family ? familyRule(change.family) : undefined);
  if (!rule) {
    return Promise.resolve({
      files: [],
      skipped: [`${label(at)}: unsupported style property ${change.prop}`],
    });
  }
  return classPatch(read, at, change, rule);
}

export async function removeClassToken(
  read: ReadFile,
  at: LiveAt,
  token: string,
): Promise<LivePatched> {
  const trimmed = token.trim();
  if (!trimmed) {
    return { files: [], skipped: [] };
  }
  return classPatch(
    read,
    at,
    { prop: LiveProp.Class, value: "" },
    { make: () => "", owns: (t) => t === trimmed },
  );
}

const CLEAN_COLOUR_NAMED: Record<string, string> = {
  "#ffffff": "white",
  "#000000": "black",
  "#00000000": "transparent",
};

const SPACE_LENGTH = /^(-?[\d.]+)(px|rem)?$/;
const BORDER_WIDTH_PX = /^(\d+(?:\.\d+)?)px$/;
const BORDER_WIDTH_SCALE: Record<string, string> = {
  "0": "border-0",
  "0px": "border-0",
  "1px": "border",
  "2px": "border-2",
  "4px": "border-4",
  "8px": "border-8",
};
const FONT_WEIGHT_ALIASES: Record<string, string> = {
  normal: "400",
  bold: "700",
};
const TEXT_ALIGN_VALUES = new Set(["left", "center", "right", "justify", "start", "end"]);
const TEXT_CASE_MAP: Record<string, string> = {
  uppercase: "uppercase",
  lowercase: "lowercase",
  capitalize: "capitalize",
  none: "normal-case",
};
const FONT_STYLE_MAP: Record<string, string> = {
  italic: "italic",
  normal: "not-italic",
};
const TEXT_DECORATION_MAP: Record<string, string> = {
  underline: "underline",
  "line-through": "line-through",
  overline: "overline",
  none: "no-underline",
};
const DISPLAY_MAP: Record<string, string> = {
  block: "block",
  "inline-block": "inline-block",
  inline: "inline",
  flex: "flex",
  "inline-flex": "inline-flex",
  grid: "grid",
  "inline-grid": "inline-grid",
  contents: "contents",
  "flow-root": "flow-root",
  none: "hidden",
};
const FLEX_DIRECTION_MAP: Record<string, string> = {
  row: "flex-row",
  column: "flex-col",
  "row-reverse": "flex-row-reverse",
  "column-reverse": "flex-col-reverse",
};
const ALIGN_ITEMS_MAP: Record<string, string> = {
  "flex-start": "items-start",
  start: "items-start",
  "flex-end": "items-end",
  end: "items-end",
  center: "items-center",
  baseline: "items-baseline",
  stretch: "items-stretch",
};
const JUSTIFY_CONTENT_MAP: Record<string, string> = {
  "flex-start": "justify-start",
  start: "justify-start",
  "flex-end": "justify-end",
  end: "justify-end",
  center: "justify-center",
  "space-between": "justify-between",
  "space-around": "justify-around",
  "space-evenly": "justify-evenly",
  stretch: "justify-stretch",
};
const FLEX_WRAP_MAP: Record<string, string> = {
  wrap: "flex-wrap",
  nowrap: "flex-nowrap",
  "wrap-reverse": "flex-wrap-reverse",
};
const SHADOW_PRESET_MAP: Record<string, string> = {
  none: "shadow-none",
  "0 1px 2px rgba(0, 0, 0, 0.08)": "shadow-sm",
  "0 4px 12px rgba(0, 0, 0, 0.14)": "shadow-md",
  "0 12px 28px rgba(0, 0, 0, 0.22)": "shadow-lg",
};
const LINE_HEIGHT_MAP: Record<string, string> = {
  "1": "leading-none",
  "1.25": "leading-tight",
  "1.375": "leading-snug",
  "1.5": "leading-normal",
  "1.625": "leading-relaxed",
  "2": "leading-loose",
};
const LETTER_SPACING_MAP: Record<string, string> = {
  "-0.05em": "tracking-tighter",
  "-0.025em": "tracking-tight",
  "-0.02em": "tracking-tight",
  "0": "tracking-normal",
  "0em": "tracking-normal",
  "0px": "tracking-normal",
  normal: "tracking-normal",
  "0.02em": "tracking-wide",
  "0.025em": "tracking-wide",
  "0.05em": "tracking-wider",
  "0.06em": "tracking-wider",
  "0.1em": "tracking-widest",
};
const LINE_HEIGHT_VALUE = /^[\d.]+(?:px|rem|em|%)?$/;
const LETTER_SPACING_VALUE = /^-?[\d.]+(?:px|rem|em)$/;

function tailwindFontFamilyToken(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return "";
  const first =
    lower
      .split(",")[0]
      ?.trim()
      .replace(/^['"]|['"]$/g, "") ?? "";
  if (
    first === "system-ui" ||
    first === "-apple-system" ||
    first === "sans-serif" ||
    first === "ui-sans-serif"
  ) {
    return "font-sans";
  }
  if (
    first === "georgia" ||
    first === "serif" ||
    first === "ui-serif" ||
    first === "times new roman"
  ) {
    return "font-serif";
  }
  if (
    first === "ui-monospace" ||
    first === "monospace" ||
    first === "jetbrains mono" ||
    first === "fira code" ||
    first === "sfmono-regular"
  ) {
    return "font-mono";
  }
  const origFirst =
    raw
      .trim()
      .split(",")[0]
      ?.trim()
      .replace(/^['"]|['"]$/g, "") ?? "";
  if (!origFirst || /[[\]{}'"]/.test(origFirst)) return null;
  return `font-['${origFirst.replace(/\s+/g, "_")}']`;
}
const DIRECT_TAILWIND_PROPS = new Set([
  "cursor",
  "position",
  "overflow",
  "overflow-x",
  "overflow-y",
  "object-fit",
  "mix-blend-mode",
  "background-clip",
  "min-width",
  "max-width",
  "min-height",
  "max-height",
  "top",
  "right",
  "bottom",
  "left",
  "z-index",
  "order",
  "grid-template-columns",
  "grid-template-rows",
  "border-style",
]);
const SPACING_SIDE_MAP: Record<
  string,
  { readonly prop: LiveProp.Padding | LiveProp.Margin; readonly side: Side }
> = {
  "padding-top": { prop: LiveProp.Padding, side: Side.Top },
  "padding-right": { prop: LiveProp.Padding, side: Side.Right },
  "padding-bottom": { prop: LiveProp.Padding, side: Side.Bottom },
  "padding-left": { prop: LiveProp.Padding, side: Side.Left },
  "padding-inline": { prop: LiveProp.Padding, side: Side.X },
  "padding-block": { prop: LiveProp.Padding, side: Side.Y },
  "margin-top": { prop: LiveProp.Margin, side: Side.Top },
  "margin-right": { prop: LiveProp.Margin, side: Side.Right },
  "margin-bottom": { prop: LiveProp.Margin, side: Side.Bottom },
  "margin-left": { prop: LiveProp.Margin, side: Side.Left },
  "margin-inline": { prop: LiveProp.Margin, side: Side.X },
  "margin-block": { prop: LiveProp.Margin, side: Side.Y },
};

function tailwindColourToken(raw: string, theme: LiveTheme): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "currentcolor") return "current";
  const hex = colourOf(raw);
  if (!hex) return null;
  if (hex === "#00000000") return "transparent";
  const themed = theme.colours.get(hex);
  if (themed) return themed;
  if (CLEAN_COLOUR_NAMED[hex]) return CLEAN_COLOUR_NAMED[hex];
  return `[${hex}]`;
}

function tailwindSpacingToken(raw: string, theme: LiveTheme, allowAuto = false): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (allowAuto && trimmed === "auto") return "auto";
  const match = SPACE_LENGTH.exec(trimmed);
  if (!match) return null;
  const rawNum = Number(match[1]);
  if (!Number.isFinite(rawNum)) return null;
  const negative = rawNum < 0;
  const absNum = Math.abs(rawNum);
  const unit = match[2];
  const px = unit === "rem" ? absNum * (theme.spacingPx * 4) : absNum;
  const sign = negative && px > 0 ? "-" : "";
  if (px === 0) return "0";
  if (px === 1 && theme.spacingPx === 4) return `${sign}px`;
  const step = px / theme.spacingPx;
  if (theme.spacingPx === 4 && SPACING_STEPS.includes(step)) {
    return `${sign}${step}`;
  }
  if (Number.isInteger(step)) {
    return `${sign}${step}`;
  }
  return `${sign}[${absNum}${unit ?? "px"}]`;
}

function tailwindOpacityToken(raw: string): string | null {
  const trimmed = raw.trim();
  let pct: number;
  if (trimmed.endsWith("%")) {
    const n = Number(trimmed.slice(0, -1));
    if (!Number.isFinite(n) || n < 0 || n > 100) return null;
    pct = Math.round(n);
  } else {
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n < 0 || n > 1) return null;
    pct = Math.round(n * 100);
  }
  return pct % 5 === 0 ? `opacity-${pct}` : `opacity-[${Number((pct / 100).toFixed(2))}]`;
}

function cssPropertyToLiveChanges(
  rawProp: string,
  rawValue: string,
  theme: LiveTheme,
): LiveChange[] | null {
  const prop = rawProp.trim().toLowerCase();
  const value = rawValue.trim();
  if (!value) {
    if (prop === "font-family") {
      return [{ prop: LiveProp.Class, family: ClassFamily.FontFamily, value: "" }];
    }
    if (prop === "line-height") {
      return [{ prop: LiveProp.Class, family: ClassFamily.Leading, value: "" }];
    }
    if (prop === "letter-spacing") {
      return [{ prop: LiveProp.Class, family: ClassFamily.Tracking, value: "" }];
    }
    if (prop === "display") {
      return [{ prop: LiveProp.Class, family: ClassFamily.Hidden, value: "" }];
    }
    if (prop === "box-shadow") {
      return [{ prop: LiveProp.Class, family: ClassFamily.Shadow, value: "" }];
    }
    if (prop === "position" || prop === "overflow") {
      return [{ prop: LiveProp.Class, family: arbitraryFamily(prop), value: "" }];
    }
    return null;
  }

  if (prop === "padding" || prop === "margin") {
    const liveProp = prop === "padding" ? LiveProp.Padding : LiveProp.Margin;
    const allowAuto = prop === "margin";
    const parts = value.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      const tok = tailwindSpacingToken(parts[0]!, theme, allowAuto);
      return tok ? [{ prop: liveProp, side: Side.All, value: tok }] : null;
    }
    if (parts.length === 2) {
      const yTok = tailwindSpacingToken(parts[0]!, theme, allowAuto);
      const xTok = tailwindSpacingToken(parts[1]!, theme, allowAuto);
      return yTok && xTok
        ? [
            { prop: liveProp, side: Side.Y, value: yTok },
            { prop: liveProp, side: Side.X, value: xTok },
          ]
        : null;
    }
    if (parts.length === 4) {
      const sides: readonly Side[] = [Side.Top, Side.Right, Side.Bottom, Side.Left];
      const tokens = parts.map((p) => tailwindSpacingToken(p, theme, allowAuto));
      if (tokens.some((t) => t === null)) return null;
      return sides.map((side, i) => ({ prop: liveProp, side, value: tokens[i]! }));
    }
    return null;
  }

  const sideSpacing = SPACING_SIDE_MAP[prop];
  if (sideSpacing) {
    const tok = tailwindSpacingToken(value, theme, sideSpacing.prop === LiveProp.Margin);
    return tok ? [{ prop: sideSpacing.prop, side: sideSpacing.side, value: tok }] : null;
  }

  if (prop === "gap") {
    const parts = value.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      const tok = tailwindSpacingToken(parts[0]!, theme);
      return tok ? [{ prop: LiveProp.Gap, side: Side.All, value: tok }] : null;
    }
    if (parts.length === 2) {
      const yTok = tailwindSpacingToken(parts[0]!, theme);
      const xTok = tailwindSpacingToken(parts[1]!, theme);
      return yTok && xTok
        ? [
            { prop: LiveProp.Gap, side: Side.Y, value: yTok },
            { prop: LiveProp.Gap, side: Side.X, value: xTok },
          ]
        : null;
    }
    return null;
  }

  if (prop === "row-gap" || prop === "column-gap") {
    const tok = tailwindSpacingToken(value, theme);
    return tok
      ? [{ prop: LiveProp.Gap, side: prop === "row-gap" ? Side.Y : Side.X, value: tok }]
      : null;
  }

  if (prop === "font-size") {
    return [{ prop: LiveProp.FontSize, value: tokenFor(LiveProp.FontSize, value, theme) }];
  }

  if (prop === "font-weight") {
    const normalized = FONT_WEIGHT_ALIASES[value.toLowerCase()] ?? value;
    return [{ prop: LiveProp.FontWeight, value: tokenFor(LiveProp.FontWeight, normalized, theme) }];
  }

  if (prop === "font-family") {
    const tok = tailwindFontFamilyToken(value);
    return tok !== null
      ? [{ prop: LiveProp.Class, family: ClassFamily.FontFamily, value: tok }]
      : null;
  }

  if (prop === "line-height") {
    const lower = value.toLowerCase();
    const mapped = LINE_HEIGHT_MAP[lower];
    if (mapped) {
      return [{ prop: LiveProp.Class, family: ClassFamily.Leading, value: mapped }];
    }
    return LINE_HEIGHT_VALUE.test(lower)
      ? [{ prop: LiveProp.Class, family: ClassFamily.Leading, value: `leading-[${lower}]` }]
      : null;
  }

  if (prop === "letter-spacing") {
    const lower = value.toLowerCase();
    const mapped = LETTER_SPACING_MAP[lower];
    if (mapped) {
      return [{ prop: LiveProp.Class, family: ClassFamily.Tracking, value: mapped }];
    }
    return LETTER_SPACING_VALUE.test(lower)
      ? [{ prop: LiveProp.Class, family: ClassFamily.Tracking, value: `tracking-[${lower}]` }]
      : null;
  }

  if (prop === "color") {
    const tok = tailwindColourToken(value, theme);
    return tok ? [{ prop: LiveProp.Color, value: tok }] : null;
  }

  if (prop === "background-color") {
    const tok = tailwindColourToken(value, theme);
    return tok ? [{ prop: LiveProp.Fill, value: tok }] : null;
  }

  if (prop === "border-radius") {
    return [{ prop: LiveProp.Radius, value: tokenFor(LiveProp.Radius, value, theme) }];
  }

  if (prop === "opacity") {
    const tok = tailwindOpacityToken(value);
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Opacity, value: tok }] : null;
  }

  if (prop === "text-align") {
    const lower = value.toLowerCase();
    return TEXT_ALIGN_VALUES.has(lower)
      ? [{ prop: LiveProp.Class, family: ClassFamily.TextAlign, value: `text-${lower}` }]
      : null;
  }

  if (prop === "text-transform") {
    const tok = TEXT_CASE_MAP[value.toLowerCase()];
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Case, value: tok }] : null;
  }

  if (prop === "font-style") {
    const tok = FONT_STYLE_MAP[value.toLowerCase()];
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Italic, value: tok }] : null;
  }

  if (prop === "text-decoration" || prop === "text-decoration-line") {
    const tok = TEXT_DECORATION_MAP[value.toLowerCase()];
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Decoration, value: tok }] : null;
  }

  if (prop === "display") {
    const tok = DISPLAY_MAP[value.toLowerCase()];
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Display, value: tok }] : null;
  }

  if (prop === "flex-direction") {
    const tok = FLEX_DIRECTION_MAP[value.toLowerCase()];
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Direction, value: tok }] : null;
  }

  if (prop === "align-items") {
    const tok = ALIGN_ITEMS_MAP[value.toLowerCase()];
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Items, value: tok }] : null;
  }

  if (prop === "justify-content") {
    const tok = JUSTIFY_CONTENT_MAP[value.toLowerCase()];
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Justify, value: tok }] : null;
  }

  if (prop === "flex-wrap") {
    const tok = FLEX_WRAP_MAP[value.toLowerCase()];
    return tok ? [{ prop: LiveProp.Class, family: ClassFamily.Wrap, value: tok }] : null;
  }

  if (prop === "width" || prop === "height") {
    const tok = tailwindToken(prop, value);
    return tok
      ? [
          {
            prop: LiveProp.Class,
            family: prop === "width" ? ClassFamily.Width : ClassFamily.Height,
            value: tok,
          },
        ]
      : null;
  }

  if (prop === "border-width") {
    const lower = value.toLowerCase();
    const scaled = BORDER_WIDTH_SCALE[lower];
    if (scaled) {
      return [{ prop: LiveProp.Class, family: ClassFamily.Border, value: scaled }];
    }
    const pxMatch = BORDER_WIDTH_PX.exec(lower);
    return pxMatch
      ? [{ prop: LiveProp.Class, family: ClassFamily.Border, value: `border-[${lower}]` }]
      : null;
  }

  if (prop === "border-color" || prop === "outline-color") {
    const tok = tailwindColourToken(value, theme);
    if (!tok) return null;
    const prefix = prop === "border-color" ? "border" : "outline";
    return [{ prop: LiveProp.Class, family: arbitraryFamily(prop), value: `${prefix}-${tok}` }];
  }

  if (prop === "box-shadow") {
    const normalized = value.replace(/\s+/g, " ");
    const preset = SHADOW_PRESET_MAP[normalized.toLowerCase()];
    if (preset) {
      return [{ prop: LiveProp.Class, family: ClassFamily.Shadow, value: preset }];
    }
    return null;
  }

  if (DIRECT_TAILWIND_PROPS.has(prop)) {
    const tok = tailwindToken(prop, value);
    if (!tok || tok.startsWith("[")) return null;
    return [{ prop: LiveProp.Class, family: arbitraryFamily(prop), value: tok }];
  }

  return null;
}

export type TailwindCssPlan = {
  readonly entries: ReadonlyArray<{
    readonly prop: string;
    readonly sourceProps: ReadonlyArray<string>;
    readonly rawValue: string;
    readonly changes: ReadonlyArray<LiveChange>;
  }>;
  readonly remainingCss: Record<string, string>;
};

export function cssToTailwindChanges(
  css: Readonly<Record<string, string>>,
  theme: LiveTheme,
): TailwindCssPlan {
  const normalizedCss: Record<string, string> = {};
  const sourcePropMap: Record<string, string[]> = {};
  for (const [rawKey, val] of Object.entries(css)) {
    const key = rawKey.trim().toLowerCase();
    normalizedCss[key] = val;
    sourcePropMap[key] = [rawKey];
  }
  const collapsedPairs: Array<readonly [string, string, string]> = [
    ["padding-left", "padding-right", "padding-inline"],
    ["padding-top", "padding-bottom", "padding-block"],
    ["margin-left", "margin-right", "margin-inline"],
    ["margin-top", "margin-bottom", "margin-block"],
  ];
  for (const [a, b, axis] of collapsedPairs) {
    if (
      normalizedCss[a] !== undefined &&
      normalizedCss[b] !== undefined &&
      normalizedCss[a] === normalizedCss[b] &&
      normalizedCss[axis] === undefined
    ) {
      normalizedCss[axis] = normalizedCss[a]!;
      sourcePropMap[axis] = [...(sourcePropMap[a] ?? [a]), ...(sourcePropMap[b] ?? [b])];
      delete normalizedCss[a];
      delete normalizedCss[b];
    }
  }

  const entries: Array<{
    readonly prop: string;
    readonly sourceProps: ReadonlyArray<string>;
    readonly rawValue: string;
    readonly changes: ReadonlyArray<LiveChange>;
  }> = [];
  const remainingCss: Record<string, string> = {};
  for (const [prop, value] of Object.entries(normalizedCss)) {
    const sourceProps = sourcePropMap[prop] ?? [prop];
    const changes = cssPropertyToLiveChanges(prop, value, theme);
    if (changes && changes.length > 0) {
      entries.push({ prop, sourceProps, rawValue: value, changes });
    } else {
      for (const sp of sourceProps) {
        remainingCss[sp] = value;
      }
    }
  }
  return { entries, remainingCss };
}

export type TailwindCssPatched = {
  readonly files: FileChange[];
  readonly skipped: string[];
  readonly patchedProps: string[];
  readonly remainingCss: Record<string, string>;
};

export async function stylePatchCss(
  read: ReadFile,
  at: LiveAt,
  css: Readonly<Record<string, string>>,
  options?: { readonly theme?: LiveTheme },
): Promise<TailwindCssPatched> {
  const original = await read(at.file);
  if (original === null) {
    return {
      files: [],
      skipped: [`${label(at)}: the element is not where the page says`],
      patchedProps: [],
      remainingCss: { ...css },
    };
  }

  const theme = options?.theme ?? (await liveTheme(read));
  const plan = cssToTailwindChanges(css, theme);
  const remainingCss: Record<string, string> = { ...plan.remainingCss };
  const patchedProps: string[] = [];
  const skipped: string[] = [];
  let current = original;

  for (const entry of plan.entries) {
    let working = current;
    let entryFailed = false;
    for (const change of entry.changes) {
      const stepRead: ReadFile = async (file) => (file === at.file ? working : read(file));
      const res = await stylePatch(stepRead, at, change);
      if (res.skipped.length > 0) {
        skipped.push(...res.skipped);
        entryFailed = true;
        break;
      }
      if (res.files.length > 0) {
        working = res.files[0]!.after;
      }
    }
    if (entryFailed) {
      for (const sp of entry.sourceProps) {
        remainingCss[sp] = entry.rawValue;
      }
    } else {
      current = working;
      patchedProps.push(...entry.sourceProps);
    }
  }

  return {
    files: current === original ? [] : [{ path: at.file, before: original, after: current }],
    skipped,
    patchedProps,
    remainingCss,
  };
}
