// Content entry (dist: utils/byok-client.js). Registers the BYOK key settings (BYOK & Key tab) and the
// Listing Optimizer & Sold Comps section (AI & Comps tab), and exposes ClosetPilot.byok for later engines.
// Provider and 2Captcha calls run in the service worker (ARCH-02); this side only sends messages.
import * as byok from '../content/lib/byok.js';
import { aiSection } from '../content/sidebar/ai-section.js';
import { aiSettingsSection } from '../content/sidebar/ai-settings.js';

const g = /** @type {any} */ (globalThis);
g.ClosetPilot = g.ClosetPilot ?? {};
g.ClosetPilot.features = g.ClosetPilot.features ?? [];
/** @param {{ id: string, tab: string, order: number, render: (runtime: any) => Node }} f */
const register = (f) => {
  if (!g.ClosetPilot.features.some((/** @type {any} */ x) => x.id === f.id)) g.ClosetPilot.features.push(f);
};
register({ id: 'ai-settings', tab: 'settings', order: 0, render: aiSettingsSection });
register({ id: 'ai-tools', tab: 'ai', order: 10, render: aiSection });

g.ClosetPilot.byok = Object.freeze({
  optimizeListing: byok.optimizeListing,
  openSoldComps: byok.openSoldComps,
  getAiView: byok.getAiView,
});
