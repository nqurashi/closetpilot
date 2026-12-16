import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installChrome } from '../helpers/chrome-mock.js';
import * as store from '../../extension/src/shared/storage.js';
import { DEFAULTS, KEYS, SCHEMA_VERSION } from '../../extension/src/shared/storage-keys.js';

/** @type {ReturnType<typeof installChrome>} */
let mock;
beforeEach(() => {
  mock = installChrome();
});

describe('storage schema (ENG-01)', () => {
  it('every key is cp_-prefixed, unique and has a default', () => {
    const values = Object.values(KEYS);
    expect(new Set(values).size).toBe(values.length);
    for (const k of values) {
      expect(k).toMatch(/^cp_[a-z0-9_]+$/);
      expect(k in DEFAULTS).toBe(true);
    }
  });

  it('returns defaults for unset keys, as copies', async () => {
    const a = await store.get(KEYS.ACTIVITY);
    a.push('x');
    expect(await store.get(KEYS.ACTIVITY)).toEqual([]);
    expect(await store.getMany([KEYS.USAGE, KEYS.DAILY_CAP])).toEqual({ [KEYS.USAGE]: { date: '', shares: 0 }, [KEYS.DAILY_CAP]: 4500 });
  });

  it('rejects keys that are not in the schema', async () => {
    await expect(store.get('dailyShareCount')).rejects.toThrow(/Unknown storage key/);
    await expect(store.set('licenseStatus', 'active')).rejects.toThrow(/Unknown storage key/);
    expect(() => store.onChange(['nope'], () => {})).toThrow(/Unknown storage key/);
  });

  it('notifies subscribers only for their keys', async () => {
    const fn = vi.fn();
    const off = store.onChange([KEYS.CIRCUIT], fn);
    await store.set(KEYS.USAGE, { date: 'x', shares: 1 });
    expect(fn).not.toHaveBeenCalled();
    await store.set(KEYS.CIRCUIT, { until: 5 });
    expect(fn).toHaveBeenCalledWith({ [KEYS.CIRCUIT]: { until: 5 } });
    off();
    await store.set(KEYS.CIRCUIT, null);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('migrate stamps the schema version once', async () => {
    expect(await store.migrate()).toBe(SCHEMA_VERSION);
    expect(mock.data[KEYS.SCHEMA_VERSION]).toBe(SCHEMA_VERSION);
    expect(await store.migrate()).toBe(SCHEMA_VERSION);
  });
});
