import { resolveAddressBarInput, resolveSearchUrlTemplate } from "@t3tools/shared/preview";
import {
  AppWindowIcon,
  BookOpenIcon,
  GlobeIcon,
  LayersIcon,
  MoonIcon,
  NotebookPenIcon,
  PaletteIcon,
  PenToolIcon,
  TargetIcon,
} from "lucide-react";
import { useState } from "react";

import { getClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";

export interface AppIconPalette {
  readonly background: string;
  readonly ring: string;
}

const CURATED_APP_PALETTES: ReadonlyArray<{
  readonly match: (key: string) => boolean;
  readonly palette: AppIconPalette;
}> = [
  {
    match: (key) => key.includes("daily-focus"),
    palette: {
      background: "bg-gradient-to-br from-amber-500 to-yellow-600 text-white",
      ring: "ring-1 ring-inset ring-white/25",
    },
  },
  {
    match: (key) => key.includes("reading-room"),
    palette: {
      background: "bg-gradient-to-br from-orange-500 to-rose-600 text-white",
      ring: "ring-1 ring-inset ring-white/25",
    },
  },
  {
    match: (key) => key.includes("freewrite") || key.includes("writing"),
    palette: {
      background: "bg-gradient-to-br from-amber-500 to-orange-600 text-white",
      ring: "ring-1 ring-inset ring-white/25",
    },
  },
  {
    match: (key) => key.includes("designer"),
    palette: {
      background: "bg-gradient-to-br from-rose-500 to-pink-600 text-white",
      ring: "ring-1 ring-inset ring-white/25",
    },
  },
  {
    match: (key) => key.includes("design"),
    palette: {
      background: "bg-gradient-to-br from-violet-500 to-indigo-600 text-white",
      ring: "ring-1 ring-inset ring-white/25",
    },
  },
  {
    match: (key) => key.includes("note") || key.includes("doc"),
    palette: {
      background: "bg-gradient-to-br from-sky-500 to-blue-600 text-white",
      ring: "ring-1 ring-inset ring-white/25",
    },
  },
  {
    match: (key) => key.includes("stock") || key.includes("finance") || key.includes("tracker"),
    palette: {
      background: "bg-gradient-to-br from-emerald-500 to-teal-600 text-white",
      ring: "ring-1 ring-inset ring-white/25",
    },
  },
];

const FALLBACK_PALETTES: ReadonlyArray<AppIconPalette> = [
  {
    background: "bg-gradient-to-br from-indigo-500 to-blue-600 text-white",
    ring: "ring-1 ring-inset ring-white/25",
  },
  {
    background: "bg-gradient-to-br from-rose-500 to-pink-600 text-white",
    ring: "ring-1 ring-inset ring-white/25",
  },
  {
    background: "bg-gradient-to-br from-emerald-500 to-teal-600 text-white",
    ring: "ring-1 ring-inset ring-white/25",
  },
  {
    background: "bg-gradient-to-br from-amber-500 to-orange-600 text-white",
    ring: "ring-1 ring-inset ring-white/25",
  },
  {
    background: "bg-gradient-to-br from-cyan-500 to-sky-600 text-white",
    ring: "ring-1 ring-inset ring-white/25",
  },
  {
    background: "bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white",
    ring: "ring-1 ring-inset ring-white/25",
  },
];

function stableHash(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

export function resolveAppIconPalette(key: string): AppIconPalette {
  const normalized = key.toLowerCase();
  for (const entry of CURATED_APP_PALETTES) {
    if (entry.match(normalized)) return entry.palette;
  }
  return FALLBACK_PALETTES[stableHash(normalized) % FALLBACK_PALETTES.length]!;
}

function renderAppGlyph(
  category: string | undefined,
  slotId: string,
  extensionId: string,
  iconClassName: string,
) {
  const key = `${extensionId}:${slotId}`.toLowerCase();
  if (key.includes("daily-focus")) {
    return <TargetIcon className={iconClassName} strokeWidth={2.2} />;
  }
  if (key.includes("reading-room")) {
    return <BookOpenIcon className={iconClassName} strokeWidth={2.2} />;
  }
  if (key.includes("designer")) {
    return <PenToolIcon className={iconClassName} strokeWidth={2.2} />;
  }
  if (extensionId === "sandbox.design" || slotId === "design") {
    return <LayersIcon className={iconClassName} strokeWidth={2.2} />;
  }
  if (category === "design") {
    return <PaletteIcon className={iconClassName} strokeWidth={2.2} />;
  }
  if (category === "writing" || key.includes("freewrite")) {
    return <NotebookPenIcon className={iconClassName} strokeWidth={2.2} />;
  }
  return <AppWindowIcon className={iconClassName} strokeWidth={2.2} />;
}

export function AppSquircleIcon({
  extensionId,
  slotId,
  category,
  size,
  className,
}: {
  readonly extensionId: string;
  readonly slotId: string;
  readonly category?: string | undefined;
  readonly size: "dock" | "row";
  readonly className?: string | undefined;
}) {
  const palette = resolveAppIconPalette(`${extensionId}:${slotId}:${category ?? ""}`);
  const iconClassName = size === "dock" ? "size-3.5" : "size-2.5";

  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center shadow-xs",
        palette.background,
        palette.ring,
        size === "dock" ? "size-7 rounded-lg" : "size-4.5 rounded-md",
        className,
      )}
    >
      {renderAppGlyph(category, slotId, extensionId, iconClassName)}
    </span>
  );
}

function extractPublicHostname(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.endsWith(".local") ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host)
    ) {
      return null;
    }
    return host;
  } catch {
    return null;
  }
}

function deriveMonogram(url: string | undefined, title: string | undefined): string {
  const host = extractPublicHostname(url);
  if (host) {
    const clean = host.replace(/^www\./, "");
    const first = clean[0];
    if (first && /[a-z0-9]/i.test(first)) return first.toUpperCase();
  }
  const cleanTitle = title?.trim() ?? "";
  const first = cleanTitle[0];
  if (first && /[a-z0-9]/i.test(first)) return first.toUpperCase();
  return "";
}

export function SiteFaviconBadge({
  url,
  title,
  size,
  sleeping = false,
  className,
}: {
  readonly url?: string | undefined;
  readonly title?: string | undefined;
  readonly size: "dock" | "row";
  readonly sleeping?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  const hostname = extractPublicHostname(url);
  const faviconUrl = hostname
    ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`
    : null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(faviconUrl && failedUrl !== faviconUrl);
  // Blank New Tab has no URL yet; show a quiet globe instead of a loud "N" monogram.
  const monogram = url ? deriveMonogram(url, title) : "";
  const palette = resolveAppIconPalette(hostname ?? title ?? "browser");

  if (sleeping && size === "row") {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex size-4.5 shrink-0 items-center justify-center rounded-md bg-sidebar-border/40 text-sidebar-muted-foreground/70",
          className,
        )}
      >
        <MoonIcon className="size-2.5" />
      </span>
    );
  }

  if (showImage && faviconUrl) {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden bg-background/90 ring-1 ring-inset ring-sidebar-border/60 shadow-xs",
          size === "dock" ? "size-7 rounded-lg p-1" : "size-4.5 rounded-md p-0.5",
          sleeping && "opacity-60",
          className,
        )}
      >
        <img
          src={faviconUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(faviconUrl)}
          className="size-full rounded-xs object-contain"
        />
      </span>
    );
  }

  if (monogram) {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center font-semibold shadow-xs",
          palette.background,
          palette.ring,
          size === "dock" ? "size-7 rounded-lg text-xs" : "size-4.5 rounded-md text-3xs",
          sleeping && "opacity-60",
          className,
        )}
      >
        {monogram}
      </span>
    );
  }

  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center bg-accent/60 text-sidebar-muted-foreground ring-1 ring-inset ring-sidebar-border/60",
        size === "dock" ? "size-7 rounded-lg" : "size-4.5 rounded-md",
        sleeping && "opacity-60",
        className,
      )}
    >
      <GlobeIcon className={size === "dock" ? "size-3.5" : "size-2.5"} />
    </span>
  );
}

export function normalizeBrowserInputUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isLocalHostTarget =
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(trimmed) ||
    /^[a-z0-9-]+\.local(:\d+)?(\/|$)/i.test(trimmed);
  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    isLocalHostTarget ||
    (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(trimmed) && !trimmed.includes(" "));
  if (!looksLikeUrl) return null;
  return /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `${isLocalHostTarget ? "http" : "https"}://${trimmed}`;
}

export function resolveBrowserAddressInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const searchUrlTemplate = resolveSearchUrlTemplate(getClientSettings());
  try {
    return resolveAddressBarInput(trimmed, searchUrlTemplate);
  } catch {
    return searchUrlTemplate.replaceAll("%s", encodeURIComponent(trimmed));
  }
}
