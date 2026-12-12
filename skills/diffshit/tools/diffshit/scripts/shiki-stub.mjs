function unavailable() {
  throw new Error('The Shiki highlighter backend is not bundled');
}

export function createCssVariablesTheme() {
  return unavailable();
}

export async function createHighlighterCore() {
  return unavailable();
}

export function createOnigurumaEngine() {
  return unavailable();
}

export function createJavaScriptRegexEngine() {
  return unavailable();
}

export const EncodedTokenMetadata = {};
export const INITIAL = {};
export const bundledLanguages = {};
export default {};
