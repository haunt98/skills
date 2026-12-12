const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const opentype = require('opentype.js');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const HOST = process.env.DIFFSHIT_HOST || '127.0.0.1';
const PORT = Number(process.env.DIFFSHIT_PORT || 2803);
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BUFFER = 64 * 1024 * 1024;
const GIT_TIMEOUT_MS = 60_000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const HOST_IS_WILDCARD = HOST === '0.0.0.0' || HOST === '::' || HOST === '';
const ALLOWED_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function hostnameOf(value) {
  const candidate = value.includes(':') && !value.startsWith('[') ? `[${value}]` : value;
  try {
    return new URL(`http://${candidate}`).hostname.toLowerCase();
  } catch {
    return '';
  }
}

if (HOST_IS_WILDCARD) {
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      const hostname = hostnameOf(address.address);
      if (hostname !== '' && hostname !== '0.0.0.0' && hostname !== '[::]') {
        ALLOWED_HOSTNAMES.add(hostname);
      }
    }
  }
} else {
  const hostname = hostnameOf(HOST);
  if (hostname !== '') ALLOWED_HOSTNAMES.add(hostname);
}

function isAllowedAuthority(authority) {
  let url;
  try {
    url = new URL(`http://${authority}`);
  } catch {
    return false;
  }
  if (url.username !== '' || url.password !== '') return false;
  return ALLOWED_HOSTNAMES.has(url.hostname.toLowerCase()) &&
    (url.port === '' || url.port === String(PORT));
}

function isTrustedRequest(request) {
  if (request.headers['sec-fetch-site'] === 'cross-site') return false;
  if (!isAllowedAuthority(request.headers.host || '')) return false;
  const origin = request.headers.origin;
  if (origin == null || origin === '') return true;
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && isAllowedAuthority(url.host);
  } catch {
    return false;
  }
}

const server = http.createServer(async (request, response) => {
  try {
    if (!isTrustedRequest(request)) {
      sendText(response, 403, 'Forbidden');
      return;
    }
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(request, response, url);
      return;
    }
    serveStatic(url.pathname, response);
  } catch (error) {
    sendText(response, 500, error instanceof Error ? error.message : 'Unknown error');
  }
});

function serveStatic(pathname, response) {
  let relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (path.extname(relativePath) === '') {
    const htmlPath = path.join(PUBLIC_DIR, `${relativePath}.html`);
    if (fs.existsSync(htmlPath) && fs.statSync(htmlPath).isFile()) {
      relativePath = `${relativePath}.html`;
    }
  }
  const filePath = path.resolve(PUBLIC_DIR, relativePath);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    sendText(response, 403, 'Forbidden');
    return;
  }

  fs.stat(filePath, (error, stats) => {
    if (error != null || !stats.isFile()) {
      sendText(response, 404, 'Not found');
      return;
    }
    response.writeHead(200, {
      'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(filePath).pipe(response);
  });
}

async function handleApi(request, response, url) {
  if (url.pathname === '/api/repo' && request.method === 'GET') {
    await handleRepoInfo(response, url);
    return;
  }
  if (url.pathname === '/api/refs' && request.method === 'GET') {
    await handleRefs(response, url);
    return;
  }
  if (url.pathname === '/api/fonts' && request.method === 'GET') {
    await handleFonts(response);
    return;
  }
  if (url.pathname === '/api/pick-directory' && request.method === 'POST') {
    await handlePickDirectory(response);
    return;
  }
  if (url.pathname === '/api/diff' && request.method === 'GET') {
    await handleDiff(response, url);
    return;
  }
  sendJson(response, 404, { error: 'Unknown endpoint' });
}

async function handleRefs(response, url) {
  const repo = url.searchParams.get('repo') || '';
  const validation = validateRepoInput(repo);
  if (validation.error != null) {
    sendJson(response, 400, { error: validation.error });
    return;
  }

  try {
    const [inside, refs, commits] = await Promise.all([
      runGit(repo, ['rev-parse', '--is-inside-work-tree']),
      safeGitLines(repo, [
        'for-each-ref', '--sort=-creatordate',
        '--format=%(objectname:short)%09%(refname)', 'refs/heads', 'refs/tags',
      ]),
      safeGitLines(repo, [
        'log', '--max-count=50', '--date=short', '--format=%h%x09%ad%x09%s',
      ]),
    ]);
    if (inside.stdout.trim() !== 'true') {
      sendJson(response, 400, { error: 'Not a git work tree' });
      return;
    }
    const branches = [];
    const tags = [];
    for (const line of refs.split('\n')) {
      if (line.trim() === '') continue;
      const [hash, refname] = line.split('\t');
      if (refname.startsWith('refs/heads/')) {
        branches.push({ name: refname.slice('refs/heads/'.length), hash: hash || '' });
      } else if (refname.startsWith('refs/tags/')) {
        tags.push({ name: refname.slice('refs/tags/'.length), hash: hash || '' });
      }
    }
    sendJson(response, 200, {
      ok: true,
      branches,
      tags,
      commits: parseCommitLines(commits),
    });
  } catch (error) {
    sendJson(response, 400, { error: gitErrorMessage(error) });
  }
}

let cachedFonts = null;
let pendingFonts = null;

async function handleFonts(response) {
  try {
    const families = await installedFontFamilies();
    sendJson(response, 200, { ok: true, families });
  } catch (error) {
    sendJson(response, 500, { error: error instanceof Error ? error.message : 'Unknown error' });
  }
}

async function installedFontFamilies() {
  if (cachedFonts != null) return cachedFonts;
  if (pendingFonts != null) return pendingFonts;
  pendingFonts = loadFontFamilies().then((families) => {
    cachedFonts = families;
    return families;
  }).finally(() => {
    pendingFonts = null;
  });
  return pendingFonts;
}

function isMonospaceFont(filePath) {
  try {
    const font = opentype.parse(fs.readFileSync(filePath));
    if (font.tables?.post?.isFixedPitch === 1) return true;
    const widths = ['i', 'm', 'W', '0', ' '].map((char) => font.charToGlyph(char)?.advanceWidth);
    return widths.every((width) => width != null && Math.abs(width - widths[0]) < 0.5);
  } catch {
    return false;
  }
}

async function loadFontFamilies() {
  const families = new Set();
  if (process.platform === 'darwin') {
    const userFontsDir = path.join(os.homedir(), 'Library', 'Fonts') + path.sep;
    try {
      const { stdout } = await execFileAsync('system_profiler', ['SPFontsDataType', '-json'], {
        timeout: 30_000,
        maxBuffer: 16 * 1024 * 1024,
      });
      const parsed = JSON.parse(stdout);
      for (const item of parsed.SPFontsDataType ?? []) {
        if (typeof item.path !== 'string' || !item.path.startsWith(userFontsDir)) continue;
        const candidates = (item.typefaces ?? [])
          .map((face) => String(face.family ?? '').trim())
          .filter((family) => family !== '' && !family.startsWith('.') && !/^Symbols Nerd/i.test(family));
        if (candidates.length === 0 || !isMonospaceFont(item.path)) continue;
        for (const family of candidates) families.add(family);
      }
    } catch {}
    return [...families].sort((a, b) => a.localeCompare(b));
  }
  try {
    const { stdout } = await execFileAsync('fc-list', ['--format=%{family}\n'], {
      timeout: 15_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    for (const line of stdout.split('\n')) {
      for (const name of line.split(',')) {
        const family = name.trim();
        if (family !== '' && !family.startsWith('.')) families.add(family);
      }
    }
  } catch {}
  return [...families].sort((a, b) => a.localeCompare(b));
}

async function handlePickDirectory(response) {
  if (process.platform !== 'darwin') {
    sendJson(response, 400, { error: 'Directory picker is only available on macOS' });
    return;
  }
  try {
    const result = await execFileAsync('osascript', [
      '-e',
      'POSIX path of (choose folder with prompt "Select a git repository")',
    ], { timeout: 300_000 });
    sendJson(response, 200, { path: result.stdout.trim() });
  } catch (error) {
    const stderr = String(error?.stderr || '');
    if (stderr.includes('-128') || /cancel/i.test(stderr)) {
      sendJson(response, 200, { cancelled: true });
      return;
    }
    sendJson(response, 400, { error: gitErrorMessage(error) });
  }
}

async function safeGitLines(repo, args) {
  try {
    return (await runGit(repo, args)).stdout;
  } catch {
    return '';
  }
}

function parseCommitLines(text) {
  return text.split('\n').filter((line) => line.trim() !== '').map((line) => {
    const [hash, date, subject] = line.split('\t');
    return { hash: hash || '', date: date || '', subject: subject || '' };
  });
}

async function handleRepoInfo(response, url) {
  const repo = url.searchParams.get('repo') || '';
  const validation = validateRepoInput(repo);
  if (validation.error != null) {
    sendJson(response, 400, { ok: false, error: validation.error });
    return;
  }

  try {
    const [inside, infoResult, branchResult] = await Promise.all([
      runGit(repo, ['rev-parse', '--is-inside-work-tree']),
      runGit(repo, ['rev-parse', '--show-toplevel', '--short', 'HEAD']),
      runGit(repo, ['rev-parse', '--abbrev-ref', 'HEAD']),
    ]);
    if (inside.stdout.trim() !== 'true') {
      sendJson(response, 400, { ok: false, error: 'Not a git work tree' });
      return;
    }
    const [topLevel, head] = infoResult.stdout.trim().split('\n');
    sendJson(response, 200, {
      ok: true,
      path: topLevel,
      name: path.basename(topLevel),
      branch: branchResult.stdout.trim(),
      head,
    });
  } catch (error) {
    sendJson(response, 400, { ok: false, error: gitErrorMessage(error) });
  }
}

async function handleDiff(response, url) {
  const repo = url.searchParams.get('repo') || '';
  const range = (url.searchParams.get('range') || '').trim();
  const mode = url.searchParams.get('mode') || 'auto';

  const validation = validateRepoInput(repo);
  if (validation.error != null) {
    sendText(response, 400, validation.error);
    return;
  }
  const rangeValidation = validateRangeInput(range);
  if (rangeValidation.error != null) {
    sendText(response, 400, rangeValidation.error);
    return;
  }
  if (!['auto', 'diff', 'show', 'worktree'].includes(mode)) {
    sendText(response, 400, 'Invalid diff mode');
    return;
  }

  try {
    const inside = await runGit(repo, ['rev-parse', '--is-inside-work-tree']);
    if (inside.stdout.trim() !== 'true') {
      sendText(response, 400, 'Not a git work tree');
      return;
    }

    const args = buildGitDiffArgs(mode, range);
    const result = await runGit(repo, args);
    response.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-DiffShit-Repo': repo,
      'X-DiffShit-Range': range,
      'X-DiffShit-Mode': mode,
      Vary: 'Accept',
    });
    response.end(result.stdout);
  } catch (error) {
    sendText(response, 400, gitErrorMessage(error));
  }
}

function validateRepoInput(repo) {
  if (repo.trim() === '') {
    return { error: 'Repository path is required' };
  }
  if (repo.includes('\0')) {
    return { error: 'Repository path contains invalid characters' };
  }
  let stats;
  try {
    stats = fs.statSync(repo);
  } catch {
    return { error: `Repository path does not exist: ${repo}` };
  }
  if (!stats.isDirectory()) {
    return { error: `Repository path is not a directory: ${repo}` };
  }
  return {};
}

function validateRangeInput(range) {
  if (range.includes('\0')) {
    return { error: 'Range contains invalid characters' };
  }
  if (range.startsWith('-')) {
    return { error: 'Range must not start with a dash' };
  }
  return {};
}

function buildGitDiffArgs(mode, range) {
  const base = [
    '-c', 'core.quotepath=false',
    '-c', 'color.ui=false',
    '-c', 'diff.noprefix=false',
  ];
  const diffOptions = [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--find-renames',
  ];
  const showOptions = [
    'show',
    '--no-ext-diff',
    '--no-textconv',
    '--no-color',
    '--format=',
    '--find-renames',
  ];

  if (mode === 'worktree') {
    return [...base, ...diffOptions];
  }
  if (mode === 'diff') {
    return [...base, ...diffOptions, ...(range === '' ? [] : [range])];
  }
  if (mode === 'show') {
    return [...base, ...showOptions, range === '' ? 'HEAD' : range];
  }
  if (range === '') {
    return [...base, ...diffOptions];
  }
  if (range.includes('..')) {
    return [...base, ...diffOptions, range];
  }
  return [...base, ...showOptions, range];
}

async function runGit(repo, args) {
  return execFileAsync('git', ['-C', repo, '-c', 'core.fsmonitor=false', ...args], {
    maxBuffer: MAX_BUFFER,
    timeout: GIT_TIMEOUT_MS,
    env: {
      ...process.env,
      GIT_PAGER: 'cat',
      PAGER: 'cat',
      GIT_OPTIONAL_LOCKS: '0',
      LC_ALL: 'C',
    },
  });
}

function gitErrorMessage(error) {
  const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : '';
  if (stderr !== '') {
    return stderr.split('\n')[0];
  }
  return error instanceof Error ? error.message : 'Git command failed';
}

function sendText(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(body);
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

server.listen(PORT, HOST, () => {
  const repoArg = process.argv[2];
  if (repoArg == null || repoArg === '') return;

  const params = new URLSearchParams({
    repo: path.resolve(repoArg),
    range: process.argv[3] || 'HEAD~1...HEAD',
    mode: process.argv[4] || 'auto',
  });
  const viewerUrl = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}/view?${params}`;
  if (process.platform === 'darwin') {
    execFile('open', [viewerUrl], () => undefined);
  }
});
