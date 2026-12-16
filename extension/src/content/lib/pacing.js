// Human pacing math (PACE-02, PACE-03). Pure functions; the queue runner applies them.
import { StoppedError } from './errors.js';

/**
 * Time scale for every pacing wait. 1 in release builds: scripts/lib/build.mjs refuses another value when it
 * writes the store zip. The e2e build uses a small value so the suite runs in seconds with the same code path.
 */
export const PACE_SCALE = typeof __CP_PACE_SCALE__ === 'number' && __CP_PACE_SCALE__ > 0 ? __CP_PACE_SCALE__ : 1;

export const SHARE_DELAY = Object.freeze({ minMs: 2500, maxMs: 6500 });
export const MICRO_BREAK = Object.freeze({ every: 100, minMs: 45_000, maxMs: 90_000 });
/** Short human pause before a click inside one item (open modal, then pick target). */
export const STEP_DELAY = Object.freeze({ minMs: 600, maxMs: 1400 });

/**
 * Bell-shaped random delay in [minMs, maxMs]: mean of three uniforms (Irwin-Hall), never a fixed interval.
 * @param {number} minMs
 * @param {number} maxMs
 * @param {() => number} [random]
 */
export function humanDelayMs(minMs, maxMs, random = Math.random) {
  const bell = (random() + random() + random()) / 3;
  return Math.round(minMs + bell * (maxMs - minMs));
}

/**
 * Uniform micro-break length in [minMs, maxMs].
 * @param {() => number} [random]
 * @param {number} [minMs]
 * @param {number} [maxMs]
 */
export function microBreakMs(random = Math.random, minMs = MICRO_BREAK.minMs, maxMs = MICRO_BREAK.maxMs) {
  return Math.round(minMs + random() * (maxMs - minMs));
}

/**
 * Abortable sleep.
 * @param {number} ms
 * @param {AbortSignal} [signal]
 * @returns {Promise<void>}
 */
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new StoppedError());
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new StoppedError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
