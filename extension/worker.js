import { address, isHome } from './model.js';

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// Only IDs survive a service worker restart. Group membership is always read live.
function remember(tab) {
  if (tab.active && address(tab) && !isHome(address(tab))) {
    chrome.storage.session.set({ [tab.windowId]: tab.id });
  }
}
chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  chrome.tabs.query({ windowId, active: true }).then(([tab]) => {
    if (tab?.id === tabId) remember(tab);
  });
});
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (change.url) remember(tab);
});
chrome.windows.onRemoved.addListener(id => chrome.storage.session.remove(String(id)));

chrome.commands.onCommand.addListener(async (command, current) => {
  if (command !== 'find-tab' || !current || current.incognito) return;
  const windowId = current.windowId;
  const tabs = await chrome.tabs.query({ windowId, groupId: -1, pinned: false });
  // Chrome keeps focus in the omnibox on chrome://newtab/. Use a dedicated
  // extension tab so the first keystroke always reaches the local search box.
  const url = chrome.runtime.getURL('activity.html#search');
  const existing = tabs.find(t => address(t) === url);
  if (!existing) {
    await chrome.tabs.create({ windowId, url });
    return;
  }
  await chrome.tabs.update(existing.id, { active: true });
  if (!existing.discarded && existing.status === 'complete') {
    await chrome.runtime.sendMessage({ focusSearch: existing.id });
  }
});
