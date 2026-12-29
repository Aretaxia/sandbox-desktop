import { describe, expect, it } from "vite-plus/test";

import {
  ACTION_MEMORY_DEFAULT_LIST_LIMIT,
  ACTION_MEMORY_MAX_ENTRIES_PER_SCOPE,
  ACTION_MEMORY_MAX_SCOPES,
  ActionMemory,
  deriveActionTargetLabel,
  normalizeScopeUrl,
} from "./ActionMemory.ts";

describe("ActionMemory", () => {
  it("normalizes http(s) URLs by origin and path while ignoring query, hash, and trailing slash", () => {
    expect(normalizeScopeUrl("https://POS.Example.com/orders/new/?draft=1#items")).toBe(
      "https://pos.example.com/orders/new",
    );
    expect(normalizeScopeUrl("https://pos.example.com/orders/new?draft=2")).toBe(
      "https://pos.example.com/orders/new",
    );
    expect(normalizeScopeUrl("http://localhost:3000/")).toBe("http://localhost:3000/");
    expect(normalizeScopeUrl("http://localhost:3000")).toBe("http://localhost:3000/");

    expect(normalizeScopeUrl("")).toBeNull();
    expect(normalizeScopeUrl("about:blank")).toBeNull();
    expect(normalizeScopeUrl("chrome://settings")).toBeNull();
    expect(normalizeScopeUrl("file:///tmp/index.html")).toBeNull();
    expect(normalizeScopeUrl("not a url")).toBeNull();
  });

  it("increments hits across query/hash variants and sorts by hits descending", () => {
    const memory = new ActionMemory();

    memory.recordOutcome(
      "https://app.example.com/checkout?step=1",
      "click:#pay",
      { selector: "#pay" },
      true,
    );
    memory.recordOutcome(
      "https://app.example.com/checkout#summary",
      "click:#pay",
      { selector: "#pay" },
      true,
    );
    memory.recordOutcome(
      "https://app.example.com/checkout/",
      "click:role=button[name='Apply']",
      { locator: "role=button[name='Apply']" },
      true,
    );
    memory.recordOutcome(
      "https://app.example.com/checkout",
      "type:#coupon",
      { selector: "#coupon" },
      true,
    );
    memory.recordOutcome(
      "https://app.example.com/checkout",
      "type:#coupon",
      { selector: "#coupon" },
      true,
    );
    memory.recordOutcome(
      "https://app.example.com/checkout",
      "type:#coupon",
      { selector: "#coupon" },
      true,
    );

    expect(memory.listForUrl("https://app.example.com/checkout?tab=billing")).toEqual([
      { label: "type:#coupon", selector: "#coupon", hits: 3 },
      { label: "click:#pay", selector: "#pay", hits: 2 },
      {
        label: "click:role=button[name='Apply']",
        locator: "role=button[name='Apply']",
        hits: 1,
      },
    ]);
  });

  it("auto-evicts an entry after 2 consecutive misses and resets misses on a hit", () => {
    const memory = new ActionMemory();
    const url = "https://app.example.com/dashboard";

    expect(
      memory.recordOutcome(url, "click:#never-worked", { selector: "#never-worked" }, false),
    ).toBeNull();

    memory.recordOutcome(url, "click:#save", { selector: "#save" }, true);
    const afterOneMiss = memory.recordOutcome(url, "click:#save", { selector: "#save" }, false);
    expect(afterOneMiss?.consecutiveMisses).toBe(1);
    expect(memory.listForUrl(url)).toHaveLength(1);

    const afterHit = memory.recordOutcome(url, "click:#save", { selector: "#save" }, true);
    expect(afterHit?.consecutiveMisses).toBe(0);
    expect(afterHit?.hits).toBe(2);

    memory.recordOutcome(url, "click:#save", { selector: "#save" }, false);
    const evicted = memory.recordOutcome(url, "click:#save", { selector: "#save" }, false);
    expect(evicted).toBeNull();
    expect(memory.listForUrl(url)).toEqual([]);
  });

  it("enforces entry, scope, and listing bounds", () => {
    const memory = new ActionMemory();
    const hotUrl = "https://app.example.com/grid";

    for (let i = 0; i < ACTION_MEMORY_MAX_ENTRIES_PER_SCOPE + 10; i += 1) {
      memory.recordOutcome(hotUrl, `click:#btn-${i}`, { selector: `#btn-${i}` }, true);
    }

    const allHotEntries = memory.listForUrl(hotUrl, 100);
    expect(allHotEntries).toHaveLength(ACTION_MEMORY_MAX_ENTRIES_PER_SCOPE);
    expect(allHotEntries.some((entry) => entry.selector === "#btn-0")).toBe(false);
    expect(allHotEntries.some((entry) => entry.selector === "#btn-49")).toBe(true);
    expect(memory.listForUrl(hotUrl)).toHaveLength(ACTION_MEMORY_DEFAULT_LIST_LIMIT);

    for (let i = 0; i < ACTION_MEMORY_MAX_SCOPES + 5; i += 1) {
      memory.recordOutcome(
        `https://site-${i}.example.com/page`,
        "click:#ok",
        { selector: "#ok" },
        true,
      );
    }

    expect(memory.listForUrl(hotUrl)).toEqual([]);
    expect(memory.listForUrl("https://site-0.example.com/page")).toEqual([]);
    expect(
      memory.listForUrl(`https://site-${ACTION_MEMORY_MAX_SCOPES + 4}.example.com/page`),
    ).toEqual([{ label: "click:#ok", selector: "#ok", hits: 1 }]);
  });

  it("preserves hash routes and normalizes UUID and numeric path segments to :id", () => {
    expect(normalizeScopeUrl("https://app.example.com/issues/101")).toBe(
      "https://app.example.com/issues/:id",
    );
    expect(normalizeScopeUrl("https://app.example.com/issues/102")).toBe(
      "https://app.example.com/issues/:id",
    );
    expect(
      normalizeScopeUrl("https://app.example.com/items/550e8400-e29b-41d4-a716-446655440000/edit/"),
    ).toBe("https://app.example.com/items/:id/edit");
    expect(normalizeScopeUrl("https://app.example.com/#/orders/101?tab=details")).toBe(
      "https://app.example.com/#/orders/:id",
    );
    expect(normalizeScopeUrl("https://app.example.com/#/settings")).toBe(
      "https://app.example.com/#/settings",
    );
    expect(normalizeScopeUrl("https://app.example.com/app/#/users/42/")).toBe(
      "https://app.example.com/app#/users/:id",
    );

    const memory = new ActionMemory();
    memory.recordOutcome(
      "https://app.example.com/issues/101",
      'click button "Close"',
      { locator: "role=button[name='Close']" },
      true,
    );
    expect(memory.listForUrl("https://app.example.com/issues/102")).toEqual([
      { label: 'click button "Close"', locator: "role=button[name='Close']", hits: 1 },
    ]);

    memory.recordOutcome(
      "https://app.example.com/#/orders",
      "click:#new-order",
      { selector: "#new-order" },
      true,
    );
    expect(memory.listForUrl("https://app.example.com/#/settings")).toEqual([]);
    expect(memory.listForUrl("https://app.example.com/#/orders?filter=open")).toEqual([
      { label: "click:#new-order", selector: "#new-order", hits: 1 },
    ]);
  });

  it("derives semantic labels from explicit hints or accessible locators", () => {
    expect(
      deriveActionTargetLabel("click", {
        locator: "role=button[name='Submit']",
        label: "Submit order",
      }),
    ).toBe("Submit order");
    expect(deriveActionTargetLabel("click", { locator: "role=button[name='Apply']" })).toBe(
      'click button "Apply"',
    );
    expect(deriveActionTargetLabel("type", { locator: 'placeholder="Search issues"' })).toBe(
      'type "Search issues"',
    );
    expect(deriveActionTargetLabel("click", { selector: '[data-testid="save-btn"]' })).toBe(
      "click save-btn",
    );
    expect(deriveActionTargetLabel("click", { selector: "#pay" })).toBe("click:#pay");
  });

  it("resolves learned targets by normalized label within the URL scope", () => {
    const memory = new ActionMemory();
    memory.recordOutcome(
      "https://app.example.com/orders/42",
      'click button "Save"',
      { locator: "role=button[name='Save']" },
      true,
    );
    expect(
      memory.resolveTarget("https://app.example.com/orders/99", '  click   button "save" '),
    ).toEqual({
      locator: "role=button[name='Save']",
    });
    expect(
      memory.resolveTarget("https://app.example.com/settings", 'click button "Save"'),
    ).toBeNull();
  });
});
