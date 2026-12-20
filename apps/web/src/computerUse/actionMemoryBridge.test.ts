import { beforeEach, describe, expect, it } from "vite-plus/test";

import { lookupTarget, resetActionMemoryForTest } from "./actionMemory";
import {
  recordPreviewActionOutcome,
  recordPreviewBatchOutcomes,
  resolveRememberedTarget,
} from "./actionMemoryBridge";

describe("actionMemoryBridge", () => {
  beforeEach(() => {
    resetActionMemoryForTest();
  });

  it("records successful preview_act targets under normalized origin+path scope", () => {
    const entry = recordPreviewActionOutcome("https://docs.example.com/sheet/123?tab=2#top", {
      action: "click",
      ok: true,
      label: "Submit order",
      locator: 'role=button[name="Submit"]',
    });

    expect(entry).not.toBeNull();
    expect(entry?.hits).toBe(1);
    expect(resolveRememberedTarget("https://docs.example.com/sheet/123/", "Submit order")).toEqual({
      locator: 'role=button[name="Submit"]',
    });
  });

  it("increments hits on repeated success and evicts after consecutive misses", () => {
    const url = "https://pos.local/register";
    recordPreviewActionOutcome(url, {
      action: "fill",
      ok: true,
      label: "Customer phone",
      selector: 'input[name="phone"]',
    });
    const second = recordPreviewActionOutcome(url, {
      action: "fill",
      ok: true,
      label: "Customer phone",
      selector: 'input[name="phone"]',
    });
    expect(second?.hits).toBe(2);

    const firstMiss = recordPreviewActionOutcome(url, {
      action: "fill",
      ok: false,
      label: "Customer phone",
      selector: 'input[name="phone"]',
    });
    expect(firstMiss?.consecutiveMisses).toBe(1);

    const secondMiss = recordPreviewActionOutcome(url, {
      action: "fill",
      ok: false,
      label: "Customer phone",
      selector: 'input[name="phone"]',
    });
    expect(secondMiss).toBeNull();
    expect(lookupTarget(url, "Customer phone")).toBeNull();
  });

  it("records batch outcomes and ignores steps without locators/selectors", () => {
    const url = "https://app.example.com/board";
    const summary = recordPreviewBatchOutcomes(url, [
      { action: "wait", ok: true },
      { action: "click", ok: true, locator: 'text="New Card"' },
      { action: "paste", ok: true, selector: "textarea.card-body" },
    ]);

    expect(summary).toEqual({ hits: 2, misses: 0 });
    expect(resolveRememberedTarget(url, 'click:text="New Card"')).toEqual({
      locator: 'text="New Card"',
    });
    expect(resolveRememberedTarget(url, "paste:textarea.card-body")).toEqual({
      selector: "textarea.card-body",
    });
  });
});
