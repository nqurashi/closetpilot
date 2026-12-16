// Content entry (dist: content/sidebar.js). Mounts the sidebar host in a Shadow DOM.
// M1 replaces the shell with the full 3-tab sidebar; this guard and mount stay.
import { MSG, onMessageType } from '../shared/messaging.js';

const ROOT_ID = 'cp-sidebar-root';

function mount() {
  if (document.getElementById(ROOT_ID)) return;
  const host = document.createElement('div');
  host.id = ROOT_ID;
  const shadow = host.attachShadow({ mode: 'open' });
  const panel = document.createElement('aside');
  panel.className = 'cp-panel';
  panel.setAttribute('aria-label', 'ClosetPilot');
  const title = document.createElement('h2');
  title.className = 'cp-title';
  title.textContent = 'ClosetPilot';
  panel.append(title);
  shadow.append(panel);
  document.documentElement.append(host);
}

function toggle() {
  const host = document.getElementById(ROOT_ID);
  if (!host) return mount();
  host.hidden = !host.hidden;
}

mount();

onMessageType(MSG.TOGGLE_SIDEBAR, toggle);
