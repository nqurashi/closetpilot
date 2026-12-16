// The only place chrome.alarms names are defined.

export const ALARMS = Object.freeze({
  MIDNIGHT_RESET: 'cp_midnight_reset',
  CIRCUIT_END: 'cp_circuit_end',
  LICENSE_REVERIFY: 'cp_license_reverify',
});

/** Scheduled sharing: one one-shot alarm per daily time, `cp_schedule_0` .. `cp_schedule_N` (PACE-13). */
export const SCHEDULE_ALARM_PREFIX = 'cp_schedule_';
