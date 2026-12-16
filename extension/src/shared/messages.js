// The only place message names are defined. Every sender and handler imports from here.
// M1 extends this contract; tests assert every sent message has a handler.

export const MSG = Object.freeze({
  PING: 'CP_PING',
  TOGGLE_SIDEBAR: 'CP_TOGGLE_SIDEBAR',
});
