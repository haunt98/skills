function detachText(text) {
  if (text.length <= 1000) return text;
  return text.split('').join('');
}

export function fileLineCount(file) {
  let max = 0;
  for (const hunk of file.hunks) {
    const end = hunk.newCount === 0 ? hunk.newStart : hunk.newStart + hunk.newCount - 1;
    if (end > max) max = end;
  }
  return max;
}

export function parsePatch(text) {
  const lines = text.split('\n');
  const files = [];
  let current = null;
  let hunk = null;
  let oldLine = 0;
  let newLine = 0;

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      const paths = parseDiffGitHeader(line);
      current = {
        path: paths.newPath === '/dev/null' ? paths.oldPath : paths.newPath || paths.oldPath || '(unknown)',
        oldPath: paths.oldPath,
        newPath: paths.newPath,
        status: 'modified',
        hunks: [],
        additions: 0,
        deletions: 0,
        binary: false,
      };
      files.push(current);
      hunk = null;
      continue;
    }
    if (current == null) continue;

    if (line.startsWith('--- ')) {
      current.oldPath = stripPath(line.slice(4));
      continue;
    }
    if (line.startsWith('+++ ')) {
      current.newPath = stripPath(line.slice(4));
      continue;
    }
    if (line.startsWith('rename from ')) {
      current.status = 'renamed';
      current.oldPath = line.slice('rename from '.length);
      continue;
    }
    if (line.startsWith('rename to ')) {
      current.newPath = line.slice('rename to '.length);
      continue;
    }
    if (line.startsWith('new file mode ')) {
      current.status = 'added';
      continue;
    }
    if (line.startsWith('deleted file mode ')) {
      current.status = 'deleted';
      continue;
    }
    if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      current.binary = true;
      continue;
    }
    if (line.startsWith('@@')) {
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
      if (match != null) {
        oldLine = Number(match[1]);
        newLine = Number(match[3]);
        hunk = {
          header: line,
          section: match[5].trim(),
          oldStart: Number(match[1]),
          oldCount: match[2] === undefined ? 1 : Number(match[2]),
          newStart: Number(match[3]),
          newCount: match[4] === undefined ? 1 : Number(match[4]),
          lines: [],
        };
        current.hunks.push(hunk);
      }
      continue;
    }
    if (hunk == null) continue;

    if (line.startsWith('\\ No newline at end of file')) {
      hunk.lines.push({ type: 'meta', text: detachText(line.slice(1)), oldNo: null, newNo: null });
      continue;
    }
    const marker = line[0];
    if (marker === ' ' || marker === '+' || marker === '-') {
      const entry = {
        type: marker === '+' ? 'add' : marker === '-' ? 'del' : 'ctx',
        text: detachText(line.slice(1)),
        oldNo: marker === '+' ? null : oldLine,
        newNo: marker === '-' ? null : newLine,
      };
      hunk.lines.push(entry);
      if (marker === '+') {
        current.additions += 1;
        newLine += 1;
      } else if (marker === '-') {
        current.deletions += 1;
        oldLine += 1;
      } else {
        oldLine += 1;
        newLine += 1;
      }
    }
  }

  for (const file of files) {
    if (file.oldPath === '/dev/null') file.status = 'added';
    if (file.newPath === '/dev/null') file.status = 'deleted';
    if (file.oldPath === '/dev/null') file.path = stripPath(file.newPath);
    if (file.newPath === '/dev/null') file.path = stripPath(file.oldPath);
    if (file.path.includes('\t')) file.path = file.path.split('\t')[0];
  }
  return files;
}

export function buildTree(files) {
  const root = { name: '', path: '', file: null, children: new Map() };
  files.forEach((file, index) => {
    const parts = file.path.split('/');
    let node = root;
    parts.forEach((part, position) => {
      const childPath = parts.slice(0, position + 1).join('/');
      if (!node.children.has(part)) {
        node.children.set(part, {
          name: part,
          path: childPath,
          file: position === parts.length - 1 ? { ...file, index } : null,
          children: new Map(),
        });
      }
      node = node.children.get(part);
    });
  });
  return root;
}

export function buildSplitRows(hunk) {
  const rows = [];
  let index = 0;
  while (index < hunk.lines.length) {
    const line = hunk.lines[index];
    if (line.type === 'ctx' || line.type === 'meta') {
      rows.push({ left: line, right: line });
      index += 1;
      continue;
    }
    const deletions = [];
    const additions = [];
    while (index < hunk.lines.length) {
      const current = hunk.lines[index];
      if (current.type === 'del') deletions.push(current);
      else if (current.type === 'add') additions.push(current);
      else break;
      index += 1;
    }
    const count = Math.max(deletions.length, additions.length);
    for (let offset = 0; offset < count; offset += 1) {
      rows.push({ left: deletions[offset] || null, right: additions[offset] || null });
    }
  }
  return rows;
}

function parseDiffGitHeader(line) {
  const match = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
  if (match == null) return { oldPath: '', newPath: '' };
  return { oldPath: unquotePath(match[1]), newPath: unquotePath(match[2]) };
}

function stripPath(value) {
  let result = value.trim();
  const tabIndex = result.indexOf('\t');
  if (tabIndex !== -1) result = result.slice(0, tabIndex);
  if (result.startsWith('a/') || result.startsWith('b/')) result = result.slice(2);
  return unquotePath(result);
}

function unquotePath(value) {
  if (!value.startsWith('"') || !value.endsWith('"')) return value;
  return value.slice(1, -1).replace(/\\([0-7]{3}|.)/g, (_match, group) => {
    if (/^[0-7]{3}$/.test(group)) return String.fromCharCode(parseInt(group, 8));
    return group;
  });
}
