import { describe, expect, it } from "vite-plus/test";
import { moveAcross } from "./move-into";
import { Place } from "./move-node";
import { StructureOp, structure } from "./structure";

const BOXES = `<main>
  <section class="hero">
    <h1>Title</h1>
    <p class="lead">Lead</p>
  </section>
  <section class="rest">
  </section>
</main>
`;

const BOXES_JSX = `export default function Page() {
  return (
    <main>
      <div className="a">
        <p className="lead">Lead</p>
      </div>
      <div className="b"><span>x</span></div>
    </main>
  );
}
`;

const SCOPED = `<div class="card">
  <p class="lead">Lead</p>
</div>
<div class="other"></div>

<style>
  .card > .lead {
    color: red;
  }
</style>
`;

const at = (file: string, line: number, col: number) => ({ file, line, col });
const into = (text: string, file: string, from: [number, number], to: [number, number]) =>
  structure(async () => text, {
    op: StructureOp.MoveInto,
    at: at(file, ...from),
    to: at(file, ...to),
  });

describe("moveInto", () => {
  it("moves an element into another container, keeping its classes and indentation", async () => {
    const out = await into(BOXES, "a.svelte", [4, 5], [6, 3]);

    expect(out.ok && out.changes[0].after).toBe(`<main>
  <section class="hero">
    <h1>Title</h1>
  </section>
  <section class="rest">
    <p class="lead">Lead</p>
  </section>
</main>
`);
  });

  it("moves a JSX element into an inline container", async () => {
    const out = await into(BOXES_JSX, "page.tsx", [5, 9], [7, 7]);

    expect(out.ok && out.changes[0].after).toContain(
      '<div className="b"><span>x</span>\n        <p className="lead">Lead</p>\n      </div>',
    );
  });

  it("refuses to move an element into itself", async () => {
    const out = await into(BOXES, "a.svelte", [2, 3], [3, 5]);

    expect(out.ok).toBe(false);
  });

  it("warns when a rule is scoped to the old parent", async () => {
    const out = await into(SCOPED, "a.svelte", [2, 3], [4, 1]);

    expect(out.ok && out.note).toMatch(/\.card/);
  });

  it("does not warn when no rule names the old parent", async () => {
    const out = await into(BOXES, "a.svelte", [4, 5], [6, 3]);

    expect(out.ok && out.note).toBeUndefined();
  });
});

describe("moveAcross", () => {
  it("moves a block out of one container before/after a child in another container with clean indentation", async () => {
    const tsx = `export function Board() {
  return (
    <main>
      <section className="col-a">
        <article>Card 1</article>
        <article>Card 2</article>
      </section>
      <section className="col-b">
        <article>Card 3</article>
      </section>
    </main>
  );
}
`;
    const beforeOut = await moveAcross(
      async () => tsx,
      at("Board.tsx", 5, 9),
      at("Board.tsx", 9, 9),
      Place.Before,
    );
    expect(beforeOut.ok && beforeOut.changes[0]?.after).toBe(`export function Board() {
  return (
    <main>
      <section className="col-a">
        <article>Card 2</article>
      </section>
      <section className="col-b">
        <article>Card 1</article>
        <article>Card 3</article>
      </section>
    </main>
  );
}
`);

    const afterOut = await moveAcross(
      async () => tsx,
      at("Board.tsx", 5, 9),
      at("Board.tsx", 9, 9),
      Place.After,
    );
    expect(afterOut.ok && afterOut.changes[0]?.after).toBe(`export function Board() {
  return (
    <main>
      <section className="col-a">
        <article>Card 2</article>
      </section>
      <section className="col-b">
        <article>Card 3</article>
        <article>Card 1</article>
      </section>
    </main>
  );
}
`);
  });

  it("moves elements across containers in Vue SFCs", async () => {
    const vue = `<script setup>
const ok = true;
</script>

<template>
  <main>
    <div class="left">
      <p>Hello</p>
    </div>
    <div class="right">
      <span>Existing</span>
    </div>
  </main>
</template>
`;
    const out = await moveAcross(
      async () => vue,
      at("App.vue", 8, 7),
      at("App.vue", 10, 5),
      Place.Inside,
    );
    expect(out.ok && out.changes[0]?.after).toContain(
      `    <div class="left">\n    </div>\n    <div class="right">\n      <span>Existing</span>\n      <p>Hello</p>\n    </div>`,
    );
  });

  it("refuses to move a container relative to its own descendant", async () => {
    const out = await moveAcross(
      async () => BOXES,
      at("a.svelte", 2, 3),
      at("a.svelte", 3, 5),
      Place.Before,
    );
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toBe("an element cannot move relative to itself");
    }
  });

  it("explains repeated component or same-element drops clearly", async () => {
    const out = await moveAcross(
      async () => BOXES,
      at("a.svelte", 3, 5),
      at("a.svelte", 3, 5),
      Place.Before,
    );
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.reason).toContain("Repeated component or same element");
    }
  });
});
