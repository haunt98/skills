# DiffShit

A minimal local-git diff viewer with a FileTree sidebar and a CodeView-style
diff pane. It reads diffs from any local git repository instead of fetching
from GitHub.

## Run

```bash
node server.js
# or: npm start
```

Open http://127.0.0.1:2803. Node.js and `git` must be on `PATH`. The first run
needs `npm install` to fetch the Pierre diffs, trees, highlighting, and theming packages;
`npm start` rebuilds the browser bundle from `src/` before starting the server.
The build is production-only: it sets `NODE_ENV=production`, strips console and
debugger statements, generates `src/themes.generated.mjs` from the installed
Pierre and Catppuccin themes, and copies `highlights.wasm` from the
`@pierre/highlights` version resolved by `@pierre/diffs`.

The server binds to `127.0.0.1` only. Override with `DIFFSHIT_HOST` and
`DIFFSHIT_PORT` if needed.

## Use

1. Enter an absolute path to a git work tree (e.g. `/Users/you/src/my-repo`), or
   click **Browse…** to open a native macOS directory picker. Relative paths
   resolve against the server's working directory.
2. Choose what to compare:
   - **Two refs** — searchable pickers for branches, tags, and the 50 most
     recent commits. Type any ref into Base and Head; comparison is fixed to
     GitHub's default `A...B` (merge base).
   - **Single commit** — picker for a commit hash, branch, or tag (`git show`).
   - **Working tree** — uncommitted changes only.
3. Click **Open diff** to open the viewer.

You can also launch straight into a diff from the command line:

```bash
node server.js /path/to/repo 'v1.2.0...v1.2.1' auto
```

Without arguments the server just starts. With a path, the range defaults to
`HEAD~1...HEAD` and the mode to `auto`; on macOS the viewer opens in the
default browser automatically.

The viewer uses a diffshub-style shell: a filterable FileTree with file icons
and a Diff Stats panel on the left, and a CodeView pane with unified/split
rendering, per-file collapse, line numbers, and collapsed unchanged regions.
The header icons switch view mode, collapse files, pick a theme, and open
display settings for backgrounds, line numbers, word wrap, and indicator style.
The file-tree toggle lives in the tree header; the tree can be resized by
dragging its right edge (the width is remembered), double-clicking the edge
resets it to the default width, and hovering a file shows its full path.

Theming and highlighting follow DiffsHub: `@pierre/theming` provides a catalog
of ten Pierre themes and four Catppuccin themes (14 total) with an
Auto/Light/Dark mode, and `@pierre/highlights` tokenizes Go, Lua, Python, and
shell files; other files render as plain text. The theme picker also offers a
local font family and size. Tokenization uses the `@pierre/highlights` WASM
lexers served as `/highlights.wasm`; browsers without WebAssembly render plain
text. Token colors come from the selected theme through `--diffs-token-*` CSS
variables emitted as `light-dark()` values, so switching themes recolors code
without re-tokenizing. Chrome and diff decoration colors are derived from theme
colors, and a cached pre-hydration bootstrap prevents a flash of the wrong
theme.

## API

- `GET /api/repo?repo=<path>` — validate a repo; returns name, branch, HEAD.
- `GET /api/refs?repo=<path>` — branches, tags, and recent commits for the
  comparison pickers.
- `GET /api/fonts` — monospace font families from `~/Library/Fonts` on macOS,
  detected from glyph metrics with `opentype.js`, for the theme font picker.
- `POST /api/pick-directory` — native macOS folder chooser; returns the path
  (or `{ cancelled: true }`).
- `GET /api/diff?repo=<path>&range=<range>&mode=<mode>` — returns a unified
  diff as `text/plain`.

Git is invoked without a shell (`execFile`/`spawn`), refs starting with `-` are
rejected, and paths are validated before use. Diff output is streamed and
capped at 32 MB. Static assets are revalidated with `ETag`/`Last-Modified` and
compressed with Brotli or Gzip when the browser accepts it.

## Tests

```bash
npm test
```

The test covers theme tokens and the viewer shell. Diff parsing and syntax
highlighting are provided by `@pierre/diffs`.
