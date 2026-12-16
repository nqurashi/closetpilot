// Content entry (dist: content/poshmark-engine.js). Registers the Poshmark tools in the sidebar:
// share, party share, Offer to Likers, Sort Mode, CSV backup (Automate tab) and sharing settings (BYOK & Key tab).
// It also gives the AI tab its Poshmark hooks (listing scraper, Apply job) and places the in-page AI buttons.
// The logic lives in content/poshmark/ (closet and listing reading, queue jobs) and content/sidebar/ (UI).
import { pageType } from '../selectors/poshmark.js';
import { logError } from '../shared/logger.js';
import { applyAiJob, scrapeListing } from './poshmark/listing.js';
import { installListingTools } from './poshmark/listing-tools.js';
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

/** @type {import('./lib/byok.js').ListingAdapter} */
const listing = {
  scrape: () => scrapeListing(document, location),
  canApply: () => pageType(location) === 'edit' && Boolean(scrapeListing(document, location)),
  applyJob: (text) => applyAiJob(text),
};
g.ClosetPilot.listing = listing;

if (g.ClosetPilot.runtime && !g.ClosetPilot.listingTools) {
  try {
    g.ClosetPilot.listingTools = installListingTools(g.ClosetPilot.runtime);
  } catch (e) {
    logError('listing tools failed', e instanceof Error ? e.message : e);
  }
}
