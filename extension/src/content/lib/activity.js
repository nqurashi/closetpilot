// Activity feed (UI-07): actions, skips with reason and net value, warnings. Persisted, newest last, capped.
import { ACTIVITY_MAX, KEYS } from '../../shared/storage-keys.js';

/** @typedef {'info' | 'success' | 'skip' | 'warn' | 'error'} ActivityLevel */
/** @typedef {{ ts: number, level: ActivityLevel, text: string }} ActivityEntry */

export class ActivityLog {
  /**
   * @param {{ get: (k: string) => Promise<any>, set: (k: string, v: any) => Promise<void> }} store
   * @param {(entry: ActivityEntry) => void} onAdd
   * @param {() => number} [now]
   */
  constructor(store, onAdd, now = Date.now) {
    this.store = store;
    this.onAdd = onAdd;
    this.now = now;
    /** @type {Promise<unknown>} */
    this.writes = Promise.resolve();
  }

  /**
   * @param {string} text plain text (rendered with textContent)
   * @param {ActivityLevel} [level]
   */
  add(text, level = 'info') {
    const entry = { ts: this.now(), level, text: String(text).slice(0, 500) };
    this.onAdd(entry);
    this.writes = this.writes.then(async () => {
      const list = /** @type {ActivityEntry[]} */ (await this.store.get(KEYS.ACTIVITY));
      list.push(entry);
      await this.store.set(KEYS.ACTIVITY, list.slice(-ACTIVITY_MAX));
    }).catch(() => {});
    return entry;
  }

  /** @returns {Promise<ActivityEntry[]>} */
  async list() {
    await this.writes;
    return this.store.get(KEYS.ACTIVITY);
  }

  async clear() {
    await this.writes;
    await this.store.set(KEYS.ACTIVITY, []);
  }
}
