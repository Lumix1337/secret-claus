import { useEffect, useLayoutEffect, useState } from 'react';
import type { TelegramWebApp } from './telegram-webapp';
import { lofi } from './lofi';

const themeKey = 'santa.theme';
const snowKey = 'santa.snow';
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
export type Theme = 'pine' | 'red-white';

function readTheme(): Theme {
  return localStorage.getItem(themeKey) === 'red-white' ? 'red-white' : 'pine';
}

function readSnow() {
  const saved = localStorage.getItem(snowKey);
  return saved === null ? !motion.matches : saved === 'on';
}

function opaqueColor(styles: CSSStyleDeclaration, property: string, context: CanvasRenderingContext2D | null) {
  const value = styles.getPropertyValue(property).trim();
  if (!context) return value;
  // The minifier can turn hex colors into keywords, while Telegram expects #RRGGBB.
  context.fillStyle = value;
  return context.fillStyle;
}

export function useAppearance(telegram?: TelegramWebApp) {
  const [theme, setTheme] = useState(readTheme);
  const [snow, setSnow] = useState(readSnow);
  const [music, setMusic] = useState(false);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    const styles = getComputedStyle(root);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d');
    const background = opaqueColor(styles, '--bg', context);
    const panel = opaqueColor(styles, '--side', context);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', panel);
    if (telegram?.isVersionAtLeast('6.1')) telegram.setBackgroundColor(background);
    if (telegram?.isVersionAtLeast('7.0')) telegram.setHeaderColor(panel);
    if (telegram?.isVersionAtLeast('7.10')) telegram.setBottomBarColor(panel);
  }, [theme, telegram]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === themeKey || event.key === null) setTheme(readTheme());
      if (event.key === snowKey || event.key === null) setSnow(readSnow());
    }
    const syncMotion = () => setSnow(readSnow());
    window.addEventListener('storage', sync);
    motion.addEventListener('change', syncMotion);
    return () => {
      window.removeEventListener('storage', sync);
      motion.removeEventListener('change', syncMotion);
      lofi.stop();
    };
  }, []);

  return {
    theme, snow, music,
    changeTheme(value: Theme) {
      localStorage.setItem(themeKey, value);
      setTheme(value);
    },
    changeSnow(value: boolean) {
      localStorage.setItem(snowKey, value ? 'on' : 'off');
      setSnow(value);
    },
    changeMusic(value: boolean) {
      if (value) {
        const started = lofi.start();
        setMusic(started);
      } else {
        lofi.stop();
        setMusic(false);
      }
    },
  };
}
