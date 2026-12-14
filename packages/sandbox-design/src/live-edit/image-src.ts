import { offsetOf, openTagEnd, type LiveAt } from "./class-patch";
import type { FileChange, ReadFile } from "./files";
import type { TextWritten } from "./literal-text";

const DYNAMIC_IMAGE_REASON =
  "Image source is dynamic in code; updated in preview only. Ask AI to change dynamic image sources.";

const SRC_ATTR_RE =
  /(\ssrc=)(?:"([^"]*)"|'([^']*)'|\{\s*(?:"([^"]*)"|'([^']*)')\s*\}|\{([^}]*)\})/;

function escapeDoubleQuotedAttr(value: string): string {
  return value.replace(/"/g, "&quot;");
}

function escapeSingleQuotedAttr(value: string): string {
  return value.replace(/'/g, "&#39;");
}

function escapeJsString(value: string, quote: "'" | '"'): string {
  const escapedBackslashes = value.replace(/\\/g, "\\\\");
  return quote === "'"
    ? escapedBackslashes.replace(/'/g, "\\'")
    : escapedBackslashes.replace(/"/g, '\\"');
}

/**
 * Patches a static `src` attribute on an opening tag at `at` (JSX or HTML).
 * Returns `ok: false` when `src` is a dynamic expression so callers can fall back to preview-only.
 */
export async function patchImageSrc(
  read: ReadFile,
  at: LiveAt,
  imageSrc: string,
): Promise<TextWritten> {
  const source = await read(at.file);
  if (source === null) {
    return { ok: false, reason: `${at.file} does not exist` };
  }
  const start = offsetOf(source, at);
  const end = openTagEnd(source, start);
  if (end < 0) {
    return { ok: false, reason: `${at.file}:${at.line}: no element opens here` };
  }

  const tag = source.slice(start, end);
  const tagNameMatch = /^<\s*([A-Za-z][A-Za-z0-9._-]*)/.exec(tag);
  if (!tagNameMatch) {
    return { ok: false, reason: `${at.file}:${at.line}: could not read opening tag` };
  }

  const match = SRC_ATTR_RE.exec(tag);
  let nextTag: string;

  if (!match) {
    const tagName = tagNameMatch[1]!.toLowerCase();
    if (tagName !== "img" && tagName !== "image" && tagName !== "source") {
      return { ok: false, reason: DYNAMIC_IMAGE_REASON };
    }
    const insertAt = tag.endsWith("/>") ? tag.length - 2 : tag.length - 1;
    nextTag = `${tag.slice(0, insertAt)} src="${escapeDoubleQuotedAttr(imageSrc)}"${tag.slice(insertAt)}`;
  } else {
    const [full, prefix, dbl, sgl, jsxDbl, jsxSgl, jsxExpr] = match;
    if (jsxExpr !== undefined) {
      return { ok: false, reason: DYNAMIC_IMAGE_REASON };
    }
    let replacement: string;
    if (dbl !== undefined) {
      replacement = `${prefix}"${escapeDoubleQuotedAttr(imageSrc)}"`;
    } else if (sgl !== undefined) {
      replacement = `${prefix}'${escapeSingleQuotedAttr(imageSrc)}'`;
    } else if (jsxDbl !== undefined) {
      replacement = `${prefix}{"${escapeJsString(imageSrc, '"')}"}`;
    } else if (jsxSgl !== undefined) {
      replacement = `${prefix}{'${escapeJsString(imageSrc, "'")}'}`;
    } else {
      return { ok: false, reason: DYNAMIC_IMAGE_REASON };
    }
    const matchStart = match.index;
    nextTag = `${tag.slice(0, matchStart)}${replacement}${tag.slice(matchStart + full.length)}`;
  }

  if (nextTag === tag) {
    return { ok: true, change: { path: at.file, before: source, after: source } };
  }

  const change: FileChange = {
    path: at.file,
    before: source,
    after: `${source.slice(0, start)}${nextTag}${source.slice(end)}`,
  };
  return { ok: true, change };
}
