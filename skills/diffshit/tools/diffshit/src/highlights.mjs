import { init } from '@pierre/highlights/core';

export * from '@pierre/highlights/core';

let loading = null;

export function loadHighlights() {
  if (loading == null) {
    loading = fetch('/highlights.wasm')
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load highlights.wasm (${response.status})`);
        return response.arrayBuffer();
      })
      .then((buffer) => WebAssembly.compile(buffer))
      .then((module) => {
        init(module);
      })
      .catch((error) => {
        loading = null;
        throw error;
      });
  }
  return loading;
}
