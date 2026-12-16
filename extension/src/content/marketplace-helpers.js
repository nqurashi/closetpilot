// Content entry (dist: content/marketplace-helpers.js). Creates the shared per-tab runtime:
// pacing queue, CAPTCHA watcher, rate-limit listener, activity feed, selector diagnostics.
import { POSHMARK_LIST, pageType as poshmarkPage } from '../selectors/poshmark.js';
import { createRuntime } from './lib/runtime.js';

const g = /** @type {any} */ (globalThis);
if (!g.ClosetPilot?.runtime) {
  g.ClosetPilot = {
    ...(g.ClosetPilot ?? {}),
    runtime: createRuntime({ marketplace: 'poshmark', selectors: POSHMARK_LIST, pageType: poshmarkPage }),
  };
}
