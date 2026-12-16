// pnpm audit:cws: runs every store and project-rule check on the built package and the repo.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { checkCode, checkEmDash, checkLayout, checkManifest, checkZip } from './lib/audit.mjs';
import { listFiles } from './lib/build.mjs';
import { DIST, EXT_OUT, ROOT } from './lib/paths.mjs';

const TEXT_EXT = /\.(m?js|cjs|json|css|html|md|ya?ml|toml|txt|csv)$/i;

/** @type {string[]} */
const problems = [];

if (!existsSync(path.join(EXT_OUT, 'manifest.json'))) {
  console.error('No build found. Run `pnpm build` first.');
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(path.join(EXT_OUT, 'manifest.json'), 'utf8'));
const files = listFiles(EXT_OUT);
problems.push(...checkManifest(manifest, { workerOrigin: process.env.CP_WORKER_ORIGIN || undefined }));
problems.push(...checkLayout(files, manifest));

for (const f of files.filter((x) => TEXT_EXT.test(x))) {
  const text = readFileSync(path.join(EXT_OUT, f), 'utf8');
  problems.push(...checkCode(f, text), ...checkEmDash(`dist/${f}`, text));
}

const zipPath = path.join(DIST, `closetpilot-v${manifest.version}.zip`);
if (!existsSync(zipPath)) problems.push(`missing zip: ${path.relative(ROOT, zipPath)}`);
else problems.push(...checkZip(Object.keys(unzipSync(readFileSync(zipPath))), files));

// Em dash rule applies to every committed text file (git-ignored local material is skipped).
const repoFiles = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter((f) => f && TEXT_EXT.test(f) && existsSync(path.join(ROOT, f)));
for (const f of repoFiles) problems.push(...checkEmDash(f, readFileSync(path.join(ROOT, f), 'utf8')));

if (problems.length) {
  console.error(`audit:cws FAILED (${problems.length}):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`audit:cws passed: manifest v${manifest.version}, ${files.length} files, ${repoFiles.length} repo text files scanned.`);
