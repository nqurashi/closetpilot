// Serialises async read-modify-write sections inside the service worker (two tabs can message at once).

/** @returns {<T>(fn: () => Promise<T>) => Promise<T>} */
export function createLock() {
  /** @type {Promise<unknown>} */
  let tail = Promise.resolve();
  return (fn) => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => {});
    return run;
  };
}
