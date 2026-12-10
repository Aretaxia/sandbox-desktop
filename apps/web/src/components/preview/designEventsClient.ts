import type { SandboxDesignSessionState } from "@t3tools/contracts";

import { designCredentials, designEndpointUrl } from "./designFetch";

export type DesignEventsListener = (state: SandboxDesignSessionState) => void;

interface SharedDesignEventsStream {
  readonly controller: AbortController;
  readonly listeners: Set<DesignEventsListener>;
  latestState: SandboxDesignSessionState | null;
}

const activeStreams = new Map<string, SharedDesignEventsStream>();

function buildStreamKey(
  httpBaseUrl: string,
  threadId: string,
  bearerToken?: string | null,
): string {
  return `${httpBaseUrl}\0${threadId}\0${bearerToken ?? ""}`;
}

export function subscribeDesignEvents(
  params: {
    readonly httpBaseUrl: string;
    readonly bearerToken?: string | null;
    readonly threadId: string;
  },
  listener: DesignEventsListener,
): () => void {
  const key = buildStreamKey(params.httpBaseUrl, params.threadId, params.bearerToken);
  let entry = activeStreams.get(key);
  if (!entry) {
    const controller = new AbortController();
    entry = {
      controller,
      listeners: new Set(),
      latestState: null,
    };
    activeStreams.set(key, entry);

    const eventsUrl = `${designEndpointUrl(params.httpBaseUrl, "/api/sandbox-design/events")}?threadId=${encodeURIComponent(params.threadId)}`;
    const headers: Record<string, string> = params.bearerToken
      ? { Authorization: ["Bearer", params.bearerToken].join(" ") }
      : {};
    const currentEntry = entry;

    void (async () => {
      try {
        const res = await fetch(eventsUrl, {
          method: "GET",
          credentials: designCredentials(headers),
          headers,
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const dataLine = frame
              .split("\n")
              .find((line) => line.startsWith("data:"))
              ?.slice(5)
              .trim();
            if (!dataLine) continue;
            try {
              const parsed = JSON.parse(dataLine) as SandboxDesignSessionState;
              if (parsed && typeof parsed.version === "number") {
                currentEntry.latestState = parsed;
                for (const sub of currentEntry.listeners) {
                  sub(parsed);
                }
              }
            } catch {
              // Ignore malformed SSE frame.
            }
          }
        }
      } catch {
        // Ignore abort / disconnect errors.
      } finally {
        if (activeStreams.get(key) === currentEntry) {
          activeStreams.delete(key);
        }
      }
    })();
  }

  entry.listeners.add(listener);
  if (entry.latestState && typeof entry.latestState.version === "number") {
    listener(entry.latestState);
  }

  return () => {
    const current = activeStreams.get(key);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      current.controller.abort();
      activeStreams.delete(key);
    }
  };
}
