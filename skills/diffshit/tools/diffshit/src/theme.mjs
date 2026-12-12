import { createThemeCollection, createThemeController } from '@pierre/theming';
import { colorUtils, normalizeThemeColors } from '@pierre/theming/color';
import { themes as zedThemes, toCSS } from '@pierre/highlights/themes';
import { normalizeTheme } from 'shiki/core';
import { TOKEN_PREFIX } from './highlight.mjs';
import { THEMES } from './themes.generated.mjs';

const MODE_KEY = 'theme';
const LIGHT_KEY = 'diffshub-light-theme';
const DARK_KEY = 'diffshub-dark-theme';
const BOOTSTRAP_KEY = 'diffshub-theme-bootstrap';
const STYLE_ID = 'diffshit-token-vars';

const catalog = {
  ...createThemeCollection({
    themes: THEMES.map(([name, colorScheme, displayName, collection, load]) => ({
      name,
      colorScheme,
      displayName,
      collection,
      load: async () => normalizeTheme((await load()).default),
    })),
  }),
  defaultLightThemeName: 'pierre-light-soft',
  defaultDarkThemeName: 'pierre-dark-soft',
};

const zedByName = new Map(zedThemes.map((theme) => [theme.id ?? theme.name, theme]));

function getStored(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function setStored(key, value) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Storage is optional.
  }
}

const controller = createThemeController({
  catalog,
  defaultMode: 'system',
  preloadInactive: true,
  onResolutionError() {},
  persistence: {
    load() {
      const mode = getStored(MODE_KEY);
      const light = getStored(LIGHT_KEY);
      const dark = getStored(DARK_KEY);
      if (mode == null && light == null && dark == null) return null;
      return {
        mode: mode === 'light' || mode === 'dark' || mode === 'system' ? mode : 'system',
        lightThemeName: light != null && catalog.hasTheme(light) ? light : catalog.defaultLightThemeName,
        darkThemeName: dark != null && catalog.hasTheme(dark) ? dark : catalog.defaultDarkThemeName,
      };
    },
    save(selection) {
      setStored(MODE_KEY, selection.mode);
      setStored(LIGHT_KEY, selection.lightThemeName);
      setStored(DARK_KEY, selection.darkThemeName);
    },
  },
});

const chromeCache = new WeakMap();
const tokenCache = new WeakMap();

function readableOn(background, foreground) {
  if (foreground == null || foreground === '') return undefined;
  const composite = colorUtils.compositeOverBg(foreground, background) ?? foreground;
  const fgLuminance = colorUtils.relativeLuminance(composite);
  const bgLuminance = colorUtils.relativeLuminance(background);
  if (fgLuminance == null || bgLuminance == null) return foreground;
  return colorUtils.contrastRatio(bgLuminance, fgLuminance) >= 4.5 ? foreground : undefined;
}

export function deriveChromeTokens(theme) {
  if (theme == null) return undefined;
  if (chromeCache.has(theme)) return chromeCache.get(theme);
  const colors = theme.colors ?? {};
  const normalized = normalizeThemeColors(theme).colors ?? {};
  const sidebar = normalized['sideBar.background'];
  const foreground = colorUtils.pickReadableForeground(sidebar, [
    colors['sideBar.foreground'], colors['editor.foreground'], theme.fg,
  ]);
  if (foreground == null) {
    chromeCache.set(theme, undefined);
    return undefined;
  }
  const editor = normalized['editor.background'] ?? sidebar;
  const editorFg = normalized['editor.foreground'] ?? foreground;
  const base = sidebar ?? 'transparent';
  const muted = readableOn(sidebar, colors.descriptionForeground) ?? colorUtils.deriveMutedFg(foreground, sidebar);
  const opaque = `color-mix(in srgb, ${foreground} 22%, ${sidebar ?? 'transparent'})`;
  const dark = colorUtils.isDarkSurface(sidebar, foreground);
  const separator = editor == null || colorUtils.surfacesMatch(editor, sidebar)
    ? opaque
    : `color-mix(in srgb, ${editorFg} 22%, ${editor})`;
  const tokens = Object.freeze({
    additionFg: dark ? '#34d399' : '#047857',
    background: sidebar ?? `color-mix(in srgb, ${foreground} 7%, ${base})`,
    border: `color-mix(in srgb, ${foreground} 20%, transparent)`,
    borderOpaque: opaque,
    deletionFg: dark ? '#fb7185' : '#be123c',
    fg: foreground,
    mutedFg: muted,
    ring: foreground,
    scrollbarThumb: editor == null ? undefined
      : colorUtils.isDarkSurface(editor, editorFg)
        ? `color-mix(in lab, ${editor} 80%, white)`
        : `color-mix(in lab, ${editor} 85%, black)`,
    scrollbarTrack: editor ?? undefined,
    separator,
    surface: `color-mix(in srgb, ${foreground} 7%, ${base})`,
    surfaceBorder: `color-mix(in srgb, ${foreground} 18%, ${base})`,
    surfaceHover: `color-mix(in srgb, ${foreground} 14%, ${base})`,
    surfaceSelected: `color-mix(in srgb, ${foreground} 20%, ${base})`,
    surfaceShadow: `0 8px 16px color-mix(in srgb, ${foreground} 8%, transparent), 0 2px 4px color-mix(in srgb, ${foreground} 5%, transparent)`,
  });
  chromeCache.set(theme, tokens);
  return tokens;
}

export function chromeMapping(tokens, theme) {
  const colors = normalizeThemeColors(theme).colors ?? {};
  const sidebar = typeof colors['sideBar.background'] === 'string' && colors['sideBar.background'] !== ''
    ? colors['sideBar.background']
    : undefined;
  if (tokens == null) {
    return sidebar == null ? {} : { backgroundColor: sidebar };
  }
  const fg = tokens.fg;
  const base = sidebar ?? 'transparent';
  const out = {};
  if (sidebar != null) out.backgroundColor = sidebar;
  out.color = fg;
  out['--color-foreground'] = fg;
  out['--foreground'] = fg;
  out['--color-muted-foreground'] = tokens.mutedFg;
  out['--muted-foreground'] = tokens.mutedFg;
  out['--color-border'] = tokens.border;
  out['--border'] = tokens.border;
  out['--color-border-opaque'] = tokens.borderOpaque;
  out['--border-opaque'] = tokens.borderOpaque;
  out['--diffshub-card-bg'] = `color-mix(in srgb, ${fg} 6%, ${base})`;
  out['--diffshub-card-hover-bg'] = `color-mix(in srgb, ${fg} 12%, ${base})`;
  out['--diffshub-card-border'] = `color-mix(in srgb, ${fg} 12%, ${base})`;
  out['--diffshub-popover-bg'] = tokens.surface;
  out['--diffshub-popover-fg'] = fg;
  out['--diffshub-popover-muted-fg'] = tokens.mutedFg;
  out['--diffshub-popover-hover-bg'] = tokens.surfaceHover;
  out['--diffshub-popover-selected-bg'] = tokens.surfaceSelected;
  out['--diffshub-popover-border'] = tokens.surfaceBorder;
  out['--diffshub-popover-shadow'] = tokens.surfaceShadow;
  out['--diffshub-annotation-bg'] = tokens.surface;
  out['--diffshub-annotation-fg'] = fg;
  out['--diffshub-annotation-border'] = tokens.surfaceBorder;
  out['--diffshub-annotation-hover-border'] = `color-mix(in srgb, ${fg} 28%, ${base})`;
  out['--diffshub-annotation-shadow'] = tokens.surfaceShadow;
  out['--color-popover'] = tokens.surface;
  out['--popover'] = tokens.surface;
  out['--color-popover-foreground'] = fg;
  out['--popover-foreground'] = fg;
  out['--color-card'] = tokens.surface;
  out['--card'] = tokens.surface;
  out['--color-card-foreground'] = fg;
  out['--card-foreground'] = fg;
  out['--color-background'] = tokens.background;
  out['--background'] = tokens.background;
  out['--color-accent'] = tokens.surfaceHover;
  out['--color-accent-foreground'] = fg;
  out['--accent-foreground'] = fg;
  out['--color-secondary'] = tokens.surfaceHover;
  out['--secondary'] = tokens.surfaceHover;
  out['--color-secondary-foreground'] = fg;
  out['--secondary-foreground'] = fg;
  out['--color-input'] = tokens.surfaceHover;
  out['--input'] = tokens.surfaceHover;
  out['--color-muted'] = tokens.surfaceHover;
  out['--muted'] = tokens.surfaceHover;
  out['--color-primary'] = fg;
  out['--primary'] = fg;
  out['--color-primary-foreground'] = tokens.background;
  out['--primary-foreground'] = tokens.background;
  out['--color-ring'] = tokens.ring;
  out['--ring'] = tokens.ring;
  out['--diffshub-comment-add-fg'] = tokens.additionFg;
  out['--diffshub-comment-del-fg'] = tokens.deletionFg;
  out['--diffshub-diff-separator'] = tokens.separator;
  if (tokens.scrollbarThumb != null) out['--diffshub-scrollbar-thumb-bg'] = tokens.scrollbarThumb;
  if (tokens.scrollbarTrack != null) out['--diffshub-scrollbar-track-bg'] = tokens.scrollbarTrack;
  return out;
}

const ANSI_KEYS = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'].flatMap(
  (name) => {
    const title = name[0].toUpperCase() + name.slice(1);
    return [
      [name, `terminal.ansi${title}`],
      [`bright-${name}`, `terminal.ansiBright${title}`],
    ];
  }
);

const DECORATIONS = [
  ['addition', 'gitDecoration.addedResourceForeground', 'terminal.ansiGreen', '#0dbe4e', '#5ecc71'],
  ['deletion', 'gitDecoration.deletedResourceForeground', 'terminal.ansiRed', '#ff2e3f', '#ff6762'],
  ['modified', 'gitDecoration.modifiedResourceForeground', 'terminal.ansiBlue', '#009fff', '#69b1ff'],
];

export function themeTokenStyle(theme) {
  if (theme == null) return {};
  if (tokenCache.has(theme)) return tokenCache.get(theme);
  const zed = zedByName.get(theme.name);
  const out = {};
  if (zed != null) {
    for (const declaration of toCSS(zed, { cssVariablePrefix: TOKEN_PREFIX, fontStyle: true }).split(';')) {
      const colon = declaration.indexOf(':');
      if (colon < 0) continue;
      const key = declaration.slice(0, colon).trim();
      const value = declaration.slice(colon + 1).trim();
      out[key] = value === 'inherit' ? theme.fg : value;
    }
  }
  out[`${TOKEN_PREFIX}foreground`] ??= theme.fg;
  out[`${TOKEN_PREFIX}background`] ??= theme.bg;
  out['--diffs-foreground'] ??= theme.fg;
  out['--diffs-background'] ??= theme.bg;
  for (const [name, key] of ANSI_KEYS) {
    const value = theme.colors?.[key];
    if (value != null && value !== '') out[`--diffs-ansi-${name}`] ??= value;
  }
  for (const [kind, gitKey, ansiKey, light, dark] of DECORATIONS) {
    out[`--diffs-${kind}-color-override`] = theme.colors?.[gitKey]
      ?? theme.colors?.[ansiKey]
      ?? (theme.type === 'light' ? light : dark);
  }
  tokenCache.set(theme, out);
  return out;
}

function styleDeclarations(entries) {
  return entries.map(([key, value]) => `${key}:${value}`).join(';');
}

function applyBootstrap(style, themeName, scheme) {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(style)) {
    if (typeof value === 'string' || typeof value === 'number') {
      root.style.setProperty(key.replace(/^backgroundColor$/, 'background-color'), String(value));
    }
  }
  let cache = { version: 2 };
  try {
    const raw = getStored(BOOTSTRAP_KEY);
    if (raw != null) {
      const parsed = JSON.parse(raw);
      if (parsed?.version === 2) cache = { ...parsed, version: 2 };
    }
  } catch {
    // Ignore malformed caches.
  }
  cache[scheme] = { style, themeName };
  setStored(BOOTSTRAP_KEY, JSON.stringify(cache));
}

function applyTokenVariables(light, dark, scheme) {
  const lightStyle = themeTokenStyle(light);
  const darkStyle = themeTokenStyle(dark);
  const current = scheme === 'dark' ? darkStyle : lightStyle;
  const declarations = [];
  for (const key of new Set([...Object.keys(lightStyle), ...Object.keys(darkStyle)])) {
    const a = lightStyle[key];
    const b = darkStyle[key];
    const isColor = !/-(?:font-style|font-weight|text-decoration)$/.test(key);
    const value = isColor && a != null && b != null ? `light-dark(${a}, ${b})` : (current[key] ?? a ?? b);
    if (value != null) declarations.push([key, value]);
  }
  let element = document.getElementById(STYLE_ID);
  if (element == null) {
    element = document.createElement('style');
    element.id = STYLE_ID;
    document.head.appendChild(element);
  }
  element.textContent = `:root{${styleDeclarations(declarations)}}`;
}

let lastSignature = '';
const appliedListeners = new Set();

export function onThemeApplied(listener) {
  appliedListeners.add(listener);
  return () => appliedListeners.delete(listener);
}

export function applyTheme() {
  const state = controller.getState();
  const theme = state.resolvedTheme;
  if (theme == null) return false;
  const scheme = state.resolvedColorScheme;
  const signature = `${scheme}:${state.lightThemeName}:${state.darkThemeName}:${theme.name}`;

  let light = controller.resolver.getResolvedTheme(state.lightThemeName);
  let dark = controller.resolver.getResolvedTheme(state.darkThemeName);
  if (light == null || dark == null) {
    for (const name of [state.lightThemeName, state.darkThemeName]) {
      if (controller.resolver.getResolvedTheme(name) != null) continue;
      controller.resolver.resolveTheme(name).then(() => {
        lastSignature = '';
        applyTheme();
      }).catch(() => {});
    }
    light ??= theme;
    dark ??= theme;
  }

  if (signature === lastSignature) return true;
  lastSignature = signature;

  const chrome = deriveChromeTokens(theme);
  const style = chromeMapping(chrome, theme);
  applyBootstrap(style, theme.name, scheme);

  applyTokenVariables(light, dark, scheme);

  const root = document.documentElement;
  root.classList.remove('light', 'dark');
  root.classList.add(scheme);
  document.getElementById('diffshub-theme-bootstrap-style')?.remove();
  root.dataset.theme = theme.name;
  root.style.colorScheme = scheme;
  for (const listener of appliedListeners) listener();
  return true;
}

export function listThemes() {
  const entries = catalog.getThemes().map((descriptor) => ({
    name: descriptor.name,
    displayName: descriptor.displayName ?? descriptor.name,
    colorScheme: descriptor.colorScheme,
    collection: descriptor.collection,
  }));
  const order = new Map(entries.map((theme, index) => [theme.name, index]));
  entries.sort((a, b) => {
    if (a.colorScheme !== b.colorScheme) return a.colorScheme === 'light' ? -1 : 1;
    const aPierre = a.name.startsWith('pierre-') ? 0 : 1;
    const bPierre = b.name.startsWith('pierre-') ? 0 : 1;
    if (aPierre !== bPierre) return aPierre - bPierre;
    if (aPierre === 0) return order.get(a.name) - order.get(b.name);
    return a.name.localeCompare(b.name);
  });
  return entries;
}

export function getResolvedTheme() {
  return controller.getState().resolvedTheme;
}

export function getThemeState() {
  const state = controller.getState();
  return {
    mode: state.mode,
    lightThemeName: state.lightThemeName,
    darkThemeName: state.darkThemeName,
    resolvedColorScheme: state.resolvedColorScheme,
    resolvedThemeName: state.resolvedTheme?.name,
  };
}

export function setThemeMode(mode) {
  controller.setColorMode(mode);
}

export function setThemeName(name) {
  const descriptor = catalog.getTheme(name);
  if (descriptor == null) return;
  controller.setThemeNameForScheme(descriptor.colorScheme, name);
  controller.setColorMode(descriptor.colorScheme);
}

export function subscribe(listener) {
  return controller.subscribe(() => {
    applyTheme();
    listener();
  });
}
