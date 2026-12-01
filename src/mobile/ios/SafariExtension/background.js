chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'WBTOON_COLLECT_PANELS' });
    if (!response || !response.panels || response.panels.length === 0) return;

    await chrome.runtime.sendNativeMessage('com.wbtoon.mobile', {
      action: 'translateSafariPanels',
      pageUrl: response.url,
      panels: response.panels,
    });
  } catch (err) {
    console.warn('Wbtoon SafariExtension error:', err);
  }
});
