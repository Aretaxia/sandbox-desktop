import { type PointerEvent as ReactPointerEvent, type ReactNode, useRef, useState } from "react";

import { cn } from "../lib/utils";

const DEFAULT_WIDTH = 380;
const MIN_WIDTH = 300;
const MAX_WIDTH_RATIO = 0.55;

function readStoredWidth(storageKey: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw ? Number(raw) : NaN;
    if (!Number.isFinite(parsed)) return fallback;
    return clampWidth(parsed);
  } catch {
    return fallback;
  }
}

function writeStoredWidth(storageKey: string, width: number): void {
  try {
    window.localStorage.setItem(storageKey, String(Math.round(width)));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

function clampWidth(width: number): number {
  const max =
    typeof window !== "undefined"
      ? Math.max(MIN_WIDTH, Math.floor(window.innerWidth * MAX_WIDTH_RATIO))
      : 720;
  return Math.max(MIN_WIDTH, Math.min(max, Math.round(width)));
}

export function ResizableRightPanel({
  storageKey,
  defaultWidth = DEFAULT_WIDTH,
  ariaLabel,
  className,
  children,
}: {
  readonly storageKey: string;
  readonly defaultWidth?: number;
  readonly ariaLabel: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const [width, setWidth] = useState(() => readStoredWidth(storageKey, defaultWidth));
  const [resizing, setResizing] = useState(false);
  const dragStateRef = useRef<{ readonly startX: number; readonly startWidth: number } | null>(
    null,
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = { startX: event.clientX, startWidth: width };
    setResizing(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const next = clampWidth(drag.startWidth + (drag.startX - event.clientX));
    setWidth(next);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    setResizing(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture was already released.
    }
    const finalWidth = clampWidth(drag.startWidth + (drag.startX - event.clientX));
    setWidth(finalWidth);
    writeStoredWidth(storageKey, finalWidth);
  };

  const handleDoubleClick = () => {
    const reset = clampWidth(defaultWidth);
    setWidth(reset);
    writeStoredWidth(storageKey, reset);
  };

  return (
    <aside
      aria-label={ariaLabel}
      className={cn(
        "relative flex h-full min-h-0 shrink-0 flex-col overflow-hidden border-l border-border/70 bg-background text-foreground",
        className,
      )}
      style={{ width }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={ariaLabel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onDoubleClick={handleDoubleClick}
        className={cn(
          "absolute top-0 bottom-0 left-0 z-20 w-1.5 -translate-x-1/2 cursor-col-resize touch-none transition-colors",
          resizing ? "bg-primary/60" : "bg-transparent hover:bg-border",
        )}
      />
      {children}
    </aside>
  );
}
