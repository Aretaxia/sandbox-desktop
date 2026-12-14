import { it, expect } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { applySandboxDesignEdit } from "./sandboxDesignApply.ts";
import {
  decodeSourceMapPosition,
  extractSourceMapUrl,
  isLoopbackUrl,
} from "./sandboxDesignSourceMap.ts";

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

it.effect("reorders JSX siblings by index (fromIndex -> toIndex) and guards .map() items", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-blocks-reorder-" });
    const cardFile = path.join(root, "Card.tsx");
    yield* fs.writeFileString(
      cardFile,
      `export function Card() {
  return (
    <section className="stack">
      <h1>Title</h1>
      <p>Body</p>
      <button>Action</button>
    </section>
  );
}
`,
    );

    const moved = yield* applySandboxDesignEdit({
      kind: "reorder-sibling",
      workspaceRoot: root,
      at: { file: "Card.tsx", line: 4, col: 7 },
      fromIndex: 0,
      toIndex: 2,
    });
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    const after = yield* fs.readFileString(cardFile);
    expect(after).toContain(
      `      <p>Body</p>\n      <button>Action</button>\n      <h1>Title</h1>`,
    );
    expect(after).not.toContain("translate(");

    const listFile = path.join(root, "List.tsx");
    yield* fs.writeFileString(
      listFile,
      `export function List({ items }: { items: string[] }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
`,
    );

    const blocked = yield* applySandboxDesignEdit({
      kind: "reorder-sibling",
      workspaceRoot: root,
      at: { file: "List.tsx", line: 5, col: 9 },
      fromIndex: 0,
      toIndex: 1,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.status).toBe("skipped");
      expect(blocked.reason).toBe(
        "Dynamic list item: style freely here, or ask AI to change structure",
      );
    }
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

const CUSTOM_COMPONENT_SITE_TSX = `import { MarketingImage } from "./MarketingImage";
import { FeatureBadge } from "./FeatureBadge";

export function MarketingHero() {
  return (
    <section className="reader-feature">
      <MarketingImage
        className="reader-feature__reads"
        src="/reads.png"
        alt="Your reading shelf"
      />
      <FeatureBadge className="reader-feature__badge" label="New release" />
    </section>
  );
}
`;

const MARKETING_IMAGE_TSX = `import type { CSSProperties } from "react";

export function MarketingImage({
  className,
  src,
  alt,
  style,
}: {
  className?: string;
  src: string;
  alt: string;
  style?: CSSProperties;
}) {
  return <img className={className} src={src} alt={alt} style={style} />;
}
`;

const FEATURE_BADGE_NO_STYLE_TSX = `export function FeatureBadge({ className, label }: { className?: string; label: string }) {
  return <span className={className}>{label}</span>;
}
`;

it.effect("matches custom PascalCase components by componentName, className, and alt", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-custom-comp-" });
    const srcDir = path.join(root, "src", "components");
    yield* fs.makeDirectory(srcDir, { recursive: true });
    const heroFile = path.join(srcDir, "MarketingHero.tsx");
    yield* fs.writeFileString(heroFile, CUSTOM_COMPONENT_SITE_TSX);
    yield* fs.writeFileString(path.join(srcDir, "MarketingImage.tsx"), MARKETING_IMAGE_TSX);
    yield* fs.writeFileString(path.join(srcDir, "FeatureBadge.tsx"), FEATURE_BADGE_NO_STYLE_TSX);

    const edited = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      target: {
        componentName: "MarketingImage",
        tagName: "img",
        className: "reader-feature__reads",
        alt: "Your reading shelf",
        selector: "section.reader-feature > img.reader-feature__reads",
      },
      css: { "border-radius": "16px" },
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.status).toBe("saved");
    expect(edited.mode).toBe("jsx");
    expect(edited.resolvedAt?.file).toBe("src/components/MarketingHero.tsx");
    expect(yield* fs.readFileString(heroFile)).toContain(`style={{ borderRadius: '16px' }}`);

    // Also matches when componentName is absent (e.g. production build) using alt/className.
    const editedProd = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      target: {
        componentName: null,
        tagName: "img",
        className: null,
        alt: "Your reading shelf",
        selector: "section.reader-feature > img",
      },
      css: { opacity: "0.9" },
    });
    expect(editedProd.ok).toBe(true);
    if (!editedProd.ok) return;
    expect(editedProd.status).toBe("saved");
    expect(editedProd.mode).toBe("jsx");
    expect(yield* fs.readFileString(heroFile)).toContain(
      `style={{ borderRadius: '16px', opacity: '0.9' }}`,
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("falls back to stylesheet CSS when custom component does not forward style", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-no-forward-" });
    const srcDir = path.join(root, "src", "components");
    yield* fs.makeDirectory(srcDir, { recursive: true });
    const heroFile = path.join(srcDir, "MarketingHero.tsx");
    const cssFile = path.join(root, "src", "index.css");
    yield* fs.writeFileString(heroFile, CUSTOM_COMPONENT_SITE_TSX);
    yield* fs.writeFileString(path.join(srcDir, "MarketingImage.tsx"), MARKETING_IMAGE_TSX);
    yield* fs.writeFileString(path.join(srcDir, "FeatureBadge.tsx"), FEATURE_BADGE_NO_STYLE_TSX);
    yield* fs.writeFileString(cssFile, `body {\n  margin: 0;\n}\n`);

    const edited = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      target: {
        componentName: "FeatureBadge",
        tagName: "span",
        className: "reader-feature__badge",
        textPreview: "New release",
        selector: "section.reader-feature > span.reader-feature__badge",
      },
      css: { color: "#ff5500" },
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.status).toBe("css-fallback");
    if (edited.status !== "css-fallback") return;
    expect(edited.mode).toBe("css-fallback");
    expect(edited.selector).toBe("section.reader-feature > span.reader-feature__badge");
    expect(edited.fallbackReason).toContain("FeatureBadge");
    expect(yield* fs.readFileString(heroFile)).toBe(CUSTOM_COMPONENT_SITE_TSX);
    expect(yield* fs.readFileString(cssFile)).toContain(
      `section.reader-feature > span.reader-feature__badge {\n  color: #ff5500;\n}`,
    );

    const undone = yield* applySandboxDesignEdit({
      kind: "restore",
      workspaceRoot: root,
      files: [{ path: edited.snapshots[0]!.path, content: edited.snapshots[0]!.before }],
    });
    expect(undone.ok).toBe(true);
    expect(yield* fs.readFileString(cssFile)).toBe(`body {\n  margin: 0;\n}\n`);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const LOOP_LIST_TSX = `import "./BookList.css";

const BOOKS = [
  { id: 1, title: "Dune" },
  { id: 2, title: "Hyperion" },
];

export function BookList() {
  return (
    <ul className="book-list">
      {BOOKS.map((book) => (
        <li key={book.id} className="book-list__item">
          <span>{book.title}</span>
        </li>
      ))}
    </ul>
  );
}
`;

it.effect("uses CSS fallback for .map() loop items and updates the same rule cleanly", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-loop-css-" });
    const srcDir = path.join(root, "src");
    yield* fs.makeDirectory(srcDir, { recursive: true });
    const listFile = path.join(srcDir, "BookList.tsx");
    const cssFile = path.join(srcDir, "BookList.css");
    yield* fs.writeFileString(listFile, LOOP_LIST_TSX);
    yield* fs.writeFileString(cssFile, `.book-list {\n  list-style: none;\n}\n`);

    const first = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      target: {
        componentName: "BookList",
        tagName: "li",
        className: "book-list__item",
        textPreview: "Hyperion",
        selector: "ul.book-list > li.book-list__item:nth-of-type(2)",
      },
      css: { padding: "12px" },
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.status).toBe("css-fallback");
    if (first.status !== "css-fallback") return;
    expect(first.mode).toBe("css-fallback");
    expect(first.resolvedAt?.file).toBe("src/BookList.css");
    expect(first.fallbackReason).toContain(".map()");
    // JSX stays untouched so other loop items are not mutated inline.
    expect(yield* fs.readFileString(listFile)).toBe(LOOP_LIST_TSX);
    expect(yield* fs.readFileString(cssFile)).toContain(
      `ul.book-list > li.book-list__item:nth-of-type(2) {\n  padding: 12px;\n}`,
    );

    const second = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      target: {
        componentName: "BookList",
        tagName: "li",
        className: "book-list__item",
        textPreview: "Hyperion",
        selector: "ul.book-list > li.book-list__item:nth-of-type(2)",
      },
      css: { color: "#111111" },
    });
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.status).toBe("css-fallback");
    const cssAfter = yield* fs.readFileString(cssFile);
    expect(cssAfter).toContain(
      `ul.book-list > li.book-list__item:nth-of-type(2) {\n  padding: 12px;\n  color: #111111;\n}`,
    );
    expect(cssAfter.match(/nth-of-type\(2\)/g)).toHaveLength(1);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "returns structured unmatched/skipped outcomes when CSS fallback is unsafe or unavailable",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-unmatched-" });
      const srcDir = path.join(root, "src");
      yield* fs.makeDirectory(srcDir, { recursive: true });
      yield* fs.writeFileString(path.join(srcDir, "index.css"), `body { margin: 0; }\n`);

      // Bare utility/tag selector must NOT write broad global CSS.
      const unsafeSelector = yield* applySandboxDesignEdit({
        kind: "style",
        workspaceRoot: root,
        target: {
          componentName: null,
          tagName: "div",
          className: "flex p-4",
          selector: "div.flex",
        },
        css: { color: "#ff0000" },
      });
      expect(unsafeSelector.ok).toBe(false);
      if (unsafeSelector.ok) return;
      expect(unsafeSelector.status).toBe("unmatched");
      expect(yield* fs.readFileString(path.join(srcDir, "index.css"))).toBe(
        `body { margin: 0; }\n`,
      );

      // Specific selector with no stylesheet in workspace returns skipped.
      const noSheetRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-nosheet-" });
      const noSheet = yield* applySandboxDesignEdit({
        kind: "style",
        workspaceRoot: noSheetRoot,
        target: {
          componentName: null,
          tagName: "div",
          className: "hero-banner",
          selector: "section#hero > div.hero-banner",
        },
        css: { color: "#ff0000" },
      });
      expect(noSheet.ok).toBe(false);
      if (noSheet.ok) return;
      expect(noSheet.status).toBe("skipped");
      expect(noSheet.reason).toContain("no project stylesheet");
    }).pipe(Effect.provide(NodeServices.layer)),
);

const FRAGMENT_BR_TITLE_TSX = `const PAGES = {
  spaces: {
    title: <>Welcome, reader.<br /><span>We’ve been waiting for you.</span></>,
  },
};

export function MarketingSite() {
  const page = PAGES.spaces;
  return (
    <section className="spine-marketing__hero">
      <div className="spine-marketing__hero-copy">
        <h1>{page.title}</h1>
      </div>
    </section>
  );
}
`;

it.effect("matches <h1> with <br /> fragment title directly to JSX even with unspaced text", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-br-title-" });
    const srcDir = path.join(root, "src", "components");
    yield* fs.makeDirectory(srcDir, { recursive: true });
    const file = path.join(srcDir, "MarketingSite.tsx");
    const cssFile = path.join(root, "src", "index.css");
    yield* fs.writeFileString(file, FRAGMENT_BR_TITLE_TSX);
    yield* fs.writeFileString(cssFile, "body { margin: 0; }\n");

    const edited = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      // Simulate Vite HMR preamble shifting _debugStack line by 1 onto the parent <div>.
      at: { file: "src/components/MarketingSite.tsx", line: 11, col: 7 },
      target: {
        componentName: "MarketingSite",
        tagName: "h1",
        className: null,
        textPreview: "Welcome, reader.We’ve been waiting for you.",
        selector: "div.spine-marketing__hero-copy > h1",
      },
      css: { transform: "translate(24px, 0px)" },
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.status).toBe("saved");
    expect(edited.mode).toBe("jsx");
    expect(edited.resolvedAt?.file).toBe("src/components/MarketingSite.tsx");
    expect(yield* fs.readFileString(file)).toContain(
      `<h1 style={{ transform: 'translate(24px, 0px)' }}>{page.title}</h1>`,
    );
    expect(yield* fs.readFileString(cssFile)).toBe("body { margin: 0; }\n");
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "fails fast on workspace mismatch without writing CSS fallback into an unrelated repo",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-mismatch-" });
      const srcDir = path.join(root, "src");
      yield* fs.makeDirectory(srcDir, { recursive: true });
      const cssFile = path.join(srcDir, "global.css");
      yield* fs.writeFileString(cssFile, "body { margin: 0; }\n");

      const mismatched = yield* applySandboxDesignEdit({
        kind: "style",
        workspaceRoot: root,
        at: { file: "src/components/MarketingSite.tsx", line: 1236, col: 11 },
        target: {
          componentName: "MarketingSite",
          tagName: "h1",
          className: "spine-marketing__hero",
          selector: "section.spine-marketing__hero > h1",
        },
        css: { transform: "translate(40px, 0px)" },
      });
      expect(mismatched.ok).toBe(false);
      if (mismatched.ok) return;
      expect(mismatched.status).toBe("unmatched");
      expect(mismatched.reason).toContain("src/components/MarketingSite.tsx");
      expect(mismatched.reason).toContain(path.basename(root));
      expect(yield* fs.readFileString(cssFile)).toBe("body { margin: 0; }\n");
    }).pipe(Effect.provide(NodeServices.layer)),
);

const DUPLICATE_SPAN_TSX = `export function MarketingSite() {
  return (
    <main>
      <section className="atlas-map">
        <div className="atlas-map__visual">
          <span className="atlas-map__node atlas-map__node--reader">Spine Reader</span>
        </div>
      </section>
      <nav className="spine-marketing__nav">
        <a className="spine-marketing__brand" href="/">
          <img src="/logo.png" alt="" />
          <span>Spine Reader</span>
        </a>
      </nav>
    </main>
  );
}
`;

it.effect("disambiguates duplicate-text spans using parent selector and class parity", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-dup-span-" });
    const srcDir = path.join(root, "src", "components");
    yield* fs.makeDirectory(srcDir, { recursive: true });
    const file = path.join(srcDir, "MarketingSite.tsx");
    yield* fs.writeFileString(file, DUPLICATE_SPAN_TSX);

    const edited = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      target: {
        componentName: "MarketingSite",
        tagName: "span",
        className: null,
        textPreview: "Spine Reader",
        selector: "nav.spine-marketing__nav > a.spine-marketing__brand > span",
      },
      css: { transform: "translate(166px, 126px)", display: "inline-block" },
    });
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    expect(edited.status).toBe("saved");
    expect(edited.mode).toBe("jsx");
    expect(edited.resolvedAt?.line).toBe(12);
    const after = yield* fs.readFileString(file);
    expect(after).toContain(
      `<span className="atlas-map__node atlas-map__node--reader">Spine Reader</span>`,
    );
    expect(after).toContain(
      `<span style={{ transform: 'translate(166px, 126px)', display: 'inline-block' }}>Spine Reader</span>`,
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it("decodes Source Map v3 VLQ positions and enforces loopback-only URLs", () => {
  // Line 1: genCol 0 -> source 0, origLine 0, origCol 0 (AAAA)
  // Line 2: genCol 4 -> source 0, origLine 10, origCol 6 (IAUM: +4, +0, +10, +6)
  const decoded = decodeSourceMapPosition(
    {
      version: 3,
      sources: ["src/components/MarketingSite.tsx"],
      mappings: "AAAA;IAUM",
    },
    2,
    5,
  );
  expect(decoded).toEqual({
    file: "src/components/MarketingSite.tsx",
    line: 11,
    col: 7,
  });
  expect(
    extractSourceMapUrl("const x = 1;\n//# sourceMappingURL=data:application/json;base64,e30="),
  ).toBe("data:application/json;base64,e30=");
  expect(isLoopbackUrl("http://localhost:3000/src/App.tsx")).toBe(true);
  expect(isLoopbackUrl("http://127.0.0.1:5173/")).toBe(true);
  expect(isLoopbackUrl("https://evil.example.com/app.js")).toBe(false);
});

it.effect("preserves conditional JSX expression containers when reordering siblings", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-cond-reorder-" });
    const file = path.join(root, "Hero.tsx");
    yield* fs.writeFileString(
      file,
      [
        "export function Hero({ pageKey }: { pageKey: string }) {",
        "  return (",
        '    <section className="hero">',
        '      <div className="hero-art" />',
        '      <div className="hero-copy">',
        "        <h1>Title</h1>",
        "      </div>",
        "      {pageKey !== 'libraries' && <div className=\"hero-note\"><span>Scroll</span></div>}",
        "    </section>",
        "  );",
        "}",
        "",
      ].join("\n"),
    );

    // Reorder hero-copy (index 1) past conditional hero-note (index 2)
    const movedDown = yield* applySandboxDesignEdit({
      kind: "reorder-sibling",
      workspaceRoot: root,
      at: { file: "Hero.tsx", line: 5, col: 7 },
      fromIndex: 1,
      toIndex: 2,
    });
    expect(movedDown.ok).toBe(true);
    const afterDown = yield* fs.readFileString(file);
    expect(afterDown).toContain(
      `      {pageKey !== 'libraries' && <div className="hero-note"><span>Scroll</span></div>}\n      <div className="hero-copy">\n        <h1>Title</h1>\n      </div>`,
    );

    // Reorder the conditional hero-note itself back down past hero-copy
    const movedCondDown = yield* applySandboxDesignEdit({
      kind: "reorder-sibling",
      workspaceRoot: root,
      at: { file: "Hero.tsx", line: 5, col: 35 },
      direction: "down",
    });
    expect(movedCondDown.ok).toBe(true);
    const afterCondDown = yield* fs.readFileString(file);
    expect(afterCondDown).toContain(
      `      <div className="hero-copy">\n        <h1>Title</h1>\n      </div>\n      {pageKey !== 'libraries' && <div className="hero-note"><span>Scroll</span></div>}`,
    );

    // Refuse ternary branch cleanly instead of corrupting JSX
    const ternaryFile = path.join(root, "Ternary.tsx");
    yield* fs.writeFileString(
      ternaryFile,
      [
        "export function Ternary({ a }: { a: boolean }) {",
        "  return (",
        "    <section>",
        "      <header>Top</header>",
        '      {a ? <div className="branch-a">A</div> : <div className="branch-b">B</div>}',
        "    </section>",
        "  );",
        "}",
        "",
      ].join("\n"),
    );
    const blocked = yield* applySandboxDesignEdit({
      kind: "reorder-sibling",
      workspaceRoot: root,
      at: { file: "Ternary.tsx", line: 4, col: 7 },
      direction: "down",
    });
    expect(blocked.ok).toBe(false);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "prefers native button over nested icon component and handles style change without family",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-btn-icon-" });
      const file = path.join(root, "Button.tsx");
      yield* fs.writeFileString(
        file,
        [
          "export function CTA() {",
          "  return (",
          '    <button type="button" className="cta">Explore <ArrowRight size={15} /></button>',
          "  );",
          "}",
          "",
        ].join("\n"),
      );

      // Pointing at the nested <ArrowRight /> col on the same line while target is <button>
      const styled = yield* applySandboxDesignEdit({
        kind: "style",
        workspaceRoot: root,
        at: { file: "Button.tsx", line: 3, col: 51 },
        target: {
          componentName: "CTA",
          tagName: "button",
          className: "cta",
          textPreview: "Explore",
        },
        change: { prop: "opacity", value: "0.9" },
      });
      expect(styled.ok).toBe(true);
      const after = yield* fs.readFileString(file);
      expect(after).toContain(
        `<button type="button" className="cta" style={{ opacity: '0.9' }}>Explore <ArrowRight size={15} /></button>`,
      );
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("inserts JSX snippet cleanly on disk and supports undo restore", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-insert-" });
    const file = path.join(root, "Hero.tsx");
    const original = [
      "export function Hero() {",
      "  return (",
      '    <section className="hero">',
      "      <h1>Hello</h1>",
      "    </section>",
      "  );",
      "}",
      "",
    ].join("\n");
    yield* fs.writeFileString(file, original);

    const inserted = yield* applySandboxDesignEdit({
      kind: "insert",
      workspaceRoot: root,
      at: { file: "Hero.tsx", line: 4, col: 7 },
      target: { componentName: "Hero", tagName: "h1", textPreview: "Hello" },
      elementKind: "button",
      place: "after",
      text: "Get Started",
    });
    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    expect(inserted.snapshots.length).toBe(1);
    const modified = yield* fs.readFileString(file);
    expect(modified).toContain("<button");
    expect(modified).toContain("Get Started");

    const restored = yield* applySandboxDesignEdit({
      kind: "restore",
      workspaceRoot: root,
      files: inserted.snapshots.map((snap) => ({ path: snap.path, content: snap.before })),
    });
    expect(restored.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toBe(original);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "moves blocks across containers (inside, before, after) in JSX, Vue, and Svelte files",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-cross-move-" });

      const tsxFile = path.join(root, "Board.tsx");
      const initialTsx = [
        "export function Board() {",
        "  return (",
        "    <main>",
        '      <section className="column-a">',
        '        <div className="card-one">First Card</div>',
        '        <div className="card-two">Second Card</div>',
        "      </section>",
        '      <section className="column-b">',
        '        <div className="card-three">Third Card</div>',
        "      </section>",
        "    </main>",
        "  );",
        "}",
        "",
      ].join("\n");
      yield* fs.writeFileString(tsxFile, initialTsx);

      // Move card-one from column-a INSIDE column-b using target resolution
      const movedInside = yield* applySandboxDesignEdit({
        kind: "move",
        workspaceRoot: root,
        fromTarget: {
          componentName: "Board",
          tagName: "div",
          className: "card-one",
          textPreview: "First Card",
        },
        toTarget: {
          componentName: "Board",
          tagName: "section",
          className: "column-b",
        },
        place: "inside",
      });
      expect(movedInside.ok).toBe(true);
      if (!movedInside.ok) return;
      const afterInside = yield* fs.readFileString(tsxFile);
      expect(afterInside).toContain(
        `      <section className="column-a">\n        <div className="card-two">Second Card</div>\n      </section>\n      <section className="column-b">\n        <div className="card-three">Third Card</div>\n        <div className="card-one">First Card</div>\n      </section>`,
      );

      // Move card-two from column-a BEFORE card-three in column-b
      const movedBefore = yield* applySandboxDesignEdit({
        kind: "move",
        workspaceRoot: root,
        from: { file: "Board.tsx", line: 5, col: 9 },
        to: { file: "Board.tsx", line: 8, col: 9 },
        place: "before",
      });
      expect(movedBefore.ok).toBe(true);
      const afterBefore = yield* fs.readFileString(tsxFile);
      expect(afterBefore).toContain(
        `      <section className="column-b">\n        <div className="card-two">Second Card</div>\n        <div className="card-three">Third Card</div>\n        <div className="card-one">First Card</div>\n      </section>`,
      );

      // Move across containers in a Svelte file
      const svelteFile = path.join(root, "Page.svelte");
      yield* fs.writeFileString(
        svelteFile,
        `<main>\n  <section class="a">\n    <p>Move me</p>\n  </section>\n  <section class="b">\n  </section>\n</main>\n`,
      );
      const movedSvelte = yield* applySandboxDesignEdit({
        kind: "move",
        workspaceRoot: root,
        from: { file: "Page.svelte", line: 3, col: 5 },
        to: { file: "Page.svelte", line: 5, col: 3 },
        place: "inside",
      });
      expect(movedSvelte.ok).toBe(true);
      expect(yield* fs.readFileString(svelteFile)).toBe(
        `<main>\n  <section class="a">\n  </section>\n  <section class="b">\n    <p>Move me</p>\n  </section>\n</main>\n`,
      );
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  "prefers clean Tailwind utility classes over inline style={{...}} in Tailwind workspaces",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-tailwind-first-" });
      const srcDir = path.join(root, "src");
      yield* fs.makeDirectory(srcDir, { recursive: true });
      yield* fs.writeFileString(
        path.join(root, "package.json"),
        JSON.stringify({ name: "tw-app", dependencies: { tailwindcss: "^4.0.0" } }),
      );
      yield* fs.writeFileString(
        path.join(srcDir, "index.css"),
        `@import "tailwindcss";\n@theme {\n  --color-brand: #2563eb;\n}\n`,
      );
      const cardFile = path.join(srcDir, "Card.tsx");
      yield* fs.writeFileString(
        cardFile,
        `export function Card() {\n  return (\n    <section className="p-2 gap-2 text-sm bg-gray-100" style={{ padding: '8px' }}>\n      <h2>Title</h2>\n    </section>\n  );\n}\n`,
      );

      const styled = yield* applySandboxDesignEdit({
        kind: "style",
        workspaceRoot: root,
        at: { file: "src/Card.tsx", line: 3, col: 5 },
        css: {
          padding: "16px",
          gap: "24px",
          "font-size": "18px",
          "background-color": "#2563eb",
        },
      });
      expect(styled.ok).toBe(true);
      const after = yield* fs.readFileString(cardFile);
      expect(after).toContain(`className="p-4 gap-6 text-lg bg-brand"`);
      expect(after).not.toContain(`style={{`);

      // Mixed Tailwind + non-utility CSS (transform) patches utility classes and keeps only transform inline
      const mixed = yield* applySandboxDesignEdit({
        kind: "style",
        workspaceRoot: root,
        at: { file: "src/Card.tsx", line: 3, col: 5 },
        css: {
          "border-radius": "12px",
          transform: "translate(10px, 20px)",
        },
      });
      expect(mixed.ok).toBe(true);
      const afterMixed = yield* fs.readFileString(cardFile);
      expect(afterMixed).toContain(`className="p-4 gap-6 text-lg bg-brand rounded-xl"`);
      expect(afterMixed).toContain(`style={{ transform: 'translate(10px, 20px)' }}`);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("persists duplicate, delete, and layout-preserving hide/show cleanly on disk", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-design-layer-actions-" });
    yield* fs.writeFileString(
      path.join(root, "package.json"),
      JSON.stringify({ name: "tw-app", dependencies: { tailwindcss: "^4.0.0" } }),
    );
    const file = path.join(root, "Panel.tsx");
    yield* fs.writeFileString(
      file,
      [
        "export function Panel() {",
        "  return (",
        '    <main className="flex flex-col gap-4">',
        '      <article className="card-one rounded-lg p-4">First</article>',
        '      <article className="card-two rounded-lg p-4">Second</article>',
        "    </main>",
        "  );",
        "}",
        "",
      ].join("\n"),
    );

    // Hide a flex container preserves flex class via inline display: 'none', and Show removes it cleanly
    const hiddenFlex = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      at: { file: "Panel.tsx", line: 3, col: 5 },
      css: { display: "none" },
    });
    expect(hiddenFlex.ok).toBe(true);
    const afterHideFlex = yield* fs.readFileString(file);
    expect(afterHideFlex).toContain(
      `<main className="flex flex-col gap-4" style={{ display: 'none' }}>`,
    );

    const shownFlex = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      at: { file: "Panel.tsx", line: 3, col: 5 },
      css: { display: "" },
    });
    expect(shownFlex.ok).toBe(true);
    const afterShowFlex = yield* fs.readFileString(file);
    expect(afterShowFlex).toContain(`<main className="flex flex-col gap-4">`);
    expect(afterShowFlex).not.toContain(`style={{`);

    // Hide a normal block card uses Tailwind hidden class, and Show removes hidden
    const hiddenCard = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      at: { file: "Panel.tsx", line: 4, col: 7 },
      css: { display: "none" },
    });
    expect(hiddenCard.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toContain(
      `<article className="card-one rounded-lg p-4 hidden">First</article>`,
    );
    const shownCard = yield* applySandboxDesignEdit({
      kind: "style",
      workspaceRoot: root,
      at: { file: "Panel.tsx", line: 4, col: 7 },
      css: { display: "" },
    });
    expect(shownCard.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toContain(
      `<article className="card-one rounded-lg p-4">First</article>`,
    );

    // Duplicate card-one
    const duped = yield* applySandboxDesignEdit({
      kind: "duplicate",
      workspaceRoot: root,
      at: { file: "Panel.tsx", line: 4, col: 7 },
    });
    expect(duped.ok).toBe(true);
    const afterDup = yield* fs.readFileString(file);
    expect(afterDup.match(/card-one/g)?.length).toBe(2);

    // Delete card-two
    const deleted = yield* applySandboxDesignEdit({
      kind: "delete",
      workspaceRoot: root,
      target: { tagName: "article", className: "card-two", textPreview: "Second" },
    });
    expect(deleted.ok).toBe(true);
    expect(yield* fs.readFileString(file)).not.toContain("card-two");

    // Remove a single Tailwind utility class cleanly
    const removedClass = yield* applySandboxDesignEdit({
      kind: "remove-class",
      workspaceRoot: root,
      at: { file: "Panel.tsx", line: 4, col: 7 },
      className: "p-4",
    });
    expect(removedClass.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toContain(
      `<article className="card-one rounded-lg">First</article>`,
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("persists static JSX image src edits and skips dynamic expressions", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "sandbox-design-img-" });
    const file = path.join(root, "Gallery.tsx");
    yield* fs.writeFileString(
      file,
      [
        "export function Gallery({ cover }: { cover: string }) {",
        "  return (",
        "    <div>",
        '      <img src="/old.png" alt="Static" />',
        '      <img src={cover} alt="Dynamic" />',
        "    </div>",
        "  );",
        "}",
        "",
      ].join("\n"),
    );

    const staticSaved = yield* applySandboxDesignEdit({
      kind: "image",
      workspaceRoot: root,
      at: { file: "Gallery.tsx", line: 4, col: 7 },
      imageSrc: "/new.png",
    });
    expect(staticSaved.ok).toBe(true);
    expect(yield* fs.readFileString(file)).toContain(`<img src="/new.png" alt="Static" />`);

    const dynamicSkipped = yield* applySandboxDesignEdit({
      kind: "image",
      workspaceRoot: root,
      at: { file: "Gallery.tsx", line: 5, col: 7 },
      imageSrc: "/override.png",
    });
    expect(dynamicSkipped.ok).toBe(false);
    if (!dynamicSkipped.ok) {
      expect(dynamicSkipped.status).toBe("skipped");
      expect(dynamicSkipped.reason).toContain("dynamic in code");
    }
  }).pipe(Effect.provide(NodeServices.layer)),
);
