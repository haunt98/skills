import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

process.env.NODE_ENV = 'production';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const diffsDir = path.dirname(path.dirname(fileURLToPath(import.meta.resolve('@pierre/diffs'))));
const topHighlightsDir = path.dirname(path.dirname(fileURLToPath(import.meta.resolve('@pierre/highlights'))));
const nestedHighlightsDir = path.join(diffsDir, 'node_modules', '@pierre', 'highlights');
const highlightsDir = await fs.access(path.join(nestedHighlightsDir, 'dist', 'core.js')).then(
  () => nestedHighlightsDir,
  () => topHighlightsDir,
);
const highlightsCore = path.join(highlightsDir, 'dist', 'core.js');
const highlightsWasm = path.join(highlightsDir, 'dist', 'highlights.wasm');
const shikiStub = path.join(root, 'scripts', 'shiki-stub.mjs');
const themesStub = path.join(root, 'scripts', 'themes-stub.mjs');
const highlightsThemesLoaderStub = path.join(root, 'scripts', 'highlights-themes-loader-stub.mjs');
const highlightsWrapper = path.join(root, 'src', 'highlights.mjs');
const consoleNoop = '__consoleNoop';
const consoleNoopFile = path.join(root, 'scripts', 'console-noop.mjs');
const consoleMethods = [
  'assert', 'clear', 'count', 'countReset', 'debug', 'dir', 'dirxml', 'error',
  'group', 'groupCollapsed', 'groupEnd', 'info', 'log', 'table', 'time',
  'timeEnd', 'timeLog', 'trace', 'warn',
];
const defines = {
  'process.env.NODE_ENV': '"production"',
};
for (const method of consoleMethods) {
  defines[`console.${method}`] = consoleNoop;
}

const { pierreThemes, shikiThemes } = await import('@pierre/theming/themes');
const pierreThemeList = pierreThemes.getThemes();
const catppuccinThemeList = shikiThemes.getThemes().filter((theme) => theme.name.startsWith('catppuccin-'));
if (pierreThemeList.length !== 10) throw new Error(`Expected 10 Pierre themes, found ${pierreThemeList.length}`);
if (catppuccinThemeList.length !== 4) throw new Error(`Expected 4 Catppuccin themes, found ${catppuccinThemeList.length}`);
const selectedThemes = [...pierreThemeList, ...catppuccinThemeList];

const themeSource = [
  'export const THEMES = [',
  ...selectedThemes.map((theme) => {
    if (theme.collection !== 'pierre' && theme.collection !== 'shiki') {
      throw new Error(`Unsupported theme collection "${theme.collection}"`);
    }
    const packageName = theme.collection === 'pierre' ? '@pierre/theme' : '@shikijs/themes';
    const displayName = theme.displayName ?? theme.name;
    return `  [${JSON.stringify(theme.name)}, ${JSON.stringify(theme.colorScheme)}, ${JSON.stringify(displayName)}, ${JSON.stringify(theme.collection)}, () => import(${JSON.stringify(`${packageName}/${theme.name}`)})],`;
  }),
  '];',
  '',
].join('\n');

await fs.writeFile(path.join(root, 'src', 'themes.generated.mjs'), themeSource);

await build({
  absWorkingDir: root,
  entryPoints: ['src/main.js'],
  bundle: true,
  define: defines,
  drop: ['console', 'debugger'],
  format: 'iife',
  inject: [consoleNoopFile],
  logLevel: 'warning',
  minify: true,
  outfile: 'public/app.js',
  plugins: [
    {
      name: 'stub-themes',
      setup(build) {
        build.onResolve({ filter: /^@pierre\/theming\/themes$/ }, () => ({ path: themesStub }));
        build.onResolve({ filter: /^@pierre\/highlights\/themes\/loader$/ }, () => ({ path: highlightsThemesLoaderStub }));
        build.onResolve({ filter: /^@pierre\/highlights\/core$/ }, () => ({ path: highlightsCore }));
        build.onResolve({ filter: /^@pierre\/highlights$/ }, () => ({ path: highlightsWrapper }));
      },
    },
    {
      name: 'stub-shiki',
      setup(build) {
        build.onResolve({ filter: /^shiki\/(?:langs|textmate|wasm|engine\/.+)$/ }, () => ({ path: shikiStub }));
      },
    },
  ],
  sourcemap: false,
  target: 'es2022',
});

const bundle = await fs.readFile(path.join(root, 'public', 'app.js'), 'utf8');
const consoleCall = /console\.(?:assert|clear|count|debug|dir|error|group|info|log|table|time|trace|warn)\b/;
if (consoleCall.test(bundle) || /\bdebugger\b/.test(bundle)) {
  throw new Error('Production bundle contains console or debugger statements');
}

await fs.mkdir(path.join(root, 'public'), { recursive: true });
await fs.copyFile(
  highlightsWasm,
  path.join(root, 'public', 'highlights.wasm'),
);
