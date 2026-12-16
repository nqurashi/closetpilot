import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MSG, onMessages, onMessageType } from '../../extension/src/shared/messaging.js';

/** @type {Array<(msg: any, sender: any, respond: (r: any) => void) => boolean>} */
let listeners = [];

beforeEach(() => {
  listeners = [];
  vi.stubGlobal('chrome', { runtime: { onMessage: { addListener: (/** @type {any} */ fn) => listeners.push(fn) } } });
});

/** @param {any} msg */
function dispatch(msg) {
  return new Promise((resolve) => {
    const keepOpen = listeners[0](msg, {}, resolve);
    if (!keepOpen) setTimeout(() => resolve('no-async-reply'), 0);
  });
}

describe('shared messaging', () => {
  it('message names are unique and cp-prefixed', () => {
    const values = Object.values(MSG);
    expect(new Set(values).size).toBe(values.length);
    for (const v of values) expect(v).toMatch(/^CP_[A-Z_]+$/);
  });

  it('replies with handler data', async () => {
    onMessages({ [MSG.PING]: () => ({ pong: true }) });
    expect(await dispatch({ type: MSG.PING })).toEqual({ ok: true, data: { pong: true } });
  });

  it('turns handler errors into ok:false replies instead of hanging', async () => {
    onMessages({ [MSG.PING]: async () => { throw new Error('boom'); } });
    expect(await dispatch({ type: MSG.PING })).toEqual({ ok: false, error: 'boom' });
  });

  it('answers unknown messages immediately', async () => {
    onMessages({});
    const replies = [];
    listeners[0]({ type: 'NOPE' }, {}, (/** @type {any} */ r) => replies.push(r));
    expect(replies).toEqual([{ ok: false, error: 'unknown_message' }]);
  });

  it('onMessageType ignores other types and never holds the channel', () => {
    const fn = vi.fn();
    onMessageType(MSG.TOGGLE_SIDEBAR, fn);
    expect(listeners[0]({ type: MSG.PING }, {}, () => {})).toBe(false);
    expect(fn).not.toHaveBeenCalled();
    listeners[0]({ type: MSG.TOGGLE_SIDEBAR, payload: { a: 1 } }, {}, () => {});
    expect(fn).toHaveBeenCalledWith({ a: 1 }, {});
  });
});
