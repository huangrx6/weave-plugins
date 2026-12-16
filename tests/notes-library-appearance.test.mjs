import assert from 'node:assert/strict';
import test from 'node:test';
import appearance from '../packages/notes-library/extension/appearance.json' with { type: 'json' };

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const c = parseInt(pair, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

test('notes themes retain saved selections and keep reading and navigation text legible', () => {
  const ids = new Set(appearance.themes.map(theme => theme.id));
  for (const id of [appearance.defaultTheme, ...Object.values(appearance.legacyThemes)]) {
    assert.ok(ids.has(id), 'Missing theme ' + id);
  }
  for (const theme of appearance.themes.filter(item => item.scheme)) {
    function check(foreground, background, minimum = 4.5) {
      const a = luminance(foreground);
      const b = luminance(background);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      assert.ok(ratio >= minimum, `${theme.title} ${foreground} on ${background} contrast ${ratio.toFixed(2)}`);
    }
    check(theme.text, theme.bg, 7);
    check(theme.heading, theme.bg, 7);
    check(theme.text, theme.quoteBg);
    check(theme.inlineFg, theme.code);
    check(theme.accent, theme.bg);
    check('#ffffff', theme.action);
    for (const bg of [theme.bg, theme.surface, theme.floating]) check(theme.muted, bg);
  }
});
