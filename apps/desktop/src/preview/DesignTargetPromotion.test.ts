import { expect, it } from "vite-plus/test";
import { resolveDesignPickTarget } from "./DesignTargetPromotion.ts";

interface FakeEl {
  readonly tagName: string;
  readonly parent: FakeEl | null;
  readonly children: FakeEl[];
  closest: (selector: string) => Element | null;
  contains: (other: Element | null) => boolean;
}

function makeNode(tagName: string, parent: FakeEl | null = null): FakeEl {
  const node: FakeEl = {
    tagName: tagName.toUpperCase(),
    parent,
    children: [],
    closest(selector: string) {
      const tags = new Set(selector.split(",").map((s) => s.trim().toUpperCase()));
      let cur: FakeEl | null = node;
      while (cur) {
        if (tags.has(cur.tagName)) return cur as unknown as Element;
        cur = cur.parent;
      }
      return null;
    },
    contains(other: Element | null) {
      if (!other) return false;
      let cur: FakeEl | null = other as unknown as FakeEl;
      while (cur) {
        if (cur === node) return true;
        cur = cur.parent;
      }
      return false;
    },
  };
  if (parent) parent.children.push(node);
  return node;
}

it("promotes single-click on child elements inside <a> and <button> to the interactive parent", () => {
  const nav = makeNode("nav");
  const brandLink = makeNode("a", nav);
  const logoImg = makeNode("img", brandLink);
  const labelSpan = makeNode("span", brandLink);

  const ctaButton = makeNode("button", nav);
  const arrowSvg = makeNode("svg", ctaButton);
  const arrowPath = makeNode("path", arrowSvg);

  expect(resolveDesignPickTarget(logoImg as unknown as Element)).toBe(brandLink);
  expect(resolveDesignPickTarget(labelSpan as unknown as Element)).toBe(brandLink);
  expect(resolveDesignPickTarget(arrowPath as unknown as Element)).toBe(ctaButton);
  expect(resolveDesignPickTarget(brandLink as unknown as Element)).toBe(brandLink);
});

it("drills down into inner children on double-click and stays drilled in for sibling clicks", () => {
  const brandLink = makeNode("a");
  const logoImg = makeNode("img", brandLink);
  const labelSpan = makeNode("span", brandLink);
  const outsideHeading = makeNode("h1");

  // Double-click drills into the inner span.
  const drilled = resolveDesignPickTarget(labelSpan as unknown as Element, { drillDown: true });
  expect(drilled).toBe(labelSpan);

  // While drilled into a child of brandLink, clicking sibling logoImg stays inside brandLink.
  expect(resolveDesignPickTarget(logoImg as unknown as Element, { currentSelected: drilled })).toBe(
    logoImg,
  );

  // Clicking outside returns to normal promotion behavior.
  expect(
    resolveDesignPickTarget(outsideHeading as unknown as Element, { currentSelected: drilled }),
  ).toBe(outsideHeading);
  expect(
    resolveDesignPickTarget(labelSpan as unknown as Element, {
      currentSelected: outsideHeading as unknown as Element,
    }),
  ).toBe(brandLink);
});

it("does not promote direct interactive controls or non-link elements", () => {
  const section = makeNode("section");
  const heading = makeNode("h1", section);
  const span = makeNode("span", heading);
  const input = makeNode("input", section);

  expect(resolveDesignPickTarget(span as unknown as Element)).toBe(span);
  expect(resolveDesignPickTarget(input as unknown as Element)).toBe(input);
  expect(resolveDesignPickTarget(null)).toBeNull();
});
