import { createHmac, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function safeEqual(first, second) {
  const left = Buffer.from(first);
  const right = Buffer.from(second);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyTelegram(data, token, now = Date.now()) {
  if (typeof data !== 'string' || data.length > 8192) return null;
  const params = new URLSearchParams(data);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/.test(hash) || new Set(params.keys()).size !== params.size) return null;
  params.delete('hash');
  for (const [key, value] of params) {
    if (!/^[a-z][a-z0-9_]*$/.test(key) || /[\r\n\0]/.test(value)) return null;
  }
  const timestamp = params.get('auth_date');
  if (!timestamp || !/^\d+$/.test(timestamp)) return null;
  const issued = Number(timestamp) * 1000;
  if (!Number.isSafeInteger(issued) || issued < now - 3600000 || issued > now + 60000) return null;
  params.sort();
  const message = [...params].map(([key, value]) => key + '=' + value).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const expected = createHmac('sha256', secret).update(message).digest('hex');
  if (!safeEqual(hash, expected)) return null;
  try {
    const user = JSON.parse(params.get('user'));
    return Number.isSafeInteger(user?.id) && user.id > 0 ? user : null;
  } catch {
    return null;
  }
}

export async function botRequest(token, method, data) {
  const response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(8000),
  });
  const result = await response.json();
  if (!result.ok) {
    throw Object.assign(new Error('Telegram Bot API: ' + result.error_code), {
      permanent: [400, 403].includes(result.error_code),
      retryAfter: result.parameters?.retry_after,
    });
  }
  return result.result;
}

async function setup() {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, PUBLIC_URL: origin } = process.env;
  if (!token || !secret || !origin) throw new Error('Укажите TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET и PUBLIC_URL.');
  const url = new URL(origin);
  if (url.protocol !== 'https:') throw new Error('PUBLIC_URL должен использовать HTTPS.');
  await botRequest(token, 'setWebhook', {
    url: new URL('/telegram/webhook', url).href, secret_token: secret, allowed_updates: ['message'],
  });
  await botRequest(token, 'setChatMenuButton', {
    menu_button: { type: 'web_app', text: 'Открыть игру', web_app: { url: url.href } },
  });
  console.log('Webhook и кнопка «Открыть игру» зарегистрированы.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setup().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
