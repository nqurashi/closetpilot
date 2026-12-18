// Sidebar styles, applied inside the Shadow DOM so the marketplace cannot restyle us and we cannot restyle it.
// Visual values follow the supplied sidebar.css (UI-11); added rules cover alerts, banner, feed, focus and a11y.

export const SIDEBAR_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.cp-shell {
  width: 310px; background: #ffffff; border: 1px solid #dadce0; border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #202124; font-size: 13px; line-height: 1.4; overflow: hidden; text-align: left;
}
button, input, select, textarea { font: inherit; color: inherit; }
:focus-visible { outline: 2px solid #4f46e5; outline-offset: 2px; }
.cp-header { display: flex; justify-content: space-between; align-items: center; padding: 12px 14px; background: #111827; color: #ffffff; }
.cp-brand { display: flex; align-items: center; gap: 10px; }
.cp-logo { width: 28px; height: 28px; background: #6366f1; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 12px; }
.cp-title { font-weight: 600; font-size: 14px; line-height: 1.2; margin: 0; }
.cp-badge { font-size: 9px; font-weight: 700; padding: 2px 6px; border-radius: 4px; display: inline-block; margin-top: 2px; }
.cp-badge-free { background: #374151; color: #e5e7eb; }
.cp-badge-pro { background: #10b981; color: #064e3b; }
.cp-icon-btn { background: rgba(255, 255, 255, 0.12); border: none; color: #ffffff; width: 28px; height: 28px; border-radius: 4px; cursor: pointer; font-weight: bold; }
.cp-icon-btn:focus-visible { outline-color: #a5b4fc; }
.cp-tabs { display: flex; border-bottom: 1px solid #e5e7eb; background: #f9fafb; }
.cp-tab { flex: 1; padding: 9px 4px; border: none; background: none; font-size: 12px; font-weight: 600; color: #4b5563; cursor: pointer; border-bottom: 2px solid transparent; }
.cp-tab[aria-selected="true"] { color: #4338ca; border-bottom-color: #4f46e5; background: #ffffff; }
.cp-panel { padding: 14px; max-height: 480px; overflow-y: auto; }
.cp-hidden { display: none !important; }
.cp-stat-box { background: #f3f4f6; padding: 10px; border-radius: 6px; margin-bottom: 12px; }
.cp-stat-row { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 6px; }
.cp-progress-track { width: 100%; height: 6px; background: #d1d5db; border-radius: 3px; overflow: hidden; }
.cp-progress-fill { height: 100%; background: #4f46e5; transition: width 0.3s ease; }
.cp-section-title { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #4b5563; margin: 14px 0 8px 0; }
.cp-label { display: block; font-size: 11px; font-weight: 600; color: #374151; margin-bottom: 4px; }
.cp-checkbox { display: flex; align-items: center; gap: 8px; margin: 0 0 8px 0; cursor: pointer; }
.cp-checkbox input { width: 16px; height: 16px; margin: 0; }
.cp-grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.cp-input, .cp-textarea { width: 100%; padding: 7px 9px; border: 1px solid #9ca3af; border-radius: 6px; font-size: 12px; margin-bottom: 8px; background: #ffffff; }
.cp-btn { width: 100%; padding: 9px 12px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; border: none; margin-bottom: 8px; transition: opacity 0.15s ease; }
.cp-btn:hover { opacity: 0.92; }
.cp-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.cp-btn-primary { background: #4f46e5; color: #ffffff; }
.cp-btn-secondary { background: #0f172a; color: #ffffff; }
.cp-btn-danger { background: #dc2626; color: #ffffff; }
.cp-btn-outline { background: #ffffff; color: #374151; border: 1px solid #9ca3af; }
.cp-row { display: flex; gap: 8px; }
.cp-row > .cp-btn { flex: 1; }
.cp-status { margin: 0 0 10px; padding: 8px 10px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; font-size: 12px; color: #334155; }
.cp-help-text { font-size: 12px; color: #4b5563; line-height: 1.4; margin: 0 0 10px; }
.cp-banner { background: #dc2626; color: #ffffff; padding: 10px 14px; font-size: 12px; font-weight: 600; }
.cp-banner-time { font-variant-numeric: tabular-nums; }
.cp-alerts { padding: 0 14px; }
.cp-alert { border-radius: 6px; padding: 8px 10px; margin-top: 10px; font-size: 12px; display: flex; gap: 8px; align-items: flex-start; }
.cp-alert-body { flex: 1; }
.cp-alert-title { font-weight: 700; display: block; margin-bottom: 2px; }
.cp-alert-error { background: #fef2f2; border: 1px solid #fca5a5; color: #7f1d1d; }
.cp-alert-warning { background: #fffbeb; border: 1px solid #fcd34d; color: #78350f; }
.cp-alert-info { background: #eff6ff; border: 1px solid #93c5fd; color: #1e3a8a; }
.cp-alert-close { background: none; border: none; cursor: pointer; font-size: 14px; line-height: 1; color: inherit; padding: 2px 4px; }
.cp-notice { background: #fffbeb; border: 1px solid #fcd34d; color: #78350f; border-radius: 6px; padding: 10px; margin-bottom: 12px; font-size: 12px; }
.cp-notice p { margin: 0 0 8px; }
.cp-feed { list-style: none; margin: 0; padding: 0; max-height: 180px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 6px; background: #f8fafc; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 11px; }
.cp-feed li { padding: 4px 8px; border-bottom: 1px solid #eef2f7; color: #334155; word-break: break-word; }
.cp-feed li:last-child { border-bottom: none; }
.cp-feed-time { color: #64748b; margin-right: 6px; }
.cp-feed .cp-lv-success { color: #14532d; }
.cp-feed .cp-lv-skip { color: #78350f; }
.cp-feed .cp-lv-warn { color: #92400e; }
.cp-feed .cp-lv-error { color: #991b1b; }
.cp-feed-empty { padding: 8px; color: #64748b; }
.cp-feed-head { display: flex; justify-content: space-between; align-items: center; }
.cp-link-btn { background: none; border: none; color: #4338ca; cursor: pointer; font-size: 11px; font-weight: 600; padding: 2px; }
.cp-reset-link { display: block; min-height: 24px; padding: 4px 2px; margin: 2px 0 8px; text-decoration: underline; }
.cp-diag { list-style: none; margin: 0; padding: 0; font-size: 11px; }
.cp-diag li { display: flex; justify-content: space-between; gap: 6px; padding: 4px 0; border-bottom: 1px solid #f1f5f9; }
.cp-ok { color: #166534; font-weight: 700; }
.cp-bad { color: #b91c1c; font-weight: 700; }
.cp-muted { color: #64748b; }
.cp-msg-ok { color: #166534; font-weight: 600; }
.cp-msg-error { color: #b91c1c; font-weight: 600; }
.cp-alert-actions { display: flex; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
.cp-alert-btn { background: #ffffff; border: 1px solid currentColor; color: inherit; border-radius: 4px; padding: 4px 8px; font-size: 11px; font-weight: 700; cursor: pointer; text-decoration: none; }
.cp-subsection-title { font-size: 12px; font-weight: 700; color: #374151; margin: 16px 0 6px; }
.cp-provider-list { display: grid; gap: 6px; margin-bottom: 10px; }
.cp-provider { display: flex; gap: 8px; align-items: flex-start; padding: 8px; border: 1px solid #d1d5db; border-radius: 6px; cursor: pointer; }
.cp-provider input { margin: 2px 0 0; width: 16px; height: 16px; flex: none; }
.cp-provider:has(input:checked) { border-color: #4f46e5; background: #eef2ff; }
.cp-provider-recommended { border-color: #10b981; }
.cp-provider-body { display: grid; gap: 2px; font-size: 12px; }
.cp-provider-state { font-size: 11px; }
.cp-recommended { display: inline-block; background: #d1fae5; color: #064e3b; font-size: 11px; font-weight: 700; border-radius: 4px; padding: 2px 6px; }
.cp-key-box { border-top: 1px solid #e5e7eb; padding-top: 8px; }
.cp-link { display: inline-block; color: #4338ca; font-size: 12px; font-weight: 600; margin-bottom: 8px; }
.cp-pill { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 4px; margin: 0 0 8px; }
.cp-pill-ok { background: #d1fae5; color: #064e3b; }
.cp-pill-warn { background: #fef3c7; color: #78350f; }
.cp-textarea { resize: vertical; min-height: 120px; line-height: 1.4; }
.cp-ai-listing { font-weight: 600; color: #1f2937; word-break: break-word; }
.cp-ai-result { border-top: 1px solid #e5e7eb; padding-top: 10px; }
`;
