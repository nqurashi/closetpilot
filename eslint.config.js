// Lint rules encode the project rules in docs/RULES.md so CI fails when one is broken.
import js from '@eslint/js';
import globals from 'globals';

const EXT = 'extension/src/**/*.js';

/** Rules that apply to all shipped extension code. */
const extensionRules = {
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-script-url': 'error',
  'no-console': 'error',
  'no-restricted-properties': [
    'error',
    { property: 'innerHTML', message: 'Use textContent or DOM nodes (docs/RULES.md: no innerHTML).' },
    { property: 'outerHTML', message: 'Use DOM nodes (docs/RULES.md: no innerHTML).' },
    { property: 'insertAdjacentHTML', message: 'Use DOM nodes (docs/RULES.md: no innerHTML).' },
    { object: 'document', property: 'write', message: 'Not allowed.' },
    { object: 'chrome', property: 'storage', message: 'Use extension/src/shared/storage.js with keys from storage-keys.js.' },
    { property: 'sendMessage', message: 'Use extension/src/shared/messaging.js with names from messages.js.' },
    { property: 'onMessage', message: 'Use extension/src/shared/messaging.js with names from messages.js.' },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: 'CallExpression[callee.property.name=/^(querySelector|querySelectorAll|closest|matches)$/][arguments.0.type=/^(Literal|TemplateLiteral)$/]',
      message: 'Marketplace selectors live only in extension/src/selectors/*.js (docs/RULES.md).',
    },
    {
      selector: 'CallExpression[callee.property.name="click"][arguments.length=0]',
      message: 'Marketplace clicks go through the pacing engine helper only (docs/RULES.md).',
    },
    {
      selector: 'CallExpression[callee.property.name="dispatchEvent"]',
      message: 'Marketplace events are dispatched by the pacing engine helper only (docs/RULES.md).',
    },
    {
      selector: 'NewExpression[callee.name="Function"]',
      message: 'No dynamic code.',
    },
  ],
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        { group: ['**/lib/actions.js', './actions.js'], message: 'Only the queue runner may import actions.js: use ctx.click / ctx.setValue (docs/RULES.md).' },
      ],
    },
  ],
};

/** Copy of extensionRules['no-restricted-properties'] without the given property names. */
function propsExcept(/** @type {string[]} */ names) {
  const [level, ...items] = /** @type {any[]} */ (extensionRules['no-restricted-properties']);
  return [level, ...items.filter((i) => !names.includes(i.property))];
}

/** Copy of extensionRules['no-restricted-syntax'] without entries whose message contains the given text. */
function syntaxExcept(/** @type {string} */ text) {
  const [level, ...items] = /** @type {any[]} */ (extensionRules['no-restricted-syntax']);
  return [level, ...items.filter((i) => !i.message.includes(text))];
}

export default [
  { ignores: ['node_modules/', '**/node_modules/', 'dist/', 'coverage/', 'test-results/', 'playwright-report/', 'all_mds/', 'Documents/', '**/.wrangler/', 'worker/seed/'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2023, sourceType: 'module' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
      'no-var': 'error',
      'no-irregular-whitespace': ['error', { skipStrings: false, skipTemplates: false, skipComments: false }],
    },
  },
  {
    files: [EXT, 'extension/manifest.config.js'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.webextensions, __CP_WORKER_ORIGIN__: 'readonly', __CP_PACE_SCALE__: 'readonly', __CP_API_BASE__: 'readonly' },
    },
    rules: extensionRules,
  },
  // Exceptions: each rule has exactly one home module.
  { files: ['extension/src/shared/logger.js'], rules: { 'no-console': 'off' } },
  { files: ['extension/src/shared/storage.js'], rules: { 'no-restricted-properties': propsExcept(['storage']) } },
  { files: ['extension/src/shared/messaging.js'], rules: { 'no-restricted-properties': propsExcept(['sendMessage', 'onMessage']) } },
  { files: ['extension/src/selectors/**/*.js', 'extension/src/content/sidebar/**/*.js'], rules: { 'no-restricted-syntax': syntaxExcept('selectors live only') } },
  { files: ['extension/src/content/lib/actions.js'], rules: { 'no-restricted-syntax': syntaxExcept('pacing engine') } },
  { files: ['extension/src/content/lib/download.js'], rules: { 'no-restricted-syntax': syntaxExcept('pacing engine helper only (docs/RULES.md).') } },
  { files: ['extension/src/content/lib/queue.js'], rules: { 'no-restricted-imports': 'off' } },
  {
    files: ['worker/**/*.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
    rules: { 'no-eval': 'error', 'no-new-func': 'error', 'no-console': 'error' },
  },
  {
    files: ['scripts/**/*.mjs', 'tests/**/*.js', '*.config.js', 'worker/*.config.js', 'worker/scripts/**/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ['tests/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser, chrome: 'readonly' } },
  },
];
