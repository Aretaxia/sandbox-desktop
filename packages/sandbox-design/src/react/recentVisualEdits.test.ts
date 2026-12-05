import { beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  clearRecentVisualEdits,
  formatRecentVisualEditsContext,
  getRecentVisualEdits,
  recordVisualEdit,
} from './recentVisualEdits';

describe('recentVisualEdits', () => {
  beforeEach(() => {
    clearRecentVisualEdits();
  });

  it('records edits up to max 10 and formats prompt context', () => {
    for (let i = 1; i <= 12; i++) {
      recordVisualEdit({ file: 'src/Card.tsx', line: i, summary: `change ${i}` });
    }
    expect(getRecentVisualEdits()).toHaveLength(10);
    const formatted = formatRecentVisualEditsContext();
    expect(formatted).toContain('Recent Visual Edits:');
    expect(formatted).toContain('`src/Card.tsx:12`: change 12');
    expect(formatted).not.toContain('`src/Card.tsx:1`:');
  });
});
