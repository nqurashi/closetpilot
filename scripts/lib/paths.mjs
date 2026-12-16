import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SRC = path.join(ROOT, 'extension/src');
export const DIST = path.join(ROOT, 'dist');
export const EXT_OUT = path.join(DIST, 'closetpilot-extension');
