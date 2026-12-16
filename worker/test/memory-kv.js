// Minimal in-memory KVNamespace for tests.
export class MemoryKV {
  constructor() {
    /** @type {Map<string, string>} */
    this.map = new Map();
  }
  /** @param {string} k */
  async get(k) {
    return this.map.get(k) ?? null;
  }
  /** @param {string} k @param {string} v */
  async put(k, v) {
    this.map.set(k, v);
  }
  /** @param {string} k */
  read(k) {
    const v = this.map.get(k);
    return v ? JSON.parse(v) : null;
  }
}
