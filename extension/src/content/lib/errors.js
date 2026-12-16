// Typed errors the queue runner understands. Each one maps to a clear sidebar message, never a crash.

export class StoppedError extends Error {
  constructor() {
    super('Stopped');
    this.name = 'StoppedError';
  }
}

export class SelectorMissingError extends Error {
  /** @param {string} selectorName registry name, e.g. "poshmark.closet.shareButton" */
  constructor(selectorName) {
    super(`Page element not found: ${selectorName}`);
    this.name = 'SelectorMissingError';
    this.selectorName = selectorName;
  }
}

export class CapReachedError extends Error {
  /** @param {{ shares: number, limit: number, plan: string }} usage */
  constructor(usage) {
    super(`Daily limit reached (${usage.shares} / ${usage.limit})`);
    this.name = 'CapReachedError';
    this.usage = usage;
  }
}

export class CircuitOpenError extends Error {
  /** @param {{ until: number, status: number }} state */
  constructor(state) {
    super(`Rate limit (HTTP ${state.status}): paused until cooldown ends`);
    this.name = 'CircuitOpenError';
    this.state = state;
  }
}

export class QueueBusyError extends Error {
  constructor(message = 'Another automation is already running') {
    super(message);
    this.name = 'QueueBusyError';
  }
}

export class RiskNotAcknowledgedError extends Error {
  constructor() {
    super('Please read and accept the safety notice before starting automation.');
    this.name = 'RiskNotAcknowledgedError';
  }
}

/** The job cannot continue at all (e.g. no live Posh Party): end the run with an alert, no retry. */
export class JobAbortError extends Error {
  /** @param {string} message shown to the user */
  constructor(message) {
    super(message);
    this.name = 'JobAbortError';
  }
}

/**
 * Type check that works across content bundles. Each content entry (helpers, engine, sidebar) is bundled with its
 * own copy of this module, so an error thrown in the engine is not `instanceof` the queue's class. Every class above
 * sets a unique `name`, which is compared instead.
 * @param {unknown} e
 * @param {'StoppedError' | 'SelectorMissingError' | 'CapReachedError' | 'CircuitOpenError' | 'QueueBusyError' | 'RiskNotAcknowledgedError' | 'JobAbortError'} name
 * @returns {e is Error & { [k: string]: any }}
 */
export function isError(e, name) {
  return e instanceof Error && e.name === name;
}
