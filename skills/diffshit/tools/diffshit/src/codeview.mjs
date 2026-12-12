import {
  canUseWASM, CodeView, createCSSVariablesTheme, parsePatchFiles,
  registerCustomTheme,
} from '@pierre/diffs';
import { getThemeState } from './theme.mjs';
import { icon } from './icons.mjs';

const THEME_NAME = 'diffshit-css-variables';

const UNSAFE_CSS = `
[data-diffs-header] {
  container-type: scroll-state;
  container-name: sticky-header;
}
@container sticky-header scroll-state(stuck: top) {
  [data-diffs-header]::after {
    position: absolute;
    bottom: -1px;
    left: 0;
    width: 100%;
    height: 1px;
    content: '';
    background-color: var(--diffshub-annotation-border);
  }
}
`;

registerCustomTheme(
  THEME_NAME,
  () => Promise.resolve(createCSSVariablesTheme({ name: THEME_NAME })),
  'diffs'
);

let viewer = null;
let items = [];
let emptyNote = null;
const pathToId = new Map();
const collapseButtons = new Map();

function getEmptyNote() {
  if (emptyNote == null) {
    emptyNote = document.createElement('div');
    emptyNote.className = 'binary-note';
    emptyNote.textContent = 'No changes.';
  }
  return emptyNote;
}

function syncEmptyNote() {
  if (emptyNote != null) emptyNote.hidden = items.length !== 0;
}

function renderHeaderPrefix(fileDiff) {
  const id = pathToId.get(fileDiff.name);
  if (id == null) return null;
  let button = collapseButtons.get(id);
  if (button == null) {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'diff-collapse';
    button.style.border = '0';
    button.style.padding = '0';
    button.innerHTML = icon('chevronRight');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleCodeViewItem(id);
    });
    collapseButtons.set(id, button);
  }
  const collapsed = viewer?.getItem(id)?.collapsed === true;
  const label = collapsed ? 'Expand diff' : 'Collapse diff';
  button.setAttribute('aria-expanded', String(!collapsed));
  button.setAttribute('aria-label', label);
  button.title = label;
  return button;
}

export function toggleCodeViewItem(id) {
  const current = viewer?.getItem(id);
  if (current == null) return;
  viewer.updateItem({
    ...current,
    collapsed: current.collapsed !== true,
    version: (current.version ?? 0) + 1,
  });
}

export function initCodeView(root, display = {}) {
  if (viewer != null) return viewer;
  viewer = new CodeView({
    theme: { light: THEME_NAME, dark: THEME_NAME },
    themeType: getThemeState().resolvedColorScheme,
    diffStyle: 'split',
    overflow: display.overflow ?? 'wrap',
    disableLineNumbers: display.disableLineNumbers ?? false,
    disableBackground: display.disableBackground ?? false,
    diffIndicators: display.diffIndicators ?? 'bars',
    preferredHighlighter: canUseWASM() ? 'highlights' : 'shiki-js',
    stickyHeaders: true,
    layout: { paddingTop: 0, paddingBottom: 0, gap: 1 },
    lineHoverHighlight: 'both',
    expansionLineCount: 10,
    unsafeCSS: UNSAFE_CSS,
    renderHeaderPrefix,
    renderCodeViewFooter() {
      const note = getEmptyNote();
      note.hidden = items.length !== 0;
      return note;
    },
  });
  viewer.setup(root);
  return viewer;
}

const STATUS_BY_TYPE = {
  new: 'added',
  deleted: 'deleted',
  'rename-pure': 'renamed',
  'rename-changed': 'renamed',
  change: 'modified',
};

export function prepareDiff(text) {
  const patches = parsePatchFiles(text, { cacheKeyPrefix: 'diffshit' });
  const nextItems = [];
  const files = [];
  pathToId.clear();
  collapseButtons.clear();
  for (const patch of patches) {
    for (const fileDiff of patch.files) {
      const id = `diff:${nextItems.length}:${fileDiff.name}`;
      nextItems.push({ id, type: 'diff', fileDiff, version: 0 });
      pathToId.set(fileDiff.name, id);
      let additions = 0;
      let deletions = 0;
      for (const hunk of fileDiff.hunks) {
        additions += hunk.additionLines;
        deletions += hunk.deletionLines;
      }
      files.push({
        path: fileDiff.name,
        status: STATUS_BY_TYPE[fileDiff.type] ?? 'modified',
        additions,
        deletions,
        lines: fileDiff.unifiedLineCount,
      });
    }
  }
  return { items: nextItems, files };
}

export function setCodeViewDiff(root, prepared, display) {
  items = prepared.items;
  initCodeView(root, display);
  viewer.setItems(items);
  syncEmptyNote();
}

export function setCodeViewDisplay(display) {
  if (viewer == null) return;
  viewer.setOptions({ ...viewer.options, ...display });
}

export function setCodeViewFont(family, size) {
  const root = document.getElementById('diff-content');
  if (root == null) return;
  root.style.setProperty('--diffs-font-family', family);
  root.style.setProperty('--diffs-header-font-family', family);
  root.style.setProperty('--diffs-font-size', `${size}px`);
  root.style.setProperty('--diffs-line-height', `${size + 6}px`);
}

export function setCodeViewStyle(split) {
  if (viewer == null) return;
  viewer.setOptions({ ...viewer.options, diffStyle: split ? 'split' : 'unified' });
}

export function setCodeViewCollapsed(collapsed) {
  if (viewer == null) return;
  for (const item of items) {
    const current = viewer.getItem(item.id);
    if (current == null) continue;
    viewer.updateItem({
      ...current,
      collapsed,
      version: (current.version ?? 0) + 1,
    });
  }
}

export function scrollCodeViewToFile(path) {
  if (viewer == null) return;
  const id = pathToId.get(path);
  if (id == null) return;
  viewer.scrollTo({ type: 'item', id, align: 'start' });
}

export function syncCodeViewTheme() {
  if (viewer == null) return;
  viewer.setOptions({
    ...viewer.options,
    themeType: getThemeState().resolvedColorScheme,
  });
}
