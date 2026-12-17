chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: "selection", title: "What's the catch?", contexts: ["selection"] });
  chrome.contextMenus.create({ id: "page", title: "What's the catch on this page?", contexts: ["page"] });
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  // Chrome only allows open() during the click, so it must come before any await.
  chrome.sidePanel.open({ windowId: tab.windowId });

  // The right-click gives temporary access to this one tab (the activeTab permission).
  let text = info.selectionText ?? "";
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [info.frameId ?? 0] },
      func: (whole) => (whole ? document.body.innerText : getSelection().toString()),
      args: [info.menuItemId === "page"],
    });
    text = result || text;
  } catch { /* Chrome blocks scripts on some pages: use the selected text if there is any */ }

  // The panel listens for this. "at" makes a repeat click on the same text count as new.
  chrome.storage.session.set({ request: { text, tabId: tab.id, frameId: info.frameId ?? 0, at: Date.now() } });
});
