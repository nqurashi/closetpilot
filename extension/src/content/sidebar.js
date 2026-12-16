// Content entry (dist: content/sidebar.js). Mounts the sidebar once per page and keeps it mounted across
// SPA navigations (UI-04). The toolbar icon toggles visibility without touching a running queue (UI-03).
import { logError } from '../shared/logger.js';
import { MSG, onMessageType } from '../shared/messaging.js';
import { ROOT_ID, mountSidebar } from './sidebar/app.js';

const g = /** @type {any} */ (globalThis);

async function main() {
  if (g.ClosetPilot?.sidebar || document.getElementById(ROOT_ID)) return;
  const runtime = g.ClosetPilot?.runtime;
  if (!runtime) return;
  g.ClosetPilot.sidebar = { pending: true };
  const sidebar = await mountSidebar(runtime, { features: g.ClosetPilot.features ?? [] });
  if (!sidebar) return;
  g.ClosetPilot.sidebar = sidebar;

  // Some SPAs rebuild the document element's children. Re-attach the same host (state kept, never duplicated).
  new MutationObserver(() => {
    if (!sidebar.host.isConnected) document.documentElement.append(sidebar.host);
  }).observe(document.documentElement, { childList: true });

  onMessageType(MSG.TOGGLE_SIDEBAR, () => sidebar.toggle());
}

main().catch((e) => logError('sidebar failed to load', e instanceof Error ? e.message : e));
