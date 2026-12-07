import { expect, it } from "vite-plus/test";
import { extractReactFiberInfo } from "./ReactFiberInfo.ts";

function makeElement(tag: string, attrs?: Record<string, string>): Element {
  const attrMap = new Map(Object.entries(attrs ?? {}));
  return {
    tagName: tag.toUpperCase(),
    className: attrMap.get("class") ?? "",
    getAttribute: (name: string) => attrMap.get(name) ?? null,
  } as unknown as Element;
}

it("extracts componentName and _debugSource from __reactFiber$", () => {
  function MarketingSite() {}
  const el = makeElement("p", { class: "spine-marketing__summary" });
  const ownerFiber = {
    type: MarketingSite,
    _debugSource: {
      fileName: "src/App.tsx",
      lineNumber: 12,
      columnNumber: 5,
    },
    return: null,
  };
  const hostFiber = {
    type: "p",
    _debugSource: {
      fileName: "src/components/MarketingSite.tsx",
      lineNumber: 13,
      columnNumber: 7,
    },
    _debugOwner: ownerFiber,
    return: ownerFiber,
  };
  (el as unknown as Record<string, unknown>).__reactFiber$test123 = hostFiber;

  expect(extractReactFiberInfo(el)).toEqual({
    componentName: "MarketingSite",
    source: {
      file: "src/components/MarketingSite.tsx",
      line: 13,
      col: 7,
    },
  });
});

it("prefers wrapper component callsite _debugSource when wrapper shares className", () => {
  function MarketingImage() {}
  const el = makeElement("img", { class: "reader-feature__reads", alt: "Reads" });
  const wrapperFiber = {
    type: MarketingImage,
    memoizedProps: { className: "reader-feature__reads" },
    _debugSource: {
      fileName: "src/components/MarketingSite.tsx",
      lineNumber: 42,
      columnNumber: 9,
    },
    return: null,
  };
  const hostFiber = {
    type: "img",
    _debugSource: {
      fileName: "src/components/MarketingImage.tsx",
      lineNumber: 4,
      columnNumber: 10,
    },
    _debugOwner: wrapperFiber,
    return: wrapperFiber,
  };
  (el as unknown as Record<string, unknown>).__reactFiber$wrap = hostFiber;

  expect(extractReactFiberInfo(el)).toEqual({
    componentName: "MarketingImage",
    source: {
      file: "src/components/MarketingSite.tsx",
      line: 42,
      col: 9,
    },
  });
});

it("skips internal/anonymous wrappers and unwraps memo/forwardRef and __reactInternalInstance$", () => {
  function Button() {}
  const forwardRefType = {
    $$typeof: Symbol.for("react.forward_ref"),
    render: Button,
  };
  const memoType = {
    $$typeof: Symbol.for("react.memo"),
    type: forwardRefType,
  };
  function _InternalWrapper() {}
  function ThemeProvider() {}
  const anon = () => null;
  Object.defineProperty(anon, "name", { value: "" });

  const el = makeElement("button", { class: "cta" });
  const buttonFiber = {
    type: memoType,
    _debugSource: {
      fileName: "src/components/Hero.tsx",
      lineNumber: 20,
      columnNumber: 3,
    },
    return: null,
  };
  const providerFiber = { type: ThemeProvider, return: buttonFiber };
  const internalFiber = { type: _InternalWrapper, return: providerFiber };
  const anonFiber = { type: anon, return: internalFiber };
  const hostFiber = { type: "button", return: anonFiber };
  (el as unknown as Record<string, unknown>).__reactInternalInstance$legacy = hostFiber;

  expect(extractReactFiberInfo(el)).toEqual({
    componentName: "Button",
    source: {
      file: "src/components/Hero.tsx",
      line: 20,
      col: 3,
    },
  });
});

it("safely returns nulls on non-React elements and production fibers without _debugSource", () => {
  const plainEl = makeElement("div", { class: "plain" });
  expect(extractReactFiberInfo(plainEl)).toEqual({
    componentName: null,
    source: null,
  });

  function Card() {}
  const prodEl = makeElement("section", { class: "card" });
  const cardFiber = { type: Card, return: null };
  const hostFiber = { type: "section", return: cardFiber };
  (prodEl as unknown as Record<string, unknown>).__reactFiber$prod = hostFiber;

  expect(extractReactFiberInfo(prodEl)).toEqual({
    componentName: "Card",
    source: null,
  });

  const attrEl = makeElement("span", { "data-feega-src": "src/App.tsx:9:4" });
  expect(extractReactFiberInfo(attrEl)).toEqual({
    componentName: null,
    source: { file: "src/App.tsx", line: 9, col: 4 },
  });
});

it("falls back to React 19 _debugStack when _debugSource is absent", () => {
  function MarketingSite() {}
  const el = makeElement("h1", {});
  const ownerFiber = { type: MarketingSite, return: null };
  const hostFiber = {
    type: "h1",
    _debugSource: undefined,
    _debugStack: {
      stack: [
        "Error: react-stack-top-frame",
        "    at exports.jsxDEV (http://localhost:3000/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1234:250:30)",
        "    at MarketingSite (http://localhost:3000/src/components/MarketingSite.tsx?t=999:1236:11)",
        "    at App (http://localhost:3000/src/App.tsx:42:5)",
      ].join("\n"),
    },
    _debugOwner: ownerFiber,
    return: ownerFiber,
  };
  (el as unknown as Record<string, unknown>).__reactFiber$r19 = hostFiber;

  expect(extractReactFiberInfo(el)).toEqual({
    componentName: "MarketingSite",
    source: {
      file: "src/components/MarketingSite.tsx",
      line: 1236,
      col: 11,
    },
  });
});
