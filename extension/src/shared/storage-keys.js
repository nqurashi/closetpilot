// The only place chrome.storage.local keys and their defaults are defined (ENG-01, SOURCE_REVIEW S2).
// Keys for later milestones are reserved here so no module ever invents its own name.

export const SCHEMA_VERSION = 1;

export const KEYS = Object.freeze({
  SCHEMA_VERSION: 'cp_schema_version',
  /** UI state: `{ minimized, activeTab }` */
  UI: 'cp_ui',
  /** Timestamp the user acknowledged the automation risk notice, or 0. */
  RISK_ACK: 'cp_risk_ack',
  /** Today's usage: `{ date: 'YYYY-MM-DD' (local), shares }` */
  USAGE: 'cp_usage',
  /** Pro daily share cap chosen by the user, 1 to 6000 (default 4500). */
  DAILY_CAP: 'cp_daily_cap',
  /** Running or last queue: see QueueState in content/lib/queue.js */
  QUEUE: 'cp_queue',
  /** Activity feed, newest last, max 200 entries. */
  ACTIVITY: 'cp_activity',
  /** Rate-limit circuit breaker: `{ until, status, host, trippedAt }` or null. */
  CIRCUIT: 'cp_circuit',
  /** M2: license `{ key, status, plan, checkedAt }` */
  LICENSE: 'cp_license',
  /** M2: random device id for license slots. */
  DEVICE_ID: 'cp_device_id',
  /** M2: local date of the free tier's CSV backup. */
  FREE_CSV_DATE: 'cp_free_csv_date',
  /** M3: Offer to Likers settings `{ discountPct, minNet, shipping }` */
  OTL_SETTINGS: 'cp_otl_settings',
  /** M3: saved closet sort order (listing ids, top first). */
  SORT_ORDER: 'cp_sort_order',
  /** M3: scheduled sharing `{ enabled, times: ['HH:MM'], closetUrl, reverse, pendingAt }` (Pro). */
  SCHEDULE: 'cp_schedule',
  /** M3: closet sharing options `{ reverse }` (Reverse Order defaults on). */
  SHARE_SETTINGS: 'cp_share_settings',
  /**
   * M4: BYOK AI settings `{ provider, keys: { gemini, openai, anthropic }, status: { [id]: { ok, at, reason } } }`.
   * Keys are read only by the service worker: never logged, never sent to the page or the Worker (AI-05).
   */
  BYOK: 'cp_byok',
  /** M4: 2Captcha key string. Read only by the service worker: never logged, never sent to the page. */
  CAPTCHA_KEY: 'cp_2captcha_key',
  /** M4: 2Captcha key check `{ ok, at, balance, reason }` (no key inside), or null. */
  CAPTCHA_STATUS: 'cp_2captcha_status',
});

export const FREE_DAILY_LIMIT = 50;
export const PRO_DEFAULT_CAP = 4500;
export const PRO_MAX_CAP = 6000;
export const ACTIVITY_MAX = 200;
/** Scheduled sharing: at most this many daily start times. */
export const SCHEDULE_MAX_TIMES = 4;
/** A scheduled run not picked up by a closet tab within this window is dropped. */
export const SCHEDULE_PENDING_MS = 10 * 60 * 1000;

/** Defaults returned when a key is unset. */
export const DEFAULTS = Object.freeze({
  [KEYS.SCHEMA_VERSION]: 0,
  [KEYS.UI]: { minimized: false, activeTab: 'automate' },
  [KEYS.RISK_ACK]: 0,
  [KEYS.USAGE]: { date: '', shares: 0 },
  [KEYS.DAILY_CAP]: PRO_DEFAULT_CAP,
  [KEYS.QUEUE]: null,
  [KEYS.ACTIVITY]: [],
  [KEYS.CIRCUIT]: null,
  [KEYS.LICENSE]: null,
  [KEYS.DEVICE_ID]: '',
  [KEYS.FREE_CSV_DATE]: '',
  [KEYS.OTL_SETTINGS]: null,
  [KEYS.SORT_ORDER]: [],
  [KEYS.SCHEDULE]: null,
  [KEYS.SHARE_SETTINGS]: { reverse: true },
  [KEYS.BYOK]: null,
  [KEYS.CAPTCHA_KEY]: '',
  [KEYS.CAPTCHA_STATUS]: null,
});
