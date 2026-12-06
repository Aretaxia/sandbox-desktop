import { it, expect } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { applySandboxDesignEdit } from "./sandboxDesignApply.ts";

const INITIAL_TSX = `export function Card() {
  return (
    <section className="p-2">
      <h1>Title</h1>
      <p>Body</p>
    </section>
  );
}
`;

it.effect("applies style edit with snapshots and supports restore undo/redo", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-apply-" });
    const file = path.join(root, "Card.tsx");
    yield* fs.writeFileString(file, INITIAL_TSX);

    const styled = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      at: { file: "Card.tsx", line: 3, col: 5 },
      change: { prop: "padding", value: "6" },
    });
    expect(styled.ok).toBe(true);
    if (!styled.ok) return;
    expect(styled.snapshots).toHaveLength(1);
    expect(styled.snapshots[0]?.before).toBe(INITIAL_TSX);
    expect(styled.snapshots[0]?.after).toContain('className="p-6"');
    expect(yield* fs.readFileString(file)).toContain('className="p-6"');

    const undone = yield* applySandboxDesignEdit({
      kind: "restore",
      workspaceRoot: root,
      files: [{ path: file, content: styled.snapshots[0]!.before }],
    });
    expect(undone.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toBe(INITIAL_TSX);

    const redone = yield* applySandboxDesignEdit({
      kind: "restore",
      workspaceRoot: root,
      files: [{ path: file, content: styled.snapshots[0]!.after }],
    });
    expect(redone.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toContain('className="p-6"');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("reorders JSX siblings up and down and returns snapshots", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-reorder-" });
    const file = path.join(root, "Card.tsx");
    yield* fs.writeFileString(file, INITIAL_TSX);

    const movedUp = yield* applySandboxDesignEdit({
      kind: "reorder-sibling",
      workspaceRoot: root,
      at: { file: "Card.tsx", line: 5, col: 7 },
      direction: "up",
    });
    expect(movedUp.ok).toBe(true);
    if (!movedUp.ok) return;
    expect(movedUp.snapshots).toHaveLength(1);
    expect(yield* fs.readFileString(file)).toContain(`      <p>Body</p>\n      <h1>Title</h1>`);

    const movedDown = yield* applySandboxDesignEdit({
      kind: "reorder-sibling",
      workspaceRoot: root,
      at: { file: "Card.tsx", line: 4, col: 7 },
      direction: "down",
    });
    expect(movedDown.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toBe(INITIAL_TSX);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("rejects path traversal outside workspaceRoot on style and restore", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const outer = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-outer-" });
    const root = path.join(outer, "workspace");
    yield* fs.makeDirectory(root);
    const outsideFile = path.join(outer, "escape.tsx");
    yield* fs.writeFileString(outsideFile, INITIAL_TSX);

    const styleExit = yield* Effect.exit(
      applySandboxDesignEdit({
        kind: "style",
        workspaceRoot: root,
        at: { file: "../escape.tsx", line: 3, col: 5 },
        change: { prop: "padding", value: "6" },
      }),
    );
    expect(styleExit._tag).toBe("Failure");

    const restoreExit = yield* Effect.exit(
      applySandboxDesignEdit({
        kind: "restore",
        workspaceRoot: root,
        files: [{ path: outsideFile, content: "mutated" }],
      }),
    );
    expect(restoreExit._tag).toBe("Failure");
    expect(yield* fs.readFileString(outsideFile)).toBe(INITIAL_TSX);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const MARKETING_FIXTURE_TSX = `const PAGES = {
  spaces: {
    summary: 'Spine is what Goodreads was supposed to be.',
    summaryFollowup: 'Oh, and we built our own e-reader.',
  },
};

export function MarketingSite() {
  const page = PAGES.spaces;
  return (
    <section className="spine-marketing__hero">
      <h1>Welcome, reader.</h1>
      <p className="spine-marketing__summary">{page.summary}</p>
      <p className="spine-marketing__summary">{page.summaryFollowup}</p>
    </section>
  );
}
`;

it.effect("auto-resolves JSX target without source attrs and merges inline css styles", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-resolve-" });
    const srcDir = path.join(root, "src", "components");
    yield* fs.makeDirectory(srcDir, { recursive: true });
    const file = path.join(srcDir, "MarketingSite.tsx");
    yield* fs.writeFileString(file, MARKETING_FIXTURE_TSX);

    const first = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      target: {
        componentName: "MarketingSite",
        tagName: "p",
        className: "spine-marketing__summary",
        textPreview: "Spine is what Goodreads was supposed to be.",
        selector: "section > p.spine-marketing__summary:nth-of-type(1)",
      },
      css: { "font-weight": "700" },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.resolvedAt?.file).toBe("src/components/MarketingSite.tsx");
    expect(first.resolvedAt?.line).toBe(13);

    const second = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      target: {
        componentName: "MarketingSite",
        tagName: "p",
        className: "spine-marketing__summary",
        textPreview: "Spine is what Goodreads was supposed to be.",
        selector: "section > p.spine-marketing__summary:nth-of-type(1)",
      },
      css: { "font-size": "24px" },
    });
    expect(second.ok).toBe(true);
    const updated = yield* fs.readFileString(file);
    expect(updated).toContain(
      `<p className="spine-marketing__summary" style={{ fontWeight: '700', fontSize: '24px' }}>{page.summary}</p>`,
    );

    const undone = yield* applySandboxDesignEdit({
      kind: "restore",
      workspaceRoot: root,
      files: [{ path: file, content: first.snapshots[0]!.before }],
    });
    expect(undone.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toBe(MARKETING_FIXTURE_TSX);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("replaces referenced constant text literals and auto-resolves sibling reorder", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-text-" });
    const srcDir = path.join(root, "src", "components");
    yield* fs.makeDirectory(srcDir, { recursive: true });
    const file = path.join(srcDir, "MarketingSite.tsx");
    yield* fs.writeFileString(file, MARKETING_FIXTURE_TSX);

    const textEdit = yield* applySandboxDesignEdit({
      kind: "text",
      workspaceRoot: root,
      target: {
        componentName: "MarketingSite",
        tagName: "p",
        className: "spine-marketing__summary",
        textPreview: "Spine is what Goodreads was supposed to be.",
      },
      was: "Spine is what Goodreads was supposed to be.",
      value: "Spine is the social reader's library.",
    });
    expect(textEdit.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toContain(
      `summary: 'Spine is the social reader\\'s library.'`,
    );

    const reordered = yield* applySandboxDesignEdit({
      kind: "reorder-sibling",
      workspaceRoot: root,
      target: {
        componentName: "MarketingSite",
        tagName: "p",
        className: "spine-marketing__summary",
        textPreview: "Oh, and we built our own e-reader.",
        selector: "section > p.spine-marketing__summary:nth-of-type(2)",
      },
      direction: "up",
    });
    expect(reordered.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toContain(
      `{page.summaryFollowup}</p>\n      <p className="spine-marketing__summary">{page.summary}</p>`,
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);
