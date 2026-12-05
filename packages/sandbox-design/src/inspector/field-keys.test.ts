// @vitest-environment jsdom
import { describe, expect, it } from "vite-plus/test";
import { fieldKeys } from './field-keys';

function typedInto(value: string) {
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  fieldKeys(input);
  input.value = value;

  return input;
}

const press = (input: HTMLInputElement, key: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

describe('a field after Enter', () => {
  it('keeps focus so the next digits are typed into it', () => {
    const input = typedInto('24');

    press(input, 'Enter');

    expect(document.activeElement).toBe(input);
  });

  it('commits the value as a change', () => {
    const input = typedInto('24');
    let changed = 0;
    input.addEventListener('change', () => changed++);

    press(input, 'Enter');

    expect(changed).toBe(1);
  });

  it('selects the value for the next one', () => {
    const input = typedInto('24');

    press(input, 'Enter');

    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(2);
  });

  it('leaves the field on Escape', () => {
    const input = typedInto('24');

    press(input, 'Escape');

    expect(document.activeElement).not.toBe(input);
  });
});
