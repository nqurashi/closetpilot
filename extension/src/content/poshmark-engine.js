// Content entry (dist: content/poshmark-engine.js). Registers the Poshmark tools in the sidebar:
// share, party share, Offer to Likers, Sort Mode, CSV backup (Automate tab) and sharing settings (BYOK & Key tab).
// The logic lives in content/poshmark/ (closet reading, queue jobs) and content/sidebar/ (UI).
import { poshmarkSection } from './sidebar/poshmark-section.js';
import { sharingSettingsSection } from './sidebar/sharing-settings.js';

const g = /** @type {any} */ (globalThis);
g.ClosetPilot = g.ClosetPilot ?? {};
g.ClosetPilot.features = g.ClosetPilot.features ?? [];
/** @param {{ id: string, tab: string, order: number, render: (runtime: any) => Node }} f */
const register = (f) => {
  if (!g.ClosetPilot.features.some((/** @type {any} */ x) => x.id === f.id)) g.ClosetPilot.features.push(f);
};
register({ id: 'poshmark', tab: 'automate', order: 10, render: poshmarkSection });
register({ id: 'sharing-settings', tab: 'settings', order: 10, render: sharingSettingsSection });
