(() => {
  const CAPTURE_ATTR = 'data-wbtoon-overlay-layer';

  function collectVisiblePanelsSortedByY() {
    const imgs = Array.from(document.querySelectorAll('img'));
    const valid = imgs
      .map((img) => {
        const rect = img.getBoundingClientRect();
        const absTop = rect.top + window.scrollY;
        const w = img.naturalWidth || rect.width;
        const h = img.naturalHeight || rect.height;
        return {
          src: img.currentSrc || img.src || '',
          top: absTop,
          left: rect.left + window.scrollX,
          width: rect.width,
          height: rect.height,
          naturalWidth: w,
          naturalHeight: h,
        };
      })
      .filter((item) => item.src && item.naturalWidth >= 240 && item.naturalHeight >= 180);

    valid.sort((a, b) => a.top - b.top);
    return valid;
  }

  function renderTransparentOverlayBoxes(boxes) {
    document.querySelectorAll(`[${CAPTURE_ATTR}]`).forEach((el) => el.remove());
    for (const box of boxes || []) {
      const div = document.createElement('div');
      div.setAttribute(CAPTURE_ATTR, '1');
      Object.assign(div.style, {
        position: 'fixed',
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        background: '#F7F4EC',
        color: '#141413',
        border: '2px solid #141413',
        padding: '4px 6px',
        fontSize: `${box.fontSize || 14}px`,
        fontWeight: '700',
        pointerEvents: 'none',
        zIndex: '2147483647',
      });
      div.textContent = box.translatedText || '';
      document.body.appendChild(div);
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'WBTOON_COLLECT_PANELS') {
      sendResponse({ url: window.location.href, panels: collectVisiblePanelsSortedByY() });
      return true;
    }
    if (msg && msg.type === 'WBTOON_RENDER_OVERLAY') {
      renderTransparentOverlayBoxes(msg.boxes);
      sendResponse({ ok: true });
      return true;
    }
    return false;
  });
})();
