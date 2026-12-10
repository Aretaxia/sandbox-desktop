import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { filterAndMapDesignMentionAssets, type DesignMentionAsset } from "./useDesignMentionAssets";

const ENV_ID = EnvironmentId.make("local");

const SAMPLE_ASSETS: ReadonlyArray<DesignMentionAsset> = [
  {
    id: "artboard:project:launch-poster.html",
    name: "launch-poster.html",
    title: "Launch Poster",
    kind: "artboard",
    scope: "project",
    relativePath: ".sandbox/design/launch-poster.html",
    fullPath: "/repo/.sandbox/design/launch-poster.html",
    url: "/api/sandbox-design/artboard-file/project/launch-poster.html",
    width: 1080,
    height: 1350,
  },
  {
    id: "asset:project:hero-cutout.png",
    name: "hero-cutout.png",
    title: "hero-cutout",
    kind: "asset",
    scope: "project",
    relativePath: ".sandbox/design/assets/hero-cutout.png",
    fullPath: "/repo/.sandbox/design/assets/hero-cutout.png",
    url: "/api/sandbox-design/artboard-file/project/assets/hero-cutout.png",
  },
  {
    id: "artboard:studio:moodboard.html",
    name: "moodboard.html",
    title: "Moodboard",
    kind: "artboard",
    scope: "studio",
    relativePath: "/Users/me/.t3/userdata/sandbox-studio/moodboard.html",
    fullPath: "/Users/me/.t3/userdata/sandbox-studio/moodboard.html",
    url: "/api/sandbox-design/artboard-file/studio/moodboard.html",
    width: 1200,
    height: 630,
  },
];

describe("filterAndMapDesignMentionAssets", () => {
  it("maps project and studio design assets and preserves exact searchTarget", () => {
    const searchTarget = {
      environmentId: ENV_ID,
      cwd: "/repo",
      query: "poster",
    };
    const items = filterAndMapDesignMentionAssets({
      assets: SAMPLE_ASSETS,
      query: " poster ",
      existingPaths: new Set(),
      studioLabel: "Sandbox Studio",
      searchTarget,
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      id: "path:file:.sandbox/design/launch-poster.html",
      type: "path",
      path: ".sandbox/design/launch-poster.html",
      pathKind: "file",
      searchTarget,
      label: "launch-poster.html",
      description: ".sandbox/design · 1080x1350",
    });
  });

  it("deduplicates entries already present in workspace path search", () => {
    const items = filterAndMapDesignMentionAssets({
      assets: SAMPLE_ASSETS,
      query: "",
      existingPaths: new Set([".sandbox/design/launch-poster.html"]),
      studioLabel: "Sandbox Studio",
      searchTarget: {
        environmentId: ENV_ID,
        cwd: "/repo",
        query: "",
      },
    });
    expect(items.map((item) => item.path)).toEqual([
      ".sandbox/design/assets/hero-cutout.png",
      "/Users/me/.t3/userdata/sandbox-studio/moodboard.html",
    ]);
    expect(items[1]?.description).toBe("Sandbox Studio · 1200x630");
  });

  it("matches studio assets when querying studio", () => {
    const items = filterAndMapDesignMentionAssets({
      assets: SAMPLE_ASSETS,
      query: "studio",
      existingPaths: new Set(),
      studioLabel: "Sandbox Studio",
      searchTarget: {
        environmentId: ENV_ID,
        cwd: null,
        query: "studio",
      },
    });
    expect(items.map((item) => item.label)).toEqual(["moodboard.html"]);
  });
});
