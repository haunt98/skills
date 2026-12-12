import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shikiStub = path.join(root, 'scripts', 'shiki-stub.mjs');

await build({
  absWorkingDir: root,
  entryPoints: ['src/main.js'],
  bundle: true,
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  format: 'iife',
  logLevel: 'warning',
  minify: true,
  outfile: 'public/app.js',
  plugins: [
    {
      name: 'stub-shiki',
      setup(build) {
        build.onResolve({ filter: /^shiki\/(?:langs|textmate|wasm|engine\/.+)$/ }, () => ({ path: shikiStub }));
      },
    },
  ],
  target: 'es2022',
});
