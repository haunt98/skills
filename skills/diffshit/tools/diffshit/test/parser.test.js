const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const http = require('node:http');

const fixture = path.join(
  '/private/var/folders/nd/mj5_76351r588mn63g1k6kp00000gn/T/opencode',
  'diffshit-fixture'
);

async function checkApi(parsePatch) {
  const request = (url) =>
    new Promise((resolve, reject) => {
      http.get(url, (response) => {
        let body = '';
        response.on('data', (chunk) => { body += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      }).on('error', reject);
    });

  const base = 'http://127.0.0.1:2803';
  const query = new URLSearchParams({ repo: fixture, range: 'HEAD~1...HEAD', mode: 'auto' });
  const diff = await request(`${base}/api/diff?${query}`);
  assert.equal(diff.status, 200);
  assert.equal(parsePatch(diff.body).length, 3);

  const info = await request(`${base}/api/repo?${new URLSearchParams({ repo: fixture })}`);
  assert.equal(info.status, 200);
  assert.equal(JSON.parse(info.body).name, 'diffshit-fixture');

  const refs = await request(`${base}/api/refs?${new URLSearchParams({ repo: fixture })}`);
  assert.equal(refs.status, 200);
  const refData = JSON.parse(refs.body);
  assert.ok(refData.branches.some((branch) => branch.name === 'main'));
  assert.equal(refData.commits.length, 2);
  assert.match(refData.commits[0].subject, /second/);

  const fonts = await request(`${base}/api/fonts`);
  assert.equal(fonts.status, 200);
  const fontFamilies = JSON.parse(fonts.body).families;
  assert.ok(Array.isArray(fontFamilies));
  assert.ok(!fontFamilies.some((family) => /^Symbols Nerd/i.test(family)));
  assert.ok(!fontFamilies.includes('MonoLisaText'));

  const home = await request(`${base}/`);
  assert.equal(home.status, 200);
  assert.match(home.body, /Browse…/);
  assert.match(home.body, /Two refs/);
  assert.doesNotMatch(home.body, /The Pierre Computer Company/);
  assert.doesNotMatch(home.body, /Recent repositories/);
  assert.doesNotMatch(home.body, /Try the bundled clone/);
  assert.doesNotMatch(home.body, /View code changes from any local git repository/);
  assert.doesNotMatch(home.body, /diffshub\.com\/org\/repo/);

  const viewer = await request(`${base}/view?${query}`);
  assert.equal(viewer.status, 200);
  assert.match(viewer.body, /file-tree/);
  assert.match(viewer.body, /diff-content/);
  assert.match(viewer.body, /docs-theme-bootstrap/);
  assert.match(viewer.body, /theme-list/);
}

async function main() {
  const { parsePatch, buildTree, buildSplitRows } = await import('../src/parser.mjs');

  const patch = execFileSync('git', ['-C', fixture, 'diff', 'HEAD~1...HEAD'], {
    encoding: 'utf8',
  });
  const files = parsePatch(patch);

  assert.equal(files.length, 3);
  assert.deepEqual(
    files.map((file) => file.path),
    ['a.txt', 'src/extra.js', 'src/main.js']
  );
  assert.deepEqual(
    files.map((file) => file.status),
    ['modified', 'added', 'modified']
  );
  assert.equal(files[0].additions, 1);
  assert.equal(files[0].deletions, 1);
  assert.equal(files[1].hunks[0].lines[0].newNo, 1);
  assert.equal(files[2].hunks[0].lines[0].type, 'ctx');
  assert.equal(files[2].hunks[0].lines[1].type, 'add');

  const root = buildTree(files);
  assert.ok(root.children.has('src'));
  assert.ok(root.children.get('src').children.has('extra.js'));

  const splitRows = buildSplitRows(files[0].hunks[0]);
  assert.equal(splitRows.length, 1);
  assert.equal(splitRows[0].left.type, 'del');
  assert.equal(splitRows[0].right.type, 'add');

  await checkApi(parsePatch);
}

main().catch(() => {
  process.exitCode = 1;
});
