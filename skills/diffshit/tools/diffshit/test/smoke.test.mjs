import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'public/view.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const highlightsWasm = fs.readFileSync(path.join(root, 'public', 'highlights.wasm'));

const patch = [
  'diff --git a/options.go b/options.go',
  '--- a/options.go',
  '+++ b/options.go',
  '@@ -1,3 +1,6 @@',
  ' package options',
  ' ',
  '-func ParseURL(s string) error { return nil }',
  '+func ParseURL(s string) error { // note',
  '+\treturn nil',
  '+}',
  `+${'x'.repeat(3000)}`,
  '',
].join('\n');

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  url: 'http://127.0.0.1:2803/view?repo=/tmp/demo&range=HEAD~1...HEAD&mode=diff',
});
const { window } = dom;
for (const name of ['TransformStream', 'ReadableStream', 'WritableStream', 'TextEncoder', 'TextDecoder', 'WebAssembly', 'Uint8Array', 'DataView', 'ArrayBuffer', 'atob']) {
  if (globalThis[name] != null) window[name] = globalThis[name];
}
window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
window.HTMLElement.prototype.getBoundingClientRect = function () {
  return { x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 600, width: 800, height: 600, toJSON() {} };
};
let currentPatch = patch;
window.fetch = async (url) => {
  if (String(url).includes('/highlights.wasm')) {
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => highlightsWasm.buffer.slice(
        highlightsWasm.byteOffset,
        highlightsWasm.byteOffset + highlightsWasm.byteLength,
      ),
    };
  }
  return {
    ok: true,
    status: 200,
    text: async () => currentPatch,
    json: async () => (String(url).includes('/api/fonts')
      ? { ok: true, families: ['JetBrains Mono', 'Menlo'] }
      : {}),
  };
};

window.localStorage.setItem('diffshub-light-theme', 'github-light');
window.localStorage.setItem('diffshub-dark-theme', 'github-dark');

const staleBootstrap = window.document.createElement('style');
staleBootstrap.id = 'diffshub-theme-bootstrap-style';
staleBootstrap.textContent = '.diffshub-theme-bootstrap { color: rgb(255, 255, 255); }';
window.document.head.appendChild(staleBootstrap);

window.eval(app);
await new Promise((resolve) => setTimeout(resolve, 2500));

const document = window.document;
assert.equal(document.getElementById('diffshub-theme-bootstrap-style'), null);
assert.ok(document.documentElement.classList.contains('light'));
document.querySelector('#color-mode button[data-mode="dark"]').click();
assert.ok(document.documentElement.classList.contains('dark'));
assert.ok(!document.documentElement.classList.contains('light'));
document.querySelector('#color-mode button[data-mode="light"]').click();

const wordWrap = document.getElementById('opt-word-wrap');
assert.equal(wordWrap.checked, true);
wordWrap.checked = false;
wordWrap.dispatchEvent(new window.Event('change'));
assert.equal(window.localStorage.getItem('diffshit-word-wrap'), 'false');
wordWrap.checked = true;
wordWrap.dispatchEvent(new window.Event('change'));

const treeHost = document.getElementById('file-tree');
const treeContainer = treeHost.querySelector('file-tree-container');
assert.ok(treeContainer != null);
const treeShadow = treeContainer.shadowRoot;
assert.ok(treeShadow != null);
assert.ok(treeShadow.textContent.includes('options.go'));
assert.match(treeShadow.querySelector('[data-item-section="decoration"]')?.textContent ?? '', /\+4/);
const filter = document.getElementById('tree-filter');
filter.value = 'zzz';
filter.dispatchEvent(new window.Event('input'));
assert.equal(filter.value, 'zzz');

assert.ok(document.querySelector('#diff-content diffs-container') != null);
const collapse = document.querySelector('.diff-collapse');
assert.ok(collapse != null);
assert.equal(collapse.getAttribute('aria-expanded'), 'true');
collapse.click();
await new Promise((resolve) => setTimeout(resolve, 50));
assert.equal(collapse.getAttribute('aria-expanded'), 'false');
const viewMode = document.getElementById('view-mode');
viewMode.click();
assert.equal(viewMode.getAttribute('aria-label'), 'Switch to split view');
const collapseAll = document.getElementById('collapse-all');
collapseAll.click();
assert.equal(collapseAll.getAttribute('aria-label'), 'Expand all files');

const themeEntries = document.getElementById('theme-entries');
assert.equal(themeEntries.children.length, 2);
assert.match(themeEntries.children[0].textContent, /pierre-light-soft/);
assert.match(themeEntries.children[1].textContent, /pierre-dark-soft/);

document.getElementById('theme-button').click();
assert.equal(document.getElementById('theme-main').hidden, false);
assert.equal(document.getElementById('theme-detail').hidden, true);
themeEntries.children[0].click();
assert.equal(document.getElementById('theme-main').hidden, true);
assert.equal(document.getElementById('theme-detail').hidden, false);
const choices = [...document.getElementById('theme-list').children];
assert.equal(choices.length, 6);
assert.equal(choices[0].dataset.theme, 'pierre-light');
assert.equal(choices[1].dataset.theme, 'pierre-light-soft');
assert.ok(choices[1].classList.contains('selected'));
assert.equal(choices.findIndex((choice) => choice.dataset.theme === 'catppuccin-latte'), 5);
document.getElementById('theme-back').click();
assert.equal(document.getElementById('theme-detail').hidden, true);

assert.ok(document.querySelector('#theme-button svg.lucide.lucide-contrast'));
assert.ok(document.querySelector('.theme-entry svg.lucide.lucide-sun'));
assert.ok(document.querySelector('.theme-entry svg.lucide.lucide-moon-star'));

const modeButton = (mode) => document.querySelector(`#color-mode button[data-mode="${mode}"]`);
for (const mode of ['light', 'dark', 'system']) {
  modeButton(mode).click();
  assert.ok(modeButton(mode).classList.contains('active'));
  assert.equal([...document.querySelectorAll('#color-mode button')].filter((button) => button.classList.contains('active')).length, 1);
}

const fontFamily = document.getElementById('font-family');
const fontSize = document.getElementById('font-size');
const fontLabels = [...fontFamily.options].map((option) => option.textContent);
assert.ok(fontLabels.includes('JetBrains Mono'));
assert.ok(fontLabels.includes('Menlo'));
assert.equal(fontSize.value, '14');
fontSize.value = '16';
fontSize.dispatchEvent(new window.Event('change'));
assert.equal(document.documentElement.style.getPropertyValue('--diffshit-font-size'), '16px');
assert.equal(document.documentElement.style.getPropertyValue('--diffshit-code-font-size'), '15px');
assert.equal(document.documentElement.style.getPropertyValue('--diffs-font-size'), '16px');
assert.equal(document.documentElement.style.getPropertyValue('--diffs-line-height'), '22px');
assert.equal(document.documentElement.style.getPropertyValue('--trees-font-size-override'), '16px');
assert.equal(document.getElementById('diff-content').style.getPropertyValue('--diffs-font-size'), '16px');
assert.equal(document.getElementById('file-tree').style.getPropertyValue('--trees-font-size-override'), '16px');
const installed = [...fontFamily.options].find((option) => option.textContent === 'JetBrains Mono');
fontFamily.value = installed.value;
fontFamily.dispatchEvent(new window.Event('change'));
assert.equal(document.documentElement.style.getPropertyValue('--diffshit-font-family'), installed.value);
assert.equal(document.documentElement.style.getPropertyValue('--diffs-font-family'), installed.value);
assert.equal(document.documentElement.style.getPropertyValue('--diffs-header-font-family'), installed.value);
assert.equal(document.documentElement.style.getPropertyValue('--trees-font-family-override'), installed.value);

const sidebar = document.getElementById('sidebar');
const resizer = document.getElementById('sidebar-resizer');
function pointerEvent(type, clientX) {
  const event = new window.Event(type, { bubbles: true });
  Object.defineProperties(event, {
    clientX: { value: clientX },
    pointerId: { value: 1 },
  });
  return event;
}
resizer.dispatchEvent(pointerEvent('pointerdown', 0));
const treeToggles = [document.getElementById('tree-toggle'), document.getElementById('tree-toggle-sidebar')];
resizer.dispatchEvent(pointerEvent('pointermove', 0));
assert.ok(sidebar.classList.contains('collapsed'));
assert.ok(treeToggles.every((toggle) => toggle.getAttribute('aria-label') === 'Expand file tree'));
resizer.dispatchEvent(pointerEvent('pointermove', 200));
assert.ok(!sidebar.classList.contains('collapsed'));
assert.ok(treeToggles.every((toggle) => toggle.getAttribute('aria-label') === 'Collapse file tree'));
resizer.dispatchEvent(pointerEvent('pointermove', 0));
resizer.dispatchEvent(new window.Event('dblclick', { bubbles: true }));
assert.ok(!sidebar.classList.contains('collapsed'));
assert.equal(document.documentElement.style.getPropertyValue('--tree-width'), '300px');
resizer.dispatchEvent(pointerEvent('pointerup', 200));

const statsBody = document.getElementById('stats-body');
assert.equal(statsBody.hidden, true);
for (const key of ['F2', '/']) {
  const event = new window.Event('keydown', { bubbles: true });
  Object.defineProperty(event, 'key', { value: key });
  document.dispatchEvent(event);
}
assert.equal(statsBody.hidden, true);
assert.equal(document.getElementById('tree-filter').hidden, true);

assert.ok(document.getElementById('diff-content').innerHTML.includes('diffs-container'));
assert.ok(document.getElementById('diffshit-token-vars')?.textContent.includes('light-dark('));
assert.ok(document.documentElement.dataset.theme.length > 0);
assert.ok(document.documentElement.style.colorScheme === 'light');
assert.equal(document.getElementById('error-panel').hidden, true);

currentPatch = '';
document.getElementById('retry-button').click();
await new Promise((resolve) => setTimeout(resolve, 100));
const emptyNote = document.querySelector('#diff-content .binary-note');
assert.ok(emptyNote != null && !emptyNote.hidden);
currentPatch = patch;
document.getElementById('retry-button').click();
await new Promise((resolve) => setTimeout(resolve, 100));
assert.equal(emptyNote.hidden, true);
assert.equal(document.getElementById('stat-files').textContent, '1');
dom.window.close();
