import { translate, type Language } from '../shared/i18n.ts';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function request<T>(path: string, token: string | null, language: Language, method = 'GET', body?: object, signal?: AbortSignal): Promise<T> {
  const headers = new Headers({ 'X-Santa-Language': language });
  if (token) headers.set('Authorization', 'Bearer ' + token);
  if (body !== undefined) headers.set('Content-Type', 'application/json');

  let response: Response;
  let data: unknown;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timeout = window.setTimeout(abort, 20000);
  try {
    response = await fetch('/api' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal,
    });
    data = await response.json();
  } catch {
    throw new Error(translate(language, 'Не удалось подключиться к игре. Проверьте интернет и попробуйте ещё раз.'));
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
  if (!response.ok) {
    const description = (data as { error?: string } | null)?.error;
    throw new ApiError(description ?? translate(language, 'Сервер не смог выполнить запрос. Попробуйте ещё раз.'), response.status);
  }
  return data as T;
}
