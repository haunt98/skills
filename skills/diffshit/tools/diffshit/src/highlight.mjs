import { createHighlighter } from '@pierre/highlights/core';
import { cssVariables, getFontStyle } from '@pierre/highlights/themes';

import go from '@pierre/highlights/langs/go';
import lua from '@pierre/highlights/langs/lua';
import python from '@pierre/highlights/langs/python';
import shellscript from '@pierre/highlights/langs/shellscript';

const LANG_MODULES = [go, lua, python, shellscript];

export const TOKEN_PREFIX = '--diffs-token-';

const EXTENSIONS = new Map([
  ['go', 'go'],
  ['lua', 'lua'],
  ['py', 'python'], ['pyw', 'python'],
  ['sh', 'shellscript'], ['bash', 'shellscript'], ['zsh', 'shellscript'], ['fish', 'shellscript'],
]);

let highlighter = null;
let ready = null;

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function initHighlighter() {
  if (ready == null) {
    ready = createHighlighter({ langs: LANG_MODULES, themes: [cssVariables], warnings: false }).then((instance) => {
      highlighter = instance;
      return instance;
    }).catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

export function isReady() {
  return highlighter != null;
}

export function langForPath(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot === -1) return null;
  return EXTENSIONS.get(name.slice(dot + 1).toLowerCase()) ?? null;
}

export function tokenizeCode(code, lang) {
  if (highlighter == null || lang == null) return null;
  try {
    const result = highlighter.codeToTokens(code, {
      lang,
      theme: cssVariables,
      cssVariablePrefix: TOKEN_PREFIX,
      tokenizeMaxLineLength: 0,
    });
    return result.tokens.map((line) => line.map((token) => ({
      content: token.content,
      color: token.color,
      fontStyle: getFontStyle(token),
    })));
  } catch {
    return null;
  }
}

export function assignTokens(entries, lines) {
  entries.forEach((line, index) => {
    line.tokens = lines?.[index] ?? null;
  });
}

export function tokenizeHunk(hunk, lang) {
  const entries = hunk.lines.filter((line) => line.type !== 'meta');
  for (const line of hunk.lines) line.tokens = null;
  if (entries.length === 0) return;
  assignTokens(entries, tokenizeCode(entries.map((line) => line.text).join('\n'), lang));
}

export function renderTokens(tokens, fallback = '') {
  if (tokens == null || tokens.length === 0) return escapeHtml(fallback);
  return tokens.map((token) => {
    const text = escapeHtml(token.content);
    if (text === '') return '';
    const color = token.color;
    const fontStyle = token.fontStyle ?? getFontStyle(token);
    if (color == null && fontStyle == null) return text;
    const declarations = [];
    if (color != null) declarations.push(`color:${color}`);
    if (fontStyle != null) declarations.push(`font-style:${fontStyle}`);
    return `<span style="${declarations.join(';')}">${text}</span>`;
  }).join('');
}
