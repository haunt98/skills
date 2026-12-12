import assert from 'node:assert/strict';
import {
  initHighlighter, langForPath, tokenizeCode, tokenizeHunk, renderTokens, escapeHtml, TOKEN_PREFIX,
} from '../src/highlight.mjs';
import { listThemes, deriveChromeTokens, themeTokenStyle } from '../src/theme.mjs';

await initHighlighter();

assert.equal(langForPath('options.go'), 'go');
assert.equal(langForPath('scripts/setup.lua'), 'lua');
assert.equal(langForPath('scripts/run.sh'), 'shellscript');
assert.equal(langForPath('main.py'), 'python');
assert.equal(langForPath('src/main.js'), null);
assert.equal(langForPath('src/app.tsx'), null);
assert.equal(langForPath('README.md'), null);
assert.equal(langForPath('LICENSE'), null);

const hunk = {
  lines: [
    { type: 'ctx', text: 'func ParseURL(redisURL string) (*Options, error) {' },
    { type: 'add', text: '\tu, err := parseURL(redisURL)' },
    { type: 'ctx', text: '\t// A comment' },
    { type: 'del', text: '\treturn nil, err' },
  ],
};
tokenizeHunk(hunk, 'go');

const scopes = hunk.lines.flatMap((line) => (line.tokens ?? []).map((token) => token.color));
assert.ok(scopes.some((scope) => scope === `var(${TOKEN_PREFIX}keyword-declaration)`));
assert.ok(scopes.some((scope) => scope === `var(${TOKEN_PREFIX}function-definition)`));
assert.ok(scopes.some((scope) => scope === `var(${TOKEN_PREFIX}type-builtin)`));
assert.ok(scopes.some((scope) => scope === `var(${TOKEN_PREFIX}comment)`));

const html = hunk.lines.map((line) => renderTokens(line.tokens)).join('');
assert.match(html, /style="color:var\(--diffs-token-/);
assert.ok(!html.includes('<script'));

for (const [path, lang, code] of [
  ['mod.lua', 'lua', 'local function greet(name)\n  print(name)\nend'],
  ['run.sh', 'shellscript', '#!/bin/sh\necho "hello"'],
  ['main.py', 'python', 'def greet(name):\n    print(name)'],
]) {
  assert.equal(langForPath(path), lang);
  const tokens = tokenizeCode(code, lang);
  assert.ok(tokens != null);
  assert.ok(tokens.flat().some((token) => token.color?.startsWith('var(--diffs-token-')));
}

assert.equal(renderTokens(null, 'hello <world>'), 'hello &lt;world&gt;');
assert.equal(escapeHtml('<div>&</div>'), '&lt;div&gt;&amp;&lt;/div&gt;');

const themes = listThemes();
assert.equal(themes.length, 75);
assert.ok(themes.some((theme) => theme.name === 'pierre-light-soft' && theme.colorScheme === 'light'));
assert.ok(themes.some((theme) => theme.name === 'pierre-dark-soft' && theme.colorScheme === 'dark'));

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

