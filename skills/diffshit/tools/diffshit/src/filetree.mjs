import { FileTree, themeToTreeStyles } from '@pierre/trees';

import { getResolvedTheme, onThemeApplied } from './theme.mjs';
import { scrollCodeViewToFile } from './codeview.mjs';

let tree = null;
let mount = null;
const fileByPath = new Map();

function toPaths(files) {
  const paths = [];
  const seen = new Set();
  for (const file of files) {
    const parts = file.path.split('/');
    for (let index = 0; index < parts.length - 1; index++) {
      const directory = `${parts.slice(0, index + 1).join('/')}/`;
      if (seen.has(directory)) continue;
      seen.add(directory);
      paths.push(directory);
    }
    if (seen.has(file.path)) continue;
    seen.add(file.path);
    paths.push(file.path);
  }
  return paths;
}

function toGitStatus(files) {
  const entries = [];
  const seen = new Set();
  for (const file of files) {
    if (seen.has(file.path)) continue;
    seen.add(file.path);
    if (['added', 'deleted', 'modified', 'renamed'].includes(file.status)) {
      entries.push({ path: file.path, status: file.status });
    }
  }
  return entries;
}

function renderDecoration({ item }) {
  if (item.kind !== 'file') return null;
  const file = fileByPath.get(item.path);
  if (file == null) return null;
  const parts = [];
  if (file.deletions > 0) {
    parts.push({
      text: `−${file.deletions}`,
      color: 'var(--diffshub-comment-del-fg, #fb7185)',
    });
  }
  if (file.additions > 0) {
    parts.push({
      text: `+${file.additions}`,
      color: 'var(--diffshub-comment-add-fg, #34d399)',
    });
  }
  if (parts.length === 0) return null;
  return {
    text: parts.map((part) => part.text).join(' '),
    title: `${file.additions} additions, ${file.deletions} deletions`,
    parts,
  };
}

function applyThemeStyles() {
  if (mount == null) return;
  const theme = getResolvedTheme();
  if (theme == null) return;
  for (const [key, value] of Object.entries(themeToTreeStyles(theme))) {
    mount.style.setProperty(key, value);
  }
}

export function initFileTree(root, files) {
  if (tree != null) return tree;
  mount = root;
  applyThemeStyles();
  tree = new FileTree({
    paths: toPaths(files),
    initialExpansion: 'open',
    fileTreeSearchMode: 'hide-non-matches',
    gitStatus: toGitStatus(files),
    onSelectionChange(paths) {
      const path = paths[paths.length - 1];
      if (path != null) scrollCodeViewToFile(path);
    },
    renderRowDecoration: renderDecoration,
  });
  tree.render({ containerWrapper: mount });
  return tree;
}

export function setFileTreeFiles(files) {
  fileByPath.clear();
  for (const file of files) fileByPath.set(file.path, file);
  if (tree == null) {
    initFileTree(document.getElementById('file-tree'), files);
    return;
  }
  tree.resetPaths(toPaths(files));
  tree.setGitStatus(toGitStatus(files));
}

export function setFileTreeSearch(value) {
  if (tree == null) return;
  tree.setSearch(value.trim() === '' ? null : value);
}

export function setFileTreeFont(family, size) {
  if (mount == null) return;
  mount.style.setProperty('--trees-font-family-override', family);
  mount.style.setProperty('--trees-font-size-override', `${size}px`);
  const host = mount.querySelector('file-tree-container');
  if (host == null) return;
  host.style.setProperty('--trees-font-family', family);
  host.style.setProperty('--trees-font-size', `${size}px`);
}

onThemeApplied(applyThemeStyles);
