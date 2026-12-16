// Free tier: 1 CSV backup per local day (LIC-02, owner default for Q5). Pro: unlimited.
import { planOf } from '../shared/entitlements.js';
import * as store from '../shared/storage.js';
import { KEYS } from '../shared/storage-keys.js';
import { localDateKey } from '../shared/time.js';
import { createLock } from './lock.js';

const withLock = createLock();

/** @param {() => Date} [now] */
export function consumeCsv(now = () => new Date()) {
  return withLock(async () => {
    const { [KEYS.LICENSE]: license, [KEYS.FREE_CSV_DATE]: used } = await store.getMany([KEYS.LICENSE, KEYS.FREE_CSV_DATE]);
    const plan = planOf(license);
    if (plan === 'pro') return { allowed: true, plan };
    const today = localDateKey(now());
    if (used === today) return { allowed: false, plan, message: 'The free plan includes 1 CSV backup per day. Unlock Pro for unlimited backups.' };
    await store.set(KEYS.FREE_CSV_DATE, today);
    return { allowed: true, plan };
  });
}
