// WCAG 2.1 contrast checks for the design tokens (AA: 4.5:1 text, 3:1 UI component boundaries).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../public/assets/css/tokens.css', import.meta.url), 'utf8');
const rootBlock = css.slice(css.indexOf(':root'), css.indexOf('[data-portal'));
const tokens = Object.fromEntries([...rootBlock.matchAll(/(--c-[a-z-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1].slice(4), m[2]]));

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('brand colours are exactly as specified', () => {
  assert.equal(tokens.primary.toLowerCase(), '#013328');
  assert.equal(tokens['on-primary'].toLowerCase(), '#ffffff');
  assert.equal(tokens.surface.toLowerCase(), '#ffffff');
});

const TEXT_PAIRS = [
  ['text', 'surface'], ['text', 'bg'], ['text', 'surface-alt'], ['text', 'primary-subtle'],
  ['text-muted', 'surface'], ['text-muted', 'bg'], ['text-muted', 'surface-alt'],
  ['text-subtle', 'surface'], ['text-subtle', 'bg'],
  ['primary', 'surface'], ['primary', 'bg'], ['primary', 'primary-subtle'],
  ['on-primary', 'primary'], ['on-primary', 'primary-hover'], ['on-primary', 'primary-active'], ['nav-text', 'primary'],
  ['success', 'success-bg'], ['warning', 'warning-bg'], ['error', 'error-bg'], ['info', 'info-bg'],
  ['success', 'surface'], ['warning', 'surface'], ['error', 'surface'], ['info', 'surface'],
  ['text', 'success-bg'], ['text', 'warning-bg'], ['text', 'error-bg'], ['text', 'info-bg'],
  ['disabled-text', 'disabled-bg'],
];

for (const [fg, bg] of TEXT_PAIRS) {
  test(`text contrast ${fg} on ${bg} ≥ 4.5:1`, () => {
    assert.ok(tokens[fg] && tokens[bg], `tokens ${fg}/${bg} exist`);
    const ratio = contrast(tokens[fg], tokens[bg]);
    assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`);
  });
}

test('form control borders meet 3:1 against the page and surfaces', () => {
  for (const bg of ['surface', 'bg', 'surface-alt']) {
    const ratio = contrast(tokens['border-strong'], tokens[bg]);
    assert.ok(ratio >= 3, `border-strong on ${bg}: ${ratio.toFixed(2)}:1`);
  }
});

test('danger button text (white on error) ≥ 4.5:1', () => {
  assert.ok(contrast('#ffffff', tokens.error) >= 4.5);
});
