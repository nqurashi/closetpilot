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
