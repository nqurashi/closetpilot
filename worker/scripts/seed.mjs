// Writes the QA plan's test keys (QA 1.2) in `wrangler kv bulk put` format: seed/qa-keys.json.
// Local:   pnpm --filter worker seed:local
// Staging: npx wrangler kv bulk put --binding LICENSE_KV seed/qa-keys.json --remote  (never on production data)
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const created = '2026-12-16T00:00:00.000Z';
/** @param {string} key @param {Partial<Record<string, unknown>>} over */
const rec = (key, over) => ({
  license_key: key,
  owner_email: 'qa@example.com',
  plan: 'tier_1',
  status: 'active',
  activated_devices: [],
  device_limit: 3,
  created_at: created,
  ...over,
});

export const QA_RECORDS = [
  rec('LTD_VALID_3DEV', {}),
  rec('LTD_FULL_3DEV', { activated_devices: ['qa_device_one', 'qa_device_two', 'qa_device_three'] }),
  rec('LTD_REFUNDED', { status: 'suspended' }),
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '../seed/qa-keys.json');
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(QA_RECORDS.map((r) => ({ key: r.license_key, value: JSON.stringify(r) })), null, 2)}\n`);
  console.log(`Wrote ${QA_RECORDS.length} QA keys to ${path.relative(process.cwd(), out)}`);
}
