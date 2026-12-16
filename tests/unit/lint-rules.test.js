// @vitest-environment node
// Proves the project rules in eslint.config.js fire where they should and stay quiet in each rule's home module.
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

/** @param {string} code @param {string} filePath */
async function ruleIds(code, filePath) {
  const [res] = await eslint.lintText(code, { filePath });
  // Snippets use free variables (el, btn), so scope rules are not what these tests check.
  return res.messages.map((m) => m.ruleId).filter((id) => id !== 'no-undef' && id !== 'no-unused-vars');
}

const ENGINE = 'extension/src/content/poshmark-engine.js';

describe('project lint rules', () => {
  it.each([
    ['el.innerHTML = name;', 'no-restricted-properties'],
    ['el.insertAdjacentHTML("beforeend", x);', 'no-restricted-properties'],
    ['chrome.storage.local.get("dailyShareCount");', 'no-restricted-properties'],
    ['chrome.runtime.sendMessage({ action: "X" });', 'no-restricted-properties'],
    ['document.querySelector(".tile");', 'no-restricted-syntax'],
    ['document.querySelectorAll(`div.tile`);', 'no-restricted-syntax'],
    ['btn.click();', 'no-restricted-syntax'],
    ['btn.dispatchEvent(new MouseEvent("click"));', 'no-restricted-syntax'],
    ['import { humanClick } from "./lib/actions.js";', 'no-restricted-imports'],
    ['eval("x");', 'no-eval'],
    ['console.log("key");', 'no-console'],
  ])('flags `%s` in engine code', async (code, rule) => {
    expect(await ruleIds(code, ENGINE)).toContain(rule);
  });

  it('allows chrome.storage only in shared/storage.js', async () => {
    expect(await ruleIds('chrome.storage.local.get("k");', 'extension/src/shared/storage.js')).toEqual([]);
  });

  it('allows messaging APIs only in shared/messaging.js', async () => {
    expect(await ruleIds('chrome.runtime.sendMessage({});', 'extension/src/shared/messaging.js')).toEqual([]);
  });

  it('allows selector literals only in selectors/ and the sidebar UI', async () => {
    expect(await ruleIds('document.querySelector(".tile");', 'extension/src/selectors/poshmark.js')).toEqual([]);
    expect(await ruleIds('root.querySelector(".cp-tab");', 'extension/src/content/sidebar/view.js')).toEqual([]);
  });

  it('allows .click() only in the pacing action helper', async () => {
    expect(await ruleIds('el.click();', 'extension/src/content/lib/actions.js')).toEqual([]);
  });

  it('lets only the queue runner import the action helpers', async () => {
    expect(await ruleIds('import { humanClick } from "./actions.js";', 'extension/src/content/lib/queue.js')).toEqual([]);
    expect(await ruleIds('import { humanClick } from "../lib/actions.js";', 'extension/src/content/sidebar/app.js')).toContain('no-restricted-imports');
  });

  it('allows console only in the logger', async () => {
    expect(await ruleIds('console.info("x");', 'extension/src/shared/logger.js')).toEqual([]);
  });
});
