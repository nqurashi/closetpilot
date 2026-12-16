// MV3 service worker entry (dist: background.js).
// Every listener is registered synchronously at top level so Chrome can wake the worker for it (ARCH-11, ARCH-12).
import { ALARMS, SCHEDULE_ALARM_PREFIX } from '../shared/alarms.js';
import { logError } from '../shared/logger.js';
import { MSG, onMessages, sendToTab } from '../shared/messaging.js';
import { migrate, onChange } from '../shared/storage.js';
import { KEYS } from '../shared/storage-keys.js';
import { clearIfExpired } from './circuit.js';
import { handlers } from './handlers.js';
import { ensureReverify, reverify } from './license.js';
import { onScheduleAlarm, syncScheduleAlarms } from './schedule.js';
import { onMidnight, scheduleMidnight } from './usage.js';

onMessages(handlers);

chrome.alarms.onAlarm.addListener((alarm) => {
  const task =
    alarm.name === ALARMS.MIDNIGHT_RESET
      ? onMidnight()
      : alarm.name === ALARMS.CIRCUIT_END
        ? clearIfExpired()
        : alarm.name === ALARMS.LICENSE_REVERIFY
          ? reverify()
          : alarm.name.startsWith(SCHEDULE_ALARM_PREFIX)
            ? onScheduleAlarm(alarm.name)
            : null;
  task?.catch((e) => logError('alarm failed', alarm.name, e instanceof Error ? e.message : e));
});

// Schedule or plan changed (Pro gained or lost): re-arm the scheduled sharing alarms.
onChange([KEYS.SCHEDULE, KEYS.LICENSE], () => {
  syncScheduleAlarms().catch((e) => logError('schedule sync failed', e instanceof Error ? e.message : e));
});

chrome.action.onClicked.addListener((tab) => {
  if (tab.id !== undefined) {
    sendToTab(tab.id, MSG.TOGGLE_SIDEBAR).catch(() => {
      // No content script on this tab (not a supported marketplace page): nothing to toggle.
    });
  }
});

async function boot() {
  await migrate();
  await scheduleMidnight();
  await clearIfExpired();
  await ensureReverify();
  await syncScheduleAlarms();
}

chrome.runtime.onInstalled.addListener(() => {
  boot().catch((e) => logError('install setup failed', e instanceof Error ? e.message : e));
});
chrome.runtime.onStartup.addListener(() => {
  boot().catch((e) => logError('startup setup failed', e instanceof Error ? e.message : e));
});
