import * as Effect from "effect/Effect";
import * as HtmlRender from "../htmlRender/HtmlRender.ts";
import * as SandboxDesignService from "./SandboxDesignService.ts";

export interface DecomposedLayerInput {
  readonly id?: string | undefined;
  readonly kind: "card" | "shape" | "image" | "text" | "heading" | "paragraph" | "button" | "badge";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly normalized?: boolean | undefined;
  readonly text?: string | undefined;
  readonly imageUrl?: string | undefined;
  readonly fontSize?: number | undefined;
  readonly fontWeight?: string | number | undefined;
  readonly color?: string | undefined;
  readonly backgroundColor?: string | undefined;
  readonly borderRadius?: string | undefined;
  readonly borderColor?: string | undefined;
  readonly textAlign?: "left" | "center" | "right" | undefined;
  readonly zIndex?: number | undefined;
}

export interface DecomposedArtboardInput {
  readonly title: string;
  readonly preset: string;
  readonly width: number;
  readonly height: number;
  readonly scope: SandboxDesignService.DesignArtboardScope;
  readonly backgroundColor?: string | undefined;
  readonly cleanPlateUrl?: string | undefined;
  readonly layers: ReadonlyArray<DecomposedLayerInput>;
}

export const executeDecomposeArtboard = Effect.fn(
  "sandboxDesignDecompose.executeDecomposeArtboard",
)(function* (input: {
  readonly scope: SandboxDesignService.DesignArtboardScope;
  readonly workspaceRoot?: string | null | undefined;
  readonly fileName?: string | undefined;
  readonly imageSrc?: string | undefined;
  readonly imagePath?: string | undefined;
  readonly title?: string | undefined;
  readonly preset?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly backgroundColor?: string | undefined;
  readonly cleanPlate?: boolean | undefined;
  readonly layers: ReadonlyArray<DecomposedLayerInput>;
}) {
  const designService = yield* SandboxDesignService.SandboxDesignService;
  const htmlRender = yield* HtmlRender.HtmlRender;

  const source = yield* designService.resolveArtboardSourceImage({
    scope: input.scope,
    ...(input.fileName ? { fileName: input.fileName } : {}),
    ...(input.imageSrc ? { imageSrc: input.imageSrc } : {}),
    ...(input.imagePath ? { imagePath: input.imagePath } : {}),
    workspaceRoot: input.workspaceRoot,
  });

  const width = Math.max(120, Math.min(4096, Math.round(input.width ?? source.width)));
  const height = Math.max(120, Math.min(4096, Math.round(input.height ?? source.height)));

  const normalizedLayers = input.layers.map((layer, index) => ({
    ...layer,
    id: layer.id?.trim() || `layer-${index + 1}`,
  }));

  const imageBoxes = normalizedLayers
    .filter((layer) => layer.kind === "image" && !layer.imageUrl)
    .map((layer) => ({
      id: layer.id,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      ...(layer.normalized !== undefined ? { normalized: layer.normalized } : {}),
    }));

  const needsChrome = imageBoxes.length > 0 || input.cleanPlate === true;
  const croppedResult = needsChrome
    ? yield* htmlRender.cropImageRegions({
        imageDataUrl: source.imageDataUrl,
        width,
        height,
        boxes: imageBoxes,
        cleanPlate: input.cleanPlate === true,
      })
    : {
        width,
        height,
        crops: [],
        cleanPlateBase64: undefined,
      };

  return yield* designService.applyDecomposedLayers({
    scope: input.scope,
    workspaceRoot: input.workspaceRoot,
    ...(input.fileName ? { fileName: input.fileName } : {}),
    title: input.title ?? source.title,
    preset: input.preset ?? source.preset,
    width,
    height,
    backgroundColor: input.backgroundColor,
    cleanPlateBase64: croppedResult.cleanPlateBase64,
    crops: croppedResult.crops.map((crop) => ({ id: crop.id, pngBase64: crop.pngBase64 })),
    layers: normalizedLayers,
  });
});

function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeHtmlBody(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function resolveLayerRectPx(
  layer: DecomposedLayerInput,
  artboardWidth: number,
  artboardHeight: number,
): {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
} {
  const isNorm =
    layer.normalized === true ||
    (layer.x >= 0 &&
      layer.y >= 0 &&
      layer.width > 0 &&
      layer.height > 0 &&
      layer.x <= 1 &&
      layer.y <= 1 &&
      layer.width <= 1 &&
      layer.height <= 1 &&
      artboardWidth > 20 &&
      artboardHeight > 20);
  const left = Math.round(isNorm ? layer.x * artboardWidth : layer.x);
  const top = Math.round(isNorm ? layer.y * artboardHeight : layer.y);
  const width = Math.max(8, Math.round(isNorm ? layer.width * artboardWidth : layer.width));
  const height = Math.max(8, Math.round(isNorm ? layer.height * artboardHeight : layer.height));
  return { left, top, width, height };
}

export function normalizeExternalHtmlAsArtboard(input: {
  readonly rawHtml: string;
  readonly title: string;
  readonly preset: string;
  readonly width: number;
  readonly height: number;
}): string {
  const trimmed = input.rawHtml.trim();
  if (/data-sandbox-artboard=["']true["']/i.test(trimmed)) {
    return trimmed;
  }
  const hasFullDoc = /^\s*<(?:!doctype\s+html|html)[\s>]/i.test(trimmed);
  if (!hasFullDoc) {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtmlBody(input.title)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #141417; }
    body { display: flex; align-items: center; justify-content: center; min-height: 100vh; }
  </style>
</head>
<body>
  <div
    data-sandbox-artboard="true"
    data-artboard-preset="${escapeHtmlAttr(input.preset)}"
    data-artboard-width="${input.width}"
    data-artboard-height="${input.height}"
    style="position:relative;width:${input.width}px;height:${input.height}px;overflow:hidden;background:#ffffff;font-family:Inter,system-ui,-apple-system,sans-serif;"
  >
${trimmed}
  </div>
</body>
</html>
`;
  }
  if (/<body\b[^>]*>/i.test(trimmed) && /<\/body>/i.test(trimmed)) {
    const isPrototype =
      input.preset === "desktop" || input.preset === "tablet" || input.preset === "mobile";
    const hiddenRule = trimmed.includes("data-sandbox-hidden")
      ? ""
      : `\n  <style>[data-sandbox-hidden="true"]{display:none !important;}</style>`;
    const withMetaHead = /<meta\b[^>]*name=["']sandbox-artboard["']/i.test(trimmed)
      ? trimmed
      : trimmed.replace(
          /<head\b([^>]*)>/i,
          `<head$1>\n  <meta name="sandbox-artboard" content="${escapeHtmlAttr(input.preset)}" />${hiddenRule}`,
        );
    if (isPrototype) {
      return withMetaHead.replace(
        /<body\b([^>]*)>/i,
        `<body$1 data-sandbox-artboard="true" data-artboard-kind="prototype" data-artboard-preset="${escapeHtmlAttr(input.preset)}" data-artboard-width="${input.width}" data-artboard-height="${input.height}">`,
      );
    }
    return withMetaHead
      .replace(
        /<body\b([^>]*)>/i,
        `<body$1>\n  <div data-sandbox-artboard="true" data-artboard-preset="${escapeHtmlAttr(input.preset)}" data-artboard-width="${input.width}" data-artboard-height="${input.height}" style="position:relative;width:${input.width}px;min-height:${input.height}px;overflow:hidden;">`,
      )
      .replace(/<\/body>/i, `  </div>\n</body>`);
  }
  return trimmed;
}

export function buildDecomposedArtboardHtml(input: DecomposedArtboardInput): string {
  const safeTitle = escapeHtmlBody(input.title);
  const safePreset = escapeHtmlAttr(input.preset);
  const bg = escapeHtmlAttr(input.backgroundColor?.trim() || "#ffffff");

  const layerElements: string[] = [];
  if (input.cleanPlateUrl) {
    layerElements.push(
      `    <img data-sandbox-layer-kind="clean-plate" src="${escapeHtmlAttr(input.cleanPlateUrl)}" alt="Background plate" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;display:block;" />`,
    );
  }

  for (const [index, layer] of input.layers.entries()) {
    const rect = resolveLayerRectPx(layer, input.width, input.height);
    const zIndex = typeof layer.zIndex === "number" ? layer.zIndex : index + 1;
    const baseStyle = `position:absolute;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;z-index:${zIndex};box-sizing:border-box;`;

    if (layer.kind === "image" && layer.imageUrl) {
      const radius = layer.borderRadius
        ? `border-radius:${escapeHtmlAttr(layer.borderRadius)};`
        : "";
      layerElements.push(
        `    <img data-sandbox-layer-kind="image" src="${escapeHtmlAttr(layer.imageUrl)}" alt="${escapeHtmlAttr(layer.text?.trim() || `Layer ${index + 1}`)}" style="${baseStyle}${radius}object-fit:cover;display:block;" />`,
      );
      continue;
    }

    if (layer.kind === "heading" || layer.kind === "text" || layer.kind === "paragraph") {
      const tag = layer.kind === "heading" ? "h2" : "p";
      const fontSize = layer.fontSize
        ? Math.max(10, Math.round(layer.fontSize))
        : layer.kind === "heading"
          ? 36
          : 18;
      const fontWeight = layer.fontWeight ?? (layer.kind === "heading" ? 700 : 400);
      const color = escapeHtmlAttr(layer.color?.trim() || "#111827");
      const bgStyle = layer.backgroundColor
        ? `background:${escapeHtmlAttr(layer.backgroundColor)};`
        : "";
      const textAlign = layer.textAlign ?? "left";
      layerElements.push(
        `    <${tag} data-sandbox-layer-kind="${layer.kind}" style="${baseStyle}margin:0;display:flex;align-items:center;justify-content:${textAlign === "center" ? "center" : textAlign === "right" ? "flex-end" : "flex-start"};text-align:${textAlign};font-size:${fontSize}px;font-weight:${fontWeight};line-height:1.2;color:${color};${bgStyle}">${escapeHtmlBody(layer.text?.trim() || "Text")}</${tag}>`,
      );
      continue;
    }

    if (layer.kind === "button" || layer.kind === "badge") {
      const tag = layer.kind === "button" ? "button" : "span";
      const typeAttr = layer.kind === "button" ? ' type="button"' : "";
      const defaultBg = layer.kind === "button" ? "#111827" : "rgba(99,102,241,0.16)";
      const defaultColor = layer.kind === "button" ? "#ffffff" : "#4f46e5";
      const radius = escapeHtmlAttr(
        layer.borderRadius?.trim() || (layer.kind === "badge" ? "999px" : "10px"),
      );
      const bgCol = escapeHtmlAttr(layer.backgroundColor?.trim() || defaultBg);
      const color = escapeHtmlAttr(layer.color?.trim() || defaultColor);
      const fontSize = layer.fontSize ? Math.max(10, Math.round(layer.fontSize)) : 15;
      layerElements.push(
        `    <${tag}${typeAttr} data-sandbox-layer-kind="${layer.kind}" style="${baseStyle}display:inline-flex;align-items:center;justify-content:center;padding:0 16px;border-radius:${radius};background:${bgCol};color:${color};font-size:${fontSize}px;font-weight:600;border:${layer.borderColor ? `1px solid ${escapeHtmlAttr(layer.borderColor)}` : "none"};">${escapeHtmlBody(layer.text?.trim() || (layer.kind === "button" ? "Button" : "Badge"))}</${tag}>`,
      );
      continue;
    }

    const cardBg = escapeHtmlAttr(layer.backgroundColor?.trim() || "rgba(255,255,255,0.9)");
    const radius = escapeHtmlAttr(layer.borderRadius?.trim() || "14px");
    const border = layer.borderColor
      ? `border:1px solid ${escapeHtmlAttr(layer.borderColor)};`
      : "";
    layerElements.push(
      `    <div data-sandbox-layer-kind="${layer.kind}" style="${baseStyle}background:${cardBg};border-radius:${radius};${border}"></div>`,
    );
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #141417; }
    body { display: flex; align-items: center; justify-content: center; min-height: 100vh; }
  </style>
</head>
<body>
  <div
    data-sandbox-artboard="true"
    data-artboard-preset="${safePreset}"
    data-artboard-width="${input.width}"
    data-artboard-height="${input.height}"
    style="position:relative;width:${input.width}px;height:${input.height}px;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,0.45);background:${bg};font-family:Inter,system-ui,-apple-system,sans-serif;"
  >
${layerElements.join("\n")}
  </div>
</body>
</html>
`;
}
