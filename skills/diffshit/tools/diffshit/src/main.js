import { parsePatch, buildTree, buildSplitRows, fileLineCount } from './parser.mjs';
import { initHighlighter, langForPath, tokenizeCode, assignTokens, renderTokens, escapeHtml } from './highlight.mjs';
import {
  applyTheme, subscribe, listThemes, getThemeState, setThemeMode, setThemeName,
} from './theme.mjs';
import { icon, hydrateIcons } from './icons.mjs';

const page = document.querySelector('script[data-page]')?.dataset.page;

subscribe(() => {});
applyTheme();

function stored(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage is optional.
  }
}

function baseName(repoPath) {
  const parts = repoPath.replace(/\/+$/, '').split('/');
  return parts[parts.length - 1] || repoPath;
}

// ---------- Home page ----------

function initHome() {
  const form = document.getElementById('open-form');
  const repoInput = document.getElementById('repo-input');
  const hint = document.getElementById('repo-hint');
  const tabs = document.getElementById('compare-tabs');
  const browseButton = document.getElementById('browse-button');
  let activePanel = 'refs';
  let refs = emptyRefs();
  let validationTimer = 0;

  createCombo(document.querySelector('[data-combo="base"]'), () => refs);
  createCombo(document.querySelector('[data-combo="head"]'), () => refs);
  createCombo(document.querySelector('[data-combo="commit"]'), () => refs);

  applyUrlState();

  browseButton.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.textContent = 'Opening…';
    try {
      const response = await fetch('/api/pick-directory', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not open directory picker');
      if (data.cancelled) return;
      repoInput.value = data.path;
      repoInput.dispatchEvent(new Event('input'));
    } catch (error) {
      hint.className = 'field-hint bad';
      hint.textContent = error instanceof Error ? error.message : 'Could not open directory';
    } finally {
      button.disabled = false;
      button.textContent = 'Browse…';
    }
  });

  repoInput.addEventListener('input', () => {
    window.clearTimeout(validationTimer);
    hint.className = 'field-hint';
    hint.textContent = 'Enter a path or open a directory.';
    const repo = repoInput.value.trim();
    if (repo === '') {
      refs = emptyRefs();
      return;
    }
    validationTimer = window.setTimeout(async () => {
      try {
        const [info, nextRefs] = await Promise.all([getRepoInfo(repo), getRefs(repo)]);
        if (repoInput.value.trim() !== repo) return;
        refs = nextRefs;
        hint.className = 'field-hint ok';
        hint.textContent = `${info.name} · ${info.branch} @ ${info.head}`;
      } catch (error) {
        if (repoInput.value.trim() !== repo) return;
        refs = emptyRefs();
        hint.className = 'field-hint bad';
        hint.textContent = error instanceof Error ? error.message : 'Not a git repository';
      }
    }, 250);
  });

  tabs.addEventListener('click', (event) => {
    const tab = event.target.closest('.compare-tab');
    if (tab != null) setActivePanel(tab.dataset.panel);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const repo = repoInput.value.trim();
    if (repo === '') return;
    const selection = buildSelection();
    if (selection.error != null) {
      hint.className = 'field-hint bad';
      hint.textContent = selection.error;
      return;
    }
    let resolvedRepo = repo;
    try {
      resolvedRepo = (await getRepoInfo(repo)).path;
    } catch {
      // The viewer surfaces the real error.
    }
    const params = new URLSearchParams({ repo: resolvedRepo, ...selection });
    window.location.href = `/view?${params}`;
  });

  if (repoInput.value.trim() !== '') {
    repoInput.dispatchEvent(new Event('input'));
  }

  function setActivePanel(panel) {
    activePanel = panel;
    tabs.querySelectorAll('.compare-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.panel === panel);
    });
    document.querySelectorAll('.compare-panel').forEach((section) => {
      section.hidden = section.dataset.panel !== panel;
    });
  }

  function applyUrlState() {
    const params = new URLSearchParams(window.location.search);
    const repo = params.get('repo');
    if (repo == null || repo === '') {
      setActivePanel('refs');
      return;
    }
    repoInput.value = repo;
    const range = params.get('range') || '';
    const mode = params.get('mode') || 'auto';
    if (mode === 'worktree' || range === '') {
      setActivePanel('worktree');
      return;
    }
    if (mode === 'show' || (mode === 'auto' && !range.includes('..'))) {
      setActivePanel('commit');
      document.getElementById('commit-input').value = range;
      return;
    }
    if (range.includes('..')) {
      const [base, head] = range.split(/\.{2,3}/);
      setActivePanel('refs');
      document.getElementById('base-input').value = base;
      document.getElementById('head-input').value = head;
      return;
    }
    setActivePanel('worktree');
  }

  function buildSelection() {
    if (activePanel === 'refs') {
      const base = document.getElementById('base-input').value.trim();
      const head = document.getElementById('head-input').value.trim();
      if (base === '' || head === '') {
        return { error: 'Choose a base and a head to compare' };
      }
      return { range: `${base}...${head}`, mode: 'diff' };
    }
    if (activePanel === 'commit') {
      const commit = document.getElementById('commit-input').value.trim();
      if (commit === '') return { error: 'Choose a commit' };
      return { range: commit, mode: 'show' };
    }
    return { range: '', mode: 'worktree' };
  }
}

function emptyRefs() {
  return { branches: [], tags: [], commits: [] };
}

async function getRefs(repo) {
  const response = await fetch(`/api/refs?${new URLSearchParams({ repo })}`);
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load refs');
  return data;
}

function fuzzyMatch(needle, haystack) {
  const terms = needle.trim().toLowerCase().split(/\s+/).filter((term) => term !== '');
  if (terms.length === 0) return true;
  const target = haystack.toLowerCase();
  return terms.every((term) => {
    let index = 0;
    for (const char of target) {
      if (char === term[index]) index += 1;
      if (index === term.length) return true;
    }
    return false;
  });
}

function createCombo(root, getRefsData) {
  const input = root.querySelector('.combo-input');
  const menu = root.querySelector('.combo-menu');
  let options = [];
  let selectedIndex = -1;

  function choose(value) {
    input.value = value;
    menu.hidden = true;
    input.focus();
  }

  function render() {
    const needle = input.value.trim().toLowerCase();
    const data = getRefsData();
    options = [];
    for (const branch of data.branches) {
      options.push({ group: 'Branches', value: branch.name, meta: branch.hash });
    }
    for (const tag of data.tags) {
      options.push({ group: 'Tags', value: tag.name, meta: tag.hash });
    }
    for (const commit of data.commits) {
      options.push({ group: 'Commits', value: commit.hash, meta: `${commit.date} ${commit.subject}` });
    }
    options = options.filter((option) =>
      fuzzyMatch(needle, option.value) || fuzzyMatch(needle, option.meta)
    );

    menu.innerHTML = '';
    let lastGroup = '';
    for (const option of options) {
      if (option.group !== lastGroup) {
        const label = document.createElement('div');
        label.className = 'combo-group';
        label.textContent = option.group;
        menu.appendChild(label);
        lastGroup = option.group;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'combo-option';
      button.innerHTML = [
        `<span class="combo-value">${escapeHtml(option.value)}</span>`,
        `<span class="combo-meta">${escapeHtml(option.meta)}</span>`,
      ].join('');
      button.addEventListener('mousedown', (event) => {
        event.preventDefault();
        choose(option.value);
      });
      menu.appendChild(button);
    }
    if (options.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'combo-empty';
      empty.textContent = 'No matching refs';
      menu.appendChild(empty);
    }
    selectedIndex = -1;
    menu.hidden = false;
  }

  input.addEventListener('focus', render);
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (menu.hidden) return;
    if (event.key === 'Escape') {
      menu.hidden = true;
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const target = options[selectedIndex >= 0 ? selectedIndex : 0];
      if (target != null) choose(target.value);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const buttons = [...menu.querySelectorAll('.combo-option')];
      if (buttons.length === 0) return;
      selectedIndex = event.key === 'ArrowDown'
        ? (selectedIndex + 1) % buttons.length
        : (selectedIndex <= 0 ? buttons.length - 1 : selectedIndex - 1);
      buttons.forEach((button, index) => button.classList.toggle('selected', index === selectedIndex));
      buttons[selectedIndex].scrollIntoView({ block: 'nearest' });
    }
  });
  document.addEventListener('click', (event) => {
    if (!root.contains(event.target)) menu.hidden = true;
  });
}

async function getRepoInfo(repo) {
  const params = new URLSearchParams({ repo });
  const response = await fetch(`/api/repo?${params}`);
  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

// ---------- Viewer page ----------

let currentFiles = [];
let splitView = true;
let query = { repo: '', range: '', mode: 'auto' };
let highlighterWorker = null;
let workerSequence = 0;
const workerRequests = new Map();
const MAX_LINE_CHARS = 2000;
const truncatedLines = new Map();
let truncatedId = 0;

function getHighlighterWorker() {
  if (highlighterWorker != null) return highlighterWorker;
  if (typeof Worker !== 'function') return null;
  try {
    highlighterWorker = new Worker('/highlight-worker.js');
    highlighterWorker.addEventListener('message', (event) => {
      const request = workerRequests.get(event.data.id);
      if (request == null) return;
      workerRequests.delete(event.data.id);
      if (event.data.error != null) request.reject(new Error(event.data.error));
      else request.resolve(event.data.tokens);
    });
    highlighterWorker.addEventListener('error', () => {
      for (const request of workerRequests.values()) request.reject(new Error('Highlighter worker failed'));
      workerRequests.clear();
      highlighterWorker = null;
    });
  } catch {
    highlighterWorker = null;
  }
  return highlighterWorker;
}

async function tokenizeFiles(files) {
  const jobs = [];
  const targets = [];
  for (const file of files) {
    if (file.binary) continue;
    const lang = langForPath(file.path);
    const groups = [];
    const codeLines = [];
    for (const hunk of file.hunks) {
      const entries = hunk.lines.filter((line) => line.type !== 'meta');
      for (const line of hunk.lines) line.tokens = null;
      if (lang == null || entries.length === 0) continue;
      groups.push(entries);
      codeLines.push(...entries.map((line) => line.text));
    }
    if (groups.length === 0) continue;
    jobs.push({ code: codeLines.join('\n'), lang });
    targets.push(groups);
  }
  if (jobs.length === 0) return;

  const worker = getHighlighterWorker();
  let results;
  if (worker == null) {
    await initHighlighter();
    results = jobs.map((job) => tokenizeCode(job.code, job.lang));
  } else {
    const id = ++workerSequence;
    results = await new Promise((resolve, reject) => {
      workerRequests.set(id, { resolve, reject });
      worker.postMessage({ id, jobs });
    });
  }
  targets.forEach((groups, index) => {
    const lines = results[index];
    let offset = 0;
    for (const entries of groups) {
      assignTokens(entries, lines == null ? null : lines.slice(offset, offset + entries.length));
      offset += entries.length;
    }
  });
}

function showTreeFilter() {
  const filter = document.getElementById('tree-filter');
  if (filter.hidden) {
    filter.hidden = false;
    document.getElementById('tree-filter-toggle').setAttribute('aria-expanded', 'true');
  }
  filter.focus();
}

function hideTreeFilter() {
  const filter = document.getElementById('tree-filter');
  if (filter.hidden) return;
  filter.value = '';
  filter.hidden = true;
  document.getElementById('tree-filter-toggle').setAttribute('aria-expanded', 'false');
  applyTreeFilter('');
}

function initView() {
  const params = new URLSearchParams(window.location.search);
  query = {
    repo: params.get('repo') || '',
    range: params.get('range') || '',
    mode: params.get('mode') || 'auto',
  };

  document.getElementById('title-primary').textContent = baseName(query.repo);

  initViewerChrome();
  document.getElementById('retry-button').addEventListener('click', loadDiff);
  document.getElementById('diff-content').addEventListener('click', (event) => {
    const button = event.target.closest('.line-expand');
    if (button == null) return;
    const full = truncatedLines.get(Number(button.dataset.expand));
    if (full == null) return;
    button.closest('.line-truncated').textContent = full;
  });
  const filter = document.getElementById('tree-filter');
  filter.addEventListener('input', (event) => {
    applyTreeFilter(event.target.value);
  });

  void loadDiff();
}

function initViewerChrome() {
  hydrateIcons();
  const themeButton = document.getElementById('theme-button');
  const settingsButton = document.getElementById('settings-button');
  const themePopover = document.getElementById('theme-popover');
  const settingsPopover = document.getElementById('settings-popover');

  function closePopovers() {
    themePopover.hidden = true;
    settingsPopover.hidden = true;
    themeButton.setAttribute('aria-expanded', 'false');
    settingsButton.setAttribute('aria-expanded', 'false');
    showMain();
  }

  themeButton.addEventListener('click', () => {
    const open = themePopover.hidden;
    closePopovers();
    themePopover.hidden = !open;
    themeButton.setAttribute('aria-expanded', String(open));
    syncThemeControls();
  });
  settingsButton.addEventListener('click', () => {
    const open = settingsPopover.hidden;
    closePopovers();
    settingsPopover.hidden = !open;
    settingsButton.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.header-right')) closePopovers();
  });

  document.querySelectorAll('#color-mode button').forEach((button) => {
    button.addEventListener('click', () => {
      setThemeMode(button.dataset.mode);
      syncThemeControls();
    });
  });

  const themeMain = document.getElementById('theme-main');
  const themeDetail = document.getElementById('theme-detail');
  const themeDetailTitle = document.getElementById('theme-detail-title');
  const themeDetailIcon = document.getElementById('theme-detail-icon');
  const themeEntries = document.getElementById('theme-entries');
  const themeList = document.getElementById('theme-list');
  const entries = new Map();
  const icons = {
    light: 'sun',
    dark: 'moonStar',
  };
  const check = icon('check', 'theme-check');

  function showMain() {
    themeMain.hidden = false;
    themeDetail.hidden = true;
  }

  function renderThemeList(scheme) {
    const selected = getThemeState()[`${scheme}ThemeName`];
    const fragment = document.createDocumentFragment();
    for (const theme of listThemes()) {
      if (theme.colorScheme !== scheme) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'theme-option';
      button.dataset.theme = theme.name;
      button.classList.toggle('selected', theme.name === selected);
      button.innerHTML = `<span class="theme-option-name">${escapeHtml(theme.name)}</span>${check}`;
      button.addEventListener('click', () => {
        setThemeName(theme.name);
        syncThemeControls();
        showMain();
      });
      fragment.appendChild(button);
    }
    themeList.replaceChildren(fragment);
  }

  function openDetail(scheme) {
    themeDetail.dataset.scheme = scheme;
    themeDetailTitle.textContent = scheme === 'dark' ? 'Dark theme' : 'Light theme';
    themeDetailIcon.innerHTML = icon(icons[scheme]);
    renderThemeList(scheme);
    themeMain.hidden = true;
    themeDetail.hidden = false;
  }

  document.getElementById('theme-back').addEventListener('click', showMain);

  for (const scheme of ['light', 'dark']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-entry';
    button.dataset.scheme = scheme;
    button.innerHTML = [
      icon(icons[scheme]),
      '<span class="theme-entry-name"></span>',
      `<span class="theme-chevron">${icon('chevronRight')}</span>`,
    ].join('');
    button.addEventListener('click', () => openDetail(scheme));
    themeEntries.appendChild(button);
    entries.set(scheme, button);
  }
  themeDetail.dataset.scheme = 'light';
  renderThemeList('light');

  const viewButton = document.getElementById('view-mode');
  function syncViewButton() {
    const label = splitView ? 'Switch to unified view' : 'Switch to split view';
    viewButton.setAttribute('aria-label', label);
    viewButton.title = label;
    viewButton.innerHTML = splitView ? icon('columns2') : icon('rows3');
  }
  viewButton.addEventListener('click', () => {
    splitView = !splitView;
    syncViewButton();
    renderDiff(currentFiles);
  });
  syncViewButton();

  const collapseButton = document.getElementById('collapse-all');
  let collapsed = false;
  function syncCollapseButton() {
    const label = collapsed ? 'Expand all files' : 'Collapse all files';
    collapseButton.setAttribute('aria-label', label);
    collapseButton.title = label;
  }
  collapseButton.addEventListener('click', () => {
    collapsed = !collapsed;
    setAllCollapsed(collapsed);
    syncCollapseButton();
  });
  syncCollapseButton();

  const sidebar = document.getElementById('sidebar');
  const treeToggles = [
    document.getElementById('tree-toggle'),
    document.getElementById('tree-toggle-sidebar'),
  ];
  function syncTreeToggle() {
    const collapsed = sidebar.classList.contains('collapsed');
    const label = collapsed ? 'Expand file tree' : 'Collapse file tree';
    for (const toggle of treeToggles) {
      toggle.setAttribute('aria-label', label);
      toggle.title = label;
      toggle.querySelector('.icon-slot').innerHTML = icon(collapsed ? 'panelLeftOpen' : 'panelLeftClose');
    }
  }
  for (const toggle of treeToggles) {
    toggle.addEventListener('click', () => {
      sidebar.classList.toggle('collapsed');
      syncTreeToggle();
    });
  }
  syncTreeToggle();
  initTreeResizer(sidebar, syncTreeToggle);

  const filterToggle = document.getElementById('tree-filter-toggle');
  filterToggle.addEventListener('click', () => {
    if (document.getElementById('tree-filter').hidden) {
      showTreeFilter();
    } else {
      hideTreeFilter();
      filterToggle.focus();
    }
  });

  document.getElementById('stats-toggle').addEventListener('click', toggleStats);

  applyDisplayOption('opt-backgrounds', 'diffshit-backgrounds', true, 'no-backgrounds', true);
  applyDisplayOption('opt-line-numbers', 'diffshit-line-numbers', true, 'no-line-numbers', true);
  applyDisplayOption('opt-word-wrap', 'diffshit-word-wrap', true, 'word-wrap');
  document.querySelectorAll('#indicator-style button').forEach((button) => {
    button.addEventListener('click', () => {
      save('diffshit-indicator', button.dataset.indicator);
      applyIndicator();
    });
  });
  applyIndicator();

  const defaultFont = ['System mono', 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace'];
  const fontFamilySelect = document.getElementById('font-family');
  const fontSizeSelect = document.getElementById('font-size');

  function addFontOption(label, value) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    fontFamilySelect.appendChild(option);
  }

  addFontOption(defaultFont[0], defaultFont[1]);
  for (let size = 11; size <= 20; size += 1) {
    const option = document.createElement('option');
    option.value = String(size);
    option.textContent = `${size} px`;
    fontSizeSelect.appendChild(option);
  }

  function applyFont() {
    const size = Number(fontSizeSelect.value);
    const root = document.documentElement;
    root.style.setProperty('--diffshit-font-family', fontFamilySelect.value);
    root.style.setProperty('--diffshit-font-size', `${size}px`);
    root.style.setProperty('--diffshit-code-font-size', `${size - 1}px`);
  }

  function populateFontFamilies(families) {
    const current = fontFamilySelect.value;
    fontFamilySelect.replaceChildren();
    addFontOption(defaultFont[0], defaultFont[1]);
    for (const family of families) {
      addFontOption(family, `${JSON.stringify(family)}, monospace`);
    }
    if ([...fontFamilySelect.options].some((option) => option.value === current)) {
      fontFamilySelect.value = current;
    }
  }

  fontSizeSelect.value = '14';
  const storedFont = stored('diffshit-font-family');
  if (storedFont != null) fontFamilySelect.value = storedFont;
  const storedSize = stored('diffshit-font-size');
  if (storedSize != null && /^\d+$/.test(storedSize) && Number(storedSize) >= 11 && Number(storedSize) <= 20) {
    fontSizeSelect.value = storedSize;
  }
  fontFamilySelect.addEventListener('change', () => {
    save('diffshit-font-family', fontFamilySelect.value);
    applyFont();
  });
  fontSizeSelect.addEventListener('change', () => {
    save('diffshit-font-size', fontSizeSelect.value);
    applyFont();
  });
  applyFont();

  void fetch('/api/fonts').then((response) => {
    if (!response.ok) throw new Error('Font list unavailable');
    return response.json();
  }).then((data) => {
    if (Array.isArray(data?.families)) populateFontFamilies(data.families);
  }).catch(() => {});

  syncThemeControls();
  subscribe(syncThemeControls);

  function mixHex(first, second, weight) {
    const parse = (value) => {
      const match = /^#([0-9a-f]{6})$/i.exec(value.trim());
      if (match == null) return null;
      const number = Number.parseInt(match[1], 16);
      return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
    };
    const a = parse(first);
    const b = parse(second);
    if (a == null || b == null) return null;
    return `#${a.map((value, index) => Math.round(value * (1 - weight) + b[index] * weight).toString(16).padStart(2, '0')).join('')}`;
  }

  function refreshScrollbars() {
    const root = getComputedStyle(document.documentElement);
    const background = root.getPropertyValue('--color-background');
    const foreground = root.getPropertyValue('--color-foreground');
    const track = background.trim();
    const thumb = track === '' ? null : mixHex(track, foreground, 0.3);
    if (thumb == null) return;
    const style = document.documentElement.style;
    style.setProperty('--diffshit-scrollbar-thumb', thumb);
    style.setProperty('--diffshit-scrollbar-track', track);
    for (const id of ['file-tree', 'diff-pane']) {
      const element = document.getElementById(id);
      if (element == null) continue;
      const top = element.scrollTop;
      element.style.overflow = 'hidden';
      void element.offsetWidth;
      element.style.overflow = 'auto';
      element.scrollTop = top;
    }
  }

  function syncThemeControls() {
    const state = getThemeState();
    document.querySelectorAll('#color-mode button').forEach((button) => {
      button.classList.toggle('active', button.dataset.mode === state.mode);
    });
    for (const [scheme, button] of entries) {
      const name = scheme === 'dark' ? state.darkThemeName : state.lightThemeName;
      button.querySelector('.theme-entry-name').textContent = name;
      button.setAttribute('aria-label', `${scheme === 'dark' ? 'Dark' : 'Light'} theme: ${name}`);
    }
    const scheme = themeDetail.dataset.scheme;
    const selected = scheme === 'dark' ? state.darkThemeName : state.lightThemeName;
    themeList.querySelectorAll('.theme-option').forEach((button) => {
      button.classList.toggle('selected', button.dataset.theme === selected);
    });
    refreshScrollbars();
  }
}

function initTreeResizer(sidebar, syncToggle) {
  const minWidth = 160;
  const defaultWidth = 300;
  const resizer = document.getElementById('sidebar-resizer');
  const saved = stored('diffshit-tree-width');
  if (saved != null && /^\d+px$/.test(saved)) {
    if (Number.parseInt(saved, 10) < minWidth) {
      sidebar.classList.add('collapsed');
      syncToggle();
    } else {
      document.documentElement.style.setProperty('--tree-width', saved);
    }
  }

  let dragging = false;
  let pointerId = null;

  function setWidth(clientX) {
    const left = sidebar.getBoundingClientRect().left;
    const requested = Math.round(clientX - left);
    if (requested < minWidth) {
      if (!sidebar.classList.contains('collapsed')) {
        sidebar.classList.add('collapsed');
        syncToggle();
      }
      return;
    }
    if (sidebar.classList.contains('collapsed')) {
      sidebar.classList.remove('collapsed');
      syncToggle();
    }
    const maxWidth = Math.max(640, Math.round(window.innerWidth * 0.75));
    const width = Math.min(maxWidth, Math.max(minWidth, requested));
    document.documentElement.style.setProperty('--tree-width', `${width}px`);
  }

  function stop() {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('resizing-tree');
    if (pointerId != null && resizer.hasPointerCapture?.(pointerId)) {
      resizer.releasePointerCapture(pointerId);
    }
    pointerId = null;
    save('diffshit-tree-width', document.documentElement.style.getPropertyValue('--tree-width'));
  }

  resizer.addEventListener('pointerdown', (event) => {
    dragging = true;
    pointerId = event.pointerId;
    resizer.setPointerCapture?.(event.pointerId);
    document.body.classList.add('resizing-tree');
    event.preventDefault();
  });
  resizer.addEventListener('pointermove', (event) => {
    if (dragging) setWidth(event.clientX);
  });
  resizer.addEventListener('pointerup', stop);
  resizer.addEventListener('pointercancel', stop);
  resizer.addEventListener('dblclick', () => {
    document.documentElement.style.setProperty('--tree-width', `${defaultWidth}px`);
    save('diffshit-tree-width', `${defaultWidth}px`);
    if (sidebar.classList.contains('collapsed')) {
      sidebar.classList.remove('collapsed');
      syncToggle();
    }
  });
}

function applyDisplayOption(id, key, defaultValue, className, invert = false) {
  const input = document.getElementById(id);
  const saved = stored(key);
  const enabled = saved == null ? defaultValue : saved === 'true';
  input.checked = enabled;
  document.body.classList.toggle(className, invert ? !enabled : enabled);
  input.addEventListener('change', () => {
    save(key, String(input.checked));
    document.body.classList.toggle(className, invert ? !input.checked : input.checked);
  });
}

function applyIndicator() {
  const saved = stored('diffshit-indicator');
  const value = ['bars', 'classic', 'none'].includes(saved) ? saved : 'bars';
  document.body.classList.remove('indicator-bars', 'indicator-classic', 'indicator-none');
  document.body.classList.add(`indicator-${value}`);
  document.querySelectorAll('#indicator-style button').forEach((button) => {
    button.classList.toggle('active', button.dataset.indicator === value);
  });
}

function toggleStats() {
  const body = document.getElementById('stats-body');
  const button = document.getElementById('stats-toggle');
  const expanded = body.hidden;
  body.hidden = !expanded;
  button.setAttribute('aria-expanded', String(expanded));
  button.querySelector('.stats-caret').textContent = expanded ? '▾' : '▸';
}

function fileIcon(name) {
  const dot = name.lastIndexOf('.');
  const ext = dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
  const known = new Set(['go', 'js', 'ts', 'py', 'rb', 'rs', 'md', 'json']);
  const key = ext === 'jsx' || ext === 'tsx' ? ext.slice(0, 2) : ext;
  const label = key === '' ? '•' : key.slice(0, 2).toUpperCase();
  return `<span class="file-icon ${known.has(ext) ? key : ''}">${label}</span>`;
}

async function loadDiff() {
  const status = document.getElementById('status-row');
  const content = document.getElementById('diff-content');
  const errorPanel = document.getElementById('error-panel');
  status.hidden = false;
  status.querySelector('#status-text').textContent = 'Fetching diff from git…';
  content.hidden = true;
  errorPanel.hidden = true;
  truncatedLines.clear();

  try {
    const params = new URLSearchParams(query);
    const response = await fetch(`/api/diff?${params}`);
    const text = await response.text();
    if (!response.ok) {
      throw new Error(text.trim() || `Request failed (${response.status})`);
    }
    const files = parsePatch(text);
    await tokenizeFiles(files);
    currentFiles = files;
    status.hidden = true;
    renderStats(files);
    renderTree(files);
    renderDiff(files);
    content.hidden = false;
  } catch (error) {
    status.hidden = true;
    document.getElementById('error-message').textContent =
      error instanceof Error ? error.message : String(error);
    errorPanel.hidden = false;
  }
}

function renderStats(files) {
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);
  const lines = files.reduce((sum, file) => sum + fileLineCount(file), 0);
  document.getElementById('stat-files').textContent = `${files.length}`;
  document.getElementById('stat-additions').textContent = `+${additions}`;
  document.getElementById('stat-deletions').textContent = `−${deletions}`;
  document.getElementById('stat-lines').textContent = lines.toLocaleString('en-US');
}

function setAllCollapsed(collapsed) {
  document.querySelectorAll('.file-body').forEach((body) => {
    body.classList.toggle('collapsed', collapsed);
  });
  document.querySelectorAll('.file-collapse').forEach((button) => {
    button.textContent = collapsed ? '▸' : '▾';
  });
}

function renderDiff(files) {
  const host = document.getElementById('diff-content');
  host.innerHTML = '';
  if (files.length === 0) {
    const note = document.createElement('div');
    note.className = 'binary-note';
    note.textContent = 'No changes.';
    host.appendChild(note);
    return;
  }

  files.forEach((file, index) => {
    const card = document.createElement('section');
    card.className = 'file-card';
    card.id = `file-${index}`;
    const statusLabel = { modified: 'M', added: 'A', deleted: 'D', renamed: 'R' }[file.status] || 'M';
    const head = document.createElement('div');
    head.className = 'file-head';
    head.innerHTML = [
      `<button type="button" class="file-collapse" data-index="${index}" aria-label="Collapse file">▾</button>`,
      `<span class="file-path" title="${escapeHtml(file.path)}">${escapeHtml(file.path)}</span>`,
      `<span class="file-status ${file.status}">${statusLabel}</span>`,
      `<span class="file-stats"><span class="stat-add">+${file.additions}</span><span class="stat-del">−${file.deletions}</span></span>`,
    ].join('');
    head.querySelector('.file-collapse').addEventListener('click', (event) => {
      const body = card.querySelector('.file-body');
      const collapsed = body.classList.toggle('collapsed');
      event.currentTarget.textContent = collapsed ? '▸' : '▾';
    });

    const body = document.createElement('div');
    body.className = 'file-body';
    body.innerHTML = renderFileBody(file);

    card.append(head, body);
    host.appendChild(card);
  });
}

function renderFileBody(file) {
  if (file.binary) {
    return '<div class="binary-note">Binary file changed</div>';
  }
  const parts = [];
  let oldEnd = 0;
  let newEnd = 0;
  for (const hunk of file.hunks) {
    const skipped = Math.max(hunk.oldStart - oldEnd - 1, hunk.newStart - newEnd - 1);
    if (skipped > 0) {
      parts.push(`<div class="collapsed-lines">${skipped.toLocaleString('en-US')} unmodified ${skipped === 1 ? 'line' : 'lines'}</div>`);
    }
    const section = hunk.section === '' ? '' : `<span class="hunk-section">${escapeHtml(hunk.section)}</span>`;
    parts.push(`<div class="hunk-header"><span>${escapeHtml(hunk.header)}</span>${section}</div>`);
    if (splitView) {
      for (const row of buildSplitRows(hunk)) {
        parts.push(`<div class="split-row">${sideHtml(row.left, 'left')}${sideHtml(row.right, 'right')}</div>`);
      }
    } else {
      for (const line of hunk.lines) {
        parts.push(unifiedLineHtml(line));
      }
    }
    oldEnd = hunk.oldStart + hunk.lines.filter((line) => line.type === 'ctx' || line.type === 'del').length - 1;
    newEnd = hunk.newStart + hunk.lines.filter((line) => line.type === 'ctx' || line.type === 'add').length - 1;
  }
  if (parts.length === 0) return '<div class="binary-note">No textual changes in this file</div>';
  return parts.join('');
}

function renderLine(line) {
  const text = line.text ?? '';
  if (text.length <= MAX_LINE_CHARS) return renderTokens(line.tokens, text);
  const id = ++truncatedId;
  truncatedLines.set(id, text);
  return `<span class="line-truncated"><span>${escapeHtml(text.slice(0, MAX_LINE_CHARS))}</span><button type="button" class="line-expand" data-expand="${id}">… (${text.length.toLocaleString('en-US')} chars, click to expand)</button></span>`;
}

function sideHtml(line, side) {
  if (line == null) {
    return '<div class="split-side split-empty"><span class="line-no"></span><span class="line-marker"></span><span class="line-code"></span></div>';
  }
  if (line.type === 'meta') {
    return `<div class="split-side line-meta"><span class="line-no"></span><span class="line-marker"></span><span class="line-code">${escapeHtml(line.text)}</span></div>`;
  }
  const cls = line.type === 'del' ? 'line-deleted' : line.type === 'add' ? 'line-added' : '';
  const num = side === 'left' ? line.oldNo : line.newNo;
  const marker = line.type === 'del' ? '−' : line.type === 'add' ? '+' : ' ';
  return `<div class="split-side ${cls}"><span class="line-no ${side}">${num ?? ''}</span><span class="line-marker">${marker}</span><span class="line-code">${renderLine(line)}</span></div>`;
}

function unifiedLineHtml(line) {
  if (line.type === 'meta') {
    return `<div class="code-row line-meta"><span class="line-no"></span><span class="line-marker"></span><span class="line-code">${escapeHtml(line.text)}</span></div>`;
  }
  const cls = line.type === 'del' ? 'line-deleted' : line.type === 'add' ? 'line-added' : '';
  const marker = line.type === 'del' ? '−' : line.type === 'add' ? '+' : ' ';
  return [
    `<div class="code-row ${cls}">`,
    `<span class="line-no old">${line.oldNo ?? ''}</span>`,
    `<span class="line-no new">${line.newNo ?? ''}</span>`,
    `<span class="line-marker">${marker}</span>`,
    `<span class="line-code">${renderLine(line)}</span>`,
    `</div>`,
  ].join('');
}

function renderTree(files) {
  const host = document.getElementById('file-tree');
  host.innerHTML = '';
  const root = buildTree(files);
  renderTreeNode(root, host);
  applyTreeFilter(document.getElementById('tree-filter').value);
}

function renderTreeNode(node, container) {
  const children = [...node.children.values()].sort((a, b) => {
    if (a.file != null && b.file == null) return 1;
    if (a.file == null && b.file != null) return -1;
    return a.name.localeCompare(b.name);
  });
  for (const child of children) {
    if (child.file != null) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `tree-file ${child.file.status}`;
      button.dataset.path = child.file.path.toLowerCase();
      button.dataset.target = `file-${child.file.index}`;
      button.title = child.file.path;
      button.innerHTML = [
        `<span class="tree-icon">${fileIcon(child.name)}</span>`,
        `<span class="tree-name" title="${escapeHtml(child.file.path)}">${escapeHtml(child.name)}</span>`,
      ].join('');
      button.addEventListener('click', () => scrollToFile(child.file.index));
      container.appendChild(button);
      continue;
    }

    const wrap = document.createElement('div');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tree-dir';
    button.dataset.path = `${child.path.toLowerCase()}/`;
    button.title = child.path;
    button.innerHTML = [
      '<span class="tree-chevron">▾</span>',
      `<span class="tree-name" title="${escapeHtml(child.path)}">${escapeHtml(child.name)}</span>`,
    ].join('');
    const childrenHost = document.createElement('div');
    childrenHost.className = 'tree-children';
    button.addEventListener('click', () => {
      const collapsed = childrenHost.classList.toggle('collapsed');
      button.querySelector('.tree-chevron').textContent = collapsed ? '▸' : '▾';
    });
    wrap.append(button, childrenHost);
    container.appendChild(wrap);
    renderTreeNode(child, childrenHost);
  }
}

function scrollToFile(index) {
  const target = document.getElementById(`file-${index}`);
  if (target == null) return;
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  document.querySelectorAll('.tree-file.active').forEach((el) => el.classList.remove('active'));
  const button = document.querySelector(`.tree-file[data-target="file-${index}"]`);
  button?.classList.add('active');
}

function applyTreeFilter(value) {
  const query = value.trim().toLowerCase();
  const files = [...document.querySelectorAll('.tree-file')];
  for (const el of files) {
    el.classList.toggle('filtered-out', !fuzzyMatch(query, el.dataset.path));
  }
  for (const el of document.querySelectorAll('.tree-dir')) {
    const anyVisible = files.some(
      (file) => !file.classList.contains('filtered-out') && file.dataset.path.startsWith(el.dataset.path)
    );
    el.classList.toggle('filtered-out', !anyVisible);
  }
}

if (page === 'home') initHome();
if (page === 'view') initView();
