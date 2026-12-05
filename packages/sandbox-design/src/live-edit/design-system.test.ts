import { describe, expect, it } from "vite-plus/test";
import { Kind, Rewrite, planDesign, scanDesign, type Item } from './design-system';
import type { ReadFile } from './files';

const CSS = `@theme {
  --color-brand: #1d3557;
  --radius-card: 12px;
  --font-display: 'Playfair Display';
}

.hero {
  color: var(--color-brand);
  border-radius: 12px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  font-family: Inter, sans-serif;
  padding: 8px 16px;
}
`;

const CARD = `<div class="rounded-[8px] bg-[#ff0000] text-brand p-4 shadow-[0_2px_4px_rgba(0,0,0,0.1)] rounded-card">
  <h1 class="text-xl font-semibold leading-7 font-['Inter']">Title</h1>
  <p class="text-xl font-semibold leading-7 text-[#FF0000]">Lead</p>
</div>
`;

const PAGE = `<section className="bg-[#ff0000] hover:bg-[#ff0000] text-[18px] font-bold">x</section>\n`;

const FILES = [
  { path: 'src/app.css', text: CSS },
  { path: 'src/Card.svelte', text: CARD },
  { path: 'src/Page.tsx', text: PAGE }
];

const items = scanDesign(FILES);
const byId = (id: string) => items.find((i) => i.id === id)!;
const where = (item: Item) => item.uses.map((u) => `${u.file}:${u.line}:${u.col}`);
const placeOf = (file: string, text: string, line: number, needle: string) => `${file}:${line}:${text.split('\n')[line - 1].indexOf(needle) + 1}`;

describe('scanDesign', () => {
  it('counts a colour written in several spellings and files as one item', () => {
    const red = byId('colour:#ff0000');

    expect(red.uses).toHaveLength(4);
    expect(where(red)).toEqual(expect.arrayContaining([placeOf('src/Card.svelte', CARD, 1, 'bg-[#ff0000]'), placeOf('src/Card.svelte', CARD, 3, 'text-[#FF0000]'), placeOf('src/Page.tsx', PAGE, 1, 'bg-[#ff0000]'), placeOf('src/Page.tsx', PAGE, 1, 'hover:bg-[#ff0000]')]));
  });

  it('reads a declared token and counts class and var() uses of it', () => {
    const brand = byId('colour:--color-brand');

    expect(brand.value).toBe('#1d3557');
    expect(brand.token).toMatchObject({ name: '--color-brand', raw: '#1d3557', at: { file: 'src/app.css', line: 2, column: 2 } });
    expect(brand.uses.map((u) => u.rewrite)).toEqual([Rewrite.Token, Rewrite.Token]);
    expect(where(brand)).toEqual(expect.arrayContaining(['src/app.css:8:10']));
  });

  it('lists a token nobody uses with zero places', () => {
    expect(byId('font:--font-display').uses).toEqual([]);
  });

  it('finds raw radii in classes and stylesheets, and the token use of rounded-card', () => {
    expect(byId('radius:8px').uses).toHaveLength(1);
    expect(byId('radius:12px').uses).toHaveLength(1);
    expect(byId('radius:--radius-card').uses).toHaveLength(1);
  });

  it('finds spacing, shadow and the first font family of a declaration', () => {
    expect(byId('spacing:4').uses[0].text).toBe('p-4');
    expect(byId('spacing:8px 16px').uses[0].text).toBe('8px 16px');
    expect(byId('shadow:0 2px 4px rgba(0,0,0,0.1)').uses).toHaveLength(2);
    expect(byId('font:Inter').uses.map((u) => u.text)).toEqual(['Inter', "font-['Inter']"]);
  });

  it('groups size, weight and line height of one element into a text style', () => {
    const style = byId('text-style:xl/semibold/7');

    expect(style.parts).toEqual({ size: 'xl', weight: 'semibold', leading: '7' });
    expect(style.uses.filter((u) => u.part === 'size')).toHaveLength(2);
    expect(byId('text-style:18px/bold/').parts).toEqual({ size: '18px', weight: 'bold', leading: '' });
  });

  it('puts the most used items first inside a kind', () => {
    const colours = items.filter((i) => i.kind === Kind.Colour).map((i) => i.uses.length);

    expect(colours).toEqual([...colours].sort((a, b) => b - a));
  });
});

const read =
  (files: { path: string; text: string }[]): ReadFile =>
  async (path) =>
    files.find((f) => f.path === path)?.text ?? null;

describe('planDesign', () => {
  it('edits a token once, in its definition', async () => {
    const out = await planDesign(read(FILES), items, { id: 'colour:--color-brand', value: '#000000' });

    expect(out).toEqual({ ok: true, changes: [{ path: 'src/app.css', before: CSS, after: CSS.replace('--color-brand: #1d3557;', '--color-brand: #000000;') }] });
  });

  it('replaces a raw colour in every place, across files', async () => {
    const out = await planDesign(read(FILES), items, { id: 'colour:#ff0000', value: '#00ff00' });

    expect(out.ok).toBe(true);
    const changes = out.ok ? out.changes : [];
    expect(changes.map((c) => c.path).sort()).toEqual(['src/Card.svelte', 'src/Page.tsx']);
    expect(changes.find((c) => c.path === 'src/Card.svelte')!.after).toContain('bg-[#00ff00]');
    expect(changes.find((c) => c.path === 'src/Card.svelte')!.after).toContain('text-[#00ff00]');
    expect(changes.find((c) => c.path === 'src/Page.tsx')!.after).toBe('<section className="bg-[#00ff00] hover:bg-[#00ff00] text-[18px] font-bold">x</section>\n');
  });

  it('rewrites a stylesheet value in place and keeps the rest of the declaration', async () => {
    const out = await planDesign(read(FILES), items, { id: 'radius:12px', value: '16px' });

    expect(out.ok && out.changes[0].after).toBe(CSS.replace('border-radius: 12px;', 'border-radius: 16px;'));
  });

  it('changes only the first family of a font stack', async () => {
    const out = await planDesign(read(FILES), items, { id: 'font:Inter', value: 'Geist' });

    expect(out.ok && out.changes.find((c) => c.path === 'src/app.css')!.after).toContain('font-family: Geist, sans-serif;');
    expect(out.ok && out.changes.find((c) => c.path === 'src/Card.svelte')!.after).toContain("font-['Geist']");
  });

  it('changes one part of a text style in all its places', async () => {
    const out = await planDesign(read(FILES), items, { id: 'text-style:xl/semibold/7', parts: { size: '22px' } });

    expect(out.ok && out.changes[0].after).toBe(CARD.replaceAll('text-xl', 'text-[22px]'));
  });

  it('refuses when a file changed after the scan', async () => {
    const moved = FILES.map((f) => (f.path === 'src/Page.tsx' ? { ...f, text: '\n' + f.text } : f));

    expect(await planDesign(read(moved), items, { id: 'colour:#ff0000', value: '#00ff00' })).toEqual({ ok: false, reason: 'src/Page.tsx changed since the scan: reopen the panel' });
  });

  it('refuses an item that is gone and an empty value', async () => {
    expect(await planDesign(read(FILES), items, { id: 'colour:#123456', value: '#000' })).toEqual({ ok: false, reason: 'that style is no longer in the project' });
    expect(await planDesign(read(FILES), items, { id: 'colour:#ff0000', value: ' ' })).toEqual({ ok: false, reason: 'nothing to write: the value is empty' });
  });
});

const THEMED = `@theme {
  --color-brand: #1d3557;
  --text-lead: 1.25rem;
  --spacing: 0.25rem;
  --tracking-wide: 0.05em;
}

.dark {
  --color-brand: #a8dadc;
}
`;

const themed = [{ path: 'src/app.css', text: THEMED }];
const themedItems = scanDesign(themed);
const themedItem = (id: string) => themedItems.find((i) => i.id === id)!;

describe('tokens by theme', () => {
  it('keeps the value a token has in every theme that declares it', () => {
    expect(themedItem('colour:--color-brand').token?.modes).toEqual({
      Light: { raw: '#1d3557', at: { file: 'src/app.css', line: 2, column: 2 } },
      Dark: { raw: '#a8dadc', at: { file: 'src/app.css', line: 9, column: 2 } }
    });
  });

  it('edits the value of the theme asked for, leaving the others', async () => {
    const out = await planDesign(read(themed), themedItems, { id: 'colour:--color-brand', value: '#111111', mode: 'Dark' });

    expect(out.ok && out.changes[0].after).toBe(THEMED.replace('#a8dadc', '#111111'));
  });

  it('edits the base value when the theme asked for does not redeclare the token', async () => {
    const out = await planDesign(read(themed), themedItems, { id: 'size:--text-lead', value: '1.5rem', mode: 'Dark' });

    expect(out.ok && out.changes[0].after).toBe(THEMED.replace('1.25rem', '1.5rem'));
  });
});

describe('token kinds', () => {
  it('lists a font size token as a size', () => {
    expect(themedItem('size:--text-lead').kind).toBe(Kind.Size);
  });

  it('lists a token of no known kind as other, so every token can be edited', () => {
    expect(themedItem('other:--tracking-wide').kind).toBe(Kind.Other);
  });

  it('keeps the spacing token a spacing', () => {
    expect(themedItem('spacing:--spacing').kind).toBe(Kind.Spacing);
  });
});
