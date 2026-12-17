// Chrome Web Store and project-rule checks (ARCH-08, MAN-02/03/06/08, REL-05). Pure functions, unit tested.

export const EM_DASH = '\u2014';

/** Permissions allowed per major version. Anything else needs owner approval (docs/RULES.md). */
export const ALLOWED_PERMISSIONS = {
  1: ['storage', 'alarms', 'activeTab'],
  2: ['storage', 'alarms', 'activeTab', 'tabs'],
};

export const FORBIDDEN_PERMISSIONS = ['cookies', '<all_urls>', 'webRequest', 'webRequestBlocking', 'debugger', 'management', 'history'];

/** Exact origins allowed in host_permissions per major version (worker origin is added by the caller). */
export const ALLOWED_ORIGINS = {
  1: [
    'https://poshmark.com',
    'https://poshmark.ca',
    'https://generativelanguage.googleapis.com',
    'https://api.openai.com',
    'https://api.anthropic.com',
  ],
  // Phase 2 adds Mercari, eBay and image CDN hosts in M5/M7.
  2: [],
};

/** Files the spec layout requires (ARCH-04). */
export const REQUIRED_FILES = [
  'manifest.json',
  'background.js',
  'content/sidebar.js',
  'content/sidebar.css',
  'content/poshmark-engine.js',
  'content/marketplace-helpers.js',
  'utils/byok-client.js',
  'utils/license-client.js',
  'icons/icon16.png',
  'icons/icon48.png',
  'icons/icon128.png',
];

/** Patterns that mean remote or dynamic code, or leaked secrets, in shipped JS. */
export const CODE_PATTERNS = [
  { name: 'eval()', re: /(?<![\w$.])eval\s*\(/ },
  { name: 'new Function()', re: /new\s+Function\s*\(/ },
  { name: 'Function() constructor', re: /(?<![\w$.])Function\s*\(\s*['"`]/ },
  { name: 'string timer', re: /set(?:Timeout|Interval)\s*\(\s*['"`]/ },
  { name: 'remote <script src>', re: /<script[^>]+src\s*=\s*\\?["']?(?:https?:)?\/\//i },
  { name: 'importScripts()', re: /importScripts\s*\(/ },
  { name: 'remote dynamic import', re: /import\s*\(\s*['"`](?:https?:)?\/\// },
  { name: 'Google API key literal', re: /AIza[0-9A-Za-z_-]{35}/ },
  { name: 'OpenAI/Anthropic key literal', re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/ },
  // v1.0 ships no automated CAPTCHA solving (store spam and abuse policy): no solver service may be called.
  { name: 'CAPTCHA solving service', re: /2captcha|anti-captcha|capsolver|capmonster/i },
];

/**
 * @param {string} hostPattern e.g. "https://poshmark.com/*"
 * @returns {string | null} origin, or null if not an exact https origin pattern
 */
export function originOf(hostPattern) {
  const m = /^(https:\/\/[a-z0-9.-]+)\/\*$/.exec(hostPattern);
  return m ? m[1] : null;
}

/**
 * @param {any} manifest
 * @param {{ workerOrigin?: string }} [opts]
 * @returns {string[]} problems
 */
export function checkManifest(manifest, opts = {}) {
  const problems = [];
  if (manifest.manifest_version !== 3) problems.push('manifest_version must be 3');
  const major = Number(String(manifest.version ?? '').split('.')[0]);
  const allowedPerms = ALLOWED_PERMISSIONS[/** @type {1|2} */ (major)];
  if (!allowedPerms) {
    problems.push(`unsupported version "${manifest.version}"`);
    return problems;
  }
  for (const p of manifest.permissions ?? []) {
    if (FORBIDDEN_PERMISSIONS.includes(p)) problems.push(`forbidden permission: ${p}`);
    else if (!allowedPerms.includes(p)) problems.push(`permission not approved: ${p}`);
  }
  for (const p of manifest.optional_permissions ?? []) problems.push(`optional permission not approved: ${p}`);

  const allowedOrigins = new Set([...ALLOWED_ORIGINS[1], ...(major >= 2 ? ALLOWED_ORIGINS[2] : [])]);
  if (opts.workerOrigin) allowedOrigins.add(opts.workerOrigin);
  const hostLists = [
    ['host_permissions', manifest.host_permissions ?? []],
    ['optional_host_permissions', manifest.optional_host_permissions ?? []],
    ...(manifest.content_scripts ?? []).map((/** @type {any} */ cs, /** @type {number} */ i) => [`content_scripts[${i}].matches`, cs.matches ?? []]),
  ];
  for (const [label, list] of hostLists) {
    for (const h of list) {
      if (h === '<all_urls>' || h.includes('*://') || /\*\./.test(h)) {
        problems.push(`${label}: wildcard host not allowed: ${h}`);
        continue;
      }
      const origin = originOf(h);
      if (!origin) problems.push(`${label}: host must be an exact https origin: ${h}`);
      else if (!allowedOrigins.has(origin)) problems.push(`${label}: host not on the allowlist: ${h}`);
    }
  }
  const csp = manifest.content_security_policy;
  const cspText = typeof csp === 'string' ? csp : JSON.stringify(csp ?? {});
  if (/unsafe-eval|unsafe-inline|https?:\/\//.test(cspText)) problems.push('content_security_policy must not loosen MV3 defaults');
  if (manifest.externally_connectable) problems.push('externally_connectable not allowed');
  return problems;
}

/**
 * @param {string[]} files package-relative paths
 * @param {any} manifest
 * @returns {string[]} problems
 */
export function checkLayout(files, manifest) {
  const set = new Set(files);
  const problems = REQUIRED_FILES.filter((f) => !set.has(f)).map((f) => `missing required file: ${f}`);
  const referenced = [
    manifest.background?.service_worker,
    ...(manifest.content_scripts ?? []).flatMap((/** @type {any} */ cs) => [...(cs.js ?? []), ...(cs.css ?? [])]),
    ...Object.values(manifest.icons ?? {}),
    ...Object.values(manifest.action?.default_icon ?? {}),
  ].filter(Boolean);
  for (const f of referenced) if (!set.has(f)) problems.push(`manifest references missing file: ${f}`);
  for (const f of files) if (f.endsWith('.map')) problems.push(`source map in package: ${f}`);
  return problems;
}

/**
 * @param {string} file
 * @param {string} text
 * @returns {string[]} problems
 */
export function checkCode(file, text) {
  return CODE_PATTERNS.filter((p) => p.re.test(text)).map((p) => `${file}: ${p.name}`);
}

/**
 * @param {string} file
 * @param {string} text
 * @returns {string[]} problems (one per line containing an em dash)
 */
export function checkEmDash(file, text) {
  if (!text.includes(EM_DASH)) return [];
  return text
    .split('\n')
    .map((line, i) => (line.includes(EM_DASH) ? `${file}:${i + 1}: em dash (U+2014) not allowed` : null))
    .filter((x) => x !== null);
}

/**
 * @param {string[]} zipEntries
 * @param {string[]} files
 * @returns {string[]} problems
 */
export function checkZip(zipEntries, files) {
  const a = [...zipEntries].sort().join('\n');
  const b = [...files].sort().join('\n');
  return a === b ? [] : ['zip contents differ from the built package'];
}
