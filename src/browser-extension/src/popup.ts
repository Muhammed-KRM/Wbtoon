import {
  ContentCommandMessage,
  ContentStatusResponse,
  DEFAULT_EXTENSION_SETTINGS,
  ExtensionSettings,
  HealthCheckResponseMessage,
} from './types';

declare const chrome: {
  runtime: {
    sendMessage: (msg: unknown, cb?: (resp: unknown) => void) => void;
  };
  storage: {
    local: {
      get: (defaults: Partial<ExtensionSettings>, cb: (res: Partial<ExtensionSettings>) => void) => void;
      set: (items: Partial<ExtensionSettings>, cb?: () => void) => void;
    };
  };
  tabs: {
    query: (q: { active: boolean; currentWindow: boolean }, cb: (tabs: Array<{ id?: number; title?: string; url?: string }>) => void) => void;
    sendMessage: (tabId: number, msg: ContentCommandMessage, cb?: (resp?: ContentStatusResponse) => void) => void;
    create: (opts: { url: string }) => void;
  };
  scripting: {
    executeScript: (opts: { target: { tabId: number }; files: string[] }) => Promise<unknown>;
  };
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function getActiveTab(): Promise<{ id?: number; title?: string; url?: string } | null> {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs[0] ?? null));
  });
}

function readFormSettings(): ExtensionSettings {
  return {
    ...DEFAULT_EXTENSION_SETTINGS,
    apiBaseUrl: $('apiBaseUrl' as string as 'input') ? ($<HTMLInputElement>('apiBaseUrl').value.trim() || DEFAULT_EXTENSION_SETTINGS.apiBaseUrl) : DEFAULT_EXTENSION_SETTINGS.apiBaseUrl,
    seriesTitle: $<HTMLInputElement>('seriesTitle').value.trim(),
    sourceLang: ($<HTMLSelectElement>('sourceLang').value as ExtensionSettings['sourceLang']) || 'en',
    profile: ($<HTMLSelectElement>('profile').value as ExtensionSettings['profile']) || 'StudioQuality',
  };
}

function checkApiHealth(apiBaseUrl: string): void {
  const badge = $<HTMLSpanElement>('healthBadge');
  badge.textContent = 'KONTROL...';
  badge.className = 'wb-pill';
  chrome.runtime.sendMessage({ type: 'WBTOON_CHECK_HEALTH', apiBaseUrl }, (resp) => {
    const r = resp as HealthCheckResponseMessage | undefined;
    if (r?.ok) {
      badge.textContent = 'API ÇEVRİMİÇİ';
      badge.className = 'wb-pill ok';
    } else {
      badge.textContent = 'API KAPALI';
      badge.className = 'wb-pill err';
    }
  });
}

async function ensureContentScriptAndSend(tabId: number, msg: ContentCommandMessage): Promise<ContentStatusResponse | null> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content-script.js'] });
  } catch {
    // Already injected or restricted chrome:// page
  }
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, msg, (resp) => resolve(resp ?? null));
  });
}

async function initPopup(): Promise<void> {
  const statusBox = $<HTMLDivElement>('statusBox');
  const autoSweepBtn = $<HTMLButtonElement>('autoSweepBtn');
  const instantBtn = $<HTMLButtonElement>('instantBtn');
  const translateBtn = $<HTMLButtonElement>('translateBtn');
  const toggleBtn = $<HTMLButtonElement>('toggleBtn');
  const studioBtn = $<HTMLButtonElement>('studioBtn');

  chrome.storage.local.get(DEFAULT_EXTENSION_SETTINGS, async (saved) => {
    const merged = { ...DEFAULT_EXTENSION_SETTINGS, ...saved };
    $<HTMLInputElement>('apiBaseUrl').value = merged.apiBaseUrl;
    $<HTMLSelectElement>('sourceLang').value = merged.sourceLang;
    $<HTMLSelectElement>('profile').value = merged.profile;

    const tab = await getActiveTab();
    const inferredTitle = (tab?.title || '').replace(/\s*[-|•].*$/, '').trim();
    $<HTMLInputElement>('seriesTitle').value = inferredTitle || merged.seriesTitle;
    checkApiHealth(merged.apiBaseUrl);
  });

  $<HTMLInputElement>('apiBaseUrl').addEventListener('change', () => {
    const settings = readFormSettings();
    chrome.storage.local.set({ apiBaseUrl: settings.apiBaseUrl });
    checkApiHealth(settings.apiBaseUrl);
  });

  autoSweepBtn.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      statusBox.textContent = 'Aktif tarayıcı sekmesi bulunamadı.';
      return;
    }
    const settings = readFormSettings();
    chrome.storage.local.set(settings);
    autoSweepBtn.disabled = true;
    statusBox.textContent = '⚡ Oto-Hızlı Mod: Sayfanın tamamı yukarıdan aşağıya çevriliyor...';

    const resp = await ensureContentScriptAndSend(tab.id, {
      type: 'WBTOON_AUTO_SWEEP_CMD',
      settings,
    });
    autoSweepBtn.disabled = false;
    statusBox.textContent =
      resp?.message || 'Sayfaya enjekte edilemedi (chrome:// veya korumalı sistem sayfası olabilir).';
  });

  instantBtn.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      statusBox.textContent = 'Aktif tarayıcı sekmesi bulunamadı.';
      return;
    }
    const settings = readFormSettings();
    chrome.storage.local.set(settings);
    instantBtn.disabled = true;
    statusBox.textContent = '⚡ Ekrandaki balonlar hızlıca çevriliyor (1–3 sn)...';

    const resp = await ensureContentScriptAndSend(tab.id, {
      type: 'WBTOON_INSTANT_SCREEN_CMD',
      settings,
    });
    instantBtn.disabled = false;
    statusBox.textContent =
      resp?.message || 'Sayfaya enjekte edilemedi (chrome:// veya korumalı sistem sayfası olabilir).';
  });

  translateBtn.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab?.id) {
      statusBox.textContent = 'Aktif tarayıcı sekmesi bulunamadı.';
      return;
    }
    const settings = readFormSettings();
    chrome.storage.local.set(settings);
    translateBtn.disabled = true;
    statusBox.textContent = 'Sayfadaki çizgi roman şeritleri taranıyor ve çeviri başlatılıyor...';

    const resp = await ensureContentScriptAndSend(tab.id, {
      type: 'WBTOON_START_TRANSLATE',
      settings,
    });
    translateBtn.disabled = false;
    statusBox.textContent =
      resp?.message || 'Sayfaya enjekte edilemedi (chrome:// veya korumalı sistem sayfası olabilir).';
  });

  toggleBtn.addEventListener('click', async () => {
    const tab = await getActiveTab();
    if (!tab?.id) return;
    const resp = await ensureContentScriptAndSend(tab.id, { type: 'WBTOON_TOGGLE_MODE' });
    if (resp?.message) statusBox.textContent = resp.message;
  });

  studioBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: `${DEFAULT_EXTENSION_SETTINGS.webAppUrl}/browser` });
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => void initPopup());
}
