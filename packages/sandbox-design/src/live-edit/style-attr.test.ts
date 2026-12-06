import { describe, expect, it } from "vite-plus/test";
import { styleAttr } from "./style-attr";

const FILE = "src/Card.svelte";
const at = (line: number) => ({ file: FILE, line, col: 3 });
const readOf = (text: string) => async () => text;
const SOURCE = `<div>
  <h1 class="title">Hi</h1>
  <p style="color: red; margin: 0">Text</p>
  <span style={dynamic}>x</span>
</div>
`;

const changed = (after: string) => after.split("\n").filter((l, i) => l !== SOURCE.split("\n")[i]);

describe("styleAttr", () => {
  it("adds a style attribute with the declarations", async () => {
    const out = await styleAttr(readOf(SOURCE), at(2), { "font-weight": "700" });

    expect(out.ok && changed(out.change.after)).toEqual([
      '  <h1 class="title" style="font-weight: 700">Hi</h1>',
    ]);
  });

  it("replaces the same property and keeps the others", async () => {
    const out = await styleAttr(readOf(SOURCE), at(3), { color: "#0078d4", "font-size": "20px" });

    expect(out.ok && changed(out.change.after)).toEqual([
      '  <p style="color: #0078d4; margin: 0; font-size: 20px">Text</p>',
    ]);
  });

  it("refuses a style that is an expression", async () => {
    const out = await styleAttr(readOf(SOURCE), at(4), { color: "red" });

    expect(out.ok).toBe(false);
  });

  it("in JSX writes a style object", async () => {
    const out = await styleAttr(
      readOf('<h1 className="t">Hi</h1>\n'),
      { file: "src/A.tsx", line: 1, col: 1 },
      { "font-weight": "700", "padding-top": "8px" },
    );

    expect(out.ok && out.change.after).toBe(
      `<h1 className="t" style={{ fontWeight: '700', paddingTop: '8px' }}>Hi</h1>\n`,
    );
  });

  it("an empty value removes the declaration, and the attribute when nothing is left", async () => {
    const once = await styleAttr(readOf(SOURCE), at(3), { color: "" });
    const twice = await styleAttr(readOf(once.ok ? once.change.after : ""), at(3), { margin: "" });

    expect(once.ok && once.change.after).toContain('<p style="margin: 0">Text</p>');
    expect(twice.ok && twice.change.after).toContain("<p>Text</p>");
  });

  it("in JSX preserves comma-containing CSS values like translate(28px, 0px)", async () => {
    const jsx = `<p style={{ fontWeight: '700', transform: 'translate(28px, 0px)' }}>Hi</p>\n`;
    const out = await styleAttr(
      readOf(jsx),
      { file: "src/A.tsx", line: 1, col: 1 },
      { opacity: "0.9", color: "#ffdd77" },
    );

    expect(out.ok).toBe(true);
    expect(out.ok && out.change.after).toBe(
      `<p style={{ fontWeight: '700', transform: 'translate(28px, 0px)', opacity: '0.9', color: '#ffdd77' }}>Hi</p>\n`,
    );
  });

  it("in JSX handles numeric style values and double-quoted custom properties with commas", async () => {
    const jsx = `<p style={{ opacity: 0.8, "--accent": "rgb(1, 2, 3)" }}>Hi</p>\n`;
    const out = await styleAttr(
      readOf(jsx),
      { file: "src/A.tsx", line: 1, col: 1 },
      { color: "#ffdd77" },
    );

    expect(out.ok).toBe(true);
    expect(out.ok && out.change.after).toBe(
      `<p style={{ opacity: '0.8', '--accent': 'rgb(1, 2, 3)', color: '#ffdd77' }}>Hi</p>\n`,
    );
  });
});
