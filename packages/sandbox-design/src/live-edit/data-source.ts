import type { LiveAt } from './class-patch';
import type { ReadFile } from './files';

const FIRST_NAME = /^\{\s*(?:[#:@][a-z]+\s+)?([A-Za-z_$][\w$]*)/;
export const MODULE_EXTENSIONS = ['', '.ts', '.js', '.svelte.ts', '.svelte.js', '/index.ts', '/index.js'];

const CONSTANT_NAME = /^\{\{?\s*([A-Za-z_$][\w$]*)\s*\}?\}$/;
const MEMBER_NAME = /^\{\{?\s*([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\s*\}?\}$/;
const objectDeclaration = (name: string) => new RegExp(`\\b(?:const|let|var)\\s+${name}\\s*(?::[^=]+)?=\\s*\\{`);
const entryLiteral = (key: string) => new RegExp(`(?:^|[,{\\s])${key}\\s*:\\s*(['"\`])((?:\\\\.|(?!\\1)[^\\\\])*)\\1`);
const literalDeclaration = (name: string) => new RegExp(`\\b(?:const|let|var)\\s+${name}\\s*(?::[^=]+)?=\\s*(['"\`])((?:\\\\.|(?!\\1)[^\\\\])*)\\1\\s*(?:as const)?\\s*[;\\n]`);

const declaration = (name: string) => new RegExp(`\\b(?:const|let|var|function)\\s+(${name})\\b`);
const importOf = (name: string) => new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"](\\.{1,2}/[^'"]+)['"]`);

export const dirOf = (file: string) => file.slice(0, file.lastIndexOf('/') + 1);
const nameOf = (file: string) => file.slice(file.lastIndexOf('/') + 1);

export function joined(dir: string, relative: string): string {
  const parts = dir.split('/').filter(Boolean);
  for (const piece of relative.split('/')) {
    if (piece === '..') {
      parts.pop();
      continue;
    }
    if (piece !== '.') {
      parts.push(piece);
    }
  }
  return parts.join('/');
}

export function declaredIn(text: string, file: string, name: string): LiveAt | null {
  const found = declaration(name).exec(text);
  if (!found) {
    return null;
  }
  const offset = found.index + found[0].length - name.length;
  const lines = text.slice(0, offset).split('\n');
  return { file, line: lines.length, col: lines[lines.length - 1].length + 1 };
}

async function importedFrom(read: ReadFile, file: string, text: string, name: string): Promise<LiveAt | null> {
  const from = text.match(importOf(name));
  if (!from) {
    return null;
  }
  const base = joined(dirOf(file), from[1]);
  for (const extension of MODULE_EXTENSIONS) {
    const target = base + extension;
    const body = await read(target);
    if (body !== null) {
      return declaredIn(body, target, name);
    }
  }
  return null;
}

export type DataSource = { name: string; at: LiveAt };

export async function dataSource(read: ReadFile, file: string, text: string, expression: string): Promise<DataSource | null> {
  const name = expression.match(FIRST_NAME)?.[1];
  if (!name) {
    return null;
  }
  const at = declaredIn(text, file, name) ?? (await importedFrom(read, file, text, name));
  return at ? { name, at } : null;
}

export const dataReason = (data: DataSource) => `This text comes from data: \`${data.name}\` (${nameOf(data.at.file)}:${data.at.line}).`;

export type StringLiteral = { path: string; text: string; start: number; end: number; quote: string; value: string };

function literalIn(text: string, path: string, name: string): StringLiteral | null {
  const found = literalDeclaration(name).exec(text);
  if (!found || (found[1] === '`' && found[2].includes('${'))) {
    return null;
  }
  const start = found.index + found[0].indexOf(found[1]) + 1;
  return { path, text, start, end: start + found[2].length, quote: found[1], value: found[2] };
}

function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    depth += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0;
    if (depth === 0) {
      return i;
    }
  }
  return -1;
}

function entryIn(text: string, path: string, name: string, key: string): StringLiteral | null {
  const head = objectDeclaration(name).exec(text);
  if (!head) {
    return null;
  }
  const open = head.index + head[0].length - 1;
  const body = text.slice(open, closing(text, open) + 1);
  const found = entryLiteral(key).exec(body);
  if (!found || (found[1] === '`' && found[2].includes('${'))) {
    return null;
  }
  const start = open + found.index + found[0].lastIndexOf(found[1], found[0].length - found[2].length - 2) + 1;
  return { path, text, start, end: start + found[2].length, quote: found[1], value: found[2] };
}

async function resolved<T>(read: ReadFile, file: string, text: string, name: string, find: (body: string, path: string) => T | null): Promise<T | null> {
  const own = find(text, file);
  if (own) {
    return own;
  }
  const from = text.match(importOf(name));
  if (!from) {
    return null;
  }
  const base = joined(dirOf(file), from[1]!);
  for (const extension of MODULE_EXTENSIONS) {
    const body = await read(base + extension);
    if (body !== null) {
      return find(body, base + extension);
    }
  }
  return null;
}

export async function stringLiteral(read: ReadFile, file: string, text: string, expression: string): Promise<StringLiteral | null> {
  const member = expression.match(MEMBER_NAME);
  if (member && !member[1]!.includes('$')) {
    return resolved(read, file, text, member[1]!, (body, path) => entryIn(body, path, member[1]!, member[2]!));
  }
  const name = expression.match(CONSTANT_NAME)?.[1];
  if (!name || name.includes('$')) {
    return null;
  }
  const own = literalIn(text, file, name);
  if (own) {
    return own;
  }
  const from = text.match(importOf(name));
  if (!from) {
    return null;
  }
  const base = joined(dirOf(file), from[1]!);
  for (const extension of MODULE_EXTENSIONS) {
    const body = await read(base + extension);
    if (body !== null) {
      return literalIn(body, base + extension, name);
    }
  }
  return null;
}
