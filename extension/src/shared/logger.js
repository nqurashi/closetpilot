// The only module allowed to call console.*. Never pass API keys or license keys here.
import { APP_NAME } from '../config/brand.js';

const PREFIX = `[${APP_NAME}]`;

/** @param {...unknown} args */
export function logInfo(...args) {
  console.info(PREFIX, ...args);
}

/** @param {...unknown} args */
export function logWarn(...args) {
  console.warn(PREFIX, ...args);
}

/** @param {...unknown} args */
export function logError(...args) {
  console.error(PREFIX, ...args);
}
