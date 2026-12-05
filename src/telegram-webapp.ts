import type { Translate } from '../shared/i18n.ts';

interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: { language_code?: string; allows_write_to_pm?: boolean };
  };
  ready(): void;
  expand(): void;
  isVersionAtLeast(version: string): boolean;
  setBackgroundColor(color: string): void;
  setHeaderColor(color: string): void;
  setBottomBarColor(color: string): void;
  requestWriteAccess?(callback: (allowed: boolean) => void): void;
  openTelegramLink?(url: string): void;
  HapticFeedback?: {
    impactOccurred?(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    notificationOccurred?(type: 'error' | 'success' | 'warning'): void;
  };
  BackButton?: {
    show(): void;
    hide(): void;
    onClick(callback: () => void): void;
    offClick(callback: () => void): void;
  };
}

export type { TelegramWebApp };

export function triggerHaptic(telegram: TelegramWebApp | undefined, kind: 'light' | 'medium' | 'success' | 'error') {
  try {
    const feedback = telegram?.HapticFeedback;
    if (!feedback) return;
    if (kind === 'success' || kind === 'error') feedback.notificationOccurred?.(kind);
    else feedback.impactOccurred?.(kind);
  } catch {
    // Ignore unsupported haptic environments.
  }
}

function webApp() {
  const telegramWindow = window as Window & { Telegram?: { WebApp?: TelegramWebApp } };
  return telegramWindow.Telegram?.WebApp;
}

export async function loadTelegram(t: Translate) {
  if (webApp()) return webApp();
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error(t('Не удалось загрузить Telegram Mini App. Откройте игру ещё раз.')));
    }
    const timeout = window.setTimeout(fail, 12000);
    script.onload = () => {
      window.clearTimeout(timeout);
      resolve();
    };
    script.onerror = fail;
    document.head.append(script);
  });
  return webApp();
}
