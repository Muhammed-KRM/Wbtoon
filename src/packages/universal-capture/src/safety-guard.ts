/**
 * Detection-only safety gate: detects CAPTCHA/anti-bot challenges or paywall/login gates
 * and immediately halts automation so the user can handle them directly. Never bypasses gates.
 */
export type SafetyBlockReason = 'none' | 'captcha' | 'paywall' | 'login_required';

export interface SafetyCheckResult {
  blocked: boolean;
  reason: SafetyBlockReason;
  detail: string;
}

const CAPTCHA_SELECTORS = [
  '.g-recaptcha',
  'iframe[src*="recaptcha"]',
  '.h-captcha',
  'iframe[src*="hcaptcha"]',
  '.cf-turnstile',
  'iframe[src*="challenges.cloudflare.com"]',
  '[data-sitekey]',
  '#challenge-running',
  '#cf-challenge-running',
];

const CAPTCHA_TEXT_PATTERNS = [
  /verify you are human/i,
  /just a moment/i,
  /checking your browser/i,
  /attention required!\s*\|\s*cloudflare/i,
  /insan olduğunuzu doğrulayın/i,
];

const PAYWALL_TEXT_PATTERNS = [
  /unlock chapter/i,
  /purchase coins?/i,
  /fast pass/i,
  /subscribe to read/i,
  /sign in to continue reading/i,
  /bölümü açmak için giriş/i,
];

export function checkSafetyGate(doc: Document = document): SafetyCheckResult {
  for (const sel of CAPTCHA_SELECTORS) {
    if (doc.querySelector(sel)) {
      return {
        blocked: true,
        reason: 'captcha',
        detail: `Güvenlik/doğrulama bileşeni algılandı (${sel}). Otomasyon durduruldu; lütfen tarayıcıda kendiniz doğrulayın.`,
      };
    }
  }

  const titleAndBody = `${doc.title ?? ''}\n${doc.body?.textContent?.slice(0, 4000) ?? ''}`;
  for (const pattern of CAPTCHA_TEXT_PATTERNS) {
    if (pattern.test(titleAndBody)) {
      return {
        blocked: true,
        reason: 'captcha',
        detail: 'Anti-bot/CAPTCHA doğrulama sayfası algılandı. Otomasyon durduruldu.',
      };
    }
  }

  for (const pattern of PAYWALL_TEXT_PATTERNS) {
    if (pattern.test(titleAndBody)) {
      return {
        blocked: true,
        reason: 'paywall',
        detail: 'Ücretli bölüm veya üyelik kapısı algılandı. Otomasyon durduruldu.',
      };
    }
  }

  return { blocked: false, reason: 'none', detail: 'ok' };
}
