import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share } from '@capacitor/share';

export const isNativeApp = () => Capacitor.isNativePlatform();

export async function openExternalAuth(url: string) {
  if (isNativeApp()) {
    await Browser.open({ url, presentationStyle: 'popover' });
    return;
  }
  window.location.href = url;
}

export async function closeAuthBrowser() {
  if (!isNativeApp()) return;
  await Browser.close().catch(() => {});
}

export async function shareInviteLink(title: string, text: string, url: string) {
  if (isNativeApp()) {
    await Share.share({ title, text, url });
    return true;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    await navigator.share({ title, text, url });
    return true;
  }
  return false;
}

export function triggerNativeHaptic(kind: 'light' | 'medium' | 'success') {
  if (!isNativeApp()) return;
  if (kind === 'success') {
    void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  } else {
    void Haptics.impact({ style: kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
  }
}

export function listenAppUrlOpen(handler: (url: string) => void) {
  if (!isNativeApp()) return () => {};
  const promise = CapApp.addListener('appUrlOpen', ({ url }) => handler(url));
  return () => {
    void promise.then((listener) => listener.remove());
  };
}

export function listenHardwareBack(handler: () => boolean) {
  if (!isNativeApp()) return () => {};
  const promise = CapApp.addListener('backButton', ({ canGoBack }) => {
    if (!handler() && !canGoBack) void CapApp.exitApp();
  });
  return () => {
    void promise.then((listener) => listener.remove());
  };
}
