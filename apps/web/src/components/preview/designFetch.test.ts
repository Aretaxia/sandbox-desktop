import { describe, expect, it } from "@effect/vitest";

import { designEndpointUrl, designFetchInit } from "./designFetch";

describe("designFetch", () => {
  it("normalizes endpoint URLs with or without a trailing slash", () => {
    expect(designEndpointUrl("http://127.0.0.1:3773", "/api/sandbox-design/apply")).toBe(
      "http://127.0.0.1:3773/api/sandbox-design/apply",
    );
    expect(designEndpointUrl("http://127.0.0.1:3773/", "api/sandbox-design/diff")).toBe(
      "http://127.0.0.1:3773/api/sandbox-design/diff",
    );
  });

  it("omits cookies when an Authorization header is provided", () => {
    const init = designFetchInit(
      { kind: "style", workspaceRoot: "C:\\app" },
      { Authorization: "Bearer desktop-token" },
    );

    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("omit");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer desktop-token",
    });
    expect(init.body).toBe(JSON.stringify({ kind: "style", workspaceRoot: "C:\\app" }));
  });

  it("omits cookies for lowercase authorization headers", () => {
    const init = designFetchInit({ ok: true }, { authorization: "Bearer lower-token" });
    expect(init.credentials).toBe("omit");
  });

  it("includes cookies when no Authorization header is present", () => {
    const init = designFetchInit({ kind: "style" }, {});
    expect(init.credentials).toBe("include");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
  });
});
