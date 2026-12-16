// Content entry (dist: utils/license-client.js). Registers the license section in the sidebar's BYOK & Key tab.
// License calls run in the service worker (LIC-06); this side only sends messages.
import { licenseSection } from '../content/sidebar/license-section.js';

const g = /** @type {any} */ (globalThis);
g.ClosetPilot = g.ClosetPilot ?? {};
g.ClosetPilot.features = g.ClosetPilot.features ?? [];
if (!g.ClosetPilot.features.some((/** @type {any} */ f) => f.id === 'license')) {
  g.ClosetPilot.features.push({ id: 'license', tab: 'settings', order: 20, render: licenseSection });
}
