import { escapeHtml } from './highlight.mjs';
import {
  applyTheme, subscribe, listThemes, getThemeState, setThemeMode, setThemeName,
} from './theme.mjs';
import {
  prepareDiff, setCodeViewDiff, setCodeViewStyle, setCodeViewCollapsed,
  setCodeViewDisplay, setCodeViewFont, syncCodeViewTheme,
} from './codeview.mjs';
import { setFileTreeFiles, setFileTreeFont, setFileTreeSearch } from './filetree.mjs';
import { icon, hydrateIcons } from './icons.mjs';
import { loadHighlights } from './highlights.mjs';

const page = document.querySelector('script[data-page]')?.dataset.page;

let themeControlsSync = null;
subscribe(() => {
  syncCodeViewTheme();
  themeControlsSync?.();
});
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
  let validationController = null;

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
    cancelValidation();
    hint.className = 'field-hint';
    hint.textContent = 'Enter a path or open a directory.';
    const repo = repoInput.value.trim();
    if (repo === '') {
      refs = emptyRefs();
      return;
    }
    validationTimer = window.setTimeout(async () => {
      const controller = new AbortController();
      validationController = controller;
      try {
        const [info, nextRefs] = await Promise.all([
          getRepoInfo(repo, controller.signal),
          getRefs(repo, controller.signal),
        ]);
        if (controller.signal.aborted || repoInput.value.trim() !== repo) return;
        refs = nextRefs;
        hint.className = 'field-hint ok';
        hint.textContent = `${info.name} · ${info.branch} @ ${info.head}`;
      } catch (error) {
        if (controller.signal.aborted || repoInput.value.trim() !== repo) return;
        refs = emptyRefs();
        hint.className = 'field-hint bad';
        hint.textContent = error instanceof Error ? error.message : 'Not a git repository';
      } finally {
        if (validationController === controller) validationController = null;
      }
    }, 250);
  });

  tabs.addEventListener('click', (event) => {
    const tab = event.target.closest('.compare-tab');
    if (tab != null) setActivePanel(tab.dataset.panel);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    cancelValidation();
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

  function cancelValidation() {
    window.clearTimeout(validationTimer);
    validationTimer = 0;
    if (validationController != null) {
      validationController.abort();
      validationController = null;
    }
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

async function getRefs(repo, signal) {
  const response = await fetch(`/api/refs?${new URLSearchParams({ repo })}`, { signal });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || 'Could not load refs');
  return data;
}

function matchesSearch(needle, value) {
  return value.toLowerCase().includes(needle);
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
    const needle = input.value.trim().replaceAll('\\', '/').toLowerCase();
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
      matchesSearch(needle, option.value) || matchesSearch(needle, option.meta)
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

async function getRepoInfo(repo, signal) {
  const params = new URLSearchParams({ repo });
  const response = await fetch(`/api/repo?${params}`, { signal });
  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

// ---------- Viewer page ----------

const MAX_DIFF_CHARS = 32 * 1024 * 1024;
let splitView = true;
let query = { repo: '', range: '', mode: 'auto' };
let loadController = null;
let loadGeneration = 0;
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
  setFileTreeSearch('');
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
  window.addEventListener('pagehide', () => loadController?.abort(), { once: true });
  const filter = document.getElementById('tree-filter');
  filter.addEventListener('input', (event) => {
    setFileTreeSearch(event.target.value);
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
    setCodeViewStyle(splitView);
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
    setCodeViewCollapsed(collapsed);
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

  applyDisplayOption('opt-backgrounds', 'diffshit-backgrounds', true);
  applyDisplayOption('opt-line-numbers', 'diffshit-line-numbers', true);
  applyDisplayOption('opt-word-wrap', 'diffshit-word-wrap', true);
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
    const family = fontFamilySelect.value;
    const root = document.documentElement;
    root.style.setProperty('--diffshit-font-family', family);
    root.style.setProperty('--diffshit-font-size', `${size}px`);
    root.style.setProperty('--diffshit-code-font-size', `${size - 1}px`);
    root.style.setProperty('--diffs-font-family', family);
    root.style.setProperty('--diffs-header-font-family', family);
    root.style.setProperty('--diffs-font-size', `${size}px`);
    root.style.setProperty('--diffs-line-height', `${size + 6}px`);
    root.style.setProperty('--trees-font-family-override', family);
    root.style.setProperty('--trees-font-size-override', `${size}px`);
    setCodeViewFont(family, size);
    setFileTreeFont(family, size);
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

  themeControlsSync = syncThemeControls;
  syncThemeControls();

  function refreshScrollbars() {
    const root = getComputedStyle(document.documentElement);
    const background = root.getPropertyValue('--color-background').trim();
    const foreground = root.getPropertyValue('--color-foreground').trim();
    if (background === '' || foreground === '') return;
    const style = document.documentElement.style;
    style.setProperty('--diffshit-scrollbar-track', background);
    style.setProperty('--diffshit-scrollbar-thumb', `color-mix(in srgb, ${foreground} 30%, ${background})`);
  }

  function syncThemeControls() {
    syncCodeViewTheme();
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

function codeViewDisplay() {
  const wrap = stored('diffshit-word-wrap');
  const numbers = stored('diffshit-line-numbers');
  const backgrounds = stored('diffshit-backgrounds');
  const indicator = stored('diffshit-indicator');
  return {
    overflow: wrap == null || wrap === 'true' ? 'wrap' : 'scroll',
    disableLineNumbers: numbers != null && numbers === 'false',
    disableBackground: backgrounds != null && backgrounds === 'false',
    diffIndicators: ['bars', 'classic', 'none'].includes(indicator) ? indicator : 'bars',
  };
}

function applyDisplayOption(id, key, defaultValue) {
  const input = document.getElementById(id);
  const saved = stored(key);
  input.checked = saved == null ? defaultValue : saved === 'true';
  input.addEventListener('change', () => {
    save(key, String(input.checked));
    setCodeViewDisplay(codeViewDisplay());
  });
}

function applyIndicator() {
  const saved = stored('diffshit-indicator');
  const value = ['bars', 'classic', 'none'].includes(saved) ? saved : 'bars';
  document.querySelectorAll('#indicator-style button').forEach((button) => {
    button.classList.toggle('active', button.dataset.indicator === value);
  });
  setCodeViewDisplay(codeViewDisplay());
}

function toggleStats() {
  const body = document.getElementById('stats-body');
  const button = document.getElementById('stats-toggle');
  const expanded = body.hidden;
  body.hidden = !expanded;
  button.setAttribute('aria-expanded', String(expanded));
  button.querySelector('.stats-caret').textContent = expanded ? '▾' : '▸';
}

async function loadDiff() {
  const status = document.getElementById('status-row');
  const content = document.getElementById('diff-content');
  const errorPanel = document.getElementById('error-panel');
  const generation = ++loadGeneration;
  loadController?.abort();
  const controller = new AbortController();
  loadController = controller;

  status.hidden = false;
  status.querySelector('#status-text').textContent = 'Fetching diff from git…';
  content.hidden = true;
  errorPanel.hidden = true;
  const highlightsReady = loadHighlights().catch(() => undefined);

  try {
    const params = new URLSearchParams(query);
    const response = await fetch(`/api/diff?${params}`, { signal: controller.signal });
    const text = await response.text();
    if (controller.signal.aborted || generation !== loadGeneration) return;
    if (!response.ok) {
      throw new Error(text.trim() || `Request failed (${response.status})`);
    }
    if (text.length > MAX_DIFF_CHARS) {
      throw new Error(`Diff is too large to display (over ${MAX_DIFF_CHARS / (1024 * 1024)} MB)`);
    }
    const prepared = prepareDiff(text);
    await highlightsReady;
    if (controller.signal.aborted || generation !== loadGeneration) return;
    status.hidden = true;
    content.hidden = false;
    setCodeViewDiff(content, prepared, codeViewDisplay());
    renderStats(prepared.files);
    setFileTreeFiles(prepared.files);
  } catch (error) {
    if (controller.signal.aborted || generation !== loadGeneration) return;
    status.hidden = true;
    document.getElementById('error-message').textContent =
      error instanceof Error ? error.message : String(error);
    errorPanel.hidden = false;
  } finally {
    if (loadController === controller) loadController = null;
  }
}

function renderStats(files) {
  const additions = files.reduce((sum, file) => sum + file.additions, 0);
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0);
  const lines = files.reduce((sum, file) => sum + file.lines, 0);
  document.getElementById('stat-files').textContent = `${files.length}`;
  document.getElementById('stat-additions').textContent = `+${additions}`;
  document.getElementById('stat-deletions').textContent = `−${deletions}`;
  document.getElementById('stat-lines').textContent = lines.toLocaleString('en-US');
}

if (page === 'home') initHome();
if (page === 'view') initView();
