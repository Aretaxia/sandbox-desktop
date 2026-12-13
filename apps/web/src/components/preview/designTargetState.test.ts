import { afterEach, describe, expect, it, vi } from "@effect/vitest";

import {
  dedupeProjectRecentUrls,
  readDesignTargetState,
  writeDesignTargetState,
} from "./designTargetState";

function installMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe("designTargetState", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("tracks lastAppUrl and lastArtboardId independently per scope", () => {
    const localStorage = installMemoryStorage();
    vi.stubGlobal("window", { localStorage });

    expect(readDesignTargetState("proj-a")).toEqual({
      lastTarget: "app",
      lastAppUrl: null,
      lastArtboardId: null,
      lastDevCommand: null,
      lastDevPort: null,
    });

    writeDesignTargetState("proj-a", {
      lastTarget: "app",
      lastAppUrl: "http://localhost:5173/",
      lastDevCommand: "pnpm dev",
      lastDevPort: 5173,
    });
    writeDesignTargetState("proj-a", {
      lastTarget: "artboard",
      lastArtboardId: "poster-1",
    });

    expect(readDesignTargetState("proj-a")).toEqual({
      lastTarget: "artboard",
      lastAppUrl: "http://localhost:5173/",
      lastArtboardId: "poster-1",
      lastDevCommand: "pnpm dev",
      lastDevPort: 5173,
    });

    // Separate scopes remain isolated.
    expect(readDesignTargetState("proj-b")).toEqual({
      lastTarget: "app",
      lastAppUrl: null,
      lastArtboardId: null,
      lastDevCommand: null,
      lastDevPort: null,
    });
  });

  it("reads legacy v1 target preference when v2 key is absent", () => {
    const localStorage = installMemoryStorage();
    localStorage.setItem("sandbox.design.target.legacy-proj", "artboard");
    vi.stubGlobal("window", { localStorage });

    expect(readDesignTargetState("legacy-proj")).toEqual({
      lastTarget: "artboard",
      lastAppUrl: null,
      lastArtboardId: null,
      lastDevCommand: null,
      lastDevPort: null,
    });
  });

  it("deduplicates loopback hosts and trailing slashes while excluding artboard file URLs", () => {
    const result = dedupeProjectRecentUrls(
      [
        null,
        "   ",
        "http://127.0.0.1:3773/api/sandbox-design/artboard-file/project/card.html",
        "http://127.0.0.1:3000/",
        "http://localhost:3000",
        "http://[::1]:3000/",
        "http://localhost:5173/dashboard/",
        "http://127.0.0.1:5173/dashboard",
        "http://localhost:8080",
        "http://localhost:9000",
      ],
      3,
    );

    expect(result).toEqual([
      "http://127.0.0.1:3000/",
      "http://localhost:5173/dashboard/",
      "http://localhost:8080",
    ]);
  });
});
