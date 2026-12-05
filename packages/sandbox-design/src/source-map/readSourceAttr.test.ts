import { describe, expect, it } from 'vite-plus/test';
import { parseFeegaSourceAttr, resolveElementSource } from './readSourceAttr';

describe('readSourceAttr', () => {
  it('parses data-feega-src file:line:col', () => {
    expect(parseFeegaSourceAttr('src/components/Hero.tsx:42:7')).toEqual({
      file: 'src/components/Hero.tsx',
      line: 42,
      col: 7,
    });
  });

  it('handles Windows paths with drive letters', () => {
    expect(parseFeegaSourceAttr('C:\\app\\Page.tsx:10:3')).toEqual({
      file: 'C:\\app\\Page.tsx',
      line: 10,
      col: 3,
    });
  });

  it('falls back to react-grab stack frames when data-feega-src is absent', () => {
    expect(
      resolveElementSource(null, { fileName: 'src/App.tsx', lineNumber: 12, columnNumber: null }),
    ).toEqual({
      file: 'src/App.tsx',
      line: 12,
      col: 1,
    });
  });
});
