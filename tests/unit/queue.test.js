import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueueRunner, STALE_MS } from '../../extension/src/content/lib/queue.js';
import {
  CircuitOpenError,
  QueueBusyError,
  RiskNotAcknowledgedError,
  StoppedError,
} from '../../extension/src/content/lib/errors.js';

const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * Build a runner with controllable dependencies.
 * @param {Partial<import('../../extension/src/content/lib/queue.js').QueueDeps> & { autoSleep?: boolean, limit?: number }} [over]
 */
function setup(over = {}) {
  /** @type {any[]} */
  const persisted = [];
  /** @type {Array<[string, string | undefined]>} */
  const logs = [];
  /** @type {number[]} */
  const sleeps = [];
  /** @type {Array<{ ms: number, resolve: () => void }>} */
  const pending = [];
  let shares = 0;
  const limit = over.limit ?? 50;
  const autoSleep = over.autoSleep ?? true;
  const deps = {
    owner: 'tab-a',
    load: async () => persisted.at(-1) ?? null,
    persist: async (/** @type {any} */ s) => {
      persisted.push(s);
    },
    consumeShare: async (/** @type {number} */ n) => {
      if (shares + n > limit) return { date: 'd', shares, limit, plan: 'free', allowed: false };
      shares += n;
      return { date: 'd', shares, limit, plan: 'free', allowed: true };
    },
    getCircuit: async () => null,
    riskAcknowledged: async () => true,
    log: (/** @type {string} */ t, /** @type {string | undefined} */ l) => logs.push([t, l]),
    sleep: (/** @type {number} */ ms, /** @type {AbortSignal | undefined} */ signal) => {
      sleeps.push(ms);
      if (signal?.aborted) return Promise.reject(new StoppedError());
      if (autoSleep) return Promise.resolve();
      return new Promise((resolve, reject) => {
        pending.push({ ms, resolve: () => resolve(undefined) });
        signal?.addEventListener('abort', () => reject(new StoppedError()), { once: true });
      });
    },
    now: () => 1_000_000,
    ...over,
  };
  const runner = new QueueRunner(/** @type {any} */ (deps));
  /** @type {any[]} */
  const statuses = [];
  /** @type {any[]} */
  const alerts = [];
  runner.on('status', (s) => statuses.push(s));
  runner.on('alert', (a) => alerts.push(a));
  return { runner, persisted, logs, sleeps, pending, statuses, alerts, deps };
}

/** @param {number} n */
const items = (n) => Array.from({ length: n }, (_, i) => i);

let active = /** @type {QueueRunner | null} */ (null);
afterEach(() => {
  active?.stop();
  active = null;
});

describe('queue runner: pacing (PACE-01, PACE-02, PACE-03)', () => {
  it('waits a 2.5 to 6.5 s jitter between actions and none after the last', async () => {
    const { runner, sleeps } = setup();
    const final = await runner.start({ type: 't', label: 'Test', items: items(5), process: async () => ({ outcome: 'done' }) });
    expect(final).toMatchObject({ status: 'done', done: 5, skipped: 0, index: 5 });
    expect(sleeps).toHaveLength(4);
    for (const ms of sleeps) {
      expect(ms).toBeGreaterThanOrEqual(2500);
      expect(ms).toBeLessThanOrEqual(6500);
    }
  });

  it('takes a 45 to 90 s cooldown break after action 100 with a live countdown, then resumes by itself (P1-PM-02)', async () => {
    const { runner, sleeps, statuses } = setup();
    const final = await runner.start({ type: 't', label: 'Share', items: items(105), process: async () => ({ outcome: 'done' }) });
    expect(final).toMatchObject({ status: 'done', done: 105 });
    const breakStatuses = statuses.filter((s) => s.phase === 'break');
    expect(breakStatuses.length).toBeGreaterThanOrEqual(45);
    expect(breakStatuses.length).toBeLessThanOrEqual(90);
    expect(breakStatuses[0].text).toMatch(/^Cooldown break \(45-90s\): resuming in \d+s$/);
    const breakMs = sleeps.filter((ms) => ms <= 1000).reduce((a, b) => a + b, 0);
    expect(breakMs).toBeGreaterThanOrEqual(45_000);
    expect(breakMs).toBeLessThanOrEqual(90_000);
    // 104 gaps between 105 actions: one is the break, the rest are jitter waits.
    expect(sleeps.filter((ms) => ms >= 2500)).toHaveLength(103);
  });

  it('skipped items (no marketplace action) are logged with their reason and do not get a jitter wait', async () => {
    const { runner, sleeps, logs } = setup();
    const final = await runner.start({
      type: 't',
      label: 'OTL',
      items: items(3),
      process: async (i) => (i === 1 ? { outcome: 'skipped', text: 'Skipped Item B: net -$1.30 below $15.00 floor' } : { outcome: 'done' }),
    });
    expect(final).toMatchObject({ done: 2, skipped: 1 });
    expect(logs).toContainEqual(['Skipped Item B: net -$1.30 below $15.00 floor', 'skip']);
    expect(sleeps.filter((ms) => ms >= 2500)).toHaveLength(1);
  });

  it('ctx.click waits a short human pause, then clicks', async () => {
    const { runner, sleeps } = setup();
    const btn = document.createElement('button');
    const onClick = vi.fn();
    btn.addEventListener('click', onClick);
    await runner.start({
      type: 't',
      label: 'Click',
      items: [btn],
      process: async (el, ctx) => {
        await ctx.click(el);
        return { outcome: 'done' };
      },
    });
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(sleeps[0]).toBeGreaterThanOrEqual(600);
    expect(sleeps[0]).toBeLessThanOrEqual(1400);
  });

  it('persists progress after every item', async () => {
    const { runner, persisted } = setup();
    await runner.start({ type: 't', label: 'P', items: items(3), process: async () => ({ outcome: 'done' }) });
    const indexes = persisted.filter((s) => s.status === 'running').map((s) => s.index);
    expect(indexes).toEqual(expect.arrayContaining([0, 1, 2, 3]));
    expect(persisted.at(-1)).toMatchObject({ status: 'done', index: 3 });
  });
});

describe('queue runner: safety stops', () => {
  it('Stop halts at once during a wait; no further item runs (PACE-14)', async () => {
    const { runner, pending } = setup({ autoSleep: false });
    const process = vi.fn(async () => ({ outcome: /** @type {const} */ ('done') }));
    const done = runner.start({ type: 't', label: 'S', items: items(10), process });
    await tick();
    await tick();
    expect(pending).toHaveLength(1);
    runner.stop();
    const final = await done;
    expect(final).toMatchObject({ status: 'stopped', reason: 'user', done: 1 });
    expect(process).toHaveBeenCalledTimes(1);
  });

  it('stops cleanly at the daily cap with an alert (P1-LIC-01)', async () => {
    const { runner, alerts } = setup({ limit: 2 });
    const final = await runner.start({
      type: 't',
      label: 'Share',
      items: items(5),
      process: async (_i, ctx) => {
        await ctx.consumeShare();
        return { outcome: 'done' };
      },
    });
    expect(final).toMatchObject({ status: 'stopped', reason: 'cap_reached', done: 2 });
    expect(alerts).toContainEqual(expect.objectContaining({ id: 'cap', title: 'Daily limit reached' }));
  });

  it('a tripped circuit breaker halts immediately (PACE-09)', async () => {
    const { runner } = setup({ autoSleep: false });
    const done = runner.start({ type: 't', label: 'M', items: items(10), process: async () => ({ outcome: 'done' }) });
    await tick();
    await tick();
    runner.tripCircuit({ until: 2_000_000, status: 429 });
    expect(await done).toMatchObject({ status: 'stopped', reason: 'circuit' });
  });

  it('refuses to start during a cooldown', async () => {
    const { runner } = setup({ getCircuit: async () => ({ until: 1_000_001, status: 429 }) });
    await expect(runner.start({ type: 't', label: 'x', items: [1], process: async () => ({ outcome: 'done' }) })).rejects.toBeInstanceOf(CircuitOpenError);
  });

  it('refuses to start before the safety notice is accepted', async () => {
    const { runner } = setup({ riskAcknowledged: async () => false });
    await expect(runner.start({ type: 't', label: 'x', items: [1], process: async () => ({ outcome: 'done' }) })).rejects.toBeInstanceOf(RiskNotAcknowledgedError);
  });

  it('refuses to start while another tab runs, but not when that run is stale', async () => {
    const other = { status: 'running', owner: 'tab-b', updatedAt: 1_000_000 - 1000 };
    const busy = setup({ load: async () => /** @type {any} */ (other) });
    await expect(busy.runner.start({ type: 't', label: 'x', items: [1], process: async () => ({ outcome: 'done' }) })).rejects.toBeInstanceOf(QueueBusyError);
    const stale = setup({ load: async () => /** @type {any} */ ({ ...other, updatedAt: 1_000_000 - STALE_MS - 1 }) });
    await expect(stale.runner.start({ type: 't', label: 'x', items: [1], process: async () => ({ outcome: 'done' }) })).resolves.toMatchObject({ status: 'done' });
  });
});

describe('queue runner: pauses', () => {
  it('a CAPTCHA pause blocks the next click until resumed for that reason (P1-PM-04)', async () => {
    const { runner } = setup();
    active = runner;
    const btn = document.createElement('button');
    const onClick = vi.fn();
    btn.addEventListener('click', onClick);
    const done = runner.start({
      type: 't',
      label: 'Share',
      items: [btn],
      process: async (el, ctx) => {
        runner.pause('captcha', 'CAPTCHA Detected - Solve to Resume');
        await ctx.click(el);
        return { outcome: 'done' };
      },
    });
    await tick();
    expect(runner.state?.status).toBe('paused');
    expect(onClick).not.toHaveBeenCalled();
    runner.resume('selector_missing');
    await tick();
    expect(onClick).not.toHaveBeenCalled();
    runner.resume('captcha');
    expect(await done).toMatchObject({ status: 'done' });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a missing selector pauses with its name and an alert, never throws; Resume retries the item (PACE-10, UI-08)', async () => {
    const { runner, alerts, logs } = setup();
    active = runner;
    const def = { name: 'poshmark.tile.shareButton', primary: '.cp-test-missing', fallbacks: [], pages: ['closet'], verified: null };
    let attempts = 0;
    const done = runner.start({
      type: 't',
      label: 'Share',
      items: [0],
      process: async (_i, ctx) => {
        attempts++;
        await ctx.find(def, { timeoutMs: 10 });
        return { outcome: 'done' };
      },
    });
    await new Promise((r) => setTimeout(r, 40));
    expect(runner.state).toMatchObject({ status: 'paused', reason: 'selector_missing' });
    expect(alerts.at(-1)).toMatchObject({ id: 'selector', level: 'error' });
    expect(alerts.at(-1).text).toContain('poshmark.tile.shareButton');
    expect(logs.some(([t]) => t.includes('poshmark.tile.shareButton'))).toBe(true);
    document.body.append(Object.assign(document.createElement('div'), { className: 'cp-test-missing' }));
    runner.resume();
    expect(await done).toMatchObject({ status: 'done' });
    expect(attempts).toBe(2);
    document.body.replaceChildren();
  });

  it('an unexpected error pauses with a readable alert instead of crashing', async () => {
    const { runner, alerts } = setup();
    active = runner;
    let fail = true;
    const done = runner.start({
      type: 't',
      label: 'X',
      items: [0],
      process: async () => {
        if (fail) {
          fail = false;
          throw new Error('Listing price unreadable');
        }
        return { outcome: 'done' };
      },
    });
    await tick();
    await tick();
    expect(runner.state).toMatchObject({ status: 'paused', reason: 'error' });
    expect(alerts.at(-1).text).toContain('Listing price unreadable');
    runner.resume();
    expect(await done).toMatchObject({ status: 'done' });
  });

  it('Stop also ends a paused run', async () => {
    const { runner } = setup();
    const done = runner.start({
      type: 't',
      label: 'X',
      items: [0, 1],
      process: async (_i, ctx) => {
        runner.pause('captcha', 'CAPTCHA');
        await ctx.wait(1);
        await ctx.click(document.createElement('button'));
        return { outcome: 'done' };
      },
    });
    await tick();
    runner.stop();
    expect(await done).toMatchObject({ status: 'stopped', reason: 'user' });
  });
});

describe('queue runner: recovery (UI-03)', () => {
  it("marks this tab's run as interrupted after a reload", async () => {
    const prev = { status: 'running', owner: 'tab-a', index: 12, total: 40, updatedAt: 999_000, label: 'Share' };
    const { runner, persisted } = setup({ load: async () => /** @type {any} */ (prev) });
    const out = await runner.recover();
    expect(out).toMatchObject({ status: 'interrupted', reason: 'page_closed' });
    expect(out?.message).toContain('12 / 40');
    expect(persisted.at(-1).status).toBe('interrupted');
    expect(runner.lastState?.status).toBe('interrupted');
  });

  it("leaves another tab's live run alone", async () => {
    const prev = { status: 'running', owner: 'tab-b', index: 1, total: 4, updatedAt: 999_999 };
    const { runner, persisted } = setup({ load: async () => /** @type {any} */ (prev) });
    expect(await runner.recover()).toEqual(prev);
    expect(persisted).toHaveLength(0);
  });
});
