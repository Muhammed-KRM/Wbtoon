"use strict";
var WbtoonCapture = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.ts
  var index_exports = {};
  __export(index_exports, {
    attachElementPicker: () => attachElementPicker,
    buildStableSelectorForElement: () => buildStableSelectorForElement,
    checkSafetyGate: () => checkSafetyGate,
    deduplicateByUrl: () => deduplicateByUrl,
    detectChapterLinks: () => detectChapterLinks,
    emitRankedCaptureSnapshot: () => emitRankedCaptureSnapshot,
    isValidComicStripCandidate: () => isValidComicStripCandidate,
    normalizeAssetUrl: () => normalizeAssetUrl,
    postToHostBridge: () => postToHostBridge,
    rankVisibleStrips: () => rankVisibleStrips,
    runControlledScrollCapture: () => runControlledScrollCapture
  });

  // src/chapter-link-detector.ts
  var CHAPTER_URL_PATTERN = /(?:chapter|chap|bolum|bölüm|episode|ep|ch)[-_./\s]*(\d+(?:\.\d+)?)/i;
  var CHAPTER_TEXT_PATTERN = /(?:chapter|chap|bolum|bölüm|episode|ep|ch|#)\s*(\d+(?:\.\d+)?)/i;
  var EXCLUDED_ANCESTOR = "nav, footer, .social-links, .breadcrumbs";
  function detectChapterLinks(doc = document, baseUrl = "https://example.local/") {
    const anchors = Array.from(doc.querySelectorAll("a[href]"));
    const byUrl = /* @__PURE__ */ new Map();
    for (const a of anchors) {
      if (a.closest(EXCLUDED_ANCESTOR)) continue;
      const rawHref = a.getAttribute("href")?.trim() ?? "";
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("javascript:") || rawHref.startsWith("mailto:")) {
        continue;
      }
      let resolved;
      try {
        resolved = new URL(rawHref, baseUrl).href;
      } catch {
        continue;
      }
      const text = (a.textContent ?? "").replace(/\s+/g, " ").trim();
      const urlMatch = CHAPTER_URL_PATTERN.exec(resolved);
      const textMatch = CHAPTER_TEXT_PATTERN.exec(text);
      const numStr = urlMatch?.[1] ?? textMatch?.[1];
      if (!numStr) continue;
      const chapterNumber = Number.parseFloat(numStr);
      if (!Number.isFinite(chapterNumber) || chapterNumber < 0) continue;
      if (!byUrl.has(resolved)) {
        byUrl.set(resolved, {
          url: resolved,
          title: text || `B\xF6l\xFCm ${chapterNumber}`,
          chapterNumber
        });
      }
    }
    return Array.from(byUrl.values()).sort((a, b) => a.chapterNumber - b.chapterNumber);
  }

  // src/image-filter.ts
  var AD_KEYWORDS = /banner|advert|adsense|sponsor|avatar|logo|favicon|badge|emoji|icon|pixel|tracker/i;
  var TRACKING_PATH = /doubleclick\.net|googlesyndication|facebook\.com\/tr|analytics/i;
  function normalizeAssetUrl(rawUrl) {
    const trimmed = rawUrl.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("data:")) return trimmed.slice(0, 128);
    try {
      const parsed = new URL(trimmed, "https://placeholder.local");
      parsed.hash = "";
      return parsed.href;
    } catch {
      return trimmed;
    }
  }
  function isValidComicStripCandidate(c) {
    const src = c.src.trim();
    if (!src || src.startsWith("about:")) return false;
    if (c.inAdContainer) return false;
    if (TRACKING_PATH.test(src)) return false;
    if (/\.svg(\?|$)/i.test(src) || src.startsWith("data:image/svg")) return false;
    const meta = `${c.id ?? ""} ${c.className ?? ""}`;
    if (AD_KEYWORDS.test(meta) || AD_KEYWORDS.test(src)) return false;
    const w = Math.max(0, c.width);
    const h = Math.max(0, c.height);
    if (w < 180 || h < 120) return false;
    if (w * h < 24e3) return false;
    return true;
  }
  function deduplicateByUrl(items) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const item of items) {
      if (!item.normalizedUrl || seen.has(item.normalizedUrl)) continue;
      seen.add(item.normalizedUrl);
      out.push(item);
    }
    return out;
  }

  // src/dom-ranker.ts
  function resolveImgSource(el) {
    return (el.currentSrc || el.getAttribute("data-src") || el.getAttribute("data-lazy-src") || el.getAttribute("data-original") || el.src || "").trim();
  }
  function isInsideExcludedContainer(el) {
    return Boolean(
      el.closest('header, nav, footer, aside, [id*="ad-"], [class*="ad-banner"], [class*="comments"], #disqus_thread')
    );
  }
  function rankVisibleStrips(doc = document, customSelector, scrollYOffset, scrollXOffset) {
    const sy = scrollYOffset ?? doc.defaultView?.scrollY ?? 0;
    const sx = scrollXOffset ?? doc.defaultView?.scrollX ?? 0;
    const selector = customSelector && customSelector.trim().length > 0 ? customSelector : "img, canvas";
    const nodes = Array.from(doc.querySelectorAll(selector));
    const raw = [];
    for (const node of nodes) {
      if (isInsideExcludedContainer(node)) continue;
      const rect = node.getBoundingClientRect();
      if (node instanceof HTMLImageElement) {
        const src = resolveImgSource(node);
        const w = node.naturalWidth > 0 ? node.naturalWidth : rect.width;
        const h = node.naturalHeight > 0 ? node.naturalHeight : rect.height;
        if (!isValidComicStripCandidate({
          src,
          width: w,
          height: h,
          className: node.className,
          id: node.id
        })) {
          continue;
        }
        raw.push({
          orderIndex: 0,
          src,
          normalizedUrl: normalizeAssetUrl(src),
          docTop: Math.round(rect.top + sy),
          docLeft: Math.round(rect.left + sx),
          width: Math.round(w),
          height: Math.round(h),
          tagName: "IMG"
        });
      } else if (node instanceof HTMLCanvasElement) {
        const w = node.width > 0 ? node.width : rect.width;
        const h = node.height > 0 ? node.height : rect.height;
        if (w < 180 || h < 120 || w * h < 24e3) continue;
        let dataUrl = "";
        try {
          dataUrl = node.toDataURL("image/png");
        } catch {
          continue;
        }
        raw.push({
          orderIndex: 0,
          src: dataUrl,
          normalizedUrl: `canvas:${Math.round(rect.top + sy)}:${w}x${h}`,
          docTop: Math.round(rect.top + sy),
          docLeft: Math.round(rect.left + sx),
          width: Math.round(w),
          height: Math.round(h),
          tagName: "CANVAS"
        });
      }
    }
    raw.sort((a, b) => a.docTop !== b.docTop ? a.docTop - b.docTop : a.docLeft - b.docLeft);
    const unique = deduplicateByUrl(raw);
    return unique.map((item, index) => ({ ...item, orderIndex: index }));
  }

  // src/element-picker.ts
  function buildStableSelectorForElement(el) {
    const tag = el.tagName.toLowerCase();
    if (el.id && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(el.id)) {
      return `${tag}#${el.id}`;
    }
    const classes = Array.from(el.classList).filter((c) => c.trim().length > 0 && !c.startsWith("wbtoon-")).slice(0, 2);
    if (classes.length > 0) {
      return `${tag}.${classes.join(".")}`;
    }
    const parent = el.parentElement;
    if (parent) {
      const parentClasses = Array.from(parent.classList).slice(0, 1);
      const parentSel = parentClasses.length > 0 ? `${parent.tagName.toLowerCase()}.${parentClasses[0]}` : parent.tagName.toLowerCase();
      return `${parentSel} > ${tag}`;
    }
    return tag;
  }
  function attachElementPicker(doc, onSelected) {
    const handler = (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const target = ev.target;
      if (target instanceof Element) {
        onSelected(buildStableSelectorForElement(target));
      }
      doc.removeEventListener("click", handler, true);
    };
    doc.addEventListener("click", handler, true);
    return () => doc.removeEventListener("click", handler, true);
  }

  // src/safety-guard.ts
  var CAPTCHA_SELECTORS = [
    ".g-recaptcha",
    'iframe[src*="recaptcha"]',
    ".h-captcha",
    'iframe[src*="hcaptcha"]',
    ".cf-turnstile",
    'iframe[src*="challenges.cloudflare.com"]',
    "[data-sitekey]",
    "#challenge-running",
    "#cf-challenge-running"
  ];
  var CAPTCHA_TEXT_PATTERNS = [
    /verify you are human/i,
    /just a moment/i,
    /checking your browser/i,
    /attention required!\s*\|\s*cloudflare/i,
    /insan olduğunuzu doğrulayın/i
  ];
  var PAYWALL_TEXT_PATTERNS = [
    /unlock chapter/i,
    /purchase coins?/i,
    /fast pass/i,
    /subscribe to read/i,
    /sign in to continue reading/i,
    /bölümü açmak için giriş/i
  ];
  function checkSafetyGate(doc = document) {
    for (const sel of CAPTCHA_SELECTORS) {
      if (doc.querySelector(sel)) {
        return {
          blocked: true,
          reason: "captcha",
          detail: `G\xFCvenlik/do\u011Frulama bile\u015Feni alg\u0131land\u0131 (${sel}). Otomasyon durduruldu; l\xFCtfen taray\u0131c\u0131da kendiniz do\u011Frulay\u0131n.`
        };
      }
    }
    const titleAndBody = `${doc.title ?? ""}
${doc.body?.textContent?.slice(0, 4e3) ?? ""}`;
    for (const pattern of CAPTCHA_TEXT_PATTERNS) {
      if (pattern.test(titleAndBody)) {
        return {
          blocked: true,
          reason: "captcha",
          detail: "Anti-bot/CAPTCHA do\u011Frulama sayfas\u0131 alg\u0131land\u0131. Otomasyon durduruldu."
        };
      }
    }
    for (const pattern of PAYWALL_TEXT_PATTERNS) {
      if (pattern.test(titleAndBody)) {
        return {
          blocked: true,
          reason: "paywall",
          detail: "\xDCcretli b\xF6l\xFCm veya \xFCyelik kap\u0131s\u0131 alg\u0131land\u0131. Otomasyon durduruldu."
        };
      }
    }
    return { blocked: false, reason: "none", detail: "ok" };
  }

  // src/network-hook.ts
  function postToHostBridge(payload) {
    const serialized = JSON.stringify(payload);
    const win = window;
    if (win.WbtoonAndroid?.postMessage) {
      win.WbtoonAndroid.postMessage(serialized);
      return true;
    }
    if (win.webkit?.messageHandlers?.wbtoon?.postMessage) {
      win.webkit.messageHandlers.wbtoon.postMessage(serialized);
      return true;
    }
    if (win.chrome?.webview?.postMessage) {
      win.chrome.webview.postMessage(serialized);
      return true;
    }
    return false;
  }
  function emitRankedCaptureSnapshot(customSelector) {
    const safety = checkSafetyGate(document);
    if (safety.blocked) {
      const blockedPayload = {
        type: "safety_blocked",
        pageUrl: window.location.href,
        safety
      };
      postToHostBridge(blockedPayload);
      return blockedPayload;
    }
    const strips = rankVisibleStrips(document, customSelector);
    const payload = {
      type: "strips_captured",
      pageUrl: window.location.href,
      safety,
      strips
    };
    postToHostBridge(payload);
    return payload;
  }

  // src/scroll-stitcher.ts
  async function runControlledScrollCapture(options = {}, doc = document) {
    const stepPx = Math.max(200, options.stepPx ?? 720);
    const maxSteps = Math.max(1, options.maxSteps ?? 40);
    const delay = Math.max(10, options.settleDelayMs ?? 120);
    const win = doc.defaultView;
    const collected = /* @__PURE__ */ new Map();
    for (let step = 0; step < maxSteps; step++) {
      const safety = checkSafetyGate(doc);
      if (safety.blocked) {
        return {
          haltedBySafety: true,
          safety,
          strips: Array.from(collected.values()).sort((a, b) => a.docTop - b.docTop)
        };
      }
      for (const item of rankVisibleStrips(doc, options.customSelector)) {
        if (!collected.has(item.normalizedUrl)) {
          collected.set(item.normalizedUrl, item);
        }
      }
      if (!win) break;
      const prevY = win.scrollY;
      win.scrollBy(0, stepPx);
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (win.scrollY === prevY) break;
    }
    const ranked = Array.from(collected.values()).sort((a, b) => a.docTop !== b.docTop ? a.docTop - b.docTop : a.docLeft - b.docLeft).map((s, idx) => ({ ...s, orderIndex: idx }));
    return {
      haltedBySafety: false,
      safety: { blocked: false, reason: "none", detail: "ok" },
      strips: ranked
    };
  }

  // src/index.ts
  var api = {
    checkSafetyGate,
    rankVisibleStrips,
    detectChapterLinks,
    emitRankedCaptureSnapshot,
    runControlledScrollCapture,
    attachElementPicker,
    buildStableSelectorForElement
  };
  if (typeof window !== "undefined") {
    window.WbtoonCapture = api;
  }
  return __toCommonJS(index_exports);
})();
