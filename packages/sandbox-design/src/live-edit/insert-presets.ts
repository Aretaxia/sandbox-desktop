export type DesignInsertPresetKind =
  | "section"
  | "stack"
  | "grid"
  | "heading"
  | "paragraph"
  | "badge"
  | "button"
  | "card"
  | "input"
  | "shape"
  | "shape-rect"
  | "shape-circle"
  | "shape-pill"
  | "shape-line"
  | "image";

export interface BuildInsertSnippetOptions {
  readonly text?: string | undefined;
  readonly imageSrc?: string | undefined;
}

const DEFAULT_PLACEHOLDER_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#6366f1" stop-opacity="0.22"/>' +
      '<stop offset="100%" stop-color="#ec4899" stop-opacity="0.18"/>' +
      "</linearGradient></defs>" +
      '<rect width="640" height="400" rx="16" fill="url(#g)"/>' +
      '<circle cx="230" cy="155" r="36" fill="#6366f1" fill-opacity="0.38"/>' +
      '<path d="M120 320 L250 205 L350 285 L440 190 L535 320 Z" fill="#6366f1" fill-opacity="0.3"/>' +
      "</svg>",
  );

function escapeAttr(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeText(raw: string): string {
  return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function resolveImageSrc(raw: string | undefined): string {
  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_PLACEHOLDER_SVG;
}

export function isKnownInsertKind(kind: string): kind is DesignInsertPresetKind {
  return (
    kind === "section" ||
    kind === "stack" ||
    kind === "grid" ||
    kind === "heading" ||
    kind === "paragraph" ||
    kind === "badge" ||
    kind === "button" ||
    kind === "card" ||
    kind === "input" ||
    kind === "shape" ||
    kind === "shape-rect" ||
    kind === "shape-circle" ||
    kind === "shape-pill" ||
    kind === "shape-line" ||
    kind === "image"
  );
}

export function buildInsertSnippet(
  kind: string,
  format: "html" | "jsx",
  options: BuildInsertSnippetOptions = {},
): string {
  const headingText = escapeText(options.text?.trim() || "New Heading");
  const bodyText = escapeText(options.text?.trim() || "Add supporting copy here.");
  const badgeText = escapeText(options.text?.trim() || "New Badge");
  const buttonText = escapeText(options.text?.trim() || "Button");
  const imageSrc = escapeAttr(resolveImageSrc(options.imageSrc));

  if (format === "jsx") {
    switch (kind) {
      case "section":
        return `<section style={{ padding: "32px 24px", borderRadius: "12px", border: "1px solid rgba(128,128,128,0.22)", display: "flex", flexDirection: "column", gap: "12px" }}><h2>Section Title</h2><p>Edit layout and copy visually.</p></section>`;
      case "stack":
        return `<div style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "16px", borderRadius: "10px", border: "1px dashed rgba(128,128,128,0.35)" }}><div>Item 1</div><div>Item 2</div></div>`;
      case "grid":
        return `<div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "16px", padding: "16px" }}><div style={{ padding: "16px", borderRadius: "10px", border: "1px solid rgba(128,128,128,0.22)" }}>Column 1</div><div style={{ padding: "16px", borderRadius: "10px", border: "1px solid rgba(128,128,128,0.22)" }}>Column 2</div><div style={{ padding: "16px", borderRadius: "10px", border: "1px solid rgba(128,128,128,0.22)" }}>Column 3</div></div>`;
      case "heading":
        return `<h2 style={{ fontSize: "32px", fontWeight: 700, lineHeight: 1.15, margin: 0 }}>${headingText}</h2>`;
      case "paragraph":
        return `<p style={{ fontSize: "15px", lineHeight: 1.6, margin: 0 }}>${bodyText}</p>`;
      case "badge":
        return `<span style={{ display: "inline-flex", alignItems: "center", padding: "4px 10px", borderRadius: "9999px", fontSize: "12px", fontWeight: 600, background: "rgba(99,102,241,0.16)", color: "#6366f1" }}>${badgeText}</span>`;
      case "button":
        return `<button type="button" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "10px 18px", borderRadius: "8px", fontSize: "14px", fontWeight: 600, background: "#18181b", color: "#ffffff", border: "none", cursor: "pointer" }}>${buttonText}</button>`;
      case "card":
        return `<div style={{ padding: "20px", borderRadius: "14px", border: "1px solid rgba(128,128,128,0.22)", display: "flex", flexDirection: "column", gap: "8px" }}><h3 style={{ margin: 0, fontSize: "18px", fontWeight: 600 }}>Card Title</h3><p style={{ margin: 0, fontSize: "14px", opacity: 0.8 }}>Card description text.</p></div>`;
      case "input":
        return `<div style={{ display: "flex", flexDirection: "column", gap: "6px" }}><label style={{ fontSize: "13px", fontWeight: 500 }}>Label</label><input type="text" placeholder="Enter value..." style={{ height: "36px", padding: "0 12px", borderRadius: "8px", border: "1px solid rgba(128,128,128,0.3)" }} /></div>`;
      case "shape":
      case "shape-rect":
        return `<div style={{ width: "160px", height: "120px", borderRadius: "12px", background: "rgba(148, 163, 184, 0.24)", border: "1px solid rgba(148, 163, 184, 0.45)" }} />`;
      case "shape-circle":
        return `<div style={{ width: "120px", height: "120px", borderRadius: "9999px", background: "rgba(99, 102, 241, 0.22)", border: "1px solid rgba(99, 102, 241, 0.48)" }} />`;
      case "shape-pill":
        return `<div style={{ width: "180px", height: "48px", borderRadius: "9999px", background: "rgba(148, 163, 184, 0.22)", border: "1px solid rgba(148, 163, 184, 0.45)" }} />`;
      case "shape-line":
        return `<div style={{ width: "200px", height: "2px", borderRadius: "9999px", background: "rgba(148, 163, 184, 0.65)" }} />`;
      case "image":
        return `<img src="${imageSrc}" alt="Inserted image" style={{ width: "320px", height: "auto", borderRadius: "12px", objectFit: "cover", display: "block" }} />`;
      default:
        return `<div style={{ padding: "16px", borderRadius: "10px", border: "1px solid rgba(128,128,128,0.22)" }}>${bodyText}</div>`;
    }
  }

  switch (kind) {
    case "section":
      return `<section style="padding: 32px 24px; border-radius: 12px; border: 1px solid rgba(128,128,128,0.22); display: flex; flex-direction: column; gap: 12px;"><h2>Section Title</h2><p>Edit layout and copy visually.</p></section>`;
    case "stack":
      return `<div style="display: flex; flex-direction: column; gap: 12px; padding: 16px; border-radius: 10px; border: 1px dashed rgba(128,128,128,0.35);"><div>Item 1</div><div>Item 2</div></div>`;
    case "grid":
      return `<div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; padding: 16px;"><div style="padding: 16px; border-radius: 10px; border: 1px solid rgba(128,128,128,0.22);">Column 1</div><div style="padding: 16px; border-radius: 10px; border: 1px solid rgba(128,128,128,0.22);">Column 2</div><div style="padding: 16px; border-radius: 10px; border: 1px solid rgba(128,128,128,0.22);">Column 3</div></div>`;
    case "heading":
      return `<h2 style="font-size: 32px; font-weight: 700; line-height: 1.15; margin: 0;">${headingText}</h2>`;
    case "paragraph":
      return `<p style="font-size: 15px; line-height: 1.6; margin: 0;">${bodyText}</p>`;
    case "badge":
      return `<span style="display: inline-flex; align-items: center; padding: 4px 10px; border-radius: 9999px; font-size: 12px; font-weight: 600; background: rgba(99,102,241,0.16); color: #6366f1;">${badgeText}</span>`;
    case "button":
      return `<button type="button" style="display: inline-flex; align-items: center; justify-content: center; padding: 10px 18px; border-radius: 8px; font-size: 14px; font-weight: 600; background: #18181b; color: #ffffff; border: none; cursor: pointer;">${buttonText}</button>`;
    case "card":
      return `<div style="padding: 20px; border-radius: 14px; border: 1px solid rgba(128,128,128,0.22); display: flex; flex-direction: column; gap: 8px;"><h3 style="margin: 0; font-size: 18px; font-weight: 600;">Card Title</h3><p style="margin: 0; font-size: 14px; opacity: 0.8;">Card description text.</p></div>`;
    case "input":
      return `<div style="display: flex; flex-direction: column; gap: 6px;"><label style="font-size: 13px; font-weight: 500;">Label</label><input type="text" placeholder="Enter value..." style="height: 36px; padding: 0 12px; border-radius: 8px; border: 1px solid rgba(128,128,128,0.3);" /></div>`;
    case "shape":
    case "shape-rect":
      return `<div style="width: 160px; height: 120px; border-radius: 12px; background: rgba(148, 163, 184, 0.24); border: 1px solid rgba(148, 163, 184, 0.45);"></div>`;
    case "shape-circle":
      return `<div style="width: 120px; height: 120px; border-radius: 9999px; background: rgba(99, 102, 241, 0.22); border: 1px solid rgba(99, 102, 241, 0.48);"></div>`;
    case "shape-pill":
      return `<div style="width: 180px; height: 48px; border-radius: 9999px; background: rgba(148, 163, 184, 0.22); border: 1px solid rgba(148, 163, 184, 0.45);"></div>`;
    case "shape-line":
      return `<div style="width: 200px; height: 2px; border-radius: 9999px; background: rgba(148, 163, 184, 0.65);"></div>`;
    case "image":
      return `<img src="${imageSrc}" alt="Inserted image" style="width: 320px; height: auto; border-radius: 12px; object-fit: cover; display: block;" />`;
    default:
      return `<div style="padding: 16px; border-radius: 10px; border: 1px solid rgba(128,128,128,0.22);">${bodyText}</div>`;
  }
}
