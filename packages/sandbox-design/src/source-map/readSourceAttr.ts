export interface SourceLocation {
  readonly file: string;
  readonly line: number;
  readonly col: number;
}

/**
 * Parse a `data-feega-src="file:line:col"` attribute value.
 * Handles Windows drive letters or colons in file paths by parsing from the right.
 */
export function parseFeegaSourceAttr(raw: string | null | undefined): SourceLocation | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lastColon = trimmed.lastIndexOf(':');
  if (lastColon <= 0) return null;
  const secondLastColon = trimmed.lastIndexOf(':', lastColon - 1);
  if (secondLastColon <= 0) return null;

  const file = trimmed.slice(0, secondLastColon);
  const line = Number.parseInt(trimmed.slice(secondLastColon + 1, lastColon), 10);
  const col = Number.parseInt(trimmed.slice(lastColon + 1), 10);
  if (!file || !Number.isFinite(line) || line < 1 || !Number.isFinite(col) || col < 1) {
    return null;
  }
  return { file, line, col };
}

export interface StackFrameLike {
  readonly fileName: string | null;
  readonly lineNumber: number | null;
  readonly columnNumber?: number | null;
}

/**
 * Resolve source location from `data-feega-src` first, falling back to React-Grab stack frames.
 */
export function resolveElementSource(
  feegaSrcAttr: string | null | undefined,
  primaryFrame?: StackFrameLike | null,
  stack?: ReadonlyArray<StackFrameLike>,
): SourceLocation | null {
  const fromAttr = parseFeegaSourceAttr(feegaSrcAttr);
  if (fromAttr) return fromAttr;

  const candidates = [primaryFrame, ...(stack ?? [])];
  for (const frame of candidates) {
    if (
      frame?.fileName &&
      typeof frame.lineNumber === 'number' &&
      Number.isFinite(frame.lineNumber) &&
      frame.lineNumber >= 1
    ) {
      return {
        file: frame.fileName,
        line: frame.lineNumber,
        col:
          typeof frame.columnNumber === 'number' &&
          Number.isFinite(frame.columnNumber) &&
          frame.columnNumber >= 1
            ? frame.columnNumber
            : 1,
      };
    }
  }
  return null;
}
