import {
  DEFAULT_BROWSER_PROFILE_ID,
  resolveBrowserProfiles,
  type BrowserProfile,
} from "@t3tools/contracts/browserProfile";
import type { DesktopPreviewTabDefaults } from "@t3tools/contracts/ipc";
import type {
  PreviewAppearancePreference,
  PreviewViewportSetting,
  PreviewZoomFactor,
} from "@t3tools/contracts/preview";

import {
  ensureClientSettingsHydrated,
  getClientSettings,
  useClientSettings,
} from "~/hooks/useSettings";
import { getActiveSpace, useSpacesStore } from "~/spacesStore";

import { resolveResponsiveBrowserViewportSize } from "./browserViewportLayout";

export interface BrowserDefaults {
  readonly viewport: PreviewViewportSetting;
  readonly zoomFactor: PreviewZoomFactor;
  readonly appearance: PreviewAppearancePreference;
  readonly autoShowFloatingPreview: boolean;
  readonly profiles: ReadonlyArray<BrowserProfile>;
  readonly profileId: string;
}

const toBrowserDefaults = (
  settings: {
    readonly browserDefaultViewport: PreviewViewportSetting;
    readonly browserDefaultZoomFactor: PreviewZoomFactor;
    readonly browserDefaultAppearance: PreviewAppearancePreference;
    readonly browserAutoShowFloatingPreview: boolean;
    readonly browserProfiles: ReadonlyArray<BrowserProfile>;
    readonly browserDefaultProfileId: string;
  },
  spaceBrowserProfileId: string | null = null,
): BrowserDefaults => {
  const profiles = resolveBrowserProfiles(settings.browserProfiles);
  const preferredProfileId = spaceBrowserProfileId ?? settings.browserDefaultProfileId;
  return {
    viewport: settings.browserDefaultViewport,
    zoomFactor: settings.browserDefaultZoomFactor,
    appearance: settings.browserDefaultAppearance,
    autoShowFloatingPreview: settings.browserAutoShowFloatingPreview,
    profiles,
    profileId:
      profiles.find((profile) => profile.id === preferredProfileId && profile.kind !== "incognito")
        ?.id ?? DEFAULT_BROWSER_PROFILE_ID,
  };
};

export function getBrowserDefaults(): BrowserDefaults {
  return toBrowserDefaults(getClientSettings(), getActiveSpace().browserProfileId);
}

/** New tabs retain their initial defaults, so wait for settings hydration. Read failures reject. */
export async function resolveBrowserDefaults(): Promise<BrowserDefaults> {
  await ensureClientSettingsHydrated();
  return getBrowserDefaults();
}

export function useBrowserDefaults(): BrowserDefaults {
  const spaceBrowserProfileId = useSpacesStore((state) => getActiveSpace(state).browserProfileId);
  const baseDefaults = useClientSettings(toBrowserDefaults);
  if (spaceBrowserProfileId === null) return baseDefaults;
  const resolvedProfileId =
    baseDefaults.profiles.find(
      (profile) => profile.id === spaceBrowserProfileId && profile.kind !== "incognito",
    )?.id ?? baseDefaults.profileId;
  if (resolvedProfileId === baseDefaults.profileId) return baseDefaults;
  return { ...baseDefaults, profileId: resolvedProfileId };
}

export function browserDefaultTabState(defaults: BrowserDefaults): DesktopPreviewTabDefaults {
  return { zoomFactor: defaults.zoomFactor, colorScheme: defaults.appearance };
}

const FALLBACK_RESPONSIVE_VIEWPORT_SIZE = { width: 1024, height: 768 } as const;

export function browserResponsiveViewportForToggle(input: {
  readonly defaults?: BrowserDefaults;
  readonly panelRect: { readonly width: number; readonly height: number } | null;
  readonly zoomFactor: number | undefined;
}): PreviewViewportSetting {
  const defaults = input.defaults ?? getBrowserDefaults();
  if (defaults.viewport._tag !== "fill") return defaults.viewport;
  const size = input.panelRect
    ? resolveResponsiveBrowserViewportSize(input.panelRect, input.zoomFactor)
    : FALLBACK_RESPONSIVE_VIEWPORT_SIZE;
  return { _tag: "freeform", ...size };
}
