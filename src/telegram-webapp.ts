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
}

export type { TelegramWebApp };

function webApp() {
  const telegramWindow = window as Window & { Telegram?: { WebApp?: TelegramWebApp } };
  return telegramWindow.Telegram?.WebApp;
}

export async function loadTelegram(t: Translate) {
  if (webApp()) return webApp();
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://telegram.org/js/telegram-web-app.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(t('Не удалось загрузить Telegram Mini App. Откройте игру ещё раз.')));
    document.head.append(script);
  });
  return webApp();
}
