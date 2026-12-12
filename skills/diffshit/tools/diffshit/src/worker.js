import { initHighlighter, tokenizeCode } from './highlight.mjs';

self.addEventListener('message', async (event) => {
  const { id, jobs } = event.data;
  try {
    await initHighlighter();
    self.postMessage({ id, tokens: jobs.map((job) => tokenizeCode(job.code, job.lang)) });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
