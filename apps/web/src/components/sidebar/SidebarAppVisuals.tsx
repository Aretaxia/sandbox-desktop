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
import { type ReactNode, useState } from "react";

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
      background: "bg-amber-500/14 text-amber-600 dark:text-amber-300",
      ring: "ring-1 ring-inset ring-amber-500/25",
    },
  },
  {
    match: (key) => key.includes("reading-room"),
    palette: {
      background: "bg-rose-500/14 text-rose-600 dark:text-rose-300",
      ring: "ring-1 ring-inset ring-rose-500/25",
    },
  },
  {
    match: (key) => key.includes("freewrite") || key.includes("writing"),
    palette: {
      background: "bg-orange-500/14 text-orange-600 dark:text-orange-300",
      ring: "ring-1 ring-inset ring-orange-500/25",
    },
  },
  {
    match: (key) => key.includes("designer"),
    palette: {
      background: "bg-pink-500/14 text-pink-600 dark:text-pink-300",
      ring: "ring-1 ring-inset ring-pink-500/25",
    },
  },
  {
    match: (key) => key.includes("design"),
    palette: {
      background: "bg-violet-500/14 text-violet-600 dark:text-violet-300",
      ring: "ring-1 ring-inset ring-violet-500/25",
    },
  },
  {
    match: (key) => key.includes("note") || key.includes("doc"),
    palette: {
      background: "bg-sky-500/14 text-sky-600 dark:text-sky-300",
      ring: "ring-1 ring-inset ring-sky-500/25",
    },
  },
  {
    match: (key) => key.includes("stock") || key.includes("finance") || key.includes("tracker"),
    palette: {
      background: "bg-emerald-500/14 text-emerald-600 dark:text-emerald-300",
      ring: "ring-1 ring-inset ring-emerald-500/25",
    },
  },
];

const FALLBACK_PALETTES: ReadonlyArray<AppIconPalette> = [
  {
    background: "bg-indigo-500/14 text-indigo-600 dark:text-indigo-300",
    ring: "ring-1 ring-inset ring-indigo-500/25",
  },
  {
    background: "bg-rose-500/14 text-rose-600 dark:text-rose-300",
    ring: "ring-1 ring-inset ring-rose-500/25",
  },
  {
    background: "bg-emerald-500/14 text-emerald-600 dark:text-emerald-300",
    ring: "ring-1 ring-inset ring-emerald-500/25",
  },
  {
    background: "bg-amber-500/14 text-amber-600 dark:text-amber-300",
    ring: "ring-1 ring-inset ring-amber-500/25",
  },
  {
    background: "bg-cyan-500/14 text-cyan-600 dark:text-cyan-300",
    ring: "ring-1 ring-inset ring-cyan-500/25",
  },
  {
    background: "bg-violet-500/14 text-violet-600 dark:text-violet-300",
    ring: "ring-1 ring-inset ring-violet-500/25",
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
    return <TargetIcon className={iconClassName} strokeWidth={1.9} />;
  }
  if (key.includes("reading-room")) {
    return <BookOpenIcon className={iconClassName} strokeWidth={1.9} />;
  }
  if (key.includes("designer")) {
    return <PenToolIcon className={iconClassName} strokeWidth={1.9} />;
  }
  if (extensionId === "sandbox.design" || slotId === "design") {
    return <LayersIcon className={iconClassName} strokeWidth={1.9} />;
  }
  if (category === "design") {
    return <PaletteIcon className={iconClassName} strokeWidth={1.9} />;
  }
  if (category === "writing" || key.includes("freewrite")) {
    return <NotebookPenIcon className={iconClassName} strokeWidth={1.9} />;
  }
  return <AppWindowIcon className={iconClassName} strokeWidth={1.9} />;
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
  const iconClassName = size === "dock" ? "size-4" : "size-3";

  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        palette.background,
        palette.ring,
        size === "dock" ? "size-6.5 rounded-lg" : "size-4.5 rounded-md",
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

/* oxlint-disable shadcn/no-raw-colors -- official third-party web app brand mark colors */
function renderCuratedSiteBrandMark(hostname: string, className: string): ReactNode | null {
  const host = hostname.replace(/^www\./, "");

  // Gmail
  if (host === "mail.google.com" || host === "gmail.com") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <path
          d="M2.5 6.8v10.7A1.5 1.5 0 0 0 4 19h2.5v-7.4L12 15.8l5.5-4.2V19H20a1.5 1.5 0 0 0 1.5-1.5V6.8L12 14 2.5 6.8Z"
          fill="#EA4335"
        />
        <path d="M2.5 6.8v10.7A1.5 1.5 0 0 0 4 19h2.5v-7.4L2.5 6.8Z" fill="#4285F4" />
        <path d="M21.5 6.8v10.7A1.5 1.5 0 0 1 20 19h-2.5v-7.4l4-4.8Z" fill="#34A853" />
        <path d="M17.5 11.6V6.2l2-1.5a1.5 1.5 0 0 1 2 1.4v.7l-4 4.8Z" fill="#FBBC04" />
        <path d="M6.5 11.6V6.2l-2-1.5a1.5 1.5 0 0 0-2 1.4v.7l4 4.8Z" fill="#C5221F" />
        <path d="M6.5 6.2 12 10.4l5.5-4.2v5.4L12 15.8l-5.5-4.2V6.2Z" fill="#EA4335" />
      </svg>
    );
  }

  // Google Calendar
  if (host === "calendar.google.com") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <rect x="3" y="4" width="18" height="17" rx="3" fill="#4285F4" />
        <rect x="6" y="8" width="12" height="10" rx="1.2" fill="#FFFFFF" />
        <path d="M18 16v5h-3l3-5Z" fill="#EA4335" />
        <path d="M3 16h3v5H4.5A1.5 1.5 0 0 1 3 19.5V16Z" fill="#188038" />
        <path d="M6 18h12v3H6v-3Z" fill="#34A853" />
        <path d="M18 8h3v8h-3V8Z" fill="#FBBC04" />
        <text
          x="12"
          y="15.4"
          textAnchor="middle"
          fontSize="7.2"
          fontWeight="700"
          fill="#1A73E8"
          fontFamily="system-ui, sans-serif"
        >
          31
        </text>
      </svg>
    );
  }

  // Google Docs
  if (host === "docs.google.com") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <path
          d="M6 2.5h8.2L19.5 7.8V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20V4A1.5 1.5 0 0 1 6 2.5Z"
          fill="#4285F4"
        />
        <path d="M14.2 2.5V7.8h5.3l-5.3-5.3Z" fill="#A1C2FA" />
        <path
          d="M7.5 11.5h9M7.5 14.5h9M7.5 17.5h6"
          stroke="#FFFFFF"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Google Drive
  if (host === "drive.google.com") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <path d="M8.4 3.5h7.2l6.2 10.7-3.6 6.3L8.4 3.5Z" fill="#FBBC04" />
        <path d="M8.4 3.5 2.2 14.2l3.6 6.3 6.2-10.7L8.4 3.5Z" fill="#0F9D58" />
        <path d="M5.8 20.5h12.4l3.6-6.3H9.4l-3.6 6.3Z" fill="#4285F4" />
      </svg>
    );
  }

  // Google Meet
  if (host === "meet.google.com") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <rect x="2.5" y="5.5" width="13.5" height="13" rx="2.5" fill="#00AC47" />
        <path d="M16 9.5 21.5 5.8v12.4L16 14.5v-5Z" fill="#00832D" />
        <path d="M2.5 5.5h5v5h-5v-5Z" fill="#EA4335" />
        <path d="M2.5 13.5h5v5h-2.5a2.5 2.5 0 0 1-2.5-2.5v-2.5Z" fill="#4285F4" />
        <path d="M11 5.5h5v5h-5v-5Z" fill="#FFBA00" />
      </svg>
    );
  }

  // YouTube
  if (host === "youtube.com" || host === "m.youtube.com" || host === "youtu.be") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <rect x="2" y="4.5" width="20" height="15" rx="4.2" fill="#FF0033" />
        <path d="M10 9.1v5.8l5.2-2.9L10 9.1Z" fill="#FFFFFF" />
      </svg>
    );
  }

  // X / Twitter
  if (host === "x.com" || host === "twitter.com") {
    return (
      <svg
        viewBox="0 0 24 24"
        className={cn(className, "text-foreground")}
        fill="currentColor"
        aria-hidden
      >
        <path d="M17.8 3.5h2.9l-6.4 7.3 7.5 9.7h-5.9l-4.6-6-5.2 6H3.2l6.8-7.8L2.8 3.5h6l4.1 5.4 4.9-5.4Zm-1 15.3h1.6L7.9 5.1H6.2l10.6 13.7Z" />
      </svg>
    );
  }

  // GitHub
  if (host === "github.com") {
    return (
      <svg
        viewBox="0 0 24 24"
        className={cn(className, "text-foreground")}
        fill="currentColor"
        aria-hidden
      >
        <path
          fillRule="evenodd"
          clipRule="evenodd"
          d="M12 2.2C6.5 2.2 2 6.7 2 12.2c0 4.4 2.9 8.2 6.8 9.5.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-4.9 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.6 0 0 .8-.3 2.8 1a9.4 9.4 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.6.6.7 1 1.6 1 2.7 0 3.8-2.3 4.7-4.6 4.9.4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5 4-1.3 6.8-5.1 6.8-9.5C22 6.7 17.5 2.2 12 2.2Z"
        />
      </svg>
    );
  }

  // Figma
  if (host === "figma.com") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <path d="M8.5 3h3.5v6H8.5a3 3 0 1 1 0-6Z" fill="#F24E1E" />
        <path d="M12 3h3.5a3 3 0 1 1 0 6H12V3Z" fill="#FF7262" />
        <path d="M12 9h3.5a3 3 0 1 1 0 6H12V9Z" fill="#1ABCFE" />
        <path d="M8.5 9H12v6H8.5a3 3 0 1 1 0-6Z" fill="#A259FF" />
        <path d="M8.5 15H12v3a3 3 0 1 1-3.5-3Z" fill="#0ACF83" />
      </svg>
    );
  }

  // Linear
  if (host === "linear.app") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <circle cx="12" cy="12" r="9.5" fill="#5E6AD2" />
        <path
          d="M5.4 13.7 10.3 18.6M4.7 10.5 13.5 19.3M6.1 7.8 16.2 17.9"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Notion
  if (host === "notion.so" || host === "notion.site" || host.endsWith(".notion.site")) {
    return (
      <svg viewBox="0 0 24 24" className={cn(className, "text-foreground")} fill="none" aria-hidden>
        <rect
          x="3.5"
          y="3.5"
          width="17"
          height="17"
          rx="3"
          stroke="currentColor"
          strokeWidth="1.7"
        />
        <path
          d="M8.5 16V8.5L15.2 16V8.5"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Claude
  if (host === "claude.ai") {
    return (
      <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden>
        <path
          d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"
          stroke="#D97757"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // ChatGPT
  if (host === "chatgpt.com" || host === "chat.openai.com") {
    return (
      <svg viewBox="0 0 24 24" className={cn(className, "text-foreground")} fill="none" aria-hidden>
        <circle cx="12" cy="12" r="8.2" stroke="currentColor" strokeWidth="1.7" />
        <path
          d="M12 3.8v5.2M12 15v5.2M4.9 7.9l4.5 2.6M14.6 13.5l4.5 2.6M19.1 7.9l-4.5 2.6M9.4 13.5l-4.5 2.6"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Vercel
  if (host === "vercel.com") {
    return (
      <svg
        viewBox="0 0 24 24"
        className={cn(className, "text-foreground")}
        fill="currentColor"
        aria-hidden
      >
        <path d="M12 4 21 19.5H3L12 4Z" />
      </svg>
    );
  }

  return null;
}

/* oxlint-enable shadcn/no-raw-colors */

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
  const curatedMark = hostname
    ? renderCuratedSiteBrandMark(hostname, size === "dock" ? "size-4.5" : "size-3.5")
    : null;
  // Use domain_url so subdomains (e.g. calendar/docs/app.*) resolve their own favicon rather than the root domain's.
  const faviconUrl =
    hostname && !curatedMark
      ? `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(`https://${hostname}`)}&sz=64`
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

  if (curatedMark) {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center",
          size === "dock" ? "size-6" : "size-4.5",
          sleeping && "opacity-60",
          className,
        )}
      >
        {curatedMark}
      </span>
    );
  }

  if (showImage && faviconUrl) {
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden",
          size === "dock" ? "size-5 rounded-md" : "size-4 rounded-xs",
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
          "inline-flex shrink-0 items-center justify-center font-semibold",
          palette.background,
          palette.ring,
          size === "dock" ? "size-6.5 rounded-lg text-xs" : "size-4.5 rounded-md text-3xs",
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
        "inline-flex shrink-0 items-center justify-center text-sidebar-muted-foreground",
        size === "dock" ? "size-6" : "size-4.5",
        sleeping && "opacity-60",
        className,
      )}
    >
      <GlobeIcon className={size === "dock" ? "size-4" : "size-3"} strokeWidth={1.8} />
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
