import type { BrowserSearchEngine } from "@t3tools/contracts/settings";
import { msg, type Msg } from "gt-react";

export const SEARCH_ENGINE_LABELS: Readonly<Record<BrowserSearchEngine, string | Msg>> = {
  duckduckgo: "DuckDuckGo",
  google: "Google",
  bing: "Bing",
  brave: "Brave Search",
  kagi: "Kagi",
  ecosia: "Ecosia",
  custom: msg({ context: "custom search engine" })`Custom`,
};

export function getSearchEngineBrandLabel(engine: BrowserSearchEngine): string | null {
  if (engine === "custom") return null;
  const label = SEARCH_ENGINE_LABELS[engine];
  return typeof label === "string" ? label : null;
}
