import assert from 'node:assert/strict';
import { escapeHtml, TOKEN_PREFIX } from '../src/highlight.mjs';
import { listThemes, deriveChromeTokens, themeTokenStyle } from '../src/theme.mjs';

assert.equal(escapeHtml('<div>&</div>'), '&lt;div&gt;&amp;&lt;/div&gt;');

const themes = listThemes();
assert.equal(themes.length, 14);
assert.ok(themes.some((theme) => theme.name === 'pierre-light-soft' && theme.colorScheme === 'light'));
assert.ok(themes.some((theme) => theme.name === 'pierre-dark-soft' && theme.colorScheme === 'dark'));
assert.ok(themes.some((theme) => theme.name === 'catppuccin-latte' && theme.colorScheme === 'light'));
assert.ok(themes.some((theme) => theme.name === 'catppuccin-mocha' && theme.colorScheme === 'dark'));
assert.ok(!themes.some((theme) => theme.name === 'github-light'));

const lightThemes = themes.filter((theme) => theme.colorScheme === 'light');
assert.deepEqual(lightThemes.slice(0, 5).map((theme) => theme.name), [
  'pierre-light',
  'pierre-light-soft',
  'pierre-light-vibrant',
  'pierre-light-protanopia-deuteranopia',
  'pierre-light-tritanopia',
]);
const otherNames = lightThemes.slice(5).map((theme) => theme.name);
assert.deepEqual(otherNames, [...otherNames].sort((a, b) => a.localeCompare(b)));

const { themes: catalog } = await import('@pierre/theming/themes');
const [light, dark] = await Promise.all([
  catalog.getTheme('pierre-light-soft').load(),
  catalog.getTheme('pierre-dark-soft').load(),
]);
const chrome = deriveChromeTokens(dark);
assert.ok(chrome != null);
assert.equal(typeof chrome.fg, 'string');
assert.match(chrome.fg, /^#/);
assert.match(chrome.border, /color-mix/);
assert.ok(Object.keys(themeTokenStyle(light)).some((key) => key.startsWith(TOKEN_PREFIX)));
