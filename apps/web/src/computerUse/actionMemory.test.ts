import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  clearScope,
  listScopeTargets,
  lookupTarget,
  normalizeScopeKey,
  recordHit,
  recordMiss,
  rememberTarget,
  resetActionMemoryForTest,
} from "./actionMemory";

describe("actionMemory", () => {
  beforeEach(() => {
    resetActionMemoryForTest();
  });

  it("normalizes URL scopes by origin+path and app ids by lowercase", () => {
    expect(normalizeScopeKey("https://POS.Example.com/orders/new/?tab=1#top")).toBe(
      "https://pos.example.com/orders/new",
    );
    expect(normalizeScopeKey("https://pos.example.com/")).toBe("https://pos.example.com/");
    expect(normalizeScopeKey("  App:Freewrite ")).toBe("app:freewrite");
  });

  it("remembers, looks up, lists, and clears targets", () => {
    const scope = "https://app.example.com/pos?session=abc";
    rememberTarget(scope, "Checkout Button", { role: "button", name: "Checkout" });
    rememberTarget(scope, "Search Input", { selector: "#pos-search", shortcut: "Ctrl+K" });

    const found = lookupTarget("https://app.example.com/pos", "checkout   button");
    expect(found?.target).toEqual({ role: "button", name: "Checkout" });
    expect(listScopeTargets(scope)).toHaveLength(2);

    clearScope(scope);
    expect(listScopeTargets(scope)).toEqual([]);
    expect(lookupTarget(scope, "Checkout Button")).toBeNull();
  });

  it("tracks hits and auto-evicts after 2 consecutive misses", () => {
    const scope = "app:designer";
    rememberTarget(scope, "Export PNG", { locator: "button[data-export]" });

    const miss1 = recordMiss(scope, "Export PNG");
    expect(miss1?.consecutiveMisses).toBe(1);
    expect(lookupTarget(scope, "Export PNG")).not.toBeNull();

    // A hit resets consecutive misses.
    const hit = recordHit(scope, "Export PNG");
    expect(hit?.hits).toBe(1);
    expect(hit?.consecutiveMisses).toBe(0);

    expect(recordMiss(scope, "Export PNG")?.consecutiveMisses).toBe(1);
    expect(recordMiss(scope, "Export PNG")).toBeNull();
    expect(lookupTarget(scope, "Export PNG")).toBeNull();
  });

  it("caps entries per scope at 40 and total scopes at 50", () => {
    const scope = "app:sheets";
    for (let i = 0; i < 45; i += 1) {
      rememberTarget(scope, `cell-${i}`, { selector: `#c-${i}` });
    }
    expect(listScopeTargets(scope)).toHaveLength(40);

    for (let s = 0; s < 55; s += 1) {
      rememberTarget(`app:scope-${s}`, "primary", { selector: "#ok" });
    }
    // Oldest scopes were evicted to keep within 50.
    expect(lookupTarget("app:scope-54", "primary")).not.toBeNull();
  });
});
