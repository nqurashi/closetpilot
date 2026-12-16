// Generic queue runner: every bulk marketplace action runs through it (PACE-01).
// Pacing, micro-breaks, daily cap, CAPTCHA pause, rate-limit circuit breaker, missing-selector pause and Stop
// are implemented once here. Engines only describe what to do per item, using the gated `ctx` helpers.
import { resolveAll } from '../../selectors/registry.js';
import { humanClick, injectCaptchaToken, setNativeInputValue } from './actions.js';
import { waitForGone, waitForSelector } from './dom.js';
import { Emitter } from './emitter.js';
import {
  CapReachedError,
  CircuitOpenError,
  QueueBusyError,
  RiskNotAcknowledgedError,
  StoppedError,
  isError,
} from './errors.js';
import { MICRO_BREAK, PACE_SCALE, SHARE_DELAY, STEP_DELAY, humanDelayMs, microBreakMs, sleep as realSleep } from './pacing.js';

/** A run owned by another tab is considered dead after this long without a heartbeat. */
export const STALE_MS = 3 * 60 * 1000;
const HEARTBEAT_MS = 60 * 1000;
const ACTIVE = ['running', 'paused'];

/**
 * @typedef {object} QueueState
 * @property {string} id
 * @property {string} owner tab instance id
 * @property {string} type job type, e.g. "poshmark.selfShare"
 * @property {string} label human label
 * @property {'running' | 'paused' | 'done' | 'stopped' | 'error' | 'interrupted'} status
 * @property {string} reason machine reason for paused/stopped ("captcha", "selector_missing", "cap_reached", "circuit", "user", "error")
 * @property {string} message human message for the current status
 * @property {number} index next item index
 * @property {number} total
 * @property {number} done items acted on
 * @property {number} skipped items skipped (e.g. below the profit floor)
 * @property {number} startedAt
 * @property {number} updatedAt
 */

/**
 * @typedef {{ outcome: 'done' | 'skipped', text?: string }} ItemResult
 * `done` counts as a paced marketplace action; `skipped` touched nothing on the marketplace.
 */

/**
 * @typedef {object} QueueContext
 * @property {AbortSignal} signal
 * @property {(def: import('../../selectors/registry.js').SelectorDef, opts?: { timeoutMs?: number, root?: Document | Element }) => Promise<Element>} find
 * @property {(def: import('../../selectors/registry.js').SelectorDef, root?: ParentNode) => Element[]} findAll
 * @property {(el: Element) => Promise<void>} click paced, gated human click
 * @property {(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => Promise<void>} setValue
 * @property {(count?: number) => Promise<import('../../shared/messages.js').UsageReply & { allowed: boolean }>} consumeShare
 * @property {(el: Element, timeoutMs?: number) => Promise<boolean>} waitGone true once el is removed or hidden
 * @property {(ms: number) => Promise<void>} wait
 * @property {(text: string, level?: import('./activity.js').ActivityLevel) => void} log
 * @property {(text: string) => void} status
 */

/**
 * @typedef {object} Job
 * @property {string} type
 * @property {string} label
 * @property {any[]} items
 * @property {(item: any, ctx: QueueContext, index: number) => Promise<ItemResult>} process
 * @property {{ minMs: number, maxMs: number }} [delay] between actions (default 2.5 to 6.5 s)
 * @property {{ every: number, minMs: number, maxMs: number }} [microBreak] (default 45 to 90 s every 100)
 */

/**
 * @typedef {object} QueueDeps
 * @property {string} owner
 * @property {() => Promise<QueueState | null>} load
 * @property {(state: QueueState) => Promise<void>} persist
 * @property {(count: number) => Promise<import('../../shared/messages.js').UsageReply & { allowed: boolean }>} consumeShare
 * @property {() => Promise<{ until: number, status: number } | null>} getCircuit
 * @property {() => Promise<boolean>} riskAcknowledged
 * @property {(text: string, level?: import('./activity.js').ActivityLevel) => void} log
 * @property {(ms: number, signal?: AbortSignal) => Promise<void>} [sleep]
 * @property {() => number} [random]
 * @property {() => number} [now]
 */

/**
 * @typedef {{
 *   id: string, level: 'error' | 'warning' | 'info', title: string, text: string, plan?: 'free' | 'pro',
 *   action?: { label: string, tab: string, focus?: string }, link?: { label: string, href: string },
 * }} QueueAlert
 * @typedef {{
 *   state: QueueState,
 *   status: { phase: 'run' | 'wait' | 'break' | 'paused', text: string, remainingMs?: number },
 *   usage: import('../../shared/messages.js').UsageReply,
 *   alert: QueueAlert,
 *   clearAlert: string,
 * }} QueueEvents
 */

/** @extends {Emitter<QueueEvents>} */
export class QueueRunner extends Emitter {
  /** @param {QueueDeps} deps */
  constructor(deps) {
    super();
    this.deps = deps;
    this.sleep = deps.sleep ?? realSleep;
    this.random = deps.random ?? Math.random;
    this.now = deps.now ?? Date.now;
    /** @type {QueueState | null} */
    this.state = null;
    /** @type {AbortController | null} */
    this.ctrl = null;
    /** @type {string} */
    this.pauseReason = '';
    /** Why the controller was aborted: "user" or "circuit". */
    this.haltReason = '';
    /** @type {(() => void) | null} */
    this.resumeWaiter = null;
    /** @type {{ until: number, status: number } | null} */
    this.circuit = null;
    /** @type {ReturnType<typeof setInterval> | undefined} */
    this.heartbeat = undefined;
    /** @type {QueueState | null} */
    this.recovered = null;
  }

  /** Current run, or the last known run (including one recovered from a previous page). */
  get lastState() {
    return this.state ?? this.recovered;
  }

  get running() {
    return Boolean(this.state && ACTIVE.includes(this.state.status));
  }

  /**
   * Called once at page load: a run this tab left active died with the previous page.
   * @returns {Promise<QueueState | null>}
   */
  async recover() {
    const prev = await this.deps.load();
    if (prev && ACTIVE.includes(prev.status) && (prev.owner === this.deps.owner || this.now() - prev.updatedAt > STALE_MS)) {
      const state = {
        ...prev,
        status: /** @type {const} */ ('interrupted'),
        reason: 'page_closed',
        message: `Stopped when the page was closed or reloaded (${prev.index} / ${prev.total}).`,
        updatedAt: this.now(),
      };
      await this.deps.persist(state);
      this.recovered = state;
      this.emit('state', state);
      return state;
    }
    this.recovered = prev;
    if (prev) this.emit('state', prev);
    return prev;
  }

  /**
   * Start a job. Resolves with the final state when the job ends; rejects at once if it cannot start.
   * @param {Job} job
   * @returns {Promise<QueueState>}
   */
  async start(job) {
    if (this.running) throw new QueueBusyError();
    const prev = await this.deps.load();
    if (prev && ACTIVE.includes(prev.status) && prev.owner !== this.deps.owner && this.now() - prev.updatedAt < STALE_MS) {
      throw new QueueBusyError('Automation is already running in another tab. Stop it there first.');
    }
    if (!(await this.deps.riskAcknowledged())) throw new RiskNotAcknowledgedError();
    const circuit = await this.deps.getCircuit();
    if (circuit && circuit.until > this.now()) throw new CircuitOpenError(circuit);

    this.ctrl = new AbortController();
    this.pauseReason = '';
    this.circuit = null;
    this.haltReason = '';
    const t = this.now();
    this.state = {
      id: `${t.toString(36)}-${Math.floor(this.random() * 1e6).toString(36)}`,
      owner: this.deps.owner,
      type: job.type,
      label: job.label,
      status: 'running',
      reason: '',
      message: `${job.label}: starting`,
      index: 0,
      total: job.items.length,
      done: 0,
      skipped: 0,
      startedAt: t,
      updatedAt: t,
    };
    ['selector', 'error', 'cap', 'busy'].forEach((id) => this.emit('clearAlert', id));
    this.emit('state', this.state);
    await this.persist();
    this.deps.log(`Started: ${job.label} (${job.items.length} items)`);
    this.heartbeat = setInterval(() => void this.persist(), HEARTBEAT_MS);
    return this.run(job);
  }

  /** Stop at once: pending waits are cancelled and no further click happens (PACE-14). */
  stop() {
    if (!this.running || !this.ctrl) return;
    this.haltReason = 'user';
    this.ctrl.abort();
  }

  /**
   * Pause before the next marketplace action.
   * @param {string} reason
   * @param {string} message
   */
  pause(reason, message) {
    if (!this.running || !this.state || this.pauseReason) return;
    this.pauseReason = reason;
    this.update({ status: 'paused', reason, message });
    this.emit('status', { phase: 'paused', text: message });
  }

  /**
   * Resume a paused run. With `onlyReason`, resume only if paused for that reason (e.g. CAPTCHA solved).
   * @param {string} [onlyReason]
   */
  resume(onlyReason) {
    if (!this.pauseReason || (onlyReason && this.pauseReason !== onlyReason) || !this.state) return;
    this.pauseReason = '';
    this.update({ status: 'running', reason: '', message: `${this.state.label}: resumed` });
    ['selector', 'error'].forEach((id) => this.emit('clearAlert', id));
    this.deps.log('Resumed');
    const w = this.resumeWaiter;
    this.resumeWaiter = null;
    w?.();
  }

  /**
   * Hand a 2Captcha token to the page while this run is paused for a CAPTCHA (PACE-07). Not an action of the
   * run itself: it answers the challenge that paused it. Returns the number of response fields written.
   * @param {string} token
   * @returns {number}
   */
  submitCaptchaToken(token) {
    if (this.pauseReason !== 'captcha' || typeof token !== 'string' || !token) return 0;
    return injectCaptchaToken(token);
  }

  /**
   * Rate-limit circuit breaker tripped: halt the run immediately (PACE-09).
   * @param {{ until: number, status: number }} state
   */
  tripCircuit(state) {
    this.circuit = state;
    if (this.running && this.ctrl) {
      this.haltReason = 'circuit';
      this.ctrl.abort();
    }
  }

  // ---------------------------------------------------------------------------------------------

  /** @param {Job} job */
  async run(job) {
    const ctx = this.context();
    const delay = job.delay ?? SHARE_DELAY;
    const mb = job.microBreak ?? MICRO_BREAK;
    let actions = 0;
    try {
      while (this.state && this.state.index < job.items.length) {
        await this.gate();
        const i = this.state.index;
        let result;
        try {
          this.emit('status', { phase: 'run', text: `${job.label}: item ${i + 1} of ${job.items.length}` });
          result = await job.process(job.items[i], ctx, i);
        } catch (e) {
          if (isError(e, 'StoppedError') || isError(e, 'CapReachedError') || isError(e, 'CircuitOpenError') || isError(e, 'JobAbortError')) throw e;
          if (this.ctrl?.signal.aborted) throw new StoppedError();
          await this.pauseForError(e);
          continue; // retry the same item after Resume
        }
        if (result.outcome === 'skipped') {
          this.update({ skipped: this.state.skipped + 1, index: i + 1 });
          if (result.text) this.deps.log(result.text, 'skip');
        } else {
          actions++;
          this.update({ done: this.state.done + 1, index: i + 1 });
          if (result.text) this.deps.log(result.text, 'success');
        }
        await this.persist();
        if (this.state.index >= job.items.length) break;
        if (result.outcome === 'done') {
          if (actions % mb.every === 0) await this.microBreak(mb);
          else await this.pacedWait(delay);
        } else {
          await this.sleep(150, this.ctrl?.signal);
        }
      }
      return this.finish('done', '', `${job.label}: finished. ${this.state?.done ?? 0} done, ${this.state?.skipped ?? 0} skipped.`);
    } catch (e) {
      if (isError(e, 'CapReachedError')) {
        this.emit('alert', { id: 'cap', level: 'warning', title: 'Daily limit reached', text: e.message, plan: /** @type {'free' | 'pro'} */ (e.usage.plan) });
        return this.finish('stopped', 'cap_reached', e.message);
      }
      if (isError(e, 'CircuitOpenError') || this.haltReason === 'circuit') {
        const msg = 'Rate limit detected: automation halted for a 15 minute cooldown.';
        return this.finish('stopped', 'circuit', msg);
      }
      if (isError(e, 'StoppedError')) return this.finish('stopped', 'user', 'Stopped by you.');
      const msg = e instanceof Error ? e.message : String(e);
      this.emit('alert', { id: 'error', level: isError(e, 'JobAbortError') ? 'warning' : 'error', title: 'Automation stopped', text: msg });
      return this.finish('error', 'error', msg);
    }
  }

  /** @returns {QueueContext} */
  context() {
    const signal = /** @type {AbortController} */ (this.ctrl).signal;
    return {
      signal,
      find: (def, opts = {}) => waitForSelector(def, { ...opts, signal }),
      findAll: (def, root) => resolveAll(def, root),
      click: async (el) => {
        await this.gate();
        await this.sleep(humanDelayMs(STEP_DELAY.minMs, STEP_DELAY.maxMs, this.random) * PACE_SCALE, signal);
        await this.gate();
        humanClick(el);
      },
      setValue: async (el, value) => {
        await this.gate();
        setNativeInputValue(el, value);
      },
      consumeShare: async (count = 1) => {
        const usage = await this.deps.consumeShare(count);
        this.emit('usage', usage);
        if (!usage.allowed) throw new CapReachedError(usage);
        return usage;
      },
      waitGone: (el, timeoutMs) => waitForGone(el, { timeoutMs, signal }),
      wait: (ms) => this.sleep(ms, signal),
      log: (text, level) => this.deps.log(text, level),
      status: (text) => this.emit('status', { phase: 'run', text }),
    };
  }

  /** Throws if stopped or the breaker tripped; waits while paused. */
  async gate() {
    const signal = this.ctrl?.signal;
    if (!signal || signal.aborted) throw new StoppedError();
    if (this.circuit && this.circuit.until > this.now()) throw new CircuitOpenError(this.circuit);
    while (this.pauseReason) {
      await new Promise((resolve, reject) => {
        this.resumeWaiter = () => resolve(undefined);
        signal.addEventListener('abort', () => reject(new StoppedError()), { once: true });
      });
    }
    if (signal.aborted) throw new StoppedError();
  }

  /** @param {unknown} e */
  async pauseForError(e) {
    if (isError(e, 'SelectorMissingError')) {
      this.deps.log(`Missing page element: ${e.selectorName}. Paused.`, 'error');
      this.emit('alert', {
        id: 'selector',
        level: 'error',
        title: 'Page element not found',
        text: `"${e.selectorName}" was not found. The marketplace page may have changed. Paused: press Resume to retry or Stop.`,
      });
      this.pause('selector_missing', `Paused: page element "${e.selectorName}" not found.`);
    } else {
      const msg = e instanceof Error ? e.message : String(e);
      this.deps.log(`Error: ${msg}. Paused.`, 'error');
      this.emit('alert', { id: 'error', level: 'error', title: 'Something went wrong', text: `${msg}. Paused: press Resume to retry or Stop.` });
      this.pause('error', `Paused after an error: ${msg}`);
    }
    await this.persist();
    await this.gate();
  }

  /** @param {{ minMs: number, maxMs: number }} delay */
  async pacedWait(delay) {
    const ms = humanDelayMs(delay.minMs, delay.maxMs, this.random);
    this.emit('status', { phase: 'wait', text: `Next action in ${(ms / 1000).toFixed(1)}s`, remainingMs: ms });
    await this.sleep(ms * PACE_SCALE, this.ctrl?.signal);
  }

  /** @param {{ every: number, minMs: number, maxMs: number }} mb */
  async microBreak(mb) {
    let remaining = microBreakMs(this.random, mb.minMs, mb.maxMs);
    const label = `Cooldown break (${Math.round(mb.minMs / 1000)}-${Math.round(mb.maxMs / 1000)}s)`;
    this.deps.log(`${label}: ${Math.round(remaining / 1000)}s after ${mb.every} actions`, 'info');
    while (remaining > 0) {
      this.emit('status', { phase: 'break', text: `${label}: resuming in ${Math.ceil(remaining / 1000)}s`, remainingMs: remaining });
      const step = Math.min(1000, remaining);
      await this.sleep(step * PACE_SCALE, this.ctrl?.signal);
      remaining -= step;
    }
  }

  /** @param {Partial<QueueState>} patch */
  update(patch) {
    if (!this.state) return;
    this.state = { ...this.state, ...patch, updatedAt: this.now() };
    this.emit('state', this.state);
  }

  async persist() {
    if (this.state) await this.deps.persist({ ...this.state, updatedAt: this.now() });
  }

  /**
   * @param {QueueState['status']} status
   * @param {string} reason
   * @param {string} message
   */
  async finish(status, reason, message) {
    clearInterval(this.heartbeat);
    this.pauseReason = '';
    this.resumeWaiter = null;
    this.update({ status, reason, message });
    await this.persist();
    this.deps.log(message, status === 'done' ? 'success' : status === 'error' ? 'error' : 'warn');
    this.emit('status', { phase: 'run', text: message });
    return /** @type {QueueState} */ (this.state);
  }
}
