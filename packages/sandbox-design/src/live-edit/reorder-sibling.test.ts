import { describe, expect, it } from "vite-plus/test";
import { insertSnippetAt, reorderSibling, reorderSiblingToIndex } from "./move-node";

const JSX = `export function Card() {
  return (
    <section>
      <h1>Title</h1>
      <p>Body</p>
      <button>Action</button>
    </section>
  );
}
`;

const MAPPED = `export function List({ items }: { items: string[] }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
`;

describe("reorderSibling", () => {
  it("moves the second sibling up before the first sibling", async () => {
    const result = await reorderSibling(
      async () => JSX,
      { file: "src/Card.tsx", line: 5, col: 7 },
      "up",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.change.after).toBe(`export function Card() {
  return (
    <section>
      <p>Body</p>
      <h1>Title</h1>
      <button>Action</button>
    </section>
  );
}
`);
  });

  it("moves the first sibling down after the second sibling", async () => {
    const result = await reorderSibling(
      async () => JSX,
      { file: "src/Card.tsx", line: 4, col: 7 },
      "down",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.change.after).toBe(`export function Card() {
  return (
    <section>
      <p>Body</p>
      <h1>Title</h1>
      <button>Action</button>
    </section>
  );
}
`);
  });

  it("refuses moving the first sibling up or the last sibling down", async () => {
    const firstUp = await reorderSibling(
      async () => JSX,
      { file: "src/Card.tsx", line: 4, col: 7 },
      "up",
    );
    expect(firstUp.ok).toBe(false);
    if (!firstUp.ok) {
      expect(firstUp.reason).toContain("already first");
    }

    const lastDown = await reorderSibling(
      async () => JSX,
      { file: "src/Card.tsx", line: 6, col: 7 },
      "down",
    );
    expect(lastDown.ok).toBe(false);
    if (!lastDown.ok) {
      expect(lastDown.reason).toContain("already last");
    }
  });

  it("refuses reordering elements rendered inside .map()", async () => {
    const result = await reorderSibling(
      async () => MAPPED,
      { file: "src/List.tsx", line: 5, col: 9 },
      "up",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain(".map()");
    }
  });
});

describe("reorderSiblingToIndex", () => {
  it("moves the first sibling to the last position (0 -> 2)", async () => {
    const result = await reorderSiblingToIndex(
      async () => JSX,
      { file: "src/Card.tsx", line: 4, col: 7 },
      2,
      0,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.change.after).toBe(`export function Card() {
  return (
    <section>
      <p>Body</p>
      <button>Action</button>
      <h1>Title</h1>
    </section>
  );
}
`);
  });

  it("moves the last sibling to the first position (2 -> 0)", async () => {
    const result = await reorderSiblingToIndex(
      async () => JSX,
      { file: "src/Card.tsx", line: 6, col: 7 },
      0,
      2,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.change.after).toBe(`export function Card() {
  return (
    <section>
      <button>Action</button>
      <h1>Title</h1>
      <p>Body</p>
    </section>
  );
}
`);
  });

  it("refuses no-op reorder to the same index", async () => {
    const result = await reorderSiblingToIndex(
      async () => JSX,
      { file: "src/Card.tsx", line: 5, col: 7 },
      1,
      1,
    );
    expect(result.ok).toBe(false);
  });

  it("refuses reordering elements inside .map()", async () => {
    const result = await reorderSiblingToIndex(
      async () => MAPPED,
      { file: "src/List.tsx", line: 5, col: 9 },
      0,
      1,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain(".map()");
    }
  });
});

describe("insertSnippetAt", () => {
  it("inserts an indented JSX snippet after a target sibling", async () => {
    const result = await insertSnippetAt(
      async () => JSX,
      { file: "src/Card.tsx", line: 4, col: 7 },
      "<span>Inserted</span>",
      "after",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.change.after).toBe(`export function Card() {
  return (
    <section>
      <h1>Title</h1>
      <span>Inserted</span>
      <p>Body</p>
      <button>Action</button>
    </section>
  );
}
`);
  });

  it("inserts an indented snippet inside a container element", async () => {
    const result = await insertSnippetAt(
      async () => JSX,
      { file: "src/Card.tsx", line: 3, col: 5 },
      "<span>Inside</span>",
      "inside",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.change.after).toContain(
      "      <button>Action</button>\n      <span>Inside</span>\n    </section>",
    );
  });

  it("refuses inserting inside elements rendered by .map()", async () => {
    const result = await insertSnippetAt(
      async () => MAPPED,
      { file: "src/List.tsx", line: 5, col: 9 },
      "<li>New</li>",
      "after",
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain(".map()");
    }
  });
});
