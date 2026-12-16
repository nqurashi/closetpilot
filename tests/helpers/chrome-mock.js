// In-memory chrome.* mock for unit tests: storage (with onChanged), alarms, action badge, runtime, tabs.
import { vi } from 'vitest';

export function createChromeMock() {
  /** @type {Record<string, any>} */
  const data = {};
  /** @type {Set<(changes: any, area: string) => void>} */
  const storageListeners = new Set();
  /** @type {Map<string, any>} */
  const alarms = new Map();
  /** @type {Set<(alarm: any) => void>} */
  const alarmListeners = new Set();
  /** @type {any[]} */
  const badges = [];
  /** @type {Set<Function>} */
  const messageListeners = new Set();

  /** @param {any} keys */
  const pick = (keys) => {
    if (keys === null || keys === undefined) return structuredClone(data);
    const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    /** @type {Record<string, any>} */
    const out = {};
    for (const k of list) if (k in data) out[k] = structuredClone(data[k]);
    return out;
  };

  const chrome = {
    storage: {
      local: {
        get: vi.fn(async (keys) => pick(keys)),
        set: vi.fn(async (obj) => {
          /** @type {Record<string, any>} */
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
            data[k] = structuredClone(v);
          }
          storageListeners.forEach((fn) => fn(changes, 'local'));
        }),
        remove: vi.fn(async (k) => {
          const list = Array.isArray(k) ? k : [k];
          /** @type {Record<string, any>} */
          const changes = {};
          for (const key of list) {
            changes[key] = { oldValue: data[key] };
            delete data[key];
          }
          storageListeners.forEach((fn) => fn(changes, 'local'));
        }),
      },
      onChanged: {
        addListener: (/** @type {any} */ fn) => storageListeners.add(fn),
        removeListener: (/** @type {any} */ fn) => storageListeners.delete(fn),
      },
    },
    alarms: {
      create: vi.fn(async (name, info) => {
        alarms.set(name, info);
      }),
      clear: vi.fn(async (name) => alarms.delete(name)),
      get: vi.fn(async (name) => alarms.get(name)),
      getAll: vi.fn(async () => [...alarms.entries()].map(([name, info]) => ({ name, scheduledTime: info?.when ?? 0 }))),
      onAlarm: { addListener: (/** @type {any} */ fn) => alarmListeners.add(fn) },
    },
    action: {
      setBadgeText: vi.fn(async (o) => {
        badges.push(o);
      }),
      setBadgeBackgroundColor: vi.fn(async () => {}),
      onClicked: { addListener: vi.fn() },
    },
    runtime: {
      getManifest: () => ({ version: '1.0.0', content_scripts: [{ matches: ['https://poshmark.com/*', 'https://poshmark.ca/*', 'https://poshmark.com.au/*'] }] }),
      sendMessage: vi.fn(),
      onMessage: {
        addListener: (/** @type {any} */ fn) => messageListeners.add(fn),
        removeListener: (/** @type {any} */ fn) => messageListeners.delete(fn),
      },
      onInstalled: { addListener: vi.fn() },
      onStartup: { addListener: vi.fn() },
    },
    tabs: {
      sendMessage: vi.fn(async () => {}),
      query: vi.fn(async () => /** @type {any[]} */ ([])),
      create: vi.fn(async (/** @type {any} */ info) => ({ id: 99, ...info })),
    },
  };

  return {
    chrome,
    data,
    alarms,
    badges,
    /** @param {string} name */
    fireAlarm: (name) => alarmListeners.forEach((fn) => fn({ name })),
    messageListeners,
  };
}

/** Install a fresh mock as globalThis.chrome and return its handles. */
export function installChrome() {
  const mock = createChromeMock();
  vi.stubGlobal('chrome', mock.chrome);
  return mock;
}
