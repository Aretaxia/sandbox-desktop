import { useLocation } from "@tanstack/react-router";

export interface StandaloneAppTarget {
  readonly extensionId: string;
  readonly standalone: boolean;
}

export function parseStandaloneAppTarget(searchStr: string): StandaloneAppTarget | null {
  if (!searchStr) return null;
  const params = new URLSearchParams(searchStr);
  const extensionId = params.get("app")?.trim();
  if (!extensionId) return null;
  const standalone = params.get("standalone") === "1" || params.get("standalone") === "true";
  return { extensionId, standalone };
}

export function useStandaloneAppTarget(): StandaloneAppTarget | null {
  const searchStr = useLocation({ select: (loc) => loc.searchStr });
  return parseStandaloneAppTarget(searchStr);
}
