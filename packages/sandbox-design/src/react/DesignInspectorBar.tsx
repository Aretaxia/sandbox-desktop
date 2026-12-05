import { useState } from 'react';
import { LiveProp } from '../live-edit/live-fields';
import type { SourceLocation } from '../source-map/readSourceAttr';
import { getRecentVisualEdits, type VisualEditEntry } from './recentVisualEdits';

export interface DesignInspectorBarProps {
  selectedSource: SourceLocation | null;
  selectedLabel?: string | null;
  pickActive?: boolean;
  onPickElement?: () => void;
  onApplyStyle?: (prop: LiveProp, value: string) => void;
  onApplyText?: (nextText: string) => void;
  onReorderSibling?: (direction: 'up' | 'down') => void;
  onClose: () => void;
}

const QUICK_SIZES = ['xs', 'sm', 'base', 'lg', 'xl', '2xl'] as const;
const QUICK_WEIGHTS = ['normal', 'medium', 'semibold', 'bold'] as const;
const QUICK_SPACES = ['0', '2', '4', '6', '8', '12'] as const;

export function DesignInspectorBar({
  selectedSource,
  selectedLabel,
  pickActive,
  onPickElement,
  onApplyStyle,
  onApplyText,
  onReorderSibling,
  onClose,
}: DesignInspectorBarProps) {
  const [textDraft, setTextDraft] = useState('');
  const [fontSize, setFontSize] = useState('base');
  const [fontWeight, setFontWeight] = useState('medium');
  const [padding, setPadding] = useState('4');
  const [gap, setGap] = useState('2');
  const [color, setColor] = useState('foreground');
  const recent: ReadonlyArray<VisualEditEntry> = getRecentVisualEdits();

  return (
    <aside
      data-sandbox-design-bar
      aria-label="Design inspector"
      className="flex w-64 shrink-0 flex-col gap-3 overflow-y-auto border-l border-border/70 bg-background/95 p-3 text-xs"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Design Inspector
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Exit Design mode"
          className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          Back to Code
        </button>
      </div>

      <button
        type="button"
        onClick={onPickElement}
        className={`inline-flex h-7 w-full items-center justify-center rounded-md border px-2 font-medium transition-colors ${
          pickActive
            ? 'border-primary bg-primary text-primary-foreground'
            : 'border-border bg-muted/40 text-foreground hover:bg-muted'
        }`}
      >
        {pickActive ? 'Picking… (Esc)' : 'Select / Annotate Element'}
      </button>

      <div className="rounded-md border border-border/60 bg-muted/20 px-2 py-1.5 font-mono text-[11px] text-muted-foreground">
        {selectedSource
          ? `${selectedSource.file.split('/').pop()}:${selectedSource.line}`
          : selectedLabel || 'No element selected'}
      </div>

      <form
        className="flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (textDraft.trim()) onApplyText?.(textDraft);
        }}
      >
        <span className="text-[11px] text-muted-foreground">Text</span>
        <input
          type="text"
          value={textDraft}
          onChange={(e) => setTextDraft(e.target.value)}
          placeholder="Edit text & press Enter…"
          aria-label="Inline text edit"
          className="h-7 w-full rounded border border-border bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary"
        />
      </form>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          <span>Size</span>
          <select
            aria-label="Font size"
            value={fontSize}
            onChange={(e) => {
              setFontSize(e.target.value);
              onApplyStyle?.(LiveProp.FontSize, e.target.value);
            }}
            className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
          >
            {QUICK_SIZES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          <span>Weight</span>
          <select
            aria-label="Font weight"
            value={fontWeight}
            onChange={(e) => {
              setFontWeight(e.target.value);
              onApplyStyle?.(LiveProp.FontWeight, e.target.value);
            }}
            className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
          >
            {QUICK_WEIGHTS.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          <span>Padding</span>
          <select
            aria-label="Padding"
            value={padding}
            onChange={(e) => {
              setPadding(e.target.value);
              onApplyStyle?.(LiveProp.Padding, e.target.value);
            }}
            className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
          >
            {QUICK_SPACES.map((p) => (
              <option key={p} value={p}>
                p-{p}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
          <span>Gap</span>
          <select
            aria-label="Gap"
            value={gap}
            onChange={(e) => {
              setGap(e.target.value);
              onApplyStyle?.(LiveProp.Gap, e.target.value);
            }}
            className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
          >
            {QUICK_SPACES.map((g) => (
              <option key={g} value={g}>
                gap-{g}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
        <span>Theme Token</span>
        <select
          aria-label="Color token"
          value={color}
          onChange={(e) => {
            setColor(e.target.value);
            onApplyStyle?.(LiveProp.Color, e.target.value);
          }}
          className="h-7 rounded border border-border bg-background px-1.5 text-[11px] text-foreground"
        >
          <option value="foreground">foreground</option>
          <option value="muted-foreground">muted</option>
          <option value="primary">primary</option>
          <option value="destructive">destructive</option>
        </select>
      </label>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">Reorder Sibling</span>
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => onReorderSibling?.('up')}
            title="Move sibling up"
            aria-label="Move sibling up"
            className="h-6 rounded border border-border bg-background px-2 text-[11px] hover:bg-muted"
          >
            ↑
          </button>
          <button
            type="button"
            onClick={() => onReorderSibling?.('down')}
            title="Move sibling down"
            aria-label="Move sibling down"
            className="h-6 rounded border border-border bg-background px-2 text-[11px] hover:bg-muted"
          >
            ↓
          </button>
        </div>
      </div>

      {recent.length > 0 ? (
        <div className="mt-1 flex flex-col gap-1 border-t border-border/60 pt-2">
          <span className="text-[11px] font-medium text-primary">
            Recent Visual Edits ({recent.length})
          </span>
          <ul className="space-y-1 text-[11px] text-muted-foreground">
            {recent.slice(0, 5).map((item) => (
              <li key={item.id} className="truncate font-mono">
                {item.file.split('/').pop()}:{item.line} · {item.summary}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </aside>
  );
}

export default DesignInspectorBar;
