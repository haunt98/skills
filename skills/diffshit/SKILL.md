---
name: diffshit
description: >
  Launch DiffShit, a local git diff viewer, to review changes in a local git
  repository. Use when the user wants to compare branches, tags, or commits,
  or inspect uncommitted changes in a browser.
---

# DiffShit

DiffShit is a local git diff viewer served at `http://127.0.0.1:2803`. The
server script is `tools/diffshit/server.js`, relative to this skill.

## Choose what to compare

- **Repository**: use the path the user gives; otherwise use the current working
  directory. It must be a git work tree.
- **Range**: the git ref expression to compare. When the user does not specify
  refs, compare the current branch with `master`: `master...HEAD`. If the repo
  has no `master` ref, use its base branch instead (usually `main`):
  `main...HEAD`. The server's built-in default is `HEAD~1...HEAD`, which applies
  only when no range argument is passed.
- **Mode**: `auto` by default; use `show` for a single commit and `worktree` for
  uncommitted changes only.

## Launch

Pass the repository, range, and mode to the server:

```shell
node tools/diffshit/server.js "<repo>" '<range>' <mode>
```

```shell
# Default: current branch vs master (or main when master does not exist)
node tools/diffshit/server.js "/path/to/repo" 'master...HEAD' auto

# Specific refs (merge-base comparison via A...B)
node tools/diffshit/server.js "/path/to/repo" 'v1.2.0...v1.2.1' auto

# Single commit
node tools/diffshit/server.js "/path/to/repo" HEAD show

# Uncommitted changes only
node tools/diffshit/server.js "/path/to/repo" '' worktree
```

On macOS the viewer opens in the default browser automatically. If a server is
already listening, do not start a second one; open
`http://127.0.0.1:2803/view?repo=<repo>&range=<range>&mode=<mode>` instead (or
the configured port), with the query values URL-encoded. Set `DIFFSHIT_PORT`
before starting to use a different port and `DIFFSHIT_HOST` to change the bind
address. The server accepts only local or configured hosts, so use the same
host in the URL.

Running the server with no arguments just starts it; no browser opens. Open
`http://127.0.0.1:2803` and pick the repo, refs, or working tree there.

If `tools/diffshit/node_modules` is missing, run `npm install` inside
`tools/diffshit/` first. No build step is needed to run the committed bundle;
`npm run build` rebuilds it from `src/`.
