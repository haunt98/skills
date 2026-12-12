import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8')
  .replace('</head>', `<style>${fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8')}</style></head>`);
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  url: 'http://127.0.0.1:2803/',
});
const { window } = dom;
for (const name of ['TransformStream', 'ReadableStream', 'WritableStream', 'TextEncoder', 'TextDecoder', 'WebAssembly', 'Uint8Array', 'DataView', 'ArrayBuffer', 'atob']) {
  if (globalThis[name] != null) window[name] = globalThis[name];
}
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
window.fetch = async (url) => ({
  ok: true,
  status: 200,
  json: async () => String(url).includes('/api/repo')
    ? { ok: true, name: 'demo', branch: 'main', head: 'abc1234', path: '/tmp/demo' }
    : {
      ok: true,
      branches: [{ name: 'main', hash: '5c153af' }],
      tags: [{ name: 'v1.0.0', hash: '7fe460e' }],
      commits: [{ hash: '5c153af', date: '2026-12-12', subject: 'second' }],
    },
});

window.eval(app);
const document = window.document;
document.getElementById('repo-input').value = '/tmp/demo';
document.getElementById('repo-input').dispatchEvent(new window.Event('input'));
await new Promise((resolve) => setTimeout(resolve, 600));
document.getElementById('base-input').dispatchEvent(new window.Event('focus'));
await new Promise((resolve) => setTimeout(resolve, 50));

const menu = document.querySelector('[data-combo="base"] .combo-menu');
const values = [...menu.querySelectorAll('.combo-value')].map((el) => el.textContent);
assert.deepEqual(values.slice(0, 2), ['main', 'v1.0.0']);
const valueColor = window.getComputedStyle(menu.querySelector('.combo-value')).color;
assert.notEqual(valueColor, 'rgba(0, 0, 0, 0)');
assert.ok(Math.max(...valueColor.match(/\d+/g).map(Number)) > 120, `accent too dim: ${valueColor}`);

const primaryColor = window.getComputedStyle(document.querySelector('.primary-button')).backgroundColor;
assert.ok(Math.max(...primaryColor.match(/\d+/g).map(Number)) > 120, `button too dim: ${primaryColor}`);

const rootStyle = window.getComputedStyle(document.documentElement);
const foreground = rootStyle.getPropertyValue('--diffs-token-foreground');
const colors = [...foreground.matchAll(/#[0-9a-f]{6}/gi)].map((match) => match[0]);
assert.equal(colors.length, 2);
assert.notEqual(colors[0], colors[1], 'light and dark token colors must differ');

dom.window.close();
