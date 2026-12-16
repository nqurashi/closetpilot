// Minimal typed event emitter used inside one content-script world.

/** @template {Record<string, any>} E */
export class Emitter {
  constructor() {
    /** @type {Map<keyof E, Set<(data: any) => void>>} */
    this.map = new Map();
  }

  /**
   * @template {keyof E} K
   * @param {K} type
   * @param {(data: E[K]) => void} fn
   * @returns {() => void} unsubscribe
   */
  on(type, fn) {
    if (!this.map.has(type)) this.map.set(type, new Set());
    this.map.get(type)?.add(fn);
    return () => this.map.get(type)?.delete(fn);
  }

  /**
   * @template {keyof E} K
   * @param {K} type
   * @param {E[K]} data
   */
  emit(type, data) {
    for (const fn of this.map.get(type) ?? []) {
      try {
        fn(data);
      } catch {
        // A broken listener must never stop the queue.
      }
    }
  }
}
